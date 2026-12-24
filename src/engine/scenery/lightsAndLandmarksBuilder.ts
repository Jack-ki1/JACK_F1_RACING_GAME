import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { TrackAssetPool } from '../trackAssetPool';
import { bakePartForMerge } from './sceneryMath';

export function buildFloodlightGeometries(pool: TrackAssetPool) {
  const mastGeo = pool.getGeometry('prop:floodMast', () => {
    const plinth = new THREE.CylinderGeometry(0.32, 0.4, 0.65, 10);
    plinth.translate(0, 0.325, 0);

    const poleCurve = new THREE.QuadraticBezierCurve3(
      new THREE.Vector3(0, 0.55, 0),
      new THREE.Vector3(0, 9.6, 0.12),
      new THREE.Vector3(0, 10.75, 2.65)
    );
    const curvedTube = new THREE.TubeGeometry(poleCurve, 14, 0.135, 8, false);
    const bannerArm = new THREE.BoxGeometry(0.08, 0.08, 1.35);
    bannerArm.translate(0, 7.65, 0.72);
    const bannerLowerArm = new THREE.BoxGeometry(0.07, 0.07, 1.35);
    bannerLowerArm.translate(0, 4.95, 0.72);

    const merged = mergeGeometries([
      bakePartForMerge(plinth, 0x94a3b8, 0.88, 1.0, 0, 0.65),
      bakePartForMerge(curvedTube, 0xd8e1eb, 0.92, 1.05, 0.5, 10.8),
      bakePartForMerge(bannerArm, 0x94a3b8, 0.9, 1.0, 7.5, 7.8),
      bakePartForMerge(bannerLowerArm, 0x94a3b8, 0.9, 1.0, 4.8, 5.1),
    ]);
    plinth.dispose();
    curvedTube.dispose();
    bannerArm.dispose();
    bannerLowerArm.dispose();
    return merged;
  });

  const housingGeo = pool.getGeometry('prop:floodHousing', () => {
    const hood = new THREE.BoxGeometry(1.95, 0.42, 0.62);
    hood.rotateX(0.34);
    return hood;
  });

  const lampGeo = pool.getGeometry('prop:floodLampArray', () => {
    const face = new THREE.BoxGeometry(1.85, 0.34, 0.24);
    face.rotateX(0.34);
    face.translate(0, -0.05, 0.22);
    return face;
  });

  const poleBannerGeo = pool.getGeometry('prop:poleBannerVertWave', () => {
    const g = new THREE.PlaneGeometry(1.16, 2.58, 6, 10);
    g.rotateY(Math.PI / 2);
    return g;
  });

  return { mastGeo, housingGeo, lampGeo, poleBannerGeo };
}

