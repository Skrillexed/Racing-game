import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import {
  ControlInputs,
  GearState,
  SurfaceType,
  VehicleTelemetry,
} from '../types/simulator';
import {
  attemptGearShift,
  computeClutchEngagement,
  createInitialDrivetrain,
  DrivetrainState,
  stepDrivetrain,
  toggleIgnition,
  WHEEL_RADIUS,
} from './drivetrain';
import {
  getSurfacePropertiesAt,
  getSurfaceTypeAt,
  getTerrainHeight,
  HALF_WORLD,
  SURFACE_PROPS,
  TERRAIN_SEGMENTS,
  WORLD_SIZE,
} from './terrain';

export interface WheelTelemetry {
  worldPos: THREE.Vector3;
  worldQuat: THREE.Quaternion;
  suspensionLength: number;
  steering: number;
  rotation: number;
  inContact: boolean;
  surface: SurfaceType;
}

export interface TrafficColliderHandle {
  body: RAPIER.RigidBody;
  collider: RAPIER.Collider;
}

const CAR_MASS = 1420;
const WHEELBASE = 2.68;
const TRACK_WIDTH = 1.62;
const SUSPENSION_REST = 0.34;
const MAX_STEER_DEG = 450;

// Reusable scratch vectors to avoid GC inside tick
const _vForward = new THREE.Vector3();
const _vRight = new THREE.Vector3();
const _vUp = new THREE.Vector3();
const _vVel = new THREE.Vector3();
const _qChassis = new THREE.Quaternion();
const _qSteer = new THREE.Quaternion();
const _qSpin = new THREE.Quaternion();
const _axisY = new THREE.Vector3(0, 1, 0);
const _axisX = new THREE.Vector3(1, 0, 0);

export class VehiclePhysicsEngine {
  public world: RAPIER.World;
  public chassisBody: RAPIER.RigidBody;
  public chassisCollider: RAPIER.Collider;
  public controller: RAPIER.DynamicRayCastVehicleController;
  public drivetrain: DrivetrainState;

  public steeringWheelDeg = 0; // -450..+450
  public odometerKm = 0;
  public lateralG = 0;
  public longitudinalG = 0;
  public bodyRollRad = 0;
  public bodyPitchRad = 0;
  public wheelSlip = 0;
  public absActive = false;
  public smoothedBrake = 0;
  public surfaceType: SurfaceType = 'asphalt';
  public lastImpactImpulse = 0;
  public suspensionBumpIntensity = 0;

  private prevLocalVelZ = 0;
  private prevLocalVelX = 0;
  private wheelSpinAngles = [0, 0, 0, 0];
  private prevSuspensionLengths = [SUSPENSION_REST, SUSPENSION_REST, SUSPENSION_REST, SUSPENSION_REST];
  private absPhase = 0;
  private spawnPos = { x: -117.3, y: 0.95, z: 25.8 };
  private spawnYaw = 0;

  public readonly wheelStates: WheelTelemetry[] = Array.from({ length: 4 }, () => ({
    worldPos: new THREE.Vector3(),
    worldQuat: new THREE.Quaternion(),
    suspensionLength: SUSPENSION_REST,
    steering: 0,
    rotation: 0,
    inContact: true,
    surface: 'asphalt',
  }));

