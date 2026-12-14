import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import {
  CameraMode,
  ControlInputs,
  CustomEngineSoundConfig,
  CustomVehicleConfig,
  GearState,
  GraphicsPreset,
  ModelNodeInfo,
  OnFootInputs,
  SimSettings,
  VehicleTelemetry,
} from '../types/simulator';
import { AudioSpatialState, VehicleAudioEngine } from './audioEngine';
import { buildCarVisualRig, CarVisualRig } from './carMesh';
import { buildCharacterVisualRig, CharacterVisualRig } from './characterMesh';
import {
  bundleToStagedInputs,
  disposeObject3D,
  loadImportedVehicleModel,
} from './modelImporter';
import {
  clearImportedModelBundle,
  loadCustomVehicleConfig,
  loadImportedModelBundle,
  saveCustomVehicleConfig,
} from './modelStorage';
import {
  clearEngineSoundFromDb,
  loadEngineSoundConfig,
  loadEngineSoundFromDb,
  saveEngineSoundConfig,
} from './soundStorage';
import { getSurfaceTypeAt, getTerrainHeight, HALF_WORLD } from './terrain';
import { VehiclePhysicsEngine } from './vehiclePhysics';
import { buildOpenWorld, WorldController } from './worldBuilder';

export interface RadarState {
  carX: number;
  carZ: number;
  carYawRad: number;
  parkedCar?: { x: number; z: number };
  traffic: { x: number; z: number }[];
}

const _vCarPos = new THREE.Vector3();
const _qCarRot = new THREE.Quaternion();
const _vForward = new THREE.Vector3();
const _vCamTarget = new THREE.Vector3();
const _vDesiredCamPos = new THREE.Vector3();
const _vLookAt = new THREE.Vector3();
const _vUpOffset = new THREE.Vector3(0, 2.35, 0);
const _vLookOffset = new THREE.Vector3(0, 0.95, 0);
const _vRightVec = new THREE.Vector3();
const _vLocalLook = new THREE.Vector3();
const _mSkid = new THREE.Matrix4();
const _qSkid = new THREE.Quaternion();
const _vSkidPos = new THREE.Vector3();
const _vSkidScale = new THREE.Vector3(1, 1, 1);
const _vSkidZero = new THREE.Vector3(0, 0, 0);
const _axisYSkid = new THREE.Vector3(0, 1, 0);
const _vCamToCar = new THREE.Vector3();
const _vCamRight = new THREE.Vector3();
const _audioSpatial: AudioSpatialState = {
  pan: 0,
  distanceM: 5,
  rearAspect: 0.85,
  inCockpit: false,
  lateralG: 0,
};

export interface SimulatorCallbacks {
  onTelemetry: (t: VehicleTelemetry) => void;
  onReady: () => void;
  onError: (msg: string) => void;
  onCustomVehicleChange?: (config: CustomVehicleConfig | null) => void;
  onEngineSoundChange?: (config: CustomEngineSoundConfig | null) => void;
}

export class SimulatorCore {
  private container: HTMLElement;
  private callbacks: SimulatorCallbacks;
  private renderer!: THREE.WebGLRenderer;
  private scene!: THREE.Scene;
  private camera!: THREE.PerspectiveCamera;
  private physics!: VehiclePhysicsEngine;
  private carRig!: CarVisualRig;
  private characterRig!: CharacterVisualRig;
  private worldCtrl!: WorldController;
  public audio: VehicleAudioEngine;

  private isSoftwareGl = false;
  private disposed = false;
  private paused = false;
  private frameId = 0;
  private lastTimeMs = 0;
  private physicsAccum = 0;
  private telemetryAccum = 0;
  private signalTimer = 0;
  private signalBlinkOn = false;

  public cameraMode: CameraMode = 'chase';
  public playerOnFoot = false;
  public settings: SimSettings;
  public inputs: ControlInputs = {
    throttle: 0,
    brake: 0,
    clutch: 0,
    handbrake: false,
    steeringTarget: 0,
    steeringFromWheel: false,
    horn: false,
  };
  public onFootInputs: OnFootInputs = {
    moveX: 0,
    moveZ: 0,
    sprint: false,
    jump: false,
  };
  public lights = {
    headlights: 'off' as 'off' | 'low' | 'high',
    leftSignal: false,
    rightSignal: false,
  };

  // Character state
  private charPos = new THREE.Vector3();
  private charVel = new THREE.Vector3();
  private charVelY = 0;
  private charYaw = 0;
  private charGrounded = true;
  private charCamYaw = 0;
  private charCamPitch = 0.24;
  private charCamDist = 3.8;
  private charRay!: RAPIER.Ray;
  private exitHintTimer = 0;

  // Camera state
  private smoothCamPos = new THREE.Vector3(0, 4, -28);
  private smoothLookAt = new THREE.Vector3(0, 1, -20);
  private freeYaw = 0.6;
  private freePitch = 0.28;
  private freeDist = 7.5;
  private chaseYawOffset = 0;
  private chasePitchOffset = 0;
  private chaseDistScale = 1.0;
  private chaseOrbitHoldTimer = 0;
  private cockpitYawOffset = 0;
  private cockpitPitchOffset = 0;
  private cockpitLookHoldTimer = 0;

  // GPU Post-Processing (Bloom for lights & sky sun glow)
  private composer: EffectComposer | null = null;
  private bloomPass: UnrealBloomPass | null = null;
  private useComposer = false;

  // Tire Smoke / Dust Particles (Ring buffer)
  private particleCount = 110;
  private particlePos!: Float32Array;
  private particleLife!: Float32Array;
  private particlePoints!: THREE.Points;
  private particleCursor = 0;

  // Persistent Tire Skid Marks (Ring-buffered InstancedMesh)
  private skidCount = 360;
  private skidMesh!: THREE.InstancedMesh;
  private skidCursor = 0;
  private lastSkidPos = [
    new THREE.Vector3(0, -999, 0),
    new THREE.Vector3(0, -999, 0),
    new THREE.Vector3(0, -999, 0),
    new THREE.Vector3(0, -999, 0),
  ];

  // Active Custom 3D Vehicle Model State
  private customSourceRoot: THREE.Group | null = null;
  private customNodes: ModelNodeInfo[] = [];
  private customConfig: CustomVehicleConfig | null = null;
  private customSoundConfig: CustomEngineSoundConfig | null = null;

