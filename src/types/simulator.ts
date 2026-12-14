export type GearState = 'P' | 'R' | 'N' | '1' | '2' | '3' | '4' | '5' | '6';

export type SurfaceType = 'asphalt' | 'wet_asphalt' | 'gravel' | 'grass' | 'dirt';

export type CameraMode = 'chase' | 'cockpit' | 'freelook';

export type GraphicsPreset = 'low' | 'medium' | 'high' | 'ultra';

export interface ControlInputs {
  throttle: number; // 0..1
  brake: number; // 0..1
  clutch: number; // 0 (released/engaged) .. 1 (pressed/disconnected)
  handbrake: boolean;
  steeringTarget: number; // -1 (left) .. 1 (right)
  steeringFromWheel: boolean; // true when user is actively dragging wheel
  horn: boolean;
}

export interface OnFootInputs {
  moveX: number; // -1 (left) .. 1 (right) relative to camera
  moveZ: number; // -1 (back) .. 1 (forward) relative to camera
  sprint: boolean;
  jump: boolean;
}

export interface VehicleTelemetry {
  speedKmh: number;
  speedMs: number;
  rpm: number;
  gear: GearState;
  engineRunning: boolean;
  engineCranking: boolean;
  engineStalled: boolean;
  engineTempC: number;
  fuelPct: number;
  odometerKm: number;
  steeringWheelDeg: number; // -450 .. +450
  throttle: number;
  brake: number;
  clutch: number;
  clutchBitePct: number; // 0..100 effective coupling
  handbrake: boolean;
  surfaceType: SurfaceType;
  lateralG: number;
  longitudinalG: number;
  wheelSlip: number; // 0..1+
  absActive: boolean;
  headlights: 'off' | 'low' | 'high';
  leftSignal: boolean;
  rightSignal: boolean;
  signalBlinkOn: boolean;
  brakeLights: boolean;
  reverseLights: boolean;
  shiftHint: string | null;
  timeOfDayHours: number;
  playerOnFoot: boolean;
  nearCar: boolean;
  distanceToCarM: number;
}

export interface SimSettings {
  graphicsPreset: GraphicsPreset;
  timeOfDayHours: number; // 0..24
  autoTimeCycle: boolean;
  trafficEnabled: boolean;
  audioEnabled: boolean;
  audioVolume: number; // 0..1
  steeringSensitivity: number; // 0.5..1.5
  showKeyboardHints: boolean;
  carColor?: string;
  showMinimap?: boolean;
  mouseSteering?: boolean;
}

export interface SavedProgress {
  odometerKm: number;
  fuelPct: number;
  settings: SimSettings;
}

export type WheelSlot = 'fl' | 'fr' | 'rl' | 'rr';

// null = use built-in simulator wheel; '__none__' = hide wheel; otherwise nodeId in imported model
export type WheelAssignmentMap = Record<WheelSlot, string | null>;

export interface CustomVehicleTransform {
  position: [number, number, number];
  rotationDeg: [number, number, number];
  scale: number;
}

export interface CustomVehicleConfig {
  enabled: boolean;
  modelName: string;
  format: 'obj' | 'glb' | 'gltf' | 'fbx';
  transform: CustomVehicleTransform;
  wheels: WheelAssignmentMap;
  updatedAt: number;
}

export interface ModelNodeInfo {
  id: string;
  name: string;
  triangleCount: number;
  center: [number, number, number];
  size: [number, number, number];
}

export interface CustomEngineSoundConfig {
  enabled: boolean;
  fileName: string;
  format: 'wav' | 'mp3' | 'ogg';
  mimeType: string;
  baseRpm: number;
  durationSec: number;
  updatedAt: number;
}


