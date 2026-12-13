import * as THREE from 'three';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MTLLoader } from 'three/addons/loaders/MTLLoader.js';
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js';
import { TGALoader } from 'three/addons/loaders/TGALoader.js';
import {
  CustomVehicleConfig,
  CustomVehicleTransform,
  ModelNodeInfo,
  WheelAssignmentMap,
  WheelSlot,
} from '../types/simulator';
import { StoredModelBundle, StoredModelFile } from './modelStorage';

export interface ImportedModelResult {
  root: THREE.Group;
  modelName: string;
  format: 'obj' | 'glb' | 'gltf' | 'fbx';
  nodes: ModelNodeInfo[];
  suggestedTransform: CustomVehicleTransform;
  suggestedWheels: WheelAssignmentMap;
  triangleCount: number;
  meshCount: number;
  warnings: string[];
  disposeSource: () => void;
}

export interface StagedModelInput {
  name: string;
  type: string;
  size: number;
  getBuffer: () => Promise<ArrayBuffer>;
  getText: () => Promise<string>;
  createUrl: () => string;
}

const SUPPORTED_MODEL_EXTS = new Set(['glb', 'gltf', 'obj', 'fbx']);
const SUPPORTED_AUX_EXTS = new Set([
  'mtl',
  'bin',
  'png',
  'jpg',
  'jpeg',
  'webp',
  'bmp',
  'gif',
  'tga',
]);

// 1x1 neutral light-gray PNG data URI for missing optional external textures
const FALLBACK_TEXTURE_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=';

export function getFileExt(name: string): string {
  const idx = name.lastIndexOf('.');
  return idx >= 0 ? name.slice(idx + 1).toLowerCase() : '';
}

export function normalizeAssetKey(pathOrName: string): string {
  const cleaned = pathOrName.split('?')[0].split('#')[0];
  const base = cleaned.split(/[\\/]/).pop() ?? cleaned;
  try {
    return decodeURIComponent(base).trim().toLowerCase();
  } catch {
    return base.trim().toLowerCase();
  }
}

export function filesToStagedInputs(files: File[]): StagedModelInput[] {
  return files.map((file) => ({
    name: file.name,
    type: file.type,
    size: file.size,
    getBuffer: () => file.arrayBuffer(),
    getText: () => file.text(),
    createUrl: () => URL.createObjectURL(file),
  }));
}

export function bundleToStagedInputs(bundle: StoredModelBundle): StagedModelInput[] {
  return bundle.files.map((entry: StoredModelFile) => {
    const blob = new Blob([entry.buffer], {
      type: entry.type || 'application/octet-stream',
    });
    return {
      name: entry.name,
      type: entry.type,
      size: entry.buffer.byteLength,
      getBuffer: async () => entry.buffer,
      getText: async () => new TextDecoder().decode(entry.buffer),
      createUrl: () => URL.createObjectURL(blob),
    };
  });
}

function countGeometryTriangles(geo: THREE.BufferGeometry): number {
  if (geo.index) return Math.floor(geo.index.count / 3);
  const pos = geo.getAttribute('position');
  return pos ? Math.floor(pos.count / 3) : 0;
}

function downscaleTextureIfOversized(tex: THREE.Texture, maxDim = 1024): void {
  const img = tex.image as
    | HTMLImageElement
    | HTMLCanvasElement
    | ImageBitmap
    | undefined;
  if (!img || typeof document === 'undefined') return;
  const w = 'naturalWidth' in img && img.naturalWidth ? img.naturalWidth : img.width;
  const h = 'naturalHeight' in img && img.naturalHeight ? img.naturalHeight : img.height;
  if (!w || !h || (w <= maxDim && h <= maxDim)) return;

  const scale = maxDim / Math.max(w, h);
  const nw = Math.max(1, Math.round(w * scale));
  const nh = Math.max(1, Math.round(h * scale));
  const canvas = document.createElement('canvas');
  canvas.width = nw;
  canvas.height = nh;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.drawImage(img as CanvasImageSource, 0, 0, nw, nh);
  tex.image = canvas;
  tex.needsUpdate = true;
}

