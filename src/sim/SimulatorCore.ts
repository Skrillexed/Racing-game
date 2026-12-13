import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  CameraMode,
  ControlInputs,
  CustomEngineSoundConfig,
  CustomVehicleConfig,
  GearState,
  GraphicsPreset,
  ModelNodeInfo,
  SimSettings,
  VehicleTelemetry,
} from '../types/simulator';
import { VehicleAudioEngine } from './audioEngine';
import { buildCarVisualRig, CarVisualRig } from './carMesh';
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
import { getTerrainHeight } from './terrain';
import { VehiclePhysicsEngine } from './vehiclePhysics';
import { buildOpenWorld, WorldController } from './worldBuilder';

const _vCarPos = new THREE.Vector3();
const _qCarRot = new THREE.Quaternion();
const _vForward = new THREE.Vector3();
const _vCamTarget = new THREE.Vector3();
const _vDesiredCamPos = new THREE.Vector3();
const _vLookAt = new THREE.Vector3();
const _mWorld = new THREE.Matrix4();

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
  public lights = {
    headlights: 'off' as 'off' | 'low' | 'high',
    leftSignal: false,
    rightSignal: false,
  };

  // Camera state
  private smoothCamPos = new THREE.Vector3(0, 4, -28);
  private smoothLookAt = new THREE.Vector3(0, 1, -20);
  private freeYaw = 0.6;
  private freePitch = 0.28;
  private freeDist = 7.5;

  // Tire Smoke / Dust Particles (Ring buffer)
  private particleCount = 90;
  private particlePos!: Float32Array;
  private particleLife!: Float32Array;
  private particlePoints!: THREE.Points;
  private particleCursor = 0;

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
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.setSize(width, height);
    this.container.appendChild(this.renderer.domElement);

    this.renderer.domElement.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
    });

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(60, width / height, 0.15, 650);

    // Procedural Studio Environment Map for metallic & clearcoat reflections
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();

    // Physics & World
    this.physics = new VehiclePhysicsEngine();
    this.physics.odometerKm = initialOdometerKm;
    this.physics.drivetrain.fuelPct = initialFuelPct;

    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    this.worldCtrl = buildOpenWorld(this.scene, this.physics, maxAniso, this.isSoftwareGl);
    this.carRig = buildCarVisualRig(this.scene, this.isSoftwareGl);

    this.initParticles();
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
  }

  public updateSettings(next: SimSettings): void {
    const presetChanged = next.graphicsPreset !== this.settings.graphicsPreset;
    this.settings = { ...next };
    this.audio.setSettings(next.audioEnabled, next.audioVolume);
    if (presetChanged) {
      this.applyGraphicsPreset(next.graphicsPreset);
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
    this.freeYaw -= deltaX * 0.007;
    this.freePitch = THREE.MathUtils.clamp(this.freePitch + deltaY * 0.006, 0.06, 1.15);
  }

  public zoomFreeLook(delta: number): void {
    this.freeDist = THREE.MathUtils.clamp(this.freeDist + delta * 0.01, 4.2, 18.0);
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

  public resetVehicle(): void {
    this.physics.resetVehicle();
    this.audio.playGearShift();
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

      // Update traffic
      this.worldCtrl.updateTraffic(rawDt, this.settings.trafficEnabled);

      // Sync Car Visual Rig from Physics
      const pos = this.physics.chassisBody.translation();
      const rot = this.physics.chassisBody.rotation();
      _vCarPos.set(pos.x, pos.y, pos.z);
      _qCarRot.set(rot.x, rot.y, rot.z, rot.w);

      this.carRig.root.position.copy(_vCarPos);
      this.carRig.root.quaternion.copy(_qCarRot);
      this.carRig.bodyRollGroup.rotation.z = this.physics.bodyRollRad;
      this.carRig.bodyRollGroup.rotation.x = this.physics.bodyPitchRad;

      for (let i = 0; i < 4; i++) {
        this.carRig.wheels[i].position.copy(this.physics.wheelStates[i].worldPos);
        this.carRig.wheels[i].quaternion.copy(this.physics.wheelStates[i].worldQuat);
      }

      const telemetry = this.physics.getTelemetry(
        this.inputs,
        { ...this.lights, signalBlinkOn: this.signalBlinkOn },
        this.settings.timeOfDayHours
      );

      this.carRig.updateFromTelemetry(telemetry, rawDt, this.cameraMode === 'cockpit');
      this.worldCtrl.updateDayNight(this.settings.timeOfDayHours, _vCarPos);
      this.updateParticles(rawDt, telemetry);
      this.updateCamera(rawDt, telemetry);
      this.audio.update(telemetry, this.inputs.horn, this.physics.lastImpactImpulse);

      // Throttle React HUD updates to ~30 Hz for crisp pedal decay & mobile speed
      this.telemetryAccum += rawDt;
      if (this.telemetryAccum >= 0.032) {
        this.telemetryAccum = 0;
        this.callbacks.onTelemetry(telemetry);
      }
    }

    this.renderer.render(this.scene, this.camera);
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

  private updateCamera(dt: number, t: VehicleTelemetry): void {
    _vForward.set(0, 0, 1).applyQuaternion(_qCarRot);
    // Flatten forward vector slightly for chase camera horizon stability
    _vForward.y *= 0.25;
    _vForward.normalize();

    if (this.cameraMode === 'chase') {
      const targetFov = 58 + Math.min(13, (t.speedKmh / 160) * 13);
      this.camera.fov = THREE.MathUtils.damp(this.camera.fov, targetFov, 5, dt);
      this.camera.updateProjectionMatrix();

      const backDist = 6.4 + Math.min(1.4, (t.speedKmh / 150) * 1.4);
      _vDesiredCamPos
        .copy(_vCarPos)
        .addScaledVector(_vForward, -backDist)
        .add(new THREE.Vector3(0, 2.35, 0));

      // Keep camera above terrain
      const groundH = getTerrainHeight(_vDesiredCamPos.x, _vDesiredCamPos.z);
      if (_vDesiredCamPos.y < groundH + 1.1) {
        _vDesiredCamPos.y = groundH + 1.1;
      }

      _vLookAt.copy(_vCarPos).addScaledVector(_vForward, 3.2).add(new THREE.Vector3(0, 0.95, 0));

      const k = 1 - Math.exp(-9.5 * dt);
      this.smoothCamPos.lerp(_vDesiredCamPos, k);
      this.smoothLookAt.lerp(_vLookAt, 1 - Math.exp(-13 * dt));

      this.camera.position.copy(this.smoothCamPos);
      this.camera.lookAt(this.smoothLookAt);
    } else if (this.cameraMode === 'cockpit') {
      // Exact world transform of driver's head mount
      this.carRig.root.updateMatrixWorld(true);
      this.carRig.cockpitHeadMount.getWorldPosition(_vDesiredCamPos);
      // Subtle G-force head sway
      const swayX = THREE.MathUtils.clamp(-t.lateralG * 0.035, -0.05, 0.05);
      _vDesiredCamPos.addScaledVector(
        new THREE.Vector3(-1, 0, 0).applyQuaternion(_qCarRot),
        swayX
      );

      _vLookAt.copy(_vDesiredCamPos).addScaledVector(
        new THREE.Vector3(0, -0.05, 1).applyQuaternion(_qCarRot),
        12
      );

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

    void _mWorld;
  }

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);
    window.removeEventListener('resize', this.onResize);
    this.audio.dispose();
    this.carRig?.dispose();
    if (this.customSourceRoot) {
      disposeObject3D(this.customSourceRoot);
      this.customSourceRoot = null;
    }
    this.worldCtrl?.dispose();
    this.particlePoints?.geometry.dispose();
    (this.particlePoints?.material as THREE.Material)?.dispose();
    if (this.renderer) {
      this.renderer.dispose();
      if (this.renderer.domElement.parentElement === this.container) {
        this.container.removeChild(this.renderer.domElement);
      }
    }
  }
}