  constructor() {
    this.world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
    this.drivetrain = createInitialDrivetrain();

    this.buildTerrainCollider();

    // Create Chassis RigidBody parked inside West Parking Complex stall facing +Z
    const startH = getTerrainHeight(this.spawnPos.x, this.spawnPos.z);
    this.spawnPos.y = startH + 0.95;

    const bodyDesc = RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(this.spawnPos.x, this.spawnPos.y, this.spawnPos.z)
      .setLinearDamping(0.015)
      .setAngularDamping(0.32)
      .setCanSleep(false);

    this.chassisBody = this.world.createRigidBody(bodyDesc);

    // Main body collider placed slightly higher while keeping COM low via ballast
    const chassisColliderDesc = RAPIER.ColliderDesc.cuboid(0.92, 0.36, 2.26)
      .setTranslation(0, 0.28, 0)
      .setMass(920)
      .setFriction(0.35)
      .setRestitution(0.06);
    this.chassisCollider = this.world.createCollider(chassisColliderDesc, this.chassisBody);

    // Low ballast collider for authentic sports sedan center-of-gravity
    const ballastDesc = RAPIER.ColliderDesc.cuboid(0.75, 0.16, 1.45)
      .setTranslation(0, -0.04, 0)
      .setMass(500)
      .setFriction(0.4)
      .setRestitution(0.02);
    this.world.createCollider(ballastDesc, this.chassisBody);

    // Cabin upper greenhouse collider (for overhead/rollover collisions)
    const cabinDesc = RAPIER.ColliderDesc.cuboid(0.76, 0.24, 1.05)
      .setTranslation(0, 0.78, -0.15)
      .setMass(0.1)
      .setFriction(0.3)
      .setRestitution(0.05);
    this.world.createCollider(cabinDesc, this.chassisBody);

    // Create Rapier Vehicle Controller
    this.controller = this.world.createVehicleController(this.chassisBody);
    this.controller.indexUpAxis = 1;
    this.controller.setIndexForwardAxis = 2;

    const halfTrack = TRACK_WIDTH * 0.5;
    const halfBase = WHEELBASE * 0.5;
    const mountY = 0.04;

    // 0: FL (+X), 1: FR (-X), 2: RL (+X), 3: RR (-X)
    const wheelMounts = [
      { x: halfTrack, y: mountY, z: halfBase },
      { x: -halfTrack, y: mountY, z: halfBase },
      { x: halfTrack, y: mountY, z: -halfBase },
      { x: -halfTrack, y: mountY, z: -halfBase },
    ];

    for (let i = 0; i < 4; i++) {
      this.controller.addWheel(
        wheelMounts[i],
        { x: 0, y: -1, z: 0 },
        { x: -1, y: 0, z: 0 },
        SUSPENSION_REST,
        WHEEL_RADIUS
      );
      this.controller.setWheelMaxSuspensionTravel(i, 0.24);
      this.controller.setWheelSuspensionStiffness(i, i < 2 ? 34 : 32);
      this.controller.setWheelSuspensionCompression(i, 4.4);
      this.controller.setWheelSuspensionRelaxation(i, 5.2);
      this.controller.setWheelMaxSuspensionForce(i, 12000);
      this.controller.setWheelFrictionSlip(i, 1.55);
      this.controller.setWheelSideFrictionStiffness(i, 1.35);
    }
  }

  private buildTerrainCollider(): void {
    const segs = TERRAIN_SEGMENTS;
    const cols = segs + 1;
    const vertices = new Float32Array(cols * cols * 3);
    const indices = new Uint32Array(segs * segs * 6);

    let vIdx = 0;
    for (let iz = 0; iz <= segs; iz++) {
      const z = -HALF_WORLD + (iz / segs) * WORLD_SIZE;
      for (let ix = 0; ix <= segs; ix++) {
        const x = -HALF_WORLD + (ix / segs) * WORLD_SIZE;
        const y = getTerrainHeight(x, z);
        vertices[vIdx++] = x;
        vertices[vIdx++] = y;
        vertices[vIdx++] = z;
      }
    }

    let iIdx = 0;
    for (let iz = 0; iz < segs; iz++) {
      for (let ix = 0; ix < segs; ix++) {
        const a = iz * cols + ix;
        const b = a + 1;
        const c = a + cols;
        const d = c + 1;
        indices[iIdx++] = a;
        indices[iIdx++] = c;
        indices[iIdx++] = b;
        indices[iIdx++] = b;
        indices[iIdx++] = c;
        indices[iIdx++] = d;
      }
    }

    const terrainColliderDesc = RAPIER.ColliderDesc.trimesh(vertices, indices)
      .setFriction(0.85)
      .setRestitution(0.05);
    this.world.createCollider(terrainColliderDesc);
  }

  public addStaticBoxCollider(
    cx: number,
    cy: number,
    cz: number,
    hx: number,
    hy: number,
    hz: number,
    rotY = 0
  ): RAPIER.Collider {
    const halfY = rotY * 0.5;
    const desc = RAPIER.ColliderDesc.cuboid(hx, hy, hz)
      .setTranslation(cx, cy, cz)
      .setRotation({ x: 0, y: Math.sin(halfY), z: 0, w: Math.cos(halfY) })
      .setFriction(0.5)
      .setRestitution(0.15);
    return this.world.createCollider(desc);
  }

