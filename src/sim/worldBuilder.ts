import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import {
  createAsphaltTexture,
  createBrakeRotorTexture,
  createBuildingFacadeTexture,
  createCrosswalkTexture,
  createDirtTexture,
  createFuelPumpFaceTexture,
  createGasCanopySignTexture,
  createGrassTexture,
  createGravelTexture,
  createGrilleTexture,
  createLicensePlateTexture,
  createPricePylonTexture,
  createRoadTexture,
  createSignTexture,
  createStorefrontTexture,
  createSurfaceNormalMap,
  createTireTreadTexture,
  createWetRoughnessMap,
} from './proceduralTextures';
import {
  DIRT_TRAIL_POINTS,
  distanceToDirtTrail,
  distanceToGravelTrail,
  distanceToHighwayCenterline,
  getSurfaceTypeAt,
  getTerrainHeight,
  GRAVEL_TRAIL_POINTS,
  HALF_WORLD,
  sampleHighwayCenterlinePoint,
  TERRAIN_SEGMENTS,
  WORLD_SIZE,
} from './terrain';
import { VehiclePhysicsEngine } from './vehiclePhysics';

export interface TrafficCar {
  mesh: THREE.Group;
  body: RAPIER.RigidBody;
  collider: RAPIER.Collider;
  wheels: THREE.Mesh[];
  progress: number;
  speedMs: number;
  currentSpeedMs: number;
  laneOffset: number;
  loopIndex: number; // -1 = outer highway, >= 0 = city street loop
  distMeters: number;
  headingX: number;
  headingZ: number;
  wheelRadius: number;
  stunTimer: number;
  lastCmdVx: number;
  lastCmdVz: number;
  inLimbo: boolean;
}

export interface WorldController {
  sunLight: THREE.DirectionalLight;
  hemiLight: THREE.HemisphereLight;
  ambientLight: THREE.AmbientLight;
  stars: THREE.Points;
  trafficGroup: THREE.Group;
  trafficCars: TrafficCar[];
  updateDayNight: (hours: number, carPos: THREE.Vector3) => void;
  updateTraffic: (dt: number, enabled: boolean, playerPos?: THREE.Vector3) => void;
  updateTrafficLights: (dt: number) => void;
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

  // 1. Balanced Outdoor Lighting Rig (Warm Sun + Cool Sky Hemisphere + Subtle Fill)
  const hemiLight = new THREE.HemisphereLight(0x7db7f5, 0x2f3b26, 0.58);
  scene.add(hemiLight);

  const ambientLight = new THREE.AmbientLight(0xcbd5e1, 0.14);
  scene.add(ambientLight);

  const sunLight = new THREE.DirectionalLight(0xfff3e0, 1.45);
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
    uZenithColor: { value: new THREE.Color(0x1e40af) },
    uHorizonColor: { value: new THREE.Color(0x7cb3ea) },
    uSunDir: { value: new THREE.Vector3(0.5, 0.7, 0.3).normalize() },
    uSunColor: { value: new THREE.Color(0xfff3e0) },
    uSunGlow: { value: 0.78 },
    uCloudAlpha: { value: 0.68 },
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
  const cRock = new THREE.Color(0x525d6d);
  const cAsphalt = new THREE.Color(0x282b32);
  const cWet = new THREE.Color(0x141920);
  const cGravel = new THREE.Color(0x6b655d);
  const cDirt = new THREE.Color(0x61442c);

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
      roughness: 0.38,
      metalness: 0.1,
      clearcoat: 0.64,
      clearcoatRoughness: 0.1,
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
        roughness: 0.72,
        metalness: 0.05,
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

  // Main Center Arterials & Inner Downtown Grid Streets (all connecting cleanly to City Ring ±142m)
  addFlatRoadStrip(0, 0, 11.4, 304, 0, 26);
  addFlatRoadStrip(0, 0, 11.4, 304, Math.PI / 2, 26);
  addFlatRoadStrip(-60, 0, 10.6, 294, 0, 25);
  addFlatRoadStrip(60, 0, 10.6, 294, 0, 25);
  addFlatRoadStrip(0, -60, 10.6, 294, Math.PI / 2, 25);
  addFlatRoadStrip(0, 60, 10.6, 294, Math.PI / 2, 25);

  // City Perimeter Ring Boulevard (±142m) linking all grid avenues, West Complex & SE Residential together
  addFlatRoadStrip(-142, 0, 10.6, 296, 0, 25);
  addFlatRoadStrip(142, 0, 10.6, 296, 0, 25);
  addFlatRoadStrip(0, -142, 10.6, 296, Math.PI / 2, 25);
  addFlatRoadStrip(0, 142, 10.6, 296, Math.PI / 2, 25);

  // Intersection Asphalt Patches + Zebra Crosswalks
  const interGeo = track(new THREE.PlaneGeometry(12.2, 12.2));
  const crosswalkTex = track(createCrosswalkTexture(maxAnisotropy));
  const crosswalkMat = track(
    new THREE.MeshStandardMaterial({
      map: crosswalkTex,
      transparent: true,
      roughness: 0.72,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
    })
  );
  const crosswalkGeo = track(new THREE.PlaneGeometry(8.6, 2.4));