function optimizeImportedScene(
  root: THREE.Group,
  maxAnisotropy = 4
): { triangleCount: number; meshCount: number; warnings: string[] } {
  let triangleCount = 0;
  let meshCount = 0;
  const warnings: string[] = [];
  const seenTextures = new Set<THREE.Texture>();

  root.updateMatrixWorld(true);

  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    meshCount++;
    const geo = obj.geometry;
    if (geo) {
      if (!geo.getAttribute('normal')) {
        geo.computeVertexNormals();
      }
      triangleCount += countGeometryTriangles(geo);
    }

    obj.castShadow = true;
    obj.receiveShadow = true;

    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
    const upgradedMats: THREE.Material[] = mats.map((m) => {
      if (!m) {
        return new THREE.MeshStandardMaterial({
          color: 0xb8c2cc,
          metalness: 0.45,
          roughness: 0.4,
        });
      }

      // Upgrade legacy MeshPhongMaterial / MeshLambertMaterial (from MTLLoader / FBXLoader) to PBR MeshStandardMaterial
      if (m instanceof THREE.MeshPhongMaterial) {
        const std = new THREE.MeshStandardMaterial({
          name: m.name,
          color: m.color.clone(),
          map: m.map,
          normalMap: m.normalMap,
          bumpMap: m.bumpMap,
          bumpScale: m.bumpScale,
          emissive: m.emissive.clone(),
          emissiveMap: m.emissiveMap,
          emissiveIntensity: m.emissiveIntensity,
          alphaMap: m.alphaMap,
          transparent: m.transparent || m.opacity < 1,
          opacity: m.opacity,
          side: m.side,
          roughness: THREE.MathUtils.clamp(1 - Math.sqrt(Math.max(0, m.shininess)) / 12, 0.15, 0.88),
          metalness: 0.25,
          envMapIntensity: 0.9,
        });
        m.dispose();
        return std;
      }

      if (m instanceof THREE.MeshLambertMaterial) {
        const std = new THREE.MeshStandardMaterial({
          name: m.name,
          color: m.color.clone(),
          map: m.map,
          emissive: m.emissive.clone(),
          emissiveMap: m.emissiveMap,
          emissiveIntensity: m.emissiveIntensity,
          alphaMap: m.alphaMap,
          transparent: m.transparent || m.opacity < 1,
          opacity: m.opacity,
          side: m.side,
          roughness: 0.68,
          metalness: 0.12,
          envMapIntensity: 0.85,
        });
        m.dispose();
        return std;
      }

      if (m instanceof THREE.MeshStandardMaterial || m instanceof THREE.MeshPhysicalMaterial) {
        m.envMapIntensity = Math.max(0.6, m.envMapIntensity || 1.0);
      }
      return m;
    });

    for (const mat of upgradedMats) {
      const anyMat = mat as unknown as Record<string, unknown>;
      for (const texKey of ['map', 'emissiveMap']) {
        const tex = anyMat[texKey];
        if (tex instanceof THREE.Texture && !seenTextures.has(tex)) {
          seenTextures.add(tex);
          tex.colorSpace = THREE.SRGBColorSpace;
          tex.anisotropy = Math.min(maxAnisotropy, 4);
          downscaleTextureIfOversized(tex, 1024);
        }
      }
      for (const texKey of ['normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'bumpMap']) {
        const tex = anyMat[texKey];
        if (tex instanceof THREE.Texture && !seenTextures.has(tex)) {
          seenTextures.add(tex);
          tex.anisotropy = Math.min(maxAnisotropy, 4);
          downscaleTextureIfOversized(tex, 1024);
        }
      }
    }

    obj.material = Array.isArray(obj.material) ? upgradedMats : upgradedMats[0];
  });

  if (triangleCount > 180000) {
    warnings.push(
      `High polygon count (${triangleCount.toLocaleString()} triangles). Consider a lighter model for smooth mobile framerates.`
    );
  }

  return { triangleCount, meshCount, warnings };
}

