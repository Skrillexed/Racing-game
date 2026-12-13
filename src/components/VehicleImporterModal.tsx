import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  AlertTriangle,
  Car,
  Check,
  FolderPlus,
  Play,
  RotateCcw,
  Sliders,
  Trash2,
  Upload,
  Wrench,
  X,
} from 'lucide-react';
import {
  buildCustomBodyAndWheels,
  autoDetectWheels,
  computeSuggestedTransform,
  disposeObject3D,
  filesToStagedInputs,
  getFileExt,
  ImportedModelResult,
  loadImportedVehicleModel,
} from '../sim/modelImporter';
import { filesToStoredBundle, saveImportedModelBundle } from '../sim/modelStorage';
import { WHEEL_RADIUS } from '../sim/drivetrain';
import {
  CustomVehicleConfig,
  CustomVehicleTransform,
  ModelNodeInfo,
  WheelAssignmentMap,
  WheelSlot,
} from '../types/simulator';

interface VehicleImporterModalProps {
  open: boolean;
  activeSourceRoot: THREE.Group | null;
  activeNodes: ModelNodeInfo[];
  activeConfig: CustomVehicleConfig | null;
  maxAnisotropy: number;
  onClose: () => void;
  onApply: (
    sourceRoot: THREE.Group,
    nodes: ModelNodeInfo[],
    config: CustomVehicleConfig
  ) => void;
  onResetDefault: () => void;
}

const WHEEL_SLOTS: Array<{ key: WheelSlot; label: string; short: string }> = [
  { key: 'fl', label: 'Front-Left Wheel (FL)', short: 'FL' },
  { key: 'fr', label: 'Front-Right Wheel (FR)', short: 'FR' },
  { key: 'rl', label: 'Rear-Left Wheel (RL)', short: 'RL' },
  { key: 'rr', label: 'Rear-Right Wheel (RR)', short: 'RR' },
];

// Log-scale slider helpers for 0.0002 .. 20.0 scale range (supports mm/cm/m FBX & OBJ exports)
const MIN_SCALE = 0.0002;
const MAX_SCALE = 20.0;
function scaleToSlider(scale: number): number {
  const clamped = THREE.MathUtils.clamp(scale, MIN_SCALE, MAX_SCALE);
  return (
    (Math.log10(clamped) - Math.log10(MIN_SCALE)) /
    (Math.log10(MAX_SCALE) - Math.log10(MIN_SCALE))
  ) * 1000;
}
function sliderToScale(val: number): number {
  const t = THREE.MathUtils.clamp(val / 1000, 0, 1);
  const exp = Math.log10(MIN_SCALE) + t * (Math.log10(MAX_SCALE) - Math.log10(MIN_SCALE));
  return Number(Math.pow(10, exp).toFixed(4));
}