  for (const ix of [-142, -60, 0, 60, 142]) {
    for (const iz of [-142, -60, 0, 60, 142]) {
      const patch = new THREE.Mesh(interGeo, asphaltPlainMat);
      patch.rotation.x = -Math.PI / 2;
      patch.position.set(ix, 0.036, iz);
      patch.receiveShadow = true;
      scene.add(patch);

      const isDowntown = Math.abs(ix) <= 60 && Math.abs(iz) <= 60;
      const isMainRingCross =
        (ix === 0 && Math.abs(iz) === 142) || (iz === 0 && Math.abs(ix) === 142);

      if (isDowntown || isMainRingCross) {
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
  }

  // Residential Suburban Streets (SE quadrant — both ends connect flush to x=60/142 & z=-60/-142)
  addFlatRoadStrip(108, -101, 8.6, 86, 0, 8);
  addFlatRoadStrip(76, -101, 8.6, 86, 0, 8);
  addFlatRoadStrip(101, -108, 8.6, 86, Math.PI / 2, 8);
  addFlatRoadStrip(101, -76, 8.6, 86, Math.PI / 2, 8);
  for (const [rx, rz] of [
    [76, -60],
    [108, -60],
    [76, -142],
    [108, -142],
    [60, -76],
    [60, -108],
    [142, -76],
    [142, -108],
    [76, -76],
    [108, -76],
    [76, -108],
    [108, -108],
  ]) {
    const rPatch = new THREE.Mesh(interGeo, asphaltPlainMat);
    rPatch.rotation.x = -Math.PI / 2;
    rPatch.position.set(rx, 0.036, rz);
    rPatch.receiveShadow = true;
    scene.add(rPatch);
  }

  // West Parking Lot + Wet Skidpad Zone + Driveway Connectors to x=-60 and x=-142
  const parkingLot = new THREE.Mesh(track(new THREE.PlaneGeometry(66, 92)), asphaltPlainMat);
  parkingLot.rotation.x = -Math.PI / 2;
  parkingLot.position.set(-103, 0.025, 62);
  parkingLot.receiveShadow = true;
  scene.add(parkingLot);

  const drivewayGeo = track(new THREE.PlaneGeometry(18, 13));
  for (const [dx, dz] of [
    [-67, 36],
    [-67, 84],
    [-139, 36],
    [-139, 84],
  ]) {
    const dw = new THREE.Mesh(drivewayGeo, asphaltPlainMat);
    dw.rotation.x = -Math.PI / 2;
    dw.position.set(dx, 0.032, dz);
    dw.receiveShadow = true;
    scene.add(dw);
  }

  const wetSkidpad = new THREE.Mesh(track(new THREE.PlaneGeometry(54, 42)), wetAsphaltMat);
  wetSkidpad.rotation.x = -Math.PI / 2;
  wetSkidpad.position.set(-104, 0.038, 84);
  wetSkidpad.receiveShadow = true;
  scene.add(wetSkidpad);

  // White Parking Bay Markings (placed in clear South-West Parking Zone z=23..28, West of Apex Mart)
  const stripeMat = track(new THREE.MeshBasicMaterial({ color: 0xcbd5e1 }));
  const bayGeo = track(new THREE.PlaneGeometry(0.18, 5.0));
  for (let px = -132; px <= -104; px += 4.2) {
    const bay = new THREE.Mesh(bayGeo, stripeMat);
    bay.rotation.x = -Math.PI / 2;
    bay.position.set(px, 0.042, 25.5);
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
  for (let s = 0; s <= 14; s++) {
    const t = 140 + (s / 14) * 84;
    connN.push(new THREE.Vector2(0, t));
    connS.push(new THREE.Vector2(0, -t));
    connE.push(new THREE.Vector2(t, 0));
    connW.push(new THREE.Vector2(-t, 0));
  }
  buildTerrainRoadStrip(connN, 11.4, hwMat, false);
  buildTerrainRoadStrip(connS, 11.4, hwMat, false);
  buildTerrainRoadStrip(connE, 11.4, hwMat, false);
  buildTerrainRoadStrip(connW, 11.4, hwMat, false);

  // Flush asphalt junction aprons where arterial roads meet the Outer Highway
  const hwApronGeo = track(new THREE.PlaneGeometry(14.5, 14.5));
  for (const [ax, az] of [
    [0, 222],
    [0, -222],
    [222, 0],
    [-222, 0],
  ]) {
    const ap = new THREE.Mesh(hwApronGeo, asphaltPlainMat);
    ap.rotation.x = -Math.PI / 2;
    ap.position.set(ax, getTerrainHeight(ax, az) + 0.062, az);
    ap.receiveShadow = true;
    scene.add(ap);
  }

  // Countryside Gravel Loop (NW sector — leaves highway and reconnects cleanly back onto highway)
  const gravelCurve = new THREE.SplineCurve(
    GRAVEL_TRAIL_POINTS.map(([x, z]) => new THREE.Vector2(x, z))
  );
  const gravelPoints = gravelCurve.getPoints(54);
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
  buildTerrainRoadStrip(gravelPoints, 10.6, gravelMat, false);

  // Mountain Dirt Hill-Climb Loop (SE/NE sector — leaves highway and reconnects cleanly back onto highway)
  const dirtCurve = new THREE.SplineCurve(
    DIRT_TRAIL_POINTS.map(([x, z]) => new THREE.Vector2(x, z))
  );
  const dirtPoints = dirtCurve.getPoints(54);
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
  buildTerrainRoadStrip(dirtPoints, 10.6, dirtMat, false);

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

  // Detailed Multi-Part Service & Refuel Station ("APEX FUEL & MART") at West Complex (-82, 36)
  const stationGroup = new THREE.Group();
  scene.add(stationGroup);

  const stationX = -82;
  const stationZ = 36;

  const concreteApronMat = track(
    new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.88, metalness: 0.04 })
  );
  const canopyDeckMat = track(
    new THREE.MeshStandardMaterial({ color: 0xd8dee6, roughness: 0.55, metalness: 0.18 })
  );
  const canopySoffitMat = track(
    new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.72, metalness: 0.25 })
  );
  const canopySignMat = track(
    new THREE.MeshStandardMaterial({
      map: track(createGasCanopySignTexture()),
      emissive: 0x38bdf8,
      emissiveMap: track(createGasCanopySignTexture()),
      emissiveIntensity: 0.35,
      roughness: 0.38,
    })
  );
  const canopyLedMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xf8fafc,
      emissive: 0xe0f2fe,
      emissiveIntensity: 1.35,
    })
  );
  const safetyYellowMat = track(
    new THREE.MeshStandardMaterial({ color: 0xd97706, roughness: 0.42, metalness: 0.2 })
  );
  const pumpBodyMat = track(
    new THREE.MeshStandardMaterial({ color: 0xb91c1c, roughness: 0.38, metalness: 0.28 })
  );
  const pumpFaceMat = track(
    new THREE.MeshStandardMaterial({
      map: track(createFuelPumpFaceTexture()),
      emissive: 0x38bdf8,
      emissiveMap: track(createFuelPumpFaceTexture()),
      emissiveIntensity: 0.22,
      roughness: 0.32,
    })
  );
  const hoseMat = track(
    new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.82, metalness: 0.08 })
  );
  const stainlessMat = track(
    new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.22, metalness: 0.85 })
  );

  // Concrete Forecourt Slab + Approach Apron Markings
  const forecourt = new THREE.Mesh(
    track(new THREE.BoxGeometry(27, 0.04, 28)),
    concreteApronMat
  );
  forecourt.position.set(-85.5, 0.024, stationZ);
  forecourt.receiveShadow = true;
  stationGroup.add(forecourt);

  // Yellow forecourt lane divider lines
  const laneStripeGeo = track(new THREE.PlaneGeometry(8.5, 0.16));
  for (const lz of [stationZ - 8.2, stationZ, stationZ + 8.2]) {
    const ls = new THREE.Mesh(laneStripeGeo, safetyYellowMat);
    ls.rotation.x = -Math.PI / 2;
    ls.position.set(stationX, 0.048, lz);
    stationGroup.add(ls);
  }

  // Architectural Canopy Roof (Stepped Fascia + Ribbed Dark Soffit + Signage Banners)
  const canopyW = 11.6;
  const canopyD = 18.4;
  const canopySoffit = new THREE.Mesh(
    track(new THREE.BoxGeometry(canopyW, 0.32, canopyD)),
    canopySoffitMat
  );
  canopySoffit.position.set(stationX, 4.75, stationZ);
  canopySoffit.castShadow = !isSoftwareGl;
  stationGroup.add(canopySoffit);

  const canopyUpper = new THREE.Mesh(
    track(new THREE.BoxGeometry(canopyW + 0.35, 0.65, canopyD + 0.35)),
    canopyDeckMat
  );
  canopyUpper.position.set(stationX, 5.18, stationZ);
  canopyUpper.castShadow = !isSoftwareGl;
  stationGroup.add(canopyUpper);

  // Branded fascia banners on East, North, and South canopy edges
  const signNSGeo = track(new THREE.PlaneGeometry(canopyW + 0.32, 0.62));
  const signEWGeo = track(new THREE.PlaneGeometry(canopyD + 0.32, 0.62));

  const fasciaEast = new THREE.Mesh(signEWGeo, canopySignMat);
  fasciaEast.position.set(stationX + (canopyW + 0.36) * 0.5, 5.18, stationZ);
  fasciaEast.rotation.y = Math.PI / 2;
  stationGroup.add(fasciaEast);

  const fasciaWest = new THREE.Mesh(signEWGeo, canopySignMat);
  fasciaWest.position.set(stationX - (canopyW + 0.36) * 0.5, 5.18, stationZ);
  fasciaWest.rotation.y = -Math.PI / 2;
  stationGroup.add(fasciaWest);

  const fasciaNorth = new THREE.Mesh(signNSGeo, canopySignMat);
  fasciaNorth.position.set(stationX, 5.18, stationZ + (canopyD + 0.36) * 0.5);
  stationGroup.add(fasciaNorth);

  const fasciaSouth = new THREE.Mesh(signNSGeo, canopySignMat);
  fasciaSouth.position.set(stationX, 5.18, stationZ - (canopyD + 0.36) * 0.5);
  fasciaSouth.rotation.y = Math.PI;
  stationGroup.add(fasciaSouth);

  // 6 Recessed LED Canopy Soffit Light Panels
  const ledPanelGeo = track(new THREE.PlaneGeometry(1.6, 1.0));
  for (const lx of [stationX - 2.4, stationX + 2.4]) {
    for (const lz of [stationZ - 5.2, stationZ, stationZ + 5.2]) {
      const led = new THREE.Mesh(ledPanelGeo, canopyLedMat);
      led.rotation.x = Math.PI / 2;
      led.position.set(lx, 4.58, lz);
      stationGroup.add(led);
    }
  }

  // 4 Structural Columns with Concrete + Yellow Bumper Boots
  for (const [px, pz] of [
    [stationX - 3.6, stationZ - 6.8],
    [stationX + 3.6, stationZ - 6.8],
    [stationX - 3.6, stationZ + 6.8],
    [stationX + 3.6, stationZ + 6.8],
  ]) {
    const boot = new THREE.Mesh(track(new THREE.CylinderGeometry(0.32, 0.36, 0.95, 12)), safetyYellowMat);
    boot.position.set(px, 0.48, pz);
    boot.castShadow = !isSoftwareGl;
    stationGroup.add(boot);

    const colMesh = new THREE.Mesh(track(new THREE.BoxGeometry(0.42, 4.65, 0.42)), canopyDeckMat);
    colMesh.position.set(px, 2.38, pz);
    colMesh.castShadow = !isSoftwareGl;
    stationGroup.add(colMesh);
    physics.addStaticCylinderCollider(px, 2.3, pz, 2.3, 0.35);
  }

  // Fuel Hose Curve shared across pumps
  const hoseCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.44, 1.38, 0.16),
    new THREE.Vector3(0.62, 1.05, 0.24),
    new THREE.Vector3(0.58, 0.62, 0.18),
    new THREE.Vector3(0.45, 0.95, 0.04),
  ]);
  const hoseGeo = track(new THREE.TubeGeometry(hoseCurve, 12, 0.028, 6, false));
  const bollardGeo = track(new THREE.CylinderGeometry(0.09, 0.1, 0.95, 10));

  // 2 Raised Pump Islands with Yellow Curbs, Safety Bollards & Dual Fuel Dispensers
  for (const islandZ of [stationZ - 4.4, stationZ + 4.4]) {
    const curbBase = new THREE.Mesh(
      track(new THREE.BoxGeometry(2.1, 0.18, 4.8)),
      concreteApronMat
    );
    curbBase.position.set(stationX, 0.11, islandZ);
    curbBase.receiveShadow = true;
    stationGroup.add(curbBase);

    const curbRim = new THREE.Mesh(
      track(new THREE.BoxGeometry(2.16, 0.08, 4.86)),
      safetyYellowMat
    );
    curbRim.position.set(stationX, 0.08, islandZ);
    stationGroup.add(curbRim);

    // End crash bollards
    for (const bz of [islandZ - 2.05, islandZ + 2.05]) {
      for (const bx of [stationX - 0.72, stationX + 0.72]) {
        const bol = new THREE.Mesh(bollardGeo, safetyYellowMat);
        bol.position.set(bx, 0.65, bz);
        bol.castShadow = !isSoftwareGl;
        stationGroup.add(bol);
      }
    }

    // 2 Detailed Fuel Dispensers per Island
    for (const pz of [islandZ - 1.05, islandZ + 1.05]) {
      const dispenser = new THREE.Group();
      dispenser.position.set(stationX, 0.2, pz);

      const lowerCab = new THREE.Mesh(
        track(new THREE.BoxGeometry(0.86, 0.96, 0.56)),
        stainlessMat
      );
      lowerCab.position.y = 0.48;
      lowerCab.castShadow = !isSoftwareGl;
      dispenser.add(lowerCab);

      const framePillarL = new THREE.Mesh(
        track(new THREE.BoxGeometry(0.1, 1.55, 0.52)),
        pumpBodyMat
      );
      framePillarL.position.set(-0.42, 0.92, 0);
      dispenser.add(framePillarL);

      const framePillarR = new THREE.Mesh(
        track(new THREE.BoxGeometry(0.1, 1.55, 0.52)),
        pumpBodyMat
      );
      framePillarR.position.set(0.42, 0.92, 0);
      dispenser.add(framePillarR);

      const headUnit = new THREE.Mesh(
        track(new THREE.BoxGeometry(0.84, 0.72, 0.48)),
        podiumMat
      );
      headUnit.position.y = 1.32;
      dispenser.add(headUnit);

      const valance = new THREE.Mesh(
        track(new THREE.BoxGeometry(0.96, 0.22, 0.56)),
        pumpBodyMat
      );
      valance.position.y = 1.76;
      dispenser.add(valance);

      // Front & Back Digital LCD Faceplates
      const faceGeo = track(new THREE.PlaneGeometry(0.68, 0.66));
      for (const side of [-1, 1]) {
        const face = new THREE.Mesh(faceGeo, pumpFaceMat);
        face.position.set(0, 1.3, side * 0.246);
        if (side < 0) face.rotation.y = Math.PI;
        dispenser.add(face);
      }

      // Rubber fuel hoses & steel nozzles on both sides
      for (const sx of [-1, 1]) {
        const hose = new THREE.Mesh(hoseGeo, hoseMat);
        hose.scale.x = sx;
        dispenser.add(hose);

        const nozzle = new THREE.Mesh(
          track(new THREE.CylinderGeometry(0.025, 0.03, 0.18, 8)),
          stainlessMat
        );
        nozzle.position.set(sx * 0.46, 1.0, 0.04);
        nozzle.rotation.z = sx * 0.35;
        dispenser.add(nozzle);
      }

      stationGroup.add(dispenser);
    }

    // Trash / Washer Service Bin in center of island
    const bin = new THREE.Mesh(track(new THREE.BoxGeometry(0.5, 0.78, 0.42)), podiumMat);
    bin.position.set(stationX, 0.59, islandZ);
    stationGroup.add(bin);

    physics.addStaticBoxCollider(stationX, 0.95, islandZ, 1.08, 0.95, 2.45);
  }

  // Convenience Store ("APEX MART") immediately West of Canopy (-95.5, 36)
  const storeX = -95.5;
  const storeZ = stationZ;
  const storePlinth = new THREE.Mesh(
    track(new THREE.BoxGeometry(8.8, 0.2, 16.8)),
    concreteApronMat
  );
  storePlinth.position.set(storeX, 0.1, storeZ);
  storePlinth.receiveShadow = true;
  stationGroup.add(storePlinth);

  const storeBody = new THREE.Mesh(
    track(new THREE.BoxGeometry(8.0, 4.4, 16.0)),
    podiumMat
  );
  storeBody.position.set(storeX, 2.35, storeZ);
  storeBody.castShadow = !isSoftwareGl;
  storeBody.receiveShadow = true;
  stationGroup.add(storeBody);

  const storeFrontMat = track(
    new THREE.MeshStandardMaterial({
      map: track(createStorefrontTexture()),
      emissive: 0xfde68a,
      emissiveMap: track(createStorefrontTexture()),
      emissiveIntensity: 0.25,
      roughness: 0.35,
    })
  );
  const storeFront = new THREE.Mesh(
    track(new THREE.PlaneGeometry(15.6, 3.8)),
    storeFrontMat
  );
  storeFront.position.set(storeX + 4.02, 2.25, storeZ);
  storeFront.rotation.y = Math.PI / 2;
  stationGroup.add(storeFront);

  // Storefront Entrance Awning + Roof Parapet & HVAC Units
  const storeAwning = new THREE.Mesh(
    track(new THREE.BoxGeometry(2.1, 0.18, 15.8)),
    canopySignMat
  );
  storeAwning.position.set(storeX + 4.95, 3.65, storeZ);
  storeAwning.castShadow = !isSoftwareGl;
  stationGroup.add(storeAwning);

  const storeParapet = new THREE.Mesh(
    track(new THREE.BoxGeometry(8.3, 0.45, 16.3)),
    canopyDeckMat
  );
  storeParapet.position.set(storeX, 4.75, storeZ);
  stationGroup.add(storeParapet);

  for (const hz of [storeZ - 4.2, storeZ + 3.8]) {
    const hvac = new THREE.Mesh(
      track(new THREE.BoxGeometry(1.9, 0.85, 2.1)),
      stainlessMat
    );
    hvac.position.set(storeX - 0.8, 5.15, hz);
    stationGroup.add(hvac);
  }

  // Outdoor Ice Chest + Air/Water Service Kiosk outside store entrance
  const iceChest = new THREE.Mesh(
    track(new THREE.BoxGeometry(0.95, 1.1, 1.85)),
    canopyDeckMat
  );
  iceChest.position.set(storeX + 4.45, 0.72, storeZ - 5.2);
  stationGroup.add(iceChest);

  const airKiosk = new THREE.Mesh(
    track(new THREE.BoxGeometry(0.55, 1.35, 0.55)),
    safetyYellowMat
  );
  airKiosk.position.set(storeX + 4.5, 0.84, storeZ + 5.6);
  stationGroup.add(airKiosk);

  physics.addStaticBoxCollider(storeX, 2.35, storeZ, 4.15, 2.35, 8.15);

  // Tall Roadside Price Pylon Monument at (-69.5, 24.5)
  const pylonX = -69.5;
  const pylonZ = 24.5;
  const pylonMat = track(
    new THREE.MeshStandardMaterial({
      map: track(createPricePylonTexture()),
      emissive: 0x38bdf8,
      emissiveMap: track(createPricePylonTexture()),
      emissiveIntensity: 0.35,
      roughness: 0.35,
    })
  );
  for (const pzOff of [-0.68, 0.68]) {
    const leg = new THREE.Mesh(
      track(new THREE.CylinderGeometry(0.11, 0.13, 6.4, 8)),
      stainlessMat
    );
    leg.position.set(pylonX, 3.2, pylonZ + pzOff);
    leg.castShadow = !isSoftwareGl;
    stationGroup.add(leg);
  }
  const pylonBox = new THREE.Mesh(
    track(new THREE.BoxGeometry(0.46, 3.6, 1.9)),
    podiumMat
  );
  pylonBox.position.set(pylonX, 4.6, pylonZ);
  pylonBox.castShadow = !isSoftwareGl;
  stationGroup.add(pylonBox);

  const pylonFaceGeo = track(new THREE.PlaneGeometry(1.75, 3.4));
  for (const dir of [-1, 1]) {
    const pf = new THREE.Mesh(pylonFaceGeo, pylonMat);
    pf.position.set(pylonX + dir * 0.24, 4.6, pylonZ);
    pf.rotation.y = dir > 0 ? Math.PI / 2 : -Math.PI / 2;
    stationGroup.add(pf);
  }
  physics.addStaticBoxCollider(pylonX, 3.2, pylonZ, 0.35, 3.2, 1.0);

  // Subtle warm Canopy Downlight for Dusk/Night
  let stationCanopyLight: THREE.PointLight | null = null;
  if (!isSoftwareGl) {
    stationCanopyLight = new THREE.PointLight(0xfef3c7, 0, 26, 1.5);
    stationCanopyLight.position.set(stationX, 4.3, stationZ);
    scene.add(stationCanopyLight);
  }

  // Residential Suburban Houses (SE neighborhood)
  const houseWalls = [
    track(new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.88 })),
    track(new THREE.MeshStandardMaterial({ color: 0xe7d9b4, roughness: 0.88 })),
    track(new THREE.MeshStandardMaterial({ color: 0xb8b5b0, roughness: 0.9 })),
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
    [158, -92, 1],
    [158, -124, 2],
  ];
  houseLocations.forEach(([x, z, c]) => addHouse(x, z, c));

  // Parking Lot Concrete Wheel Stops centered in every South-West parking bay (z=22.9)
  const curbMat = track(new THREE.MeshStandardMaterial({ color: 0x7c8594, roughness: 0.92 }));
  for (const px of [-129.9, -125.7, -121.5, -117.3, -113.1, -108.9]) {
    const curb = new THREE.Mesh(track(new THREE.BoxGeometry(2.4, 0.22, 0.32)), curbMat);
    curb.position.set(px, 0.11, 22.9);
    curb.castShadow = true;
    scene.add(curb);
    physics.addStaticBoxCollider(px, 0.11, 22.9, 1.2, 0.11, 0.16);
  }

  // 5. Traffic Signs, Animated 3-Aspect Traffic Lights across City Intersections & Streetlights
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

  // Animated 3-Aspect Traffic Light Rig at all 9 Downtown + 4 Ring Arterial Intersections
  const makeSignalMats = () => ({
    red: track(new THREE.MeshStandardMaterial({ color: 0x450a0a, emissive: 0xef4444, emissiveIntensity: 0.08 })),
    amber: track(new THREE.MeshStandardMaterial({ color: 0x451a03, emissive: 0xf59e0b, emissiveIntensity: 0.08 })),
    green: track(new THREE.MeshStandardMaterial({ color: 0x052e16, emissive: 0x10b981, emissiveIntensity: 0.08 })),
  });

  // Two staggered phase groups so downtown corridors have realistic signal timing
  const signalGroups = [
    { ns: makeSignalMats(), ew: makeSignalMats() },
    { ns: makeSignalMats(), ew: makeSignalMats() },
  ];

  const signalHousingMat = track(
    new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.65, metalness: 0.35 })
  );
  const signalBackplateMat = track(
    new THREE.MeshStandardMaterial({ color: 0xd97706, roughness: 0.5, metalness: 0.2 })
  );
  const tlPoleGeo = track(new THREE.CylinderGeometry(0.09, 0.13, 5.9, 8));
  const tlArmGeo = track(new THREE.BoxGeometry(0.14, 0.14, 4.2));
  const tlBackplateGeo = track(new THREE.BoxGeometry(0.56, 1.38, 0.06));
  const tlHousingGeo = track(new THREE.BoxGeometry(0.42, 1.24, 0.28));
  const tlVisorGeo = track(new THREE.CylinderGeometry(0.13, 0.13, 0.14, 10, 1, true, -Math.PI * 0.5, Math.PI));
  const tlLensGeo = track(new THREE.CircleGeometry(0.115, 12));

  const buildSignalHead = (mats: ReturnType<typeof makeSignalMats>, scale = 1): THREE.Group => {
    const head = new THREE.Group();
    const backplate = new THREE.Mesh(tlBackplateGeo, signalBackplateMat);
    backplate.position.z = -0.02;
    head.add(backplate);

    const housing = new THREE.Mesh(tlHousingGeo, signalHousingMat);
    housing.position.z = 0.12;
    head.add(housing);

    const aspects: [number, THREE.MeshStandardMaterial][] = [
      [0.37, mats.red],
      [0, mats.amber],
      [-0.37, mats.green],
    ];
    for (const [ly, mat] of aspects) {
      const lens = new THREE.Mesh(tlLensGeo, mat);
      lens.position.set(0, ly, 0.268);
      head.add(lens);

      const visor = new THREE.Mesh(tlVisorGeo, signalHousingMat);
      visor.rotation.x = Math.PI / 2;
      visor.rotation.z = Math.PI;
      visor.position.set(0, ly + 0.02, 0.31);
      head.add(visor);
    }
    head.scale.setScalar(scale);
    return head;
  };

  const trafficIntersections: [number, number][] = [
    [-60, -60],
    [0, -60],
    [60, -60],
    [-60, 0],
    [0, 0],
    [60, 0],
    [-60, 60],
    [0, 60],
    [60, 60],
    [0, 142],
    [0, -142],
    [142, 0],
    [-142, 0],
  ];

  for (const [ix, iz] of trafficIntersections) {
    const groupIdx = Math.abs(Math.round(ix / 60) + Math.round(iz / 60)) % 2;
    const grp = signalGroups[groupIdx];

    // 4 far-side approach posts for right-hand driving lanes:
    // rotY=Math.PI faces -Z (for +Z traffic), rotY=0 faces +Z (for -Z traffic),
    // rotY=-Math.PI/2 faces -X (for +X traffic), rotY=Math.PI/2 faces +X (for -X traffic).
    const corners: [number, number, number, 'ns' | 'ew'][] = [
      [ix - 6.8, iz + 6.8, Math.PI, 'ns'],
      [ix + 6.8, iz - 6.8, 0, 'ns'],
      [ix + 6.8, iz + 6.8, -Math.PI / 2, 'ew'],
      [ix - 6.8, iz - 6.8, Math.PI / 2, 'ew'],
    ];

    for (const [px, pz, rotY, axis] of corners) {
      const postRoot = new THREE.Group();
      postRoot.position.set(px, 0, pz);
      postRoot.rotation.y = rotY;

      const pole = new THREE.Mesh(tlPoleGeo, poleMat);
      pole.position.y = 2.95;
      pole.castShadow = !isSoftwareGl;
      postRoot.add(pole);

      // Cantilever arm sweeps right across oncoming right-hand lane
      const arm = new THREE.Mesh(tlArmGeo, poleMat);
      arm.rotation.y = Math.PI / 2;
      arm.position.set(1.9, 5.72, 0);
      postRoot.add(arm);

      const mats = axis === 'ns' ? grp.ns : grp.ew;

      // Overhead mast-arm 3-aspect head
      const mainHead = buildSignalHead(mats, 1.0);
      mainHead.position.set(3.4, 5.15, 0);
      postRoot.add(mainHead);

      // Secondary lower post-mounted head for cockpit / close-stop visibility
      const lowHead = buildSignalHead(mats, 0.72);
      lowHead.position.set(0, 3.0, 0.16);
      postRoot.add(lowHead);

      scene.add(postRoot);
      physics.addStaticCylinderCollider(px, 2.5, pz, 2.5, 0.16);
    }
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

  // 8. Multi-Archetype Detailed AI Traffic Fleet across Outer Highway & All City Streets
  const trafficGroup = new THREE.Group();
  scene.add(trafficGroup);
  const trafficCars: TrafficCar[] = [];
  const trafficColors = [
    0x1d4ed8,
    0xc2410c,
    0xcbd5e1,
    0x047857,
    0x334155,
    0x9f1239,
    0x0f766e,
    0x4338ca,
    0x78350f,
    0x1e293b,
    0xb45309,
    0x15803d,
  ];

  // Helper for wheel-arch silhouette cutouts at z = ±1.32
  const addTrafficArchBottom = (
    shape: THREE.Shape,
    rearBottomZ: number,
    bottomY: number,
    archY: number,
    archR: number,
    frontBottomZ: number
  ) => {
    shape.lineTo(-1.32 - archR, bottomY);
    shape.lineTo(-1.32 - archR, archY);
    shape.absarc(-1.32, archY, archR, Math.PI, 0, true);
    shape.lineTo(-1.32 + archR, bottomY);
    shape.lineTo(1.32 - archR, bottomY);
    shape.lineTo(1.32 - archR, archY);
    shape.absarc(1.32, archY, archR, Math.PI, 0, true);
    shape.lineTo(1.32 + archR, bottomY);
    shape.lineTo(frontBottomZ, bottomY);
    void rearBottomZ;
  };

  // Archetype 0: Executive Sedan
  const sedanShape = new THREE.Shape();
  sedanShape.moveTo(2.16, 0.19);
  sedanShape.lineTo(2.20, 0.45);
  sedanShape.lineTo(1.98, 0.66);
  sedanShape.lineTo(1.32, 0.81);
  sedanShape.lineTo(0.88, 0.80);
  sedanShape.lineTo(0.52, 1.24);
  sedanShape.lineTo(-0.98, 1.24);
  sedanShape.lineTo(-1.32, 0.83);
  sedanShape.lineTo(-1.76, 0.80);
  sedanShape.lineTo(-2.14, 0.72);
  sedanShape.lineTo(-2.16, 0.22);
  addTrafficArchBottom(sedanShape, -2.16, 0.19, 0.34, 0.43, 2.16);
  const sedanGeo = track(
    new THREE.ExtrudeGeometry(sedanShape, {
      depth: 1.66,
      bevelEnabled: true,
      bevelThickness: 0.055,
      bevelSize: 0.04,
      bevelSegments: 3,
    })
  );
  sedanGeo.rotateY(-Math.PI / 2);
  sedanGeo.translate(0.83, 0, 0);
  sedanGeo.computeVertexNormals();

  // Archetype 1: Urban SUV / Crossover
  const suvShape = new THREE.Shape();
  suvShape.moveTo(2.18, 0.24);
  suvShape.lineTo(2.22, 0.56);
  suvShape.lineTo(2.00, 0.82);
  suvShape.lineTo(1.32, 0.93);
  suvShape.lineTo(0.90, 0.95);
  suvShape.lineTo(0.56, 1.48);
  suvShape.lineTo(-1.66, 1.48);
  suvShape.lineTo(-2.14, 0.92);
  suvShape.lineTo(-2.18, 0.30);
  addTrafficArchBottom(suvShape, -2.18, 0.24, 0.38, 0.48, 2.18);
  const suvGeo = track(
    new THREE.ExtrudeGeometry(suvShape, {
      depth: 1.72,
      bevelEnabled: true,
      bevelThickness: 0.06,
      bevelSize: 0.045,
      bevelSegments: 3,
    })
  );
  suvGeo.rotateY(-Math.PI / 2);
  suvGeo.translate(0.86, 0, 0);
  suvGeo.computeVertexNormals();

  // Archetype 2: Fastback GT Coupe
  const coupeShape = new THREE.Shape();
  coupeShape.moveTo(2.22, 0.17);
  coupeShape.lineTo(2.25, 0.38);
  coupeShape.lineTo(2.04, 0.60);
  coupeShape.lineTo(1.32, 0.81);
  coupeShape.lineTo(0.88, 0.78);
  coupeShape.lineTo(0.42, 1.15);
  coupeShape.lineTo(-0.82, 1.15);
  coupeShape.lineTo(-1.32, 0.84);
  coupeShape.lineTo(-1.95, 0.78);
  coupeShape.lineTo(-2.20, 0.68);
  coupeShape.lineTo(-2.21, 0.22);
  addTrafficArchBottom(coupeShape, -2.21, 0.17, 0.34, 0.43, 2.22);
  const coupeGeo = track(
    new THREE.ExtrudeGeometry(coupeShape, {
      depth: 1.70,
      bevelEnabled: true,
      bevelThickness: 0.055,
      bevelSize: 0.04,
      bevelSegments: 3,
    })
  );
  coupeGeo.rotateY(-Math.PI / 2);
  coupeGeo.translate(0.85, 0, 0);
  coupeGeo.computeVertexNormals();

  const tGlassMat = track(
    new THREE.MeshPhysicalMaterial({
      color: 0x0b1220,
      roughness: 0.18,
      metalness: 0.1,
      clearcoat: 0.38,
      clearcoatRoughness: 0.22,
      envMapIntensity: 0.42,
    })
  );
  const tTrimMat = track(
    new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.78, metalness: 0.14 })
  );
  const tWellMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x0a0d12,
      roughness: 0.92,
      metalness: 0.08,
      side: THREE.DoubleSide,
    })
  );
  const tGrilleMat = track(
    new THREE.MeshStandardMaterial({
      map: track(createGrilleTexture(4)),
      color: 0xffffff,
      metalness: 0.3,
      roughness: 0.62,
    })
  );
  const tChromeMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xcbd5e1,
      metalness: 0.72,
      roughness: 0.34,
      envMapIntensity: 0.48,
    })
  );
  const tWheelMat = track(
    new THREE.MeshStandardMaterial({
      map: track(createTireTreadTexture(4)),
      color: 0xffffff,
      roughness: 0.88,
    })
  );
  const tRimMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xcbd5e1,
      metalness: 0.68,
      roughness: 0.36,
      envMapIntensity: 0.46,
    })
  );
  const tDiscMat = track(
    new THREE.MeshStandardMaterial({
      map: track(createBrakeRotorTexture(2)),
      color: 0xffffff,
      metalness: 0.62,
      roughness: 0.38,
      envMapIntensity: 0.45,
    })
  );
  const tHeadlightMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xfef9c3,
      emissive: 0xfef08a,
      emissiveIntensity: 0.7,
    })
  );
  const tDrlMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xf8fafc,
      emissive: 0xe0f2fe,
      emissiveIntensity: 0.75,
    })
  );
  const tTaillightMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xef4444,
      emissive: 0xef4444,
      emissiveIntensity: 1.05,
    })
  );

  const wGeoSedan = track(new THREE.CylinderGeometry(0.34, 0.34, 0.23, 20));
  wGeoSedan.rotateZ(Math.PI / 2);
  const wGeoSuv = track(new THREE.CylinderGeometry(0.38, 0.38, 0.25, 20));
  wGeoSuv.rotateZ(Math.PI / 2);

  const tSpokeGeo = track(new THREE.BoxGeometry(0.025, 0.22, 0.026));
  const tDiscGeo = track(new THREE.CircleGeometry(0.20, 16));
  tDiscGeo.rotateY(Math.PI / 2);
  const tHubGeo = track(new THREE.CylinderGeometry(0.055, 0.055, 0.05, 12));
  tHubGeo.rotateZ(Math.PI / 2);
  const tWellGeo = track(new THREE.CylinderGeometry(0.40, 0.40, 0.30, 18, 1, true, 0, Math.PI));
  tWellGeo.rotateZ(Math.PI / 2);
  const tWellGeoSuv = track(new THREE.CylinderGeometry(0.44, 0.44, 0.32, 18, 1, true, 0, Math.PI));
  tWellGeoSuv.rotateZ(Math.PI / 2);

  interface CityLoop {
    pts: [number, number][];
    cumDist: number[];
    totalLength: number;
  }

  const buildRightLaneLoop = (
    centerVerts: [number, number][],
    laneOffset: number,
    cornerRadius = 4.2
  ): CityLoop => {
    const n = centerVerts.length;
    const rawPts: [number, number][] = [];
    for (let i = 0; i < n; i++) {
      const prev = centerVerts[(i - 1 + n) % n];
      const curr = centerVerts[i];
      const next = centerVerts[(i + 1) % n];

      const inDx = curr[0] - prev[0];
      const inDz = curr[1] - prev[1];
      const inLen = Math.hypot(inDx, inDz) || 1;
      const inX = inDx / inLen;
      const inZ = inDz / inLen;

      const outDx = next[0] - curr[0];
      const outDz = next[1] - curr[1];
      const outLen = Math.hypot(outDx, outDz) || 1;
      const outX = outDx / outLen;
      const outZ = outDz / outLen;

      // Right-hand side of forward (dx, dz) in XZ is (-dz, dx)
      const rInX = -inZ;
      const rInZ = inX;
      const rOutX = -outZ;
      const rOutZ = outX;

      const cx = curr[0] + (rInX + rOutX) * laneOffset;
      const cz = curr[1] + (rInZ + rOutZ) * laneOffset;

      const cr = Math.min(cornerRadius, inLen * 0.32, outLen * 0.32);
      const sx = cx - inX * cr;
      const sz = cz - inZ * cr;
      const ex = cx + outX * cr;
      const ez = cz + outZ * cr;

      const steps = 5;
      for (let s = 0; s <= steps; s++) {
        const t = s / steps;
        const inv = 1 - t;
        const bx = inv * inv * sx + 2 * inv * t * cx + t * t * ex;
        const bz = inv * inv * sz + 2 * inv * t * cz + t * t * ez;
        rawPts.push([bx, bz]);
      }
    }

    const cumDist: number[] = [0];
    let total = 0;
    for (let i = 0; i < rawPts.length; i++) {
      const a = rawPts[i];
      const b = rawPts[(i + 1) % rawPts.length];
      total += Math.hypot(b[0] - a[0], b[1] - a[1]);
      cumDist.push(total);
    }
    return { pts: rawPts, cumDist, totalLength: total };
  };

  const cityLoops: CityLoop[] = [
    // 0: Outer City Ring Boulevard (CW)
    buildRightLaneLoop([[-142, -142], [-142, 142], [142, 142], [142, -142]], 2.65),
    // 1: Outer City Ring Boulevard (CCW)
    buildRightLaneLoop([[142, -142], [142, 142], [-142, 142], [-142, -142]], 2.65),
    // 2: Center North-South Boulevard + East Avenue (CW)
    buildRightLaneLoop([[0, -142], [0, 142], [60, 142], [60, -142]], 2.65),
    // 3: Center North-South Boulevard + East Avenue (CCW)
    buildRightLaneLoop([[60, -142], [60, 142], [0, 142], [0, -142]], 2.65),
    // 4: Center East-West Boulevard + South-West/North Avenue (CW)
    buildRightLaneLoop([[-142, 0], [142, 0], [142, 60], [-142, 60]], 2.65),
    // 5: Inner Downtown Core Square (CCW)
    buildRightLaneLoop([[-60, -60], [60, -60], [60, 60], [-60, 60]], 2.65),
    // 6: West Avenue + Center + SE Residential Loop
    buildRightLaneLoop(
      [[-60, -142], [-60, 0], [0, 0], [0, -60], [108, -60], [108, -108], [76, -108], [76, -142]],
      2.15
    ),
    // 7: East Downtown + SE Residential Neighborhood Loop
    buildRightLaneLoop(
      [[60, -60], [60, 60], [142, 60], [142, -142], [108, -142], [108, -76], [76, -76], [76, -60]],
      2.15
    ),
  ];

  // 5 Highway Cars + 11 City Cars distributed across all city loops (16 total)
  interface TrafficSpawnSpec {
    loopIndex: number; // -1 = outer highway
    laneOffset: number;
    initFrac: number;
    speedMs: number;
  }
  const trafficSpecs: TrafficSpawnSpec[] = [
    // Outer Highway (5 cars)
    { loopIndex: -1, laneOffset: -3.4, initFrac: 0.0, speedMs: 17.5 },
    { loopIndex: -1, laneOffset: -3.4, initFrac: 0.34, speedMs: 19.2 },
    { loopIndex: -1, laneOffset: -3.4, initFrac: 0.67, speedMs: 16.4 },
    { loopIndex: -1, laneOffset: 3.4, initFrac: 0.18, speedMs: 18.6 },
    { loopIndex: -1, laneOffset: 3.4, initFrac: 0.62, speedMs: 16.8 },
    // City Road Fleet (11 cars)
    { loopIndex: 0, laneOffset: 2.65, initFrac: 0.12, speedMs: 12.2 },
    { loopIndex: 0, laneOffset: 2.65, initFrac: 0.62, speedMs: 11.6 },
    { loopIndex: 1, laneOffset: 2.65, initFrac: 0.36, speedMs: 12.0 },
    { loopIndex: 2, laneOffset: 2.65, initFrac: 0.15, speedMs: 11.4 },
    { loopIndex: 2, laneOffset: 2.65, initFrac: 0.65, speedMs: 12.4 },
    { loopIndex: 3, laneOffset: 2.65, initFrac: 0.42, speedMs: 11.8 },
    { loopIndex: 4, laneOffset: 2.65, initFrac: 0.10, speedMs: 11.5 },
    { loopIndex: 4, laneOffset: 2.65, initFrac: 0.58, speedMs: 12.3 },
    { loopIndex: 5, laneOffset: 2.65, initFrac: 0.28, speedMs: 11.2 },
    { loopIndex: 6, laneOffset: 2.15, initFrac: 0.22, speedMs: 10.6 },
    { loopIndex: 7, laneOffset: 2.15, initFrac: 0.50, speedMs: 10.8 },
  ];

  for (let i = 0; i < trafficSpecs.length; i++) {
    const spec = trafficSpecs[i];
    const archetype = i % 3; // 0: Sedan, 1: SUV, 2: Fastback Coupe
    const isSuv = archetype === 1;
    const isCoupe = archetype === 2;
    const cg = new THREE.Group();

    const carMat = track(
      new THREE.MeshPhysicalMaterial({
        color: trafficColors[i % trafficColors.length],
        metalness: 0.24,
        roughness: 0.44,
        clearcoat: 0.28,
        clearcoatRoughness: 0.28,
        envMapIntensity: 0.44,
      })
    );

    const hullGeo = archetype === 0 ? sedanGeo : isSuv ? suvGeo : coupeGeo;
    const hull = new THREE.Mesh(hullGeo, carMat);
    hull.castShadow = !isSoftwareGl;
    cg.add(hull);

    // Inner Dark Chassis Core behind wheels + Lower Rocker Skirt between axles
    const innerCore = new THREE.Mesh(
      track(new THREE.BoxGeometry(1.16, 0.48, 4.02)),
      tTrimMat
    );
    innerCore.position.set(0, isSuv ? 0.54 : 0.46, 0);
    cg.add(innerCore);

    const skirt = new THREE.Mesh(
      track(new THREE.BoxGeometry(isSuv ? 1.82 : 1.76, isSuv ? 0.12 : 0.07, 1.66)),
      tTrimMat
    );
    skirt.position.set(0, isSuv ? 0.26 : 0.19, 0);
    cg.add(skirt);

    // Wheel-Well Arch Liners
    for (const [wx, wz] of [
      [0.74, 1.32],
      [-0.74, 1.32],
      [0.74, -1.32],
      [-0.74, -1.32],
    ]) {
      const well = new THREE.Mesh(isSuv ? tWellGeoSuv : tWellGeo, tWellMat);
      well.position.set(wx, isSuv ? 0.38 : 0.34, wz);
      cg.add(well);
    }

    // Sloped Front Windshield, Rear Glass, Side Windows & B-Pillars
    const roofTop = isSuv ? 1.50 : isCoupe ? 1.18 : 1.27;
    const wsFront = new THREE.Mesh(
      track(new THREE.PlaneGeometry(1.44, isSuv ? 0.74 : 0.78)),
      tGlassMat
    );
    wsFront.position.set(0, isSuv ? 1.24 : 1.00, isSuv ? 0.85 : 0.80);
    wsFront.rotation.x = -Math.PI / 2 + (isSuv ? 0.74 : 0.62);
    cg.add(wsFront);

    const wsRear = new THREE.Mesh(
      track(new THREE.PlaneGeometry(1.42, isSuv ? 0.68 : 0.86)),
      tGlassMat
    );
    wsRear.position.set(0, isSuv ? 1.24 : 1.00, isSuv ? -1.91 : -1.38);
    wsRear.rotation.x = -Math.PI / 2 - (isSuv ? 0.92 : 0.54);
    cg.add(wsRear);

    for (const sx of [-1, 1]) {
      const sideGlass = new THREE.Mesh(
        track(new THREE.BoxGeometry(0.02, isSuv ? 0.38 : 0.30, isSuv ? 2.0 : 1.52)),
        tGlassMat
      );
      sideGlass.position.set(sx * (isSuv ? 0.89 : 0.86), roofTop - 0.24, isSuv ? -0.45 : -0.24);
      cg.add(sideGlass);

      // B-Pillar divider
      const bPil = new THREE.Mesh(
        track(new THREE.BoxGeometry(0.03, isSuv ? 0.42 : 0.34, 0.11)),
        tTrimMat
      );
      bPil.position.set(sx * (isSuv ? 0.895 : 0.865), roofTop - 0.24, -0.20);
      cg.add(bPil);

      // Side Wing Mirrors + Chrome Door Handles
      const mirror = new THREE.Mesh(track(new THREE.BoxGeometry(0.16, 0.08, 0.12)), carMat);
      mirror.position.set(sx * 0.96, isSuv ? 0.98 : 0.82, 0.56);
      cg.add(mirror);

      const handle = new THREE.Mesh(track(new THREE.BoxGeometry(0.025, 0.035, 0.16)), tChromeMat);
      handle.position.set(sx * 0.905, isSuv ? 0.80 : 0.66, -0.35);
      cg.add(handle);
    }

    // Roof Shark-Fin Antenna + SUV Roof Rails / Coupe Ducktail Spoiler
    const antenna = new THREE.Mesh(track(new THREE.BoxGeometry(0.03, 0.07, 0.16)), tTrimMat);
    antenna.position.set(0, roofTop + 0.05, isSuv ? -1.35 : -0.78);
    antenna.rotation.x = -0.3;
    cg.add(antenna);

    if (isSuv) {
      for (const rx of [-0.58, 0.58]) {
        const rail = new THREE.Mesh(track(new THREE.BoxGeometry(0.04, 0.045, 1.85)), tChromeMat);
        rail.position.set(rx, roofTop + 0.05, -0.58);
        cg.add(rail);
      }
    } else if (isCoupe) {
      const wing = new THREE.Mesh(track(new THREE.BoxGeometry(1.56, 0.035, 0.22)), tTrimMat);
      wing.position.set(0, 0.82, -2.14);
      wing.rotation.x = 0.12;
      cg.add(wing);
    }

    // Front Honeycomb Grille + License Plate + Rear Dual Exhausts
    const tGrille = new THREE.Mesh(
      track(new THREE.BoxGeometry(1.02, isSuv ? 0.28 : 0.18, 0.07)),
      tGrilleMat
    );
    tGrille.position.set(0, isSuv ? 0.54 : 0.38, 2.24);
    cg.add(tGrille);

    const tPlateTex = track(
      createLicensePlateTexture(
        `HD-${104 + i * 17}`,
        '#f8fafc',
        archetype === 2 ? '#dc2626' : '#0284c7'
      )
    );
    const tPlateMat = track(new THREE.MeshStandardMaterial({ map: tPlateTex, roughness: 0.4 }));
    const fPlate = new THREE.Mesh(track(new THREE.BoxGeometry(0.42, 0.10, 0.015)), tPlateMat);
    fPlate.position.set(0, isSuv ? 0.36 : 0.28, 2.28);
    cg.add(fPlate);
    const rPlate = new THREE.Mesh(track(new THREE.BoxGeometry(0.42, 0.10, 0.015)), tPlateMat);
    rPlate.position.set(0, isSuv ? 0.54 : 0.44, -2.23);
    rPlate.rotation.y = Math.PI;
    cg.add(rPlate);

    for (const ex of [-0.52, 0.52]) {
      const pipe = new THREE.Mesh(
        track(new THREE.CylinderGeometry(0.04, 0.044, 0.14, 10)),
        tChromeMat
      );
      pipe.rotation.x = Math.PI / 2;
      pipe.position.set(ex, isSuv ? 0.26 : 0.21, -2.23);
      cg.add(pipe);
    }

    // Multi-Element Headlights, DRLs & Taillights
    for (const sx of [-0.62, 0.62]) {
      const hlBox = new THREE.Mesh(track(new THREE.BoxGeometry(0.32, 0.11, 0.07)), tTrimMat);
      hlBox.position.set(sx, isSuv ? 0.66 : 0.50, 2.22);
      cg.add(hlBox);

      const hl = new THREE.Mesh(track(new THREE.BoxGeometry(0.26, 0.07, 0.08)), tHeadlightMat);
      hl.position.set(sx, isSuv ? 0.67 : 0.51, 2.23);
      cg.add(hl);

      const drl = new THREE.Mesh(track(new THREE.BoxGeometry(0.30, 0.018, 0.085)), tDrlMat);
      drl.position.set(sx, isSuv ? 0.61 : 0.46, 2.235);
      cg.add(drl);

      const tl = new THREE.Mesh(track(new THREE.BoxGeometry(0.36, 0.08, 0.065)), tTaillightMat);
      tl.position.set(sx, isSuv ? 0.76 : 0.58, -2.21);
      cg.add(tl);
    }

    // Spinning 5-Spoke Alloy Wheels + Cross-Drilled Brake Discs
    const carWheels: THREE.Mesh[] = [];
    const wheelY = isSuv ? 0.38 : 0.34;
    for (const [wx, wz] of [
      [0.88, 1.32],
      [-0.88, 1.32],
      [0.88, -1.32],
      [-0.88, -1.32],
    ]) {
      const isLeft = wx > 0;
      const outer = isLeft ? 1 : -1;
      const wm = new THREE.Mesh(isSuv ? wGeoSuv : wGeoSedan, tWheelMat);
      wm.position.set(wx, wheelY, wz);

      const disc = new THREE.Mesh(tDiscGeo, tDiscMat);
      disc.position.x = outer * (isSuv ? 0.128 : 0.118);
      if (!isLeft) disc.rotation.y = Math.PI;
      wm.add(disc);

      for (let s = 0; s < 5; s++) {
        const spoke = new THREE.Mesh(tSpokeGeo, tRimMat);
        const a = (s / 5) * Math.PI * 2;
        spoke.position.set(outer * (isSuv ? 0.140 : 0.130), Math.cos(a) * 0.11, Math.sin(a) * 0.11);
        spoke.rotation.x = a;
        wm.add(spoke);
      }

      const hub = new THREE.Mesh(tHubGeo, tTrimMat);
      hub.position.x = outer * (isSuv ? 0.130 : 0.120);
      wm.add(hub);

      cg.add(wm);
      carWheels.push(wm);
    }

    trafficGroup.add(cg);
    const massKg = isSuv ? 1280 : isCoupe ? 1050 : 1150;
    const halfH = isSuv ? 0.58 : 0.50;
    const { body, collider } = physics.createDynamicTrafficBody(0, -50, 0, massKg, halfH);
    const loopLen =
      spec.loopIndex >= 0 ? cityLoops[spec.loopIndex].totalLength : 1480;
    trafficCars.push({
      mesh: cg,
      body,
      collider,
      wheels: carWheels,
      progress: spec.initFrac,
      speedMs: spec.speedMs,
      currentSpeedMs: spec.speedMs,
      laneOffset: spec.laneOffset,
      loopIndex: spec.loopIndex,
      distMeters: spec.initFrac * loopLen,
      headingX: 0,
      headingZ: 1,
      wheelRadius: isSuv ? 0.38 : 0.34,
      stunTimer: 0,
      lastCmdVx: 0,
      lastCmdVz: 0,
      inLimbo: true,
    });
  }

  // Reusable colors for Day/Night sky interpolation
  const cDayZenith = new THREE.Color(0x1e40af);
  const cDayHorizon = new THREE.Color(0x7cb3ea);
  const cSunsetZenith = new THREE.Color(0x312e81);
  const cSunsetHorizon = new THREE.Color(0xd97706);
  const cNightZenith = new THREE.Color(0x030712);
  const cNightHorizon = new THREE.Color(0x0f172a);
  const cHorizon = new THREE.Color();
  const cZenith = new THREE.Color();
  const cSunWarm = new THREE.Color(0xfff3e0);
  const cSunGold = new THREE.Color(0xf59e0b);
  const cMoonCool = new THREE.Color(0x93c5fd);

  const fog = new THREE.FogExp2(0x7cb3ea, 0.0017);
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
      sunLight.intensity = 1.05 + t * 0.42;
      hemiLight.intensity = 0.42 + t * 0.22;
      ambientLight.intensity = 0.12 + t * 0.05;
      starMat.opacity = 0;
      lampBulbMat.emissiveIntensity = 0.08;
      tHeadlightMat.emissiveIntensity = 0.42;
      nightStreetLights.forEach((l) => (l.intensity = 0));
      if (stationCanopyLight) stationCanopyLight.intensity = 0.6;
      fog.density = 0.0017;
      skyUniforms.uSunColor.value.copy(cSunGold).lerp(cSunWarm, t);
      skyUniforms.uSunGlow.value = 0.65 + t * 0.13;
      skyUniforms.uCloudAlpha.value = 0.68;
    } else if (sunElev > -0.14) {
      const t = (sunElev + 0.14) / 0.32;
      cHorizon.copy(cNightHorizon).lerp(cSunsetHorizon, t);
      cZenith.copy(cNightZenith).lerp(cSunsetZenith, t);
      sunLight.color.copy(cMoonCool).lerp(cSunGold, t);
      sunLight.intensity = 0.36 + t * 0.69;
      hemiLight.intensity = 0.24 + t * 0.18;
      ambientLight.intensity = 0.12;
      starMat.opacity = (1 - t) * 0.7;
      lampBulbMat.emissiveIntensity = (1 - t) * 2.4;
      tHeadlightMat.emissiveIntensity = 0.9 + (1 - t) * 0.7;
      nightStreetLights.forEach((l) => (l.intensity = (1 - t) * 14));
      if (stationCanopyLight) stationCanopyLight.intensity = (1 - t) * 6.5;
      fog.density = 0.0023;
      skyUniforms.uSunColor.value.copy(cMoonCool).lerp(cSunGold, t);
      skyUniforms.uSunGlow.value = 0.3 + t * 0.5;
      skyUniforms.uCloudAlpha.value = 0.35 + t * 0.33;
    } else {
      cHorizon.copy(cNightHorizon);
      cZenith.copy(cNightZenith);
      sunLight.color.copy(cMoonCool);
      sunLight.intensity = 0.38;
      hemiLight.intensity = 0.24;
      ambientLight.intensity = 0.12;
      starMat.opacity = 0.92;
      lampBulbMat.emissiveIntensity = 2.8;
      tHeadlightMat.emissiveIntensity = 1.6;
      nightStreetLights.forEach((l) => (l.intensity = 14));
      if (stationCanopyLight) stationCanopyLight.intensity = 7.5;
      fog.density = 0.0029;
      skyUniforms.uSunColor.value.copy(cMoonCool);
      skyUniforms.uSunGlow.value = 0.2;
      skyUniforms.uCloudAlpha.value = 0.15;
    }

    skyUniforms.uHorizonColor.value.copy(cHorizon);
    skyUniforms.uZenithColor.value.copy(cZenith);
    (scene.background as THREE.Color).copy(cHorizon);
    fog.color.copy(cHorizon);
    skyDome.position.set(carPos.x, 0, carPos.z);
    stars.position.set(carPos.x, 0, carPos.z);
  };

  let signalPhaseTimer = 0;
  const signalGroupStates: { ns: 'green' | 'amber' | 'red'; ew: 'green' | 'amber' | 'red' }[] = [
    { ns: 'green', ew: 'red' },
    { ns: 'red', ew: 'green' },
  ];

  const setAspectState = (
    mats: (typeof signalGroups)[number]['ns'],
    state: 'green' | 'amber' | 'red'
  ) => {
    mats.green.emissiveIntensity = state === 'green' ? 2.4 : 0.06;
    mats.green.color.setHex(state === 'green' ? 0x10b981 : 0x052e16);
    mats.amber.emissiveIntensity = state === 'amber' ? 2.4 : 0.06;
    mats.amber.color.setHex(state === 'amber' ? 0xf59e0b : 0x451a03);
    mats.red.emissiveIntensity = state === 'red' ? 2.4 : 0.06;
    mats.red.color.setHex(state === 'red' ? 0xef4444 : 0x450a0a);
  };

  const updateTrafficLights = (dt: number) => {
    signalPhaseTimer = (signalPhaseTimer + dt) % 16;
    signalGroups.forEach((grp, idx) => {
      const localT = (signalPhaseTimer + idx * 8) % 16;
      let nsState: 'green' | 'amber' | 'red' = 'red';
      let ewState: 'green' | 'amber' | 'red' = 'red';
      if (localT < 6.0) {
        nsState = 'green';
      } else if (localT < 7.5) {
        nsState = 'amber';
      } else if (localT < 8.0) {
        // all-red clearance
      } else if (localT < 14.0) {
        ewState = 'green';
      } else if (localT < 15.5) {
        ewState = 'amber';
      }
      signalGroupStates[idx].ns = nsState;
      signalGroupStates[idx].ew = ewState;
      setAspectState(grp.ns, nsState);
      setAspectState(grp.ew, ewState);
    });
  };
  updateTrafficLights(0);

  const sampleHighway = (prog: number, laneOffset: number) => {
    const [x, z] = sampleHighwayCenterlinePoint(prog * Math.PI * 2, laneOffset);
    return { x, z };
  };

  const sampleCityLoop = (loop: CityLoop, distMeters: number) => {
    const d = ((distMeters % loop.totalLength) + loop.totalLength) % loop.totalLength;
    const pts = loop.pts;
    const cum = loop.cumDist;
    let segIdx = 0;
    for (let k = 0; k < pts.length; k++) {
      if (d <= cum[k + 1] || k === pts.length - 1) {
        segIdx = k;
        break;
      }
    }
    const a = pts[segIdx];
    const b = pts[(segIdx + 1) % pts.length];
    const segStart = cum[segIdx];
    const segLen = Math.max(0.0001, cum[segIdx + 1] - segStart);
    const t = Math.max(0, Math.min(1, (d - segStart) / segLen));
    const dx = (b[0] - a[0]) / segLen;
    const dz = (b[1] - a[1]) / segLen;
    return {
      x: a[0] + (b[0] - a[0]) * t,
      z: a[1] + (b[1] - a[1]) * t,
      dx,
      dz,
      yaw: Math.atan2(dx, dz),
    };
  };

  const normalizeAngle = (a: number) => {
    let ang = a;
    while (ang > Math.PI) ang -= Math.PI * 2;
    while (ang < -Math.PI) ang += Math.PI * 2;
    return ang;
  };

  const findNearestDistOnLoop = (loop: CityLoop, px: number, pz: number): number => {
    const pts = loop.pts;
    const cum = loop.cumDist;
    let bestDistSq = Infinity;
    let bestMeters = 0;
    for (let k = 0; k < pts.length; k++) {
      const a = pts[k];
      const b = pts[(k + 1) % pts.length];
      const abx = b[0] - a[0];
      const abz = b[1] - a[1];
      const lenSq = abx * abx + abz * abz;
      const t = lenSq > 1e-6 ? Math.max(0, Math.min(1, ((px - a[0]) * abx + (pz - a[1]) * abz) / lenSq)) : 0;
      const cx = a[0] + abx * t;
      const cz = a[1] + abz * t;
      const dSq = (px - cx) * (px - cx) + (pz - cz) * (pz - cz);
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        bestMeters = cum[k] + t * Math.sqrt(lenSq);
      }
    }
    return bestMeters;
  };

  const findNearestHighwayProgress = (px: number, pz: number, laneOffset: number): number => {
    const samples = 48;
    let bestProg = 0;
    let bestSq = Infinity;
    for (let k = 0; k < samples; k++) {
      const prog = k / samples;
      const pt = sampleHighway(prog, laneOffset);
      const dSq = (px - pt.x) * (px - pt.x) + (pz - pt.z) * (pz - pt.z);
      if (dSq < bestSq) {
        bestSq = dSq;
        bestProg = prog;
      }
    }
    const step = 1 / samples;
    for (let s = -4; s <= 4; s++) {
      const prog = (bestProg + s * step * 0.25 + 1) % 1;
      const pt = sampleHighway(prog, laneOffset);
      const dSq = (px - pt.x) * (px - pt.x) + (pz - pt.z) * (pz - pt.z);
      if (dSq < bestSq) {
        bestSq = dSq;
        bestProg = prog;
      }
    }
    return bestProg;
  };

  const placeCarOnRoute = (car: TrafficCar) => {
    let px = 0;
    let pz = 0;
    let yaw = 0;
    if (car.loopIndex >= 0) {
      const loop = cityLoops[car.loopIndex];
      const pNow = sampleCityLoop(loop, car.distMeters);
      px = pNow.x;
      pz = pNow.z;
      yaw = pNow.yaw;
      car.headingX = pNow.dx;
      car.headingZ = pNow.dz;
    } else {
      const dir = car.laneOffset < 0 ? 1 : -1;
      const pNow = sampleHighway(car.progress, car.laneOffset);
      const pAhead = sampleHighway((car.progress + dir * 0.004 + 1) % 1, car.laneOffset);
      px = pNow.x;
      pz = pNow.z;
      yaw = Math.atan2(pAhead.x - pNow.x, pAhead.z - pNow.z);
      car.headingX = Math.sin(yaw);
      car.headingZ = Math.cos(yaw);
    }
    const y = getTerrainHeight(px, pz) + 0.02;
    const halfY = yaw * 0.5;
    car.body.setGravityScale(1, true);
    car.body.setTranslation({ x: px, y, z: pz }, true);
    car.body.setRotation({ x: 0, y: Math.sin(halfY), z: 0, w: Math.cos(halfY) }, true);
    car.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    car.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    car.stunTimer = 0;
    car.lastCmdVx = 0;
    car.lastCmdVz = 0;
    car.inLimbo = false;
    car.mesh.position.set(px, y, pz);
    car.mesh.rotation.set(0, yaw, 0);
  };

  const updateTraffic = (dt: number, enabled: boolean, playerPos?: THREE.Vector3) => {
    trafficGroup.visible = enabled;
    const hwCircumference = 1480;

    for (let idx = 0; idx < trafficCars.length; idx++) {
      const car = trafficCars[idx];
      if (!enabled) {
        if (!car.inLimbo) {
          car.body.setGravityScale(0, true);
          car.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
          car.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
          car.body.setTranslation({ x: 0, y: -80, z: 0 }, true);
          car.inLimbo = true;
        }
        continue;
      }

      if (car.inLimbo || dt <= 0) {
        placeCarOnRoute(car);
        continue;
      }

      const p = car.body.translation();
      const r = car.body.rotation();
      const v = car.body.linvel();
      const curYaw = Math.atan2(2 * r.y * r.w, 1 - 2 * r.y * r.y);
      const curFwdX = Math.sin(curYaw);
      const curFwdZ = Math.cos(curYaw);
      const curRightX = -curFwdZ;
      const curRightZ = curFwdX;

      // Safety respawn if knocked out of world bounds
      const groundY = getTerrainHeight(p.x, p.z);
      if (
        p.y < groundY - 2.5 ||
        Math.abs(p.x) > HALF_WORLD - 6 ||
        Math.abs(p.z) > HALF_WORLD - 6
      ) {
        placeCarOnRoute(car);
        continue;
      }

      // Detect player bump/push or hard collision impulse so AI car yields and rolls dynamically
      const touchingPlayer = physics.isTouchingPlayerChassis(car.collider);
      const impactDv = Math.hypot(v.x - car.lastCmdVx, v.z - car.lastCmdVz);
      if (touchingPlayer) {
        car.stunTimer = Math.max(car.stunTimer, 1.55);
      } else if (impactDv > 1.25) {
        car.stunTimer = Math.max(car.stunTimer, 1.85);
      }

      const fwdSpeed = v.x * curFwdX + v.z * curFwdZ;

      if (car.stunTimer > 0) {
        car.stunTimer = Math.max(0, car.stunTimer - dt);
        car.lastCmdVx = v.x;
        car.lastCmdVz = v.z;
        car.currentSpeedMs = Math.max(0, fwdSpeed);
      } else {
        // Active AI route tracking & steering
        let routeX = p.x;
        let routeZ = p.z;
        let targetX = p.x;
        let targetZ = p.z;

        if (car.loopIndex >= 0) {
          const loop = cityLoops[car.loopIndex];
          let pRoute = sampleCityLoop(loop, car.distMeters);
          const distOff = Math.hypot(p.x - pRoute.x, p.z - pRoute.z);
          if (distOff > 7.5) {
            car.distMeters = findNearestDistOnLoop(loop, p.x, p.z);
            pRoute = sampleCityLoop(loop, car.distMeters);
          }
          routeX = pRoute.x;
          routeZ = pRoute.z;
          const pLook = sampleCityLoop(loop, car.distMeters + 7.2);
          targetX = pLook.x;
          targetZ = pLook.z;
        } else {
          const dir = car.laneOffset < 0 ? 1 : -1;
          let pRoute = sampleHighway(car.progress, car.laneOffset);
          const distOff = Math.hypot(p.x - pRoute.x, p.z - pRoute.z);
          if (distOff > 9.5) {
            car.progress = findNearestHighwayProgress(p.x, p.z, car.laneOffset);
            pRoute = sampleHighway(car.progress, car.laneOffset);
          }
          routeX = pRoute.x;
          routeZ = pRoute.z;
          const pLook = sampleHighway((car.progress + dir * (8.5 / hwCircumference) + 1) % 1, car.laneOffset);
          targetX = pLook.x;
          targetZ = pLook.z;
        }

        const desiredYaw = Math.atan2(targetX - p.x, targetZ - p.z);
        const yawErr = normalizeAngle(desiredYaw - curYaw);

        let targetSpeed = car.speedMs;
        if (Math.abs(yawErr) > 0.28) {
          targetSpeed = Math.min(targetSpeed, 7.2);
        }

        if (car.loopIndex >= 0) {
          // 1. Obey Intersection Traffic Lights along straight approaches
          const isAxisAligned = Math.abs(curFwdX) > 0.92 || Math.abs(curFwdZ) > 0.92;
          if (isAxisAligned) {
            const axis: 'ns' | 'ew' = Math.abs(curFwdZ) > 0.9 ? 'ns' : 'ew';
            for (let ti = 0; ti < trafficIntersections.length; ti++) {
              const [ix, iz] = trafficIntersections[ti];
              const vx = ix - p.x;
              const vz = iz - p.z;
              const ahead = vx * curFwdX + vz * curFwdZ;
              if (ahead < 7.6 || ahead > 24) continue;
              const lat = Math.abs(vx * -curFwdZ + vz * curFwdX);
              if (lat > 4.2) continue;

              const groupIdx = Math.abs(Math.round(ix / 60) + Math.round(iz / 60)) % 2;
              const state = signalGroupStates[groupIdx][axis];
              if (state !== 'green') {
                const gap = ahead - 10.6;
                targetSpeed =
                  gap <= 0 ? 0 : Math.min(targetSpeed, car.speedMs * Math.min(1, gap / 12));
              }
            }
          }

          // 2. Yield to other traffic vehicles ahead in lane
          for (let j = 0; j < trafficCars.length; j++) {
            if (j === idx) continue;
            const op = trafficCars[j].body.translation();
            const vx = op.x - p.x;
            const vz = op.z - p.z;
            const ahead = vx * curFwdX + vz * curFwdZ;
            if (ahead <= 0 || ahead > 13.5) continue;
            const lat = Math.abs(vx * -curFwdZ + vz * curFwdX);
            if (lat > 2.3) continue;
            const gap = ahead - 6.8;
            targetSpeed = gap <= 0 ? 0 : Math.min(targetSpeed, car.speedMs * (gap / 6.7));
          }

          // 3. Yield politely behind player car if player is stopped ahead in lane
          if (playerPos) {
            const vx = playerPos.x - p.x;
            const vz = playerPos.z - p.z;
            const ahead = vx * curFwdX + vz * curFwdZ;
            if (ahead > 4.8 && ahead < 13.0) {
              const lat = Math.abs(vx * -curFwdZ + vz * curFwdX);
              if (lat < 2.35) {
                const gap = ahead - 6.8;
                targetSpeed = gap <= 0 ? 0 : Math.min(targetSpeed, car.speedMs * (gap / 6.2));
              }
            }
          }
        }

        // Smooth acceleration / braking
        const accelRate = targetSpeed < car.currentSpeedMs ? 10.5 : 5.0;
        if (car.currentSpeedMs < targetSpeed) {
          car.currentSpeedMs = Math.min(targetSpeed, car.currentSpeedMs + accelRate * dt);
        } else {
          car.currentSpeedMs = Math.max(targetSpeed, car.currentSpeedMs - accelRate * dt);
        }

        // Advance route progress synced with actual physical motion so blocked cars don't drift ahead
        const distToRoute = Math.hypot(routeX - p.x, routeZ - p.z);
        if (distToRoute < 7.0) {
          const advanceSpeed = Math.max(0, Math.min(car.currentSpeedMs, Math.max(0, fwdSpeed) + 1.8));
          if (car.loopIndex >= 0) {
            const loop = cityLoops[car.loopIndex];
            car.distMeters = (car.distMeters + advanceSpeed * dt) % loop.totalLength;
          } else {
            const dir = car.laneOffset < 0 ? 1 : -1;
            car.progress = (car.progress + (dir * advanceSpeed * dt) / hwCircumference + 1) % 1;
          }
        }

        // Apply bounded tire traction (strong lateral grip, moderate pushable longitudinal grip)
        const latVel = v.x * curRightX + v.z * curRightZ;
        const maxLongDv = (targetSpeed < 0.2 ? 6.0 : 9.0) * dt;
        const newFwdVel =
          fwdSpeed + Math.max(-maxLongDv, Math.min(maxLongDv, car.currentSpeedMs - fwdSpeed));
        const maxLatDv = 18.0 * dt;
        const newLatVel = latVel - Math.max(-maxLatDv, Math.min(maxLatDv, latVel));

        const newVx = curFwdX * newFwdVel + curRightX * newLatVel;
        const newVz = curFwdZ * newFwdVel + curRightZ * newLatVel;
        car.body.setLinvel({ x: newVx, y: v.y, z: newVz }, true);
        car.body.setAngvel(
          { x: 0, y: Math.max(-2.8, Math.min(2.8, yawErr * 5.0)), z: 0 },
          true
        );
        car.lastCmdVx = newVx;
        car.lastCmdVz = newVz;
      }

      // Sync visual transform & wheel rotation directly to dynamic physics body
      car.headingX = curFwdX;
      car.headingZ = curFwdZ;
      car.mesh.position.set(p.x, p.y, p.z);
      car.mesh.quaternion.set(r.x, r.y, r.z, r.w);

      const spinDelta = (fwdSpeed / car.wheelRadius) * dt;
      for (const w of car.wheels) {
        w.rotation.x += spinDelta;
      }
    }
  };
  updateTraffic(0, true);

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
    updateTrafficLights,
    dispose,
  };
}