export function buildMarshalPostGeometries(pool: TrackAssetPool) {
  const shelterGeo = pool.getGeometry('prop:marshalShelterV2', () => {
    const parts: THREE.BufferGeometry[] = [];
    // Grounded concrete safety plinth + sloped blast shield barrier
    const plinth = new THREE.BoxGeometry(3.2, 0.36, 2.0);
    plinth.translate(0, 0.08, 0);
    parts.push(bakePartForMerge(plinth, 0x64748b, 0.62, 0.92, -0.1, 0.3));
    plinth.dispose();

    const bunker = new THREE.BoxGeometry(2.9, 1.12, 0.42);
    bunker.rotateX(0.14);
    bunker.translate(0, 0.72, 0.66);
    parts.push(bakePartForMerge(bunker, 0x94a3b8, 0.78, 1.0, 0.2, 1.3));
    bunker.dispose();

    // Raised steel legs supporting the marshal cabin
    for (const sx of [-1.02, 1.02]) {
      for (const sz of [-0.62, 0.46]) {
        const leg = new THREE.CylinderGeometry(0.065, 0.075, 1.15, 6);
        leg.translate(sx, 0.65, sz);
        parts.push(bakePartForMerge(leg, 0x334155, 0.68, 0.98, 0.1, 1.25));
        leg.dispose();
      }
    }

    // Articulated orange fiberglass cabin + dark tinted panoramic visor band + corner mullions
    const cabinLower = new THREE.BoxGeometry(2.35, 0.88, 1.38);
    cabinLower.translate(0, 1.56, -0.14);
    parts.push(bakePartForMerge(cabinLower, 0xf97316, 0.82, 1.0, 1.1, 2.0));
    cabinLower.dispose();

    const visor = new THREE.BoxGeometry(2.38, 0.62, 1.32);
    visor.translate(0, 2.26, -0.12);
    parts.push(bakePartForMerge(visor, 0x0f1c2e, 0.74, 0.96, 1.9, 2.6));
    visor.dispose();

    for (const mx of [-1.14, 0, 1.14]) {
      const mul = new THREE.BoxGeometry(0.1, 0.68, 0.12);
      mul.translate(mx, 2.26, 0.52);
      parts.push(bakePartForMerge(mul, 0xea580c, 0.82, 1.0, 1.9, 2.6));
      mul.dispose();
    }

    // Cantilevered pitched overhang roof with fascia trim
    const roof = new THREE.BoxGeometry(2.75, 0.18, 1.95);
    roof.rotateX(0.12);
    roof.translate(0, 2.68, -0.02);
    parts.push(bakePartForMerge(roof, 0xe2e8f0, 0.88, 1.02, 2.5, 2.9));
    roof.dispose();

    const roofTrim = new THREE.BoxGeometry(2.78, 0.1, 0.12);
    roofTrim.translate(0, 2.54, 0.94);
    parts.push(bakePartForMerge(roofTrim, 0xf97316, 0.9, 1.04, 2.4, 2.7));
    roofTrim.dispose();

    // Signal flag mast + rear access rail bar
    const pole = new THREE.CylinderGeometry(0.045, 0.06, 4.1, 7);
    pole.translate(1.18, 2.05, 0.45);
    parts.push(bakePartForMerge(pole, 0x334155, 0.85, 1.0, 0, 4.1));
    pole.dispose();

    const guardRail = new THREE.BoxGeometry(2.7, 0.08, 0.08);
    guardRail.translate(0, 1.38, 0.72);
    parts.push(bakePartForMerge(guardRail, 0xfacc15, 0.85, 1.04, 1.3, 1.5));
    guardRail.dispose();

    const merged = mergeGeometries(parts);
    parts.forEach((p) => p.dispose());
    return merged;
  });

  const signGeo = pool.getGeometry('prop:marshalSignBoard', () => new THREE.BoxGeometry(0.92, 0.92, 0.14));

  return { shelterGeo, signGeo };
}