export const VehicleImporterModal: React.FC<VehicleImporterModalProps> = ({
  open,
  activeSourceRoot,
  activeNodes,
  activeConfig,
  maxAnisotropy,
  onClose,
  onApply,
  onResetDefault,
}) => {
  const mainFileInputRef = useRef<HTMLInputElement | null>(null);
  const auxFileInputRef = useRef<HTMLInputElement | null>(null);
  const previewMountRef = useRef<HTMLDivElement | null>(null);

  const [activeTab, setActiveTab] = useState<'transform' | 'wheels'>('transform');
  const [stagedFiles, setStagedFiles] = useState<File[]>([]);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);

  // Loaded model currently being previewed (either newly imported or cloned ref of activeSourceRoot)
  const [previewResult, setPreviewResult] = useState<ImportedModelResult | null>(null);
  const ownedSourceRef = useRef<THREE.Group | null>(null);

  const [transform, setTransform] = useState<CustomVehicleTransform>({
    position: [0, 0, 0],
    rotationDeg: [0, 0, 0],
    scale: 1,
  });
  const [wheels, setWheels] = useState<WheelAssignmentMap>({
    fl: null,
    fr: null,
    rl: null,
    rr: null,
  });
  const [showGuide, setShowGuide] = useState(true);
  const [spinPreview, setSpinPreview] = useState(true);

  // Refs for Three.js preview scene
  const previewApiRef = useRef<{
    rebuildVehicle: (
      sourceRoot: THREE.Group | null,
      cfg: CustomVehicleConfig | null
    ) => void;
    setGuideVisible: (v: boolean) => void;
    setSpinActive: (v: boolean) => void;
    resetCamera: () => void;
  } | null>(null);

  // Initialize modal state when opened
  useEffect(() => {
    if (!open) return;
    setErrorMsg(null);
    setWarnings([]);
    setStagedFiles([]);

    if (activeSourceRoot && activeConfig) {
      setTransform({
        position: [...activeConfig.transform.position] as [number, number, number],
        rotationDeg: [...activeConfig.transform.rotationDeg] as [number, number, number],
        scale: activeConfig.transform.scale,
      });
      setWheels({ ...activeConfig.wheels });
      setPreviewResult({
        root: activeSourceRoot,
        modelName: activeConfig.modelName,
        format: activeConfig.format,
        nodes: activeNodes,
        suggestedTransform: activeConfig.transform,
        suggestedWheels: activeConfig.wheels,
        triangleCount: activeNodes.reduce((acc, n) => acc + n.triangleCount, 0),
        meshCount: activeNodes.length,
        warnings: [],
        disposeSource: () => {
          // Do not dispose activeSourceRoot while editing
        },
      });
      ownedSourceRef.current = null;
    } else {
      setPreviewResult(null);
      setTransform({ position: [0, 0, 0], rotationDeg: [0, 0, 0], scale: 1 });
      setWheels({ fl: null, fr: null, rl: null, rr: null });
    }
  }, [open, activeSourceRoot, activeNodes, activeConfig]);

  // Dispose any newly loaded preview source if modal closes without applying it
  const disposeOwnedSourceIfUnused = useCallback(
    (exceptRoot?: THREE.Group | null) => {
      if (
        ownedSourceRef.current &&
        ownedSourceRef.current !== exceptRoot &&
        ownedSourceRef.current !== activeSourceRoot
      ) {
        disposeObject3D(ownedSourceRef.current);
      }
      ownedSourceRef.current = null;
    },
    [activeSourceRoot]
  );

  useEffect(() => {
    if (!open) {
      disposeOwnedSourceIfUnused(null);
    }
    return () => {
      disposeOwnedSourceIfUnused(null);
    };
  }, [open, disposeOwnedSourceIfUnused]);

  // Mount & manage the interactive 3D Preview WebGL canvas while modal is open
  useEffect(() => {
    if (!open) return;
    const container = previewMountRef.current;
    if (!container) return;

    const isSoftwareGl = (() => {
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
    })();

    const w = Math.max(240, container.clientWidth);
    const h = Math.max(180, container.clientHeight);

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(w, h);
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0b1220);

    const pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();

    const camera = new THREE.PerspectiveCamera(44, w / h, 0.1, 120);
    camera.position.set(4.3, 2.0, 4.8);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(0, 0.2, 0);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.08;
    controls.minDistance = 2.0;
    controls.maxDistance = 16.0;
    controls.maxPolarAngle = Math.PI * 0.62;
    controls.update();

    // 3-point preview lighting rig
    const hemi = new THREE.HemisphereLight(0xdbeafe, 0x1e293b, 1.0);
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xfff7ed, 2.2);
    keyLight.position.set(5, 8, 6);
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x93c5fd, 1.1);
    rimLight.position.set(-6, 4, -5);
    scene.add(rimLight);

    // Reference ground plane & grid at y = -0.44 (physics ground level)
    const grid = new THREE.GridHelper(14, 28, 0x38bdf8, 0x1e293b);
    grid.position.y = -0.44;
    scene.add(grid);

    // Physics Alignment Guide (chassis footprint + 4 wheel hub target rings)
    const guideGroup = new THREE.Group();
    const chassisOutlineGeo = new THREE.EdgesGeometry(new THREE.BoxGeometry(1.84, 1.05, 4.52));
    const chassisOutlineMat = new THREE.LineBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.45,
    });
    const chassisGuide = new THREE.LineSegments(chassisOutlineGeo, chassisOutlineMat);
    chassisGuide.position.set(0, 0.35, 0);
    guideGroup.add(chassisGuide);

    // Forward arrow indicator (+Z)
    const arrowGeo = new THREE.ConeGeometry(0.18, 0.45, 8);
    arrowGeo.rotateX(Math.PI / 2);
    const arrowMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8, wireframe: true });
    const forwardArrow = new THREE.Mesh(arrowGeo, arrowMat);
    forwardArrow.position.set(0, -0.35, 2.55);
    guideGroup.add(forwardArrow);

    // 4 Physics Wheel Position Rings (FL, FR, RL, RR)
    const wheelPositions: [number, number, number][] = [
      [0.81, -0.14, 1.34],
      [-0.81, -0.14, 1.34],
      [0.81, -0.14, -1.34],
      [-0.81, -0.14, -1.34],
    ];
    const wheelRingGeo = new THREE.TorusGeometry(WHEEL_RADIUS, 0.025, 8, 24);
    wheelRingGeo.rotateY(Math.PI / 2);
    const wheelRingMat = new THREE.MeshBasicMaterial({
      color: 0x22d3ee,
      transparent: true,
      opacity: 0.75,
    });

    // Default fallback wheel meshes for unassigned preview slots
    const fallbackTireGeo = new THREE.CylinderGeometry(WHEEL_RADIUS, WHEEL_RADIUS, 0.24, 20);
    fallbackTireGeo.rotateZ(Math.PI / 2);
    const fallbackTireMat = new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      roughness: 0.85,
      metalness: 0.1,
    });
    const fallbackSpokeGeo = new THREE.BoxGeometry(0.25, WHEEL_RADIUS * 1.3, 0.05);
    const fallbackRimMat = new THREE.MeshStandardMaterial({
      color: 0x94a3b8,
      metalness: 0.8,
      roughness: 0.25,
    });

    const vehicleRoot = new THREE.Group();
    const previewBodySlot = new THREE.Group();
    vehicleRoot.add(previewBodySlot);
    scene.add(vehicleRoot);

    const previewWheelAnchors: THREE.Group[] = [];
    for (let i = 0; i < 4; i++) {
      const [wx, wy, wz] = wheelPositions[i];
      const ring = new THREE.Mesh(wheelRingGeo, wheelRingMat);
      ring.position.set(wx, wy, wz);
      guideGroup.add(ring);

      const anchor = new THREE.Group();
      anchor.position.set(wx, wy, wz);
      vehicleRoot.add(anchor);
      previewWheelAnchors.push(anchor);
    }
    scene.add(guideGroup);

    let disposed = false;
    let frameId = 0;
    let spinEnabled = true;
    let spinPhase = 0;
    let steerPhase = 0;
    let lastTime = performance.now();

    const clearPreviewMeshes = () => {
      while (previewBodySlot.children.length > 0) {
        const c = previewBodySlot.children[0];
        previewBodySlot.remove(c);
        disposeObject3D(c);
      }
      for (const anchor of previewWheelAnchors) {
        while (anchor.children.length > 0) {
          const c = anchor.children[0];
          anchor.remove(c);
          disposeObject3D(c);
        }
      }
    };

    const rebuildVehicle = (
      sourceRoot: THREE.Group | null,
      cfg: CustomVehicleConfig | null
    ) => {
      clearPreviewMeshes();
      if (!sourceRoot || !cfg) return;
      const { bodyWrapper, wheelMeshes } = buildCustomBodyAndWheels(sourceRoot, cfg);
      previewBodySlot.add(bodyWrapper);

      const slots: WheelSlot[] = ['fl', 'fr', 'rl', 'rr'];
      slots.forEach((slot, idx) => {
        const assignment = cfg.wheels[slot];
        const customWheel = wheelMeshes[idx];
        if (assignment === '__none__') {
          // Hidden
        } else if (customWheel) {
          previewWheelAnchors[idx].add(customWheel);
        } else {
          // Default preview wheel so spin/steer is visible
          const def = new THREE.Group();
          const tire = new THREE.Mesh(fallbackTireGeo, fallbackTireMat);
          const spoke = new THREE.Mesh(fallbackSpokeGeo, fallbackRimMat);
          def.add(tire);
          def.add(spoke);
          previewWheelAnchors[idx].add(def);
        }
      });
    };

    const renderOnce = () => {
      if (disposed) return;
      renderer.render(scene, camera);
    };

    const afterDraw = (cb: () => void) => {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync ? gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0) : null;
      if (!sync) {
        frameId = window.setTimeout(cb, 80);
        return;
      }
      gl.flush();
      const poll = () => {
        if (disposed) {
          gl.deleteSync(sync);
          return;
        }
        const st = gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (st === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    };

    const tick = () => {
      if (disposed) return;
      const now = performance.now();
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;

      controls.update();

      if (spinEnabled) {
        spinPhase = (spinPhase + dt * 3.8) % (Math.PI * 2);
        steerPhase += dt * 1.9;
        const steerRad = Math.sin(steerPhase) * 0.42;

        for (let i = 0; i < 4; i++) {
          const anchor = previewWheelAnchors[i];
          anchor.rotation.set(0, 0, 0);
          anchor.rotation.order = 'YXZ';
          anchor.rotation.y = i < 2 ? steerRad : 0;
          anchor.rotation.x = spinPhase;
        }
      } else {
        for (let i = 0; i < 4; i++) {
          previewWheelAnchors[i].rotation.set(0, 0, 0);
        }
      }

      renderOnce();

      if (isSoftwareGl) {
        afterDraw(tick);
      } else {
        frameId = requestAnimationFrame(tick);
      }
    };

    const onResize = () => {
      if (disposed) return;
      const nw = Math.max(240, container.clientWidth);
      const nh = Math.max(180, container.clientHeight);
      camera.aspect = nw / nh;
      camera.updateProjectionMatrix();
      renderer.setSize(nw, nh);
    };

    const ro = new ResizeObserver(onResize);
    ro.observe(container);

    previewApiRef.current = {
      rebuildVehicle,
      setGuideVisible: (v: boolean) => {
        guideGroup.visible = v;
      },
      setSpinActive: (v: boolean) => {
        spinEnabled = v;
      },
      resetCamera: () => {
        camera.position.set(4.3, 2.0, 4.8);
        controls.target.set(0, 0.2, 0);
        controls.update();
      },
    };

    tick();

    return () => {
      disposed = true;
      previewApiRef.current = null;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      ro.disconnect();
      controls.dispose();
      clearPreviewMeshes();
      chassisOutlineGeo.dispose();
      chassisOutlineMat.dispose();
      arrowGeo.dispose();
      arrowMat.dispose();
      wheelRingGeo.dispose();
      wheelRingMat.dispose();
      fallbackTireGeo.dispose();
      fallbackTireMat.dispose();
      fallbackSpokeGeo.dispose();
      fallbackRimMat.dispose();
      grid.geometry.dispose();
      (grid.material as THREE.Material).dispose();
      renderer.dispose();
      if (renderer.domElement.parentElement === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, [open]);

  // Sync live transform / wheel edits into the 3D preview
  const draftConfig: CustomVehicleConfig | null = useMemo(() => {
    if (!previewResult) return null;
    return {
      enabled: true,
      modelName: previewResult.modelName,
      format: previewResult.format,
      transform,
      wheels,
      updatedAt: Date.now(),
    };
  }, [previewResult, transform, wheels]);

  useEffect(() => {
    if (!open || !previewApiRef.current) return;
    previewApiRef.current.rebuildVehicle(previewResult?.root ?? null, draftConfig);
  }, [open, previewResult, draftConfig]);

  useEffect(() => {
    previewApiRef.current?.setGuideVisible(showGuide);
  }, [showGuide]);

  useEffect(() => {
    previewApiRef.current?.setSpinActive(spinPreview);
  }, [spinPreview]);

  const parseStagedFiles = useCallback(
    async (files: File[], preserveTransformIfSameModel = false) => {
      if (!files.length) return;
      setLoading(true);
      setErrorMsg(null);
      setWarnings([]);

      try {
        const result = await loadImportedVehicleModel(
          filesToStagedInputs(files),
          maxAnisotropy
        );

        disposeOwnedSourceIfUnused(result.root);
        ownedSourceRef.current = result.root;
        setPreviewResult(result);
        setWarnings(result.warnings);

        if (!preserveTransformIfSameModel) {
          setTransform(result.suggestedTransform);
          setWheels(result.suggestedWheels);
        }
      } catch (err) {
        setErrorMsg(
          err instanceof Error
            ? err.message
            : 'Unable to load the selected 3D model file.'
        );
      } finally {
        setLoading(false);
      }
    },
    [disposeOwnedSourceIfUnused, maxAnisotropy]
  );

  const handlePrimaryFilesSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const picked = Array.from(e.target.files ?? []);
    e.target.value = '';
    if (!picked.length) return;

    // Validate if user only picked aux files without a primary model
    const hasPrimary = picked.some((f) =>
      ['obj', 'fbx', 'glb', 'gltf'].includes(getFileExt(f.name))
    );
    if (!hasPrimary && stagedFiles.length > 0) {
      // Merge with existing staged files
      const byName = new Map<string, File>();
      for (const f of stagedFiles) byName.set(f.name.toLowerCase(), f);
      for (const f of picked) byName.set(f.name.toLowerCase(), f);
      const merged = Array.from(byName.values());
      setStagedFiles(merged);
      await parseStagedFiles(merged, true);
      return;
    }

    setStagedFiles(picked);
    await parseStagedFiles(picked, false);
  };

  const handleAuxFilesSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const picked = Array.from(e.target.files ?? []);
    e.target.value = '';
    if (!picked.length) return;

    const byName = new Map<string, File>();
    for (const f of stagedFiles) byName.set(f.name.toLowerCase(), f);
    for (const f of picked) byName.set(f.name.toLowerCase(), f);
    const merged = Array.from(byName.values());
    setStagedFiles(merged);
    await parseStagedFiles(merged, true);
  };

  const handleCancel = () => {
    disposeOwnedSourceIfUnused(null);
    onClose();
  };

  const handleApply = async () => {
    if (!previewResult || !draftConfig) return;
    setLoading(true);
    try {
      if (stagedFiles.length > 0) {
        const bundle = await filesToStoredBundle(previewResult.modelName, stagedFiles);
        await saveImportedModelBundle(bundle);
      }
      // Hand ownership of ownedSourceRef to SimulatorCore
      ownedSourceRef.current = null;
      onApply(previewResult.root, previewResult.nodes, draftConfig);
      onClose();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Failed to apply custom vehicle model.'
      );
    } finally {
      setLoading(false);
    }
  };

  const handleResetToDefault = () => {
    disposeOwnedSourceIfUnused(null);
    setPreviewResult(null);
    setStagedFiles([]);
    onResetDefault();
    onClose();
  };

  const updatePos = (axis: 0 | 1 | 2, val: number) => {
    setTransform((prev) => {
      const nextPos: [number, number, number] = [...prev.position] as [number, number, number];
      nextPos[axis] = Number(THREE.MathUtils.clamp(val, -4, 4).toFixed(2));
      return { ...prev, position: nextPos };
    });
  };

  const updateRot = (axis: 0 | 1 | 2, deg: number) => {
    setTransform((prev) => {
      const nextRot: [number, number, number] = [...prev.rotationDeg] as [number, number, number];
      let wrapped = ((deg + 180) % 360 + 360) % 360 - 180;
      if (deg === 180) wrapped = 180;
      nextRot[axis] = Math.round(wrapped);
      return { ...prev, rotationDeg: nextRot };
    });
  };

  if (!open) return null;

  return (
    <div
      onPointerDown={(e) => e.stopPropagation()}
      className="fixed inset-0 z-50 bg-slate-950/92 flex items-center justify-center p-2 sm:p-4 overflow-y-auto"
    >
      <div className="w-full max-w-4xl bg-slate-900 border border-white/15 rounded-2xl p-3 sm:p-5 flex flex-col gap-3 text-slate-100 max-h-[95vh] overflow-y-auto">
        {/* Header */}
        <div className="flex items-center justify-between gap-2 border-b border-white/10 pb-2.5">
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-sky-500/15 border border-sky-400/30 flex items-center justify-center shrink-0">
              <Car className="w-5 h-5 text-sky-400" />
            </div>
            <div className="min-w-0">
              <h2 className="font-display font-bold text-base sm:text-lg text-white truncate">
                Custom 3D Vehicle Importer
              </h2>
              <p className="text-[11px] text-slate-400 truncate">
                {previewResult
                  ? `${previewResult.modelName} · ${previewResult.format.toUpperCase()} · ${previewResult.triangleCount.toLocaleString()} tris`
                  : 'Supports .FBX, .OBJ (+ .MTL & textures), .GLB, .GLTF'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleCancel}
            aria-label="Cancel and Close"
            className="min-h-[40px] min-w-[40px] px-3 rounded-xl bg-slate-800 border border-white/15 text-slate-200 text-xs font-semibold flex items-center gap-1.5"
          >
            <X className="w-4 h-4" />
            <span className="hidden sm:inline">Cancel</span>
          </button>
        </div>

        {/* Hidden Android-Compatible File Inputs */}
        <input
          ref={mainFileInputRef}
          type="file"
          multiple
          accept=".fbx,.obj,.mtl,.glb,.gltf,.bin,.png,.jpg,.jpeg,.webp,.bmp,.tga"
          onChange={handlePrimaryFilesSelected}
          className="hidden"
        />
        <input
          ref={auxFileInputRef}
          type="file"
          multiple
          accept=".mtl,.bin,.png,.jpg,.jpeg,.webp,.bmp,.tga,image/*"
          onChange={handleAuxFilesSelected}
          className="hidden"
        />

        {/* File Picker Bar */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => mainFileInputRef.current?.click()}
            disabled={loading}
            className="min-h-[42px] px-3.5 rounded-xl bg-sky-500 text-slate-950 font-semibold text-xs flex items-center gap-2 active:bg-sky-400 disabled:opacity-60"
          >
            <Upload className="w-4 h-4" />
            <span>{previewResult ? 'Change 3D Model' : 'Select 3D Model (.FBX / .OBJ / .GLB / .GLTF)'}</span>
          </button>

          {stagedFiles.length > 0 && (
            <button
              type="button"
              onClick={() => auxFileInputRef.current?.click()}
              disabled={loading}
              className="min-h-[42px] px-3 rounded-xl bg-slate-800 border border-white/15 text-slate-100 text-xs font-semibold flex items-center gap-1.5 active:bg-slate-700"
            >
              <FolderPlus className="w-4 h-4 text-amber-400" />
              <span>Add .MTL / Textures / .BIN</span>
            </button>
          )}

          {activeConfig?.enabled && (
            <button
              type="button"
              onClick={handleResetToDefault}
              className="min-h-[42px] px-3 rounded-xl bg-rose-950/70 border border-rose-500/40 text-rose-200 text-xs font-semibold flex items-center gap-1.5 ml-auto"
            >
              <Trash2 className="w-4 h-4" />
              <span>Reset to Default Car</span>
            </button>
          )}
        </div>

        {/* Staged File Chips */}
        {stagedFiles.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {stagedFiles.map((f) => (
              <span
                key={f.name}
                className="px-2 py-0.5 rounded-md bg-slate-800 border border-white/10 text-[10px] font-telemetry text-slate-300"
              >
                {f.name} ({Math.max(1, Math.round(f.size / 1024))} KB)
              </span>
            ))}
          </div>
        )}

        {/* Errors & Warnings */}
        {errorMsg && (
          <div className="bg-rose-950/80 border border-rose-500/50 rounded-xl p-3 text-xs text-rose-100 flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
            <span>{errorMsg}</span>
          </div>
        )}

        {warnings.length > 0 && (
          <div className="bg-amber-950/70 border border-amber-500/40 rounded-xl p-2.5 text-[11px] text-amber-100 flex flex-col gap-1">
            {warnings.map((w, idx) => (
              <div key={idx} className="flex items-start gap-1.5">
                <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />
                <span>{w}</span>
              </div>
            ))}
          </div>
        )}

        {/* Main Content: 3D Preview + Adjustment Controls */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
          {/* Interactive 3D Preview Panel */}
          <div className="lg:col-span-7 flex flex-col gap-2">
            <div className="relative w-full h-[240px] sm:h-[310px] rounded-xl overflow-hidden border border-white/15 bg-slate-950">
              <div ref={previewMountRef} className="w-full h-full touch-none" />

              {!previewResult && !loading && (
                <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center p-4 text-center gap-1.5">
                  <Car className="w-9 h-9 text-slate-600" />
                  <p className="text-xs font-medium text-slate-300">
                    Select a .FBX, .OBJ, .GLB, or .GLTF car model from your device
                  </p>
                  <p className="text-[11px] text-slate-500 max-w-xs">
                    For FBX or OBJ cars with external textures, select the model and texture/.mtl files together (or attach textures afterward).
                  </p>
                </div>
              )}

              {loading && (
                <div className="absolute inset-0 bg-slate-950/80 flex items-center justify-center text-xs font-semibold text-sky-300">
                  Loading & optimizing 3D model...
                </div>
              )}

              {/* Preview Viewport Controls */}
              <div className="absolute top-2 left-2 right-2 flex items-center justify-between pointer-events-none">
                <span className="px-2 py-0.5 rounded-md bg-slate-950/85 border border-white/10 text-[10px] text-slate-300">
                  Drag to rotate · Pinch/Scroll to zoom
                </span>
                <div className="flex items-center gap-1 pointer-events-auto">
                  <button
                    type="button"
                    onClick={() => setShowGuide((g) => !g)}
                    className={`px-2 py-1 rounded-lg text-[10px] font-semibold border ${
                      showGuide
                        ? 'bg-sky-500 text-slate-950 border-sky-300'
                        : 'bg-slate-950/85 text-slate-300 border-white/15'
                    }`}
                  >
                    Chassis Guide
                  </button>
                  <button
                    type="button"
                    onClick={() => setSpinPreview((s) => !s)}
                    className={`px-2 py-1 rounded-lg text-[10px] font-semibold border flex items-center gap-1 ${
                      spinPreview
                        ? 'bg-emerald-600 text-white border-emerald-400'
                        : 'bg-slate-950/85 text-slate-300 border-white/15'
                    }`}
                  >
                    <Play className="w-3 h-3" />
                    <span>Test Wheels</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => previewApiRef.current?.resetCamera()}
                    title="Reset Preview Camera"
                    className="p-1.5 rounded-lg bg-slate-950/85 text-slate-200 border border-white/15"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* Right Configuration Panel: Transform & Wheel Assignment */}
          <div className="lg:col-span-5 flex flex-col gap-2.5 bg-slate-950/60 border border-white/10 rounded-xl p-3">
            {/* Tabs */}
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => setActiveTab('transform')}
                className={`min-h-[38px] rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 border ${
                  activeTab === 'transform'
                    ? 'bg-sky-500 text-slate-950 border-sky-300'
                    : 'bg-slate-800 text-slate-300 border-white/10'
                }`}
              >
                <Sliders className="w-3.5 h-3.5" />
                <span>Position / Scale</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('wheels')}
                className={`min-h-[38px] rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 border ${
                  activeTab === 'wheels'
                    ? 'bg-sky-500 text-slate-950 border-sky-300'
                    : 'bg-slate-800 text-slate-300 border-white/10'
                }`}
              >
                <Wrench className="w-3.5 h-3.5" />
                <span>Wheels ({Object.values(wheels).filter((v) => v && v !== '__none__').length}/4)</span>
              </button>
            </div>

            {!previewResult ? (
              <div className="flex-1 flex items-center justify-center text-xs text-slate-500 py-8 text-center">
                Import a 3D model to adjust its alignment and assign wheels.
              </div>
            ) : activeTab === 'transform' ? (
              <div className="flex flex-col gap-2.5 text-xs">
                {/* Scale */}
                <div className="flex flex-col gap-1 border-b border-white/10 pb-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-slate-200">
                      Scale ({transform.scale}x)
                    </span>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() =>
                          setTransform(computeSuggestedTransform(previewResult.root))
                        }
                        className="px-2 py-0.5 rounded bg-slate-800 border border-white/10 text-[10px] text-sky-300"
                      >
                        Auto-Fit
                      </button>
                      <button
                        type="button"
                        onClick={() => setTransform((p) => ({ ...p, scale: 1 }))}
                        className="px-2 py-0.5 rounded bg-slate-800 border border-white/10 text-[10px] text-slate-300"
                      >
                        1.0x
                      </button>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      type="range"
                      min={0}
                      max={1000}
                      value={scaleToSlider(transform.scale)}
                      onChange={(e) =>
                        setTransform((p) => ({
                          ...p,
                          scale: sliderToScale(Number(e.target.value)),
                        }))
                      }
                      className="flex-1 accent-sky-500"
                    />
                    <input
                      type="number"
                      step={0.005}
                      min={0.0002}
                      max={50}
                      value={transform.scale}
                      onChange={(e) => {
                        const v = parseFloat(e.target.value);
                        if (!Number.isNaN(v) && v > 0) {
                          setTransform((p) => ({ ...p, scale: Math.min(50, v) }));
                        }
                      }}
                      className="w-16 bg-slate-900 border border-white/15 rounded px-1.5 py-1 text-[11px] font-telemetry text-right"
                    />
                  </div>
                </div>

                {/* Position X, Y, Z */}
                <div className="flex flex-col gap-1.5 border-b border-white/10 pb-2">
                  <span className="font-semibold text-slate-200">Position Offset (m)</span>
                  {(['X (Left/Right)', 'Y (Height)', 'Z (Fwd/Back)'] as const).map(
                    (label, idx) => {
                      const axis = idx as 0 | 1 | 2;
                      return (
                        <div key={label} className="flex items-center gap-2">
                          <span className="w-24 text-[11px] text-slate-400 shrink-0">
                            {label}
                          </span>
                          <input
                            type="range"
                            min={-3}
                            max={3}
                            step={0.02}
                            value={transform.position[axis]}
                            onChange={(e) => updatePos(axis, parseFloat(e.target.value))}
                            className="flex-1 accent-sky-500"
                          />
                          <span className="w-12 text-right font-telemetry text-[11px] text-slate-200">
                            {transform.position[axis].toFixed(2)}
                          </span>
                        </div>
                      );
                    }
                  )}
                </div>

                {/* Rotation X, Y, Z */}
                <div className="flex flex-col gap-1.5">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-slate-200">Rotation (deg)</span>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => updateRot(1, transform.rotationDeg[1] + 90)}
                        className="px-2 py-0.5 rounded bg-slate-800 border border-white/10 text-[10px] text-slate-200"
                      >
                        +90° Yaw
                      </button>
                      <button
                        type="button"
                        onClick={() => updateRot(0, transform.rotationDeg[0] - 90)}
                        className="px-2 py-0.5 rounded bg-slate-800 border border-white/10 text-[10px] text-slate-200"
                      >
                        -90° Pitch
                      </button>
                    </div>
                  </div>
                  {(['Pitch (X)', 'Yaw (Y)', 'Roll (Z)'] as const).map((label, idx) => {
                    const axis = idx as 0 | 1 | 2;
                    return (
                      <div key={label} className="flex items-center gap-2">
                        <span className="w-20 text-[11px] text-slate-400 shrink-0">
                          {label}
                        </span>
                        <input
                          type="range"
                          min={-180}
                          max={180}
                          step={1}
                          value={transform.rotationDeg[axis]}
                          onChange={(e) => updateRot(axis, parseFloat(e.target.value))}
                          className="flex-1 accent-sky-500"
                        />
                        <span className="w-12 text-right font-telemetry text-[11px] text-slate-200">
                          {transform.rotationDeg[axis]}°
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            ) : (
              /* Wheel Configuration Tab */
              <div className="flex flex-col gap-2 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] text-slate-400">
                    Assign model parts to spin & steer on physics hubs:
                  </span>
                  <button
                    type="button"
                    onClick={() => setWheels(autoDetectWheels(previewResult.nodes))}
                    className="px-2.5 py-1 rounded-lg bg-slate-800 border border-white/15 text-[11px] font-semibold text-sky-300 shrink-0"
                  >
                    Auto-Detect
                  </button>
                </div>

                {WHEEL_SLOTS.map(({ key, label }) => (
                  <div key={key} className="flex flex-col gap-1">
                    <label className="text-[11px] font-semibold text-slate-200">
                      {label}
                    </label>
                    <select
                      value={wheels[key] ?? ''}
                      onChange={(e) => {
                        const val = e.target.value;
                        setWheels((prev) => ({
                          ...prev,
                          [key]: val === '' ? null : val,
                        }));
                      }}
                      className="min-h-[38px] w-full rounded-lg bg-slate-900 border border-white/15 px-2.5 text-xs text-slate-100"
                    >
                      <option value="">Default Simulator Wheel</option>
                      <option value="__none__">Hidden (No Wheel Mesh)</option>
                      {previewResult.nodes.map((node) => (
                        <option key={node.id} value={node.id}>
                          {node.name} ({node.triangleCount.toLocaleString()} tris)
                        </option>
                      ))}
                    </select>
                  </div>
                ))}

                <p className="text-[10px] text-slate-400 leading-relaxed pt-1">
                  Assigned wheel meshes detach from the body, center on the physics wheel hubs, rotate with speed, and steer on FL/FR. Unassigned slots use the built-in alloy wheels.
                </p>
              </div>
            )}
          </div>
        </div>

        {/* Footer Actions */}
        <div className="flex items-center justify-between gap-2 border-t border-white/10 pt-2.5">
          <button
            type="button"
            onClick={handleCancel}
            className="min-h-[42px] px-4 rounded-xl bg-slate-800 border border-white/15 text-slate-200 text-xs font-semibold"
          >
            Cancel
          </button>

          <button
            type="button"
            disabled={!previewResult || loading}
            onClick={handleApply}
            className="min-h-[42px] px-5 rounded-xl bg-emerald-500 text-slate-950 font-bold text-xs flex items-center gap-1.5 disabled:opacity-40 active:bg-emerald-400"
          >
            <Check className="w-4 h-4" />
            <span>Apply Vehicle</span>
          </button>
        </div>
      </div>
    </div>
  );
};
