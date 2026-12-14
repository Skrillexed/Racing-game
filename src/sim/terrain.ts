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
 * Exact point on the outer rounded-square highway centerline for parametric angle `a` (radians).
 */
export function sampleHighwayCenterlinePoint(a: number, offset = 0): [number, number] {
  const ca = Math.cos(a);
  const sa = Math.sin(a);
  const p = 4.2;
  const r =
    (222 + offset) / Math.pow(Math.pow(Math.abs(ca), p) + Math.pow(Math.abs(sa), p), 1 / p);
  return [ca * r, sa * r];
}

/**
 * Signed distance to the rounded-square outer highway centerline (radius ~222m).
 */
export function distanceToHighwayCenterline(x: number, z: number): number {
  const halfExtent = 222;
  const cornerR = 85;
  const qx = Math.max(Math.abs(x) - (halfExtent - cornerR), 0);
  const qz = Math.max(Math.abs(z) - (halfExtent - cornerR), 0);
  const distToCorner = Math.hypot(qx, qz) - cornerR;
  const inside = Math.min(Math.max(Math.abs(x) - halfExtent, Math.abs(z) - halfExtent), 0);
  return Math.abs(distToCorner + inside);
}

/**
 * Countryside Gravel Trail Loop (NW sector): exits Outer Highway at West side and loops back onto North/South highway.
 */
export const GRAVEL_TRAIL_POINTS: [number, number][] = (() => {
  const start = sampleHighwayCenterlinePoint(Math.PI + 0.16, 4.5); // ~(-226.5, -36)
  const end = sampleHighwayCenterlinePoint(Math.PI * 1.5 - 0.34, 4.5); // ~(-79, -226)
  return [
    start,
    [-255, -62],
    [-295, -110],
    [-316, -168],
    [-306, -234],
    [-274, -282],
    [-222, -304],
    [-162, -298],
    [-116, -268],
    end,
  ];
})();

/**
 * Mountain Dirt Hill-Climb Loop (SE/NE sector): exits Outer Highway at East side and loops back onto highway.
 */
export const DIRT_TRAIL_POINTS: [number, number][] = (() => {
  const start = sampleHighwayCenterlinePoint(0.16, 4.5); // ~(226.5, 36)
  const end = sampleHighwayCenterlinePoint(Math.PI * 0.5 - 0.34, 4.5); // ~(79, 226)
  return [
    start,
    [256, 65],
    [298, 118],
    [320, 178],
    [308, 240],
    [270, 286],
    [216, 304],
    [156, 294],
    [114, 264],
    end,
  ];
})();

function distanceToPolyline(x: number, z: number, pts: [number, number][]): number {
  let minDistSq = Infinity;
  for (let i = 0; i < pts.length - 1; i++) {
    const [ax, az] = pts[i];
    const [bx, bz] = pts[i + 1];
    const vx = bx - ax;
    const vz = bz - az;
    const lenSq = vx * vx + vz * vz;
    let t = lenSq > 0 ? ((x - ax) * vx + (z - az) * vz) / lenSq : 0;
    t = Math.max(0, Math.min(1, t));
    const px = ax + t * vx;
    const pz = az + t * vz;
    const dx = x - px;
    const dz = z - pz;
    const dSq = dx * dx + dz * dz;
    if (dSq < minDistSq) minDistSq = dSq;
  }
  return Math.sqrt(minDistSq);
}

/**
 * Distance to the winding countryside gravel trail loop (NW sector).
 */
export function distanceToGravelTrail(x: number, z: number): number {
  if (x > -65 || z > -20) return 999;
  return distanceToPolyline(x, z, GRAVEL_TRAIL_POINTS);
}

/**
 * Distance to the mountain dirt hill-climb trail loop (SE/NE sector).
 */
export function distanceToDirtTrail(x: number, z: number): number {
  if (x < 65 || z < 20) return 999;
  return distanceToPolyline(x, z, DIRT_TRAIL_POINTS);
}

/**
 * Analytical terrain elevation (meters).
 * Flat inside urban core (|x|,|z| < 155), rolling hills along highway & countryside,
 * rising into natural mountain ridges around the 450m perimeter.
 */