export function buildVenueLandmarkGroup(
  circuitId: string,
  pool: TrackAssetPool,
  deviceIsMobile: boolean
): THREE.Group {
  const landmark = new THREE.Group();

  const steelMat = pool.getMaterial(
    'landmark:steel',
    () => new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.35, metalness: 0.72 })
  );
  const darkBaseMat = pool.getMaterial(
    'landmark:darkBase',
    () => new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.55, metalness: 0.45 })
  );
  const glassMat = pool.getMaterial(
    'landmark:glass',
    () =>
      new THREE.MeshStandardMaterial({
        color: 0x164463,
        emissive: 0x0c4a6e,
        emissiveIntensity: 0.24,
        roughness: 0.14,
        metalness: 0.84,
      })
  );
  const accentRedMat = pool.getMaterial(
    'landmark:accentRed',
    () => new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.4, metalness: 0.2 })
  );

  if (circuitId === 'jp-1962' || circuitId === 'sg-2008') {
    const legGeo = pool.getGeometry('landmark:wheelLeg', () => new THREE.CylinderGeometry(0.32, 0.55, 22, 6));
    const legL = new THREE.Mesh(legGeo, steelMat);
    legL.position.set(-4.5, 10.2, 0);
    legL.rotation.z = -0.34;
    const legR = new THREE.Mesh(legGeo, steelMat);
    legR.position.set(4.5, 10.2, 0);
    legR.rotation.z = 0.34;

    const rimGeo = pool.getGeometry('landmark:wheelRim', () => new THREE.TorusGeometry(13.5, 0.42, 8, 28));
    const rim = new THREE.Mesh(rimGeo, glassMat);
    rim.position.set(0, 19.5, 0);

    const innerRimGeo = pool.getGeometry('landmark:wheelInnerRim', () => new THREE.TorusGeometry(8.5, 0.24, 6, 20));
    const innerRim = new THREE.Mesh(innerRimGeo, steelMat);
    innerRim.position.set(0, 19.5, 0);

    const spokeGeo = pool.getGeometry('landmark:wheelSpoke', () => new THREE.CylinderGeometry(0.11, 0.11, 26.8, 5));
    for (let s = 0; s < 6; s++) {
      const spk = new THREE.Mesh(spokeGeo, steelMat);
      spk.position.set(0, 19.5, 0);
      spk.rotation.z = (s / 6) * Math.PI;
      landmark.add(spk);
    }

    const podGeo = pool.getGeometry('landmark:wheelPod', () => new THREE.BoxGeometry(1.4, 1.5, 1.4));
    for (let g = 0; g < 12; g++) {
      const ang = (g / 12) * Math.PI * 2;
      const pod = new THREE.Mesh(podGeo, g % 2 === 0 ? accentRedMat : darkBaseMat);
      pod.position.set(Math.cos(ang) * 13.5, 19.5 + Math.sin(ang) * 13.5 - 0.85, 0);
      landmark.add(pod);
    }
    landmark.add(legL, legR, rim, innerRim);
    return landmark;
  }

  if (circuitId === 'at-1969') {
    // Styrian Alpine Twin-Arch Glass Lookout Pavilion
    const plinthGeo = pool.getGeometry('landmark:styrianPlinth', () => new THREE.BoxGeometry(28, 3.2, 14));
    const plinth = new THREE.Mesh(plinthGeo, darkBaseMat);
    plinth.position.y = 1.6;
    plinth.receiveShadow = true;

    const archGeo = pool.getGeometry('landmark:styrianArch', () => new THREE.TorusGeometry(13.5, 0.85, 10, 32, Math.PI));
    const archF = new THREE.Mesh(archGeo, steelMat);
    archF.position.set(0, 2.2, 4.2);
    archF.castShadow = !deviceIsMobile;
    const archB = new THREE.Mesh(archGeo, steelMat);
    archB.position.set(0, 2.2, -4.2);
    archB.castShadow = !deviceIsMobile;

    const deckGeo = pool.getGeometry('landmark:styrianDeck', () => new THREE.BoxGeometry(19, 3.4, 7.6));
    const deck = new THREE.Mesh(deckGeo, glassMat);
    deck.position.set(0, 12.2, 0);

    const ringGeo = pool.getGeometry('landmark:styrianRing', () => new THREE.TorusGeometry(5.2, 0.42, 8, 24));
    const ring = new THREE.Mesh(ringGeo, accentRedMat);
    ring.position.set(0, 16.5, 0);

    landmark.add(plinth, archF, archB, deck, ring);
    return landmark;
  }

  if (circuitId === 'us-2012' || circuitId === 'bh-2002' || circuitId === 'au-1953') {
    const baseGeo = pool.getGeometry('landmark:towerPedestal', () => new THREE.CylinderGeometry(3.2, 4.6, 4.0, 10));
    const base = new THREE.Mesh(baseGeo, darkBaseMat);
    base.position.y = 2.0;

    const shaftGeo = pool.getGeometry('landmark:towerShaft', () => new THREE.CylinderGeometry(1.3, 2.4, 34, 10));
    const shaft = new THREE.Mesh(shaftGeo, steelMat);
    shaft.position.y = 20;
    shaft.castShadow = !deviceIsMobile;

    const deckGeo = pool.getGeometry('landmark:towerPod', () => new THREE.CylinderGeometry(7.2, 4.6, 2.8, 16));
    const deck = new THREE.Mesh(deckGeo, glassMat);
    deck.position.y = 33.5;

    const haloGeo = pool.getGeometry('landmark:towerHalo', () => new THREE.TorusGeometry(7.6, 0.38, 8, 24));
    const halo = new THREE.Mesh(haloGeo, accentRedMat);
    halo.rotation.x = Math.PI / 2;
    halo.position.y = 34.4;

    const needleGeo = pool.getGeometry('landmark:towerNeedle', () => new THREE.CylinderGeometry(0.12, 0.65, 14, 6));
    const needle = new THREE.Mesh(needleGeo, steelMat);
    needle.position.y = 42.5;

    landmark.add(base, shaft, deck, halo, needle);
    return landmark;
  }

  if (circuitId === 'az-2016') {
    const stoneMat = pool.getMaterial(
      'landmark:sandstone',
      () => new THREE.MeshStandardMaterial({ color: 0xc9ae82, roughness: 0.88, metalness: 0.04 })
    );
    const towerGeo = pool.getGeometry('landmark:bakuTower', () => new THREE.CylinderGeometry(4.6, 5.2, 21, 14));
    const tower = new THREE.Mesh(towerGeo, stoneMat);
    tower.position.set(0, 10.5, 0);

    const wallGeo = pool.getGeometry('landmark:bakuWall', () => new THREE.BoxGeometry(22, 8.5, 3.2));
    const wall = new THREE.Mesh(wallGeo, stoneMat);
    wall.position.set(0, 4.25, -4.5);

    const merlonGeo = pool.getGeometry('landmark:bakuMerlon', () => new THREE.BoxGeometry(1.4, 1.4, 1.8));
    for (let m = -9; m <= 9; m += 3) {
      const merlon = new THREE.Mesh(merlonGeo, stoneMat);
      merlon.position.set(m, 9.2, -4.5);
      landmark.add(merlon);
    }
    landmark.add(tower, wall);
    return landmark;
  }

  if (circuitId === 'ae-2009' || circuitId === 'sa-2021') {
    const shellGeo = pool.getGeometry('landmark:yasShell', () => {
      const g = new THREE.SphereGeometry(11, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.55);
      g.scale(1.35, 0.78, 1.85);
      return g;
    });
    const shell = new THREE.Mesh(shellGeo, glassMat);
    shell.position.y = 2.0;

    const plinthGeo = pool.getGeometry('landmark:yasPlinth', () => new THREE.BoxGeometry(26, 4.2, 34));
    const plinth = new THREE.Mesh(plinthGeo, darkBaseMat);
    plinth.position.y = 2.1;

    landmark.add(plinth, shell);
    return landmark;
  }

  if (circuitId === 'it-1922') {
    // Monza flagship landmark: Historic Sopraelevata curved banked concrete viaduct + Royal Park Stone Triumphal Archway
    const stoneMat = pool.getMaterial(
      'landmark:monzaStone',
      () => new THREE.MeshStandardMaterial({ color: 0xd9cfc1, roughness: 0.88, metalness: 0.03 })
    );
    const concreteMat = pool.getMaterial(
      'landmark:monzaConcrete',
      () => new THREE.MeshStandardMaterial({ color: 0xc2c8d0, roughness: 0.86, metalness: 0.05 })
    );
    const ironMat = pool.getMaterial(
      'landmark:monzaIron',
      () => new THREE.MeshStandardMaterial({ color: 0x1e2530, roughness: 0.48, metalness: 0.72 })
    );

    // 1. Curved Historic Sopraelevata Banked Oval Remnant (7 articulated concrete slabs + vaulted piers)
    const ovalGroup = new THREE.Group();
    const bankGeo = pool.getGeometry('landmark:monzaBankDeckV2', () => {
      const slab = new THREE.BoxGeometry(8.6, 0.95, 12.2);
      slab.rotateX(0.56);
      const lipLow = new THREE.BoxGeometry(8.6, 0.85, 0.55);
      lipLow.translate(0, -2.75, 5.25);
      const lipHigh = new THREE.BoxGeometry(8.6, 1.25, 0.6);
      lipHigh.translate(0, 3.65, -5.05);
      return mergeGeometries([
        bakePartForMerge(slab, 0xbec5ce, 0.78, 1.0, -3.5, 4.0),
        bakePartForMerge(lipLow, 0x8f98a4, 0.68, 0.92, -3.5, -1.8),
        bakePartForMerge(lipHigh, 0xd8dee6, 0.84, 1.02, 2.8, 4.5),
      ]);
    });
    const pierGeo = pool.getGeometry('landmark:monzaVaultPierV2', () => {
      const colF = new THREE.BoxGeometry(1.1, 4.8, 1.2);
      colF.translate(0, 2.4, 3.2);
      const colM = new THREE.BoxGeometry(1.2, 7.6, 1.3);
      colM.translate(0, 3.8, -0.4);
      const colR = new THREE.BoxGeometry(1.35, 10.6, 1.5);
      colR.translate(0, 5.3, -4.1);
      const brace = new THREE.BoxGeometry(0.95, 0.95, 8.6);
      brace.rotateX(-0.56);
      brace.translate(0, 6.4, -0.4);
      return mergeGeometries([
        bakePartForMerge(colF, 0x88919e, 0.62, 0.92, 0, 5.0),
        bakePartForMerge(colM, 0x7b8492, 0.60, 0.92, 0, 8.0),
        bakePartForMerge(colR, 0x6f7886, 0.58, 0.92, 0, 10.6),
        bakePartForMerge(brace, 0x9aa3af, 0.72, 0.98, 3.0, 9.8),
      ]);
    });
    for (let s = 0; s < 7; s++) {
      const ang = (s - 3) * 0.16;
      const rad = 48;
      const sx = Math.sin(ang) * rad;
      const sz = Math.cos(ang) * rad - rad - 10;
      const seg = new THREE.Mesh(bankGeo, concreteMat);
      seg.position.set(sx, 7.1, sz);
      seg.rotation.y = ang;
      seg.castShadow = !deviceIsMobile;
      seg.receiveShadow = true;
      ovalGroup.add(seg);

      const pier = new THREE.Mesh(pierGeo, darkBaseMat);
      pier.position.set(sx, -0.5, sz);
      pier.rotation.y = ang;
      pier.castShadow = !deviceIsMobile;
      ovalGroup.add(pier);
    }

    // 2. Royal Park Triumphal Stone Archway (stepped plinths, fluted twin piers, voussoir arch, cornice pediment, ironwork crest)
    const archGroup = new THREE.Group();
    const archGeo = pool.getGeometry('landmark:monzaRoyalArchV2', () => {
      const parts: THREE.BufferGeometry[] = [];
      for (const side of [-1, 1] as const) {
        const px = side * 6.8;
        const baseStep = new THREE.BoxGeometry(4.2, 1.35, 3.6);
        baseStep.translate(px, 0.5, 0);
        parts.push(bakePartForMerge(baseStep, 0xbab0a0, 0.62, 0.92, -0.3, 1.2));
        baseStep.dispose();

        const pier = new THREE.BoxGeometry(3.2, 9.2, 2.7);
        pier.translate(px, 5.7, 0);
        parts.push(bakePartForMerge(pier, 0xd8cec0, 0.72, 1.0, 1.1, 10.4));
        pier.dispose();

        // Classical projecting stone pilasters flanking each pier
        for (const ox of [-1.1, 1.1]) {
          const pilaster = new THREE.BoxGeometry(0.55, 8.6, 3.05);
          pilaster.translate(px + ox, 5.6, 0);
          parts.push(bakePartForMerge(pilaster, 0xe5dccf, 0.78, 1.02, 1.2, 10.2));
          pilaster.dispose();
        }

        const capital = new THREE.BoxGeometry(3.9, 0.72, 3.35);
        capital.translate(px, 10.55, 0);
        parts.push(bakePartForMerge(capital, 0xe6ddd0, 0.84, 1.04, 10.1, 11.0));
        capital.dispose();
      }

      // Segmented stone semicircular arch ring spanning between twin piers
      const archSegs = 12;
      const archR = 5.4;
      for (let a = 0; a < archSegs; a++) {
        const theta = ((a + 0.5) / archSegs) * Math.PI;
        const isKey = a === 5 || a === 6;
        const voussoir = new THREE.BoxGeometry(1.75, isKey ? 1.85 : 1.45, isKey ? 2.95 : 2.55);
        voussoir.rotateZ(theta - Math.PI * 0.5);
        voussoir.translate(Math.cos(theta) * archR, 8.8 + Math.sin(theta) * archR, 0);
        parts.push(bakePartForMerge(voussoir, isKey ? 0xe8e0d3 : 0xd6ccbe, 0.8, 1.02, 8.0, 16.0));
        voussoir.dispose();
      }

      // Stepped classical entablature cornice & Italian attic parapet
      const frieze = new THREE.BoxGeometry(18.2, 1.9, 3.1);
      frieze.translate(0, 14.9, 0);
      parts.push(bakePartForMerge(frieze, 0xd8cec0, 0.82, 1.02, 13.8, 16.0));
      frieze.dispose();

      const cornice = new THREE.BoxGeometry(19.6, 0.75, 3.9);
      cornice.translate(0, 16.2, 0);
      parts.push(bakePartForMerge(cornice, 0xebe3d7, 0.88, 1.05, 15.8, 16.7));
      cornice.dispose();

      const attic = new THREE.BoxGeometry(13.6, 1.65, 2.6);
      attic.translate(0, 17.35, 0);
      parts.push(bakePartForMerge(attic, 0xd5cbbd, 0.86, 1.02, 16.5, 18.3));
      attic.dispose();

      const merged = mergeGeometries(parts);
      parts.forEach((p) => p.dispose());
      return merged;
    });
    const archMesh = new THREE.Mesh(archGeo, stoneMat);
    archMesh.castShadow = !deviceIsMobile;
    archMesh.receiveShadow = true;
    archGroup.add(archMesh);

    // Ornate wrought-iron crest spire & Rosso Corsa medallion plaque
    const plaqueGeo = pool.getGeometry('landmark:monzaPlaque', () => new THREE.CylinderGeometry(1.15, 1.15, 0.28, 16));
    const plaque = new THREE.Mesh(plaqueGeo, accentRedMat);
    plaque.rotation.x = Math.PI * 0.5;
    plaque.position.set(0, 17.35, 1.38);
    const gateBarGeo = pool.getGeometry('landmark:monzaGateBar', () => new THREE.BoxGeometry(10.6, 0.16, 0.16));
    const gateTop = new THREE.Mesh(gateBarGeo, ironMat);
    gateTop.position.set(0, 8.6, 0);
    archGroup.add(plaque, gateTop);

    landmark.add(ovalGroup, archGroup);
    return landmark;
  }

  if (circuitId === 'be-1925') {
    // Spa Ardennes timber-framed chalet hospitality pavilion & fluted Raidillon hilltop media tower
    const timberMat = pool.getMaterial(
      'landmark:spaTimber',
      () => new THREE.MeshStandardMaterial({ color: 0x5c4033, roughness: 0.88, metalness: 0.04 })
    );
    const baseGeo = pool.getGeometry('landmark:spaBaseV2', () => {
      const plinth = new THREE.BoxGeometry(25.6, 1.4, 13.8);
      plinth.translate(0, 0.5, 0);
      const podium = new THREE.BoxGeometry(24, 4.4, 12);
      podium.translate(0, 3.2, 0);
      const terrace = new THREE.BoxGeometry(24.6, 0.34, 2.2);
      terrace.translate(0, 5.45, 6.4);
      return mergeGeometries([plinth, podium, terrace]);
    });
    const base = new THREE.Mesh(baseGeo, darkBaseMat);
    base.castShadow = !deviceIsMobile;
    base.receiveShadow = true;

    const chaletGeo = pool.getGeometry('landmark:spaChaletV2', () => {
      const parts: THREE.BufferGeometry[] = [];
      const body = new THREE.BoxGeometry(21.4, 4.1, 10.2);
      body.translate(0, 7.45, -0.4);
      parts.push(body);
      for (let mx = -9; mx <= 9; mx += 3) {
        const post = new THREE.BoxGeometry(0.32, 4.2, 0.48);
        post.translate(mx, 7.45, 4.82);
        parts.push(post);
      }
      const rail = new THREE.BoxGeometry(23.6, 0.14, 0.14);
      rail.translate(0, 6.42, 7.35);
      parts.push(rail);
      const merged = mergeGeometries(parts);
      parts.forEach((p) => p.dispose());
      return merged;
    });
    const chalet = new THREE.Mesh(chaletGeo, timberMat);
    chalet.castShadow = !deviceIsMobile;

    const spaGlassGeo = pool.getGeometry('landmark:spaGlassV2', () => new THREE.BoxGeometry(20.6, 2.35, 0.25));
    const spaGlass = new THREE.Mesh(spaGlassGeo, glassMat);
    spaGlass.position.set(0, 7.55, 4.78);

    const roofGeo = pool.getGeometry('landmark:spaRoofV2', () => {
      const mainRoof = new THREE.ConeGeometry(16.6, 4.9, 4);
      mainRoof.rotateY(Math.PI * 0.25);
      mainRoof.scale(1.12, 1.0, 0.72);
      const dormer = new THREE.BoxGeometry(6.4, 2.2, 3.2);
      dormer.translate(0, -0.8, 4.1);
      const merged = mergeGeometries([mainRoof, dormer]);
      mainRoof.dispose();
      dormer.dispose();
      return merged;
    });
    const roof = new THREE.Mesh(roofGeo, accentRedMat);
    roof.position.set(0, 11.75, -0.3);
    roof.castShadow = !deviceIsMobile;

    const towerShaftGeo = pool.getGeometry('landmark:spaTowerShaftV2', () => {
      const core = new THREE.CylinderGeometry(1.85, 2.35, 21.5, 14);
      core.translate(0, 10.75, 0);
      const pod = new THREE.CylinderGeometry(3.4, 2.25, 3.1, 16);
      pod.translate(0, 22.4, 0);
      return mergeGeometries([core, pod]);
    });
    const boxTower = new THREE.Mesh(towerShaftGeo, glassMat);
    boxTower.position.set(-14.6, 0, 2.2);
    const crownHaloGeo = pool.getGeometry('landmark:spaTowerCrownV2', () => new THREE.TorusGeometry(3.55, 0.22, 8, 22));
    const crownHalo = new THREE.Mesh(crownHaloGeo, accentRedMat);
    crownHalo.rotation.x = Math.PI * 0.5;
    crownHalo.position.set(-14.6, 23.9, 2.2);
    landmark.add(base, chalet, spaGlass, roof, boxTower, crownHalo);
    return landmark;
  }

  if (circuitId === 'gb-1948') {
    // Silverstone sweeping gull-wing paddock complex with articulated ribs & mullions
    const wingBaseGeo = pool.getGeometry('landmark:silvBaseV2', () => {
      const plinth = new THREE.BoxGeometry(34, 1.0, 15);
      plinth.translate(0, 0.4, 0);
      const podium = new THREE.BoxGeometry(32, 5.8, 13);
      podium.translate(0, 3.5, 0);
      return mergeGeometries([plinth, podium]);
    });
    const wingBase = new THREE.Mesh(wingBaseGeo, darkBaseMat);
    wingBase.castShadow = !deviceIsMobile;
    wingBase.receiveShadow = true;
    const glassSpineGeo = pool.getGeometry('landmark:silvGlass', () => new THREE.BoxGeometry(30, 3.8, 11.2));
    const glassSpine = new THREE.Mesh(glassSpineGeo, glassMat);
    glassSpine.position.y = 8.1;
    const gullRibsGeo = pool.getGeometry('landmark:silvGullRibsV2', () => {
      const parts: THREE.BufferGeometry[] = [];
      const deckL = new THREE.BoxGeometry(19.2, 0.56, 16.4);
      deckL.rotateZ(-0.14);
      deckL.translate(-8.5, 11.4, 0);
      parts.push(deckL);
      const deckR = new THREE.BoxGeometry(19.2, 0.56, 16.4);
      deckR.rotateZ(0.14);
      deckR.translate(8.5, 11.4, 0);
      parts.push(deckR);
      for (let mx = -14; mx <= 14; mx += 3.5) {
        const mullion = new THREE.BoxGeometry(0.24, 4.1, 11.5);
        mullion.translate(mx, 8.1, 0);
        parts.push(mullion);
      }
      const ridge = new THREE.BoxGeometry(4.2, 0.68, 16.8);
      ridge.translate(0, 10.12, 0);
      parts.push(ridge);
      const merged = mergeGeometries(parts);
      parts.forEach((p) => p.dispose());
      return merged;
    });
    const gullWing = new THREE.Mesh(gullRibsGeo, steelMat);
    gullWing.castShadow = !deviceIsMobile;
    landmark.add(wingBase, glassSpine, gullWing);
    return landmark;
  }

  const pavBaseGeo = pool.getGeometry('landmark:pavBase', () => new THREE.BoxGeometry(22, 6.2, 12));
  const pavBase = new THREE.Mesh(pavBaseGeo, darkBaseMat);
  pavBase.position.y = 3.1;

  const pavGlassGeo = pool.getGeometry('landmark:pavGlass', () => new THREE.BoxGeometry(20.6, 3.4, 10.6));
  const pavGlass = new THREE.Mesh(pavGlassGeo, glassMat);
  pavGlass.position.y = 7.8;

  const pavWingGeo = pool.getGeometry('landmark:pavWing', () => new THREE.BoxGeometry(26, 0.55, 14.5));
  const pavWing = new THREE.Mesh(pavWingGeo, steelMat);
  pavWing.position.y = 10.1;
  pavWing.rotation.x = -0.08;

  landmark.add(pavBase, pavGlass, pavWing);
  return landmark;
}
