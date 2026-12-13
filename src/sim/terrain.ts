import { SurfaceType } from '../types/simulator';

export const WORLD_SIZE = 900;
export const HALF_WORLD = WORLD_SIZE / 2;
export const TERRAIN_SEGMENTS = 150; // 6m grid resolution — crisp & fast on mobile

export interface SurfaceProperties {
  surface: SurfaceType;
  tireFriction: number; // Rapier wheelFrictionSlip / grip multiplier
  sideFriction: number; // Lateral grip stiffness
  rollingResistance: number; // C_rr
  bumpIntensity: number; // Micro-roughness vertical noise amplitude
}

export const SURFACE_PROPS: Record<SurfaceType, SurfaceProperties> = {
  asphalt: {
    surface: 'asphalt',
    tireFriction: 1.55,
    sideFriction: 1.35,
    rollingResistance: 0.013,
    bumpIntensity: 0.0,
  },
  wet_asphalt: {
    surface: 'wet_asphalt',
    tireFriction: 0.92,
    sideFriction: 0.78,
    rollingResistance: 0.017,
    bumpIntensity: 0.0,
  },
  gravel: {
    surface: 'gravel',
    tireFriction: 0.86,
    sideFriction: 0.72,
    rollingResistance: 0.036,
    bumpIntensity: 0.025,
  },
  dirt: {
    surface: 'dirt',
    tireFriction: 0.76,
    sideFriction: 0.64,
    rollingResistance: 0.048,
    bumpIntensity: 0.04,
  },
  grass: {
    surface: 'grass',
    tireFriction: 0.62,
    sideFriction: 0.52,
    rollingResistance: 0.064,
    bumpIntensity: 0.055,
  },
};

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * Signed distance to the rounded-square outer highway centerline (radius ~220m).
 */
export function distanceToHighwayCenterline(x: number, z: number): number {
  // Superellipse / rounded box around 220m
  const halfExtent = 220;
  const cornerR = 85;
  const qx = Math.max(Math.abs(x) - (halfExtent - cornerR), 0);
  const qz = Math.max(Math.abs(z) - (halfExtent - cornerR), 0);
  const distToCorner = Math.hypot(qx, qz) - cornerR;
  const inside = Math.min(Math.max(Math.abs(x) - halfExtent, Math.abs(z) - halfExtent), 0);
  return Math.abs(distToCorner + inside);
}

/**
 * Distance to the winding countryside gravel trail (West/North-West sector).
 */
export function distanceToGravelTrail(x: number, z: number): number {
  // Trail runs from (-220, -30) -> (-340, -140) -> (-310, -290) -> (-180, -330)
  if (x > -205 || z > 10) return 999;
  const targetZ = -30 + ((x + 220) / -130) * -230 + Math.sin((x + 220) * 0.03) * 35;
  return Math.abs(z - targetZ);
}

/**
 * Distance to the mountain dirt hill-climb trail (East/North-East sector).
 */
export function distanceToDirtTrail(x: number, z: number): number {
  // Trail runs from (220, 20) -> (345, 110) -> (320, 260) -> (180, 320)
  if (x < 205 || z < -10) return 999;
  const targetZ = 20 + ((x - 220) / 130) * 210 + Math.cos((x - 220) * 0.025) * 32;
  return Math.abs(z - targetZ);
}

/**
 * Analytical terrain elevation (meters).
 * Flat inside urban core (|x|,|z| < 155), rolling hills along highway & countryside,
 * rising into natural mountain ridges around the 450m perimeter.
 */
