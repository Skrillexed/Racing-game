import * as THREE from 'three';
import { CustomVehicleConfig, GearState, VehicleTelemetry } from '../types/simulator';
import { WHEEL_RADIUS } from './drivetrain';
import { buildCustomBodyAndWheels, disposeObject3D } from './modelImporter';
import {
  createBrakeRotorTexture,
  createCarbonFiberTexture,
  createContactShadowTexture,
  createGrilleTexture,
  createLicensePlateTexture,
  createTireTreadTexture,
} from './proceduralTextures';

export interface CarVisualRig {
  root: THREE.Group;
  bodyRollGroup: THREE.Group;
  wheels: THREE.Group[];
  wheelCalipers: THREE.Group[];
  steeringWheel: THREE.Group;
  shifterStick: THREE.Group;
  contactShadow: THREE.Mesh;
  cockpitHeadMount: THREE.Object3D;
  headlightL: THREE.SpotLight;
  headlightR: THREE.SpotLight;
  setPaintColor: (hex: string) => void;
  setCustomVehicle: (sourceRoot: THREE.Group | null, config: CustomVehicleConfig | null) => void;
  updateFromTelemetry: (t: VehicleTelemetry, dt: number, inCockpit: boolean) => void;
  dispose: () => void;
}

export function buildCarVisualRig(
  scene: THREE.Scene,
  isSoftwareGl: boolean,
  initialPaintHex = '#c81e1e'
): CarVisualRig {
  const disposables: { dispose: () => void }[] = [];
  const track = <T extends { dispose: () => void }>(item: T): T => {
    disposables.push(item);
    return item;
  };

  const root = new THREE.Group();
  const bodyRollGroup = new THREE.Group();
  root.add(bodyRollGroup);

  const defaultBodyGroup = new THREE.Group();
  defaultBodyGroup.position.y = -0.56;
  const customBodyGroup = new THREE.Group();
  customBodyGroup.visible = false;
  bodyRollGroup.add(defaultBodyGroup);
  bodyRollGroup.add(customBodyGroup);

  // Materials
  const paintMat = track(
    new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(initialPaintHex),
      metalness: 0.24,
      roughness: 0.44,
      clearcoat: 0.32,
      clearcoatRoughness: 0.28,
      envMapIntensity: 0.44,
    })
  );

  const carbonTex = track(createCarbonFiberTexture(4));
  const carbonMat = track(
    new THREE.MeshPhysicalMaterial({
      map: carbonTex,
      color: 0xffffff,
      metalness: 0.16,
      roughness: 0.48,
      clearcoat: 0.25,
      clearcoatRoughness: 0.3,
      envMapIntensity: 0.42,
    })
  );

  const grilleTex = track(createGrilleTexture(4));
  const grilleMat = track(
    new THREE.MeshStandardMaterial({
      map: grilleTex,
      color: 0xffffff,
      metalness: 0.45,
      roughness: 0.52,
    })
  );

  const plateTex = track(createLicensePlateTexture('APEX GT', '#f8fafc', '#0284c7'));
  const plateMat = track(
    new THREE.MeshStandardMaterial({
      map: plateTex,
      roughness: 0.35,
      metalness: 0.1,
    })
  );

  const trimMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x0f1217,
      metalness: 0.25,
      roughness: 0.72,
    })
  );

  const wellLinerMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x0a0d12,
      metalness: 0.12,
      roughness: 0.9,
      side: THREE.DoubleSide,
    })
  );

  const seamMat = track(
    new THREE.MeshBasicMaterial({
      color: 0x080a0f,
    })
  );

  const interiorMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x1b1f27,
      metalness: 0.08,
      roughness: 0.85,
    })
  );

  const alcantaraMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x0e1116,
      metalness: 0.02,
      roughness: 0.95,
    })
  );

  const leatherSaddleMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x262c38,
      metalness: 0.06,
      roughness: 0.78,
    })
  );

  const brushedMetalMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x94a3b8,
      metalness: 0.65,
      roughness: 0.36,
      envMapIntensity: 0.45,
    })
  );

  const speakerGrilleMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x0a0d13,
      metalness: 0.35,
      roughness: 0.62,
    })
  );

  const ambientLedMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x0ea5e9,
      emissiveIntensity: 0.9,
      roughness: 0.3,
    })
  );

  const startBtnMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xdc2626,
      emissive: 0xef4444,
      emissiveIntensity: 0.45,
      roughness: 0.28,
    })
  );

  const hazardMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x7f1d1d,
      emissive: 0xef4444,
      emissiveIntensity: 0.55,
      roughness: 0.3,
    })
  );

  const glassMat = track(
    new THREE.MeshPhysicalMaterial({
      color: 0x93c5fd,
      metalness: 0.04,
      roughness: 0.16,
      transparent: true,
      opacity: isSoftwareGl ? 0.28 : 0.22,
      clearcoat: 0.42,
      clearcoatRoughness: 0.2,
      envMapIntensity: 0.42,
      depthWrite: false,
      side: THREE.DoubleSide,
    })
  );

  const mirrorMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xdbeafe,
      metalness: 0.78,
      roughness: 0.18,
      envMapIntensity: 0.55,
    })
  );

  const chromeMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xcbd5e1,
      metalness: 0.72,
      roughness: 0.34,
      envMapIntensity: 0.5,
    })
  );

  const drlMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xf8fafc,
      emissive: 0xe0f2fe,
      emissiveIntensity: 0.75,
      roughness: 0.22,
    })
  );

  const headlightMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xf8fafc,
      emissive: 0xfef9c3,
      emissiveIntensity: 0.24,
      roughness: 0.22,
    })
  );

  const brakeLightMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x7f1d1d,
      emissive: 0xef4444,
      emissiveIntensity: 0.5,
      roughness: 0.2,
    })
  );

  const reverseLightMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xcbd5e1,
      emissive: 0xffffff,
      emissiveIntensity: 0.0,
      roughness: 0.2,
    })
  );

  const leftSignalMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x78350f,
      emissive: 0xf59e0b,
      emissiveIntensity: 0.0,
      roughness: 0.25,
    })
  );

  const rightSignalMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x78350f,
      emissive: 0xf59e0b,
      emissiveIntensity: 0.0,
      roughness: 0.25,
    })
  );

  const markerAmberMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xd97706,
      emissive: 0xf59e0b,
      emissiveIntensity: 0.6,
      roughness: 0.25,
    })
  );

  // 1. Sculpted Sports GT Chassis Silhouette with True Wheel-Arch Cutouts
  const archR = 0.435;
  const archY = 0.34;
  const bodyShape = new THREE.Shape();
  bodyShape.moveTo(1.34 + archR, 0.16);
  bodyShape.lineTo(2.28, 0.16);
  bodyShape.lineTo(2.33, 0.36);
  bodyShape.lineTo(2.16, 0.58);
  bodyShape.lineTo(1.72, 0.77);
  bodyShape.lineTo(1.34, 0.84);
  bodyShape.lineTo(0.94, 0.82);
  bodyShape.lineTo(0.45, 0.83);
  bodyShape.lineTo(-0.90, 0.86);
  bodyShape.lineTo(-1.34, 0.88);
  bodyShape.lineTo(-1.82, 0.85);
  bodyShape.lineTo(-2.23, 0.76);
  bodyShape.lineTo(-2.28, 0.32);
  bodyShape.lineTo(-2.12, 0.17);
  bodyShape.lineTo(-1.34 - archR, 0.17);
  bodyShape.lineTo(-1.34 - archR, archY);
  bodyShape.absarc(-1.34, archY, archR, Math.PI, 0, true);
  bodyShape.lineTo(-1.34 + archR, 0.16);
  bodyShape.lineTo(1.34 - archR, 0.16);
  bodyShape.lineTo(1.34 - archR, archY);
  bodyShape.absarc(1.34, archY, archR, Math.PI, 0, true);
  bodyShape.lineTo(1.34 + archR, 0.16);

  const sideFlankGeoL = track(
    new THREE.ExtrudeGeometry(bodyShape, {
      depth: 0.11,
      bevelEnabled: true,
      bevelThickness: 0.035,
      bevelSize: 0.035,
      bevelSegments: 4,
    })
  );
  sideFlankGeoL.rotateY(-Math.PI / 2);
  sideFlankGeoL.translate(0.87, 0, 0);
  sideFlankGeoL.computeVertexNormals();

  const sideFlankGeoR = track(
    new THREE.ExtrudeGeometry(bodyShape, {
      depth: 0.11,
      bevelEnabled: true,
      bevelThickness: 0.035,
      bevelSize: 0.035,
      bevelSegments: 4,
    })
  );
  sideFlankGeoR.rotateY(-Math.PI / 2);
  sideFlankGeoR.translate(-0.76, 0, 0);
  sideFlankGeoR.computeVertexNormals();

  for (const flankGeo of [sideFlankGeoL, sideFlankGeoR]) {
    const flankMesh = new THREE.Mesh(flankGeo, paintMat);
    flankMesh.castShadow = true;
    flankMesh.receiveShadow = true;
    defaultBodyGroup.add(flankMesh);
  }

  // Front Engine Bay / Nose Center Clip (starts at front wheel arch edge z = 0.905, keeps cabin open)
  const frontClipShape = new THREE.Shape();
  frontClipShape.moveTo(1.34 - archR, 0.16);
  frontClipShape.lineTo(1.34 - archR, archY);
  frontClipShape.absarc(1.34, archY, archR, Math.PI, 0, true);
  frontClipShape.lineTo(1.34 + archR, 0.16);
  frontClipShape.lineTo(2.28, 0.16);
  frontClipShape.lineTo(2.33, 0.36);
  frontClipShape.lineTo(2.16, 0.58);
  frontClipShape.lineTo(1.72, 0.77);
  frontClipShape.lineTo(1.34, 0.84);
  frontClipShape.lineTo(1.34 - archR, 0.82);
  frontClipShape.lineTo(1.34 - archR, 0.16);

  const frontClipGeo = track(
    new THREE.ExtrudeGeometry(frontClipShape, {
      depth: 1.44,
      bevelEnabled: true,
      bevelThickness: 0.035,
      bevelSize: 0.025,
      bevelSegments: 3,
    })
  );
  frontClipGeo.rotateY(-Math.PI / 2);
  frontClipGeo.translate(0.72, 0, 0);
  frontClipGeo.computeVertexNormals();
  const frontClipMesh = new THREE.Mesh(frontClipGeo, paintMat);
  frontClipMesh.castShadow = true;
  frontClipMesh.receiveShadow = true;
  defaultBodyGroup.add(frontClipMesh);

  // Rear Deck / Tail Center Clip (z <= -1.44, keeps rear 2+2 seats & parcel shelf open)
  const rearCutDx = -1.44 - -1.34;
  const rearCutAngle = Math.acos(rearCutDx / archR);
  const rearCutY = archY + Math.sqrt(archR * archR - rearCutDx * rearCutDx);
  const rearClipShape = new THREE.Shape();
  rearClipShape.moveTo(-1.44, rearCutY);
  rearClipShape.absarc(-1.34, archY, archR, rearCutAngle, Math.PI, false);
  rearClipShape.lineTo(-1.34 - archR, 0.17);
  rearClipShape.lineTo(-2.12, 0.17);
  rearClipShape.lineTo(-2.28, 0.32);
  rearClipShape.lineTo(-2.23, 0.76);
  rearClipShape.lineTo(-1.82, 0.85);
  rearClipShape.lineTo(-1.44, 0.875);
  rearClipShape.lineTo(-1.44, rearCutY);

  const rearClipGeo = track(
    new THREE.ExtrudeGeometry(rearClipShape, {
      depth: 1.44,
      bevelEnabled: true,
      bevelThickness: 0.035,
      bevelSize: 0.03,
      bevelSegments: 3,
    })
  );
  rearClipGeo.rotateY(-Math.PI / 2);
  rearClipGeo.translate(0.72, 0, 0);
  rearClipGeo.computeVertexNormals();
  const rearClipMesh = new THREE.Mesh(rearClipGeo, paintMat);
  rearClipMesh.castShadow = true;
  rearClipMesh.receiveShadow = true;
  defaultBodyGroup.add(rearClipMesh);

  // Split Front/Rear Wheel-Well Chassis Tubs, Firewall, Rear Bulkhead & Under-Cabin Floor
  const frontInnerTub = new THREE.Mesh(
    track(new THREE.BoxGeometry(1.16, 0.56, 1.24)),
    trimMat
  );
  frontInnerTub.position.set(0, 0.48, 1.50);
  defaultBodyGroup.add(frontInnerTub);

  const rearInnerTub = new THREE.Mesh(
    track(new THREE.BoxGeometry(1.16, 0.56, 0.76)),
    trimMat
  );
  rearInnerTub.position.set(0, 0.48, -1.78);
  defaultBodyGroup.add(rearInnerTub);

  const frontFirewall = new THREE.Mesh(
    track(new THREE.BoxGeometry(1.44, 0.56, 0.04)),
    trimMat
  );
  frontFirewall.position.set(0, 0.52, 0.86);
  defaultBodyGroup.add(frontFirewall);

  const rearBulkhead = new THREE.Mesh(
    track(new THREE.BoxGeometry(1.44, 0.54, 0.04)),
    trimMat
  );
  rearBulkhead.position.set(0, 0.50, -1.41);
  defaultBodyGroup.add(rearBulkhead);

  const underFloorChassis = new THREE.Mesh(
    track(new THREE.BoxGeometry(1.48, 0.075, 2.36)),
    trimMat
  );
  underFloorChassis.position.set(0, 0.195, -0.24);
  defaultBodyGroup.add(underFloorChassis);

  // Recessed Dark Wheel-Well Arch Liners framing the upper half of each tire
  const wellGeo = track(
    new THREE.CylinderGeometry(0.405, 0.405, 0.34, 24, 1, true, 0, Math.PI)
  );
  wellGeo.rotateZ(Math.PI / 2);
  for (const [wx, wz] of [
    [0.75, 1.34],
    [-0.75, 1.34],
    [0.75, -1.34],
    [-0.75, -1.34],
  ]) {
    const well = new THREE.Mesh(wellGeo, wellLinerMat);
    well.position.set(wx, 0.34, wz);
    defaultBodyGroup.add(well);
  }

  // Sculpted Hood Power Dome, Crease Ridges & Carbon Heat Extractor Vents
  const hoodBulge = new THREE.Mesh(
    track(new THREE.BoxGeometry(1.10, 0.055, 1.12)),
    paintMat
  );
  hoodBulge.position.set(0, 0.76, 1.50);
  hoodBulge.rotation.x = 0.11;
  hoodBulge.castShadow = true;
  defaultBodyGroup.add(hoodBulge);

  for (const hx of [-0.36, 0.36]) {
    const hoodVent = new THREE.Mesh(
      track(new THREE.BoxGeometry(0.28, 0.032, 0.32)),
      carbonMat
    );
    hoodVent.position.set(hx, 0.788, 1.44);
    hoodVent.rotation.x = 0.11;
    defaultBodyGroup.add(hoodVent);

    const ventMesh = new THREE.Mesh(
      track(new THREE.BoxGeometry(0.24, 0.036, 0.24)),
      grilleMat
    );
    ventMesh.position.set(hx, 0.791, 1.44);
    ventMesh.rotation.x = 0.11;
    defaultBodyGroup.add(ventMesh);
  }

  // Wheel Arch Fender Flares tracing the open wheel cutouts
  const flareGeo = track(new THREE.TorusGeometry(0.405, 0.036, 10, 24, Math.PI));
  flareGeo.rotateY(Math.PI / 2);
  for (const [fx, fz] of [
    [0.895, 1.34],
    [-0.895, 1.34],
    [0.895, -1.34],
    [-0.895, -1.34],
  ]) {
    const flare = new THREE.Mesh(flareGeo, paintMat);
    flare.position.set(fx, 0.34, fz);
    defaultBodyGroup.add(flare);
  }

  // Side Door Sculpting, Air Curtain Vents, Door Handles, Shut-Line Seams & Fuel Cap
  for (const sx of [-1, 1]) {
    // Lower side body character blade
    const doorBlade = new THREE.Mesh(
      track(new THREE.BoxGeometry(0.035, 0.12, 1.56)),
      paintMat
    );
    doorBlade.position.set(sx * 0.918, 0.42, -0.02);
    defaultBodyGroup.add(doorBlade);

    // Front fender side air-curtain vent
    const sideVent = new THREE.Mesh(
      track(new THREE.BoxGeometry(0.04, 0.22, 0.14)),
      carbonMat
    );
    sideVent.position.set(sx * 0.92, 0.44, 0.84);
    sideVent.rotation.x = -0.18;
    defaultBodyGroup.add(sideVent);

    // Flush Brushed-Chrome Door Handle
    const handle = new THREE.Mesh(
      track(new THREE.BoxGeometry(0.03, 0.038, 0.18)),
      chromeMat
    );
    handle.position.set(sx * 0.928, 0.65, -0.50);
    defaultBodyGroup.add(handle);

    // Door panel vertical & bottom shut-line seams
    const frontSeam = new THREE.Mesh(
      track(new THREE.BoxGeometry(0.01, 0.56, 0.012)),
      seamMat
    );
    frontSeam.position.set(sx * 0.925, 0.47, 0.72);
    defaultBodyGroup.add(frontSeam);

    const rearSeam = new THREE.Mesh(
      track(new THREE.BoxGeometry(0.01, 0.58, 0.012)),
      seamMat
    );
    rearSeam.position.set(sx * 0.925, 0.49, -0.78);
    defaultBodyGroup.add(rearSeam);

    // Amber Fender Side Marker
    const sideMarker = new THREE.Mesh(
      track(new THREE.BoxGeometry(0.024, 0.032, 0.11)),
      markerAmberMat
    );
    sideMarker.position.set(sx * 0.924, 0.40, 1.84);
    defaultBodyGroup.add(sideMarker);
  }

  // Fuel Filler Door on Right-Rear Quarter Panel
  const fuelCap = new THREE.Mesh(
    track(new THREE.CylinderGeometry(0.075, 0.075, 0.016, 16)),
    carbonMat
  );
  fuelCap.rotation.z = Math.PI / 2;
  fuelCap.position.set(-0.922, 0.66, -1.62);
  defaultBodyGroup.add(fuelCap);

  // Carbon-Fiber Front Splitter + Undertray + Support Rods + Aero Canards + Side Rocker Extensions
  const frontSplitter = new THREE.Mesh(
    track(new THREE.BoxGeometry(1.88, 0.046, 0.56)),
    carbonMat
  );
  frontSplitter.position.set(0, 0.115, 2.08);
  frontSplitter.castShadow = true;
  defaultBodyGroup.add(frontSplitter);

  const centerUndertray = new THREE.Mesh(
    track(new THREE.BoxGeometry(1.16, 0.04, 4.18)),
    carbonMat
  );
  centerUndertray.position.set(0, 0.125, 0.02);
  defaultBodyGroup.add(centerUndertray);

  for (const sx of [-0.42, 0.42]) {
    const rod = new THREE.Mesh(
      track(new THREE.CylinderGeometry(0.008, 0.008, 0.12, 8)),
      chromeMat
    );
    rod.position.set(sx, 0.16, 2.31);
    rod.rotation.x = 0.25;
    defaultBodyGroup.add(rod);
  }

  for (const sx of [-0.93, 0.93]) {
    const skirtFin = new THREE.Mesh(
      track(new THREE.BoxGeometry(0.055, 0.095, 1.66)),
      carbonMat
    );
    skirtFin.position.set(sx, 0.145, 0.0);
    defaultBodyGroup.add(skirtFin);

    const canard = new THREE.Mesh(
      track(new THREE.BoxGeometry(0.04, 0.11, 0.25)),
      carbonMat
    );
    canard.position.set(sx, 0.22, 2.18);
    defaultBodyGroup.add(canard);
  }

  // Front Honeycomb Radiator Grille + Side Brake Ducts + Chrome Badge + License Plates
  const grilleFrame = new THREE.Mesh(
    track(new THREE.BoxGeometry(1.30, 0.23, 0.09)),
    trimMat
  );
  grilleFrame.position.set(0, 0.30, 2.315);
  defaultBodyGroup.add(grilleFrame);

  const grilleMesh = new THREE.Mesh(
    track(new THREE.PlaneGeometry(1.22, 0.18)),
    grilleMat
  );
  grilleMesh.position.set(0, 0.30, 2.362);
  defaultBodyGroup.add(grilleMesh);

  for (const sx of [-0.74, 0.74]) {
    const sideIntake = new THREE.Mesh(
      track(new THREE.BoxGeometry(0.28, 0.16, 0.08)),
      grilleMat
    );
    sideIntake.position.set(sx, 0.26, 2.30);
    defaultBodyGroup.add(sideIntake);

    const intakeBlade = new THREE.Mesh(
      track(new THREE.BoxGeometry(0.28, 0.022, 0.10)),
      carbonMat
    );
    intakeBlade.position.set(sx, 0.26, 2.31);
    defaultBodyGroup.add(intakeBlade);
  }

  // Chrome Front Nose Emblem
  const frontEmblem = new THREE.Mesh(
    track(new THREE.CylinderGeometry(0.042, 0.042, 0.015, 16)),
    chromeMat
  );
  frontEmblem.rotation.x = Math.PI / 2 - 0.15;
  frontEmblem.position.set(0, 0.56, 2.24);
  defaultBodyGroup.add(frontEmblem);

  // Embossed Front & Rear License Plates
  const frontPlate = new THREE.Mesh(
    track(new THREE.BoxGeometry(0.46, 0.115, 0.018)),
    plateMat
  );
  frontPlate.position.set(0, 0.25, 2.375);
  defaultBodyGroup.add(frontPlate);

  const rearPlate = new THREE.Mesh(
    track(new THREE.BoxGeometry(0.46, 0.115, 0.018)),
    plateMat
  );
  rearPlate.position.set(0, 0.39, -2.29);
  rearPlate.rotation.y = Math.PI;
  defaultBodyGroup.add(rearPlate);

  // Rear Diffuser Valence + 5 Carbon Strakes
  const rearValence = new THREE.Mesh(
    track(new THREE.BoxGeometry(1.66, 0.18, 0.12)),
    trimMat
  );
  rearValence.position.set(0, 0.20, -2.24);
  defaultBodyGroup.add(rearValence);

  for (const dx of [-0.56, -0.28, 0, 0.28, 0.56]) {
    const fin = new THREE.Mesh(
      track(new THREE.BoxGeometry(0.032, 0.13, 0.28)),
      carbonMat
    );
    fin.position.set(dx, 0.16, -2.25);
    defaultBodyGroup.add(fin);
  }

  // Quad Brushed Titanium Exhaust Pipes with Hollow Dark Bores
  for (const sx of [-0.62, -0.46, 0.46, 0.62]) {
    const exhaust = new THREE.Mesh(
      track(new THREE.CylinderGeometry(0.048, 0.052, 0.20, 14)),
      chromeMat
    );
    exhaust.rotation.x = Math.PI / 2;
    exhaust.position.set(sx, 0.17, -2.30);
    defaultBodyGroup.add(exhaust);

    const bore = new THREE.Mesh(
      track(new THREE.CylinderGeometry(0.036, 0.036, 0.03, 12)),
      seamMat
    );
    bore.rotation.x = Math.PI / 2;
    bore.position.set(sx, 0.17, -2.39);
    defaultBodyGroup.add(bore);
  }

  // Carbon-Fiber Swan-Neck GT Rear Wing Spoiler
  const wingBlade = new THREE.Mesh(
    track(new THREE.BoxGeometry(1.76, 0.042, 0.27)),
    carbonMat
  );
  wingBlade.position.set(0, 0.96, -2.10);
  wingBlade.rotation.x = 0.09;
  wingBlade.castShadow = true;
  defaultBodyGroup.add(wingBlade);

  for (const sx of [-0.88, 0.88]) {
    const endplate = new THREE.Mesh(
      track(new THREE.BoxGeometry(0.03, 0.17, 0.31)),
      carbonMat
    );
    endplate.position.set(sx, 0.95, -2.10);
    defaultBodyGroup.add(endplate);
  }

  for (const sx of [-0.46, 0.46]) {
    const strut = new THREE.Mesh(
      track(new THREE.BoxGeometry(0.045, 0.19, 0.14)),
      trimMat
    );
    strut.position.set(sx, 0.86, -2.07);
    defaultBodyGroup.add(strut);
  }

  // 2. Cabin Roof, Shark-Fin Antenna, Pillars, Side Glass & Wipers
  const roof = new THREE.Mesh(
    track(new THREE.BoxGeometry(1.36, 0.06, 1.32)),
    carbonMat
  );
  roof.position.set(0, 1.25, -0.24);
  roof.castShadow = true;
  defaultBodyGroup.add(roof);

  // Shark-fin roof antenna
  const sharkFin = new THREE.Mesh(
    track(new THREE.BoxGeometry(0.035, 0.075, 0.18)),
    carbonMat
  );
  sharkFin.position.set(0, 1.30, -0.72);
  sharkFin.rotation.x = -0.32;
  defaultBodyGroup.add(sharkFin);

  // Windshield Wipers on Cowl
  for (const wx of [-0.24, 0.28]) {
    const wiper = new THREE.Mesh(
      track(new THREE.BoxGeometry(0.52, 0.016, 0.025)),
      trimMat
    );
    wiper.position.set(wx, 0.77, 0.98);
    wiper.rotation.y = 0.14;
    defaultBodyGroup.add(wiper);
  }

  for (const sx of [-0.67, 0.67]) {
    const aPillar = new THREE.Mesh(
      track(new THREE.BoxGeometry(0.07, 0.06, 0.88)),
      trimMat
    );
    aPillar.position.set(sx, 0.99, 0.72);
    aPillar.rotation.x = 0.62;
    aPillar.rotation.y = sx > 0 ? -0.09 : 0.09;
    defaultBodyGroup.add(aPillar);

    const bPillar = new THREE.Mesh(
      track(new THREE.BoxGeometry(0.06, 0.52, 0.12)),
      trimMat
    );
    bPillar.position.set(sx * 1.03, 0.99, -0.26);
    defaultBodyGroup.add(bPillar);

    const cPillar = new THREE.Mesh(
      track(new THREE.BoxGeometry(0.08, 0.07, 0.98)),
      paintMat
    );
    cPillar.position.set(sx * 1.01, 1.01, -1.26);
    cPillar.rotation.x = -0.52;
    cPillar.castShadow = true;
    defaultBodyGroup.add(cPillar);

    // Side Door Window Glass
    const sideWindow = new THREE.Mesh(
      track(new THREE.PlaneGeometry(1.18, 0.42)),
      glassMat
    );
    sideWindow.position.set(sx * 1.01, 0.98, -0.18);
    sideWindow.rotation.y = sx > 0 ? Math.PI / 2 : -Math.PI / 2;
    sideWindow.renderOrder = 4;
    defaultBodyGroup.add(sideWindow);
  }

  const windshield = new THREE.Mesh(
    track(new THREE.PlaneGeometry(1.28, 0.84)),
    glassMat
  );
  windshield.position.set(0, 0.98, 0.72);
  windshield.rotation.x = -Math.PI / 2 + 0.62;
  windshield.renderOrder = 4;
  defaultBodyGroup.add(windshield);

  const rearGlass = new THREE.Mesh(
    track(new THREE.PlaneGeometry(1.24, 0.92)),
    glassMat
  );
  rearGlass.position.set(0, 1.01, -1.26);
  rearGlass.rotation.x = -Math.PI / 2 - 0.52;
  rearGlass.renderOrder = 4;
  defaultBodyGroup.add(rearGlass);

  // High-Mount Center Third Brake Light
  const thirdBrake = new THREE.Mesh(
    track(new THREE.BoxGeometry(0.42, 0.024, 0.04)),
    brakeLightMat
  );
  thirdBrake.position.set(0, 1.21, -0.92);
  defaultBodyGroup.add(thirdBrake);

  // Side Aero Mirrors with Stalks & LED Side Turn Strip
  for (const sx of [-1, 1]) {
    const stalk = new THREE.Mesh(
      track(new THREE.BoxGeometry(0.14, 0.032, 0.045)),
      trimMat
    );
    stalk.position.set(sx * 0.84, 0.78, 0.64);
    defaultBodyGroup.add(stalk);

    const mirrorHousing = new THREE.Mesh(
      track(new THREE.BoxGeometry(0.18, 0.095, 0.13)),
      carbonMat
    );
    mirrorHousing.position.set(sx * 0.95, 0.81, 0.64);
    defaultBodyGroup.add(mirrorHousing);

    const mirrorGlass = new THREE.Mesh(
      track(new THREE.PlaneGeometry(0.15, 0.075)),
      mirrorMat
    );
    mirrorGlass.position.set(sx * 0.95, 0.81, 0.573);
    mirrorGlass.rotation.y = Math.PI;
    defaultBodyGroup.add(mirrorGlass);

    const mirrorSignal = new THREE.Mesh(
      track(new THREE.BoxGeometry(0.11, 0.016, 0.02)),
      sx > 0 ? leftSignalMat : rightSignalMat
    );
    mirrorSignal.position.set(sx * 0.95, 0.81, 0.708);
    defaultBodyGroup.add(mirrorSignal);
  }

  // 3. Pro-Spec GT Supercar Interior Cockpit (Sculpted Dash, Animated Pedals, Center Stack, 2+2 Cabin & Roll Bar)
  const floorPan = new THREE.Mesh(
    track(new THREE.BoxGeometry(1.44, 0.05, 1.98)),
    alcantaraMat
  );
  floorPan.position.set(0, 0.24, -0.14);
  defaultBodyGroup.add(floorPan);

  // Driver & Passenger Carpeted Floor Mats with Contrast Trim Piping + Heel Pad
  for (const mx of [-0.36, 0.36]) {
    const matTrim = new THREE.Mesh(
      track(new THREE.BoxGeometry(0.46, 0.012, 0.64)),
      paintMat
    );
    matTrim.position.set(mx, 0.268, 0.38);
    defaultBodyGroup.add(matTrim);

    const matCarpet = new THREE.Mesh(
      track(new THREE.BoxGeometry(0.43, 0.014, 0.61)),
      interiorMat
    );
    matCarpet.position.set(mx, 0.269, 0.38);
    defaultBodyGroup.add(matCarpet);
  }
  const heelPad = new THREE.Mesh(
    track(new THREE.BoxGeometry(0.28, 0.016, 0.16)),
    brushedMetalMat
  );
  heelPad.position.set(0.36, 0.271, 0.56);
  defaultBodyGroup.add(heelPad);

  // Lower Dash Bulkhead + Upper Sloped Alcantara Dash Deck + Windshield Defroster Grille
  const dashLower = new THREE.Mesh(
    track(new THREE.BoxGeometry(1.44, 0.24, 0.40)),
    interiorMat
  );
  dashLower.position.set(0, 0.64, 0.65);
  defaultBodyGroup.add(dashLower);

  const dashUpper = new THREE.Mesh(
    track(new THREE.BoxGeometry(1.46, 0.10, 0.48)),
    alcantaraMat
  );
  dashUpper.position.set(0, 0.80, 0.64);
  dashUpper.rotation.x = 0.14;
  defaultBodyGroup.add(dashUpper);

  // Windshield Cowl Defroster Vent Slats
  const defrosterBase = new THREE.Mesh(
    track(new THREE.BoxGeometry(1.06, 0.018, 0.075)),
    trimMat
  );
  defrosterBase.position.set(0, 0.84, 0.82);
  defrosterBase.rotation.x = 0.14;
  defaultBodyGroup.add(defrosterBase);

  for (let vx = -0.45; vx <= 0.45; vx += 0.15) {
    const slat = new THREE.Mesh(
      track(new THREE.BoxGeometry(0.11, 0.022, 0.05)),
      speakerGrilleMat
    );
    slat.position.set(vx, 0.842, 0.82);
    slat.rotation.x = 0.14;
    defaultBodyGroup.add(slat);
  }

  // Passenger Carbon Inlay, Brushed Glovebox Door & Dash Ambient LED Strip
  const dashCarbonStrip = new THREE.Mesh(
    track(new THREE.BoxGeometry(0.68, 0.055, 0.04)),
    carbonMat
  );
  dashCarbonStrip.position.set(-0.34, 0.72, 0.42);
  defaultBodyGroup.add(dashCarbonStrip);

  const dashAmbientStrip = new THREE.Mesh(
    track(new THREE.BoxGeometry(1.36, 0.009, 0.022)),
    ambientLedMat
  );
  dashAmbientStrip.position.set(0, 0.688, 0.425);
  defaultBodyGroup.add(dashAmbientStrip);

  const gloveboxDoor = new THREE.Mesh(
    track(new THREE.BoxGeometry(0.46, 0.15, 0.03)),
    leatherSaddleMat
  );
  gloveboxDoor.position.set(-0.38, 0.57, 0.44);
  gloveboxDoor.rotation.x = -0.14;
  defaultBodyGroup.add(gloveboxDoor);

  const gloveboxLatch = new THREE.Mesh(
    track(new THREE.BoxGeometry(0.08, 0.02, 0.036)),
    brushedMetalMat
  );
  gloveboxLatch.position.set(-0.24, 0.62, 0.432);
  defaultBodyGroup.add(gloveboxLatch);

  // Driver Gauge Cluster Binnacle Hood & Carbon Bezel Surround
  const binnacleHood = new THREE.Mesh(
    track(new THREE.BoxGeometry(0.42, 0.035, 0.17)),
    alcantaraMat
  );
  binnacleHood.position.set(0.36, 0.905, 0.43);
  binnacleHood.rotation.x = 0.12;
  defaultBodyGroup.add(binnacleHood);

  for (const sx of [0.16, 0.56]) {
    const shroud = new THREE.Mesh(
      track(new THREE.BoxGeometry(0.028, 0.17, 0.16)),
      alcantaraMat
    );
    shroud.position.set(sx, 0.825, 0.43);
    defaultBodyGroup.add(shroud);
  }
  const clusterBezel = new THREE.Mesh(
    track(new THREE.BoxGeometry(0.385, 0.185, 0.025)),
    carbonMat
  );
  clusterBezel.position.set(0.36, 0.815, 0.428);
  clusterBezel.rotation.x = 0.15;
  defaultBodyGroup.add(clusterBezel);

  // Dash-Top Sport Chrono Lap Timer Pod with Sweeping Needle
  const chronoPod = new THREE.Mesh(
    track(new THREE.CylinderGeometry(0.044, 0.048, 0.072, 18)),
    alcantaraMat
  );
  chronoPod.rotation.x = Math.PI / 2 - 0.12;
  chronoPod.position.set(0, 0.88, 0.58);
  defaultBodyGroup.add(chronoPod);

  const chronoBezel = new THREE.Mesh(
    track(new THREE.TorusGeometry(0.042, 0.006, 8, 20)),
    brushedMetalMat
  );
  chronoBezel.position.set(0, 0.884, 0.544);
  chronoBezel.rotation.x = 0.12;
  defaultBodyGroup.add(chronoBezel);

  const chronoFace = new THREE.Mesh(
    track(new THREE.CircleGeometry(0.039, 18)),
    trimMat
  );
  chronoFace.position.set(0, 0.884, 0.542);
  chronoFace.rotation.y = Math.PI;
  chronoFace.rotation.x = -0.12;
  defaultBodyGroup.add(chronoFace);

  const chronoNeedlePivot = new THREE.Group();
  chronoNeedlePivot.position.set(0, 0.884, 0.539);
  chronoNeedlePivot.rotation.x = 0.12;
  defaultBodyGroup.add(chronoNeedlePivot);
  const chronoNeedle = new THREE.Mesh(
    track(new THREE.BoxGeometry(0.004, 0.03, 0.004)),
    startBtnMat
  );
  chronoNeedle.position.y = 0.013;
  chronoNeedlePivot.add(chronoNeedle);

  // 4 Turbine A/C Air Vents (Outer + Center) with Chrome Rings & Louvers
  const ventBezelGeo = track(new THREE.TorusGeometry(0.044, 0.007, 8, 18));
  const ventCoreGeo = track(new THREE.CylinderGeometry(0.04, 0.04, 0.04, 16));
  ventCoreGeo.rotateX(Math.PI / 2);
  for (const vx of [0.64, 0.145, -0.145, -0.64]) {
    const ventGroup = new THREE.Group();
    ventGroup.position.set(vx, 0.72, 0.425);
    const core = new THREE.Mesh(ventCoreGeo, speakerGrilleMat);
    ventGroup.add(core);
    const ring = new THREE.Mesh(ventBezelGeo, brushedMetalMat);
    ring.position.z = -0.018;
    ventGroup.add(ring);
    for (const ly of [-0.016, 0, 0.016]) {
      const louver = new THREE.Mesh(
        track(new THREE.BoxGeometry(0.068, 0.005, 0.014)),
        trimMat
      );
      louver.position.set(0, ly, -0.02);
      ventGroup.add(louver);
    }
    const tab = new THREE.Mesh(
      track(new THREE.BoxGeometry(0.014, 0.014, 0.016)),
      brushedMetalMat
    );
    tab.position.set(0, 0, -0.024);
    ventGroup.add(tab);
    defaultBodyGroup.add(ventGroup);
  }

  // Animated Brushed-Alloy Footwell Pedals (Dead Pedal + Clutch + Brake + Throttle)
  const deadPedal = new THREE.Mesh(
    track(new THREE.BoxGeometry(0.072, 0.14, 0.018)),
    brushedMetalMat
  );
  deadPedal.position.set(0.61, 0.35, 0.79);
  deadPedal.rotation.x = -0.52;
  defaultBodyGroup.add(deadPedal);

  const createAnimatedPedal = (px: number, pw: number, ph: number) => {
    const pivot = new THREE.Group();
    pivot.position.set(px, 0.48, 0.80);
    const arm = new THREE.Mesh(
      track(new THREE.BoxGeometry(0.018, 0.13, 0.018)),
      trimMat
    );
    arm.position.set(0, -0.065, 0);
    pivot.add(arm);
    const plate = new THREE.Mesh(
      track(new THREE.BoxGeometry(pw, ph, 0.016)),
      brushedMetalMat
    );
    plate.position.set(0, -0.13, -0.015);
    plate.rotation.x = -0.38;
    pivot.add(plate);
    for (const ry of [-ph * 0.25, 0, ph * 0.25]) {
      const grip = new THREE.Mesh(
        track(new THREE.BoxGeometry(pw * 0.78, 0.011, 0.02)),
        trimMat
      );
      grip.position.set(0, -0.13 + ry, -0.016);
      grip.rotation.x = -0.38;
      pivot.add(grip);
    }
    defaultBodyGroup.add(pivot);
    return pivot;
  };
  const clutchPedalPivot = createAnimatedPedal(0.49, 0.056, 0.088);
  const brakePedalPivot = createAnimatedPedal(0.36, 0.074, 0.086);
  const throttlePedalPivot = createAnimatedPedal(0.23, 0.048, 0.125);

  // Multi-Tier Upholstered Door Cards, Armrests, Grab Handles, Speakers, Sill Plates & A-Pillar Tweeters
  const wooferRingGeo = track(new THREE.TorusGeometry(0.088, 0.008, 8, 22));
  wooferRingGeo.rotateY(Math.PI / 2);
  const wooferConeGeo = track(new THREE.CylinderGeometry(0.084, 0.084, 0.014, 20));
  wooferConeGeo.rotateZ(Math.PI / 2);

  for (const sx of [-1, 1]) {
    const inner = -sx;
    const doorCard = new THREE.Mesh(
      track(new THREE.BoxGeometry(0.06, 0.44, 1.38)),
      interiorMat
    );
    doorCard.position.set(sx * 0.74, 0.50, -0.05);
    defaultBodyGroup.add(doorCard);

    // Upper Alcantara Shoulder Rail & Carbon Trim Inlay + Ambient Door Strip
    const doorUpper = new THREE.Mesh(
      track(new THREE.BoxGeometry(0.075, 0.085, 1.38)),
      alcantaraMat
    );
    doorUpper.position.set(sx * 0.74, 0.72, -0.05);
    defaultBodyGroup.add(doorUpper);

    const doorInlay = new THREE.Mesh(
      track(new THREE.BoxGeometry(0.02, 0.048, 1.05)),
      carbonMat
    );
    doorInlay.position.set(sx * 0.708, 0.64, -0.04);
    defaultBodyGroup.add(doorInlay);

    const doorLed = new THREE.Mesh(
      track(new THREE.BoxGeometry(0.012, 0.009, 1.02)),
      ambientLedMat
    );
    doorLed.position.set(sx * 0.705, 0.61, -0.04);
    defaultBodyGroup.add(doorLed);

    // Sculpted Leather Armrest + Angled Pull Handle + Window Switch Pod
    const armrest = new THREE.Mesh(
      track(new THREE.BoxGeometry(0.09, 0.055, 0.58)),
      leatherSaddleMat
    );
    armrest.position.set(sx * 0.70, 0.49, -0.06);
    defaultBodyGroup.add(armrest);

    const grabHandle = new THREE.Mesh(
      track(new THREE.BoxGeometry(0.042, 0.032, 0.24)),
      brushedMetalMat
    );
    grabHandle.position.set(sx * 0.68, 0.55, 0.08);
    grabHandle.rotation.x = 0.26;
    defaultBodyGroup.add(grabHandle);

    const latch = new THREE.Mesh(
      track(new THREE.BoxGeometry(0.018, 0.028, 0.085)),
      chromeMat
    );
    latch.position.set(sx * 0.705, 0.64, 0.22);
    defaultBodyGroup.add(latch);

    const switchPod = new THREE.Mesh(
      track(new THREE.BoxGeometry(0.045, 0.016, 0.14)),
      trimMat
    );
    switchPod.position.set(sx * 0.695, 0.522, 0.10);
    defaultBodyGroup.add(switchPod);

    // Door Woofer Speaker + A-Pillar Tweeter Pod
    const wooferCone = new THREE.Mesh(wooferConeGeo, speakerGrilleMat);
    wooferCone.position.set(sx * 0.706, 0.37, 0.34);
    defaultBodyGroup.add(wooferCone);

    const wooferRing = new THREE.Mesh(wooferRingGeo, brushedMetalMat);
    wooferRing.position.set(sx * 0.702, 0.37, 0.34);
    defaultBodyGroup.add(wooferRing);

    const tweeterPod = new THREE.Mesh(
      track(new THREE.CylinderGeometry(0.026, 0.03, 0.024, 14)),
      speakerGrilleMat
    );
    tweeterPod.rotation.z = inner * 1.1;
    tweeterPod.position.set(sx * 0.66, 0.85, 0.58);
    defaultBodyGroup.add(tweeterPod);

    // Brushed Aluminum Door Sill Scuff Plate
    const sillPlate = new THREE.Mesh(
      track(new THREE.BoxGeometry(0.08, 0.014, 0.86)),
      brushedMetalMat
    );
    sillPlate.position.set(sx * 0.77, 0.255, -0.02);
    defaultBodyGroup.add(sillPlate);
  }

  // Alcantara Roof Headliner, Sun Visors, Map Light Console & Stalked Rearview Mirror
  const headliner = new THREE.Mesh(
    track(new THREE.BoxGeometry(1.28, 0.02, 1.28)),
    leatherSaddleMat
  );
  headliner.position.set(0, 1.216, -0.24);
  defaultBodyGroup.add(headliner);

  const overheadConsole = new THREE.Mesh(
    track(new THREE.BoxGeometry(0.24, 0.032, 0.22)),
    trimMat
  );
  overheadConsole.position.set(0, 1.198, 0.20);
  defaultBodyGroup.add(overheadConsole);

  for (const lx of [-0.055, 0.055]) {
    const mapLight = new THREE.Mesh(
      track(new THREE.BoxGeometry(0.055, 0.008, 0.045)),
      drlMat
    );
    mapLight.position.set(lx, 1.181, 0.22);
    defaultBodyGroup.add(mapLight);
  }

  for (const vx of [-0.33, 0.33]) {
    const visor = new THREE.Mesh(
      track(new THREE.BoxGeometry(0.38, 0.022, 0.14)),
      leatherSaddleMat
    );
    visor.position.set(vx, 1.175, 0.33);
    visor.rotation.x = 0.28;
    defaultBodyGroup.add(visor);
  }

  const mirrorStalk = new THREE.Mesh(
    track(new THREE.CylinderGeometry(0.011, 0.013, 0.08, 10)),
    trimMat
  );
  mirrorStalk.position.set(0, 1.165, 0.37);
  mirrorStalk.rotation.x = -0.45;
  defaultBodyGroup.add(mirrorStalk);

  const rearViewMirror = new THREE.Mesh(
    track(new THREE.BoxGeometry(0.21, 0.054, 0.028)),
    trimMat
  );
  rearViewMirror.position.set(0, 1.132, 0.35);
  defaultBodyGroup.add(rearViewMirror);

  const rearViewGlass = new THREE.Mesh(
    track(new THREE.PlaneGeometry(0.194, 0.042)),
    mirrorMat
  );
  rearViewGlass.position.set(0, 1.132, 0.335);
  rearViewGlass.rotation.y = Math.PI;
  defaultBodyGroup.add(rearViewGlass);

  // Sculpted Center Tunnel, Waterfall Control Stack, Climate Dials, Engine Start Button & Mechanical Handbrake
  const centerConsole = new THREE.Mesh(
    track(new THREE.BoxGeometry(0.30, 0.24, 1.34)),
    interiorMat
  );
  centerConsole.position.set(0, 0.47, -0.02);
  defaultBodyGroup.add(centerConsole);

  const consoleTopDeck = new THREE.Mesh(
    track(new THREE.BoxGeometry(0.24, 0.022, 0.88)),
    carbonMat
  );
  consoleTopDeck.position.set(0, 0.592, 0.14);
  defaultBodyGroup.add(consoleTopDeck);

  for (const kx of [-0.155, 0.155]) {
    const kneePad = new THREE.Mesh(
      track(new THREE.BoxGeometry(0.036, 0.15, 0.58)),
      leatherSaddleMat
    );
    kneePad.position.set(kx, 0.51, 0.22);
    defaultBodyGroup.add(kneePad);

    const piping = new THREE.Mesh(
      track(new THREE.BoxGeometry(0.012, 0.014, 0.86)),
      paintMat
    );
    piping.position.set(kx * 0.86, 0.596, 0.14);
    defaultBodyGroup.add(piping);
  }

  // Angled Center Stack Waterfall + Infotainment Bezel + Physical Climate Dials + Start/Stop Button
  const centerStack = new THREE.Mesh(
    track(new THREE.BoxGeometry(0.28, 0.26, 0.11)),
    interiorMat
  );
  centerStack.position.set(0, 0.69, 0.38);
  centerStack.rotation.x = 0.26;
  defaultBodyGroup.add(centerStack);

  const infotainBezel = new THREE.Mesh(
    track(new THREE.BoxGeometry(0.245, 0.158, 0.02)),
    carbonMat
  );
  infotainBezel.position.set(0, 0.78, 0.428);
  infotainBezel.rotation.x = 0.22;
  defaultBodyGroup.add(infotainBezel);

  for (const dx of [-0.072, 0.072]) {
    const dial = new THREE.Mesh(
      track(new THREE.CylinderGeometry(0.022, 0.024, 0.024, 18)),
      brushedMetalMat
    );
    dial.rotation.x = -Math.PI / 2 + 0.26;
    dial.position.set(dx, 0.655, 0.345);
    defaultBodyGroup.add(dial);

    const dialFace = new THREE.Mesh(
      track(new THREE.CircleGeometry(0.016, 16)),
      trimMat
    );
    dialFace.rotation.y = Math.PI;
    dialFace.rotation.x = -0.26;
    dialFace.position.set(dx, 0.659, 0.332);
    defaultBodyGroup.add(dialFace);
  }

  // Tactile Toggle Switch Bank + Glowing Hazard Triangle Switch + Engine Start/Stop Button
  for (let i = 0; i < 4; i++) {
    const sw = new THREE.Mesh(
      track(new THREE.BoxGeometry(0.012, 0.018, 0.018)),
      brushedMetalMat
    );
    sw.position.set(-0.045 + i * 0.03, 0.618, 0.33);
    defaultBodyGroup.add(sw);
  }
  const hazardSwitch = new THREE.Mesh(
    track(new THREE.BoxGeometry(0.028, 0.018, 0.016)),
    hazardMat
  );
  hazardSwitch.position.set(0, 0.656, 0.34);
  hazardSwitch.rotation.x = 0.26;
  defaultBodyGroup.add(hazardSwitch);

  const startRing = new THREE.Mesh(
    track(new THREE.CylinderGeometry(0.021, 0.023, 0.016, 18)),
    brushedMetalMat
  );
  startRing.position.set(0.088, 0.60, 0.34);
  defaultBodyGroup.add(startRing);

  const startBtn = new THREE.Mesh(
    track(new THREE.CylinderGeometry(0.016, 0.016, 0.02, 18)),
    startBtnMat
  );
  startBtn.position.set(0.088, 0.602, 0.34);
  defaultBodyGroup.add(startBtn);

  // Shifter H-Gate Plate + Pleated Alcantara Boot + Recessed Cupholders + Padded Armrest
  const gatePlate = new THREE.Mesh(
    track(new THREE.BoxGeometry(0.135, 0.016, 0.165)),
    brushedMetalMat
  );
  gatePlate.position.set(0, 0.60, 0.20);
  defaultBodyGroup.add(gatePlate);

  const gateRecess = new THREE.Mesh(
    track(new THREE.BoxGeometry(0.105, 0.018, 0.13)),
    trimMat
  );
  gateRecess.position.set(0, 0.602, 0.20);
  defaultBodyGroup.add(gateRecess);

  const shifterBoot = new THREE.Mesh(
    track(new THREE.ConeGeometry(0.052, 0.068, 12)),
    alcantaraMat
  );
  shifterBoot.position.set(0, 0.625, 0.20);
  defaultBodyGroup.add(shifterBoot);

  // Dual Recessed Cupholders & Padded Center Armrest Lid
  for (const cz of [-0.01, -0.10]) {
    const cupRing = new THREE.Mesh(
      track(new THREE.TorusGeometry(0.036, 0.005, 8, 18)),
      brushedMetalMat
    );
    cupRing.rotation.x = Math.PI / 2;
    cupRing.position.set(-0.04, 0.604, cz);
    defaultBodyGroup.add(cupRing);

    const cupWell = new THREE.Mesh(
      track(new THREE.CylinderGeometry(0.034, 0.032, 0.02, 16)),
      trimMat
    );
    cupWell.position.set(-0.04, 0.595, cz);
    defaultBodyGroup.add(cupWell);
  }

  const centerArmrest = new THREE.Mesh(
    track(new THREE.BoxGeometry(0.24, 0.055, 0.42)),
    leatherSaddleMat
  );
  centerArmrest.position.set(0, 0.615, -0.38);
  defaultBodyGroup.add(centerArmrest);

  // Animated Mechanical Drift Handbrake Lever (pivots up when handbrake is pulled)
  const handbrakePivot = new THREE.Group();
  handbrakePivot.position.set(0.095, 0.60, -0.08);
  defaultBodyGroup.add(handbrakePivot);

  const hbBaseBoot = new THREE.Mesh(
    track(new THREE.BoxGeometry(0.045, 0.025, 0.11)),
    alcantaraMat
  );
  hbBaseBoot.position.set(0, 0.005, 0.05);
  handbrakePivot.add(hbBaseBoot);

  const hbShaft = new THREE.Mesh(
    track(new THREE.CylinderGeometry(0.01, 0.012, 0.14, 10)),
    brushedMetalMat
  );
  hbShaft.rotation.x = Math.PI / 2 - 0.18;
  hbShaft.position.set(0, 0.035, 0.08);
  handbrakePivot.add(hbShaft);

  const hbGrip = new THREE.Mesh(
    track(new THREE.CylinderGeometry(0.018, 0.016, 0.12, 12)),
    leatherSaddleMat
  );
  hbGrip.rotation.x = Math.PI / 2 - 0.18;
  hbGrip.position.set(0, 0.056, 0.18);
  handbrakePivot.add(hbGrip);

  const hbReleaseBtn = new THREE.Mesh(
    track(new THREE.CylinderGeometry(0.009, 0.009, 0.02, 10)),
    chromeMat
  );
  hbReleaseBtn.rotation.x = Math.PI / 2 - 0.18;
  hbReleaseBtn.position.set(0, 0.068, 0.245);
  handbrakePivot.add(hbReleaseBtn);

  // Bolstered Front Racing Bucket Seats (Rails, Thigh Cushion, Side Bolsters, Harness Pass-Throughs, Seatbelts)
  for (const sx of [-0.37, 0.37]) {
    const seatGroup = new THREE.Group();
    seatGroup.position.set(sx, 0.32, -0.22);

    for (const rx of [-0.14, 0.14]) {
      const rail = new THREE.Mesh(
        track(new THREE.BoxGeometry(0.028, 0.03, 0.44)),
        brushedMetalMat
      );
      rail.position.set(rx, -0.045, 0);
      seatGroup.add(rail);
    }

    const cushion = new THREE.Mesh(
      track(new THREE.BoxGeometry(0.42, 0.10, 0.46)),
      alcantaraMat
    );
    seatGroup.add(cushion);

    const insertCushion = new THREE.Mesh(
      track(new THREE.BoxGeometry(0.26, 0.108, 0.36)),
      leatherSaddleMat
    );
    insertCushion.position.set(0, 0.004, 0.02);
    seatGroup.add(insertCushion);

    for (const bx of [-0.20, 0.20]) {
      const thighBolster = new THREE.Mesh(
        track(new THREE.BoxGeometry(0.075, 0.145, 0.45)),
        interiorMat
      );
      thighBolster.position.set(bx, 0.042, 0);
      seatGroup.add(thighBolster);

      const torsoBolster = new THREE.Mesh(
        track(new THREE.BoxGeometry(0.08, 0.54, 0.15)),
        interiorMat
      );
      torsoBolster.position.set(bx, 0.34, -0.14);
      torsoBolster.rotation.x = -0.18;
      seatGroup.add(torsoBolster);

      const stitchPiping = new THREE.Mesh(
        track(new THREE.BoxGeometry(0.015, 0.48, 0.025)),
        paintMat
      );
      stitchPiping.position.set(bx * 0.85, 0.34, -0.08);
      stitchPiping.rotation.x = -0.18;
      seatGroup.add(stitchPiping);
    }

    const backrest = new THREE.Mesh(
      track(new THREE.BoxGeometry(0.36, 0.62, 0.10)),
      alcantaraMat
    );
    backrest.position.set(0, 0.35, -0.17);
    backrest.rotation.x = -0.18;
    seatGroup.add(backrest);

    const lumbarPad = new THREE.Mesh(
      track(new THREE.BoxGeometry(0.24, 0.46, 0.112)),
      leatherSaddleMat
    );
    lumbarPad.position.set(0, 0.32, -0.165);
    lumbarPad.rotation.x = -0.18;
    seatGroup.add(lumbarPad);

    const seatShell = new THREE.Mesh(
      track(new THREE.BoxGeometry(0.38, 0.58, 0.03)),
      carbonMat
    );
    seatShell.position.set(0, 0.35, -0.22);
    seatShell.rotation.x = -0.18;
    seatGroup.add(seatShell);

    const headrest = new THREE.Mesh(
      track(new THREE.BoxGeometry(0.22, 0.20, 0.10)),
      alcantaraMat
    );
    headrest.position.set(0, 0.72, -0.24);
    headrest.rotation.x = -0.14;
    seatGroup.add(headrest);

    // Dual Carbon Harness Pass-Through Bezels + Painted Collar Accent
    for (const hx of [-0.075, 0.075]) {
      const eyelet = new THREE.Mesh(
        track(new THREE.BoxGeometry(0.068, 0.044, 0.112)),
        brushedMetalMat
      );
      eyelet.position.set(hx, 0.57, -0.21);
      eyelet.rotation.x = -0.18;
      seatGroup.add(eyelet);
    }

    const harnessAccent = new THREE.Mesh(
      track(new THREE.BoxGeometry(0.14, 0.036, 0.11)),
      paintMat
    );
    harnessAccent.position.set(0, 0.64, -0.22);
    seatGroup.add(harnessAccent);

    // Seatbelt Latch Receiver on Tunnel Side
    const buckle = new THREE.Mesh(
      track(new THREE.BoxGeometry(0.036, 0.065, 0.045)),
      startBtnMat
    );
    buckle.position.set(sx > 0 ? -0.23 : 0.23, 0.11, -0.12);
    seatGroup.add(buckle);

    defaultBodyGroup.add(seatGroup);
  }

  // 2+2 Rear Sport Bucket Seats, Titanium Roll/Harness Bar & Rear Subwoofer Parcel Shelf
  for (const rx of [-0.34, 0.34]) {
    const rearCushion = new THREE.Mesh(
      track(new THREE.BoxGeometry(0.46, 0.10, 0.42)),
      interiorMat
    );
    rearCushion.position.set(rx, 0.32, -0.82);
    defaultBodyGroup.add(rearCushion);

    const rearInsert = new THREE.Mesh(
      track(new THREE.BoxGeometry(0.32, 0.106, 0.34)),
      leatherSaddleMat
    );
    rearInsert.position.set(rx, 0.324, -0.81);
    defaultBodyGroup.add(rearInsert);

    const rearBack = new THREE.Mesh(
      track(new THREE.BoxGeometry(0.44, 0.46, 0.10)),
      alcantaraMat
    );
    rearBack.position.set(rx, 0.56, -1.04);
    rearBack.rotation.x = -0.24;
    defaultBodyGroup.add(rearBack);

    const rearHeadrest = new THREE.Mesh(
      track(new THREE.BoxGeometry(0.20, 0.15, 0.085)),
      leatherSaddleMat
    );
    rearHeadrest.position.set(rx, 0.83, -1.11);
    rearHeadrest.rotation.x = -0.18;
    defaultBodyGroup.add(rearHeadrest);
  }

  const rearShelf = new THREE.Mesh(
    track(new THREE.BoxGeometry(1.34, 0.04, 0.34)),
    alcantaraMat
  );
  rearShelf.position.set(0, 0.76, -1.24);
  defaultBodyGroup.add(rearShelf);

  for (const sx of [-0.36, 0.36]) {
    const rearSpeaker = new THREE.Mesh(
      track(new THREE.CylinderGeometry(0.11, 0.11, 0.015, 18)),
      speakerGrilleMat
    );
    rearSpeaker.position.set(sx, 0.782, -1.24);
    defaultBodyGroup.add(rearSpeaker);
  }

  // Brushed Titanium Half-Cage / Harness Bar behind front seats
  const harnessBar = new THREE.Mesh(
    track(new THREE.CylinderGeometry(0.022, 0.022, 1.18, 12)),
    brushedMetalMat
  );
  harnessBar.rotation.z = Math.PI / 2;
  harnessBar.position.set(0, 0.78, -0.60);
  defaultBodyGroup.add(harnessBar);

  for (const hx of [-0.56, 0.56]) {
    const upright = new THREE.Mesh(
      track(new THREE.CylinderGeometry(0.022, 0.022, 0.52, 12)),
      brushedMetalMat
    );
    upright.position.set(hx, 0.54, -0.60);
    defaultBodyGroup.add(upright);

    const rearBrace = new THREE.Mesh(
      track(new THREE.CylinderGeometry(0.019, 0.019, 0.62, 12)),
      brushedMetalMat
    );
    rearBrace.position.set(hx * 0.88, 0.61, -0.85);
    rearBrace.rotation.x = 0.82;
    defaultBodyGroup.add(rearBrace);
  }

  // Live 1024x512 HD Cockpit Instrument Cluster Canvas
  const dashCanvas = document.createElement('canvas');
  dashCanvas.width = 1024;
  dashCanvas.height = 512;
  const dashCtx = dashCanvas.getContext('2d')!;
  const dashTexture = track(new THREE.CanvasTexture(dashCanvas));
  dashTexture.colorSpace = THREE.SRGBColorSpace;
  dashTexture.anisotropy = 4;
  const dashScreenMat = track(new THREE.MeshBasicMaterial({ map: dashTexture }));
  const dashScreen = new THREE.Mesh(
    track(new THREE.PlaneGeometry(0.36, 0.165)),
    dashScreenMat
  );
  dashScreen.position.set(0.36, 0.815, 0.410);
  dashScreen.rotation.y = Math.PI;
  dashScreen.rotation.x = -0.15;
  defaultBodyGroup.add(dashScreen);

  // Center Console 512x320 GT Telemetry & Infotainment Screen
  const infotainCanvas = document.createElement('canvas');
  infotainCanvas.width = 512;
  infotainCanvas.height = 320;
  const infotainCtx = infotainCanvas.getContext('2d')!;
  const infotainTex = track(new THREE.CanvasTexture(infotainCanvas));
  infotainTex.colorSpace = THREE.SRGBColorSpace;
  infotainTex.anisotropy = 4;
  const infotainScreen = new THREE.Mesh(
    track(new THREE.PlaneGeometry(0.22, 0.135)),
    track(new THREE.MeshBasicMaterial({ map: infotainTex }))
  );
  infotainScreen.position.set(0, 0.78, 0.410);
  infotainScreen.rotation.y = Math.PI;
  infotainScreen.rotation.x = -0.22;
  defaultBodyGroup.add(infotainScreen);

  // Sculpted Flat-Bottom Motorsport Steering Wheel + Carbon Paddle Shifters + Animated Column Stalks
  const steeringColumn = new THREE.Mesh(
    track(new THREE.CylinderGeometry(0.044, 0.054, 0.24, 14)),
    trimMat
  );
  steeringColumn.rotation.x = Math.PI / 2 - 0.32;
  steeringColumn.position.set(0.36, 0.74, 0.38);
  defaultBodyGroup.add(steeringColumn);

  const leftStalkPivot = new THREE.Group();
  leftStalkPivot.position.set(0.405, 0.76, 0.345);
  defaultBodyGroup.add(leftStalkPivot);
  const leftStalkArm = new THREE.Mesh(
    track(new THREE.CylinderGeometry(0.007, 0.009, 0.11, 8)),
    trimMat
  );
  leftStalkArm.rotation.z = Math.PI / 2;
  leftStalkArm.position.x = 0.055;
  leftStalkPivot.add(leftStalkArm);

  const rightStalkArm = new THREE.Mesh(
    track(new THREE.CylinderGeometry(0.007, 0.009, 0.105, 8)),
    trimMat
  );
  rightStalkArm.rotation.z = Math.PI / 2;
  rightStalkArm.position.set(0.265, 0.76, 0.345);
  defaultBodyGroup.add(rightStalkArm);

  const steeringWheel = new THREE.Group();
  steeringWheel.position.set(0.36, 0.77, 0.28);
  steeringWheel.rotation.x = -0.32;
  defaultBodyGroup.add(steeringWheel);

  // Curved upper/side Alcantara arc + straight carbon flat-bottom grip + 10/2 thumb bolsters
  const wheelArc = new THREE.Mesh(
    track(new THREE.TorusGeometry(0.165, 0.022, 14, 30, Math.PI * 1.48)),
    alcantaraMat
  );
  wheelArc.rotation.z = -Math.PI * 0.24;
  steeringWheel.add(wheelArc);

  const flatBottomBar = new THREE.Mesh(
    track(new THREE.BoxGeometry(0.225, 0.034, 0.038)),
    carbonMat
  );
  flatBottomBar.position.set(0, -0.146, 0);
  steeringWheel.add(flatBottomBar);

  for (const gx of [-0.148, 0.148]) {
    const thumbGrip = new THREE.Mesh(
      track(new THREE.BoxGeometry(0.036, 0.068, 0.044)),
      leatherSaddleMat
    );
    thumbGrip.position.set(gx, 0.048, 0);
    thumbGrip.rotation.z = gx > 0 ? 0.32 : -0.32;
    steeringWheel.add(thumbGrip);
  }

  const wheelHub = new THREE.Mesh(
    track(new THREE.CylinderGeometry(0.056, 0.06, 0.038, 16)),
    interiorMat
  );
  wheelHub.rotation.x = Math.PI / 2;
  steeringWheel.add(wheelHub);

  const hubEmblemRing = new THREE.Mesh(
    track(new THREE.TorusGeometry(0.025, 0.004, 8, 18)),
    brushedMetalMat
  );
  hubEmblemRing.position.z = -0.02;
  steeringWheel.add(hubEmblemRing);

  for (const angle of [0, Math.PI, -Math.PI / 2]) {
    const spoke = new THREE.Mesh(
      track(new THREE.BoxGeometry(0.135, 0.028, 0.018)),
      brushedMetalMat
    );
    spoke.position.set(Math.cos(angle) * 0.078, Math.sin(angle) * 0.078, 0);
    spoke.rotation.z = angle;
    steeringWheel.add(spoke);
  }

  // Multi-function thumb button pods & Carbon Paddle Shifters (- / +)
  for (const sx of [-1, 1]) {
    const thumbPod = new THREE.Mesh(
      track(new THREE.BoxGeometry(0.034, 0.036, 0.022)),
      trimMat
    );
    thumbPod.position.set(sx * 0.095, 0.005, -0.01);
    steeringWheel.add(thumbPod);

    const paddle = new THREE.Mesh(
      track(new THREE.BoxGeometry(0.038, 0.098, 0.01)),
      carbonMat
    );
    paddle.position.set(sx * 0.105, 0.018, 0.028);
    paddle.rotation.z = sx * -0.14;
    steeringWheel.add(paddle);
  }

  const topStripe = new THREE.Mesh(
    track(new THREE.BoxGeometry(0.024, 0.048, 0.048)),
    paintMat
  );
  topStripe.position.set(0, 0.165, 0);
  steeringWheel.add(topStripe);

  // Animated Manual Gear Shifter Stick
  const shifterStick = new THREE.Group();
  shifterStick.position.set(0, 0.59, 0.20);
  defaultBodyGroup.add(shifterStick);

  const shifterShaft = new THREE.Mesh(
    track(new THREE.CylinderGeometry(0.01, 0.012, 0.14, 10)),
    brushedMetalMat
  );
  shifterShaft.position.y = 0.07;
  shifterStick.add(shifterShaft);

  const shifterKnob = new THREE.Mesh(
    track(new THREE.SphereGeometry(0.028, 14, 14)),
    carbonMat
  );
  shifterKnob.position.y = 0.145;
  shifterStick.add(shifterKnob);

  const knobCollar = new THREE.Mesh(
    track(new THREE.CylinderGeometry(0.015, 0.015, 0.016, 12)),
    paintMat
  );
  knobCollar.position.y = 0.122;
  shifterStick.add(knobCollar);

  // Subtle Cabin Dome Fill Light (no shadow cost; keeps cockpit materials legible day & night)
  if (!isSoftwareGl) {
    const cabinFill = new THREE.PointLight(0xe2e8f0, 0.45, 2.3, 1.6);
    cabinFill.position.set(0, 0.56, 0.06);
    bodyRollGroup.add(cabinFill);
  }

  // Driver Eye Mount for Cockpit Camera (aligned with -0.56 body offset)
  const cockpitHeadMount = new THREE.Object3D();
  cockpitHeadMount.position.set(0.36, 0.50, -0.04);
  bodyRollGroup.add(cockpitHeadMount);

  // 4. Multi-Element Projector Headlights & 3D LED Taillights
  const bezelRear = new THREE.Mesh(
    track(new THREE.BoxGeometry(1.74, 0.14, 0.055)),
    trimMat
  );
  bezelRear.position.set(0, 0.61, -2.26);
  defaultBodyGroup.add(bezelRear);

  const tailBar = new THREE.Mesh(
    track(new THREE.BoxGeometry(1.66, 0.026, 0.064)),
    brakeLightMat
  );
  tailBar.position.set(0, 0.642, -2.266);
  defaultBodyGroup.add(tailBar);

  // Central F1-style diffuser brake beacon
  const diffuserLamp = new THREE.Mesh(
    track(new THREE.BoxGeometry(0.11, 0.07, 0.06)),
    brakeLightMat
  );
  diffuserLamp.position.set(0, 0.20, -2.27);
  defaultBodyGroup.add(diffuserLamp);

  const projRingGeo = track(new THREE.TorusGeometry(0.028, 0.006, 8, 16));
  const projLensGeo = track(new THREE.CylinderGeometry(0.022, 0.022, 0.03, 12));
  projLensGeo.rotateX(Math.PI / 2);

  for (const sx of [-0.66, 0.66]) {
    const hlHousing = new THREE.Mesh(
      track(new THREE.BoxGeometry(0.36, 0.135, 0.075)),
      trimMat
    );
    hlHousing.position.set(sx, 0.50, 2.26);
    defaultBodyGroup.add(hlHousing);

    // Dual Bi-LED Projector Lenses inside housing
    for (const px of [-0.07, 0.07]) {
      const bezelRing = new THREE.Mesh(projRingGeo, chromeMat);
      bezelRing.position.set(sx + px, 0.515, 2.299);
      defaultBodyGroup.add(bezelRing);

      const lens = new THREE.Mesh(projLensGeo, headlightMat);
      lens.position.set(sx + px, 0.515, 2.288);
      defaultBodyGroup.add(lens);
    }

    // L-shaped DRL Signature Blade
    const drl = new THREE.Mesh(
      track(new THREE.BoxGeometry(0.33, 0.02, 0.082)),
      drlMat
    );
    drl.position.set(sx, 0.452, 2.27);
    defaultBodyGroup.add(drl);

    // Twin Tail Light LED Blades
    const tl = new THREE.Mesh(
      track(new THREE.BoxGeometry(0.38, 0.055, 0.064)),
      brakeLightMat
    );
    tl.position.set(sx, 0.585, -2.268);
    defaultBodyGroup.add(tl);

    const rev = new THREE.Mesh(
      track(new THREE.BoxGeometry(0.15, 0.04, 0.066)),
      reverseLightMat
    );
    rev.position.set(sx * 0.58, 0.56, -2.268);
    defaultBodyGroup.add(rev);
  }

  for (const sz of [2.265, -2.265]) {
    const sigL = new THREE.Mesh(
      track(new THREE.BoxGeometry(0.10, 0.07, 0.078)),
      leftSignalMat
    );
    sigL.position.set(0.83, 0.50, sz);
    defaultBodyGroup.add(sigL);

    const sigR = new THREE.Mesh(
      track(new THREE.BoxGeometry(0.10, 0.07, 0.078)),
      rightSignalMat
    );
    sigR.position.set(-0.83, 0.50, sz);
    defaultBodyGroup.add(sigR);
  }

  const headlightL = new THREE.SpotLight(0xfffbeb, 0, 58, Math.PI / 5, 0.45, 1.4);
  headlightL.position.set(0.65, -0.01, 2.3);
  const targetL = new THREE.Object3D();
  targetL.position.set(0.55, -0.46, 22);
  bodyRollGroup.add(targetL);
  headlightL.target = targetL;
  bodyRollGroup.add(headlightL);

  const headlightR = new THREE.SpotLight(0xfffbeb, 0, 58, Math.PI / 5, 0.45, 1.4);
  headlightR.position.set(-0.65, -0.01, 2.3);
  const targetR = new THREE.Object3D();
  targetR.position.set(-0.55, -0.46, 22);
  bodyRollGroup.add(targetR);
  headlightR.target = targetR;
  bodyRollGroup.add(headlightR);

  // Soft Contact Shadow beneath chassis resting on ground plane
  const shadowTex = track(createContactShadowTexture());
  const contactShadow = new THREE.Mesh(
    track(new THREE.PlaneGeometry(2.85, 5.4)),
    track(
      new THREE.MeshBasicMaterial({
        map: shadowTex,
        transparent: true,
        opacity: 0.72,
        depthWrite: false,
      })
    )
  );
  contactShadow.rotation.x = -Math.PI / 2;
  contactShadow.position.y = -0.555;
  root.add(contactShadow);

  scene.add(root);

  // 5. Build 4 Multi-Part Forged Wheel + Cross-Drilled Brake Rotor + Stationary Caliper Assemblies
  const treadTex = track(createTireTreadTexture(4));
  const tireTreadMat = track(
    new THREE.MeshStandardMaterial({
      map: treadTex,
      color: 0xffffff,
      roughness: 0.88,
      metalness: 0.04,
    })
  );
  const sidewallMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x16181d,
      roughness: 0.84,
      metalness: 0.06,
    })
  );
  const rimMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xcbd5e1,
      metalness: 0.68,
      roughness: 0.36,
      envMapIntensity: 0.48,
    })
  );
  const rotorTex = track(createBrakeRotorTexture(4));
  const discMat = track(
    new THREE.MeshStandardMaterial({
      map: rotorTex,
      color: 0xffffff,
      metalness: 0.62,
      roughness: 0.38,
      envMapIntensity: 0.45,
    })
  );
  const caliperMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xdc2626,
      metalness: 0.32,
      roughness: 0.42,
    })
  );

  // Rounded-shoulder Lathe tire profile (outer tread + curved sidewall)
  const tireR = WHEEL_RADIUS;
  const rimR = WHEEL_RADIUS * 0.68;
  const halfW = 0.132;
  const tireProfile = [
    new THREE.Vector2(rimR, -halfW * 0.88),
    new THREE.Vector2(tireR * 0.94, -halfW),
    new THREE.Vector2(tireR, -halfW * 0.84),
    new THREE.Vector2(tireR, halfW * 0.84),
    new THREE.Vector2(tireR * 0.94, halfW),
    new THREE.Vector2(rimR, halfW * 0.88),
  ];
  const tireGeo = track(new THREE.LatheGeometry(tireProfile, 32));
  tireGeo.rotateZ(Math.PI / 2);

  // Tread ring overlay cylinder for crisp directional tread grooves
  const treadBandGeo = track(
    new THREE.CylinderGeometry(tireR + 0.001, tireR + 0.001, halfW * 1.68, 32, 1, true)
  );
  treadBandGeo.rotateZ(Math.PI / 2);

  // Deep-dish forged rim barrel + outer lip ring
  const barrelGeo = track(
    new THREE.CylinderGeometry(rimR, rimR, 0.22, 24, 1, true)
  );
  barrelGeo.rotateZ(Math.PI / 2);

  const rimLipGeo = track(new THREE.TorusGeometry(rimR, 0.015, 10, 28));
  rimLipGeo.rotateY(Math.PI / 2);

  // Cross-drilled brake rotor disc face
  const discFaceGeo = track(new THREE.CircleGeometry(WHEEL_RADIUS * 0.55, 24));
  discFaceGeo.rotateY(Math.PI / 2);

  const spokeGeo = track(new THREE.BoxGeometry(0.022, rimR * 0.94, 0.024));
  const hubGeo = track(new THREE.CylinderGeometry(0.068, 0.068, 0.06, 16));
  hubGeo.rotateZ(Math.PI / 2);

  const lugGeo = track(new THREE.CylinderGeometry(0.011, 0.011, 0.028, 8));
  lugGeo.rotateZ(Math.PI / 2);

  const wheels: THREE.Group[] = [];
  const wheelCalipers: THREE.Group[] = [];
  const defaultWheelGroups: THREE.Group[] = [];
  const customWheelGroups: THREE.Group[] = [];

  for (let i = 0; i < 4; i++) {
    const wg = new THREE.Group();
    const defaultWg = new THREE.Group();
    const customWg = new THREE.Group();
    customWg.visible = false;
    wg.add(defaultWg);
    wg.add(customWg);

    const isLeft = i === 0 || i === 2;
    const outerSide = isLeft ? 1 : -1;

    const tire = new THREE.Mesh(tireGeo, sidewallMat);
    tire.castShadow = true;
    defaultWg.add(tire);

    const tread = new THREE.Mesh(treadBandGeo, tireTreadMat);
    defaultWg.add(tread);

    const barrel = new THREE.Mesh(barrelGeo, trimMat);
    defaultWg.add(barrel);

    const outerLip = new THREE.Mesh(rimLipGeo, chromeMat);
    outerLip.position.x = outerSide * 0.11;
    defaultWg.add(outerLip);

    // Split 5x2 (10-spoke) Forged Y-Spoke Alloy Pattern
    for (let s = 0; s < 5; s++) {
      const baseAngle = (s / 5) * Math.PI * 2;
      for (const offset of [-0.14, 0.14]) {
        const spoke = new THREE.Mesh(spokeGeo, rimMat);
        const a = baseAngle + offset;
        spoke.position.set(
          outerSide * 0.088,
          Math.cos(a) * (rimR * 0.5),
          Math.sin(a) * (rimR * 0.5)
        );
        spoke.rotation.x = a - offset * 0.65;
        defaultWg.add(spoke);
      }
    }

    // Center-Cap + 5 Chrome Lug Nuts
    const hub = new THREE.Mesh(hubGeo, paintMat);
    hub.position.x = outerSide * 0.085;
    defaultWg.add(hub);

    for (let l = 0; l < 5; l++) {
      const la = (l / 5) * Math.PI * 2;
      const lug = new THREE.Mesh(lugGeo, chromeMat);
      lug.position.set(outerSide * 0.098, Math.cos(la) * 0.044, Math.sin(la) * 0.044);
      defaultWg.add(lug);
    }

    // Spinning Cross-Drilled Brake Rotor (faces outward)
    const discFront = new THREE.Mesh(discFaceGeo, discMat);
    discFront.position.x = outerSide * 0.032;
    if (!isLeft) discFront.rotation.y = Math.PI;
    defaultWg.add(discFront);

    scene.add(wg);
    wheels.push(wg);
    defaultWheelGroups.push(defaultWg);
    customWheelGroups.push(customWg);

    // Non-spinning Brake Caliper Assembly mounted on Steering Knuckle
    const calGroup = new THREE.Group();
    const caliperBody = new THREE.Mesh(
      track(new THREE.BoxGeometry(0.08, 0.155, 0.082)),
      caliperMat
    );
    caliperBody.position.set(outerSide * 0.032, 0.055, -0.145);
    calGroup.add(caliperBody);

    const caliperBridge = new THREE.Mesh(
      track(new THREE.BoxGeometry(0.088, 0.036, 0.05)),
      chromeMat
    );
    caliperBridge.position.set(outerSide * 0.034, 0.055, -0.145);
    calGroup.add(caliperBridge);

    scene.add(calGroup);
    wheelCalipers.push(calGroup);
  }

  let dashRedrawAccum = 0;
  let chronoClock = 0;

  const gearOffsets: Record<GearState, [number, number]> = {
    P: [-0.08, -0.08],
    R: [-0.05, -0.04],
    N: [0, 0],
    '1': [0.06, -0.05],
    '2': [-0.06, -0.05],
    '3': [0.06, 0],
    '4': [-0.06, 0],
    '5': [0.06, 0.05],
    '6': [-0.06, 0.05],
  };

  const updateDashCanvas = (t: VehicleTelemetry) => {
    // 1024x512 HD Digital Instrument Cluster
    const bgGrad = dashCtx.createLinearGradient(0, 0, 0, 512);
    bgGrad.addColorStop(0, '#070c18');
    bgGrad.addColorStop(1, '#04070e');
    dashCtx.fillStyle = bgGrad;
    dashCtx.fillRect(0, 0, 1024, 512);

    // Subtle carbon-tech header bar & F1 shift light LEDs
    dashCtx.fillStyle = '#0f172a';
    dashCtx.fillRect(24, 18, 976, 56);
    const totalShiftLeds = 16;
    const rpmFrac = Math.min(1, t.rpm / 7200);
    const activeShift = Math.round(Math.max(0, (rpmFrac - 0.35) / 0.65) * totalShiftLeds);
    for (let i = 0; i < totalShiftLeds; i++) {
      const lx = 128 + i * 48;
      dashCtx.beginPath();
      dashCtx.arc(lx + 14, 46, 11, 0, Math.PI * 2);
      if (i < activeShift) {
        dashCtx.fillStyle = i >= 12 ? '#ef4444' : i >= 8 ? '#f59e0b' : '#22d3ee';
      } else {
        dashCtx.fillStyle = '#1e293b';
      }
      dashCtx.fill();
    }

    // Sweeping Curved Arc Tachometer (Left-Center)
    const cx = 310;
    const cy = 285;
    const radius = 175;
    const startAng = Math.PI * 0.8;
    const sweepAng = Math.PI * 1.4;
    const arcSegs = 36;
    const activeArc = Math.round(rpmFrac * arcSegs);
    for (let s = 0; s < arcSegs; s++) {
      const a0 = startAng + (s / arcSegs) * sweepAng;
      const a1 = a0 + (sweepAng / arcSegs) * 0.72;
      dashCtx.beginPath();
      dashCtx.arc(cx, cy, radius, a0, a1);
      dashCtx.lineWidth = 22;
      if (s < activeArc) {
        dashCtx.strokeStyle = s >= 30 ? '#ef4444' : s >= 23 ? '#f59e0b' : '#38bdf8';
      } else {
        dashCtx.strokeStyle = '#162033';
      }
      dashCtx.stroke();
    }

    // Digital Speed Readout inside Tach Arc
    dashCtx.fillStyle = '#f8fafc';
    dashCtx.font = 'bold 118px monospace';
    dashCtx.textAlign = 'center';
    dashCtx.fillText(Math.round(t.speedKmh).toString().padStart(2, '0'), cx, 308);
    dashCtx.font = 'bold 26px sans-serif';
    dashCtx.fillStyle = '#94a3b8';
    dashCtx.fillText('KM/H', cx, 346);
    dashCtx.font = 'bold 28px monospace';
    dashCtx.fillStyle = t.rpm > 6200 ? '#f87171' : '#38bdf8';
    dashCtx.fillText(`${Math.round(t.rpm)} RPM`, cx, 405);

    // Turn Signal Arrows + Headlight / ABS / Engine Tell-Tales
    dashCtx.font = 'bold 34px sans-serif';
    dashCtx.textAlign = 'center';
    dashCtx.fillStyle = t.leftSignal && t.signalBlinkOn ? '#10b981' : '#1e293b';
    dashCtx.fillText('◀', 64, 58);
    dashCtx.fillStyle = t.rightSignal && t.signalBlinkOn ? '#10b981' : '#1e293b';
    dashCtx.fillText('▶', 960, 58);

    // Right-Side Framed Gear Indicator Card
    dashCtx.fillStyle = '#0f172a';
    dashCtx.fillRect(585, 118, 196, 196);
    const gearColor =
      t.gear === 'R' ? '#f59e0b' : t.gear === 'P' ? '#ef4444' : '#38bdf8';
    dashCtx.strokeStyle = gearColor;
    dashCtx.lineWidth = 5;
    dashCtx.strokeRect(585, 118, 196, 196);
    dashCtx.fillStyle = gearColor;
    dashCtx.font = 'bold 132px monospace';
    dashCtx.fillText(t.gear, 683, 256);

    // Fuel & Coolant Temp Gauges + Live Pedal Telemetry Bars (Right Column)
    const drawMiniBar = (
      label: string,
      pct: number,
      x: number,
      y: number,
      w: number,
      color: string
    ) => {
      dashCtx.fillStyle = '#94a3b8';
      dashCtx.font = 'bold 20px monospace';
      dashCtx.textAlign = 'left';
      dashCtx.fillText(label, x, y);
      dashCtx.fillStyle = '#1e293b';
      dashCtx.fillRect(x, y + 10, w, 16);
      dashCtx.fillStyle = color;
      dashCtx.fillRect(x, y + 10, Math.max(0, Math.min(1, pct)) * w, 16);
    };

    drawMiniBar(`FUEL ${Math.round(t.fuelPct)}%`, t.fuelPct / 100, 815, 134, 175, t.fuelPct < 15 ? '#ef4444' : '#38bdf8');
    drawMiniBar(`TEMP ${Math.round(t.engineTempC)}C`, (t.engineTempC - 40) / 80, 815, 196, 175, t.engineTempC > 106 ? '#ef4444' : '#10b981');
    drawMiniBar('THROTTLE', t.throttle, 815, 258, 175, '#10b981');
    drawMiniBar('BRAKE', t.brake, 815, 320, 175, '#ef4444');
    drawMiniBar('CLUTCH', t.clutch, 815, 382, 175, '#f59e0b');

    // Bottom Status Strip (HB / ABS / LIGHTS / ENGINE)
    const drawBadge = (text: string, bx: number, active: boolean, activeBg: string) => {
      dashCtx.fillStyle = active ? activeBg : '#111827';
      dashCtx.fillRect(bx, 444, 118, 42);
      dashCtx.fillStyle = active ? '#0f172a' : '#475569';
      dashCtx.font = 'bold 20px monospace';
      dashCtx.textAlign = 'center';
      dashCtx.fillText(text, bx + 59, 472);
    };
    drawBadge(t.engineRunning ? 'ENG ON' : t.engineStalled ? 'STALL' : 'ENG OFF', 550, t.engineRunning || t.engineStalled, t.engineStalled ? '#ef4444' : '#10b981');
    drawBadge('PARK/HB', 678, t.handbrake, '#ef4444');
    drawBadge('ABS', 806, t.absActive, '#f59e0b');
    if (t.headlights !== 'off') {
      drawBadge(t.headlights === 'high' ? 'HI-BEAM' : 'LO-BEAM', 422, true, t.headlights === 'high' ? '#38bdf8' : '#22c55e');
    } else {
      drawBadge('LIGHTS', 422, false, '#38bdf8');
    }
    dashTexture.needsUpdate = true;

    // 512x320 HD Infotainment GT Telemetry Display
    infotainCtx.fillStyle = '#070b15';
    infotainCtx.fillRect(0, 0, 512, 320);

    // Header
    infotainCtx.fillStyle = '#0f172a';
    infotainCtx.fillRect(0, 0, 512, 44);
    infotainCtx.fillStyle = '#38bdf8';
    infotainCtx.font = 'bold 20px sans-serif';
    infotainCtx.textAlign = 'left';
    infotainCtx.fillText('APEX GT // TELEMETRY', 20, 29);

    // G-Force Friction Circle
    infotainCtx.strokeStyle = '#1e293b';
    infotainCtx.lineWidth = 3;
    infotainCtx.beginPath();
    infotainCtx.arc(138, 180, 96, 0, Math.PI * 2);
    infotainCtx.stroke();
    infotainCtx.beginPath();
    infotainCtx.arc(138, 180, 52, 0, Math.PI * 2);
    infotainCtx.stroke();
    infotainCtx.beginPath();
    infotainCtx.moveTo(42, 180);
    infotainCtx.lineTo(234, 180);
    infotainCtx.moveTo(138, 84);
    infotainCtx.lineTo(138, 276);
    infotainCtx.stroke();

    const gx = Math.max(-84, Math.min(84, t.lateralG * 64));
    const gy = Math.max(-84, Math.min(84, -t.longitudinalG * 64));
    infotainCtx.fillStyle = '#f59e0b';
    infotainCtx.beginPath();
    infotainCtx.arc(138 + gx, 180 + gy, 11, 0, Math.PI * 2);
    infotainCtx.fill();

    // Telemetry Readouts
    infotainCtx.fillStyle = '#94a3b8';
    infotainCtx.font = 'bold 18px sans-serif';
    infotainCtx.fillText('SURFACE', 274, 90);
    infotainCtx.fillStyle = '#38bdf8';
    infotainCtx.font = 'bold 26px monospace';
    infotainCtx.fillText(t.surfaceType.replace('_', ' ').toUpperCase(), 274, 122);

    infotainCtx.fillStyle = '#94a3b8';
    infotainCtx.font = 'bold 18px sans-serif';
    infotainCtx.fillText('CLUTCH BITE', 274, 166);
    infotainCtx.fillStyle = '#e2e8f0';
    infotainCtx.font = 'bold 26px monospace';
    infotainCtx.fillText(`${t.clutchBitePct}%`, 274, 198);

    infotainCtx.fillStyle = '#94a3b8';
    infotainCtx.font = 'bold 18px sans-serif';
    infotainCtx.fillText('WHEEL SLIP', 274, 240);
    infotainCtx.fillStyle = t.wheelSlip > 0.3 ? '#f59e0b' : '#10b981';
    infotainCtx.font = 'bold 26px monospace';
    infotainCtx.fillText(`${Math.round(t.wheelSlip * 100)}%`, 274, 272);

    infotainCtx.fillStyle = '#64748b';
    infotainCtx.font = '18px monospace';
    infotainCtx.fillText(`ODO ${t.odometerKm.toFixed(1)} KM`, 274, 304);
    infotainTex.needsUpdate = true;
  };

  // Draw initial gauge state immediately so windshield views show live screens on frame 1
  updateDashCanvas({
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
    handbrake: true,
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
    timeOfDayHours: 12.5,
    playerOnFoot: false,
    nearCar: true,
    distanceToCarM: 0,
  });

  const setPaintColor = (hex: string) => {
    try {
      paintMat.color.set(hex);
    } catch {
      paintMat.color.set('#c81e1e');
    }
  };

  const updateFromTelemetry = (t: VehicleTelemetry, dt: number, inCockpit: boolean) => {
    steeringWheel.rotation.z = THREE.MathUtils.degToRad(t.steeringWheelDeg);

    // Animate footwell pedals, manual shifter, mechanical handbrake lever, and turn-signal stalk
    clutchPedalPivot.rotation.x = THREE.MathUtils.damp(
      clutchPedalPivot.rotation.x,
      t.clutch * 0.42,
      18,
      dt
    );
    brakePedalPivot.rotation.x = THREE.MathUtils.damp(
      brakePedalPivot.rotation.x,
      t.brake * 0.36,
      18,
      dt
    );
    throttlePedalPivot.rotation.x = THREE.MathUtils.damp(
      throttlePedalPivot.rotation.x,
      t.throttle * 0.42,
      18,
      dt
    );

    const targetHbAngle = t.handbrake ? 0.38 : 0.0;
    handbrakePivot.rotation.x = THREE.MathUtils.damp(
      handbrakePivot.rotation.x,
      targetHbAngle,
      14,
      dt
    );

    const stalkTarget = t.leftSignal ? -0.22 : t.rightSignal ? 0.22 : 0;
    leftStalkPivot.rotation.z = THREE.MathUtils.damp(
      leftStalkPivot.rotation.z,
      stalkTarget,
      16,
      dt
    );

    if (t.engineRunning) {
      chronoClock = (chronoClock + dt * 0.4) % (Math.PI * 2);
      chronoNeedlePivot.rotation.z = -chronoClock;
    }

    startBtnMat.emissive.setHex(
      t.engineRunning ? 0x10b981 : t.engineCranking ? 0xf59e0b : 0xef4444
    );
    startBtnMat.emissiveIntensity = t.engineRunning ? 0.9 : t.engineCranking ? 1.5 : 0.35;

    const [gx, gz] = gearOffsets[t.gear] ?? [0, 0];
    shifterStick.rotation.x = THREE.MathUtils.damp(shifterStick.rotation.x, gx * 2.5, 16, dt);
    shifterStick.rotation.z = THREE.MathUtils.damp(shifterStick.rotation.z, gz * 2.5, 16, dt);

    const hlLevel = t.headlights === 'high' ? 1.0 : t.headlights === 'low' ? 0.58 : 0.0;
    headlightMat.emissiveIntensity = hlLevel * 3.8;
    drlMat.emissiveIntensity = t.engineRunning || t.headlights !== 'off' ? 2.1 : 0.45;

    if (t.headlights === 'high') {
      headlightL.intensity = isSoftwareGl ? 15 : 28;
      headlightR.intensity = isSoftwareGl ? 15 : 28;
      headlightL.distance = 88;
      headlightR.distance = 88;
      headlightL.angle = Math.PI / 4.2;
      headlightR.angle = Math.PI / 4.2;
    } else if (t.headlights === 'low') {
      headlightL.intensity = isSoftwareGl ? 9 : 16;
      headlightR.intensity = isSoftwareGl ? 9 : 16;
      headlightL.distance = 54;
      headlightR.distance = 54;
      headlightL.angle = Math.PI / 5.5;
      headlightR.angle = Math.PI / 5.5;
    } else {
      headlightL.intensity = 0;
      headlightR.intensity = 0;
    }

    brakeLightMat.emissiveIntensity = t.brakeLights ? 3.8 : t.headlights !== 'off' ? 1.0 : 0.22;
    reverseLightMat.emissiveIntensity = t.reverseLights ? 3.5 : 0;
    leftSignalMat.emissiveIntensity = t.leftSignal && t.signalBlinkOn ? 4.0 : 0;
    rightSignalMat.emissiveIntensity = t.rightSignal && t.signalBlinkOn ? 4.0 : 0;

    // Redraw HD cockpit screens at 20Hz inside cockpit, 6Hz outside for crisp windshield views
    dashRedrawAccum += dt;
    const interval = inCockpit ? 0.05 : 0.16;
    if (dashRedrawAccum >= interval) {
      dashRedrawAccum = 0;
      updateDashCanvas(t);
    }
  };

  const clearCustomMeshes = () => {
    while (customBodyGroup.children.length > 0) {
      const child = customBodyGroup.children[0];
      customBodyGroup.remove(child);
      disposeObject3D(child);
    }
    for (let i = 0; i < 4; i++) {
      const cwg = customWheelGroups[i];
      while (cwg.children.length > 0) {
        const child = cwg.children[0];
        cwg.remove(child);
        disposeObject3D(child);
      }
      cwg.visible = false;
      defaultWheelGroups[i].visible = true;
      wheelCalipers[i].visible = true;
    }
    customBodyGroup.visible = false;
    defaultBodyGroup.visible = true;
  };

  const setCustomVehicle = (
    sourceRoot: THREE.Group | null,
    config: CustomVehicleConfig | null
  ) => {
    clearCustomMeshes();
    if (!sourceRoot || !config || !config.enabled) {
      return;
    }

    const { bodyWrapper, wheelMeshes } = buildCustomBodyAndWheels(sourceRoot, config);
    customBodyGroup.add(bodyWrapper);
    customBodyGroup.visible = true;
    defaultBodyGroup.visible = false;

    const slots: ('fl' | 'fr' | 'rl' | 'rr')[] = ['fl', 'fr', 'rl', 'rr'];
    slots.forEach((slot, idx) => {
      const assignment = config.wheels[slot];
      const customMesh = wheelMeshes[idx];
      if (assignment === '__none__') {
        defaultWheelGroups[idx].visible = false;
        customWheelGroups[idx].visible = false;
        wheelCalipers[idx].visible = false;
      } else if (customMesh) {
        customWheelGroups[idx].add(customMesh);
        customWheelGroups[idx].visible = true;
        defaultWheelGroups[idx].visible = false;
        wheelCalipers[idx].visible = false;
      } else {
        customWheelGroups[idx].visible = false;
        defaultWheelGroups[idx].visible = true;
        wheelCalipers[idx].visible = true;
      }
    });
  };

  const dispose = () => {
    clearCustomMeshes();
    disposables.forEach((d) => d.dispose());
    scene.remove(root);
    wheels.forEach((w) => scene.remove(w));
    wheelCalipers.forEach((c) => scene.remove(c));
  };

  return {
    root,
    bodyRollGroup,
    wheels,
    wheelCalipers,
    steeringWheel,
    shifterStick,
    contactShadow,
    cockpitHeadMount,
    headlightL,
    headlightR,
    setPaintColor,
    setCustomVehicle,
    updateFromTelemetry,
    dispose,
  };
}