function indexAndExtractNodes(root: THREE.Group): ModelNodeInfo[] {
  const nodes: ModelNodeInfo[] = [];
  let counter = 0;
  root.updateMatrixWorld(true);
  const box = new THREE.Box3();
  const center = new THREE.Vector3();
  const size = new THREE.Vector3();

  const traverseAssign = (obj: THREE.Object3D, isRoot: boolean) => {
    const id = isRoot ? 'root' : `node_${counter++}`;
    obj.userData.__importNodeId = id;

    if (!isRoot) {
      let meshDescendants = 0;
      let triCount = 0;
      obj.traverse((child) => {
        if (child instanceof THREE.Mesh) {
          meshDescendants++;
          triCount += countGeometryTriangles(child.geometry);
        }
      });

      if (meshDescendants > 0) {
        box.setFromObject(obj);
        if (!box.isEmpty()) {
          box.getCenter(center);
          box.getSize(size);
          const fallbackName =
            obj instanceof THREE.Mesh
              ? `Mesh ${nodes.length + 1}`
              : `Group ${nodes.length + 1}`;
          const rawName = obj.name?.trim() || fallbackName;
          const label =
            obj instanceof THREE.Mesh
              ? rawName
              : `${rawName} (${meshDescendants} parts)`;

          nodes.push({
            id,
            name: label,
            triangleCount: triCount,
            center: [center.x, center.y, center.z],
            size: [size.x, size.y, size.z],
          });
        }
      }
    }

    for (const child of obj.children) {
      traverseAssign(child, false);
    }
  };

  traverseAssign(root, true);
  return nodes;
}

export function autoDetectWheels(nodes: ModelNodeInfo[]): WheelAssignmentMap {
  const result: WheelAssignmentMap = { fl: null, fr: null, rl: null, rr: null };
  if (nodes.length === 0) return result;

  let carMaxDim = 0.001;
  for (const n of nodes) {
    carMaxDim = Math.max(carMaxDim, n.size[0], n.size[1], n.size[2]);
  }

  // Prefer wheel-named parts smaller than full-car containers, regardless of raw export units (m/cm/mm)
  const wheelCandidates = nodes.filter((n) => {
    const name = n.name.toLowerCase();
    const looksLikeWheelName =
      /wheel|tire|tyre|rim|roue|rad|rueda|llanta/.test(name) &&
      !/steer|steering|well|arch|fender|mud|caliper/.test(name);
    if (!looksLikeWheelName) return false;
    const maxAxis = Math.max(n.size[0], n.size[1], n.size[2]);
    return maxAxis > carMaxDim * 0.02 && maxAxis < carMaxDim * 0.65;
  });

  if (wheelCandidates.length === 0) return result;

  // Try explicit name tags first (fl, fr, rl, rr, front_left, etc.)
  const matchSlotByName = (slot: WheelSlot): string | null => {
    const patterns: Record<WheelSlot, RegExp[]> = {
      fl: [/fl\b|_fl\b|\.fl\b|front.?left|left.?front|lf\b/i],
      fr: [/fr\b|_fr\b|\.fr\b|front.?right|right.?front|rf\b/i],
      rl: [/rl\b|_rl\b|\.rl\b|rear.?left|back.?left|left.?rear|lr\b/i],
      rr: [/rr\b|_rr\b|\.rr\b|rear.?right|back.?right|right.?rear|rr\b/i],
    };
    for (const pat of patterns[slot]) {
      const hit = wheelCandidates.find((c) => pat.test(c.name));
      if (hit) return hit.id;
    }
    return null;
  };

  result.fl = matchSlotByName('fl');
  result.fr = matchSlotByName('fr');
  result.rl = matchSlotByName('rl');
  result.rr = matchSlotByName('rr');

  // If 4 spatial wheel candidates remain unassigned, infer from bounding box X/Z positions (+Z forward, +X left)
  if (!result.fl && !result.fr && !result.rl && !result.rr && wheelCandidates.length >= 4) {
    // Take first 4 unique-centered candidates
    const sortedZ = [...wheelCandidates].sort((a, b) => b.center[2] - a.center[2]);
    const frontPair = sortedZ.slice(0, 2);
    const rearPair = sortedZ.slice(-2);
    frontPair.sort((a, b) => b.center[0] - a.center[0]);
    rearPair.sort((a, b) => b.center[0] - a.center[0]);
    result.fl = frontPair[0]?.id ?? null;
    result.fr = frontPair[1]?.id ?? null;
    result.rl = rearPair[0]?.id ?? null;
    result.rr = rearPair[1]?.id ?? null;
  }

  return result;
}

