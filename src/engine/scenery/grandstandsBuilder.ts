import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { ProceduralTexturePack } from '../proceduralTextures';
import { TrackAssetPool } from '../trackAssetPool';
import { attachClothWaveShader, attachSpectatorCrowdShader, bakePartForMerge } from './sceneryMath';

export function buildCompositeSpectatorGeometry(pool: TrackAssetPool): THREE.BufferGeometry {
  return pool.getGeometry('prop:spectator', () => {
    const legs = new THREE.CylinderGeometry(0.14, 0.16, 0.34, 6);
    legs.scale(1.15, 1, 1.05);
    legs.translate(0, 0.17, 0.08);
    const torso = new THREE.CylinderGeometry(0.22, 0.18, 0.44, 7);
    torso.scale(1.05, 1, 0.68);
    torso.translate(0, 0.52, -0.02);
    const shoulders = new THREE.SphereGeometry(0.22, 8, 6);
    shoulders.scale(1.22, 0.45, 0.72);
    shoulders.translate(0, 0.69, -0.02);
    const armL = new THREE.CylinderGeometry(0.055, 0.065, 0.38, 5);
    armL.rotateZ(-0.48);
    armL.translate(-0.27, 0.79, 0.03);
    const armR = new THREE.CylinderGeometry(0.055, 0.065, 0.36, 5);
    armR.rotateZ(0.24);
    armR.translate(0.24, 0.58, 0.02);
    const head = new THREE.SphereGeometry(0.12, 8, 6);
    head.translate(0, 0.89, 0.0);
    const cap = new THREE.BoxGeometry(0.21, 0.045, 0.16);
    cap.translate(0, 0.97, 0.05);

    const merged = mergeGeometries([
      bakePartForMerge(legs, 0x475569, 0.55, 0.78, 0, 0.34),
      bakePartForMerge(torso, 0xffffff, 0.78, 1.0, 0.3, 0.74),
      bakePartForMerge(shoulders, 0xffffff, 0.88, 1.04, 0.6, 0.78),
      bakePartForMerge(armL, 0xffffff, 0.82, 1.02, 0.58, 0.98),
      bakePartForMerge(armR, 0xffffff, 0.76, 0.98, 0.42, 0.76),
      bakePartForMerge(head, 0xd8b49a, 0.85, 1.04, 0.75, 1.02),
      bakePartForMerge(cap, 0xffffff, 0.84, 1.04, 0.94, 1.0),
    ]);
    legs.dispose();
    torso.dispose();
    shoulders.dispose();
    armL.dispose();
    armR.dispose();
    head.dispose();
    cap.dispose();
    return merged;
  });
}