  constructor(
    container: HTMLElement,
    initialSettings: SimSettings,
    initialOdometerKm: number,
    initialFuelPct: number,
    callbacks: SimulatorCallbacks
  ) {
    this.container = container;
    this.settings = { ...initialSettings };
    this.callbacks = callbacks;
    this.audio = new VehicleAudioEngine();
    this.audio.setSettings(initialSettings.audioEnabled, initialSettings.audioVolume);

    this.init(initialOdometerKm, initialFuelPct).catch((err) => {
      console.error(err);
      this.callbacks.onError(err instanceof Error ? err.message : 'Failed to initialize 3D engine');
    });
  }

  private detectSoftwareWebGL(): boolean {
    try {
      const c = document.createElement('canvas');
      const gl = c.getContext('webgl2');
      if (!gl) return true;
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
      const gpu = String(gl.getParameter(param));
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    } catch {
      return true;
    }
  }

  private async init(initialOdometerKm: number, initialFuelPct: number): Promise<void> {
    await RAPIER.init();
    if (this.disposed) return;

    this.isSoftwareGl = this.detectSoftwareWebGL();
    const width = Math.max(1, this.container.clientWidth);
    const height = Math.max(1, this.container.clientHeight);

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.9;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.setSize(width, height);
    this.container.appendChild(this.renderer.domElement);

    this.renderer.domElement.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
    });

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(60, width / height, 0.15, 650);

    // Procedural Studio Environment Map for metallic & clearcoat reflections (moderated so outdoor whites stay crisp)
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.36;
    pmrem.dispose();

    // Physics & World
    this.physics = new VehiclePhysicsEngine();
    this.physics.odometerKm = initialOdometerKm;
    this.physics.drivetrain.fuelPct = initialFuelPct;

    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    this.worldCtrl = buildOpenWorld(this.scene, this.physics, maxAniso, this.isSoftwareGl);
    this.carRig = buildCarVisualRig(
      this.scene,
      this.isSoftwareGl,
      this.settings.carColor ?? '#c81e1e'
    );
    this.characterRig = buildCharacterVisualRig(
      this.scene,
      this.isSoftwareGl,
      this.settings.carColor ?? '#c81e1e'
    );
    this.charRay = new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 1 });

    this.initParticles();
    this.initSkidMarks();
    this.initPostProcessing(width, height);
    this.applyGraphicsPreset(this.settings.graphicsPreset);

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    // Snap camera to initial chase position behind car
    const pos = this.physics.chassisBody.translation();
    this.smoothCamPos.set(pos.x, pos.y + 2.6, pos.z - 6.8);
    this.smoothLookAt.set(pos.x, pos.y + 0.9, pos.z + 2.0);
    this.camera.position.copy(this.smoothCamPos);
    this.camera.lookAt(this.smoothLookAt);

    window.addEventListener('resize', this.onResize);
    this.callbacks.onReady();

    // Restore any locally saved custom 3D vehicle model & custom engine sound asynchronously without blocking startup
    this.restoreSavedCustomVehicle(maxAniso).catch((err) => {
      console.warn('Could not restore saved custom vehicle:', err);
    });
    this.restoreSavedEngineSound().catch((err) => {
      console.warn('Could not restore saved custom engine sound:', err);
    });

    this.lastTimeMs = performance.now();
    this.scheduleNextTick();
  }

  private async restoreSavedCustomVehicle(maxAniso: number): Promise<void> {
    const savedCfg = loadCustomVehicleConfig();
    if (!savedCfg || !savedCfg.enabled) return;

    const bundle = await loadImportedModelBundle();
    if (!bundle || !bundle.files.length || this.disposed) return;

    const result = await loadImportedVehicleModel(
      bundleToStagedInputs(bundle),
      Math.min(maxAniso, 4)
    );
    if (this.disposed) {
      result.disposeSource();
      return;
    }

    this.customSourceRoot = result.root;
    this.customNodes = result.nodes;
    this.customConfig = savedCfg;
    this.carRig.setCustomVehicle(result.root, savedCfg);
    this.callbacks.onCustomVehicleChange?.(savedCfg);
  }

  private async restoreSavedEngineSound(): Promise<void> {
    const savedCfg = loadEngineSoundConfig();
    if (!savedCfg || !savedCfg.enabled) return;

    const stored = await loadEngineSoundFromDb();
    if (this.disposed) return;

    if (!stored || !stored.buffer || stored.buffer.byteLength === 0) {
      saveEngineSoundConfig(null);
      this.customSoundConfig = null;
      this.callbacks.onEngineSoundChange?.(null);
      return;
    }

    const config: CustomEngineSoundConfig = {
      ...savedCfg,
      baseRpm: stored.baseRpm || savedCfg.baseRpm,
      durationSec: stored.durationSec || savedCfg.durationSec,
    };
    this.customSoundConfig = config;
    await this.audio.setCustomEngineSoundBuffer(stored.buffer, config.baseRpm);
    if (!this.disposed) {
      this.callbacks.onEngineSoundChange?.(config);
    }
  }

  private initParticles(): void {
    this.particlePos = new Float32Array(this.particleCount * 3);
    this.particleLife = new Float32Array(this.particleCount);
    for (let i = 0; i < this.particleCount; i++) {
      this.particlePos[i * 3 + 1] = -999;
      this.particleLife[i] = 0;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.particlePos, 3));
    const mat = new THREE.PointsMaterial({
      color: 0xd1d5db,
      size: 0.75,
      transparent: true,
      opacity: 0.35,
      depthWrite: false,
    });
    this.particlePoints = new THREE.Points(geo, mat);
    this.particlePoints.frustumCulled = false;
    this.scene.add(this.particlePoints);
  }

  private initSkidMarks(): void {
    const geo = new THREE.PlaneGeometry(0.28, 0.72);
    geo.rotateX(-Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({
      color: 0x0b0d12,
      transparent: true,
      opacity: 0.44,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    this.skidMesh = new THREE.InstancedMesh(geo, mat, this.skidCount);
    this.skidMesh.frustumCulled = false;
    _vSkidPos.set(0, -999, 0);
    _qSkid.identity();
    _mSkid.compose(_vSkidPos, _qSkid, _vSkidZero);
    for (let i = 0; i < this.skidCount; i++) {
      this.skidMesh.setMatrixAt(i, _mSkid);
    }
    this.skidMesh.instanceMatrix.needsUpdate = true;
    this.scene.add(this.skidMesh);
  }

  private initPostProcessing(width: number, height: number): void {
    if (this.isSoftwareGl) return;
    const composer = new EffectComposer(this.renderer);
    composer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    composer.setSize(width, height);
    composer.addPass(new RenderPass(this.scene, this.camera));
    const bloomPass = new UnrealBloomPass(
      new THREE.Vector2(width, height),
      0.15,
      0.32,
      1.05
    );
    composer.addPass(bloomPass);
    composer.addPass(new OutputPass());
    this.composer = composer;
    this.bloomPass = bloomPass;
  }

  public applyGraphicsPreset(preset: GraphicsPreset): void {
    this.settings.graphicsPreset = preset;
    if (!this.renderer) return;

    const dpr = window.devicePixelRatio || 1;
    let ratio = 1;
    let shadows = false;
    let farPlane = 450;

    if (this.isSoftwareGl) {
      ratio = 1;
      shadows = false;
      farPlane = preset === 'low' ? 320 : 480;
    } else if (preset === 'low') {
      ratio = Math.min(dpr, 1.0);
      shadows = false;
      farPlane = 320;
    } else if (preset === 'medium') {
      ratio = Math.min(dpr, 1.25);
      shadows = true;
      this.worldCtrl.sunLight.shadow.mapSize.set(1024, 1024);
      farPlane = 420;
    } else if (preset === 'high') {
      ratio = Math.min(dpr, 1.75);
      shadows = true;
      this.worldCtrl.sunLight.shadow.mapSize.set(2048, 2048);
      farPlane = 560;
    } else {
      // ultra
      ratio = Math.min(dpr, 2.0);
      shadows = true;
      this.worldCtrl.sunLight.shadow.mapSize.set(2048, 2048);
      farPlane = 680;
    }

    this.renderer.setPixelRatio(ratio);
    this.renderer.shadowMap.enabled = shadows;
    this.worldCtrl.sunLight.castShadow = shadows;
    this.camera.far = farPlane;
    this.camera.updateProjectionMatrix();

    this.useComposer =
      !this.isSoftwareGl &&
      Boolean(this.composer) &&
      (preset === 'high' || preset === 'ultra');
    if (this.composer) {
      this.composer.setPixelRatio(Math.min(ratio, 1.5));
      const w = Math.max(1, this.container.clientWidth);
      const h = Math.max(1, this.container.clientHeight);
      this.composer.setSize(w, h);
    }
  }

  public updateSettings(next: SimSettings): void {
    const presetChanged = next.graphicsPreset !== this.settings.graphicsPreset;
    const colorChanged = next.carColor !== this.settings.carColor;
    this.settings = { ...next };
    this.audio.setSettings(next.audioEnabled, next.audioVolume);
    if (presetChanged) {
      this.applyGraphicsPreset(next.graphicsPreset);
    }
    if (colorChanged && next.carColor) {
      this.carRig.setPaintColor(next.carColor);
      this.characterRig?.setAccentColor(next.carColor);
    }
  }

  public setPaused(paused: boolean): void {
    this.paused = paused;
    if (paused) {
      this.audio.setSettings(false, 0);
    } else {
      this.audio.setSettings(this.settings.audioEnabled, this.settings.audioVolume);
      this.lastTimeMs = performance.now();
    }
  }

  public setCameraMode(mode: CameraMode): void {
    this.cameraMode = mode;
    if (mode === 'cockpit') {
      this.camera.fov = 72;
      this.camera.updateProjectionMatrix();
    } else {
      this.camera.fov = 60;
      this.camera.updateProjectionMatrix();
    }
  }

  public orbitFreeLook(deltaX: number, deltaY: number): void {
    if (this.playerOnFoot) {
      this.charCamYaw -= deltaX * 0.0065;
      this.charCamPitch = THREE.MathUtils.clamp(this.charCamPitch + deltaY * 0.0055, -0.15, 0.95);
      return;
    }
    if (this.cameraMode === 'chase') {
      this.chaseYawOffset = THREE.MathUtils.clamp(
        this.chaseYawOffset - deltaX * 0.0065,
        -Math.PI * 0.95,
        Math.PI * 0.95
      );
      this.chasePitchOffset = THREE.MathUtils.clamp(
        this.chasePitchOffset + deltaY * 0.005,
        -0.18,
        0.75
      );
      this.chaseOrbitHoldTimer = 0.85;
      return;
    }
    if (this.cameraMode === 'cockpit') {
      this.cockpitYawOffset = THREE.MathUtils.clamp(
        this.cockpitYawOffset - deltaX * 0.005,
        -1.25,
        1.25
      );
      this.cockpitPitchOffset = THREE.MathUtils.clamp(
        this.cockpitPitchOffset - deltaY * 0.004,
        -0.38,
        0.42
      );
      this.cockpitLookHoldTimer = 0.85;
      return;
    }
    this.freeYaw -= deltaX * 0.007;
    this.freePitch = THREE.MathUtils.clamp(this.freePitch + deltaY * 0.006, 0.06, 1.15);
  }

  public zoomFreeLook(delta: number): void {
    if (this.playerOnFoot) {
      this.charCamDist = THREE.MathUtils.clamp(this.charCamDist + delta * 0.006, 2.2, 7.5);
      return;
    }
    if (this.cameraMode === 'chase') {
      this.chaseDistScale = THREE.MathUtils.clamp(this.chaseDistScale + delta * 0.0012, 0.72, 1.75);
      return;
    }
    this.freeDist = THREE.MathUtils.clamp(this.freeDist + delta * 0.01, 4.2, 18.0);
  }

  public toggleExitEnterVehicle(): boolean {
    if (!this.physics || !this.characterRig) return false;
    this.audio.unlock();

    const pos = this.physics.chassisBody.translation();
    const rot = this.physics.chassisBody.rotation();
    _qCarRot.set(rot.x, rot.y, rot.z, rot.w);

    if (!this.playerOnFoot) {
      const lin = this.physics.chassisBody.linvel();
      const speedMs = Math.hypot(lin.x, lin.y, lin.z);
      if (speedMs > 3.2) {
        this.exitHintTimer = 2.0;
        return false;
      }

      // Clear active driving controls safely
      this.inputs.throttle = 0;
      this.inputs.brake = 0;
      this.inputs.steeringTarget = 0;
      this.inputs.steeringFromWheel = false;
      this.inputs.horn = false;

      // Spawn driver beside left (driver) door
      _vRightVec.set(1.65, 0, -0.1).applyQuaternion(_qCarRot);
      let spawnX = pos.x + _vRightVec.x;
      let spawnZ = pos.z + _vRightVec.z;
      spawnX = THREE.MathUtils.clamp(spawnX, -HALF_WORLD + 12, HALF_WORLD - 12);
      spawnZ = THREE.MathUtils.clamp(spawnZ, -HALF_WORLD + 12, HALF_WORLD - 12);
      const groundH = getTerrainHeight(spawnX, spawnZ);

      _vForward.set(0, 0, 1).applyQuaternion(_qCarRot);
      const carYaw = Math.atan2(_vForward.x, _vForward.z);

      this.charPos.set(spawnX, groundH, spawnZ);
      this.charVel.set(0, 0, 0);
      this.charVelY = 0;
      this.charGrounded = true;
      this.charYaw = carYaw;
      this.charCamYaw = carYaw;
      this.charCamPitch = 0.24;
      this.onFootInputs = { moveX: 0, moveZ: 0, sprint: false, jump: false };

      this.characterRig.root.position.copy(this.charPos);
      this.characterRig.root.rotation.y = this.charYaw;
      this.characterRig.setVisible(true);
      this.playerOnFoot = true;

      this.camera.fov = 62;
      this.camera.updateProjectionMatrix();

      const camFwdX = Math.sin(this.charCamYaw);
      const camFwdZ = Math.cos(this.charCamYaw);
      this.smoothCamPos.set(
        this.charPos.x - camFwdX * this.charCamDist,
        this.charPos.y + 2.1,
        this.charPos.z - camFwdZ * this.charCamDist
      );
      this.smoothLookAt.set(
        this.charPos.x + camFwdX * 1.4,
        this.charPos.y + 1.35,
        this.charPos.z + camFwdZ * 1.4
      );
      this.audio.playDoorToggle(false);
      return true;
    }

    // Attempting to enter car
    const distToCar = Math.hypot(this.charPos.x - pos.x, this.charPos.z - pos.z);
    if (distToCar > 4.5) {
      return false;
    }

    this.playerOnFoot = false;
    this.characterRig.setVisible(false);
    this.onFootInputs = { moveX: 0, moveZ: 0, sprint: false, jump: false };
    this.setCameraMode(this.cameraMode);
    this.audio.playDoorToggle(true);
    return true;
  }

  public shiftGear(gear: GearState): boolean {
    this.audio.unlock();
    const ok = this.physics.shiftGear(gear, this.inputs.clutch, this.inputs.brake);
    if (ok) {
      this.audio.playGearShift();
    }
    return ok;
  }

  public toggleIgnition(): void {
    this.audio.unlock();
    this.physics.toggleEngineIgnition(this.inputs.clutch);
  }

  public cycleHeadlights(): void {
    this.lights.headlights =
      this.lights.headlights === 'off'
        ? 'low'
        : this.lights.headlights === 'low'
        ? 'high'
        : 'off';
  }

  public toggleLeftSignal(): void {
    this.lights.leftSignal = !this.lights.leftSignal;
    if (this.lights.leftSignal) {
      this.lights.rightSignal = false;
      this.signalTimer = 0;
      this.signalBlinkOn = true;
    }
  }

  public toggleRightSignal(): void {
    this.lights.rightSignal = !this.lights.rightSignal;
    if (this.lights.rightSignal) {
      this.lights.leftSignal = false;
      this.signalTimer = 0;
      this.signalBlinkOn = true;
    }
  }

  public resetVehicle(x?: number, z?: number, yawRad?: number): void {
    if (this.playerOnFoot) {
      this.playerOnFoot = false;
      this.characterRig?.setVisible(false);
      this.onFootInputs = { moveX: 0, moveZ: 0, sprint: false, jump: false };
      this.setCameraMode(this.cameraMode);
    }
    this.physics.resetVehicle(x, z, yawRad);
    const pos = this.physics.chassisBody.translation();
    const rot = this.physics.chassisBody.rotation();
    _qCarRot.set(rot.x, rot.y, rot.z, rot.w);
    _vForward.set(0, 0, 1).applyQuaternion(_qCarRot);
    _vForward.y = 0;
    if (_vForward.lengthSq() < 0.001) _vForward.set(0, 0, 1);
    _vForward.normalize();

    this.smoothCamPos.set(
      pos.x - _vForward.x * 6.8,
      pos.y + 2.6,
      pos.z - _vForward.z * 6.8
    );
    this.smoothLookAt.set(
      pos.x + _vForward.x * 2.5,
      pos.y + 0.9,
      pos.z + _vForward.z * 2.5
    );
    this.audio.playGearShift();
  }

  public getRadarState(): RadarState {
    if (!this.physics || !this.worldCtrl) {
      return { carX: -117.3, carZ: 25.8, carYawRad: 0, traffic: [] };
    }
    const pos = this.physics.chassisBody.translation();
    const rot = this.physics.chassisBody.rotation();
    _qCarRot.set(rot.x, rot.y, rot.z, rot.w);
    _vForward.set(0, 0, 1).applyQuaternion(_qCarRot);
    const carYaw = Math.atan2(_vForward.x, _vForward.z);
    const traffic: { x: number; z: number }[] = [];
    if (this.settings.trafficEnabled) {
      for (const tc of this.worldCtrl.trafficCars) {
        traffic.push({ x: tc.mesh.position.x, z: tc.mesh.position.z });
      }
    }
    if (this.playerOnFoot) {
      return {
        carX: this.charPos.x,
        carZ: this.charPos.z,
        carYawRad: this.charCamYaw,
        parkedCar: { x: pos.x, z: pos.z },
        traffic,
      };
    }
    return { carX: pos.x, carZ: pos.z, carYawRad: carYaw, traffic };
  }

  public refuel(): void {
    this.physics.drivetrain.fuelPct = 100;
  }

  public applyCustomVehicleModel(
    sourceRoot: THREE.Group,
    nodes: ModelNodeInfo[],
    config: CustomVehicleConfig
  ): void {
    if (this.customSourceRoot && this.customSourceRoot !== sourceRoot) {
      disposeObject3D(this.customSourceRoot);
    }
    this.customSourceRoot = sourceRoot;
    this.customNodes = nodes;
    this.customConfig = { ...config, enabled: true, updatedAt: Date.now() };
    saveCustomVehicleConfig(this.customConfig);
    this.carRig.setCustomVehicle(sourceRoot, this.customConfig);
    this.callbacks.onCustomVehicleChange?.(this.customConfig);
  }

  public resetToDefaultVehicle(): void {
    this.carRig.setCustomVehicle(null, null);
    if (this.customSourceRoot) {
      disposeObject3D(this.customSourceRoot);
      this.customSourceRoot = null;
    }
    this.customNodes = [];
    this.customConfig = null;
    void clearImportedModelBundle();
    this.callbacks.onCustomVehicleChange?.(null);
  }

  public getCustomVehicleState(): {
    sourceRoot: THREE.Group | null;
    nodes: ModelNodeInfo[];
    config: CustomVehicleConfig | null;
    maxAnisotropy: number;
  } {
    return {
      sourceRoot: this.customSourceRoot,
      nodes: this.customNodes,
      config: this.customConfig,
      maxAnisotropy: this.renderer ? this.renderer.capabilities.getMaxAnisotropy() : 4,
    };
  }

  public applyCustomEngineSound(
    audioBuffer: AudioBuffer,
    config: CustomEngineSoundConfig,
    rawBuffer?: ArrayBuffer
  ): void {
    const nextConfig: CustomEngineSoundConfig = {
      ...config,
      enabled: true,
      updatedAt: Date.now(),
    };
    this.customSoundConfig = nextConfig;
    saveEngineSoundConfig(nextConfig);

    if (this.audio.getContext() || !rawBuffer) {
      this.audio.setCustomDecodedAudio(audioBuffer, nextConfig.baseRpm);
    } else {
      void this.audio.setCustomEngineSoundBuffer(rawBuffer, nextConfig.baseRpm);
    }
    this.callbacks.onEngineSoundChange?.(nextConfig);
  }

  public updateCustomEngineBaseRpm(baseRpm: number): void {
    const clamped = Math.max(600, Math.min(4500, Math.round(baseRpm)));
    this.audio.setCustomBaseRpm(clamped);
    if (this.customSoundConfig) {
      const next = { ...this.customSoundConfig, baseRpm: clamped, updatedAt: Date.now() };
      this.customSoundConfig = next;
      saveEngineSoundConfig(next);
      this.callbacks.onEngineSoundChange?.(next);
    }
  }

  public resetEngineSoundToDefault(): void {
    this.audio.clearCustomEngineSound();
    this.customSoundConfig = null;
    void clearEngineSoundFromDb();
    this.callbacks.onEngineSoundChange?.(null);
  }

  private onResize = (): void => {
    if (this.disposed || !this.renderer || !this.camera) return;
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    if (this.composer) {
      this.composer.setSize(w, h);
    }
    if (this.bloomPass) {
      this.bloomPass.setSize(w, h);
    }
  };

  private scheduleNextTick(): void {
    if (this.disposed) return;
    if (this.isSoftwareGl) {
      this.afterDraw(() => {
        if (!this.disposed) this.tick();
      });
    } else {
      this.frameId = requestAnimationFrame(() => this.tick());
    }
  }

  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    const sync = gl.fenceSync ? gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0) : null;
    if (!sync) {
      this.frameId = window.setTimeout(cb, 80);
      return;
    }
    gl.flush();
    const poll = () => {
      if (this.disposed) {
        gl.deleteSync(sync);
        return;
      }
      const state = gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  private tick(): void {
    if (this.disposed) return;
    const now = performance.now();
    const rawDt = Math.min(0.05, Math.max(0.001, (now - this.lastTimeMs) / 1000));
    this.lastTimeMs = now;

    if (!this.paused) {
      // Fixed 60Hz sub-stepping for rock-solid physics across 30Hz-120Hz screens
      this.physicsAccum += rawDt;
      const fixedDt = 1 / 60;
      let steps = 0;
      while (this.physicsAccum >= fixedDt && steps < 4) {
        this.physics.step(fixedDt, this.inputs, this.settings.steeringSensitivity);
        this.physicsAccum -= fixedDt;
        steps++;
      }

      // Day/Night clock progression
      if (this.settings.autoTimeCycle) {
        this.settings.timeOfDayHours = (this.settings.timeOfDayHours + rawDt * 0.08) % 24;
      }

      // Turn signal blink clock (~1.5 Hz)
      if (this.lights.leftSignal || this.lights.rightSignal) {
        this.signalTimer += rawDt;
        if (this.signalTimer >= 0.36) {
          this.signalTimer = 0;
          this.signalBlinkOn = !this.signalBlinkOn;
        }
      } else {
        this.signalBlinkOn = false;
      }

      // Sync Car Position & Update Traffic + Intersection Lights
      const pos = this.physics.chassisBody.translation();
      const rot = this.physics.chassisBody.rotation();
      _vCarPos.set(pos.x, pos.y, pos.z);
      _qCarRot.set(rot.x, rot.y, rot.z, rot.w);

      this.worldCtrl.updateTrafficLights(rawDt);
      this.worldCtrl.updateTraffic(rawDt, this.settings.trafficEnabled, _vCarPos);

      this.carRig.root.position.copy(_vCarPos);
      this.carRig.root.quaternion.copy(_qCarRot);
      this.carRig.bodyRollGroup.rotation.z = this.physics.bodyRollRad;
      this.carRig.bodyRollGroup.rotation.x = this.physics.bodyPitchRad;

      for (let i = 0; i < 4; i++) {
        const ws = this.physics.wheelStates[i];
        this.carRig.wheels[i].position.copy(ws.worldPos);
        this.carRig.wheels[i].quaternion.copy(ws.worldQuat);
        const cal = this.carRig.wheelCalipers[i];
        cal.position.copy(ws.worldPos);
        _qSkid.setFromAxisAngle(_axisYSkid, ws.steering);
        cal.quaternion.copy(_qCarRot).multiply(_qSkid);
      }

      const telemetry = this.physics.getTelemetry(
        this.inputs,
        { ...this.lights, signalBlinkOn: this.signalBlinkOn },
        this.settings.timeOfDayHours
      );

      // Pull-up automatic refueling when parked next to Apex Fuel pumps (-82, 36)
      if (!this.playerOnFoot && telemetry.speedKmh < 3.5) {
        const distToPumps = Math.hypot(pos.x - -82, pos.z - 36);
        if (distToPumps < 7.5 && this.physics.drivetrain.fuelPct < 99.6) {
          this.physics.drivetrain.fuelPct = Math.min(
            100,
            this.physics.drivetrain.fuelPct + rawDt * 18
          );
          telemetry.fuelPct = this.physics.drivetrain.fuelPct;
          telemetry.shiftHint = `Refueling at Apex Fuel (${Math.round(telemetry.fuelPct)}%)`;
        }
      }

      if (this.exitHintTimer > 0) {
        this.exitHintTimer = Math.max(0, this.exitHintTimer - rawDt);
        telemetry.shiftHint = 'Slow down below 10 km/h to exit car';
      }

      if (this.playerOnFoot) {
        this.stepCharacter(rawDt);
        const dist = Math.hypot(this.charPos.x - pos.x, this.charPos.z - pos.z);
        telemetry.playerOnFoot = true;
        telemetry.distanceToCarM = dist;
        telemetry.nearCar = dist <= 4.5;
        telemetry.surfaceType = getSurfaceTypeAt(this.charPos.x, this.charPos.z);
        telemetry.shiftHint = null;
      } else {
        telemetry.playerOnFoot = false;
        telemetry.distanceToCarM = 0;
        telemetry.nearCar = true;
      }

      this.carRig.updateFromTelemetry(
        telemetry,
        rawDt,
        !this.playerOnFoot && this.cameraMode === 'cockpit'
      );
      const sunAngle = (((this.settings.timeOfDayHours - 6) / 24) * Math.PI * 2);
      const sunElev = Math.sin(sunAngle);
      this.scene.environmentIntensity = THREE.MathUtils.clamp(
        0.18 + Math.max(0, sunElev + 0.15) * 0.2,
        0.18,
        0.36
      );
      this.worldCtrl.updateDayNight(
        this.settings.timeOfDayHours,
        this.playerOnFoot ? this.charPos : _vCarPos
      );
      this.updateParticles(rawDt, telemetry);
      this.updateSkidMarks(telemetry);
      this.updateCamera(rawDt, telemetry);

      const inCockpit = !this.playerOnFoot && this.cameraMode === 'cockpit';
      if (inCockpit) {
        _audioSpatial.pan = 0;
        _audioSpatial.distanceM = 0.5;
        _audioSpatial.rearAspect = 0.35;
        _audioSpatial.inCockpit = true;
      } else {
        _vCamToCar.copy(_vCarPos).sub(this.camera.position);
        const camDist = _vCamToCar.length();
        _audioSpatial.distanceM = camDist;
        _audioSpatial.inCockpit = false;
        if (camDist > 0.2) {
          _vCamToCar.divideScalar(camDist);
          _vCamRight.set(1, 0, 0).applyQuaternion(this.camera.quaternion);
          _vForward.set(0, 0, 1).applyQuaternion(_qCarRot).normalize();
          _audioSpatial.pan = THREE.MathUtils.clamp(_vCamToCar.dot(_vCamRight) * 1.15, -0.92, 0.92);
          _audioSpatial.rearAspect = THREE.MathUtils.clamp(
            (_vCamToCar.dot(_vForward) + 1) * 0.5,
            0,
            1
          );
        } else {
          _audioSpatial.pan = 0;
          _audioSpatial.rearAspect = 0.8;
        }
      }
      _audioSpatial.lateralG = telemetry.lateralG;

      this.audio.update(
        telemetry,
        !this.playerOnFoot && this.inputs.horn,
        this.physics.lastImpactImpulse,
        _audioSpatial
      );

      // Throttle React HUD updates to ~30 Hz for crisp pedal decay & mobile speed
      this.telemetryAccum += rawDt;
      if (this.telemetryAccum >= 0.032) {
        this.telemetryAccum = 0;
        this.callbacks.onTelemetry(telemetry);
      }
    }

    if (this.useComposer && this.composer) {
      this.composer.render();
    } else {
      this.renderer.render(this.scene, this.camera);
    }
    this.scheduleNextTick();
  }

  private updateParticles(dt: number, t: VehicleTelemetry): void {
    const emit =
      (t.wheelSlip > 0.34 && t.speedKmh > 8) ||
      ((t.surfaceType === 'gravel' || t.surfaceType === 'dirt') && t.speedKmh > 18);

    if (emit && this.settings.graphicsPreset !== 'low') {
      for (const wi of [2, 3]) {
        if (this.physics.wheelStates[wi].inContact) {
          const wp = this.physics.wheelStates[wi].worldPos;
          const idx = this.particleCursor * 3;
          this.particlePos[idx] = wp.x + (Math.random() - 0.5) * 0.25;
          this.particlePos[idx + 1] = wp.y - 0.18;
          this.particlePos[idx + 2] = wp.z + (Math.random() - 0.5) * 0.25;
          this.particleLife[this.particleCursor] = 1.0;
          this.particleCursor = (this.particleCursor + 1) % this.particleCount;
        }
      }
    }

    const mat = this.particlePoints.material as THREE.PointsMaterial;
    mat.color.setHex(
      t.surfaceType === 'dirt' ? 0x927051 : t.surfaceType === 'gravel' ? 0xa8a29e : 0xe2e8f0
    );

    for (let i = 0; i < this.particleCount; i++) {
      if (this.particleLife[i] > 0) {
        this.particleLife[i] -= dt * 1.4;
        this.particlePos[i * 3 + 1] += dt * 0.55;
        if (this.particleLife[i] <= 0) {
          this.particlePos[i * 3 + 1] = -999;
        }
      }
    }
    this.particlePoints.geometry.attributes.position.needsUpdate = true;
  }

  private updateSkidMarks(t: VehicleTelemetry): void {
    const paved = t.surfaceType === 'asphalt' || t.surfaceType === 'wet_asphalt';
    const slipping =
      paved &&
      ((t.wheelSlip > 0.34 && t.speedKmh > 6) ||
        (t.handbrake && t.speedKmh > 10) ||
        (t.absActive && t.speedKmh > 18));
    if (!slipping || this.settings.graphicsPreset === 'low') return;

    _vForward.set(0, 0, 1).applyQuaternion(_qCarRot);
    const carYaw = Math.atan2(_vForward.x, _vForward.z);
    const wheelsToMark = t.absActive ? [0, 1, 2, 3] : [2, 3];
    let dirty = false;

    for (const wi of wheelsToMark) {
      const ws = this.physics.wheelStates[wi];
      if (!ws.inContact) continue;
      const wp = ws.worldPos;
      if (this.lastSkidPos[wi].distanceToSquared(wp) < 0.14) continue;

      this.lastSkidPos[wi].copy(wp);
      const groundH = getTerrainHeight(wp.x, wp.z);
      _vSkidPos.set(wp.x, groundH + 0.025, wp.z);
      _qSkid.setFromAxisAngle(_axisYSkid, carYaw + (wi < 2 ? ws.steering : 0));
      _mSkid.compose(_vSkidPos, _qSkid, _vSkidScale);
      this.skidMesh.setMatrixAt(this.skidCursor, _mSkid);
      this.skidCursor = (this.skidCursor + 1) % this.skidCount;
      dirty = true;
    }

    if (dirty) {
      this.skidMesh.instanceMatrix.needsUpdate = true;
    }
  }

  private stepCharacter(dt: number): void {
    const camFwdX = Math.sin(this.charCamYaw);
    const camFwdZ = Math.cos(this.charCamYaw);
    const camRightX = -Math.cos(this.charCamYaw);
    const camRightZ = Math.sin(this.charCamYaw);

    let inX = this.onFootInputs.moveX;
    let inZ = this.onFootInputs.moveZ;
    const mag = Math.hypot(inX, inZ);
    if (mag > 1) {
      inX /= mag;
      inZ /= mag;
    }

    const worldDirX = camFwdX * inZ + camRightX * inX;
    const worldDirZ = camFwdZ * inZ + camRightZ * inX;
    const maxSpeed = this.onFootInputs.sprint ? 7.2 : 3.7;
    const targetVx = worldDirX * maxSpeed;
    const targetVz = worldDirZ * maxSpeed;

    const accel = 1 - Math.exp(-12 * dt);
    this.charVel.x = THREE.MathUtils.lerp(this.charVel.x, targetVx, accel);
    this.charVel.z = THREE.MathUtils.lerp(this.charVel.z, targetVz, accel);

    const dx = this.charVel.x * dt;
    const dz = this.charVel.z * dt;

    // Axis-separated Rapier raycasts for clean sliding along buildings, fuel pumps, trees, and parked car
    if (Math.abs(dx) > 0.0001) {
      this.charRay.origin.x = this.charPos.x;
      this.charRay.origin.y = this.charPos.y + 0.85;
      this.charRay.origin.z = this.charPos.z;
      this.charRay.dir.x = Math.sign(dx);
      this.charRay.dir.y = 0;
      this.charRay.dir.z = 0;
      const hitX = this.physics.world.castRay(this.charRay, 0.45 + Math.abs(dx), true);
      if (!hitX) {
        this.charPos.x += dx;
      } else {
        this.charVel.x = 0;
      }
    }

    if (Math.abs(dz) > 0.0001) {
      this.charRay.origin.x = this.charPos.x;
      this.charRay.origin.y = this.charPos.y + 0.85;
      this.charRay.origin.z = this.charPos.z;
      this.charRay.dir.x = 0;
      this.charRay.dir.y = 0;
      this.charRay.dir.z = Math.sign(dz);
      const hitZ = this.physics.world.castRay(this.charRay, 0.45 + Math.abs(dz), true);
      if (!hitZ) {
        this.charPos.z += dz;
      } else {
        this.charVel.z = 0;
      }
    }

    this.charPos.x = THREE.MathUtils.clamp(this.charPos.x, -HALF_WORLD + 12, HALF_WORLD - 12);
    this.charPos.z = THREE.MathUtils.clamp(this.charPos.z, -HALF_WORLD + 12, HALF_WORLD - 12);

    // Gravity & jumping
    const groundH = getTerrainHeight(this.charPos.x, this.charPos.z);
    if (this.charGrounded && this.onFootInputs.jump) {
      this.charVelY = 5.6;
      this.charGrounded = false;
    }
    this.charVelY -= 16.5 * dt;
    this.charPos.y += this.charVelY * dt;
    if (this.charPos.y <= groundH) {
      this.charPos.y = groundH;
      this.charVelY = 0;
      this.charGrounded = true;
    }

    // Smoothly turn character toward velocity direction
    const horizSpeed = Math.hypot(this.charVel.x, this.charVel.z);
    if (horizSpeed > 0.35) {
      const targetYaw = Math.atan2(this.charVel.x, this.charVel.z);
      let diff = targetYaw - this.charYaw;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      this.charYaw += diff * (1 - Math.exp(-12 * dt));
    }

    this.characterRig.root.position.copy(this.charPos);
    this.characterRig.root.rotation.y = this.charYaw;

    const footstep = this.characterRig.updateAnimation(
      dt,
      horizSpeed,
      this.onFootInputs.sprint && horizSpeed > 4.2,
      this.charGrounded
    );
    if (footstep) {
      this.audio.playFootstep(
        getSurfaceTypeAt(this.charPos.x, this.charPos.z),
        this.onFootInputs.sprint
      );
    }
  }

  private updateCamera(dt: number, t: VehicleTelemetry): void {
    if (this.playerOnFoot) {
      const cosP = Math.cos(this.charCamPitch);
      const sinP = Math.sin(this.charCamPitch);
      const camFwdX = Math.sin(this.charCamYaw);
      const camFwdZ = Math.cos(this.charCamYaw);
      const camRightX = -Math.cos(this.charCamYaw);
      const camRightZ = Math.sin(this.charCamYaw);

      // Subtle over-the-right-shoulder offset for clear view of character + car
      _vDesiredCamPos.set(
        this.charPos.x - camFwdX * this.charCamDist * cosP + camRightX * 0.42,
        this.charPos.y + 1.55 + this.charCamDist * sinP,
        this.charPos.z - camFwdZ * this.charCamDist * cosP + camRightZ * 0.42
      );
      const groundH = getTerrainHeight(_vDesiredCamPos.x, _vDesiredCamPos.z);
      if (_vDesiredCamPos.y < groundH + 0.65) {
        _vDesiredCamPos.y = groundH + 0.65;
      }

      _vLookAt.set(
        this.charPos.x + camFwdX * 1.4 + camRightX * 0.25,
        this.charPos.y + 1.35,
        this.charPos.z + camFwdZ * 1.4 + camRightZ * 0.25
      );

      this.smoothCamPos.lerp(_vDesiredCamPos, 1 - Math.exp(-14 * dt));
      this.smoothLookAt.lerp(_vLookAt, 1 - Math.exp(-16 * dt));
      this.camera.position.copy(this.smoothCamPos);
      this.camera.lookAt(this.smoothLookAt);
      return;
    }

    _vForward.set(0, 0, 1).applyQuaternion(_qCarRot);
    // Flatten forward vector slightly for chase camera horizon stability
    _vForward.y *= 0.25;
    _vForward.normalize();

    if (this.cameraMode === 'chase') {
      const targetFov = 58 + Math.min(15, (t.speedKmh / 160) * 15);
      this.camera.fov = THREE.MathUtils.damp(this.camera.fov, targetFov, 5.5, dt);
      this.camera.updateProjectionMatrix();

      if (this.chaseOrbitHoldTimer > 0) {
        this.chaseOrbitHoldTimer = Math.max(0, this.chaseOrbitHoldTimer - dt);
      } else {
        this.chaseYawOffset = THREE.MathUtils.damp(this.chaseYawOffset, 0, 3.2, dt);
        this.chasePitchOffset = THREE.MathUtils.damp(this.chasePitchOffset, 0, 3.2, dt);
      }

      const backDist = (6.3 + Math.min(1.5, (t.speedKmh / 150) * 1.5)) * this.chaseDistScale;
      const carHeading = Math.atan2(_vForward.x, _vForward.z) + this.chaseYawOffset;
      const camDirX = Math.sin(carHeading);
      const camDirZ = Math.cos(carHeading);
      const pitchRaise = Math.sin(this.chasePitchOffset) * backDist * 0.55;

      _vDesiredCamPos.set(
        _vCarPos.x - camDirX * backDist,
        _vCarPos.y + _vUpOffset.y + pitchRaise,
        _vCarPos.z - camDirZ * backDist
      );

      // Keep camera above terrain
      const groundH = getTerrainHeight(_vDesiredCamPos.x, _vDesiredCamPos.z);
      if (_vDesiredCamPos.y < groundH + 1.1) {
        _vDesiredCamPos.y = groundH + 1.1;
      }

      _vLookAt.set(
        _vCarPos.x + _vForward.x * 3.3 * (1 - Math.min(0.85, Math.abs(this.chaseYawOffset) / Math.PI)),
        _vCarPos.y + _vLookOffset.y,
        _vCarPos.z + _vForward.z * 3.3 * (1 - Math.min(0.85, Math.abs(this.chaseYawOffset) / Math.PI))
      );

      const k = 1 - Math.exp(-10.5 * dt);
      this.smoothCamPos.lerp(_vDesiredCamPos, k);
      this.smoothLookAt.lerp(_vLookAt, 1 - Math.exp(-13 * dt));

      this.camera.position.copy(this.smoothCamPos);
      this.camera.lookAt(this.smoothLookAt);
    } else if (this.cameraMode === 'cockpit') {
      if (this.cockpitLookHoldTimer > 0) {
        this.cockpitLookHoldTimer = Math.max(0, this.cockpitLookHoldTimer - dt);
      } else {
        this.cockpitYawOffset = THREE.MathUtils.damp(this.cockpitYawOffset, 0, 4.5, dt);
        this.cockpitPitchOffset = THREE.MathUtils.damp(this.cockpitPitchOffset, 0, 4.5, dt);
      }

      // Exact world transform of driver's head mount
      this.carRig.root.updateMatrixWorld(true);
      this.carRig.cockpitHeadMount.getWorldPosition(_vDesiredCamPos);
      // Subtle G-force head sway (zero allocations)
      const swayX = THREE.MathUtils.clamp(-t.lateralG * 0.035, -0.05, 0.05);
      _vRightVec.set(-1, 0, 0).applyQuaternion(_qCarRot);
      _vDesiredCamPos.addScaledVector(_vRightVec, swayX);

      _vLocalLook
        .set(
          Math.sin(this.cockpitYawOffset),
          -0.05 + Math.sin(this.cockpitPitchOffset),
          Math.cos(this.cockpitYawOffset)
        )
        .normalize()
        .applyQuaternion(_qCarRot);
      _vLookAt.copy(_vDesiredCamPos).addScaledVector(_vLocalLook, 12);

      this.camera.position.copy(_vDesiredCamPos);
      this.camera.lookAt(_vLookAt);
    } else {
      // Free-Look Orbit Camera
      const cx = Math.sin(this.freeYaw) * Math.cos(this.freePitch) * this.freeDist;
      const cy = Math.sin(this.freePitch) * this.freeDist;
      const cz = Math.cos(this.freeYaw) * Math.cos(this.freePitch) * this.freeDist;

      _vDesiredCamPos.set(_vCarPos.x + cx, _vCarPos.y + 0.9 + cy, _vCarPos.z + cz);
      const groundH = getTerrainHeight(_vDesiredCamPos.x, _vDesiredCamPos.z);
      if (_vDesiredCamPos.y < groundH + 0.8) {
        _vDesiredCamPos.y = groundH + 0.8;
      }
      _vCamTarget.set(_vCarPos.x, _vCarPos.y + 0.85, _vCarPos.z);

      this.smoothCamPos.lerp(_vDesiredCamPos, 1 - Math.exp(-12 * dt));
      this.smoothLookAt.lerp(_vCamTarget, 1 - Math.exp(-14 * dt));
      this.camera.position.copy(this.smoothCamPos);
      this.camera.lookAt(this.smoothLookAt);
    }
  }

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);
    window.removeEventListener('resize', this.onResize);
    this.audio.dispose();
    this.carRig?.dispose();
    this.characterRig?.dispose();
    if (this.customSourceRoot) {
      disposeObject3D(this.customSourceRoot);
      this.customSourceRoot = null;
    }
    this.worldCtrl?.dispose();
    this.particlePoints?.geometry.dispose();
    (this.particlePoints?.material as THREE.Material)?.dispose();
    this.skidMesh?.geometry.dispose();
    (this.skidMesh?.material as THREE.Material)?.dispose();
    this.composer?.dispose();
    if (this.renderer) {
      this.renderer.dispose();
      if (this.renderer.domElement.parentElement === this.container) {
        this.container.removeChild(this.renderer.domElement);
      }
    }
  }
}
