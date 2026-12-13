import * as THREE from 'three';
import { CustomVehicleConfig, GearState, VehicleTelemetry } from '../types/simulator';
import { createContactShadowTexture } from './proceduralTextures';
import { WHEEL_RADIUS } from './drivetrain';
import { buildCustomBodyAndWheels, disposeObject3D } from './modelImporter';

export interface CarVisualRig {
  root: THREE.Group; // Follows chassis body transform
  bodyRollGroup: THREE.Group; // Tilts with body roll & pitch
  wheels: THREE.Group[]; // 4 independent world-positioned wheel groups
  steeringWheel: THREE.Group;
  shifterStick: THREE.Group;
  contactShadow: THREE.Mesh;
  cockpitHeadMount: THREE.Object3D; // Driver eye position for Cockpit Camera
  headlightL: THREE.SpotLight;
  headlightR: THREE.SpotLight;
  setCustomVehicle: (sourceRoot: THREE.Group | null, config: CustomVehicleConfig | null) => void;
  updateFromTelemetry: (t: VehicleTelemetry, dt: number, inCockpit: boolean) => void;
  dispose: () => void;
}

export function buildCarVisualRig(
  scene: THREE.Scene,
  isSoftwareGl: boolean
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
      color: 0xc81e1e, // Rich metallic crimson coupe
      metalness: 0.72,
      roughness: 0.24,
      clearcoat: 1.0,
      clearcoatRoughness: 0.08,
    })
  );

  const trimMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x16181d,
      metalness: 0.2,
      roughness: 0.76,
    })
  );

  const interiorMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x1f232b,
      metalness: 0.08,
      roughness: 0.88,
    })
  );

  const glassMat = track(
    new THREE.MeshPhysicalMaterial({
      color: 0x93c5fd,
      metalness: 0.05,
      roughness: 0.06,
      transparent: true,
      opacity: isSoftwareGl ? 0.28 : 0.24,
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
      metalness: 0.92,
      roughness: 0.16,
    })
  );

  const headlightMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xf8fafc,
      emissive: 0xfef9c3,
      emissiveIntensity: 0.2,
      roughness: 0.15,
    })
  );

  const brakeLightMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x7f1d1d,
      emissive: 0xef4444,
      emissiveIntensity: 0.25,
      roughness: 0.25,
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

  // 1. Sculpted Side-Profile Lower + Mid Chassis (ExtrudeGeometry along X, centered at X=0)
  // Profile in (Z, Y) coordinates where +Z is forward
  const bodyShape = new THREE.Shape();
  bodyShape.moveTo(2.26, 0.14); // Front nose bottom
  bodyShape.lineTo(2.28, 0.36); // Front bumper
  bodyShape.lineTo(2.14, 0.56); // Hood front lip
  bodyShape.lineTo(1.12, 0.72); // Base of windshield
  bodyShape.lineTo(0.45, 0.75); // Dash beltline
  bodyShape.lineTo(-1.85, 0.80); // Rear decklid
  bodyShape.lineTo(-2.22, 0.72); // Trunk spoiler edge
  bodyShape.lineTo(-2.26, 0.30); // Rear bumper
  bodyShape.lineTo(-2.12, 0.14); // Rear diffuser
  bodyShape.lineTo(2.26, 0.14);

  const bodyExtrude = track(
    new THREE.ExtrudeGeometry(bodyShape, {
      depth: 1.72,
      bevelEnabled: true,
      bevelThickness: 0.06,
      bevelSize: 0.05,
      bevelSegments: 3,
    })
  );
  // Rotate so shape's X becomes +Z, Y stays +Y, and depth runs along X centered at 0
  bodyExtrude.rotateY(-Math.PI / 2);
  bodyExtrude.translate(0.86, 0, 0);
  bodyExtrude.computeVertexNormals();

  const lowerBodyMesh = new THREE.Mesh(bodyExtrude, paintMat);
  lowerBodyMesh.castShadow = true;
  lowerBodyMesh.receiveShadow = true;
  defaultBodyGroup.add(lowerBodyMesh);

  // Hood bulge / character line
  const hoodBulge = new THREE.Mesh(
    track(new THREE.BoxGeometry(1.15, 0.06, 1.05)),
    paintMat
  );
  hoodBulge.position.set(0, 0.69, 1.48);
  hoodBulge.rotation.x = 0.13;
  hoodBulge.castShadow = true;
  defaultBodyGroup.add(hoodBulge);

  // Lower Aero Front Splitter & Side Skirts & Rear Diffuser
  const splitter = new THREE.Mesh(
    track(new THREE.BoxGeometry(1.86, 0.06, 4.56)),
    trimMat
  );
  splitter.position.set(0, 0.10, 0.02);
  splitter.castShadow = true;
  defaultBodyGroup.add(splitter);

  // Front grille & twin exhaust pipes
  const grille = new THREE.Mesh(
    track(new THREE.BoxGeometry(1.16, 0.20, 0.08)),
    trimMat
  );
  grille.position.set(0, 0.34, 2.31);
  defaultBodyGroup.add(grille);

  for (const sx of [-0.52, 0.52]) {
    const exhaust = new THREE.Mesh(
      track(new THREE.CylinderGeometry(0.055, 0.055, 0.18, 12)),
      chromeMat
    );
    exhaust.rotation.x = Math.PI / 2;
    exhaust.position.set(sx, 0.18, -2.28);
    defaultBodyGroup.add(exhaust);
  }

  // Rear Wing Spoiler
  const wingBlade = new THREE.Mesh(
    track(new THREE.BoxGeometry(1.66, 0.04, 0.24)),
    trimMat
  );
  wingBlade.position.set(0, 0.91, -2.08);
  wingBlade.rotation.x = 0.09;
  wingBlade.castShadow = true;
  defaultBodyGroup.add(wingBlade);

  for (const sx of [-0.52, 0.52]) {
    const strut = new THREE.Mesh(
      track(new THREE.BoxGeometry(0.05, 0.14, 0.14)),
      trimMat
    );
    strut.position.set(sx, 0.84, -2.06);
    defaultBodyGroup.add(strut);
  }

  // 2. Cabin Roof, Pillars & Glass (built hollow so Cockpit Camera looks cleanly out!)
  const roof = new THREE.Mesh(
    track(new THREE.BoxGeometry(1.36, 0.06, 1.32)),
    paintMat
  );
  roof.position.set(0, 1.24, -0.24);
  roof.castShadow = true;
  defaultBodyGroup.add(roof);

  // A-Pillars (Left +X, Right -X)
  for (const sx of [-0.67, 0.67]) {
    const aPillar = new THREE.Mesh(
      track(new THREE.BoxGeometry(0.07, 0.06, 0.88)),
      trimMat
    );
    aPillar.position.set(sx, 0.99, 0.72);
    aPillar.rotation.x = 0.62;
    aPillar.rotation.y = sx > 0 ? -0.09 : 0.09;
    defaultBodyGroup.add(aPillar);

    // B-Pillars
    const bPillar = new THREE.Mesh(
      track(new THREE.BoxGeometry(0.06, 0.52, 0.12)),
      trimMat
    );
    bPillar.position.set(sx * 1.03, 0.99, -0.26);
    defaultBodyGroup.add(bPillar);

    // C-Pillars (fastback slope)
    const cPillar = new THREE.Mesh(
      track(new THREE.BoxGeometry(0.08, 0.07, 0.98)),
      paintMat
    );
    cPillar.position.set(sx * 1.01, 1.01, -1.26);
    cPillar.rotation.x = -0.52;
    cPillar.castShadow = true;
    defaultBodyGroup.add(cPillar);
  }

  // Front Windshield & Rear Window (transparent, renderOrder 4)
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

  // Side Wing Mirrors
  for (const sx of [-0.94, 0.94]) {
    const mirrorHousing = new THREE.Mesh(
      track(new THREE.BoxGeometry(0.18, 0.10, 0.14)),
      paintMat
    );
    mirrorHousing.position.set(sx, 0.80, 0.64);
    defaultBodyGroup.add(mirrorHousing);

    const mirrorGlass = new THREE.Mesh(
      track(new THREE.PlaneGeometry(0.15, 0.08)),
      mirrorMat
    );
    mirrorGlass.position.set(sx, 0.80, 0.568);
    mirrorGlass.rotation.y = Math.PI; // Faces rear (-Z) toward driver
    defaultBodyGroup.add(mirrorGlass);
  }

  // 3. Detailed Interior Cockpit (visible in Cockpit Camera!)
  const dashCowling = new THREE.Mesh(
    track(new THREE.BoxGeometry(1.42, 0.24, 0.44)),
    interiorMat
  );
  dashCowling.position.set(0, 0.74, 0.62);
  defaultBodyGroup.add(dashCowling);

  const centerConsole = new THREE.Mesh(
    track(new THREE.BoxGeometry(0.26, 0.22, 1.12)),
    interiorMat
  );
  centerConsole.position.set(0, 0.48, 0.15);
  defaultBodyGroup.add(centerConsole);

  // Driver & Passenger Seats
  for (const sx of [-0.36, 0.36]) {
    const seatBack = new THREE.Mesh(
      track(new THREE.BoxGeometry(0.42, 0.62, 0.12)),
      interiorMat
    );
    seatBack.position.set(sx, 0.74, -0.35);
    seatBack.rotation.x = -0.18;
    defaultBodyGroup.add(seatBack);
  }

  // Live 3D Cockpit Instrument Cluster Canvas
  const dashCanvas = document.createElement('canvas');
  dashCanvas.width = 256;
  dashCanvas.height = 128;
  const dashCtx = dashCanvas.getContext('2d')!;
  const dashTexture = track(new THREE.CanvasTexture(dashCanvas));
  dashTexture.colorSpace = THREE.SRGBColorSpace;
  const dashScreenMat = track(
    new THREE.MeshBasicMaterial({ map: dashTexture })
  );
  const dashScreen = new THREE.Mesh(
    track(new THREE.PlaneGeometry(0.34, 0.15)),
    dashScreenMat
  );
  // Driver is on the Left (+X = 0.36) facing +Z
  dashScreen.position.set(0.36, 0.81, 0.41);
  dashScreen.rotation.y = Math.PI; // Faces driver (-Z)
  dashScreen.rotation.x = 0.15;
  defaultBodyGroup.add(dashScreen);

  // Animated 3D Steering Wheel
  const steeringWheel = new THREE.Group();
  steeringWheel.position.set(0.36, 0.77, 0.28);
  steeringWheel.rotation.x = -0.32;
  defaultBodyGroup.add(steeringWheel);

  const wheelRim = new THREE.Mesh(
    track(new THREE.TorusGeometry(0.165, 0.02, 12, 28)),
    trimMat
  );
  steeringWheel.add(wheelRim);

  const wheelHub = new THREE.Mesh(
    track(new THREE.CylinderGeometry(0.055, 0.055, 0.035, 16)),
    interiorMat
  );
  wheelHub.rotation.x = Math.PI / 2;
  steeringWheel.add(wheelHub);

  // 3 spokes + top red center marker so rotation is crystal clear
  for (const angle of [0, Math.PI, -Math.PI / 2]) {
    const spoke = new THREE.Mesh(
      track(new THREE.BoxGeometry(0.15, 0.024, 0.018)),
      chromeMat
    );
    spoke.position.set(Math.cos(angle) * 0.08, Math.sin(angle) * 0.08, 0);
    spoke.rotation.z = angle;
    steeringWheel.add(spoke);
  }
  const topStripe = new THREE.Mesh(
    track(new THREE.BoxGeometry(0.024, 0.045, 0.045)),
    paintMat
  );
  topStripe.position.set(0, 0.165, 0);
  steeringWheel.add(topStripe);

  // Animated Manual Gear Shifter Stick in Center Console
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
    track(new THREE.SphereGeometry(0.026, 12, 12)),
    trimMat
  );
  shifterKnob.position.y = 0.145;
  shifterStick.add(shifterKnob);

  // Driver Eye Mount for Cockpit Camera (stays active on bodyRollGroup even with custom body)
  const cockpitHeadMount = new THREE.Object3D();
  cockpitHeadMount.position.set(0.36, 1.07, -0.02);
  bodyRollGroup.add(cockpitHeadMount);

  // 4. Exterior Lamps + Real SpotLights
  for (const sx of [-0.66, 0.66]) {
    const hl = new THREE.Mesh(
      track(new THREE.BoxGeometry(0.30, 0.10, 0.06)),
      headlightMat
    );
    hl.position.set(sx, 0.50, 2.26);
    defaultBodyGroup.add(hl);

    const tl = new THREE.Mesh(
      track(new THREE.BoxGeometry(0.36, 0.09, 0.06)),
      brakeLightMat
    );
    tl.position.set(sx, 0.61, -2.25);
    defaultBodyGroup.add(tl);

    const rev = new THREE.Mesh(
      track(new THREE.BoxGeometry(0.14, 0.06, 0.06)),
      reverseLightMat
    );
    rev.position.set(sx * 0.62, 0.54, -2.25);
    defaultBodyGroup.add(rev);
  }

  // Left (+X) and Right (-X) Turn Signals (front + rear)
  for (const sz of [2.25, -2.25]) {
    const sigL = new THREE.Mesh(
      track(new THREE.BoxGeometry(0.10, 0.08, 0.07)),
      leftSignalMat
    );
    sigL.position.set(0.82, 0.50, sz);
    defaultBodyGroup.add(sigL);

    const sigR = new THREE.Mesh(
      track(new THREE.BoxGeometry(0.10, 0.08, 0.07)),
      rightSignalMat
    );
    sigR.position.set(-0.82, 0.50, sz);
    defaultBodyGroup.add(sigR);
  }

  // Real SpotLights for Headlights (mounted on bodyRollGroup)
  const headlightL = new THREE.SpotLight(0xfffbeb, 0, 55, Math.PI / 5, 0.45, 1.4);
  headlightL.position.set(0.65, 0.55, 2.3);
  const targetL = new THREE.Object3D();
  targetL.position.set(0.55, 0.1, 22);
  bodyRollGroup.add(targetL);
  headlightL.target = targetL;
  bodyRollGroup.add(headlightL);

  const headlightR = new THREE.SpotLight(0xfffbeb, 0, 55, Math.PI / 5, 0.45, 1.4);
  headlightR.position.set(-0.65, 0.55, 2.3);
  const targetR = new THREE.Object3D();
  targetR.position.set(-0.55, 0.1, 22);
  bodyRollGroup.add(targetR);
  headlightR.target = targetR;
  bodyRollGroup.add(headlightR);

  // Soft Contact Shadow beneath chassis
  const shadowTex = track(createContactShadowTexture());
  const contactShadow = new THREE.Mesh(
    track(new THREE.PlaneGeometry(2.7, 5.2)),
    track(
      new THREE.MeshBasicMaterial({
        map: shadowTex,
        transparent: true,
        opacity: 0.65,
        depthWrite: false,
      })
    )
  );
  contactShadow.rotation.x = -Math.PI / 2;
  contactShadow.position.y = -0.34;
  root.add(contactShadow);

  scene.add(root);

  // 5. Build 4 Independent Multi-Part Wheel Assemblies
  const tireMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x17191e,
      roughness: 0.86,
      metalness: 0.05,
    })
  );
  const rimMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xd1d5db,
      metalness: 0.88,
      roughness: 0.2,
    })
  );
  const discMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x64748b,
      metalness: 0.85,
      roughness: 0.35,
    })
  );
  const caliperMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xdc2626,
      metalness: 0.35,
      roughness: 0.4,
    })
  );

  const tireGeo = track(new THREE.CylinderGeometry(WHEEL_RADIUS, WHEEL_RADIUS, 0.25, 28));
  tireGeo.rotateZ(Math.PI / 2);

  const rimGeo = track(new THREE.CylinderGeometry(WHEEL_RADIUS * 0.64, WHEEL_RADIUS * 0.64, 0.256, 20));
  rimGeo.rotateZ(Math.PI / 2);

  const discGeo = track(new THREE.CylinderGeometry(WHEEL_RADIUS * 0.52, WHEEL_RADIUS * 0.52, 0.06, 18));
  discGeo.rotateZ(Math.PI / 2);

  const spokeGeo = track(new THREE.BoxGeometry(0.264, WHEEL_RADIUS * 1.15, 0.045));
  const hubGeo = track(new THREE.CylinderGeometry(0.06, 0.06, 0.27, 12));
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

    // 5 alloy spokes
    for (let s = 0; s < 5; s++) {
      const spoke = new THREE.Mesh(spokeGeo, rimMat);
      spoke.rotation.x = (s / 5) * Math.PI;
      defaultWg.add(spoke);
    }

    const hub = new THREE.Mesh(hubGeo, rimMat);
    defaultWg.add(hub);

    const disc = new THREE.Mesh(discGeo, discMat);
    disc.position.x = -outerSide * 0.03;
    defaultWg.add(disc);

    const caliper = new THREE.Mesh(
      track(new THREE.BoxGeometry(0.09, 0.14, 0.08)),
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
    dashCtx.fillStyle = '#090d16';
    dashCtx.fillRect(0, 0, 256, 128);

    // RPM arc bar
    const rpmFrac = Math.min(1, t.rpm / 7200);
    dashCtx.fillStyle = '#1e293b';
    dashCtx.fillRect(16, 14, 224, 16);
    dashCtx.fillStyle = t.rpm > 6200 ? '#ef4444' : '#f59e0b';
    dashCtx.fillRect(16, 14, 224 * rpmFrac, 16);

    // Speed
    dashCtx.fillStyle = '#f8fafc';
    dashCtx.font = 'bold 42px monospace';
    dashCtx.textAlign = 'left';
    dashCtx.fillText(Math.round(t.speedKmh).toString().padStart(2, '0'), 18, 82);
    dashCtx.font = '14px sans-serif';
    dashCtx.fillStyle = '#94a3b8';
    dashCtx.fillText('KM/H', 20, 102);

    // Gear box
    dashCtx.fillStyle = '#1e293b';
    dashCtx.fillRect(168, 42, 70, 56);
    dashCtx.fillStyle = t.gear === 'R' ? '#f59e0b' : '#38bdf8';
    dashCtx.font = 'bold 38px monospace';
    dashCtx.textAlign = 'center';
    dashCtx.fillText(t.gear, 203, 84);

    // Fuel & Temp
    dashCtx.font = '12px monospace';
    dashCtx.textAlign = 'left';
    dashCtx.fillStyle = t.fuelPct < 15 ? '#ef4444' : '#cbd5e1';
    dashCtx.fillText(`FUEL ${Math.round(t.fuelPct)}%`, 18, 120);
    dashCtx.fillText(`${Math.round(t.engineTempC)}°C`, 168, 120);

    dashTexture.needsUpdate = true;
  };

  const updateFromTelemetry = (t: VehicleTelemetry, dt: number, inCockpit: boolean) => {
    // Rotate interior steering wheel smoothly (+deg = right = clockwise from driver view)
    // Facing +Z, clockwise turn from driver perspective is negative rotation around Z
    steeringWheel.rotation.z = THREE.MathUtils.degToRad(t.steeringWheelDeg);

    // Shifter stick position
    const [gx, gz] = gearOffsets[t.gear] ?? [0, 0];
    shifterStick.rotation.x = THREE.MathUtils.damp(shifterStick.rotation.x, gx * 2.5, 16, dt);
    shifterStick.rotation.z = THREE.MathUtils.damp(shifterStick.rotation.z, gz * 2.5, 16, dt);

    // Exterior Lights
    const hlLevel = t.headlights === 'high' ? 1.0 : t.headlights === 'low' ? 0.55 : 0.0;
    headlightMat.emissiveIntensity = hlLevel * 3.5;

    if (t.headlights === 'high') {
      headlightL.intensity = isSoftwareGl ? 14 : 26;
      headlightR.intensity = isSoftwareGl ? 14 : 26;
      headlightL.distance = 85;
      headlightR.distance = 85;
      headlightL.angle = Math.PI / 4.2;
      headlightR.angle = Math.PI / 4.2;
    } else if (t.headlights === 'low') {
      headlightL.intensity = isSoftwareGl ? 8 : 15;
      headlightR.intensity = isSoftwareGl ? 8 : 15;
      headlightL.distance = 52;
      headlightR.distance = 52;
      headlightL.angle = Math.PI / 5.5;
      headlightR.angle = Math.PI / 5.5;
    } else {
      headlightL.intensity = 0;
      headlightR.intensity = 0;
    }

    brakeLightMat.emissiveIntensity = t.brakeLights ? 3.2 : t.headlights !== 'off' ? 0.8 : 0.15;
    reverseLightMat.emissiveIntensity = t.reverseLights ? 3.2 : 0;
    leftSignalMat.emissiveIntensity = t.leftSignal && t.signalBlinkOn ? 3.5 : 0;
    rightSignalMat.emissiveIntensity = t.rightSignal && t.signalBlinkOn ? 3.5 : 0;

    // Update 3D Cockpit cluster canvas when in cockpit mode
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
    setCustomVehicle,
    updateFromTelemetry,
    dispose,
  };
}