export function buildGrandstandGroup(
  pool: TrackAssetPool,
  _bannerMat: THREE.Material,
  gantryMat: THREE.Material,
  textures: ProceduralTexturePack,
  deviceIsMobile: boolean,
  lengthM: number,
  imPrefix: string,
  variantIdx = 0
): THREE.Group {
  const standGroup = new THREE.Group();
  const roofPitch = variantIdx % 2 === 0 ? -0.13 : -0.07;
  const roofY = variantIdx % 2 === 0 ? 10.65 : 10.15;
  const roofColorHex = variantIdx === 1 ? 0xcbd5e1 : variantIdx === 2 ? 0xdbeafe : 0xe2e8f0;

  const standWallConcreteMat = pool.getMaterial(
    'prop:standConcreteWall',
    () =>
      new THREE.MeshStandardMaterial({
        map: textures.concreteMap,
        color: 0xd8dee6,
        roughness: 0.86,
        normalMap: deviceIsMobile ? undefined : textures.concreteNormalMap,
        roughnessMap: deviceIsMobile ? undefined : textures.concreteRoughnessMap,
        normalScale: new THREE.Vector2(0.58, 0.58),
      })
  );
  const bannerTiledMat = pool.getMaterial(
    'prop:bannerTiled',
    () => new THREE.MeshStandardMaterial({ map: textures.bannerMapTiled, roughness: 0.55 })
  );

  const wallGeo = pool.getGeometry(`prop:standWall:${lengthM}`, () => new THREE.BoxGeometry(2.0, 2.1, lengthM));
  const wall = new THREE.Mesh(wallGeo, standWallConcreteMat);
  wall.position.set(0, 1.05, 0);
  wall.castShadow = !deviceIsMobile;
  wall.receiveShadow = true;
  standGroup.add(wall);

  const concreteMat = pool.getMaterial(
    'prop:standConcrete',
    () => new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.86 })
  );
  const seatDeckMat = pool.getMaterial(
    'prop:standDeck',
    () => new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.72 })
  );
  const seatRowBlueMat = pool.getMaterial(
    'prop:standSeatsBlue',
    () => new THREE.MeshStandardMaterial({ color: 0x1d4ed8, roughness: 0.54, metalness: 0.08 })
  );
  const seatRowRedMat = pool.getMaterial(
    'prop:standSeatsRed',
    () => new THREE.MeshStandardMaterial({ color: 0xb91c1c, roughness: 0.54, metalness: 0.08 })
  );

  const tiers = 5;
  const seatRowGeo = pool.getGeometry(`prop:standSeatRow:${lengthM}`, () => new THREE.BoxGeometry(0.45, 0.34, lengthM - 3));
  for (let t = 0; t < tiers; t++) {
    const tierH = 1.05 + t * 0.95;
    const tierGeo = pool.getGeometry(
      `prop:standTier:${lengthM}:${t}`,
      () => new THREE.BoxGeometry(2.1, tierH, lengthM - 2)
    );
    const tier = new THREE.Mesh(tierGeo, t % 2 === 0 ? seatDeckMat : concreteMat);
    tier.position.set(-2.0 - t * 2.0, tierH * 0.5 + 1.35, 0);
    tier.castShadow = !deviceIsMobile;
    tier.receiveShadow = true;
    standGroup.add(tier);

    // Molded stadium bucket seat backrest strip along each riser
    const seatRow = new THREE.Mesh(
      seatRowGeo,
      (t + variantIdx) % 2 === 0 ? seatRowBlueMat : seatRowRedMat
    );
    seatRow.position.set(-2.45 - t * 2.0, tierH + 1.52, 0);
    standGroup.add(seatRow);
  }

  const railGeo = pool.getGeometry(`prop:standRail:${lengthM}`, () => new THREE.BoxGeometry(0.1, 0.85, lengthM - 1));
  const rail = new THREE.Mesh(railGeo, gantryMat);
  rail.position.set(-0.92, 2.75, 0);
  standGroup.add(rail);

  const aisleGeo = pool.getGeometry('prop:standAisle', () => {
    const g = new THREE.BoxGeometry(10.8, 0.22, 1.35);
    g.rotateZ(-0.42);
    return g;
  });
  const vomitoryMat = pool.getMaterial(
    'prop:standVomitory',
    () => new THREE.MeshStandardMaterial({ color: 0x090d14, roughness: 0.9 })
  );
  const vomitoryGeo = pool.getGeometry('prop:standVomitoryPortal', () => new THREE.BoxGeometry(0.32, 1.65, 2.2));
  for (const az of [-lengthM * 0.26, lengthM * 0.26]) {
    const aisle = new THREE.Mesh(aisleGeo, concreteMat);
    aisle.position.set(-5.8, 4.1, az);
    standGroup.add(aisle);

    const portal = new THREE.Mesh(vomitoryGeo, vomitoryMat);
    portal.position.set(0.92, 1.05, az);
    standGroup.add(portal);
  }

  // Upper VIP Hospitality Skybox Tier behind the seating bowl
  const skyboxGlassMat = pool.getMaterial(
    'prop:standSkyboxGlass',
    () =>
      new THREE.MeshStandardMaterial({
        color: 0x0c1b2e,
        emissive: 0xfde68a,
        emissiveIntensity: 0.34,
        roughness: 0.14,
        metalness: 0.72,
      })
  );
  const skyboxGeo = pool.getGeometry(`prop:standSkybox:${lengthM}`, () => new THREE.BoxGeometry(1.85, 1.95, lengthM - 6));
  const skybox = new THREE.Mesh(skyboxGeo, skyboxGlassMat);
  skybox.position.set(-10.55, 8.15, 0);
  standGroup.add(skybox);

  const colGeo = pool.getGeometry('prop:standCol', () => new THREE.CylinderGeometry(0.18, 0.22, 10.6, 8));
  const trussArmGeo = pool.getGeometry('prop:standTrussArm', () => new THREE.BoxGeometry(12.2, 0.28, 0.26));
  const braceGeo = pool.getGeometry('prop:standBrace', () => {
    const b = new THREE.BoxGeometry(0.18, 3.8, 0.18);
    b.rotateZ(-0.68);
    return b;
  });
  const flagPoleGeo = pool.getGeometry('prop:standFlagPole', () => new THREE.CylinderGeometry(0.035, 0.045, 2.2, 5));
  const flagClothGeo = pool.getGeometry('prop:standFlagClothWave', () => {
    const g = new THREE.PlaneGeometry(1.08, 0.64, 10, 4);
    g.rotateY(-Math.PI / 2);
    g.translate(0, 0, 0.54);
    return g;
  });
  const flagMatA = pool.getMaterial('prop:standFlagRed', () =>
    attachClothWaveShader(
      new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.62 }),
      pool.shaderTimeUniform,
      'roof',
      'red'
    )
  );
  const flagMatB = pool.getMaterial('prop:standFlagBlue', () =>
    attachClothWaveShader(
      new THREE.MeshStandardMaterial({ color: 0x0284c7, roughness: 0.62 }),
      pool.shaderTimeUniform,
      'roof',
      'blue'
    )
  );

  const colStep = lengthM > 60 ? 11 : 9.5;
  const halfSpan = Math.floor((lengthM - 10) * 0.5);
  let flagIdx = 0;
  for (let cz = -halfSpan; cz <= halfSpan; cz += colStep) {
    const col = new THREE.Mesh(colGeo, gantryMat);
    col.position.set(-11.2, 5.3, cz);
    standGroup.add(col);

    const arm = new THREE.Mesh(trussArmGeo, gantryMat);
    arm.position.set(-6.0, roofY - 0.25, cz);
    arm.rotation.z = roofPitch;
    standGroup.add(arm);

    const brace = new THREE.Mesh(braceGeo, gantryMat);
    brace.position.set(-9.6, 8.6, cz);
    standGroup.add(brace);

    const pole = new THREE.Mesh(flagPoleGeo, gantryMat);
    pole.position.set(0.35, roofY + 0.35, cz);
    const cloth = new THREE.Mesh(flagClothGeo, (flagIdx++ + variantIdx) % 2 === 0 ? flagMatA : flagMatB);
    cloth.position.set(0.35, roofY + 1.08, cz);
    standGroup.add(pole, cloth);
  }

  const roofGeo = pool.getGeometry(`prop:standRoof:${lengthM}`, () => new THREE.BoxGeometry(13.4, 0.34, lengthM + 2));
  const roofMat = pool.getMaterial(
    `prop:standRoof:${variantIdx}`,
    () => new THREE.MeshStandardMaterial({ color: roofColorHex, roughness: 0.35, metalness: 0.45 })
  );
  const roof = new THREE.Mesh(roofGeo, roofMat);
  roof.position.set(-6.0, roofY, 0);
  roof.rotation.z = roofPitch;
  roof.castShadow = !deviceIsMobile;
  standGroup.add(roof);

  // Glowing under-canopy LED strip light bar illuminating the seating bowl
  const canopyLightMat = pool.getMaterial(
    'prop:standCanopyLed',
    () =>
      new THREE.MeshStandardMaterial({
        color: 0xf8fafc,
        emissive: 0xe0f2fe,
        emissiveIntensity: 0.85,
        roughness: 0.25,
      })
  );
  const canopyStripGeo = pool.getGeometry(`prop:standCanopyStrip:${lengthM}`, () => new THREE.BoxGeometry(0.18, 0.08, lengthM - 2));
  const canopyStrip = new THREE.Mesh(canopyStripGeo, canopyLightMat);
  canopyStrip.position.set(-2.2, roofY - 0.82, 0);
  standGroup.add(canopyStrip);

  const fasciaGeo = pool.getGeometry(`prop:standFascia:${lengthM}`, () => new THREE.BoxGeometry(0.28, 0.85, lengthM + 2));
  const fascia = new THREE.Mesh(fasciaGeo, bannerTiledMat);
  fascia.position.set(0.45, roofY - 0.9, 0);
  standGroup.add(fascia);

  const spectatorGeo = buildCompositeSpectatorGeometry(pool);
  const spectatorMat = pool.getMaterial('prop:spectator', () =>
    attachSpectatorCrowdShader(
      new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.82 }),
      pool.shaderTimeUniform
    )
  );
  const crowdCount = deviceIsMobile ? Math.round(lengthM * 2.1) : Math.round(lengthM * 4.4);
  const crowd = pool.acquireInstancedMesh(imPrefix, spectatorGeo, spectatorMat, crowdCount, true);
  const dummy = new THREE.Object3D();
  const palette = [0x1e3a5f, 0x334155, 0x991b1b, 0x0f766e, 0xd97706, 0xe2e8f0, 0x475569, 0x7c2d12, 0x1d4ed8];
  const col = new THREE.Color();
  for (let i = 0; i < crowdCount; i++) {
    const tierIdx = i % tiers;
    const along = ((Math.floor(i / tiers) / (crowdCount / tiers)) - 0.5) * (lengthM - 5) + (((i * 17) % 11) - 5) * 0.09;
    const yawJitter = (((i * 29) % 13) - 6) * 0.04;
    dummy.position.set(-2.0 - tierIdx * 2.0, 2.7 + tierIdx * 0.95, along);
    dummy.rotation.set(0, yawJitter, 0);
    dummy.scale.set(0.95 + ((i * 7) % 5) * 0.025, 0.94 + ((i * 13) % 7) * 0.022, 1);
    dummy.updateMatrix();
    crowd.setMatrixAt(i, dummy.matrix);
    col.setHex(palette[(i * 5 + tierIdx * 3) % palette.length]);
    col.offsetHSL((((i * 11) % 7) - 3) * 0.008, 0, (((i * 19) % 7) - 3) * 0.022);
    crowd.setColorAt(i, col);
  }
  crowd.instanceMatrix.needsUpdate = true;
  if (crowd.instanceColor) crowd.instanceColor.needsUpdate = true;
  crowd.computeBoundingSphere();
  standGroup.add(crowd);

  return standGroup;
}