  public addStaticCylinderCollider(
    cx: number,
    cy: number,
    cz: number,
    halfHeight: number,
    radius: number
  ): RAPIER.Collider {
    const desc = RAPIER.ColliderDesc.cylinder(halfHeight, radius)
      .setTranslation(cx, cy, cz)
      .setFriction(0.5)
      .setRestitution(0.15);
    return this.world.createCollider(desc);
  }

  public createDynamicTrafficBody(
    x: number,
    y: number,
    z: number,
    massKg = 1150,
    halfHeight = 0.50
  ): TrafficColliderHandle {
    const bodyDesc = RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(x, y, z)
      .setLinearDamping(0.45)
      .setAngularDamping(2.0)
      .setCanSleep(false);
    const body = this.world.createRigidBody(bodyDesc);
    body.setEnabledRotations(false, true, false, true);
    const colDesc = RAPIER.ColliderDesc.cuboid(0.90, halfHeight, 2.18)
      .setTranslation(0, halfHeight, 0)
      .setMass(massKg)
      .setFriction(0.14)
      .setRestitution(0.16);
    const collider = this.world.createCollider(colDesc, body);
    return { body, collider };
  }

  public isTouchingPlayerChassis(otherCollider: RAPIER.Collider): boolean {
    let touching = false;
    this.world.contactPair(this.chassisCollider, otherCollider, (manifold) => {
      if (manifold.numSolverContacts() > 0 || manifold.numContacts() > 0) {
        touching = true;
      }
    });
    return touching;
  }

  public shiftGear(target: GearState, clutchPedal: number, brakePedal: number): boolean {
    const speedMs = this.getForwardSpeedMs();
    const res = attemptGearShift(this.drivetrain, target, clutchPedal, speedMs, brakePedal);
    return res.shifted;
  }

  public toggleEngineIgnition(clutchPedal: number): 'started' | 'stopped' | 'blocked' {
    return toggleIgnition(this.drivetrain, clutchPedal);
  }

  public resetVehicle(x?: number, z?: number, yawRad?: number): void {
    const rx = x ?? this.spawnPos.x;
    const rz = z ?? this.spawnPos.z;
    const ryaw = yawRad ?? this.spawnYaw;
    const rh = getTerrainHeight(rx, rz) + 0.95;

    this.chassisBody.setTranslation({ x: rx, y: rh, z: rz }, true);
    const halfY = ryaw * 0.5;
    this.chassisBody.setRotation({ x: 0, y: Math.sin(halfY), z: 0, w: Math.cos(halfY) }, true);
    this.chassisBody.setLinvel({ x: 0, y: 0, z: 0 }, true);
    this.chassisBody.setAngvel({ x: 0, y: 0, z: 0 }, true);

    this.steeringWheelDeg = 0;
    this.lateralG = 0;
    this.longitudinalG = 0;
    this.bodyRollRad = 0;
    this.bodyPitchRad = 0;
    this.wheelSlip = 0;
    this.smoothedBrake = 0;
    this.prevLocalVelX = 0;
    this.prevLocalVelZ = 0;
    this.drivetrain.gear = this.drivetrain.engineRunning ? 'N' : 'P';
    this.surfaceType = getSurfaceTypeAt(rx, rz);
  }

  public getForwardSpeedMs(): number {
    const r = this.chassisBody.rotation();
    _qChassis.set(r.x, r.y, r.z, r.w);
    _vForward.set(0, 0, 1).applyQuaternion(_qChassis);
    const v = this.chassisBody.linvel();
    _vVel.set(v.x, v.y, v.z);
    return _vVel.dot(_vForward);
  }

