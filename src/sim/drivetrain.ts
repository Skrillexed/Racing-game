import { GearState } from '../types/simulator';

export const GEAR_RATIOS: Record<GearState, number> = {
  P: 0,
  R: -3.38,
  N: 0,
  '1': 3.62,
  '2': 2.18,
  '3': 1.54,
  '4': 1.18,
  '5': 0.94,
  '6': 0.76,
};

export const FINAL_DRIVE_RATIO = 3.9;
export const WHEEL_RADIUS = 0.34; // meters
export const IDLE_RPM = 850;
export const REDLINE_RPM = 7000;
export const MAX_RPM = 7200;
export const STALL_RPM = 420;

export interface DrivetrainState {
  gear: GearState;
  rpm: number;
  engineRunning: boolean;
  engineCranking: boolean;
  crankTimer: number;
  engineStalled: boolean;
  stallTimer: number;
  engineTempC: number;
  fuelPct: number;
  limiterCut: boolean;
  shiftHint: string | null;
  shiftHintTimer: number;
}

export function createInitialDrivetrain(): DrivetrainState {
  return {
    gear: 'P',
    rpm: 0,
    engineRunning: false,
    engineCranking: false,
    crankTimer: 0,
    engineStalled: false,
    stallTimer: 0,
    engineTempC: 72,
    fuelPct: 92,
    limiterCut: false,
    shiftHint: null,
    shiftHintTimer: 0,
  };
}

/**
 * Naturally aspirated 2.4L sports sedan torque curve (Nm).
 */
export function getEnginePeakTorqueNm(rpm: number): number {
  if (rpm < 350) return 0;
  if (rpm < 1000) {
    return 110 + ((rpm - 350) / 650) * 55; // 110 -> 165 Nm
  }
  if (rpm < 4600) {
    const t = (rpm - 1000) / 3600;
    return 165 + Math.sin(t * (Math.PI * 0.5)) * 105; // 165 -> 270 Nm
  }
  if (rpm < REDLINE_RPM) {
    const t = (rpm - 4600) / (REDLINE_RPM - 4600);
    return 270 - t * 58; // 270 -> 212 Nm
  }
  return 0;
}

/**
 * Smoothstep clutch bite curve:
 * clutchPedal = 1.0 -> fully pressed (0% engagement)
 * clutchPedal = 0.75 -> bite point begins
 * clutchPedal = 0.18 -> fully locked (100% engagement)
 */
export function computeClutchEngagement(clutchPedal: number): number {
  const edge0 = 0.78;
  const edge1 = 0.18;
  const x = Math.max(0, Math.min(1, (edge0 - clutchPedal) / (edge0 - edge1)));
  return x * x * (3 - 2 * x);
}

export function attemptGearShift(
  state: DrivetrainState,
  targetGear: GearState,
  clutchPedal: number,
  speedMs: number,
  brakePedal: number
): { shifted: boolean; reason?: string } {
  if (state.gear === targetGear) {
    return { shifted: false };
  }

  // Allow shifting to Neutral anytime (realistic emergency / coasting behavior)
  if (targetGear === 'N') {
    state.gear = 'N';
    state.shiftHint = null;
    return { shifted: true };
  }

  // Park requires very low speed and brake or clutch
  if (targetGear === 'P') {
    if (Math.abs(speedMs) > 1.2) {
      state.shiftHint = 'Stop vehicle before selecting Park (P)';
      state.shiftHintTimer = 2.0;
      return { shifted: false, reason: state.shiftHint };
    }
    if (clutchPedal < 0.7 && brakePedal < 0.2 && state.gear !== 'N') {
      state.shiftHint = 'Press Clutch or Brake for Park (P)';
      state.shiftHintTimer = 2.0;
      return { shifted: false, reason: state.shiftHint };
    }
    state.gear = 'P';
    state.shiftHint = null;
    return { shifted: true };
  }

  // All drive gears (R, 1..6) require clutch pressed >= 75%
  if (clutchPedal < 0.72) {
    state.shiftHint = 'Hold Clutch pedal to shift into ' + targetGear;
    state.shiftHintTimer = 2.0;
    return { shifted: false, reason: state.shiftHint };
  }

  // Prevent slamming into Reverse at high forward speed
  if (targetGear === 'R' && speedMs > 2.5) {
    state.shiftHint = 'Slow down before shifting to Reverse (R)';
    state.shiftHintTimer = 2.0;
    return { shifted: false, reason: state.shiftHint };
  }

  state.gear = targetGear;
  state.shiftHint = null;
  return { shifted: true };
}

