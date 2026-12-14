import React, { useCallback, useEffect, useRef, useState } from 'react';
import { DashboardHUD } from './components/DashboardHUD';
import { EngineSoundModal } from './components/EngineSoundModal';
import { ManualShifter } from './components/ManualShifter';
import { Minimap } from './components/Minimap';
import { OnFootControls } from './components/OnFootControls';
import { PedalCluster } from './components/PedalCluster';
import { SettingsModal } from './components/SettingsModal';
import { SteeringWheelControl } from './components/SteeringWheelControl';
import { VehicleImporterModal } from './components/VehicleImporterModal';
import { RadarState, SimulatorCore } from './sim/SimulatorCore';
import { loadCustomVehicleConfig } from './sim/modelStorage';
import { loadEngineSoundConfig } from './sim/soundStorage';
import {
  CameraMode,
  CustomEngineSoundConfig,
  CustomVehicleConfig,
  GearState,
  SavedProgress,
  SimSettings,
  VehicleTelemetry,
} from './types/simulator';

const SAVE_KEY = 'apex-drive-save-v1';

const DEFAULT_SETTINGS: SimSettings = {
  graphicsPreset: 'high',
  timeOfDayHours: 14.2,
  autoTimeCycle: true,
  trafficEnabled: true,
  audioEnabled: true,
  audioVolume: 0.7,
  steeringSensitivity: 1.0,
  showKeyboardHints: true,
  carColor: '#c81e1e',
  showMinimap: true,
  mouseSteering: false,
};

const INITIAL_TELEMETRY: VehicleTelemetry = {
  speedKmh: 0,
  speedMs: 0,
  rpm: 0,
  gear: 'P',
  engineRunning: false,
  engineCranking: false,
  engineStalled: false,
  engineTempC: 72,
  fuelPct: 92,
  odometerKm: 0,
  steeringWheelDeg: 0,
  throttle: 0,
  brake: 0,
  clutch: 0,
  clutchBitePct: 100,
  handbrake: false,
  surfaceType: 'asphalt',
  lateralG: 0,
  longitudinalG: 0,
  wheelSlip: 0,
  absActive: false,
  headlights: 'off',
  leftSignal: false,
  rightSignal: false,
  signalBlinkOn: false,
  brakeLights: false,
  reverseLights: false,
  shiftHint: null,
  timeOfDayHours: 14.2,
  playerOnFoot: false,
  nearCar: true,
  distanceToCarM: 0,
};

const GEAR_ORDER: GearState[] = ['P', 'R', 'N', '1', '2', '3', '4', '5', '6'];

function loadSave(): SavedProgress {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<SavedProgress>;
      return {
        odometerKm: typeof parsed.odometerKm === 'number' ? parsed.odometerKm : 0,
        fuelPct: typeof parsed.fuelPct === 'number' ? parsed.fuelPct : 92,
        settings: { ...DEFAULT_SETTINGS, ...(parsed.settings ?? {}) },
      };
    }
  } catch {
    // ignore corrupted storage
  }
  return { odometerKm: 0, fuelPct: 92, settings: DEFAULT_SETTINGS };
}