  public step(
    dt: number,
    inputs: ControlInputs,
    steeringSensitivity = 1.0
  ): void {
    const clampedDt = Math.min(dt, 0.05);
    if (clampedDt <= 0) return;

    const pos = this.chassisBody.translation();
    const rot = this.chassisBody.rotation();
    _qChassis.set(rot.x, rot.y, rot.z, rot.w);

    _vForward.set(0, 0, 1).applyQuaternion(_qChassis).normalize();
    _vRight.set(-1, 0, 0).applyQuaternion(_qChassis).normalize();
    _vUp.set(0, 1, 0).applyQuaternion(_qChassis).normalize();

    const linvel = this.chassisBody.linvel();
    _vVel.set(linvel.x, linvel.y, linvel.z);

    const speedMs = _vVel.length();
    const forwardSpeedMs = _vVel.dot(_vForward);
    const lateralSpeedMs = _vVel.dot(_vRight);
    const speedKmh = speedMs * 3.6;

    // 1. Steering wheel input + speed-dependent self-centering
    // Notice: steeringTarget < 0 is LEFT, > 0 is RIGHT
    if (inputs.steeringFromWheel) {
      const targetDeg = inputs.steeringTarget * MAX_STEER_DEG;
      this.steeringWheelDeg += (targetDeg - this.steeringWheelDeg) * Math.min(1, 22 * clampedDt);
    } else if (Math.abs(inputs.steeringTarget) > 0.02) {
      const steerSpeed = (520 * steeringSensitivity) / (1 + speedKmh * 0.008);
      const targetDeg = inputs.steeringTarget * MAX_STEER_DEG;
      const diff = targetDeg - this.steeringWheelDeg;
      const stepDeg = Math.sign(diff) * Math.min(Math.abs(diff), steerSpeed * clampedDt);
      this.steeringWheelDeg += stepDeg;
    } else {
      // Smooth self-aligning return toward center (stronger as speed rises, gentle at standstill)
      const returnRate = 175 + Math.min(480, speedKmh * 11.5);
      if (Math.abs(this.steeringWheelDeg) <= returnRate * clampedDt) {
        this.steeringWheelDeg = 0;
      } else {
        this.steeringWheelDeg -= Math.sign(this.steeringWheelDeg) * returnRate * clampedDt;
      }
    }
    this.steeringWheelDeg = THREE.MathUtils.clamp(this.steeringWheelDeg, -MAX_STEER_DEG, MAX_STEER_DEG);

    // Convert steering wheel angle to front road wheel angle (with speed sensitivity & Ackermann)
    const steerNorm = -this.steeringWheelDeg / MAX_STEER_DEG; // + = left (+X) in Rapier local frame
    const speedAttenuation = 1 / (1 + Math.abs(forwardSpeedMs) * 0.044);
    const centerSteerRad = steerNorm * 0.56 * speedAttenuation;

    let leftSteerRad = centerSteerRad;
    let rightSteerRad = centerSteerRad;
    if (Math.abs(centerSteerRad) > 0.005) {
      const turnRadius = WHEELBASE / Math.tan(Math.abs(centerSteerRad));
      const inner = Math.atan(WHEELBASE / Math.max(1.4, turnRadius - TRACK_WIDTH * 0.5));
      const outer = Math.atan(WHEELBASE / (turnRadius + TRACK_WIDTH * 0.5));
      if (centerSteerRad > 0) {
        leftSteerRad = inner;
        rightSteerRad = outer;
      } else {
        leftSteerRad = -outer;
        rightSteerRad = -inner;
      }
    }

    // 2. Step Manual Transmission & Engine
    const driveRes = stepDrivetrain(
      this.drivetrain,
      clampedDt,
      inputs.throttle,
      inputs.clutch,
      forwardSpeedMs,
      inputs.brake
    );

    // 3. Determine Surface Friction under each wheel
    let dominantSurface: SurfaceType = getSurfaceTypeAt(pos.x, pos.z);
    let maxBump = 0;
    let avgGrip = 0;

    for (let i = 0; i < 4; i++) {
      const cp = this.controller.wheelIsInContact(i)
        ? this.controller.wheelContactPoint(i)
        : null;
      const sx = cp ? cp.x : pos.x;
      const sz = cp ? cp.z : pos.z;
      const surfProps = getSurfacePropertiesAt(sx, sz);
      if (i === 2) dominantSurface = surfProps.surface;

      // Handbrake: when moving, release rear lateral bite smoothly for a controllable slide;
      // when stopped/crawling, keep full holding lock.
      const isRear = i >= 2;
      const movingDriftHb = inputs.handbrake && speedMs > 2.0;
      const handbrakeLateralScale = isRear && inputs.handbrake ? (movingDriftHb ? 0.14 : 0.25) : 1.0;
      const handbrakeLongScale = isRear && movingDriftHb ? 0.65 : 1.0;

      // Understeer / Oversteer dynamic grip tuning:
      // High throttle on low grip surfaces slightly reduces rear lateral grip (power oversteer)
      const powerSlipScale =
        isRear && driveRes.wheelDriveForceN > 2800 && surfProps.tireFriction < 1.1 ? 0.78 : 1.0;

      this.controller.setWheelFrictionSlip(i, surfProps.tireFriction * handbrakeLongScale);
      this.controller.setWheelSideFrictionStiffness(
        i,
        surfProps.sideFriction * handbrakeLateralScale * powerSlipScale
      );

      avgGrip += surfProps.tireFriction;
      maxBump = Math.max(maxBump, surfProps.bumpIntensity);
    }
    avgGrip *= 0.25;
    this.surfaceType = dominantSurface;

    // 4. Smooth Hydraulic Brakes + ABS + Park Lock
    const brakeRate = inputs.brake > this.smoothedBrake ? 16 : 12;
    this.smoothedBrake = THREE.MathUtils.damp(this.smoothedBrake, inputs.brake, brakeRate, clampedDt);
    if (inputs.brake === 0 && this.smoothedBrake < 0.005) {
      this.smoothedBrake = 0;
    }

    this.absPhase += clampedDt * 26;
    const lowGrip = avgGrip < 1.1;
    this.absActive = this.smoothedBrake > 0.75 && speedKmh > 14 && !inputs.handbrake;
    const absMod = this.absActive ? (lowGrip ? 0.65 + 0.35 * Math.sin(this.absPhase) : 0.85 + 0.15 * Math.sin(this.absPhase)) : 1.0;

    const maxBrakeTorque = 58 * absMod; // Rapier wheelBrake impulse scale
    const frontBrake = this.smoothedBrake * maxBrakeTorque * 1.15;
    const movingDriftHb = inputs.handbrake && speedMs > 2.0;
    const rearBrake = inputs.handbrake
      ? (movingDriftHb ? 22 : 95)
      : this.smoothedBrake * maxBrakeTorque * 0.85;
    const parkBrake = driveRes.parkingBrakeLock ? 120 : 0;

    this.controller.setWheelSteering(0, leftSteerRad);
    this.controller.setWheelSteering(1, rightSteerRad);

    this.controller.setWheelBrake(0, frontBrake + parkBrake);
    this.controller.setWheelBrake(1, frontBrake + parkBrake);
    this.controller.setWheelBrake(2, rearBrake + parkBrake);
    this.controller.setWheelBrake(3, rearBrake + parkBrake);

    // 5. Apply Drivetrain Force to Rear Wheels (RWD)
    // Scale down Rapier's wheelEngineForce to realistic m/s^2 acceleration for 1420 kg mass
    // Note: Rapier DynamicRayCastVehicleController applies engineForce as direct force in Newtons divided by wheel count or scaled internally.
    const tractionLimitN = CAR_MASS * 9.81 * 0.55 * avgGrip;
    const rawDriveN = driveRes.wheelDriveForceN + driveRes.engineBrakingForceN;
    const clampedDriveN = THREE.MathUtils.clamp(rawDriveN, -tractionLimitN * 1.35, tractionLimitN * 1.35);

    // Split across rear axle (wheels 2 & 3)
    const perRearWheelN = clampedDriveN * 0.5;
    this.controller.setWheelEngineForce(0, 0);
    this.controller.setWheelEngineForce(1, 0);
    this.controller.setWheelEngineForce(2, perRearWheelN);
    this.controller.setWheelEngineForce(3, perRearWheelN);

    // Gentle yaw-initiation assist when holding handbrake + steering while moving so the tail steps out cleanly
    if (movingDriftHb && speedMs > 2.5 && Math.abs(steerNorm) > 0.06) {
      const driftTorque = steerNorm * Math.min(1, speedMs / 16) * CAR_MASS * 1.35 * clampedDt;
      this.chassisBody.applyTorqueImpulse({ x: 0, y: driftTorque, z: 0 }, true);
    }

    // 6. Aerodynamic Drag, Rolling Resistance, Cornering Speed Loss & Off-Road Micro-Bumps
    const surfaceInfo = SURFACE_PROPS[dominantSurface];
    if (speedMs > 0.05) {
      const aeroDragN = 0.5 * 1.225 * 0.68 * speedMs * speedMs;
      const rollingResN = surfaceInfo.rollingResistance * CAR_MASS * 9.81;
      // Cornering scrub drag: sharp turns bleed forward momentum naturally (softened while handbrake drifting so slides carry momentum)
      const scrubScale = movingDriftHb ? 0.42 : 1.0;
      const lateralScrubN = Math.abs(lateralSpeedMs) * speedMs * 42 * scrubScale * (1 + Math.abs(steerNorm));
      const totalDragN = aeroDragN + rollingResN + lateralScrubN;

      const dragDir = _vVel.clone().normalize().multiplyScalar(-totalDragN * clampedDt);
      this.chassisBody.applyImpulse(
        { x: dragDir.x, y: dragDir.y, z: dragDir.z },
        true
      );
    }

    // Off-road surface micro-bumps applied gently to chassis when moving over gravel/dirt/grass
    if (maxBump > 0 && speedMs > 1.5) {
      const bump =
        Math.sin(pos.x * 1.9 + pos.z * 1.7) *
        Math.cos(pos.z * 2.3) *
        maxBump *
        Math.min(1, speedMs / 15) *
        CAR_MASS *
        1.1;
      this.chassisBody.applyImpulse({ x: 0, y: bump * clampedDt, z: 0 }, true);
      this.suspensionBumpIntensity = Math.min(1, maxBump * 14 * Math.min(1, speedMs / 12));
    } else {
      this.suspensionBumpIntensity *= Math.exp(-8 * clampedDt);
    }

    // 7. Step Rapier Vehicle & Physics World
    // Exclude chassis collider from wheel raycasts!
    this.controller.updateVehicle(clampedDt, undefined, undefined, (col) => {
      return col.parent()?.handle !== this.chassisBody.handle;
    });
    this.world.timestep = clampedDt;
    this.world.step();

    // 8. Measure Post-Step Acceleration, Weight Transfer, Body Roll & Tire Slip
    const postPos = this.chassisBody.translation();
    const postLin = this.chassisBody.linvel();
    const postRot = this.chassisBody.rotation();
    _qChassis.set(postRot.x, postRot.y, postRot.z, postRot.w);
    _vForward.set(0, 0, 1).applyQuaternion(_qChassis).normalize();
    _vRight.set(-1, 0, 0).applyQuaternion(_qChassis).normalize();
    _vVel.set(postLin.x, postLin.y, postLin.z);

    const newLocalVelZ = _vVel.dot(_vForward);
    const newLocalVelX = _vVel.dot(_vRight);

    const instLongG = (newLocalVelZ - this.prevLocalVelZ) / (9.81 * clampedDt);
    const instLatG = (newLocalVelX - this.prevLocalVelX) / (9.81 * clampedDt);
    // Include centripetal G from yaw rate * forward speed for clean steady-state cornering G
    const angVel = this.chassisBody.angvel();
    const centripetalLatG = (angVel.y * newLocalVelZ) / 9.81;
    const totalLatG = THREE.MathUtils.clamp(instLatG * 0.35 + centripetalLatG * 0.85, -2.2, 2.2);

    this.longitudinalG = THREE.MathUtils.damp(this.longitudinalG, THREE.MathUtils.clamp(instLongG, -2.0, 2.0), 10, clampedDt);
    this.lateralG = THREE.MathUtils.damp(this.lateralG, totalLatG, 10, clampedDt);

    this.prevLocalVelZ = newLocalVelZ;
    this.prevLocalVelX = newLocalVelX;

    // Visual body roll & pitch (spring-damped suspension weight transfer)
    const targetRoll = THREE.MathUtils.clamp(-this.lateralG * 0.058, -0.09, 0.09);
    const targetPitch = THREE.MathUtils.clamp(-this.longitudinalG * 0.042, -0.065, 0.065);
    this.bodyRollRad = THREE.MathUtils.damp(this.bodyRollRad, targetRoll, 9, clampedDt);
    this.bodyPitchRad = THREE.MathUtils.damp(this.bodyPitchRad, targetPitch, 9, clampedDt);

    // Tire slip calculation (lateral drift angle + wheel spin excess)
    const lateralSlipRatio = speedMs > 2.2 ? Math.min(1, Math.abs(newLocalVelX) / Math.max(3.5, Math.abs(newLocalVelZ) * 0.55)) : 0;
    const wheelSpinExcess = Math.max(0, (Math.abs(rawDriveN) - tractionLimitN * 0.92) / Math.max(500, tractionLimitN));
    const handbrakeSlip = inputs.handbrake && speedMs > 2.5 ? 0.75 : 0;
    const targetSlip = THREE.MathUtils.clamp(Math.max(lateralSlipRatio, wheelSpinExcess, handbrakeSlip), 0, 1);
    this.wheelSlip = THREE.MathUtils.damp(this.wheelSlip, targetSlip, 12, clampedDt);

    // Odometer tracking (km)
    this.odometerKm += (speedMs * clampedDt) / 1000;

    // Detect sharp suspension hits for audio thud
    let impactImpulse = 0;
    for (let i = 0; i < 4; i++) {
      const suspLen = this.controller.wheelSuspensionLength(i) ?? SUSPENSION_REST;
      const suspVel = Math.abs(suspLen - this.prevSuspensionLengths[i]) / clampedDt;
      if (suspVel > 1.35) {
        impactImpulse = Math.max(impactImpulse, Math.min(1, (suspVel - 1.35) * 0.5));
      }
      this.prevSuspensionLengths[i] = suspLen;

      // Update wheel transforms for renderer
      const conn = this.controller.wheelChassisConnectionPointCs(i);
      const steer = this.controller.wheelSteering(i) ?? 0;
      const inContact = this.controller.wheelIsInContact(i);
      const hp = this.controller.wheelChassisConnectionPointCs(i);

      if (conn && hp) {
        const localOffset = new THREE.Vector3(
          conn.x,
          conn.y - suspLen,
          conn.z
        ).applyQuaternion(_qChassis);
        this.wheelStates[i].worldPos.set(
          postPos.x + localOffset.x,
          postPos.y + localOffset.y,
          postPos.z + localOffset.z
        );
      }

      // Spin wheel visually according to road speed + wheelspin when accelerating
      const spinSpeed =
        (newLocalVelZ / WHEEL_RADIUS) +
        (i >= 2 ? wheelSpinExcess * 18 * Math.sign(rawDriveN || 1) : 0);
      this.wheelSpinAngles[i] = (this.wheelSpinAngles[i] + spinSpeed * clampedDt) % (Math.PI * 2);

      _qSteer.setFromAxisAngle(_axisY, steer);
      _qSpin.setFromAxisAngle(_axisX, this.wheelSpinAngles[i]);
      this.wheelStates[i].worldQuat.copy(_qChassis).multiply(_qSteer).multiply(_qSpin);
      this.wheelStates[i].suspensionLength = suspLen;
      this.wheelStates[i].steering = steer;
      this.wheelStates[i].rotation = this.wheelSpinAngles[i];
      this.wheelStates[i].inContact = inContact;
      this.wheelStates[i].surface = dominantSurface;
    }
    this.lastImpactImpulse = impactImpulse;
  }