export function toggleIgnition(
  state: DrivetrainState,
  clutchPedal: number
): 'started' | 'stopped' | 'blocked' {
  if (state.engineRunning || state.engineCranking) {
    state.engineRunning = false;
    state.engineCranking = false;
    state.crankTimer = 0;
    state.engineStalled = false;
    state.stallTimer = 0;
    return 'stopped';
  }

  if (state.fuelPct <= 0.1) {
    state.shiftHint = 'Out of fuel';
    state.shiftHintTimer = 2.5;
    return 'blocked';
  }

  // Realistic safety: start allowed in P, N, or any gear while Clutch is pressed
  if (state.gear !== 'P' && state.gear !== 'N' && clutchPedal < 0.72) {
    state.shiftHint = 'Select P/N or press Clutch to start';
    state.shiftHintTimer = 2.2;
    return 'blocked';
  }

  state.engineCranking = true;
  state.crankTimer = 0.42;
  state.engineStalled = false;
  state.stallTimer = 0;
  state.shiftHint = null;
  return 'started';
}

export interface DrivetrainStepResult {
  wheelDriveForceN: number; // Net longitudinal force to apply to driven wheels (N)
  engineBrakingForceN: number; // Negative resistive force when coasting in gear (N)
  clutchEngagement: number; // 0..1
  parkingBrakeLock: boolean;
  stalledThisStep: boolean;
  ignitedThisStep: boolean;
}

/**
 * Steps engine thermodynamics, RPM, clutch slip, torque multiplication, and stall physics.
 */