export function getTerrainHeight(x: number, z: number): number {
  const maxAbs = Math.max(Math.abs(x), Math.abs(z));
  const radial = Math.hypot(x, z);

  // Flat urban plateau for city, parking lot, wet skidpad, and residential zone
  const urbanFade = smoothstep(155, 215, maxAbs);

  // Gentle rolling hills in mid-band (includes highway undulation)
  const hills =
    Math.sin(x * 0.014) * Math.cos(z * 0.014) * 5.2 +
    Math.sin((x + z) * 0.009) * 3.4 +
    Math.cos(x * 0.022 - z * 0.016) * 2.1;

  // Higher mountain climb in NE & NW countryside corners
  const outerFactor = smoothstep(235, 360, radial);
  const mountainHills =
    (Math.sin(x * 0.018 + 0.6) * Math.sin(z * 0.017) * 0.5 + 0.5) * 14.0 * outerFactor;

  // Natural perimeter mountain wall beyond 370m
  const rim = smoothstep(370, 445, maxAbs) * 28.0;

  // Keep gravel & dirt trails smooth and graded (flatten local ripples on trails)
  const dHighway = distanceToHighwayCenterline(x, z);
  const highwaySmooth = 1 - 0.35 * (1 - smoothstep(6, 18, dHighway));

  return (hills * highwaySmooth + mountainHills) * urbanFade + rim;
}

/**
 * Determines exact road/off-road surface type at world position (x, z).
 */
export function getSurfaceTypeAt(x: number, z: number): SurfaceType {
  // 1. Wet Asphalt Skidpad inside the West Parking Complex
  if (x >= -132 && x <= -76 && z >= 62 && z <= 106) {
    return 'wet_asphalt';
  }

  // 2. Dry Asphalt Parking Lot (West Complex)
  if (x >= -136 && x <= -72 && z >= 16 && z <= 108) {
    return 'asphalt';
  }

  // 3. City Downtown Grid Streets (x = -60, 0, 60; z = -60, 0, 60) within [-130..130]
  const inCityBounds = Math.abs(x) <= 132 && Math.abs(z) <= 132;
  if (inCityBounds) {
    const roadHalfW = 5.6;
    if (
      Math.abs(x) <= roadHalfW ||
      Math.abs(x - 60) <= roadHalfW ||
      Math.abs(x + 60) <= roadHalfW ||
      Math.abs(z) <= roadHalfW ||
      Math.abs(z - 60) <= roadHalfW ||
      Math.abs(z + 60) <= roadHalfW
    ) {
      return 'asphalt';
    }
  }

  // 4. Main Arterial Connectors out to Highway (along x=0 and z=0 up to ±228m)
  if ((Math.abs(x) <= 6.2 && Math.abs(z) <= 228) || (Math.abs(z) <= 6.2 && Math.abs(x) <= 228)) {
    return 'asphalt';
  }

  // 5. Residential Loop (South-East quadrant: x in [72..145], z in [-145..-72])
  if (x >= 70 && x <= 148 && z >= -148 && z <= -70) {
    const onLoopX = Math.abs(x - 108) <= 4.5 && z >= -136 && z <= -82;
    const onLoopZ = Math.abs(z + 108) <= 4.5 && x >= 74 && x <= 140;
    const onOuterRingX = (Math.abs(x - 138) <= 4.5 || Math.abs(x - 76) <= 4.5) && z >= -138 && z <= -76;
    const onOuterRingZ = (Math.abs(z + 138) <= 4.5 || Math.abs(z + 76) <= 4.5) && x >= 76 && x <= 138;
    if (onLoopX || onLoopZ || onOuterRingX || onOuterRingZ) {
      return 'asphalt';
    }
  }

  // 6. Outer Highway Loop
  if (distanceToHighwayCenterline(x, z) <= 7.2) {
    return 'asphalt';
  }

  // 7. Countryside Gravel Trail (NW)
  if (distanceToGravelTrail(x, z) <= 5.5 && Math.hypot(x, z) < 385) {
    return 'gravel';
  }

  // 8. Mountain Dirt Hill Climb (SE)
  if (distanceToDirtTrail(x, z) <= 5.5 && Math.hypot(x, z) < 385) {
    return 'dirt';
  }

  return 'grass';
}

export function getSurfacePropertiesAt(x: number, z: number): SurfaceProperties {
  return SURFACE_PROPS[getSurfaceTypeAt(x, z)];
}