export function computeSuggestedTransform(root: THREE.Group): CustomVehicleTransform {
  root.updateMatrixWorld(true);
  const rawBox = new THREE.Box3().setFromObject(root);
  if (rawBox.isEmpty()) {
    return { position: [0, 0, 0], rotationDeg: [0, 0, 0], scale: 1 };
  }

  const rawSize = new THREE.Vector3();
  rawBox.getSize(rawSize);

  // Detect Z-up or nose-up exports and correct orientation so car sits upright facing +Z
  let rotX = 0;
  let rotY = 0;
  if (rawSize.z < Math.min(rawSize.x, rawSize.y) * 0.82) {
    // Shortest axis is Z -> Z-up model exported flat in X-Y plane
    rotX = -90;
    if (rawSize.x > rawSize.y * 1.15) {
      rotY = 90;
    }
  } else if (rawSize.y > Math.max(rawSize.x, rawSize.z) * 1.25) {
    // Longest axis is Y -> model standing nose-up
    rotX = -90;
  } else if (rawSize.x > rawSize.z * 1.15) {
    // Y-up model facing +X / -X
    rotY = 90;
  }

  // Measure rotated bounding box without mutating root
  const rotMat = new THREE.Matrix4().makeRotationFromEuler(
    new THREE.Euler(
      THREE.MathUtils.degToRad(rotX),
      THREE.MathUtils.degToRad(rotY),
      0,
      'XYZ'
    )
  );
  const rotBox = rawBox.clone().applyMatrix4(rotMat);
  const rotSize = new THREE.Vector3();
  const rotCenter = new THREE.Vector3();
  rotBox.getSize(rotSize);
  rotBox.getCenter(rotCenter);

  // Target ~4.45m car length along dominant horizontal dimension (supports m, cm, mm FBX exports)
  const horizMax = Math.max(rotSize.x, rotSize.z, 0.001);
  const autoScale = THREE.MathUtils.clamp(
    Number((4.45 / horizMax).toFixed(4)),
    0.0002,
    50
  );

  const scaledMinY = rotBox.min.y * autoScale;
  const posX = Number((-rotCenter.x * autoScale).toFixed(2));
  const posY = Number((-0.44 - scaledMinY).toFixed(2));
  const posZ = Number((-rotCenter.z * autoScale).toFixed(2));

  return {
    position: [
      THREE.MathUtils.clamp(posX, -3, 3),
      THREE.MathUtils.clamp(posY, -2, 2),
      THREE.MathUtils.clamp(posZ, -3, 3),
    ],
    rotationDeg: [rotX, rotY, 0],
    scale: autoScale,
  };
}