export function stepDrivetrain(
  state: DrivetrainState,
  dt: number,
  throttle: number,
  clutchPedal: number,
  wheelForwardSpeedMs: number,
  brakePedal: number
): DrivetrainStepResult {
  let stalledThisStep = false;
  let ignitedThisStep = false;

  if (state.shiftHintTimer > 0) {
    state.shiftHintTimer = Math.max(0, state.shiftHintTimer - dt);
    if (state.shiftHintTimer === 0) state.shiftHint = null;
  }

  const ratio = GEAR_RATIOS[state.gear];
  const clutchEngagement =
    state.gear === 'P' || state.gear === 'N' ? 0 : computeClutchEngagement(clutchPedal);

  // Wheel rotational speed mapped back to engine crankshaft RPM
  const wheelRpm = (wheelForwardSpeedMs / (2 * Math.PI * WHEEL_RADIUS)) * 60;
  const wheelDrivenCrankRpm = wheelRpm * ratio * FINAL_DRIVE_RATIO;

  // Handle starter cranking
  if (state.engineCranking) {
    state.crankTimer -= dt;
    state.rpm = 290 + Math.sin(state.crankTimer * 38) * 35;
    if (state.crankTimer <= 0) {
      state.engineCranking = false;
      state.engineRunning = true;
      state.rpm = 1280; // Startup flare
      ignitedThisStep = true;
    }
    return {
      wheelDriveForceN: 0,
      engineBrakingForceN: 0,
      clutchEngagement,
      parkingBrakeLock: state.gear === 'P',
      stalledThisStep,
      ignitedThisStep,
    };
  }

  // Engine off
  if (!state.engineRunning) {
    state.rpm = Math.max(0, state.rpm - 1800 * dt);
    state.engineTempC = Math.max(24, state.engineTempC - 0.15 * dt);
    // If vehicle is pushed/rolling with clutch engaged in gear, engine turns over without firing
    if (clutchEngagement > 0.3 && ratio !== 0) {
      const coupled = Math.max(0, wheelDrivenCrankRpm);
      state.rpm = state.rpm + (coupled - state.rpm) * Math.min(1, 10 * dt);
    }
    return {
      wheelDriveForceN: 0,
      engineBrakingForceN: 0,
      clutchEngagement,
      parkingBrakeLock: state.gear === 'P',
      stalledThisStep,
      ignitedThisStep,
    };
  }

  // Engine running: compute fuel burn & operating temp
  const fuelBurnRate = 0.0018 + (state.rpm / MAX_RPM) * (0.004 + throttle * 0.012);
  state.fuelPct = Math.max(0, state.fuelPct - fuelBurnRate * dt);
  if (state.fuelPct <= 0) {
    state.engineRunning = false;
    state.engineStalled = true;
    state.shiftHint = 'Out of fuel';
    state.shiftHintTimer = 3.0;
    return {
      wheelDriveForceN: 0,
      engineBrakingForceN: 0,
      clutchEngagement,
      parkingBrakeLock: state.gear === 'P',
      stalledThisStep: true,
      ignitedThisStep,
    };
  }

  const targetTemp = 88 + throttle * 8 + (state.rpm / REDLINE_RPM) * 6;
  state.engineTempC += (targetTemp - state.engineTempC) * Math.min(1, 0.08 * dt);

  // Rev limiter hysteresis
  if (state.rpm >= REDLINE_RPM) {
    state.limiterCut = true;
  } else if (state.rpm < REDLINE_RPM - 180) {
    state.limiterCut = false;
  }

  const effectiveThrottle = state.limiterCut ? 0 : throttle;

  // Idle Air Control (IAC) helps stabilize idle around 850 RPM & gently assists 1st-gear launch
  const idleDeficit = Math.max(0, IDLE_RPM - state.rpm);
  const iacAssist = Math.min(0.28, (idleDeficit / IDLE_RPM) * 0.55);
  const totalAir = Math.min(1, effectiveThrottle + iacAssist);

  const engineTorqueNm = getEnginePeakTorqueNm(state.rpm) * totalAir;
  // Internal friction / pumping loss increases with RPM
  const internalFrictionNm = 16 + (state.rpm / REDLINE_RPM) * 38;

  // Free-rev acceleration from net engine torque (flywheel + accessory inertia)
  const netFreeTorque = engineTorqueNm - internalFrictionNm;
  const freeRpmRate = (netFreeTorque / 0.24) * (60 / (2 * Math.PI)) * 0.72;

  // Apply clutch coupling if in drive gear
  let wheelDriveForceN = 0;
  let engineBrakingForceN = 0;

  if (clutchEngagement > 0.01 && ratio !== 0) {
    // Desired crank RPM dictated by road speed
    const roadRpm = wheelDrivenCrankRpm;
    const rpmSlip = state.rpm - roadRpm;

    // Torque capacity of the clutch increases smoothly with engagement
    const maxClutchTorque = 390 * clutchEngagement;

    // First-gear anti-stall launch smoothing at near-zero road speed
    const isLowGearLaunch =
      (state.gear === '1' || state.gear === 'R') && Math.abs(wheelForwardSpeedMs) < 3.5;

    let clutchTorqueNm = 0;
    const inCorrectDirection = roadRpm >= -150;

    if (inCorrectDirection && (effectiveThrottle > 0.02 || rpmSlip > 40)) {
      // Coupled engine torque plus flywheel slip transfer when engine is revving above road speed
      const coupledTorque = engineTorqueNm * clutchEngagement;
      const slipBonus =
        rpmSlip > 0
          ? Math.min(maxClutchTorque * 0.65, (rpmSlip / (isLowGearLaunch ? 900 : 450)) * 180 * clutchEngagement)
          : 0;
      clutchTorqueNm = Math.min(maxClutchTorque, coupledTorque + slipBonus);

      const wheelTorque = clutchTorqueNm * Math.abs(ratio) * FINAL_DRIVE_RATIO * 0.9;
      const sign = ratio > 0 ? 1 : -1;
      wheelDriveForceN = (wheelTorque / WHEEL_RADIUS) * sign;
    } else if (effectiveThrottle < 0.06 && Math.abs(wheelForwardSpeedMs) > 1.0 && roadRpm > 950) {
      // Road is spinning faster than engine while off-gas -> Engine Braking!
      const brakingTorqueNm =
        (22 + (Math.abs(roadRpm) / REDLINE_RPM) * 62) * clutchEngagement;
      const wheelBrakeTorque = brakingTorqueNm * Math.abs(ratio) * FINAL_DRIVE_RATIO;
      const sign = ratio > 0 ? -1 : 1; // opposes gear direction
      engineBrakingForceN = (wheelBrakeTorque / WHEEL_RADIUS) * sign;
    }

    // Update Engine RPM toward coupled road RPM based on clutch engagement & load
    const loadDragScale = isLowGearLaunch && brakePedal < 0.15 ? 0.65 : 1.0;
    const pullToRoadRate = clutchEngagement * 16.0 * loadDragScale;

    const uncappedNextRpm = state.rpm + freeRpmRate * dt;
    // Clamp negative roadRpm only if slipping; if fully locked in wrong direction, engine gets dragged down
    const targetCoupledRpm = Math.max(0, roadRpm);
    const blend = 1 - Math.exp(-pullToRoadRate * dt);
    state.rpm = uncappedNextRpm + (targetCoupledRpm - uncappedNextRpm) * blend;

    // When fully coupled with throttle, add small torque-load RPM lead so engine feels responsive
    if (clutchEngagement > 0.8 && effectiveThrottle > 0.05 && state.rpm >= IDLE_RPM * 0.8) {
      state.rpm = Math.max(state.rpm, Math.min(MAX_RPM, roadRpm + effectiveThrottle * 140));
    }

    // Stall detection: only stall if RPM genuinely drops below STALL_RPM under load
    const heavyBrakeHold = brakePedal > 0.35 && clutchEngagement > 0.65;
    const highGearFromStop =
      state.gear !== '1' && state.gear !== 'R' && Math.abs(wheelForwardSpeedMs) < 1.5 && clutchEngagement > 0.7;

    if (state.rpm < STALL_RPM && (clutchEngagement > 0.55 || heavyBrakeHold || highGearFromStop)) {
      state.stallTimer += dt * (heavyBrakeHold || highGearFromStop ? 2.2 : 0.95);
      if (state.stallTimer > 0.38) {
        state.engineRunning = false;
        state.engineStalled = true;
        state.rpm = 0;
        state.shiftHint = 'Engine stalled — Press Clutch & Ignite';
        state.shiftHintTimer = 3.2;
        stalledThisStep = true;
      }
    } else {
      state.stallTimer = Math.max(0, state.stallTimer - dt * 2.5);
    }
  } else {
    // Disconnected (Neutral, Park, or Clutch pressed): rev freely
    state.rpm += freeRpmRate * dt;
    // Gentle idle governor
    if (effectiveThrottle < 0.03 && state.rpm < IDLE_RPM) {
      state.rpm += (IDLE_RPM - state.rpm) * Math.min(1, 6.5 * dt);
    }
    state.stallTimer = Math.max(0, state.stallTimer - dt * 3);
  }

  state.rpm = Math.max(0, Math.min(MAX_RPM, state.rpm));

  return {
    wheelDriveForceN,
    engineBrakingForceN,
    clutchEngagement,
    parkingBrakeLock: state.gear === 'P',
    stalledThisStep,
    ignitedThisStep,
  };
}
