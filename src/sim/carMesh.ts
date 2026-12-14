import * as THREE from 'three';
import { CustomVehicleConfig, GearState, VehicleTelemetry } from '../types/simulator';
import { WHEEL_RADIUS } from './drivetrain';
import { buildCustomBodyAndWheels, disposeObject3D } from './modelImporter';
import { createCarbonFiberTexture, createContactShadowTexture } from './proceduralTextures';

export interface CarVisualRig {
  root: THREE.Group;
  bodyRollGroup: THREE.Group;
  wheels: THREE.Group[];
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
  const customBodyGroup = new THREE.Group();
  customBodyGroup.visible = false;
  bodyRollGroup.add(defaultBodyGroup);
  bodyRollGroup.add(customBodyGroup);

  // Materials
  const paintMat = track(
    new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(initialPaintHex),
      metalness: 0.76,
      roughness: 0.22,
      clearcoat: 1.0,
      clearcoatRoughness: 0.06,
      envMapIntensity: 1.25,
    })
  );

  const carbonTex = track(createCarbonFiberTexture(4));
  const carbonMat = track(
    new THREE.MeshPhysicalMaterial({
      map: carbonTex,
      color: 0xffffff,
      metalness: 0.25,
      roughness: 0.36,
      clearcoat: 0.85,
      clearcoatRoughness: 0.14,
    })
  );

  const trimMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x111318,
      metalness: 0.25,
      roughness: 0.72,
    })
  );

  const interiorMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x1c2028,
      metalness: 0.08,
      roughness: 0.86,
    })
  );

  const alcantaraMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x0f1217,
      metalness: 0.02,
      roughness: 0.96,
    })
  );

  const glassMat = track(
    new THREE.MeshPhysicalMaterial({
      color: 0x93c5fd,
      metalness: 0.08,
      roughness: 0.05,
      transparent: true,
      opacity: isSoftwareGl ? 0.28 : 0.24,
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
      emissiveIntensity: 1.3,
      roughness: 0.12,
    })
  );

  const headlightMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xf8fafc,
      emissive: 0xfef9c3,
      emissiveIntensity: 0.25,
      roughness: 0.12,
    })
  );

  const brakeLightMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x7f1d1d,
      emissive: 0xef4444,
      emissiveIntensity: 0.45,
      roughness: 0.22,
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

  // 1. Sculpted Sports GT Chassis Silhouette (ExtrudeGeometry along X, centered at X=0)
  const bodyShape = new THREE.Shape();
  bodyShape.moveTo(2.28, 0.14);
  bodyShape.lineTo(2.32, 0.34);
  bodyShape.lineTo(2.16, 0.56);
  bodyShape.lineTo(1.16, 0.74);
  bodyShape.lineTo(0.45, 0.77);
  bodyShape.lineTo(-1.84, 0.82);
  bodyShape.lineTo(-2.23, 0.74);
  bodyShape.lineTo(-2.27, 0.30);
  bodyShape.lineTo(-2.12, 0.14);
  bodyShape.lineTo(2.28, 0.14);

  const bodyExtrude = track(
    new THREE.ExtrudeGeometry(bodyShape, {
      depth: 1.72,
      bevelEnabled: true,
      bevelThickness: 0.065,
      bevelSize: 0.055,
      bevelSegments: 4,
    })
  );
  bodyExtrude.rotateY(-Math.PI / 2);
  bodyExtrude.translate(0.86, 0, 0);
  bodyExtrude.computeVertexNormals();

  const lowerBodyMesh = new THREE.Mesh(bodyExtrude, paintMat);
  lowerBodyMesh.castShadow = true;
  lowerBodyMesh.receiveShadow = true;
  defaultBodyGroup.add(lowerBodyMesh);

  // Sculpted Hood Power Dome & Side Intake Accent Blades
  const hoodBulge = new THREE.Mesh(
    track(new THREE.BoxGeometry(1.12, 0.055, 1.08)),
    paintMat
  );
  hoodBulge.position.set(0, 0.70, 1.50);
  hoodBulge.rotation.x = 0.135;
  hoodBulge.castShadow = true;
  defaultBodyGroup.add(hoodBulge);

  const hoodVent = new THREE.Mesh(
    track(new THREE.BoxGeometry(0.62, 0.035, 0.28)),
    carbonMat
  );
  hoodVent.position.set(0, 0.73, 1.44);
  hoodVent.rotation.x = 0.135;
  defaultBodyGroup.add(hoodVent);

  // Wheel Arch Fender Flares + Side Skirts
  const flareGeo = track(new THREE.TorusGeometry(0.42, 0.045, 8, 16, Math.PI));
  flareGeo.rotateY(Math.PI / 2);
  for (const [fx, fz] of [
    [0.89, 1.34],
    [-0.89, 1.34],
    [0.89, -1.34],
    [-0.89, -1.34],
  ]) {
    const flare = new THREE.Mesh(flareGeo, paintMat);
    flare.position.set(fx, 0.34, fz);
    defaultBodyGroup.add(flare);
  }

  // Carbon-Fiber Front Splitter + Aero Canards + Side Rocker Extensions
  const splitter = new THREE.Mesh(
    track(new THREE.BoxGeometry(1.90, 0.05, 4.62)),
    carbonMat
  );
  splitter.position.set(0, 0.10, 0.02);
  splitter.castShadow = true;
  defaultBodyGroup.add(splitter);

  for (const sx of [-0.94, 0.94]) {
    const skirtFin = new THREE.Mesh(
      track(new THREE.BoxGeometry(0.05, 0.11, 2.05)),
      carbonMat
    );
    skirtFin.position.set(sx, 0.14, 0.0);
    defaultBodyGroup.add(skirtFin);

    const canard = new THREE.Mesh(
      track(new THREE.BoxGeometry(0.04, 0.12, 0.24)),
      carbonMat
    );
    canard.position.set(sx, 0.22, 2.18);
    defaultBodyGroup.add(canard);
  }

  // Front Grille Mesh, Lower Intake & Rear Diffuser Fins
  const grille = new THREE.Mesh(
    track(new THREE.BoxGeometry(1.24, 0.21, 0.09)),
    trimMat
  );
  grille.position.set(0, 0.32, 2.32);
  defaultBodyGroup.add(grille);

  for (const dx of [-0.56, -0.28, 0, 0.28, 0.56]) {
    const fin = new THREE.Mesh(
      track(new THREE.BoxGeometry(0.035, 0.13, 0.28)),
      carbonMat
    );
    fin.position.set(dx, 0.16, -2.24);
    defaultBodyGroup.add(fin);
  }

  // Quad Brushed Titanium Exhaust Pipes
  for (const sx of [-0.62, -0.46, 0.46, 0.62]) {
    const exhaust = new THREE.Mesh(
      track(new THREE.CylinderGeometry(0.048, 0.052, 0.2, 12)),
      chromeMat
    );
    exhaust.rotation.x = Math.PI / 2;
    exhaust.position.set(sx, 0.17, -2.30);
    defaultBodyGroup.add(exhaust);
  }

  // Carbon-Fiber Swan-Neck GT Rear Wing Spoiler
  const wingBlade = new THREE.Mesh(
    track(new THREE.BoxGeometry(1.74, 0.04, 0.26)),
    carbonMat
  );
  wingBlade.position.set(0, 0.95, -2.10);
  wingBlade.rotation.x = 0.09;
  wingBlade.castShadow = true;
  defaultBodyGroup.add(wingBlade);

  for (const sx of [-0.87, 0.87]) {
    const endplate = new THREE.Mesh(
      track(new THREE.BoxGeometry(0.03, 0.16, 0.30)),
      carbonMat
    );
    endplate.position.set(sx, 0.94, -2.10);
    defaultBodyGroup.add(endplate);
  }

  for (const sx of [-0.46, 0.46]) {
    const strut = new THREE.Mesh(
      track(new THREE.BoxGeometry(0.045, 0.18, 0.14)),
      trimMat
    );
    strut.position.set(sx, 0.86, -2.07);
    defaultBodyGroup.add(strut);
  }

  // 2. Cabin Roof, Carbon Roof Panel, Pillars & Glass
  const roof = new THREE.Mesh(
    track(new THREE.BoxGeometry(1.36, 0.06, 1.32)),
    carbonMat
  );
  roof.position.set(0, 1.25, -0.24);
  roof.castShadow = true;
  defaultBodyGroup.add(roof);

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

  // Side Aero Mirrors
  for (const sx of [-0.95, 0.95]) {
    const mirrorHousing = new THREE.Mesh(
      track(new THREE.BoxGeometry(0.18, 0.10, 0.14)),
      carbonMat
    );
    mirrorHousing.position.set(sx, 0.80, 0.64);
    defaultBodyGroup.add(mirrorHousing);

    const mirrorGlass = new THREE.Mesh(
      track(new THREE.PlaneGeometry(0.15, 0.08)),
      mirrorMat
    );
    mirrorGlass.position.set(sx, 0.80, 0.568);
    mirrorGlass.rotation.y = Math.PI;
    defaultBodyGroup.add(mirrorGlass);
  }

  // 3. Detailed Interior Cockpit + High-DPI Digital Instrument Cluster
  const dashCowling = new THREE.Mesh(
    track(new THREE.BoxGeometry(1.44, 0.24, 0.46)),
    alcantaraMat
  );
  dashCowling.position.set(0, 0.74, 0.62);
  defaultBodyGroup.add(dashCowling);

  const centerConsole = new THREE.Mesh(
    track(new THREE.BoxGeometry(0.28, 0.22, 1.14)),
    interiorMat
  );
  centerConsole.position.set(0, 0.48, 0.15);
  defaultBodyGroup.add(centerConsole);

  for (const sx of [-0.36, 0.36]) {
    const seatBack = new THREE.Mesh(
      track(new THREE.BoxGeometry(0.42, 0.64, 0.12)),
      interiorMat
    );
    seatBack.position.set(sx, 0.74, -0.35);
    seatBack.rotation.x = -0.18;
    defaultBodyGroup.add(seatBack);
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

  // Animated 3D Flat-Bottom Racing Steering Wheel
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

  // Driver Eye Mount for Cockpit Camera
  const cockpitHeadMount = new THREE.Object3D();
  cockpitHeadMount.position.set(0.36, 1.07, -0.02);
  bodyRollGroup.add(cockpitHeadMount);

  // 4. Exterior Lamps (Recessed Housings, DRL Signatures, Full-Width Tail Bar + Real SpotLights)
  const bezelRear = new THREE.Mesh(
    track(new THREE.BoxGeometry(1.72, 0.13, 0.05)),
    trimMat
  );
  bezelRear.position.set(0, 0.61, -2.26);
  defaultBodyGroup.add(bezelRear);

  const tailBar = new THREE.Mesh(
    track(new THREE.BoxGeometry(1.66, 0.032, 0.058)),
    brakeLightMat
  );
  tailBar.position.set(0, 0.635, -2.265);
  defaultBodyGroup.add(tailBar);

  // Central F1-style diffuser brake beacon
  const diffuserLamp = new THREE.Mesh(
    track(new THREE.BoxGeometry(0.11, 0.07, 0.06)),
    brakeLightMat
  );
  diffuserLamp.position.set(0, 0.20, -2.27);
  defaultBodyGroup.add(diffuserLamp);

  for (const sx of [-0.66, 0.66]) {
    const hlHousing = new THREE.Mesh(
      track(new THREE.BoxGeometry(0.34, 0.13, 0.07)),
      trimMat
    );
    hlHousing.position.set(sx, 0.50, 2.26);
    defaultBodyGroup.add(hlHousing);

    const hl = new THREE.Mesh(
      track(new THREE.BoxGeometry(0.28, 0.08, 0.075)),
      headlightMat
    );
    hl.position.set(sx, 0.51, 2.265);
    defaultBodyGroup.add(hl);

    const drl = new THREE.Mesh(
      track(new THREE.BoxGeometry(0.32, 0.022, 0.08)),
      drlMat
    );
    drl.position.set(sx, 0.455, 2.27);
    defaultBodyGroup.add(drl);

    const tl = new THREE.Mesh(
      track(new THREE.BoxGeometry(0.38, 0.07, 0.062)),
      brakeLightMat
    );
    tl.position.set(sx, 0.59, -2.265);
    defaultBodyGroup.add(tl);

    const rev = new THREE.Mesh(
      track(new THREE.BoxGeometry(0.15, 0.045, 0.064)),
      reverseLightMat
    );
    rev.position.set(sx * 0.6, 0.56, -2.265);
    defaultBodyGroup.add(rev);
  }

  for (const sz of [2.26, -2.26]) {
    const sigL = new THREE.Mesh(
      track(new THREE.BoxGeometry(0.10, 0.07, 0.075)),
      leftSignalMat
    );
    sigL.position.set(0.83, 0.50, sz);
    defaultBodyGroup.add(sigL);

    const sigR = new THREE.Mesh(
      track(new THREE.BoxGeometry(0.10, 0.07, 0.075)),
      rightSignalMat
    );
    sigR.position.set(-0.83, 0.50, sz);
    defaultBodyGroup.add(sigR);
  }

  const headlightL = new THREE.SpotLight(0xfffbeb, 0, 58, Math.PI / 5, 0.45, 1.4);
  headlightL.position.set(0.65, 0.55, 2.3);
  const targetL = new THREE.Object3D();
  targetL.position.set(0.55, 0.1, 22);
  bodyRollGroup.add(targetL);
  headlightL.target = targetL;
  bodyRollGroup.add(headlightL);

  const headlightR = new THREE.SpotLight(0xfffbeb, 0, 58, Math.PI / 5, 0.45, 1.4);
  headlightR.position.set(-0.65, 0.55, 2.3);
  const targetR = new THREE.Object3D();
  targetR.position.set(-0.55, 0.1, 22);
  bodyRollGroup.add(targetR);
  headlightR.target = targetR;
  bodyRollGroup.add(headlightR);

  // Soft Contact Shadow beneath chassis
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
  contactShadow.position.y = -0.34;
  root.add(contactShadow);

  scene.add(root);

  // 5. Build 4 Independent Multi-Part Forged Wheel Assemblies
  const tireMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x14161a,
      roughness: 0.88,
      metalness: 0.06,
    })
  );
  const rimMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xdbeafe,
      metalness: 0.92,
      roughness: 0.18,
    })
  );
  const discMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x94a3b8,
      metalness: 0.88,
      roughness: 0.28,
    })
  );
  const caliperMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xdc2626,
      metalness: 0.42,
      roughness: 0.34,
    })
  );

  const tireGeo = track(new THREE.CylinderGeometry(WHEEL_RADIUS, WHEEL_RADIUS, 0.26, 32));
  tireGeo.rotateZ(Math.PI / 2);

  const rimGeo = track(
    new THREE.CylinderGeometry(WHEEL_RADIUS * 0.67, WHEEL_RADIUS * 0.67, 0.266, 24)
  );
  rimGeo.rotateZ(Math.PI / 2);

  const discGeo = track(
    new THREE.CylinderGeometry(WHEEL_RADIUS * 0.54, WHEEL_RADIUS * 0.54, 0.065, 20)
  );
  discGeo.rotateZ(Math.PI / 2);

  const spokeGeo = track(new THREE.BoxGeometry(0.272, WHEEL_RADIUS * 1.24, 0.036));
  const hubGeo = track(new THREE.CylinderGeometry(0.065, 0.065, 0.28, 14));
  hubGeo.rotateZ(Math.PI / 2);

  const wheels: THREE.Group[] = [];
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

    const tire = new THREE.Mesh(tireGeo, tireMat);
    tire.castShadow = true;
    defaultWg.add(tire);

    const rim = new THREE.Mesh(rimGeo, trimMat);
    defaultWg.add(rim);

    // 7-spoke forged sport alloy pattern
    for (let s = 0; s < 7; s++) {
      const spoke = new THREE.Mesh(spokeGeo, rimMat);
      spoke.rotation.x = (s / 7) * Math.PI;
      defaultWg.add(spoke);
    }

    const hub = new THREE.Mesh(hubGeo, paintMat);
    defaultWg.add(hub);

    const disc = new THREE.Mesh(discGeo, discMat);
    disc.position.x = -outerSide * 0.03;
    defaultWg.add(disc);

    const caliper = new THREE.Mesh(
      track(new THREE.BoxGeometry(0.095, 0.15, 0.085)),
      caliperMat
    );
    caliper.position.set(-outerSide * 0.03, 0.08, -0.09);
    defaultWg.add(caliper);

    scene.add(wg);
    wheels.push(wg);
    defaultWheelGroups.push(defaultWg);
    customWheelGroups.push(customWg);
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
    // Primary 512x256 Digital Instrument Cluster
    dashCtx.fillStyle = '#070b14';
    dashCtx.fillRect(0, 0, 512, 256);

    // Segmented LED Tachometer Arc Bar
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

    // Speed readout
    dashCtx.fillStyle = '#f8fafc';
    dashCtx.font = 'bold 92px monospace';
    dashCtx.textAlign = 'left';
    dashCtx.fillText(Math.round(t.speedKmh).toString().padStart(2, '0'), 28, 162);
    dashCtx.font = 'bold 22px sans-serif';
    dashCtx.fillStyle = '#94a3b8';
    dashCtx.fillText('KM/H', 32, 194);

    // RPM numeric
    dashCtx.font = 'bold 24px monospace';
    dashCtx.fillStyle = t.rpm > 6200 ? '#f87171' : '#cbd5e1';
    dashCtx.fillText(`${Math.round(t.rpm)} RPM`, 186, 194);

    // Gear badge box
    dashCtx.fillStyle = '#111827';
    dashCtx.fillRect(364, 72, 122, 118);
    dashCtx.strokeStyle = t.gear === 'R' ? '#f59e0b' : '#38bdf8';
    dashCtx.lineWidth = 4;
    dashCtx.strokeRect(364, 72, 122, 118);
    dashCtx.fillStyle = t.gear === 'R' ? '#f59e0b' : '#38bdf8';
    dashCtx.font = 'bold 80px monospace';
    dashCtx.textAlign = 'center';
    dashCtx.fillText(t.gear, 425, 158);

    // Fuel & Coolant Bars
    dashCtx.font = 'bold 18px monospace';
    dashCtx.textAlign = 'left';
    dashCtx.fillStyle = t.fuelPct < 15 ? '#ef4444' : '#cbd5e1';
    dashCtx.fillText(`FUEL ${Math.round(t.fuelPct)}%`, 28, 236);
    dashCtx.fillStyle = '#cbd5e1';
    dashCtx.fillText(`${Math.round(t.engineTempC)}°C`, 235, 236);
    dashCtx.fillStyle = t.handbrake ? '#ef4444' : '#475569';
    dashCtx.fillText(t.handbrake ? 'PARK/HB' : 'DRIVE', 376, 236);
    dashTexture.needsUpdate = true;

    // Secondary Center Infotainment G-Force & Surface Screen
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
      } else if (customMesh) {
        customWheelGroups[idx].add(customMesh);
        customWheelGroups[idx].visible = true;
        defaultWheelGroups[idx].visible = false;
      } else {
        customWheelGroups[idx].visible = false;
        defaultWheelGroups[idx].visible = true;
      }
    });
  };

  const dispose = () => {
    clearCustomMeshes();
    disposables.forEach((d) => d.dispose());
    scene.remove(root);
    wheels.forEach((w) => scene.remove(w));
  };

  return {
    root,
    bodyRollGroup,
    wheels,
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