export async function loadImportedVehicleModel(
  inputs: StagedModelInput[],
  maxAnisotropy = 4
): Promise<ImportedModelResult> {
  if (!inputs.length) {
    throw new Error('No files selected. Choose a .FBX, .OBJ, .GLB, or .GLTF 3D model file.');
  }

  const unsupported: string[] = [];
  let primaryInput: StagedModelInput | null = null;
  let mtlInput: StagedModelInput | null = null;
  const createdUrls: string[] = [];
  const assetUrlMap = new Map<string, string>();
  const missingResources = new Set<string>();

  try {
    for (const item of inputs) {
      const ext = getFileExt(item.name);
      if (SUPPORTED_MODEL_EXTS.has(ext)) {
        if (!primaryInput) {
          primaryInput = item;
        }
      } else if (ext === 'mtl') {
        if (!mtlInput) mtlInput = item;
      } else if (!SUPPORTED_AUX_EXTS.has(ext)) {
        unsupported.push(item.name);
      }

      const url = item.createUrl();
      createdUrls.push(url);
      assetUrlMap.set(item.name.toLowerCase(), url);
      assetUrlMap.set(normalizeAssetKey(item.name), url);
    }

    if (unsupported.length > 0 && !primaryInput) {
      throw new Error(
        `Unsupported file format (${unsupported.join(', ')}). Supported 3D formats: .FBX, .OBJ (+ .MTL), .GLB, .GLTF.`
      );
    }

    if (!primaryInput) {
      throw new Error(
        'No .FBX, .OBJ, .GLB, or .GLTF model file found in your selection. Select a 3D car model file first.'
      );
    }

    const primaryExt = getFileExt(primaryInput.name) as 'obj' | 'glb' | 'gltf' | 'fbx';
    if (primaryInput.size === 0) {
      throw new Error(`The file "${primaryInput.name}" is empty (0 bytes).`);
    }

    const manager = new THREE.LoadingManager();
    manager.addHandler(/\.tga$/i, new TGALoader(manager));
    manager.setURLModifier((requestedUrl: string) => {
      if (
        requestedUrl.startsWith('blob:') ||
        requestedUrl.startsWith('data:')
      ) {
        return requestedUrl;
      }
      const key = normalizeAssetKey(requestedUrl);
      const matched = assetUrlMap.get(key);
      if (matched) return matched;

      // Missing external texture or .bin: track and handle cleanly
      if (/\.(png|jpe?g|webp|bmp|gif|tga)$/i.test(key)) {
        missingResources.add(key);
        return FALLBACK_TEXTURE_DATA_URL;
      }
      if (key.endsWith('.bin')) {
        missingResources.add(key);
      }
      return requestedUrl;
    });

    let loadedRoot: THREE.Group;

    if (primaryExt === 'glb' || primaryExt === 'gltf') {
      if (primaryExt === 'gltf') {
        // Validate external .bin dependency early for crisp error messaging
        const text = await primaryInput.getText();
        try {
          const parsed = JSON.parse(text) as { buffers?: Array<{ uri?: string }> };
          for (const buf of parsed.buffers ?? []) {
            if (buf.uri && !buf.uri.startsWith('data:')) {
              const bufKey = normalizeAssetKey(buf.uri);
              if (!assetUrlMap.has(bufKey)) {
                throw new Error(
                  `This .GLTF file requires external buffer "${buf.uri}". Please select both the .GLTF and .BIN files together, or export as a single .GLB file.`
                );
              }
            }
          }
        } catch (jsonErr) {
          if (jsonErr instanceof Error && jsonErr.message.includes('external buffer')) {
            throw jsonErr;
          }
          throw new Error(`Invalid or corrupted .GLTF JSON file "${primaryInput.name}".`);
        }
      }

      const gltfLoader = new GLTFLoader(manager);
      const buffer = await primaryInput.getBuffer();
      const gltf = await new Promise<{ scene: THREE.Group }>((resolve, reject) => {
        gltfLoader.parse(
          buffer,
          '',
          (res) => resolve({ scene: res.scene }),
          (err) => reject(err)
        );
      }).catch((err) => {
        const msg = err instanceof Error ? err.message : String(err);
        if (/DRACO/i.test(msg)) {
          throw new Error(
            'This GLB/GLTF uses Draco mesh compression. Please export uncompressed GLB/GLTF or .OBJ.'
          );
        }
        throw new Error(`Could not parse "${primaryInput!.name}": ${msg}`);
      });

      loadedRoot = gltf.scene;
    } else if (primaryExt === 'fbx') {
      // Autodesk .FBX (Binary >= 6400 or ASCII >= 7.0), supports embedded & external textures
      const fbxLoader = new FBXLoader(manager);
      const buffer = await primaryInput.getBuffer();

      let activeLoads = 0;
      let resolveFbxTextures: (() => void) | null = null;
      const prevOnStart = manager.onStart;
      const prevOnLoad = manager.onLoad;
      manager.onStart = (url, loaded, total) => {
        activeLoads = Math.max(activeLoads, total - loaded);
        prevOnStart?.(url, loaded, total);
      };
      manager.onLoad = () => {
        activeLoads = 0;
        resolveFbxTextures?.();
        prevOnLoad?.();
      };

      try {
        loadedRoot = fbxLoader.parse(buffer, '');
      } catch (fbxErr) {
        const msg = fbxErr instanceof Error ? fbxErr.message : String(fbxErr);
        throw new Error(
          `Failed to parse FBX file "${primaryInput.name}": ${msg}`
        );
      }

      await new Promise<void>((resolve) => {
        resolveFbxTextures = resolve;
        if (activeLoads === 0) {
          setTimeout(() => {
            if (activeLoads === 0) resolve();
          }, 25);
        }
        setTimeout(resolve, 3000);
      });
    } else {
      // .OBJ (+ optional .MTL)
      const objLoader = new OBJLoader(manager);
      if (mtlInput) {
        const mtlLoader = new MTLLoader(manager);
        const mtlText = await mtlInput.getText();
        try {
          let activeLoads = 0;
          let resolveMtlTextures: (() => void) | null = null;
          const prevOnStart = manager.onStart;
          const prevOnLoad = manager.onLoad;
          manager.onStart = (url, loaded, total) => {
            activeLoads = Math.max(activeLoads, total - loaded);
            prevOnStart?.(url, loaded, total);
          };
          manager.onLoad = () => {
            activeLoads = 0;
            resolveMtlTextures?.();
            prevOnLoad?.();
          };

          const materials = mtlLoader.parse(mtlText, '');
          const waitTextures = new Promise<void>((resolve) => {
            resolveMtlTextures = resolve;
            materials.preload();
            if (activeLoads === 0) {
              // Allow microtask queue to flush any synchronous TextureLoader starts
              setTimeout(() => {
                if (activeLoads === 0) resolve();
              }, 20);
            }
            setTimeout(resolve, 2500);
          });
          await waitTextures;
          objLoader.setMaterials(materials);
        } catch (mtlErr) {
          throw new Error(
            `Failed to parse material file "${mtlInput.name}": ${
              mtlErr instanceof Error ? mtlErr.message : 'invalid MTL'
            }`
          );
        }
      }

      const objText = await primaryInput.getText();
      try {
        loadedRoot = objLoader.parse(objText);
      } catch (objErr) {
        throw new Error(
          `Failed to parse OBJ file "${primaryInput.name}": ${
            objErr instanceof Error ? objErr.message : 'corrupt OBJ geometry'
          }`
        );
      }
    }

    const { triangleCount, meshCount, warnings } = optimizeImportedScene(
      loadedRoot,
      maxAnisotropy
    );

    if (meshCount === 0 || triangleCount === 0) {
      throw new Error(
        `"${primaryInput.name}" contains no 3D mesh geometry (0 triangles).`
      );
    }

    if (unsupported.length > 0) {
      warnings.push(`Ignored unsupported file(s): ${unsupported.join(', ')}`);
    }
    if (missingResources.size > 0) {
      warnings.push(
        `Missing external file(s): ${Array.from(missingResources).join(', ')}. Use "Add .MTL / Textures" to attach them.`
      );
    }
    if (primaryExt === 'obj' && !mtlInput) {
      warnings.push(
        'No .MTL material file attached — applied default metallic shading. Attach a .MTL + texture images for original colors.'
      );
    }

    const nodes = indexAndExtractNodes(loadedRoot);
    const suggestedTransform = computeSuggestedTransform(loadedRoot);
    const suggestedWheels = autoDetectWheels(nodes);

    return {
      root: loadedRoot,
      modelName: primaryInput.name,
      format: primaryExt,
      nodes,
      suggestedTransform,
      suggestedWheels,
      triangleCount,
      meshCount,
      warnings,
      disposeSource: () => {
        disposeObject3D(loadedRoot);
      },
    };
  } finally {
    setTimeout(() => {
      for (const u of createdUrls) {
        try {
          URL.revokeObjectURL(u);
        } catch {
          // ignore
        }
      }
    }, 1500);
  }
}

