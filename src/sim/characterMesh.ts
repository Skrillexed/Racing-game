import * as THREE from 'three';
import { createContactShadowTexture } from './proceduralTextures';

export interface CharacterVisualRig {
  root: THREE.Group;
  setVisible: (visible: boolean) => void;
  setAccentColor: (hex: string) => void;
  updateAnimation: (
    dt: number,
    horizontalSpeed: number,
    sprinting: boolean,
    grounded: boolean
  ) => boolean; // returns true on footstep strike
  dispose: () => void;
}

/**
 * Builds an articulated 3D street-motorsport driver character (~1.76m tall)
 * with smooth procedural idle, walk, sprint, and jump animations.
 */
export function buildCharacterVisualRig(
  scene: THREE.Scene,
  isSoftwareGl: boolean,
  accentHex = '#c81e1e'
): CharacterVisualRig {
  const disposables: { dispose: () => void }[] = [];
  const track = <T extends { dispose: () => void }>(item: T): T => {
    disposables.push(item);
    return item;
  };

  const root = new THREE.Group();
  root.visible = false;
  scene.add(root);

  // Materials
  const skinMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xd9a888,
      roughness: 0.72,
      metalness: 0.02,
    })
  );
  const hairMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x1b1918,
      roughness: 0.85,
      metalness: 0.05,
    })
  );
  const jacketMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x1f2430,
      roughness: 0.64,
      metalness: 0.12,
    })
  );
  const accentMat = track(
    new THREE.MeshStandardMaterial({
      color: new THREE.Color(accentHex),
      roughness: 0.45,
      metalness: 0.25,
    })
  );
  const teeMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xe2e8f0,
      roughness: 0.78,
      metalness: 0.02,
    })
  );
  const pantsMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      roughness: 0.82,
      metalness: 0.04,
    })
  );
  const shoeMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x111827,
      roughness: 0.65,
      metalness: 0.1,
    })
  );
  const soleMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xf1f5f9,
      roughness: 0.55,
      metalness: 0.05,
    })
  );
  const visorMat = track(
    new THREE.MeshPhysicalMaterial({
      color: 0x090d16,
      roughness: 0.12,
      metalness: 0.4,
      clearcoat: 1.0,
    })
  );

  // Soft Ground Contact Shadow
  const shadowTex = track(createContactShadowTexture());
  const contactShadow = new THREE.Mesh(
    track(new THREE.PlaneGeometry(0.92, 0.92)),
    track(
      new THREE.MeshBasicMaterial({
        map: shadowTex,
        transparent: true,
        opacity: 0.55,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -1,
      })
    )
  );
  contactShadow.rotation.x = -Math.PI / 2;
  contactShadow.position.y = 0.02;
  root.add(contactShadow);

  // Pelvis / Hips Pivot (height ~0.92m)
  const pelvis = new THREE.Group();
  pelvis.position.y = 0.92;
  root.add(pelvis);

  const hipMesh = new THREE.Mesh(
    track(new THREE.BoxGeometry(0.32, 0.14, 0.2)),
    pantsMat
  );
  hipMesh.castShadow = !isSoftwareGl;
  pelvis.add(hipMesh);

  // Torso Pivot
  const torso = new THREE.Group();
  torso.position.y = 0.07;
  pelvis.add(torso);

  const chestMesh = new THREE.Mesh(
    track(new THREE.BoxGeometry(0.38, 0.46, 0.22)),
    jacketMat
  );
  chestMesh.position.y = 0.23;
  chestMesh.castShadow = !isSoftwareGl;
  torso.add(chestMesh);

  // Inner Tee Collar V
  const teeInsert = new THREE.Mesh(
    track(new THREE.BoxGeometry(0.11, 0.24, 0.03)),
    teeMat
  );
  teeInsert.position.set(0, 0.31, 0.105);
  torso.add(teeInsert);

  // Racing Jacket Shoulder & Back Stripes
  for (const side of [-1, 1]) {
    const stripe = new THREE.Mesh(
      track(new THREE.BoxGeometry(0.055, 0.44, 0.23)),
      accentMat
    );
    stripe.position.set(side * 0.15, 0.23, 0);
    torso.add(stripe);
  }

  // Collar
  const collar = new THREE.Mesh(
    track(new THREE.CylinderGeometry(0.085, 0.095, 0.06, 12)),
    jacketMat
  );
  collar.position.y = 0.47;
  torso.add(collar);

  // Neck + Head Group
  const headGroup = new THREE.Group();
  headGroup.position.y = 0.49;
  torso.add(headGroup);

  const neck = new THREE.Mesh(
    track(new THREE.CylinderGeometry(0.055, 0.06, 0.09, 10)),
    skinMat
  );
  neck.position.y = 0.035;
  headGroup.add(neck);

  const head = new THREE.Mesh(
    track(new THREE.BoxGeometry(0.2, 0.23, 0.21)),
    skinMat
  );
  head.position.y = 0.175;
  head.castShadow = !isSoftwareGl;
  headGroup.add(head);

  // Hair cap
  const hairTop = new THREE.Mesh(
    track(new THREE.BoxGeometry(0.215, 0.085, 0.225)),
    hairMat
  );
  hairTop.position.set(0, 0.265, -0.006);
  headGroup.add(hairTop);

  const hairBack = new THREE.Mesh(
    track(new THREE.BoxGeometry(0.21, 0.14, 0.055)),
    hairMat
  );
  hairBack.position.set(0, 0.19, -0.095);
  headGroup.add(hairBack);

  // Sport Sunglasses
  const shades = new THREE.Mesh(
    track(new THREE.BoxGeometry(0.185, 0.05, 0.03)),
    visorMat
  );
  shades.position.set(0, 0.19, 0.105);
  headGroup.add(shades);

  // Arms Builder (Left +X, Right -X)
  const buildArm = (side: 1 | -1) => {
    const shoulder = new THREE.Group();
    shoulder.position.set(side * 0.24, 0.41, 0);
    torso.add(shoulder);

    const upperArm = new THREE.Mesh(
      track(new THREE.BoxGeometry(0.105, 0.27, 0.105)),
      jacketMat
    );
    upperArm.position.y = -0.12;
    upperArm.castShadow = !isSoftwareGl;
    shoulder.add(upperArm);

    const elbow = new THREE.Group();
    elbow.position.y = -0.25;
    shoulder.add(elbow);

    const forearm = new THREE.Mesh(
      track(new THREE.BoxGeometry(0.092, 0.25, 0.092)),
      jacketMat
    );
    forearm.position.y = -0.115;
    forearm.castShadow = !isSoftwareGl;
    elbow.add(forearm);

    const cuff = new THREE.Mesh(
      track(new THREE.BoxGeometry(0.096, 0.035, 0.096)),
      accentMat
    );
    cuff.position.y = -0.225;
    elbow.add(cuff);

    const hand = new THREE.Mesh(
      track(new THREE.BoxGeometry(0.075, 0.09, 0.075)),
      skinMat
    );
    hand.position.y = -0.28;
    elbow.add(hand);

    return { shoulder, elbow };
  };

  const leftArm = buildArm(1);
  const rightArm = buildArm(-1);

  // Legs Builder
  const buildLeg = (side: 1 | -1) => {
    const hip = new THREE.Group();
    hip.position.set(side * 0.1, -0.04, 0);
    pelvis.add(hip);

    const thigh = new THREE.Mesh(
      track(new THREE.BoxGeometry(0.135, 0.42, 0.145)),
      pantsMat
    );
    thigh.position.y = -0.21;
    thigh.castShadow = !isSoftwareGl;
    hip.add(thigh);

    const knee = new THREE.Group();
    knee.position.y = -0.42;
    hip.add(knee);

    const shin = new THREE.Mesh(
      track(new THREE.BoxGeometry(0.118, 0.4, 0.125)),
      pantsMat
    );
    shin.position.y = -0.2;
    shin.castShadow = !isSoftwareGl;
    knee.add(shin);

    const shoe = new THREE.Mesh(
      track(new THREE.BoxGeometry(0.125, 0.08, 0.23)),
      shoeMat
    );
    shoe.position.set(0, -0.41, 0.04);
    shoe.castShadow = !isSoftwareGl;
    knee.add(shoe);

    const sole = new THREE.Mesh(
      track(new THREE.BoxGeometry(0.13, 0.025, 0.24)),
      soleMat
    );
    sole.position.set(0, -0.445, 0.04);
    knee.add(sole);

    return { hip, knee };
  };

  const leftLeg = buildLeg(1);
  const rightLeg = buildLeg(-1);

  let walkPhase = 0;
  let idlePhase = 0;
  let prevSin = 0;

  const updateAnimation = (
    dt: number,
    horizontalSpeed: number,
    sprinting: boolean,
    grounded: boolean
  ): boolean => {
    let footstepFired = false;
    const moving = horizontalSpeed > 0.25 && grounded;

    if (!grounded) {
      // Mid-air athletic jump pose
      pelvis.position.y = THREE.MathUtils.damp(pelvis.position.y, 0.96, 14, dt);
      torso.rotation.x = THREE.MathUtils.damp(torso.rotation.x, 0.12, 12, dt);
      leftLeg.hip.rotation.x = THREE.MathUtils.damp(leftLeg.hip.rotation.x, -0.42, 12, dt);
      leftLeg.knee.rotation.x = THREE.MathUtils.damp(leftLeg.knee.rotation.x, 0.72, 12, dt);
      rightLeg.hip.rotation.x = THREE.MathUtils.damp(rightLeg.hip.rotation.x, 0.22, 12, dt);
      rightLeg.knee.rotation.x = THREE.MathUtils.damp(rightLeg.knee.rotation.x, 0.35, 12, dt);
      leftArm.shoulder.rotation.x = THREE.MathUtils.damp(leftArm.shoulder.rotation.x, -0.55, 12, dt);
      rightArm.shoulder.rotation.x = THREE.MathUtils.damp(rightArm.shoulder.rotation.x, -0.45, 12, dt);
      leftArm.elbow.rotation.x = THREE.MathUtils.damp(leftArm.elbow.rotation.x, -0.6, 12, dt);
      rightArm.elbow.rotation.x = THREE.MathUtils.damp(rightArm.elbow.rotation.x, -0.6, 12, dt);
      return false;
    }

    if (moving) {
      const freq = sprinting ? 11.2 : 7.6;
      walkPhase += dt * freq * Math.min(1.25, Math.max(0.45, horizontalSpeed / (sprinting ? 6.5 : 3.2)));
      const s = Math.sin(walkPhase);
      if ((prevSin < 0 && s >= 0) || (prevSin > 0 && s <= 0)) {
        footstepFired = true;
      }
      prevSin = s;

      const strideAmp = sprinting ? 0.88 : 0.56;
      const armAmp = sprinting ? 0.82 : 0.45;
      const bob = Math.abs(Math.cos(walkPhase)) * (sprinting ? 0.065 : 0.035);

      pelvis.position.y = 0.92 + bob;
      torso.rotation.x = THREE.MathUtils.damp(torso.rotation.x, sprinting ? 0.18 : 0.06, 10, dt);
      torso.rotation.y = s * 0.08;
      headGroup.rotation.y = -s * 0.06;

      leftLeg.hip.rotation.x = s * strideAmp;
      rightLeg.hip.rotation.x = -s * strideAmp;

      // Knee bends primarily on forward swing / back push-off
      leftLeg.knee.rotation.x = Math.max(0.05, -Math.cos(walkPhase) * (sprinting ? 0.95 : 0.55));
      rightLeg.knee.rotation.x = Math.max(0.05, Math.cos(walkPhase) * (sprinting ? 0.95 : 0.55));

      leftArm.shoulder.rotation.x = -s * armAmp;
      rightArm.shoulder.rotation.x = s * armAmp;
      leftArm.elbow.rotation.x = sprinting ? -1.15 : -0.42;
      rightArm.elbow.rotation.x = sprinting ? -1.15 : -0.42;
    } else {
      // Smooth return to relaxed idle breathing stance
      idlePhase += dt * 1.9;
      const breath = Math.sin(idlePhase) * 0.012;
      pelvis.position.y = THREE.MathUtils.damp(pelvis.position.y, 0.92 + breath, 10, dt);
      torso.rotation.x = THREE.MathUtils.damp(torso.rotation.x, 0.02, 10, dt);
      torso.rotation.y = THREE.MathUtils.damp(torso.rotation.y, 0, 10, dt);
      headGroup.rotation.y = THREE.MathUtils.damp(headGroup.rotation.y, Math.sin(idlePhase * 0.5) * 0.05, 6, dt);

      leftLeg.hip.rotation.x = THREE.MathUtils.damp(leftLeg.hip.rotation.x, 0, 12, dt);
      rightLeg.hip.rotation.x = THREE.MathUtils.damp(rightLeg.hip.rotation.x, 0, 12, dt);
      leftLeg.knee.rotation.x = THREE.MathUtils.damp(leftLeg.knee.rotation.x, 0, 12, dt);
      rightLeg.knee.rotation.x = THREE.MathUtils.damp(rightLeg.knee.rotation.x, 0, 12, dt);
      leftArm.shoulder.rotation.x = THREE.MathUtils.damp(leftArm.shoulder.rotation.x, 0.04, 12, dt);
      rightArm.shoulder.rotation.x = THREE.MathUtils.damp(rightArm.shoulder.rotation.x, 0.04, 12, dt);
      leftArm.elbow.rotation.x = THREE.MathUtils.damp(leftArm.elbow.rotation.x, -0.14, 12, dt);
      rightArm.elbow.rotation.x = THREE.MathUtils.damp(rightArm.elbow.rotation.x, -0.14, 12, dt);
    }

    return footstepFired;
  };

  return {
    root,
    setVisible: (visible: boolean) => {
      root.visible = visible;
    },
    setAccentColor: (hex: string) => {
      try {
        accentMat.color.set(hex);
      } catch {
        accentMat.color.set('#c81e1e');
      }
    },
    updateAnimation,
    dispose: () => {
      scene.remove(root);
      for (const d of disposables) {
        d.dispose();
      }
    },
  };
}
