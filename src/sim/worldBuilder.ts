import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import {
  createAsphaltTexture,
  createBuildingFacadeTexture,
  createCrosswalkTexture,
  createDirtTexture,
  createGrassTexture,
  createGravelTexture,
  createRoadTexture,
  createSignTexture,
  createSurfaceNormalMap,
  createWetRoughnessMap,
} from './proceduralTextures';
import {
  distanceToDirtTrail,
  distanceToGravelTrail,
  distanceToHighwayCenterline,
  getSurfaceTypeAt,
  getTerrainHeight,
  HALF_WORLD,
  TERRAIN_SEGMENTS,
  WORLD_SIZE,
} from './terrain';
import { VehiclePhysicsEngine } from './vehiclePhysics';

export interface TrafficCar {
  mesh: THREE.Group;
  body: RAPIER.RigidBody;
  wheels: THREE.Mesh[];
  progress: number;
  speedMs: number;
  laneOffset: number;
}

export interface WorldController {
  sunLight: THREE.DirectionalLight;
  hemiLight: THREE.HemisphereLight;
  ambientLight: THREE.AmbientLight;
  stars: THREE.Points;
  trafficGroup: THREE.Group;
  trafficCars: TrafficCar[];
  updateDayNight: (hours: number, carPos: THREE.Vector3) => void;
  updateTraffic: (dt: number, enabled: boolean) => void;
  dispose: () => void;
}

const SKY_VERTEX_SHADER = `
  varying vec3 vWorldDir;
  void main() {
    vWorldDir = normalize(position);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const SKY_FRAGMENT_SHADER = `
  varying vec3 vWorldDir;
  uniform vec3 uZenithColor;
  uniform vec3 uHorizonColor;
  uniform vec3 uSunDir;
  uniform vec3 uSunColor;
  uniform float uSunGlow;
  uniform float uCloudAlpha;
  uniform float uTime;

  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
  }

  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float a = hash(i);
    float b = hash(i + vec2(1.0, 0.0));
    float c = hash(i + vec2(0.0, 1.0));
    float d = hash(i + vec2(1.0, 1.0));
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
  }

  float fbm(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    for (int i = 0; i < 3; i++) {
      v += a * noise(p);
      p *= 2.05;
      a *= 0.5;
    }
    return v;
  }

  void main() {
    vec3 dir = normalize(vWorldDir);
    float h = clamp(dir.y, 0.0, 1.0);
    float horizonBlend = pow(1.0 - h, 2.6);
    vec3 col = mix(uZenithColor, uHorizonColor, horizonBlend);

    // Sun / Moon directional disc and atmospheric Mie scatter halo
    float sunDot = max(dot(dir, normalize(uSunDir)), 0.0);
    float halo = pow(sunDot, 7.0) * 0.42 * uSunGlow;
    float disc = smoothstep(0.9982, 0.9994, sunDot) * uSunGlow;
    col += uSunColor * (halo + disc * 1.45);

    // Subtle volumetric cloud wisps above horizon
    if (dir.y > 0.03 && uCloudAlpha > 0.01) {
      vec2 cloudUv = dir.xz / (dir.y + 0.22) * 1.35 + vec2(uTime * 0.008, uTime * 0.003);
      float c = fbm(cloudUv);
      float mask = smoothstep(0.46, 0.78, c) * smoothstep(0.03, 0.24, dir.y) * uCloudAlpha;
      vec3 cloudCol = mix(vec3(0.96, 0.98, 1.0), uSunColor, 0.28 * uSunGlow);
      col = mix(col, cloudCol, mask * 0.55);
    }

    gl_FragColor = vec4(col, 1.0);
  }