export function disposeObject3D(root: THREE.Object3D): void {
  const geos = new Set<THREE.BufferGeometry>();
  const mats = new Set<THREE.Material>();
  const texs = new Set<THREE.Texture>();

  root.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      if (obj.geometry) geos.add(obj.geometry);
      const list = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const m of list) {
        if (!m) continue;
        mats.add(m);
        for (const val of Object.values(m)) {
          if (val instanceof THREE.Texture) texs.add(val);
        }
      }
    }
  });

  geos.forEach((g) => g.dispose());
  texs.forEach((t) => t.dispose());
  mats.forEach((m) => m.dispose());
}

/**
 * Clones the imported root into a chassis-attached body group (with assigned wheel nodes hidden)
 * and 4 centered wheel pivots ready to mount into the physics wheel groups.
 */
export function buildCustomBodyAndWheels(
  sourceRoot: THREE.Group,
  config: CustomVehicleConfig
): {
  bodyWrapper: THREE.Group;
  wheelMeshes: [THREE.Group | null, THREE.Group | null, THREE.Group | null, THREE.Group | null];
} {
  const bodyClone = sourceRoot.clone(true);
  const { position, rotationDeg, scale } = config.transform;

  // Apply configured user transform onto bodyTransformGroup
  const bodyWrapper = new THREE.Group();
  const bodyTransformGroup = new THREE.Group();
  bodyTransformGroup.position.set(position[0], position[1], position[2]);
  bodyTransformGroup.rotation.set(
    THREE.MathUtils.degToRad(rotationDeg[0]),
    THREE.MathUtils.degToRad(rotationDeg[1]),
    THREE.MathUtils.degToRad(rotationDeg[2])
  );
  bodyTransformGroup.scale.setScalar(scale);
  bodyTransformGroup.add(bodyClone);
  bodyWrapper.add(bodyTransformGroup);

  const slots: WheelSlot[] = ['fl', 'fr', 'rl', 'rr'];
  const assignedIds = new Set<string>();
  for (const s of slots) {
    const id = config.wheels[s];
    if (id && id !== '__none__') {
      assignedIds.add(id);
    }
  }

  // Hide assigned wheel nodes inside bodyClone so they don't render twice
  if (assignedIds.size > 0) {
    bodyClone.traverse((obj) => {
      const id = obj.userData?.__importNodeId as string | undefined;
      if (id && assignedIds.has(id)) {
        obj.visible = false;
      }
    });
  }

  // Build 4 isolated wheel pivot groups for FL(0), FR(1), RL(2), RR(3)
  const rotEuler = new THREE.Euler(
    THREE.MathUtils.degToRad(rotationDeg[0]),
    THREE.MathUtils.degToRad(rotationDeg[1]),
    THREE.MathUtils.degToRad(rotationDeg[2]),
    'XYZ'
  );
  const rotQuat = new THREE.Quaternion().setFromEuler(rotEuler);

  const findNodeById = (root: THREE.Object3D, targetId: string): THREE.Object3D | null => {
    let found: THREE.Object3D | null = null;
    root.traverse((obj) => {
      if (!found && obj.userData?.__importNodeId === targetId) {
        found = obj;
      }
    });
    return found;
  };

  sourceRoot.updateMatrixWorld(true);
  const rootWorldInv = sourceRoot.matrixWorld.clone().invert();
  const wheelMeshes: [THREE.Group | null, THREE.Group | null, THREE.Group | null, THREE.Group | null] = [
    null,
    null,
    null,
    null,
  ];

  slots.forEach((slot, idx) => {
    const nodeId = config.wheels[slot];
    if (!nodeId || nodeId === '__none__') {
      wheelMeshes[idx] = null;
      return;
    }

    const srcNode = findNodeById(sourceRoot, nodeId);
    if (!srcNode) {
      wheelMeshes[idx] = null;
      return;
    }

    const relMatrix = rootWorldInv.clone().multiply(srcNode.matrixWorld);
    const clonedWheel = srcNode.clone(true);
    clonedWheel.visible = true;
    clonedWheel.matrixAutoUpdate = true;
    relMatrix.decompose(
      clonedWheel.position,
      clonedWheel.quaternion,
      clonedWheel.scale
    );
    clonedWheel.updateMatrixWorld(true);

    const measureParent = new THREE.Group();
    measureParent.add(clonedWheel);
    measureParent.updateMatrixWorld(true);
    const nodeBox = new THREE.Box3().setFromObject(measureParent);
    const nodeCenter = new THREE.Vector3();
    nodeBox.getCenter(nodeCenter);
    measureParent.remove(clonedWheel);

    // Shift by -nodeCenter in sourceRoot space, then apply model rotation & scale
    const centerShift = new THREE.Group();
    centerShift.position.copy(nodeCenter).negate();
    centerShift.add(clonedWheel);

    const orientedScaledPivot = new THREE.Group();
    orientedScaledPivot.quaternion.copy(rotQuat);
    orientedScaledPivot.scale.setScalar(scale);
    orientedScaledPivot.add(centerShift);

    const outerWheelPivot = new THREE.Group();
    outerWheelPivot.add(orientedScaledPivot);
    wheelMeshes[idx] = outerWheelPivot;
  });

  return { bodyWrapper, wheelMeshes };
}