export default function App() {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const simRef = useRef<SimulatorCore | null>(null);
  const initialSaveRef = useRef<SavedProgress>(loadSave());

  const soundFileInputRef = useRef<HTMLInputElement | null>(null);

  const [ready, setReady] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [importerOpen, setImporterOpen] = useState(false);
  const [soundModalOpen, setSoundModalOpen] = useState(false);
  const [pendingSoundFile, setPendingSoundFile] = useState<File | null>(null);
  const [pendingSoundSelectionId, setPendingSoundSelectionId] = useState(0);
  const [customVehicleConfig, setCustomVehicleConfig] = useState<CustomVehicleConfig | null>(
    () => loadCustomVehicleConfig()
  );
  const [customEngineSoundConfig, setCustomEngineSoundConfig] =
    useState<CustomEngineSoundConfig | null>(() => loadEngineSoundConfig());
  const [cameraMode, setCameraMode] = useState<CameraMode>('chase');
  const [zenMode, setZenMode] = useState(false);
  const [settings, setSettings] = useState<SimSettings>(initialSaveRef.current.settings);
  const [telemetry, setTelemetry] = useState<VehicleTelemetry>({
    ...INITIAL_TELEMETRY,
    odometerKm: initialSaveRef.current.odometerKm,
    fuelPct: initialSaveRef.current.fuelPct,
    timeOfDayHours: initialSaveRef.current.settings.timeOfDayHours,
  });

  // Track keyboard & mouse state cleanly without fighting touch controls
  const keysRef = useRef<Record<string, boolean>>({});
  const spaceHandbrakeHoldRef = useRef(false);
  const speedKmhRef = useRef(0);
  const orbitPtrRef = useRef<{ id: number; x: number; y: number } | null>(null);
  const mouseButtonsRef = useRef<{ left: boolean; right: boolean; middle: boolean }>({
    left: false,
    right: false,
    middle: false,
  });
  const mouseHandbrakeHoldRef = useRef(false);

  // Mount Three.js + Rapier Simulator once
  useEffect(() => {
    const el = mountRef.current;
    if (!el) return;

    const save = initialSaveRef.current;
    const sim = new SimulatorCore(el, save.settings, save.odometerKm, save.fuelPct, {
      onTelemetry: (t) => {
        speedKmhRef.current = t.speedKmh;
        setTelemetry(t);
      },
      onReady: () => setReady(true),
      onError: (msg) => setErrorMsg(msg),
      onCustomVehicleChange: (cfg) => setCustomVehicleConfig(cfg),
      onEngineSoundChange: (cfg) => setCustomEngineSoundConfig(cfg),
    });
    simRef.current = sim;

    return () => {
      sim.dispose();
      simRef.current = null;
    };
  }, []);

  // Persist odometer, fuel, and settings periodically
  useEffect(() => {
    const id = window.setInterval(() => {
      try {
        const data: SavedProgress = {
          odometerKm: telemetry.odometerKm,
          fuelPct: telemetry.fuelPct,
          settings: { ...settings, timeOfDayHours: telemetry.timeOfDayHours },
        };
        localStorage.setItem(SAVE_KEY, JSON.stringify(data));
      } catch {
        // ignore storage quota
      }
    }, 3000);
    return () => clearInterval(id);
  }, [telemetry.odometerKm, telemetry.fuelPct, telemetry.timeOfDayHours, settings]);

  const clearMouseDrivingInputs = useCallback(() => {
    mouseButtonsRef.current = { left: false, right: false, middle: false };
    orbitPtrRef.current = null;
    const sim = simRef.current;
    if (!sim) return;
    if (!keysRef.current['KeyW'] && !keysRef.current['ArrowUp']) {
      sim.inputs.throttle = 0;
    }
    if (!keysRef.current['KeyS'] && !keysRef.current['ArrowDown']) {
      sim.inputs.brake = 0;
    }
    if (mouseHandbrakeHoldRef.current) {
      mouseHandbrakeHoldRef.current = false;
      sim.inputs.handbrake = false;
    }
    if (sim.inputs.steeringFromWheel) {
      sim.inputs.steeringTarget = 0;
      sim.inputs.steeringFromWheel = false;
    }
  }, []);

  // Sync settings changes into simulator
  const handleSettingsChange = useCallback(
    (next: SimSettings) => {
      setSettings(next);
      simRef.current?.updateSettings(next);
      if (!next.mouseSteering) {
        clearMouseDrivingInputs();
      }
    },
    [clearMouseDrivingInputs]
  );

  // Clear active mouse steering/pedals if player exits car or opens a modal
  useEffect(() => {
    if (telemetry.playerOnFoot || settingsOpen || importerOpen || soundModalOpen) {
      clearMouseDrivingInputs();
    }
  }, [
    telemetry.playerOnFoot,
    settingsOpen,
    importerOpen,
    soundModalOpen,
    clearMouseDrivingInputs,
  ]);

  const handleOpenSettings = useCallback(() => {
    setSettingsOpen(true);
    simRef.current?.setPaused(true);
  }, []);

  const handleCloseSettings = useCallback(() => {
    setSettingsOpen(false);
    simRef.current?.setPaused(false);
  }, []);

  const handleOpenImporter = useCallback(() => {
    setSettingsOpen(false);
    setImporterOpen(true);
    simRef.current?.setPaused(true);
  }, []);

  const handleCloseImporter = useCallback(() => {
    setImporterOpen(false);
    simRef.current?.setPaused(false);
  }, []);

  const triggerSoundFilePicker = useCallback(() => {
    simRef.current?.audio.unlock();
    soundFileInputRef.current?.click();
  }, []);

  const handleOpenSoundFromHud = useCallback(() => {
    simRef.current?.audio.unlock();
    if (customEngineSoundConfig?.enabled) {
      setPendingSoundFile(null);
      setSoundModalOpen(true);
      simRef.current?.setPaused(true);
    } else {
      soundFileInputRef.current?.click();
    }
  }, [customEngineSoundConfig]);

  const handleManageEngineSound = useCallback(() => {
    simRef.current?.audio.unlock();
    setSettingsOpen(false);
    setPendingSoundFile(null);
    setSoundModalOpen(true);
    simRef.current?.setPaused(true);
  }, []);

  const handleCloseSoundModal = useCallback(() => {
    setSoundModalOpen(false);
    setPendingSoundFile(null);
    simRef.current?.setPaused(false);
  }, []);

  const handleSoundFileChange = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setSettingsOpen(false);
    setPendingSoundFile(file);
    setPendingSoundSelectionId((id) => id + 1);
    setSoundModalOpen(true);
    simRef.current?.setPaused(true);
  }, []);

  const cycleCamera = useCallback(() => {
    setCameraMode((prev) => {
      const next: CameraMode =
        prev === 'chase' ? 'cockpit' : prev === 'cockpit' ? 'freelook' : 'chase';
      simRef.current?.setCameraMode(next);
      return next;
    });
  }, []);

  const getRadarState = useCallback((): RadarState => {
    return (
      simRef.current?.getRadarState() ?? {
        carX: -117.3,
        carZ: 25.8,
        carYawRad: 0,
        traffic: [],
      }
    );
  }, []);

  // Smooth Q/E camera yaw rotation while on foot
  useEffect(() => {
    let raf = 0;
    let lastMs = performance.now();
    const tickLook = (now: number) => {
      const dt = Math.min(0.05, (now - lastMs) / 1000);
      lastMs = now;
      const sim = simRef.current;
      if (sim && sim.playerOnFoot && !settingsOpen && !importerOpen && !soundModalOpen) {
        const k = keysRef.current;
        const lookDir = (k['KeyE'] ? 1 : 0) - (k['KeyQ'] ? 1 : 0);
        if (lookDir !== 0) {
          sim.orbitFreeLook(lookDir * dt * 260, 0);
        }
      }
      raf = requestAnimationFrame(tickLook);
    };
    raf = requestAnimationFrame(tickLook);
    return () => cancelAnimationFrame(raf);
  }, [settingsOpen, importerOpen, soundModalOpen]);

  // Keyboard Driving & On-Foot Controls
  useEffect(() => {
    const syncKeyboardInputs = () => {
      const sim = simRef.current;
      if (!sim) return;
      const k = keysRef.current;

      if (sim.playerOnFoot) {
        const fwd = (k['KeyW'] || k['ArrowUp'] ? 1 : 0) - (k['KeyS'] || k['ArrowDown'] ? 1 : 0);
        const side = (k['KeyD'] || k['ArrowRight'] ? 1 : 0) - (k['KeyA'] || k['ArrowLeft'] ? 1 : 0);
        sim.onFootInputs.moveZ = fwd;
        sim.onFootInputs.moveX = side;
        sim.onFootInputs.sprint = Boolean(k['ShiftLeft'] || k['ShiftRight']);
        sim.onFootInputs.jump = Boolean(k['Space']);
        return;
      }

      if (k['KeyW'] || k['ArrowUp']) sim.inputs.throttle = 1;
      else if (
        (k['KeyW'] === false || k['ArrowUp'] === false) &&
        !(settings.mouseSteering && mouseButtonsRef.current.left)
      ) {
        sim.inputs.throttle = 0;
      }

      if (k['KeyS'] || k['ArrowDown']) sim.inputs.brake = 1;
      else if (
        (k['KeyS'] === false || k['ArrowDown'] === false) &&
        !(settings.mouseSteering && mouseButtonsRef.current.right)
      ) {
        sim.inputs.brake = 0;
      }

      if (k['ShiftLeft'] || k['ShiftRight']) sim.inputs.clutch = 1;
      else if (k['ShiftLeft'] === false || k['ShiftRight'] === false) sim.inputs.clutch = 0;

      const left = k['KeyA'] || k['ArrowLeft'];
      const right = k['KeyD'] || k['ArrowRight'];
      if (left && !right) {
        sim.inputs.steeringTarget = -1;
        sim.inputs.steeringFromWheel = false;
      } else if (right && !left) {
        sim.inputs.steeringTarget = 1;
        sim.inputs.steeringFromWheel = false;
      } else if (!sim.inputs.steeringFromWheel) {
        sim.inputs.steeringTarget = 0;
      }

      sim.inputs.horn = Boolean(k['KeyH']);
    };

    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inFormField = Boolean(
        target &&
          (target.tagName === 'INPUT' ||
            target.tagName === 'TEXTAREA' ||
            target.tagName === 'SELECT' ||
            target.isContentEditable)
      );
      if (inFormField && e.code !== 'Escape') return;
      if (e.repeat) return;

      const sim = simRef.current;
      if (!sim) return;
      sim.audio.unlock();

      if (e.code === 'Escape') {
        if (soundModalOpen) {
          setSoundModalOpen(false);
          setPendingSoundFile(null);
          sim.setPaused(false);
          return;
        }
        if (importerOpen) {
          setImporterOpen(false);
          sim.setPaused(false);
          return;
        }
        setSettingsOpen((open) => {
          const next = !open;
          sim.setPaused(next);
          return next;
        });
        return;
      }

      if (settingsOpen || importerOpen || soundModalOpen) {
        return;
      }

      keysRef.current[e.code] = true;

      if (e.code === 'KeyZ') {
        setZenMode((z) => !z);
        return;
      }

      if (e.code === 'KeyM') {
        const nextMouseSteer = !settings.mouseSteering;
        handleSettingsChange({ ...settings, mouseSteering: nextMouseSteer });
        return;
      }

      if (e.code === 'KeyF') {
        sim.toggleExitEnterVehicle();
        syncKeyboardInputs();
        return;
      }

      if (e.code === 'KeyX') {
        sim.resetVehicle();
      } else if (!sim.playerOnFoot) {
        if (e.code === 'Space') {
          e.preventDefault();
          if (speedKmhRef.current > 6) {
            spaceHandbrakeHoldRef.current = true;
            sim.inputs.handbrake = true;
          } else {
            spaceHandbrakeHoldRef.current = false;
            sim.inputs.handbrake = !sim.inputs.handbrake;
          }
        } else if (e.code === 'KeyI') {
          sim.toggleIgnition();
        } else if (e.code === 'KeyC') {
          cycleCamera();
        } else if (e.code === 'KeyL') {
          sim.cycleHeadlights();
        } else if (e.code === 'BracketLeft') {
          sim.toggleLeftSignal();
        } else if (e.code === 'BracketRight') {
          sim.toggleRightSignal();
        } else if (e.code === 'KeyP') {
          sim.shiftGear('P');
        } else if (e.code === 'KeyR') {
          sim.shiftGear('R');
        } else if (e.code === 'KeyN' || e.code === 'Numpad0') {
          sim.shiftGear('N');
        } else if (e.code.startsWith('Digit') || e.code.startsWith('Numpad')) {
          const num = e.code.replace('Digit', '').replace('Numpad', '');
          if (['1', '2', '3', '4', '5', '6'].includes(num)) {
            sim.shiftGear(num as GearState);
          }
        } else if (e.code === 'KeyE') {
          const idx = GEAR_ORDER.indexOf(telemetry.gear);
          if (idx >= 0 && idx < GEAR_ORDER.length - 1) {
            sim.shiftGear(GEAR_ORDER[idx + 1]);
          }
        } else if (e.code === 'KeyQ') {
          const idx = GEAR_ORDER.indexOf(telemetry.gear);
          if (idx > 0) {
            sim.shiftGear(GEAR_ORDER[idx - 1]);
          }
        }
      } else if (e.code === 'Space') {
        e.preventDefault();
      }

      syncKeyboardInputs();
    };

    const onKeyUp = (e: KeyboardEvent) => {
      keysRef.current[e.code] = false;
      if (e.code === 'Space' && spaceHandbrakeHoldRef.current) {
        spaceHandbrakeHoldRef.current = false;
        if (simRef.current) {
          simRef.current.inputs.handbrake = false;
        }
      }
      syncKeyboardInputs();
    };

    const onWindowBlur = () => {
      keysRef.current = {};
      if (spaceHandbrakeHoldRef.current && simRef.current) {
        spaceHandbrakeHoldRef.current = false;
        simRef.current.inputs.handbrake = false;
      }
      clearMouseDrivingInputs();
      syncKeyboardInputs();
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onWindowBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onWindowBlur);
    };
  }, [
    clearMouseDrivingInputs,
    cycleCamera,
    handleSettingsChange,
    importerOpen,
    settings,
    settingsOpen,
    soundModalOpen,
    telemetry.gear,
  ]);

  // Camera Drag-Orbit, Mouse Steering & Scroll Zoom Handlers
  const handleCanvasPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const sim = simRef.current;
    if (!sim) return;
    sim.audio.unlock();
    if (settingsOpen || importerOpen || soundModalOpen) return;

    if (settings.mouseSteering && e.pointerType === 'mouse' && !sim.playerOnFoot) {
      if (e.button === 0) {
        mouseButtonsRef.current.left = true;
        sim.inputs.throttle = 1;
      } else if (e.button === 2) {
        mouseButtonsRef.current.right = true;
        sim.inputs.brake = 1;
        if (orbitPtrRef.current === null) {
          orbitPtrRef.current = { id: e.pointerId, x: e.clientX, y: e.clientY };
        }
      } else if (e.button === 1) {
        e.preventDefault();
        mouseButtonsRef.current.middle = true;
        if (speedKmhRef.current > 6) {
          mouseHandbrakeHoldRef.current = true;
          sim.inputs.handbrake = true;
        } else {
          mouseHandbrakeHoldRef.current = false;
          sim.inputs.handbrake = !sim.inputs.handbrake;
        }
      }
      return;
    }

    if (orbitPtrRef.current !== null) return;
    orbitPtrRef.current = { id: e.pointerId, x: e.clientX, y: e.clientY };
  };

  const handleCanvasPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const sim = simRef.current;
    if (!sim || settingsOpen || importerOpen || soundModalOpen) return;

    if (settings.mouseSteering && e.pointerType === 'mouse' && !sim.playerOnFoot) {
      const rect = e.currentTarget.getBoundingClientRect();
      const raw = ((e.clientX - rect.left) / Math.max(1, rect.width) - 0.5) * 2;
      const dead = 0.04;
      const mag = Math.abs(raw);
      const scaled = mag <= dead ? 0 : (Math.sign(raw) * (mag - dead)) / (1 - dead);
      const sens = Math.max(0.5, settings.steeringSensitivity);
      sim.inputs.steeringTarget = Math.max(
        -1,
        Math.min(1, scaled * Math.min(1.35, 0.85 + sens * 0.3))
      );
      sim.inputs.steeringFromWheel = true;

      if (mouseButtonsRef.current.right && orbitPtrRef.current?.id === e.pointerId) {
        const dx = e.clientX - orbitPtrRef.current.x;
        const dy = e.clientY - orbitPtrRef.current.y;
        orbitPtrRef.current.x = e.clientX;
        orbitPtrRef.current.y = e.clientY;
        sim.orbitFreeLook(dx, dy);
      }
      return;
    }

    if (!orbitPtrRef.current || orbitPtrRef.current.id !== e.pointerId) return;
    const dx = e.clientX - orbitPtrRef.current.x;
    const dy = e.clientY - orbitPtrRef.current.y;
    orbitPtrRef.current.x = e.clientX;
    orbitPtrRef.current.y = e.clientY;
    sim.orbitFreeLook(dx, dy);
  };

  const handleCanvasPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (orbitPtrRef.current?.id === e.pointerId) {
      orbitPtrRef.current = null;
    }
    if (e.pointerType === 'mouse') {
      const sim = simRef.current;
      if (e.button === 0 && mouseButtonsRef.current.left) {
        mouseButtonsRef.current.left = false;
        if (sim && !keysRef.current['KeyW'] && !keysRef.current['ArrowUp']) {
          sim.inputs.throttle = 0;
        }
      }
      if (e.button === 2 && mouseButtonsRef.current.right) {
        mouseButtonsRef.current.right = false;
        if (sim && !keysRef.current['KeyS'] && !keysRef.current['ArrowDown']) {
          sim.inputs.brake = 0;
        }
      }
      if (e.button === 1 && mouseButtonsRef.current.middle) {
        mouseButtonsRef.current.middle = false;
        if (sim && mouseHandbrakeHoldRef.current) {
          mouseHandbrakeHoldRef.current = false;
          sim.inputs.handbrake = false;
        }
      }
    }
  };

  return (
    <div
      className="relative w-full h-full bg-slate-950 overflow-hidden select-none touch-none"
      onContextMenu={(e) => e.preventDefault()}
      onPointerDown={handleCanvasPointerDown}
      onPointerMove={handleCanvasPointerMove}
      onPointerUp={handleCanvasPointerUp}
      onPointerCancel={handleCanvasPointerUp}
      onWheel={(e) => {
        if (!settingsOpen && !importerOpen && !soundModalOpen) {
          simRef.current?.zoomFreeLook(e.deltaY);
        }
      }}
    >
      {/* Isolated WebGL Canvas Container */}
      <div ref={mountRef} className="absolute inset-0 w-full h-full" />

      {/* Initial Loading or Error State */}
      {!ready && !errorMsg && (
        <div className="absolute inset-0 z-40 bg-slate-950 flex flex-col items-center justify-center gap-3 text-slate-100">
          <div className="font-display font-bold text-2xl tracking-wide">
            Apex Drive 3D
          </div>
          <div className="text-xs text-slate-400">
            Initializing 3D physics & open-world terrain...
          </div>
        </div>
      )}

      {errorMsg && (
        <div className="absolute inset-0 z-40 bg-slate-950 flex flex-col items-center justify-center p-6 text-center gap-2">
          <div className="font-display font-bold text-xl text-rose-400">
            3D Renderer Unavailable
          </div>
          <p className="text-sm text-slate-300 max-w-md">{errorMsg}</p>
        </div>
      )}

      {/* Top Instrument HUD & Vehicle Switches */}
      {ready && (
        <DashboardHUD
          telemetry={telemetry}
          cameraMode={cameraMode}
          zenMode={zenMode}
          hasCustomVehicle={Boolean(customVehicleConfig?.enabled)}
          hasCustomSound={Boolean(customEngineSoundConfig?.enabled)}
          onIgnition={() => simRef.current?.toggleIgnition()}
          onCycleCamera={cycleCamera}
          onResetCar={() => simRef.current?.resetVehicle()}
          onToggleExitEnter={() => simRef.current?.toggleExitEnterVehicle()}
          onToggleZenMode={() => setZenMode((z) => !z)}
          onOpenSettings={handleOpenSettings}
          onOpenImporter={handleOpenImporter}
          onOpenSoundImporter={handleOpenSoundFromHud}
          onCycleHeadlights={() => simRef.current?.cycleHeadlights()}
          onToggleLeftSignal={() => simRef.current?.toggleLeftSignal()}
          onToggleRightSignal={() => simRef.current?.toggleRightSignal()}
          onHornChange={(active) => {
            if (simRef.current) {
              simRef.current.audio.unlock();
              simRef.current.inputs.horn = active;
            }
          }}
        />
      )}

      {/* GPS Open-World Radar */}
      <Minimap
        getRadarState={getRadarState}
        visible={ready && !zenMode && settings.showMinimap !== false}
      />

      {/* Free-Look Camera & Mouse Steering Helper Hints */}
      {ready && !telemetry.playerOnFoot && cameraMode === 'freelook' && !settings.mouseSteering && (
        <div className="pointer-events-none absolute top-24 [@media(max-height:500px)]:top-[54px] left-1/2 -translate-x-1/2 z-10 text-[11px] text-slate-200 bg-slate-950/75 px-3 py-1 rounded-lg border border-white/10">
          Drag screen to orbit · Scroll to zoom
        </div>
      )}
      {ready && !telemetry.playerOnFoot && !zenMode && settings.mouseSteering && (
        <div className="pointer-events-none absolute top-24 [@media(max-height:500px)]:top-[54px] left-1/2 -translate-x-1/2 z-10 text-[11px] text-amber-200 bg-slate-950/80 px-3 py-1 rounded-lg border border-amber-400/35 whitespace-nowrap">
          Mouse Steer ON (M) · L-Click Gas · R-Click Brake
        </div>
      )}

      {/* Driving Controls vs On-Foot Character Controls */}
      {ready && telemetry.playerOnFoot && (
        <OnFootControls
          nearCar={telemetry.nearCar}
          distanceToCarM={telemetry.distanceToCarM}
          onMoveChange={(moveX, moveZ, autoSprint) => {
            if (!simRef.current) return;
            simRef.current.audio.unlock();
            simRef.current.onFootInputs.moveX = moveX;
            simRef.current.onFootInputs.moveZ = moveZ;
            simRef.current.onFootInputs.sprint = autoSprint;
          }}
          onSprintToggle={(sprinting) => {
            if (!simRef.current) return;
            simRef.current.onFootInputs.sprint = sprinting;
          }}
          onJumpChange={(jumping) => {
            if (!simRef.current) return;
            simRef.current.audio.unlock();
            simRef.current.onFootInputs.jump = jumping;
          }}
          onEnterCar={() => simRef.current?.toggleExitEnterVehicle()}
        />
      )}

      {/* Bottom-Left Touch Control: Drag-to-Steer Wheel */}
      {ready && !telemetry.playerOnFoot && (
        <div className="absolute left-[max(0.75rem,env(safe-area-inset-left))] sm:left-[max(1.25rem,env(safe-area-inset-left))] bottom-3 sm:bottom-5 [@media(max-height:500px)]:bottom-2 z-20">
          <SteeringWheelControl
            steeringWheelDeg={telemetry.steeringWheelDeg}
            onSteerChange={(norm, active) => {
              if (!simRef.current) return;
              simRef.current.audio.unlock();
              simRef.current.inputs.steeringTarget = norm;
              simRef.current.inputs.steeringFromWheel = active;
            }}
          />
        </div>
      )}

      {/* Upper-Right Gear Shifter Panel (below Dashboard) */}
      {ready && !zenMode && !telemetry.playerOnFoot && (
        <div className="fixed right-[max(0.625rem,env(safe-area-inset-right))] sm:right-[max(0.75rem,env(safe-area-inset-right))] md:right-[max(1rem,env(safe-area-inset-right))] top-[130px] sm:top-[56px] [@media(max-height:500px)]:top-[48px] [@media(max-height:500px)]:scale-[0.82] origin-top-right z-30">
          <ManualShifter
            currentGear={telemetry.gear}
            clutchPressed={telemetry.clutch}
            onSelectGear={(g) => simRef.current?.shiftGear(g)}
          />
        </div>
      )}

      {/* Bottom-Right Touch Controls: Pedals Only */}
      {ready && !telemetry.playerOnFoot && (
        <div className="absolute right-[max(0.75rem,env(safe-area-inset-right))] sm:right-[max(1.25rem,env(safe-area-inset-right))] bottom-3 sm:bottom-5 [@media(max-height:500px)]:bottom-2 z-20 flex flex-col items-end">
          <PedalCluster
            throttle={telemetry.throttle}
            brake={telemetry.brake}
            clutch={telemetry.clutch}
            handbrake={telemetry.handbrake}
            speedKmh={telemetry.speedKmh}
            clutchBitePct={telemetry.clutchBitePct}
            onThrottle={(v) => {
              if (simRef.current) {
                simRef.current.audio.unlock();
                simRef.current.inputs.throttle = v;
              }
            }}
            onBrake={(v) => {
              if (simRef.current) {
                simRef.current.audio.unlock();
                simRef.current.inputs.brake = v;
              }
            }}
            onClutch={(v) => {
              if (simRef.current) {
                simRef.current.audio.unlock();
                simRef.current.inputs.clutch = v;
              }
            }}
            onHandbrake={(active) => {
              if (simRef.current) {
                simRef.current.audio.unlock();
                simRef.current.inputs.handbrake = active;
              }
            }}
          />
        </div>
      )}

      {/* Pause & Settings Overlay */}
      <SettingsModal
        open={settingsOpen}
        settings={{ ...settings, timeOfDayHours: telemetry.timeOfDayHours }}
        odometerKm={telemetry.odometerKm}
        fuelPct={telemetry.fuelPct}
        customVehicle={customVehicleConfig}
        customEngineSound={customEngineSoundConfig}
        onClose={handleCloseSettings}
        onChangeSettings={handleSettingsChange}
        onResetCar={() => simRef.current?.resetVehicle()}
        onTeleport={(x, z, yaw) => simRef.current?.resetVehicle(x, z, yaw)}
        onRefuel={() => simRef.current?.refuel()}
        onOpenImporter={handleOpenImporter}
        onResetVehicleModel={() => simRef.current?.resetToDefaultVehicle()}
        onImportEngineSound={triggerSoundFilePicker}
        onManageEngineSound={handleManageEngineSound}
        onRemoveEngineSound={() => simRef.current?.resetEngineSoundToDefault()}
      />

      {/* Native Android Audio File Picker (WAV / MP3 / OGG) */}
      <input
        ref={soundFileInputRef}
        type="file"
        accept=".wav,.mp3,.ogg,audio/wav,audio/x-wav,audio/mpeg,audio/mp3,audio/ogg,audio/*"
        className="sr-only"
        onChange={handleSoundFileChange}
      />

      {/* Custom Engine Sound Preview & Management Modal */}
      <EngineSoundModal
        open={soundModalOpen}
        activeConfig={customEngineSoundConfig}
        pendingFile={pendingSoundFile}
        pendingSelectionId={pendingSoundSelectionId}
        sharedAudioCtx={simRef.current?.audio.getContext() ?? null}
        onClose={handleCloseSoundModal}
        onTriggerFilePicker={triggerSoundFilePicker}
        onApply={(audioBuffer, cfg, rawBuffer) => {
          simRef.current?.applyCustomEngineSound(audioBuffer, cfg, rawBuffer);
        }}
        onUpdateActiveBaseRpm={(rpm) => {
          simRef.current?.updateCustomEngineBaseRpm(rpm);
        }}
        onRemove={() => {
          simRef.current?.resetEngineSoundToDefault();
        }}
      />

      {/* 3D Vehicle Model Importer & Preview Modal */}
      {(() => {
        const customState = simRef.current?.getCustomVehicleState();
        return (
          <VehicleImporterModal
            open={importerOpen}
            activeSourceRoot={customState?.sourceRoot ?? null}
            activeNodes={customState?.nodes ?? []}
            activeConfig={customState?.config ?? customVehicleConfig}
            maxAnisotropy={customState?.maxAnisotropy ?? 4}
            onClose={handleCloseImporter}
            onApply={(sourceRoot, nodes, cfg) => {
              simRef.current?.applyCustomVehicleModel(sourceRoot, nodes, cfg);
            }}
            onResetDefault={() => {
              simRef.current?.resetToDefaultVehicle();
            }}
          />
        );
      })()}
    </div>
  );
}