`;

export function buildOpenWorld(
  scene: THREE.Scene,
  physics: VehiclePhysicsEngine,
  maxAnisotropy: number,
  isSoftwareGl: boolean
): WorldController {
  const disposables: { dispose: () => void }[] = [];
  const track = <T extends { dispose: () => void }>(item: T): T => {
    disposables.push(item);
    return item;
  };

  // 1. Lighting Rig (Sun + Hemisphere + Subtle Ambient)
  const hemiLight = new THREE.HemisphereLight(0x93c5fd, 0x3f6212, 0.85);
  scene.add(hemiLight);

  const ambientLight = new THREE.AmbientLight(0xdbeafe, 0.24);
  scene.add(ambientLight);

  const sunLight = new THREE.DirectionalLight(0xfff7ed, 1.95);
  sunLight.position.set(60, 95, 45);
  sunLight.castShadow = !isSoftwareGl;
  sunLight.shadow.mapSize.width = 2048;
  sunLight.shadow.mapSize.height = 2048;
  sunLight.shadow.camera.near = 5;
  sunLight.shadow.camera.far = 250;
  const d = 66;
  sunLight.shadow.camera.left = -d;
  sunLight.shadow.camera.right = d;
  sunLight.shadow.camera.top = d;
  sunLight.shadow.camera.bottom = -d;
  sunLight.shadow.bias = -0.0004;
  sunLight.shadow.normalBias = 0.025;
  scene.add(sunLight);
  scene.add(sunLight.target);

  // Atmospheric Sky Dome Shader
  const skyUniforms = {
    uZenithColor: { value: new THREE.Color(0x1d4ed8) },
    uHorizonColor: { value: new THREE.Color(0x93c5fd) },
    uSunDir: { value: new THREE.Vector3(0.5, 0.7, 0.3).normalize() },
    uSunColor: { value: new THREE.Color(0xfffbeb) },
    uSunGlow: { value: 1.0 },
    uCloudAlpha: { value: 0.75 },
    uTime: { value: 0 },
  };
  const skyDomeGeo = track(new THREE.SphereGeometry(520, 28, 18));
  const skyDomeMat = track(
    new THREE.ShaderMaterial({
      uniforms: skyUniforms,
      vertexShader: SKY_VERTEX_SHADER,
      fragmentShader: SKY_FRAGMENT_SHADER,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
    })
  );
  const skyDome = new THREE.Mesh(skyDomeGeo, skyDomeMat);
  skyDome.renderOrder = -2;
  scene.add(skyDome);

  // Night Starfield
  const starCount = 750;
  const starPos = new Float32Array(starCount * 3);
  for (let i = 0; i < starCount; i++) {
    const theta = Math.random() * Math.PI * 2;
    const phi = Math.acos(0.12 + Math.random() * 0.88);
    const r = 460;
    starPos[i * 3] = r * Math.sin(phi) * Math.cos(theta);
    starPos[i * 3 + 1] = r * Math.cos(phi);
    starPos[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
  }
  const starGeo = track(new THREE.BufferGeometry());
  starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
  const starMat = track(
    new THREE.PointsMaterial({
      color: 0xf8fafc,
      size: 1.75,
      transparent: true,
      opacity: 0,
      fog: false,
      depthWrite: false,
    })
  );
  const stars = new THREE.Points(starGeo, starMat);
  scene.add(stars);

  // Shared procedural normal & roughness maps
  const asphaltNormal = track(createSurfaceNormalMap(256, 1.4, 1.6, maxAnisotropy));
  asphaltNormal.repeat.set(3, 18);
  const plainAsphaltNormal = track(createSurfaceNormalMap(256, 1.35, 1.5, maxAnisotropy));
  plainAsphaltNormal.repeat.set(6, 8);
  const roughTrailNormal = track(createSurfaceNormalMap(256, 2.4, 1.1, maxAnisotropy));
  roughTrailNormal.repeat.set(2, 10);
  const wetRoughnessMap = track(createWetRoughnessMap(maxAnisotropy));
  wetRoughnessMap.repeat.set(4, 4);

  // 2. Terrain Mesh matching exact Physics Trimesh vertices + Vertex Color Surface Blending
  const segs = TERRAIN_SEGMENTS;
  const cols = segs + 1;
  const terrainGeo = track(new THREE.BufferGeometry());
  const positions = new Float32Array(cols * cols * 3);
  const colors = new Float32Array(cols * cols * 3);
  const uvs = new Float32Array(cols * cols * 2);
  const indices = new Uint32Array(segs * segs * 6);

  const cGrass = new THREE.Color(0x3a5f32);
  const cRock = new THREE.Color(0x64748b);
  const cAsphalt = new THREE.Color(0x282b32);
  const cWet = new THREE.Color(0x141920);
  const cGravel = new THREE.Color(0x7c766d);
  const cDirt = new THREE.Color(0x694a30);

  let pIdx = 0;
  let uIdx = 0;
  for (let iz = 0; iz <= segs; iz++) {
    const z = -HALF_WORLD + (iz / segs) * WORLD_SIZE;
    for (let ix = 0; ix <= segs; ix++) {
      const x = -HALF_WORLD + (ix / segs) * WORLD_SIZE;
      const y = getTerrainHeight(x, z);

      positions[pIdx] = x;
      positions[pIdx + 1] = y;
      positions[pIdx + 2] = z;

      uvs[uIdx] = (ix / segs) * 48;
      uvs[uIdx + 1] = (iz / segs) * 48;

      const surf = getSurfaceTypeAt(x, z);
      let col = cGrass;
      if (surf === 'asphalt') col = cAsphalt;
      else if (surf === 'wet_asphalt') col = cWet;
      else if (surf === 'gravel') col = cGravel;
      else if (surf === 'dirt') col = cDirt;
      else if (y > 15) col = cRock;

      const noise = Math.sin(x * 0.08) * Math.cos(z * 0.08) * 0.05;
      colors[pIdx] = Math.max(0, Math.min(1, col.r + noise));
      colors[pIdx + 1] = Math.max(0, Math.min(1, col.g + noise));
      colors[pIdx + 2] = Math.max(0, Math.min(1, col.b + noise));

      pIdx += 3;
      uIdx += 2;
    }
  }

  let iIdx = 0;
  for (let iz = 0; iz < segs; iz++) {
    for (let ix = 0; ix < segs; ix++) {
      const a = iz * cols + ix;
      const b = a + 1;
      const c = a + cols;
      const dIdx = c + 1;
      indices[iIdx++] = a;
      indices[iIdx++] = c;
      indices[iIdx++] = b;
      indices[iIdx++] = b;
      indices[iIdx++] = c;
      indices[iIdx++] = dIdx;
    }
  }

  terrainGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  terrainGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  terrainGeo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  terrainGeo.setIndex(new THREE.BufferAttribute(indices, 1));
  terrainGeo.computeVertexNormals();

  const grassTex = track(createGrassTexture(maxAnisotropy));
  grassTex.repeat.set(6, 6);
  const terrainMat = track(
    new THREE.MeshStandardMaterial({
      vertexColors: true,
      map: grassTex,
      normalMap: roughTrailNormal,
      normalScale: new THREE.Vector2(0.35, 0.35),
      roughness: 0.92,
      metalness: 0.02,
    })
  );
  const terrainMesh = new THREE.Mesh(terrainGeo, terrainMat);
  terrainMesh.receiveShadow = true;
  scene.add(terrainMesh);

  // 3. Crisp PBR Paved Roads, Markings, Crosswalks, Parking Lot & Wet Asphalt Skidpad
  const roadTex = track(createRoadTexture(maxAnisotropy));
  roadTex.repeat.set(1, 22);

  const asphaltPlainTex = track(createAsphaltTexture(maxAnisotropy, false));
  asphaltPlainTex.repeat.set(6, 8);
  const asphaltPlainMat = track(
    new THREE.MeshStandardMaterial({
      map: asphaltPlainTex,
      normalMap: plainAsphaltNormal,
      normalScale: new THREE.Vector2(0.42, 0.42),
      roughness: 0.72,
      metalness: 0.06,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    })
  );

  const wetAsphaltTex = track(createAsphaltTexture(maxAnisotropy, true));
  wetAsphaltTex.repeat.set(4, 4);
  const wetAsphaltMat = track(
    new THREE.MeshPhysicalMaterial({
      map: wetAsphaltTex,
      normalMap: plainAsphaltNormal,
      normalScale: new THREE.Vector2(0.28, 0.28),
      roughnessMap: wetRoughnessMap,
      roughness: 0.32,
      metalness: 0.18,
      clearcoat: 0.95,
      clearcoatRoughness: 0.06,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    })
  );

  const addFlatRoadStrip = (x: number, z: number, w: number, len: number, rotY = 0, repY = 18) => {
    const tex = track(roadTex.clone());
    tex.repeat.set(1, repY);
    tex.needsUpdate = true;
    const norm = track(asphaltNormal.clone());
    norm.repeat.set(1, repY);
    norm.needsUpdate = true;

    const mat = track(
      new THREE.MeshStandardMaterial({
        map: tex,
        normalMap: norm,
        normalScale: new THREE.Vector2(0.38, 0.38),
        roughness: 0.68,
        metalness: 0.06,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      })
    );
    const mesh = new THREE.Mesh(track(new THREE.PlaneGeometry(w, len)), mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.rotation.z = rotY;
    mesh.position.set(x, 0.028, z);
    mesh.receiveShadow = true;
    scene.add(mesh);
  };

  addFlatRoadStrip(0, 0, 11.4, 310, 0, 26);
  addFlatRoadStrip(0, 0, 11.4, 310, Math.PI / 2, 26);
  addFlatRoadStrip(-60, 0, 10.6, 260, 0, 22);
  addFlatRoadStrip(60, 0, 10.6, 260, 0, 22);
  addFlatRoadStrip(0, -60, 10.6, 260, Math.PI / 2, 22);
  addFlatRoadStrip(0, 60, 10.6, 260, Math.PI / 2, 22);

  // Intersection Asphalt Patches + Zebra Crosswalks
  const interGeo = track(new THREE.PlaneGeometry(11.6, 11.6));
  const crosswalkTex = track(createCrosswalkTexture(maxAnisotropy));
  const crosswalkMat = track(
    new THREE.MeshStandardMaterial({
      map: crosswalkTex,
      transparent: true,
      roughness: 0.6,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
    })
  );
  const crosswalkGeo = track(new THREE.PlaneGeometry(8.6, 2.4));

  for (const ix of [-60, 0, 60]) {
    for (const iz of [-60, 0, 60]) {
      const patch = new THREE.Mesh(interGeo, asphaltPlainMat);
      patch.rotation.x = -Math.PI / 2;
      patch.position.set(ix, 0.036, iz);
      patch.receiveShadow = true;
      scene.add(patch);

      for (const [ox, oz, rz] of [
        [0, 6.8, 0],
        [0, -6.8, 0],
        [6.8, 0, Math.PI / 2],
        [-6.8, 0, Math.PI / 2],
      ]) {
        const cw = new THREE.Mesh(crosswalkGeo, crosswalkMat);
        cw.rotation.x = -Math.PI / 2;
        cw.rotation.z = rz;
        cw.position.set(ix + ox, 0.042, iz + oz);
        cw.receiveShadow = true;
        scene.add(cw);
      }
    }
  }

  // Residential Asphalt Loop (SE quadrant)
  addFlatRoadStrip(108, -108, 8.6, 68, 0, 8);
  addFlatRoadStrip(108, -108, 8.6, 68, Math.PI / 2, 8);
  addFlatRoadStrip(138, -107, 8.6, 68, 0, 8);
  addFlatRoadStrip(76, -107, 8.6, 68, 0, 8);
  addFlatRoadStrip(107, -138, 8.6, 68, Math.PI / 2, 8);
  addFlatRoadStrip(107, -76, 8.6, 68, Math.PI / 2, 8);

  // West Parking Lot + Wet Skidpad Zone
  const parkingLot = new THREE.Mesh(track(new THREE.PlaneGeometry(64, 92)), asphaltPlainMat);
  parkingLot.rotation.x = -Math.PI / 2;
  parkingLot.position.set(-104, 0.025, 62);
  parkingLot.receiveShadow = true;
  scene.add(parkingLot);

  const wetSkidpad = new THREE.Mesh(track(new THREE.PlaneGeometry(54, 42)), wetAsphaltMat);
  wetSkidpad.rotation.x = -Math.PI / 2;
  wetSkidpad.position.set(-104, 0.038, 84);
  wetSkidpad.receiveShadow = true;
  scene.add(wetSkidpad);

  // White Parking Bay Markings
  const stripeMat = track(new THREE.MeshBasicMaterial({ color: 0xe2e8f0 }));
  const bayGeo = track(new THREE.PlaneGeometry(0.18, 4.6));
  for (let px = -128; px <= -80; px += 4.2) {
    const bay = new THREE.Mesh(bayGeo, stripeMat);
    bay.rotation.x = -Math.PI / 2;
    bay.position.set(px, 0.042, 30);
    scene.add(bay);
  }

  // Terrain-Conforming Outer Highway Ribbon + Gravel + Dirt Trails
  const buildTerrainRoadStrip = (
    points: THREE.Vector2[],
    width: number,
    mat: THREE.Material,
    closed: boolean
  ) => {
    const segCount = points.length;
    const vertCount = segCount * 2;
    const posArr = new Float32Array(vertCount * 3);
    const uvArr = new Float32Array(vertCount * 2);
    const idxArr: number[] = [];

    let distAccum = 0;
    for (let i = 0; i < segCount; i++) {
      const p = points[i];
      const next = points[(i + 1) % segCount];
      const prev = points[(i - 1 + segCount) % segCount];
      const dir =
        i === segCount - 1 && !closed
          ? p.clone().sub(prev).normalize()
          : i === 0 && !closed
          ? next.clone().sub(p).normalize()
          : next.clone().sub(prev).normalize();

      const perp = new THREE.Vector2(-dir.y, dir.x).multiplyScalar(width * 0.5);
      const lx = p.x + perp.x;
      const lz = p.y + perp.y;
      const rx = p.x - perp.x;
      const rz = p.y - perp.y;

      const ly = getTerrainHeight(lx, lz) + 0.05;
      const ry = getTerrainHeight(rx, rz) + 0.05;

      posArr[i * 6 + 0] = lx;
      posArr[i * 6 + 1] = ly;
      posArr[i * 6 + 2] = lz;
      posArr[i * 6 + 3] = rx;
      posArr[i * 6 + 4] = ry;
      posArr[i * 6 + 5] = rz;

      if (i > 0) distAccum += p.distanceTo(prev);
      uvArr[i * 4 + 0] = 0;
      uvArr[i * 4 + 1] = distAccum / 14;
      uvArr[i * 4 + 2] = 1;
      uvArr[i * 4 + 3] = distAccum / 14;

      if (i < segCount - 1 || closed) {
        const i0 = i * 2;
        const i1 = i * 2 + 1;
        const n = ((i + 1) % segCount) * 2;
        idxArr.push(i0, n, i1, i1, n, n + 1);
      }
    }

    const geo = track(new THREE.BufferGeometry());
    geo.setAttribute('position', new THREE.BufferAttribute(posArr, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uvArr, 2));
    geo.setIndex(idxArr);
    geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, mat);
    mesh.receiveShadow = true;
    scene.add(mesh);
  };

  const hwPoints: THREE.Vector2[] = [];
  const hwSteps = 140;
  for (let i = 0; i < hwSteps; i++) {
    const a = (i / hwSteps) * Math.PI * 2;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const p = 4.2;
    const r = 222 / Math.pow(Math.pow(Math.abs(ca), p) + Math.pow(Math.abs(sa), p), 1 / p);
    hwPoints.push(new THREE.Vector2(ca * r, sa * r));
  }
  const hwTex = track(createRoadTexture(maxAnisotropy));
  const hwMat = track(
    new THREE.MeshStandardMaterial({
      map: hwTex,
      normalMap: asphaltNormal,
      normalScale: new THREE.Vector2(0.35, 0.35),
      roughness: 0.68,
      metalness: 0.06,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    })
  );
  buildTerrainRoadStrip(hwPoints, 13.6, hwMat, true);

  const connN: THREE.Vector2[] = [];
  const connS: THREE.Vector2[] = [];
  const connE: THREE.Vector2[] = [];
  const connW: THREE.Vector2[] = [];
  for (let s = 0; s <= 12; s++) {
    const t = 148 + (s / 12) * 76;
    connN.push(new THREE.Vector2(0, t));
    connS.push(new THREE.Vector2(0, -t));
    connE.push(new THREE.Vector2(t, 0));
    connW.push(new THREE.Vector2(-t, 0));
  }
  buildTerrainRoadStrip(connN, 11.4, hwMat, false);
  buildTerrainRoadStrip(connS, 11.4, hwMat, false);
  buildTerrainRoadStrip(connE, 11.4, hwMat, false);
  buildTerrainRoadStrip(connW, 11.4, hwMat, false);

  const gravelPoints: THREE.Vector2[] = [];
  for (let i = 0; i <= 26; i++) {
    const x = -220 - (i / 26) * 130;
    const z = -30 + ((x + 220) / -130) * -230 + Math.sin((x + 220) * 0.03) * 35;
    gravelPoints.push(new THREE.Vector2(x, z));
  }
  const gravelTex = track(createGravelTexture(maxAnisotropy));
  const gravelMat = track(
    new THREE.MeshStandardMaterial({
      map: gravelTex,
      normalMap: roughTrailNormal,
      normalScale: new THREE.Vector2(0.65, 0.65),
      roughness: 0.94,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    })
  );
  buildTerrainRoadStrip(gravelPoints, 10.2, gravelMat, false);

  const dirtPoints: THREE.Vector2[] = [];
  for (let i = 0; i <= 26; i++) {
    const x = 220 + (i / 26) * 130;
    const z = 20 + ((x - 220) / 130) * 210 + Math.cos((x - 220) * 0.025) * 32;
    dirtPoints.push(new THREE.Vector2(x, z));
  }
  const dirtTex = track(createDirtTexture(maxAnisotropy));
  const dirtMat = track(
    new THREE.MeshStandardMaterial({
      map: dirtTex,
      normalMap: roughTrailNormal,
      normalScale: new THREE.Vector2(0.7, 0.7),
      roughness: 0.96,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    })
  );
  buildTerrainRoadStrip(dirtPoints, 10.2, dirtMat, false);

  // 4. Sculpted Multi-Tier City Buildings, Storefront Podiums & Roof Details
  const facadeMats = [
    track(
      new THREE.MeshStandardMaterial({
        map: track(createBuildingFacadeTexture('#334155', 0.42, 10, 5, false)),
        roughness: 0.68,
        metalness: 0.14,
      })
    ),
    track(
      new THREE.MeshStandardMaterial({
        map: track(createBuildingFacadeTexture('#1e293b', 0.56, 12, 6, true)),
        roughness: 0.25,
        metalness: 0.65,
      })
    ),
    track(
      new THREE.MeshStandardMaterial({
        map: track(createBuildingFacadeTexture('#3f3f46', 0.35, 8, 4, false)),
        roughness: 0.75,
        metalness: 0.12,
      })
    ),
  ];
  const podiumMat = track(
    new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.55, metalness: 0.3 })
  );
  const roofMat = track(new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.82 }));
  const beaconMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xef4444,
      emissive: 0xef4444,
      emissiveIntensity: 1.8,
    })
  );

  const addBuilding = (
    cx: number,
    cz: number,
    w: number,
    h: number,
    dLen: number,
    matIdx: number
  ) => {
    const yBase = getTerrainHeight(cx, cz);

    // Sidewalk concrete plinth around tower
    const plinth = new THREE.Mesh(
      track(new THREE.BoxGeometry(w + 2.4, 0.24, dLen + 2.4)),
      podiumMat
    );
    plinth.position.set(cx, yBase + 0.12, cz);
    plinth.receiveShadow = true;
    scene.add(plinth);

    // Ground storefront podium
    const podiumH = Math.min(4.2, h * 0.2);
    const podium = new THREE.Mesh(
      track(new THREE.BoxGeometry(w + 0.6, podiumH, dLen + 0.6)),
      podiumMat
    );
    podium.position.set(cx, yBase + podiumH * 0.5, cz);
    podium.castShadow = true;
    podium.receiveShadow = true;
    scene.add(podium);

    // Main tower shaft
    const shaftH = h - podiumH;
    const shaft = new THREE.Mesh(
      track(new THREE.BoxGeometry(w, shaftH, dLen)),
      facadeMats[matIdx % facadeMats.length]
    );
    shaft.position.set(cx, yBase + podiumH + shaftH * 0.5, cz);
    shaft.castShadow = true;
    shaft.receiveShadow = true;
    scene.add(shaft);

    // Roof parapet + mechanical penthouse
    const roofCap = new THREE.Mesh(
      track(new THREE.BoxGeometry(w + 0.55, 0.7, dLen + 0.55)),
      roofMat
    );
    roofCap.position.set(cx, yBase + h + 0.35, cz);
    scene.add(roofCap);

    if (h >= 24) {
      const pent = new THREE.Mesh(
        track(new THREE.BoxGeometry(w * 0.48, 2.8, dLen * 0.48)),
        roofMat
      );
      pent.position.set(cx, yBase + h + 2.0, cz);
      pent.castShadow = true;
      scene.add(pent);

      if (h >= 34) {
        const spire = new THREE.Mesh(
          track(new THREE.CylinderGeometry(0.08, 0.16, 4.5, 8)),
          podiumMat
        );
        spire.position.set(cx, yBase + h + 5.6, cz);
        scene.add(spire);

        const beacon = new THREE.Mesh(track(new THREE.SphereGeometry(0.24, 8, 8)), beaconMat);
        beacon.position.set(cx, yBase + h + 7.9, cz);
        scene.add(beacon);
      }
    }

    physics.addStaticBoxCollider(cx, yBase + h * 0.5, cz, w * 0.5, h * 0.5, dLen * 0.5);
  };

  const cityBlocks: [number, number, number, number, number, number][] = [
    [-30, -30, 24, 30, 22, 1],
    [30, -30, 22, 38, 24, 0],
    [-30, 30, 26, 22, 22, 2],
    [30, 30, 24, 46, 24, 1],
    [-30, -92, 22, 19, 20, 0],
    [30, -92, 24, 28, 20, 1],
    [-30, 92, 20, 25, 22, 2],
    [30, 92, 24, 34, 22, 0],
    [92, 30, 22, 20, 24, 2],
    [92, -30, 20, 16, 22, 0],
    [-92, -30, 22, 22, 20, 1],
  ];
  cityBlocks.forEach(([x, z, w, h, dLen, m]) => addBuilding(x, z, w, h, dLen, m));

  // Service & Refuel Station Canopy on edge of West Complex (-78, 36)
  const canopyMat = track(
    new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.4, metalness: 0.2 })
  );
  const canopyTrimMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x0284c7,
      emissive: 0x0ea5e9,
      emissiveIntensity: 0.45,
      roughness: 0.3,
    })
  );
  const pumpMat = track(new THREE.MeshStandardMaterial({ color: 0xef4444, roughness: 0.45 }));

  const stationX = -82;
  const stationZ = 36;
  const canopyRoof = new THREE.Mesh(track(new THREE.BoxGeometry(10.5, 0.55, 16)), canopyMat);
  canopyRoof.position.set(stationX, 4.7, stationZ);
  canopyRoof.castShadow = !isSoftwareGl;
  scene.add(canopyRoof);

  const canopyBand = new THREE.Mesh(track(new THREE.BoxGeometry(10.65, 0.22, 16.15)), canopyTrimMat);
  canopyBand.position.set(stationX, 4.68, stationZ);
  scene.add(canopyBand);

  for (const [px, pz] of [
    [stationX - 3.6, stationZ - 4.5],
    [stationX + 3.6, stationZ - 4.5],
    [stationX - 3.6, stationZ + 4.5],
    [stationX + 3.6, stationZ + 4.5],
  ]) {
    const colMesh = new THREE.Mesh(track(new THREE.CylinderGeometry(0.22, 0.24, 4.5, 10)), canopyMat);
    colMesh.position.set(px, 2.25, pz);
    colMesh.castShadow = !isSoftwareGl;
    scene.add(colMesh);
    physics.addStaticCylinderCollider(px, 2.25, pz, 2.25, 0.25);
  }

  for (const pz of [stationZ - 2.6, stationZ + 2.6]) {
    const island = new THREE.Mesh(track(new THREE.BoxGeometry(1.1, 1.35, 0.65)), pumpMat);
    island.position.set(stationX, 0.68, pz);
    island.castShadow = !isSoftwareGl;
    scene.add(island);
    physics.addStaticBoxCollider(stationX, 0.68, pz, 0.55, 0.68, 0.35);
  }

  // Residential Suburban Houses (SE neighborhood)
  const houseWalls = [
    track(new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.82 })),
    track(new THREE.MeshStandardMaterial({ color: 0xfef3c7, roughness: 0.82 })),
    track(new THREE.MeshStandardMaterial({ color: 0xd6d3d1, roughness: 0.85 })),
  ];
  const shingleMat = track(new THREE.MeshStandardMaterial({ color: 0x7c2d12, roughness: 0.9 }));

  const addHouse = (cx: number, cz: number, colorIdx: number) => {
    const yBase = getTerrainHeight(cx, cz);
    const body = new THREE.Mesh(
      track(new THREE.BoxGeometry(9.5, 4.4, 8.2)),
      houseWalls[colorIdx % houseWalls.length]
    );
    body.position.set(cx, yBase + 2.2, cz);
    body.castShadow = true;
    body.receiveShadow = true;
    scene.add(body);

    const roof = new THREE.Mesh(track(new THREE.ConeGeometry(7.2, 2.8, 4)), shingleMat);
    roof.position.set(cx, yBase + 5.8, cz);
    roof.rotation.y = Math.PI / 4;
    roof.castShadow = true;
    scene.add(roof);

    physics.addStaticBoxCollider(cx, yBase + 2.2, cz, 4.75, 2.2, 4.1);
  };

  const houseLocations: [number, number, number][] = [
    [92, -92, 0],
    [124, -92, 1],
    [92, -124, 2],
    [124, -124, 0],
    [154, -92, 1],
    [154, -124, 2],
  ];
  houseLocations.forEach(([x, z, c]) => addHouse(x, z, c));

  // Parking Lot Concrete Wheel Stops (collidable!)
  const curbMat = track(new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.9 }));
  for (let px = -126; px <= -82; px += 8.4) {
    const curb = new THREE.Mesh(track(new THREE.BoxGeometry(2.4, 0.22, 0.32)), curbMat);
    curb.position.set(px, 0.11, 27.6);
    curb.castShadow = true;
    scene.add(curb);
    physics.addStaticBoxCollider(px, 0.11, 27.6, 1.2, 0.11, 0.16);
  }

  // 5. Traffic Signs, Central Traffic Signal Gantry & Streetlights
  const poleMat = track(
    new THREE.MeshStandardMaterial({ color: 0x475569, metalness: 0.72, roughness: 0.32 })
  );
  const signMats = {
    stop: track(new THREE.MeshStandardMaterial({ map: track(createSignTexture('stop')), roughness: 0.45 })),
    speed: track(new THREE.MeshStandardMaterial({ map: track(createSignTexture('speed')), roughness: 0.45 })),
    curve: track(new THREE.MeshStandardMaterial({ map: track(createSignTexture('curve')), roughness: 0.45 })),
    wet: track(new THREE.MeshStandardMaterial({ map: track(createSignTexture('wet')), roughness: 0.45 })),
  };

  const addTrafficSign = (
    x: number,
    z: number,
    rotY: number,
    kind: keyof typeof signMats
  ) => {
    const y = getTerrainHeight(x, z);
    const pole = new THREE.Mesh(track(new THREE.CylinderGeometry(0.06, 0.06, 2.8, 8)), poleMat);
    pole.position.set(x, y + 1.4, z);
    pole.castShadow = true;
    scene.add(pole);

    const plate = new THREE.Mesh(track(new THREE.BoxGeometry(0.85, 0.85, 0.04)), signMats[kind]);
    plate.position.set(x, y + 2.6, z);
    plate.rotation.y = rotY;
    scene.add(plate);
  };

  addTrafficSign(6.8, -5.5, Math.PI, 'stop');
  addTrafficSign(-6.8, 5.5, 0, 'stop');
  addTrafficSign(6.8, 52, Math.PI, 'speed');
  addTrafficSign(-72, 62, Math.PI / 2, 'wet');
  addTrafficSign(165, 195, -Math.PI / 4, 'curve');

  // Central Downtown Traffic Light Poles at (0, 0) intersection
  const signalGreenMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x10b981,
      emissive: 0x10b981,
      emissiveIntensity: 2.2,
    })
  );
  const signalRedMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xef4444,
      emissive: 0xef4444,
      emissiveIntensity: 2.2,
    })
  );
  for (const [sx, sz, rotY, nsGreen] of [
    [6.6, 6.6, 0, true],
    [-6.6, -6.6, Math.PI, true],
    [6.6, -6.6, -Math.PI / 2, false],
    [-6.6, 6.6, Math.PI / 2, false],
  ] as const) {
    const pole = new THREE.Mesh(track(new THREE.CylinderGeometry(0.09, 0.11, 5.6, 8)), poleMat);
    pole.position.set(sx, 2.8, sz);
    scene.add(pole);

    const arm = new THREE.Mesh(track(new THREE.BoxGeometry(3.4, 0.14, 0.14)), poleMat);
    arm.position.set(sx - Math.sign(sx) * 1.6, 5.4, sz);
    scene.add(arm);

    const housing = new THREE.Mesh(track(new THREE.BoxGeometry(0.38, 0.9, 0.34)), podiumMat);
    housing.position.set(sx - Math.sign(sx) * 2.4, 5.1, sz);
    housing.rotation.y = rotY;
    scene.add(housing);

    const lens = new THREE.Mesh(
      track(new THREE.SphereGeometry(0.11, 8, 8)),
      nsGreen ? signalGreenMat : signalRedMat
    );
    lens.position.set(sx - Math.sign(sx) * 2.4, nsGreen ? 4.85 : 5.32, sz);
    scene.add(lens);
  }

  // Streetlights (Instanced Poles + Cantilever Arms + Glow Bulbs + Night PointLights)
  const lampCoords: [number, number][] = [
    [-7.5, -40],
    [7.5, -18],
    [-7.5, 18],
    [7.5, 42],
    [-42, 7.5],
    [42, -7.5],
    [-74, 40],
    [-74, 80],
    [130, -7.5],
    [-130, 7.5],
    [7.5, 130],
    [-7.5, -130],
    [212, 0],
    [-212, 0],
    [0, 212],
    [0, -212],
  ];
  const lampPoleGeo = track(new THREE.CylinderGeometry(0.08, 0.12, 6.2, 8));
  const lampHeadGeo = track(new THREE.BoxGeometry(0.95, 0.16, 0.36));
  const lampBulbMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xfef3c7,
      emissive: 0xfde68a,
      emissiveIntensity: 0.2,
    })
  );

  const lampPolesInst = new THREE.InstancedMesh(lampPoleGeo, poleMat, lampCoords.length);
  const lampHeadsInst = new THREE.InstancedMesh(lampHeadGeo, lampBulbMat, lampCoords.length);
  const dummy = new THREE.Object3D();

  lampCoords.forEach(([lx, lz], idx) => {
    const ly = getTerrainHeight(lx, lz);
    dummy.position.set(lx, ly + 3.1, lz);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    lampPolesInst.setMatrixAt(idx, dummy.matrix);

    dummy.position.set(lx, ly + 6.2, lz);
    dummy.updateMatrix();
    lampHeadsInst.setMatrixAt(idx, dummy.matrix);
  });
  lampPolesInst.computeBoundingSphere();
  lampHeadsInst.computeBoundingSphere();
  scene.add(lampPolesInst);
  scene.add(lampHeadsInst);

  const nightStreetLights: THREE.PointLight[] = [];
  if (!isSoftwareGl) {
    for (const [lx, lz] of [
      [-7.5, -18],
      [7.5, 18],
      [-74, 70],
      [42, -7.5],
    ]) {
      const pl = new THREE.PointLight(0xfde68a, 0, 34, 1.5);
      pl.position.set(lx, 5.8, lz);
      scene.add(pl);
      nightStreetLights.push(pl);
    }
  }

  // 6. Highway Guardrails along the 4 Outer Highway Corners
  const railPosts: [number, number, number][] = [];
  for (let i = 0; i < hwSteps; i += 2) {
    const p = hwPoints[i];
    // Add guardrails along the elevated corner curves (where terrain rises & highway turns)
    if (Math.abs(p.x) > 135 && Math.abs(p.y) > 135) {
      const next = hwPoints[(i + 1) % hwSteps];
      const dir = next.clone().sub(p).normalize();
      const outDir = new THREE.Vector2(p.x, p.y).normalize();
      const gx = p.x + outDir.x * 7.5;
      const gz = p.y + outDir.y * 7.5;
      const yaw = Math.atan2(dir.x, dir.y);
      railPosts.push([gx, gz, yaw]);
    }
  }
  if (railPosts.length > 0) {
    const railMat = track(
      new THREE.MeshStandardMaterial({ color: 0xcbd5e1, metalness: 0.72, roughness: 0.35 })
    );
    const railBarGeo = track(new THREE.BoxGeometry(0.12, 0.32, 6.2));
    const railPostGeo = track(new THREE.BoxGeometry(0.14, 0.85, 0.14));
    const railBars = new THREE.InstancedMesh(railBarGeo, railMat, railPosts.length);
    const railStakes = new THREE.InstancedMesh(railPostGeo, poleMat, railPosts.length);

    railPosts.forEach(([gx, gz, yaw], idx) => {
      const gy = getTerrainHeight(gx, gz);
      dummy.position.set(gx, gy + 0.62, gz);
      dummy.rotation.set(0, yaw, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      railBars.setMatrixAt(idx, dummy.matrix);

      dummy.position.set(gx, gy + 0.42, gz);
      dummy.updateMatrix();
      railStakes.setMatrixAt(idx, dummy.matrix);
    });
    railBars.computeBoundingSphere();
    railStakes.computeBoundingSphere();
    scene.add(railBars);
    scene.add(railStakes);
  }

  // 7. Countryside Layered Pine Trees & Granite Boulders (InstancedMesh + Colliders)
  const treeSpots: [number, number, number][] = [];
  const rockSpots: [number, number, number][] = [];
  const seededRand = (seed: number) => {
    const x = Math.sin(seed * 12.9898) * 43758.5453;
    return x - Math.floor(x);
  };

  for (let i = 0; i < 280; i++) {
    const tx = (seededRand(i * 3 + 1) - 0.5) * 760;
    const tz = (seededRand(i * 3 + 2) - 0.5) * 760;
    if (Math.abs(tx) < 148 && Math.abs(tz) < 148) continue;
    if (getSurfaceTypeAt(tx, tz) !== 'grass') continue;
    if (distanceToHighwayCenterline(tx, tz) < 15) continue;
    if (distanceToGravelTrail(tx, tz) < 12) continue;
    if (distanceToDirtTrail(tx, tz) < 12) continue;

    const scale = 0.85 + seededRand(i * 3 + 3) * 0.5;
    if (i % 6 === 0) {
      rockSpots.push([tx, tz, scale * 1.15]);
    } else {
      treeSpots.push([tx, tz, scale]);
    }
  }

  if (treeSpots.length > 0) {
    const trunkGeo = track(new THREE.CylinderGeometry(0.2, 0.34, 2.8, 7));
    const trunkMat = track(new THREE.MeshStandardMaterial({ color: 0x5c4033, roughness: 0.94 }));
    const crownLowerGeo = track(new THREE.ConeGeometry(2.25, 3.8, 8));
    const crownUpperGeo = track(new THREE.ConeGeometry(1.55, 3.4, 8));
    const crownMat = track(new THREE.MeshStandardMaterial({ color: 0x2d5a27, roughness: 0.88 }));

    const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, treeSpots.length);
    const crownsLower = new THREE.InstancedMesh(crownLowerGeo, crownMat, treeSpots.length);
    const crownsUpper = new THREE.InstancedMesh(crownUpperGeo, crownMat, treeSpots.length);
    crownsLower.castShadow = !isSoftwareGl;
    crownsUpper.castShadow = !isSoftwareGl;

    const tint = new THREE.Color();
    treeSpots.forEach(([tx, tz, s], idx) => {
      const ty = getTerrainHeight(tx, tz);
      const rot = seededRand(idx) * Math.PI * 2;
      dummy.position.set(tx, ty + 1.4 * s, tz);
      dummy.rotation.set(0, rot, 0);
      dummy.scale.set(s, s, s);
      dummy.updateMatrix();
      trunks.setMatrixAt(idx, dummy.matrix);

      dummy.position.set(tx, ty + 3.4 * s, tz);
      dummy.updateMatrix();
      crownsLower.setMatrixAt(idx, dummy.matrix);

      dummy.position.set(tx, ty + 5.5 * s, tz);
      dummy.updateMatrix();
      crownsUpper.setMatrixAt(idx, dummy.matrix);

      tint.setHSL(
        0.29 + (seededRand(idx + 99) - 0.5) * 0.05,
        0.42,
        0.24 + seededRand(idx + 55) * 0.1
      );
      crownsLower.setColorAt(idx, tint);
      crownsUpper.setColorAt(idx, tint);

      if (Math.hypot(tx, tz) < 340) {
        physics.addStaticCylinderCollider(tx, ty + 2.0, tz, 2.0, 0.45 * s);
      }
    });
    trunks.computeBoundingSphere();
    crownsLower.computeBoundingSphere();
    crownsUpper.computeBoundingSphere();
    scene.add(trunks);
    scene.add(crownsLower);
    scene.add(crownsUpper);
  }

  if (rockSpots.length > 0) {
    const rockGeo = track(new THREE.DodecahedronGeometry(1.35, 1));
    const rockMat = track(new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.92 }));
    const rocks = new THREE.InstancedMesh(rockGeo, rockMat, rockSpots.length);
    rocks.castShadow = !isSoftwareGl;
    rocks.receiveShadow = true;

    const rockTint = new THREE.Color();
    rockSpots.forEach(([rx, rz, s], idx) => {
      const ry = getTerrainHeight(rx, rz);
      dummy.position.set(rx, ry + 0.5 * s, rz);
      dummy.rotation.set(seededRand(idx) * 0.5, seededRand(idx + 7) * Math.PI, 0);
      dummy.scale.set(s * 1.2, s * 0.72, s);
      dummy.updateMatrix();
      rocks.setMatrixAt(idx, dummy.matrix);
      rockTint.setHSL(0.6, 0.08, 0.38 + seededRand(idx + 33) * 0.14);
      rocks.setColorAt(idx, rockTint);

      if (Math.hypot(rx, rz) < 340) {
        physics.addStaticCylinderCollider(rx, ry + 0.7, rz, 0.8, 1.1 * s);
      }
    });
    rocks.computeBoundingSphere();
    scene.add(rocks);
  }

  // 8. Sculpted AI Traffic Vehicles cruising the Highway Loop
  const trafficGroup = new THREE.Group();
  scene.add(trafficGroup);
  const trafficCars: TrafficCar[] = [];
  const trafficColors = [0x2563eb, 0xeab308, 0xf8fafc, 0x10b981, 0x64748b, 0xbe123c];

  // Shared extruded traffic sedan silhouette
  const tShape = new THREE.Shape();
  tShape.moveTo(2.15, 0.18);
  tShape.lineTo(2.18, 0.44);
  tShape.lineTo(1.98, 0.62);
  tShape.lineTo(1.05, 0.74);
  tShape.lineTo(0.55, 1.18);
  tShape.lineTo(-1.05, 1.18);
  tShape.lineTo(-1.82, 0.76);
  tShape.lineTo(-2.12, 0.68);
  tShape.lineTo(-2.14, 0.24);
  tShape.lineTo(2.15, 0.18);

  const tBodyGeo = track(
    new THREE.ExtrudeGeometry(tShape, {
      depth: 1.66,
      bevelEnabled: true,
      bevelThickness: 0.05,
      bevelSize: 0.04,
      bevelSegments: 2,
    })
  );
  tBodyGeo.rotateY(-Math.PI / 2);
  tBodyGeo.translate(0.83, 0, 0);
  tBodyGeo.computeVertexNormals();

  const tGlassMat = track(
    new THREE.MeshPhysicalMaterial({ color: 0x0f172a, roughness: 0.08, metalness: 0.4 })
  );
  const tWheelMat = track(new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.85 }));
  const tRimMat = track(
    new THREE.MeshStandardMaterial({ color: 0xcbd5e1, metalness: 0.85, roughness: 0.25 })
  );
  const tHeadlightMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xfef9c3,
      emissive: 0xfef08a,
      emissiveIntensity: 1.5,
    })
  );
  const tTaillightMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xef4444,
      emissive: 0xef4444,
      emissiveIntensity: 1.8,
    })
  );

  const wGeo = track(new THREE.CylinderGeometry(0.34, 0.34, 0.23, 14));
  wGeo.rotateZ(Math.PI / 2);
  const rimCapGeo = track(new THREE.CylinderGeometry(0.21, 0.21, 0.245, 12));
  rimCapGeo.rotateZ(Math.PI / 2);

  for (let i = 0; i < 6; i++) {
    const cg = new THREE.Group();
    const carMat = track(
      new THREE.MeshPhysicalMaterial({
        color: trafficColors[i % trafficColors.length],
        metalness: 0.6,
        roughness: 0.25,
        clearcoat: 0.85,
      })
    );

    const hull = new THREE.Mesh(tBodyGeo, carMat);
    hull.castShadow = !isSoftwareGl;
    cg.add(hull);

    // Tinted cabin windows inset
    const ws = new THREE.Mesh(track(new THREE.BoxGeometry(1.42, 0.36, 1.55)), tGlassMat);
    ws.position.set(0, 0.96, -0.2);
    cg.add(ws);

    const carWheels: THREE.Mesh[] = [];
    for (const [wx, wz] of [
      [0.88, 1.32],
      [-0.88, 1.32],
      [0.88, -1.32],
      [-0.88, -1.32],
    ]) {
      const wm = new THREE.Mesh(wGeo, tWheelMat);
      wm.position.set(wx, 0.34, wz);
      const rc = new THREE.Mesh(rimCapGeo, tRimMat);
      wm.add(rc);
      cg.add(wm);
      carWheels.push(wm);
    }

    for (const sx of [-0.6, 0.6]) {
      const hl = new THREE.Mesh(track(new THREE.BoxGeometry(0.28, 0.1, 0.06)), tHeadlightMat);
      hl.position.set(sx, 0.5, 2.19);
      cg.add(hl);
      const tl = new THREE.Mesh(track(new THREE.BoxGeometry(0.34, 0.1, 0.06)), tTaillightMat);
      tl.position.set(sx, 0.56, -2.14);
      cg.add(tl);
    }

    trafficGroup.add(cg);
    const body = physics.createKinematicTrafficBody(0, -50, 0);
    trafficCars.push({
      mesh: cg,
      body,
      wheels: carWheels,
      progress: i / 6,
      speedMs: 14 + (i % 3) * 2.8,
      laneOffset: i % 2 === 0 ? 3.4 : -3.4,
    });
  }

  // Reusable colors for Day/Night sky interpolation
  const cDayZenith = new THREE.Color(0x1d4ed8);
  const cDayHorizon = new THREE.Color(0x93c5fd);
  const cSunsetZenith = new THREE.Color(0x312e81);
  const cSunsetHorizon = new THREE.Color(0xf97316);
  const cNightZenith = new THREE.Color(0x030712);
  const cNightHorizon = new THREE.Color(0x0f172a);
  const cHorizon = new THREE.Color();
  const cZenith = new THREE.Color();
  const cSunWarm = new THREE.Color(0xfffbeb);
  const cSunGold = new THREE.Color(0xfb923c);
  const cMoonCool = new THREE.Color(0x93c5fd);

  const fog = new THREE.FogExp2(0x93c5fd, 0.0021);
  scene.fog = fog;
  scene.background = cDayHorizon.clone();

  let cloudTime = 0;

  const updateDayNight = (hours: number, carPos: THREE.Vector3) => {
    cloudTime += 0.016;
    const h = ((hours % 24) + 24) % 24;
    const sunAngle = ((h - 6) / 24) * Math.PI * 2;
    const sunElev = Math.sin(sunAngle);
    const sunHoriz = Math.cos(sunAngle);

    const dist = 115;
    const elevY = Math.max(12, Math.abs(sunElev) * dist);
    sunLight.position.set(carPos.x + sunHoriz * dist, carPos.y + elevY, carPos.z + 45);
    sunLight.target.position.copy(carPos);
    sunLight.target.updateMatrixWorld();

    skyUniforms.uSunDir.value.set(sunHoriz, Math.max(-0.2, sunElev), 0.35).normalize();
    skyUniforms.uTime.value = cloudTime;

    if (sunElev > 0.18) {
      const t = Math.min(1, (sunElev - 0.18) / 0.5);
      cHorizon.copy(cSunsetHorizon).lerp(cDayHorizon, t);
      cZenith.copy(cSunsetZenith).lerp(cDayZenith, t);
      sunLight.color.copy(cSunGold).lerp(cSunWarm, t);
      sunLight.intensity = 1.3 + t * 0.7;
      hemiLight.intensity = 0.6 + t * 0.35;
      ambientLight.intensity = 0.22 + t * 0.1;
      starMat.opacity = 0;
      lampBulbMat.emissiveIntensity = 0.1;
      tHeadlightMat.emissiveIntensity = 0.7;
      nightStreetLights.forEach((l) => (l.intensity = 0));
      fog.density = 0.0019;
      skyUniforms.uSunColor.value.copy(cSunGold).lerp(cSunWarm, t);
      skyUniforms.uSunGlow.value = 0.85 + t * 0.15;
      skyUniforms.uCloudAlpha.value = 0.75;
    } else if (sunElev > -0.14) {
      const t = (sunElev + 0.14) / 0.32;
      cHorizon.copy(cNightHorizon).lerp(cSunsetHorizon, t);
      cZenith.copy(cNightZenith).lerp(cSunsetZenith, t);
      sunLight.color.copy(cMoonCool).lerp(cSunGold, t);
      sunLight.intensity = 0.4 + t * 0.9;
      hemiLight.intensity = 0.28 + t * 0.32;
      ambientLight.intensity = 0.18;
      starMat.opacity = (1 - t) * 0.7;
      lampBulbMat.emissiveIntensity = (1 - t) * 2.8;
      tHeadlightMat.emissiveIntensity = 1.6 + (1 - t) * 1.4;
      nightStreetLights.forEach((l) => (l.intensity = (1 - t) * 16));
      fog.density = 0.0025;
      skyUniforms.uSunColor.value.copy(cMoonCool).lerp(cSunGold, t);
      skyUniforms.uSunGlow.value = 0.35 + t * 0.65;
      skyUniforms.uCloudAlpha.value = 0.35 + t * 0.4;
    } else {
      cHorizon.copy(cNightHorizon);
      cZenith.copy(cNightZenith);
      sunLight.color.copy(cMoonCool);
      sunLight.intensity = 0.42;
      hemiLight.intensity = 0.28;
      ambientLight.intensity = 0.18;
      starMat.opacity = 0.92;
      lampBulbMat.emissiveIntensity = 3.2;
      tHeadlightMat.emissiveIntensity = 2.8;
      nightStreetLights.forEach((l) => (l.intensity = 18));
      fog.density = 0.0031;
      skyUniforms.uSunColor.value.copy(cMoonCool);
      skyUniforms.uSunGlow.value = 0.22;
      skyUniforms.uCloudAlpha.value = 0.15;
    }

    skyUniforms.uHorizonColor.value.copy(cHorizon);
    skyUniforms.uZenithColor.value.copy(cZenith);
    (scene.background as THREE.Color).copy(cHorizon);
    fog.color.copy(cHorizon);
    skyDome.position.set(carPos.x, 0, carPos.z);
    stars.position.set(carPos.x, 0, carPos.z);
  };

  const sampleHighway = (prog: number, laneOffset: number) => {
    const a = prog * Math.PI * 2;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const p = 4.2;
    const r =
      (222 + laneOffset) / Math.pow(Math.pow(Math.abs(ca), p) + Math.pow(Math.abs(sa), p), 1 / p);
    const x = ca * r;
    const z = sa * r;
    return { x, z };
  };

  const updateTraffic = (dt: number, enabled: boolean) => {
    trafficGroup.visible = enabled;
    const hwCircumference = 1480;
    for (const car of trafficCars) {
      if (!enabled) {
        car.body.setNextKinematicTranslation({ x: 0, y: -80, z: 0 });
        continue;
      }
      // Right-hand traffic: +prog moves clockwise in XZ (right side is inward/negative offset),
      // while -prog moves counter-clockwise (right side is outward/positive offset).
      const dir = car.laneOffset < 0 ? 1 : -1;
      car.progress = (car.progress + (dir * car.speedMs * dt) / hwCircumference + 1) % 1;
      const pNow = sampleHighway(car.progress, car.laneOffset);
      const pAhead = sampleHighway((car.progress + dir * 0.004 + 1) % 1, car.laneOffset);
      const y = getTerrainHeight(pNow.x, pNow.z);
      const yaw = Math.atan2(pAhead.x - pNow.x, pAhead.z - pNow.z);

      car.mesh.position.set(pNow.x, y, pNow.z);
      car.mesh.rotation.set(0, yaw, 0);

      const spinDelta = (car.speedMs / 0.34) * dt;
      for (const w of car.wheels) {
        w.rotation.x += spinDelta;
      }

      const halfY = yaw * 0.5;
      car.body.setNextKinematicTranslation({ x: pNow.x, y, z: pNow.z });
      car.body.setNextKinematicRotation({
        x: 0,
        y: Math.sin(halfY),
        z: 0,
        w: Math.cos(halfY),
      });
    }
  };

  const dispose = () => {
    disposables.forEach((d) => d.dispose());
  };

  return {
    sunLight,
    hemiLight,
    ambientLight,
    stars,
    trafficGroup,
    trafficCars,
    updateDayNight,
    updateTraffic,
    dispose,
  };
}
