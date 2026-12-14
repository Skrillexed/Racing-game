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
      metalness: 0.78,
      roughness: 0.2,
      clearcoat: 1.0,
      clearcoatRoughness: 0.05,
      envMapIntensity: 1.35,
    })
  );

  const carbonTex = track(createCarbonFiberTexture(4));
  const carbonMat = track(
    new THREE.MeshPhysicalMaterial({
      map: carbonTex,
      color: 0xffffff,
      metalness: 0.25,
      roughness: 0.34,
      clearcoat: 0.9,
      clearcoatRoughness: 0.12,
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

  const glassMat = track(
    new THREE.MeshPhysicalMaterial({
      color: 0x93c5fd,
      metalness: 0.08,
      roughness: 0.04,
      transparent: true,
      opacity: isSoftwareGl ? 0.28 : 0.22,
      clearcoat: 1.0,
      depthWrite: false,
      side: THREE.DoubleSide,
    })
  );

  const mirrorMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xdbeafe,
      metalness: 0.98,
      roughness: 0.04,
    })
  );

  const chromeMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xe2e8f0,
      metalness: 0.94,
      roughness: 0.14,
    })
  );

  const drlMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xf8fafc,
      emissive: 0xe0f2fe,
      emissiveIntensity: 1.4,
      roughness: 0.12,
    })
  );

  const headlightMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xf8fafc,
      emissive: 0xfef9c3,
      emissiveIntensity: 0.3,
      roughness: 0.1,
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

  const bodyExtrude = track(
    new THREE.ExtrudeGeometry(bodyShape, {
      depth: 1.74,
      bevelEnabled: true,
      bevelThickness: 0.045,
      bevelSize: 0.035,
      bevelSegments: 4,
    })
  );
  bodyExtrude.rotateY(-Math.PI / 2);
  bodyExtrude.translate(0.87, 0, 0);
  bodyExtrude.computeVertexNormals();

  const lowerBodyMesh = new THREE.Mesh(bodyExtrude, paintMat);
  lowerBodyMesh.castShadow = true;
  lowerBodyMesh.receiveShadow = true;
  defaultBodyGroup.add(lowerBodyMesh);

  // Inner Dark Chassis Tub (prevents seeing through car across open wheel wells)
  const innerTub = new THREE.Mesh(
    track(new THREE.BoxGeometry(1.16, 0.56, 4.18)),
    trimMat
  );
  innerTub.position.set(0, 0.48, 0.02);
  defaultBodyGroup.add(innerTub);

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

  // 3. Detailed Interior Cockpit + Bolstered Bucket Seats + Pedals + Digital Cluster
  const floorPan = new THREE.Mesh(
    track(new THREE.BoxGeometry(1.44, 0.05, 1.65)),
    alcantaraMat
  );
  floorPan.position.set(0, 0.24, 0.05);
  defaultBodyGroup.add(floorPan);

  const dashCowling = new THREE.Mesh(
    track(new THREE.BoxGeometry(1.44, 0.24, 0.46)),
    alcantaraMat
  );
  dashCowling.position.set(0, 0.74, 0.62);
  defaultBodyGroup.add(dashCowling);

  // Brushed-alloy Driver Footwell Pedals (Clutch, Brake, Gas)
  for (const [px, ph, pw] of [
    [0.50, 0.09, 0.055],
    [0.37, 0.09, 0.068],
    [0.24, 0.12, 0.048],
  ]) {
    const pedal = new THREE.Mesh(
      track(new THREE.BoxGeometry(pw, ph, 0.018)),
      chromeMat
    );
    pedal.position.set(px, 0.36, 0.78);
    pedal.rotation.x = -0.45;
    defaultBodyGroup.add(pedal);
  }

  // Interior Door Cards & Armrests
  for (const sx of [-0.74, 0.74]) {
    const doorCard = new THREE.Mesh(
      track(new THREE.BoxGeometry(0.06, 0.42, 1.35)),
      interiorMat
    );
    doorCard.position.set(sx, 0.50, -0.05);
    defaultBodyGroup.add(doorCard);

    const armrest = new THREE.Mesh(
      track(new THREE.BoxGeometry(0.08, 0.05, 0.55)),
      alcantaraMat
    );
    armrest.position.set(sx * 0.96, 0.48, -0.05);
    defaultBodyGroup.add(armrest);
  }

  // Interior Rearview Mirror
  const rearViewMirror = new THREE.Mesh(
    track(new THREE.BoxGeometry(0.18, 0.045, 0.03)),
    trimMat
  );
  rearViewMirror.position.set(0, 1.15, 0.42);
  defaultBodyGroup.add(rearViewMirror);

  const centerConsole = new THREE.Mesh(
    track(new THREE.BoxGeometry(0.28, 0.22, 1.24)),
    interiorMat
  );
  centerConsole.position.set(0, 0.48, 0.10);
  defaultBodyGroup.add(centerConsole);

  // Shifter H-Gate Plate & Leather Boot
  const gatePlate = new THREE.Mesh(
    track(new THREE.BoxGeometry(0.13, 0.016, 0.15)),
    chromeMat
  );
  gatePlate.position.set(0, 0.595, 0.22);
  defaultBodyGroup.add(gatePlate);

  // Bolstered Racing Bucket Seats (Base, Side Bolsters, Contoured Backrest, Headrest)
  for (const sx of [-0.37, 0.37]) {
    const seatGroup = new THREE.Group();
    seatGroup.position.set(sx, 0.32, -0.22);

    const cushion = new THREE.Mesh(
      track(new THREE.BoxGeometry(0.42, 0.10, 0.46)),
      alcantaraMat
    );
    seatGroup.add(cushion);

    for (const bx of [-0.20, 0.20]) {
      const thighBolster = new THREE.Mesh(
        track(new THREE.BoxGeometry(0.07, 0.14, 0.44)),
        interiorMat
      );
      thighBolster.position.set(bx, 0.04, 0);
      seatGroup.add(thighBolster);

      const torsoBolster = new THREE.Mesh(
        track(new THREE.BoxGeometry(0.075, 0.54, 0.14)),
        interiorMat
      );
      torsoBolster.position.set(bx, 0.34, -0.14);
      torsoBolster.rotation.x = -0.18;
      seatGroup.add(torsoBolster);
    }

    const backrest = new THREE.Mesh(
      track(new THREE.BoxGeometry(0.36, 0.62, 0.10)),
      alcantaraMat
    );
    backrest.position.set(0, 0.35, -0.17);
    backrest.rotation.x = -0.18;
    seatGroup.add(backrest);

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

    const harnessAccent = new THREE.Mesh(
      track(new THREE.BoxGeometry(0.14, 0.045, 0.11)),
      paintMat
    );
    harnessAccent.position.set(0, 0.60, -0.21);
    seatGroup.add(harnessAccent);

    defaultBodyGroup.add(seatGroup);
  }

  // Live 512x256 3D Cockpit Instrument Cluster Canvas
  const dashCanvas = document.createElement('canvas');
  dashCanvas.width = 512;
  dashCanvas.height = 256;
  const dashCtx = dashCanvas.getContext('2d')!;
  const dashTexture = track(new THREE.CanvasTexture(dashCanvas));
  dashTexture.colorSpace = THREE.SRGBColorSpace;
  const dashScreenMat = track(new THREE.MeshBasicMaterial({ map: dashTexture }));
  const dashScreen = new THREE.Mesh(
    track(new THREE.PlaneGeometry(0.36, 0.165)),
    dashScreenMat
  );
  dashScreen.position.set(0.36, 0.815, 0.41);
  dashScreen.rotation.y = Math.PI;
  dashScreen.rotation.x = 0.15;
  defaultBodyGroup.add(dashScreen);

  // Center Console Telemetry Screen
  const infotainCanvas = document.createElement('canvas');
  infotainCanvas.width = 256;
  infotainCanvas.height = 160;
  const infotainCtx = infotainCanvas.getContext('2d')!;
  const infotainTex = track(new THREE.CanvasTexture(infotainCanvas));
  infotainTex.colorSpace = THREE.SRGBColorSpace;
  const infotainScreen = new THREE.Mesh(
    track(new THREE.PlaneGeometry(0.22, 0.135)),
    track(new THREE.MeshBasicMaterial({ map: infotainTex }))
  );
  infotainScreen.position.set(0, 0.78, 0.415);
  infotainScreen.rotation.y = Math.PI;
  infotainScreen.rotation.x = 0.22;
  defaultBodyGroup.add(infotainScreen);

  // Animated 3D Flat-Bottom Racing Steering Wheel + Column
  const steeringColumn = new THREE.Mesh(
    track(new THREE.CylinderGeometry(0.042, 0.05, 0.24, 12)),
    trimMat
  );
  steeringColumn.rotation.x = Math.PI / 2 - 0.32;
  steeringColumn.position.set(0.36, 0.74, 0.38);
  defaultBodyGroup.add(steeringColumn);

  const steeringWheel = new THREE.Group();
  steeringWheel.position.set(0.36, 0.77, 0.28);
  steeringWheel.rotation.x = -0.32;
  defaultBodyGroup.add(steeringWheel);

  const wheelRim = new THREE.Mesh(
    track(new THREE.TorusGeometry(0.165, 0.022, 12, 32)),
    alcantaraMat
  );
  steeringWheel.add(wheelRim);

  const wheelHub = new THREE.Mesh(
    track(new THREE.CylinderGeometry(0.056, 0.056, 0.036, 16)),
    interiorMat
  );
  wheelHub.rotation.x = Math.PI / 2;
  steeringWheel.add(wheelHub);

  for (const angle of [0, Math.PI, -Math.PI / 2]) {
    const spoke = new THREE.Mesh(
      track(new THREE.BoxGeometry(0.15, 0.026, 0.018)),
      chromeMat
    );
    spoke.position.set(Math.cos(angle) * 0.08, Math.sin(angle) * 0.08, 0);
    spoke.rotation.z = angle;
    steeringWheel.add(spoke);
  }
  const topStripe = new THREE.Mesh(
    track(new THREE.BoxGeometry(0.024, 0.048, 0.048)),
    paintMat
  );
  topStripe.position.set(0, 0.165, 0);
  steeringWheel.add(topStripe);

  // Animated Manual Gear Shifter Stick
  const shifterStick = new THREE.Group();
  shifterStick.position.set(0, 0.58, 0.22);
  defaultBodyGroup.add(shifterStick);

  const shifterShaft = new THREE.Mesh(
    track(new THREE.CylinderGeometry(0.01, 0.012, 0.14, 10)),
    chromeMat
  );
  shifterShaft.position.y = 0.07;
  shifterStick.add(shifterShaft);

  const shifterKnob = new THREE.Mesh(
    track(new THREE.SphereGeometry(0.027, 14, 14)),
    carbonMat
  );
  shifterKnob.position.y = 0.145;
  shifterStick.add(shifterKnob);

  // Driver Eye Mount for Cockpit Camera (aligned with -0.56 body offset)
  const cockpitHeadMount = new THREE.Object3D();
  cockpitHeadMount.position.set(0.36, 0.51, -0.02);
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
      color: 0xe2e8f0,
      metalness: 0.94,
      roughness: 0.16,
    })
  );
  const rotorTex = track(createBrakeRotorTexture(4));
  const discMat = track(
    new THREE.MeshStandardMaterial({
      map: rotorTex,
      color: 0xffffff,
      metalness: 0.82,
      roughness: 0.28,
    })
  );
  const caliperMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xdc2626,
      metalness: 0.45,
      roughness: 0.32,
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
    dashCtx.fillStyle = '#070b14';
    dashCtx.fillRect(0, 0, 512, 256);

    const totalSegs = 28;
    const activeSegs = Math.round(Math.min(1, t.rpm / 7200) * totalSegs);
    for (let s = 0; s < totalSegs; s++) {
      const sx = 24 + s * 16.8;
      if (s < activeSegs) {
        dashCtx.fillStyle = s >= 23 ? '#ef4444' : s >= 17 ? '#f59e0b' : '#38bdf8';
      } else {
        dashCtx.fillStyle = '#1e293b';
      }
      dashCtx.fillRect(sx, 20, 12, 26);
    }

    dashCtx.fillStyle = '#f8fafc';
    dashCtx.font = 'bold 92px monospace';
    dashCtx.textAlign = 'left';
    dashCtx.fillText(Math.round(t.speedKmh).toString().padStart(2, '0'), 28, 162);
    dashCtx.font = 'bold 22px sans-serif';
    dashCtx.fillStyle = '#94a3b8';
    dashCtx.fillText('KM/H', 32, 194);

    dashCtx.font = 'bold 24px monospace';
    dashCtx.fillStyle = t.rpm > 6200 ? '#f87171' : '#cbd5e1';
    dashCtx.fillText(`${Math.round(t.rpm)} RPM`, 186, 194);

    dashCtx.fillStyle = '#111827';
    dashCtx.fillRect(364, 72, 122, 118);
    dashCtx.strokeStyle = t.gear === 'R' ? '#f59e0b' : '#38bdf8';
    dashCtx.lineWidth = 4;
    dashCtx.strokeRect(364, 72, 122, 118);
    dashCtx.fillStyle = t.gear === 'R' ? '#f59e0b' : '#38bdf8';
    dashCtx.font = 'bold 80px monospace';
    dashCtx.textAlign = 'center';
    dashCtx.fillText(t.gear, 425, 158);

    dashCtx.font = 'bold 18px monospace';
    dashCtx.textAlign = 'left';
    dashCtx.fillStyle = t.fuelPct < 15 ? '#ef4444' : '#cbd5e1';
    dashCtx.fillText(`FUEL ${Math.round(t.fuelPct)}%`, 28, 236);
    dashCtx.fillStyle = '#cbd5e1';
    dashCtx.fillText(`${Math.round(t.engineTempC)}°C`, 235, 236);
    dashCtx.fillStyle = t.handbrake ? '#ef4444' : '#475569';
    dashCtx.fillText(t.handbrake ? 'PARK/HB' : 'DRIVE', 376, 236);
    dashTexture.needsUpdate = true;

    infotainCtx.fillStyle = '#090e1a';
    infotainCtx.fillRect(0, 0, 256, 160);
    infotainCtx.strokeStyle = '#1e293b';
    infotainCtx.lineWidth = 2;
    infotainCtx.beginPath();
    infotainCtx.arc(76, 80, 52, 0, Math.PI * 2);
    infotainCtx.stroke();
    infotainCtx.beginPath();
    infotainCtx.moveTo(24, 80);
    infotainCtx.lineTo(128, 80);
    infotainCtx.moveTo(76, 28);
    infotainCtx.lineTo(76, 132);
    infotainCtx.stroke();

    const gx = Math.max(-44, Math.min(44, t.lateralG * 34));
    const gy = Math.max(-44, Math.min(44, -t.longitudinalG * 34));
    infotainCtx.fillStyle = '#f59e0b';
    infotainCtx.beginPath();
    infotainCtx.arc(76 + gx, 80 + gy, 7, 0, Math.PI * 2);
    infotainCtx.fill();

    infotainCtx.fillStyle = '#e2e8f0';
    infotainCtx.font = 'bold 16px sans-serif';
    infotainCtx.textAlign = 'left';
    infotainCtx.fillText('SURFACE', 146, 52);
    infotainCtx.fillStyle = '#38bdf8';
    infotainCtx.font = 'bold 15px monospace';
    infotainCtx.fillText(t.surfaceType.replace('_', ' ').toUpperCase(), 146, 76);
    infotainCtx.fillStyle = '#94a3b8';
    infotainCtx.font = '14px monospace';
    infotainCtx.fillText(`ODO ${t.odometerKm.toFixed(1)}`, 146, 114);
    infotainCtx.fillText(`SLIP ${Math.round(t.wheelSlip * 100)}%`, 146, 136);
    infotainTex.needsUpdate = true;
  };

  const setPaintColor = (hex: string) => {
    try {
      paintMat.color.set(hex);
    } catch {
      paintMat.color.set('#c81e1e');
    }
  };

  const updateFromTelemetry = (t: VehicleTelemetry, dt: number, inCockpit: boolean) => {
    steeringWheel.rotation.z = THREE.MathUtils.degToRad(t.steeringWheelDeg);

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

    if (inCockpit) {
      dashRedrawAccum += dt;
      if (dashRedrawAccum >= 0.05) {
        dashRedrawAccum = 0;
        updateDashCanvas(t);
      }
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
