import * as THREE from 'three';
import {
  createAsphaltTexture,
  createBuildingFacadeTexture,
  createDirtTexture,
  createGrassTexture,
  createGravelTexture,
  createRoadTexture,
  createSignTexture,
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
import RAPIER from '@dimforge/rapier3d-compat';

export interface TrafficCar {
  mesh: THREE.Group;
  body: RAPIER.RigidBody;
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
  const hemiLight = new THREE.HemisphereLight(0x93c5fd, 0x3f6212, 0.75);
  scene.add(hemiLight);

  const ambientLight = new THREE.AmbientLight(0xdbeafe, 0.25);
  scene.add(ambientLight);

  const sunLight = new THREE.DirectionalLight(0xfff7ed, 1.85);
  sunLight.position.set(60, 95, 45);
  sunLight.castShadow = !isSoftwareGl;
  sunLight.shadow.mapSize.width = 2048;
  sunLight.shadow.mapSize.height = 2048;
  sunLight.shadow.camera.near = 5;
  sunLight.shadow.camera.far = 240;
  const d = 62;
  sunLight.shadow.camera.left = -d;
  sunLight.shadow.camera.right = d;
  sunLight.shadow.camera.top = d;
  sunLight.shadow.camera.bottom = -d;
  sunLight.shadow.bias = -0.0004;
  sunLight.shadow.normalBias = 0.025;
  scene.add(sunLight);
  scene.add(sunLight.target);

  // Night Starfield
  const starCount = 650;
  const starPos = new Float32Array(starCount * 3);
  for (let i = 0; i < starCount; i++) {
    const theta = Math.random() * Math.PI * 2;
    const phi = Math.acos(0.15 + Math.random() * 0.85);
    const r = 420;
    starPos[i * 3] = r * Math.sin(phi) * Math.cos(theta);
    starPos[i * 3 + 1] = r * Math.cos(phi);
    starPos[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
  }
  const starGeo = track(new THREE.BufferGeometry());
  starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
  const starMat = track(
    new THREE.PointsMaterial({
      color: 0xf8fafc,
      size: 1.6,
      transparent: true,
      opacity: 0,
      fog: false,
    })
  );
  const stars = new THREE.Points(starGeo, starMat);
  scene.add(stars);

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
      else if (y > 16) col = cRock;

      // Subtle height variation tint on grass
      const noise = (Math.sin(x * 0.08) * Math.cos(z * 0.08)) * 0.05;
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
      const d = c + 1;
      indices[iIdx++] = a;
      indices[iIdx++] = c;
      indices[iIdx++] = b;
      indices[iIdx++] = b;
      indices[iIdx++] = c;
      indices[iIdx++] = d;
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
      roughness: 0.92,
      metalness: 0.02,
    })
  );
  const terrainMesh = new THREE.Mesh(terrainGeo, terrainMat);
  terrainMesh.receiveShadow = true;
  scene.add(terrainMesh);

  // 3. Crisp Paved Road Strips, Markings, Parking Lot & Wet Asphalt Skidpad
  const roadTex = track(createRoadTexture(maxAnisotropy));
  roadTex.repeat.set(1, 22);
  const roadMat = track(
    new THREE.MeshStandardMaterial({
      map: roadTex,
      roughness: 0.72,
      metalness: 0.06,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    })
  );

  const asphaltPlainTex = track(createAsphaltTexture(maxAnisotropy, false));
  asphaltPlainTex.repeat.set(6, 8);
  const asphaltPlainMat = track(
    new THREE.MeshStandardMaterial({
      map: asphaltPlainTex,
      roughness: 0.75,
      metalness: 0.05,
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
      roughness: 0.14,
      metalness: 0.15,
      clearcoat: 0.9,
      clearcoatRoughness: 0.08,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    })
  );

  // Downtown Road Grid & Connectors (flat y = 0.025)
  const addFlatRoadStrip = (x: number, z: number, w: number, len: number, rotY = 0, repY = 18) => {
    const tex = roadTex.clone();
    tex.repeat.set(1, repY);
    tex.needsUpdate = true;
    const mat = track(
      new THREE.MeshStandardMaterial({
        map: tex,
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

  // Main N-S and E-W City + Arterial Roads (from -150 to 150 flat core)
  addFlatRoadStrip(0, 0, 11.4, 310, 0, 26);
  addFlatRoadStrip(0, 0, 11.4, 310, Math.PI / 2, 26);
  addFlatRoadStrip(-60, 0, 10.6, 260, 0, 22);
  addFlatRoadStrip(60, 0, 10.6, 260, 0, 22);
  addFlatRoadStrip(0, -60, 10.6, 260, Math.PI / 2, 22);
  addFlatRoadStrip(0, 60, 10.6, 260, Math.PI / 2, 22);

  // Intersection Asphalt Patches (cleanly cover crossing markings)
  const interGeo = track(new THREE.PlaneGeometry(11.6, 11.6));
  for (const ix of [-60, 0, 60]) {
    for (const iz of [-60, 0, 60]) {
      const patch = new THREE.Mesh(interGeo, asphaltPlainMat);
      patch.rotation.x = -Math.PI / 2;
      patch.position.set(ix, 0.036, iz);
      patch.receiveShadow = true;
      scene.add(patch);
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

  // Sample Outer Highway Loop Points (Rounded Square at 220m)
  const hwPoints: THREE.Vector2[] = [];
  const hwSteps = 140;
  for (let i = 0; i < hwSteps; i++) {
    const a = (i / hwSteps) * Math.PI * 2;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    // Superellipse (p=4) closely matches rounded square at 220m!
    const p = 4.2;
    const r = 222 / Math.pow(Math.pow(Math.abs(ca), p) + Math.pow(Math.abs(sa), p), 1 / p);
    hwPoints.push(new THREE.Vector2(ca * r, sa * r));
  }
  const hwTex = track(createRoadTexture(maxAnisotropy));
  const hwMat = track(
    new THREE.MeshStandardMaterial({
      map: hwTex,
      roughness: 0.72,
      metalness: 0.05,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    })
  );
  buildTerrainRoadStrip(hwPoints, 13.6, hwMat, true);

  // Highway Connector Extensions (150m -> 225m)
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

  // Countryside Gravel Trail (NW)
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
      roughness: 0.94,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    })
  );
  buildTerrainRoadStrip(gravelPoints, 10.2, gravelMat, false);

  // Mountain Dirt Hill Climb (SE)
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
      roughness: 0.96,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    })
  );
  buildTerrainRoadStrip(dirtPoints, 10.2, dirtMat, false);

  // 4. City Buildings & Residential Houses (with Rapier Static Colliders!)
  const facadeMats = [
    track(
      new THREE.MeshStandardMaterial({
        map: track(createBuildingFacadeTexture('#334155', 0.45, 9, 5)),
        roughness: 0.72,
      })
    ),
    track(
      new THREE.MeshStandardMaterial({
        map: track(createBuildingFacadeTexture('#475569', 0.55, 11, 6)),
        roughness: 0.65,
      })
    ),
    track(
      new THREE.MeshStandardMaterial({
        map: track(createBuildingFacadeTexture('#3f3f46', 0.35, 7, 4)),
        roughness: 0.78,
      })
    ),
  ];
  const roofMat = track(new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.85 }));

  const addBuilding = (cx: number, cz: number, w: number, h: number, dLen: number, matIdx: number) => {
    const yBase = getTerrainHeight(cx, cz);
    const mesh = new THREE.Mesh(track(new THREE.BoxGeometry(w, h, dLen)), facadeMats[matIdx % facadeMats.length]);
    mesh.position.set(cx, yBase + h * 0.5, cz);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    scene.add(mesh);

    const roofCap = new THREE.Mesh(
      track(new THREE.BoxGeometry(w + 0.5, 0.6, dLen + 0.5)),
      roofMat
    );
    roofCap.position.set(cx, yBase + h + 0.3, cz);
    scene.add(roofCap);

    physics.addStaticBoxCollider(cx, yBase + h * 0.5, cz, w * 0.5, h * 0.5, dLen * 0.5);
  };

  // Downtown City Blocks (leaving roads clear at x/z = -60, 0, 60)
  const cityBlocks: [number, number, number, number, number, number][] = [
    [-30, -30, 24, 28, 22, 0],
    [30, -30, 22, 36, 24, 1],
    [-30, 30, 26, 22, 22, 2],
    [30, 30, 24, 42, 24, 0],
    [-30, -92, 22, 18, 20, 1],
    [30, -92, 24, 26, 20, 2],
    [-30, 92, 20, 24, 22, 0],
    [30, 92, 24, 30, 22, 1],
    [92, 30, 22, 20, 24, 2],
    [92, -30, 20, 16, 22, 0],
    [-92, -30, 22, 20, 20, 1],
  ];
  cityBlocks.forEach(([x, z, w, h, dLen, m]) => addBuilding(x, z, w, h, dLen, m));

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

    const roof = new THREE.Mesh(
      track(new THREE.ConeGeometry(7.2, 2.8, 4)),
      shingleMat
    );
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

  // 5. Traffic Signs & Streetlights
  const poleMat = track(new THREE.MeshStandardMaterial({ color: 0x475569, metalness: 0.65, roughness: 0.35 }));
  const signKinds: ('stop' | 'speed' | 'curve' | 'wet')[] = ['stop', 'speed', 'curve', 'wet'];
  const signMats = {
    stop: track(new THREE.MeshStandardMaterial({ map: track(createSignTexture('stop')), roughness: 0.45 })),
    speed: track(new THREE.MeshStandardMaterial({ map: track(createSignTexture('speed')), roughness: 0.45 })),
    curve: track(new THREE.MeshStandardMaterial({ map: track(createSignTexture('curve')), roughness: 0.45 })),
    wet: track(new THREE.MeshStandardMaterial({ map: track(createSignTexture('wet')), roughness: 0.45 })),
  };

  const addTrafficSign = (x: number, z: number, rotY: number, kind: (typeof signKinds)[number]) => {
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

  // Streetlights (Instanced Poles + Glow Bulbs + 4 real PointLights near Downtown for Night)
  const lampCoords: [number, number][] = [
    [-7.5, -40], [7.5, -18], [-7.5, 18], [7.5, 42],
    [-42, 7.5], [42, -7.5], [-74, 40], [-74, 80],
    [130, -7.5], [-130, 7.5], [7.5, 130], [-7.5, -130],
    [212, 0], [-212, 0], [0, 212], [0, -212],
  ];
  const lampPoleGeo = track(new THREE.CylinderGeometry(0.09, 0.12, 6.2, 8));
  const lampHeadGeo = track(new THREE.BoxGeometry(0.9, 0.16, 0.35));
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
    for (const [lx, lz] of [[-7.5, -18], [7.5, 18], [-74, 70], [42, -7.5]]) {
      const pl = new THREE.PointLight(0xfde68a, 0, 32, 1.5);
      pl.position.set(lx, 5.8, lz);
      scene.add(pl);
      nightStreetLights.push(pl);
    }
  }

  // 6. Countryside Trees & Rocks (InstancedMesh with scale/tint variation + colliders)
  const treeSpots: [number, number, number][] = [];
  const seededRand = (seed: number) => {
    const x = Math.sin(seed * 12.9898) * 43758.5453;
    return x - Math.floor(x);
  };

  for (let i = 0; i < 240; i++) {
    const tx = (seededRand(i * 3 + 1) - 0.5) * 760;
    const tz = (seededRand(i * 3 + 2) - 0.5) * 760;
    // Keep clear of city center, parking lot, residential loop, and all roads
    if (Math.abs(tx) < 148 && Math.abs(tz) < 148) continue;
    if (getSurfaceTypeAt(tx, tz) !== 'grass') continue;
    if (distanceToHighwayCenterline(tx, tz) < 15) continue;
    if (distanceToGravelTrail(tx, tz) < 12) continue;
    if (distanceToDirtTrail(tx, tz) < 12) continue;

    const scale = 0.85 + seededRand(i * 3 + 3) * 0.45;
    treeSpots.push([tx, tz, scale]);
  }

  if (treeSpots.length > 0) {
    const trunkGeo = track(new THREE.CylinderGeometry(0.22, 0.34, 2.8, 7));
    const trunkMat = track(new THREE.MeshStandardMaterial({ color: 0x5c4033, roughness: 0.94 }));
    const crownGeo = track(new THREE.ConeGeometry(2.1, 5.6, 8));
    const crownMat = track(new THREE.MeshStandardMaterial({ color: 0x2d5a27, roughness: 0.88 }));

    const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, treeSpots.length);
    const crowns = new THREE.InstancedMesh(crownGeo, crownMat, treeSpots.length);
    crowns.castShadow = !isSoftwareGl;

    const tint = new THREE.Color();
    treeSpots.forEach(([tx, tz, s], idx) => {
      const ty = getTerrainHeight(tx, tz);
      dummy.position.set(tx, ty + 1.4 * s, tz);
      dummy.rotation.set(0, seededRand(idx) * Math.PI * 2, 0);
      dummy.scale.set(s, s, s);
      dummy.updateMatrix();
      trunks.setMatrixAt(idx, dummy.matrix);

      dummy.position.set(tx, ty + 4.4 * s, tz);
      dummy.updateMatrix();
      crowns.setMatrixAt(idx, dummy.matrix);

      tint.setHSL(0.29 + (seededRand(idx + 99) - 0.5) * 0.05, 0.42, 0.25 + seededRand(idx + 55) * 0.1);
      crowns.setColorAt(idx, tint);

      // Add cylinder colliders for trees within 340m
      if (Math.hypot(tx, tz) < 340) {
        physics.addStaticCylinderCollider(tx, ty + 2.0, tz, 2.0, 0.45 * s);
      }
    });
    trunks.computeBoundingSphere();
    crowns.computeBoundingSphere();
    scene.add(trunks);
    scene.add(crowns);
  }

  // 7. Optional AI Traffic Vehicles cruising the Highway Loop
  const trafficGroup = new THREE.Group();
  scene.add(trafficGroup);
  const trafficCars: TrafficCar[] = [];
  const trafficColors = [0x2563eb, 0xeab308, 0xf8fafc, 0x10b981, 0x64748b];

  for (let i = 0; i < 5; i++) {
    const cg = new THREE.Group();
    const carMat = track(
      new THREE.MeshPhysicalMaterial({
        color: trafficColors[i % trafficColors.length],
        metalness: 0.55,
        roughness: 0.3,
        clearcoat: 0.7,
      })
    );
    const cabMat = track(new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.2 }));
    const wheelMat = track(new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.85 }));

    const hull = new THREE.Mesh(track(new THREE.BoxGeometry(1.85, 0.65, 4.3)), carMat);
    hull.position.y = 0.55;
    hull.castShadow = !isSoftwareGl;
    cg.add(hull);

    const cabin = new THREE.Mesh(track(new THREE.BoxGeometry(1.52, 0.5, 2.1)), cabMat);
    cabin.position.set(0, 1.08, -0.15);
    cg.add(cabin);

    const wGeo = track(new THREE.CylinderGeometry(0.34, 0.34, 0.22, 14));
    wGeo.rotateZ(Math.PI / 2);
    for (const [wx, wz] of [[0.88, 1.3], [-0.88, 1.3], [0.88, -1.3], [-0.88, -1.3]]) {
      const wm = new THREE.Mesh(wGeo, wheelMat);
      wm.position.set(wx, 0.34, wz);
      cg.add(wm);
    }

    const hlMat = track(new THREE.MeshBasicMaterial({ color: 0xfef9c3 }));
    const tlMat = track(new THREE.MeshBasicMaterial({ color: 0xef4444 }));
    const hlBar = new THREE.Mesh(track(new THREE.BoxGeometry(1.4, 0.12, 0.05)), hlMat);
    hlBar.position.set(0, 0.62, 2.16);
    cg.add(hlBar);
    const tlBar = new THREE.Mesh(track(new THREE.BoxGeometry(1.4, 0.12, 0.05)), tlMat);
    tlBar.position.set(0, 0.62, -2.16);
    cg.add(tlBar);

    trafficGroup.add(cg);
    const body = physics.createKinematicTrafficBody(0, -50, 0);
    trafficCars.push({
      mesh: cg,
      body,
      progress: i / 5,
      speedMs: 14 + (i % 3) * 2.5,
      laneOffset: i % 2 === 0 ? 3.4 : -3.4,
    });
  }

  // Reusable colors for Day/Night sky interpolation
  const cDaySky = new THREE.Color(0x7dd3fc);
  const cSunsetSky = new THREE.Color(0xf97316);
  const cNightSky = new THREE.Color(0x070b14);
  const cSky = new THREE.Color();
  const cSunWarm = new THREE.Color(0xfffbeb);
  const cSunGold = new THREE.Color(0xfb923c);
  const cMoonCool = new THREE.Color(0x93c5fd);

  const fog = new THREE.FogExp2(0x7dd3fc, 0.0024);
  scene.fog = fog;
  scene.background = cDaySky.clone();

  const updateDayNight = (hours: number, carPos: THREE.Vector3) => {
    const h = ((hours % 24) + 24) % 24;
    // Sun elevation angle: 6:00 sunrise (0), 12:00 zenith (PI/2), 18:00 sunset (PI)
    const sunAngle = ((h - 6) / 24) * Math.PI * 2;
    const sunElev = Math.sin(sunAngle); // -1..1
    const sunHoriz = Math.cos(sunAngle);

    // Position sun relative to car so tight shadow frustum stays crisp everywhere!
    const dist = 110;
    const elevY = Math.max(12, Math.abs(sunElev) * dist);
    sunLight.position.set(
      carPos.x + sunHoriz * dist,
      carPos.y + elevY,
      carPos.z + 45
    );
    sunLight.target.position.copy(carPos);
    sunLight.target.updateMatrixWorld();

    if (sunElev > 0.18) {
      // Daytime
      const t = Math.min(1, (sunElev - 0.18) / 0.5);
      cSky.copy(cSunsetSky).lerp(cDaySky, t);
      sunLight.color.copy(cSunGold).lerp(cSunWarm, t);
      sunLight.intensity = 1.2 + t * 0.7;
      hemiLight.intensity = 0.55 + t * 0.35;
      ambientLight.intensity = 0.22 + t * 0.1;
      starMat.opacity = 0;
      lampBulbMat.emissiveIntensity = 0.1;
      nightStreetLights.forEach((l) => (l.intensity = 0));
      fog.density = 0.0022;
    } else if (sunElev > -0.14) {
      // Dawn / Dusk Golden Hour
      const t = (sunElev + 0.14) / 0.32;
      cSky.copy(cNightSky).lerp(cSunsetSky, t);
      sunLight.color.copy(cMoonCool).lerp(cSunGold, t);
      sunLight.intensity = 0.35 + t * 0.9;
      hemiLight.intensity = 0.25 + t * 0.3;
      ambientLight.intensity = 0.18;
      starMat.opacity = (1 - t) * 0.65;
      lampBulbMat.emissiveIntensity = (1 - t) * 2.5;
      nightStreetLights.forEach((l) => (l.intensity = (1 - t) * 14));
      fog.density = 0.0028;
    } else {
      // Night
      cSky.copy(cNightSky);
      sunLight.color.copy(cMoonCool);
      sunLight.intensity = 0.38;
      hemiLight.intensity = 0.26;
      ambientLight.intensity = 0.18;
      starMat.opacity = 0.88;
      lampBulbMat.emissiveIntensity = 2.8;
      nightStreetLights.forEach((l) => (l.intensity = 16));
      fog.density = 0.0034;
    }

    (scene.background as THREE.Color).copy(cSky);
    fog.color.copy(cSky);
    stars.position.set(carPos.x, 0, carPos.z);
  };

  const sampleHighway = (prog: number, laneOffset: number) => {
    const a = prog * Math.PI * 2;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const p = 4.2;
    const r = (222 + laneOffset) / Math.pow(Math.pow(Math.abs(ca), p) + Math.pow(Math.abs(sa), p), 1 / p);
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
      const dir = car.laneOffset > 0 ? 1 : -1;
      car.progress = (car.progress + (dir * car.speedMs * dt) / hwCircumference + 1) % 1;
      const pNow = sampleHighway(car.progress, car.laneOffset);
      const pAhead = sampleHighway((car.progress + dir * 0.004 + 1) % 1, car.laneOffset);
      const y = getTerrainHeight(pNow.x, pNow.z);
      const yaw = Math.atan2(pAhead.x - pNow.x, pAhead.z - pNow.z);

      car.mesh.position.set(pNow.x, y, pNow.z);
      car.mesh.rotation.set(0, yaw, 0);

      const halfY = yaw * 0.5;
      car.body.setNextKinematicTranslation({ x: pNow.x, y, z: pNow.z });
      car.body.setNextKinematicRotation({ x: 0, y: Math.sin(halfY), z: 0, w: Math.cos(halfY) });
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