export function getTerrainHeight(x: number, z: number): number {
  const maxAbs = Math.max(Math.abs(x), Math.abs(z));
  const radial = Math.hypot(x, z);

  // Flat urban plateau for city, parking lot, wet skidpad, gas station, and residential zone
  const urbanFade = smoothstep(155, 215, maxAbs);

  // Gentle rolling hills in mid-band (includes highway undulation)
  const hills =
    Math.sin(x * 0.014) * Math.cos(z * 0.014) * 5.2 +
    Math.sin((x + z) * 0.009) * 3.4 +
    Math.cos(x * 0.022 - z * 0.016) * 2.1;

  // Higher mountain climb in outer countryside corners
  const outerFactor = smoothstep(235, 360, radial);
  const mountainHills =
    (Math.sin(x * 0.018 + 0.6) * Math.sin(z * 0.017) * 0.5 + 0.5) * 14.0 * outerFactor;

  // Natural perimeter mountain wall beyond 370m
  const rim = smoothstep(370, 445, maxAbs) * 28.0;

  // Keep highway & trail corridors smooth and graded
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

  // 2. Dry Asphalt Parking Lot & Gas Station Forecourt (West Complex) + Connectors to x=-60 and x=-142
  if (x >= -137 && x <= -64 && z >= 16 && z <= 108) {
    return 'asphalt';
  }
  if (
    ((x >= -146 && x <= -135) || (x >= -74 && x <= -58)) &&
    ((z >= 28 && z <= 44) || (z >= 76 && z <= 92))
  ) {
    return 'asphalt';
  }

  // 3. City Downtown Grid Streets (x = -60, 0, 60; z = -60, 0, 60) + City Ring Boulevard (x = ±142, z = ±142)
  const inCityBounds = Math.abs(x) <= 148 && Math.abs(z) <= 148;
  if (inCityBounds) {
    const roadHalfW = 5.6;
    if (
      Math.abs(x) <= roadHalfW ||
      Math.abs(x - 60) <= roadHalfW ||
      Math.abs(x + 60) <= roadHalfW ||
      Math.abs(x - 142) <= roadHalfW ||
      Math.abs(x + 142) <= roadHalfW ||
      Math.abs(z) <= roadHalfW ||
      Math.abs(z - 60) <= roadHalfW ||
      Math.abs(z + 60) <= roadHalfW ||
      Math.abs(z - 142) <= roadHalfW ||
      Math.abs(z + 142) <= roadHalfW
    ) {
      return 'asphalt';
    }
  }

  // 4. Main Arterial Connectors out to Outer Highway (along x=0 and z=0 up to ±228m)
  if ((Math.abs(x) <= 6.2 && Math.abs(z) <= 228) || (Math.abs(z) <= 6.2 && Math.abs(x) <= 228)) {
    return 'asphalt';
  }

  // 5. Residential Loop (SE quadrant: connects directly to x=60, x=142, z=-60, z=-142)
  if (x >= 58 && x <= 146 && z >= -146 && z <= -58) {
    const onResX = Math.abs(x - 108) <= 4.5 || Math.abs(x - 76) <= 4.5;
    const onResZ = Math.abs(z + 108) <= 4.5 || Math.abs(z + 76) <= 4.5;
    if (onResX || onResZ) {
      return 'asphalt';
    }
  }

  // 6. Outer Highway Loop
  if (distanceToHighwayCenterline(x, z) <= 7.2) {
    return 'asphalt';
  }

  // 7. Countryside Gravel Trail Loop (NW)
  if (distanceToGravelTrail(x, z) <= 5.5 && Math.hypot(x, z) < 385) {
    return 'gravel';
  }

  // 8. Mountain Dirt Hill-Climb Loop (SE/NE)
  if (distanceToDirtTrail(x, z) <= 5.5 && Math.hypot(x, z) < 385) {
    return 'dirt';
  }

  return 'grass';
}

export function getSurfacePropertiesAt(x: number, z: number): SurfaceProperties {
  return SURFACE_PROPS[getSurfaceTypeAt(x, z)];
}