  public getTelemetry(
    inputs: ControlInputs,
    lights: {
      headlights: 'off' | 'low' | 'high';
      leftSignal: boolean;
      rightSignal: boolean;
      signalBlinkOn: boolean;
    },
    timeOfDayHours: number
  ): VehicleTelemetry {
    const lin = this.chassisBody.linvel();
    const speedMs = Math.hypot(lin.x, lin.y, lin.z);
    const speedKmh = speedMs * 3.6;
    const clutchBitePct = Math.round(computeClutchEngagement(inputs.clutch) * 100);

    return {
      speedKmh,
      speedMs,
      rpm: this.drivetrain.rpm,
      gear: this.drivetrain.gear,
      engineRunning: this.drivetrain.engineRunning,
      engineCranking: this.drivetrain.engineCranking,
      engineStalled: this.drivetrain.engineStalled,
      engineTempC: this.drivetrain.engineTempC,
      fuelPct: this.drivetrain.fuelPct,
      odometerKm: this.odometerKm,
      steeringWheelDeg: this.steeringWheelDeg,
      throttle: inputs.throttle,
      brake: this.smoothedBrake,
      clutch: inputs.clutch,
      clutchBitePct,
      handbrake: inputs.handbrake,
      surfaceType: this.surfaceType,
      lateralG: this.lateralG,
      longitudinalG: this.longitudinalG,
      wheelSlip: this.wheelSlip,
      absActive: this.absActive,
      headlights: lights.headlights,
      leftSignal: lights.leftSignal,
      rightSignal: lights.rightSignal,
      signalBlinkOn: lights.signalBlinkOn,
      brakeLights: this.smoothedBrake > 0.04 || inputs.handbrake,
      reverseLights: this.drivetrain.gear === 'R' && this.drivetrain.engineRunning,
      shiftHint: this.drivetrain.shiftHint,
      timeOfDayHours,
      playerOnFoot: false,
      nearCar: true,
      distanceToCarM: 0,
    };
  }
}
