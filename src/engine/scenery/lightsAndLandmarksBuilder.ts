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
  const shelterGeo = pool.getGeometry('prop:marshalShelter', () => {
    const bunker = new THREE.BoxGeometry(2.6, 1.15, 1.4);
    bunker.translate(0, 0.575, 0);
    const cabin = new THREE.BoxGeometry(2.1, 1.95, 1.15);
    cabin.translate(0, 1.02, -0.15);
    const roof = new THREE.BoxGeometry(2.45, 0.18, 1.65);
    roof.rotateX(0.12);
    roof.translate(0, 2.08, -0.05);
    const pole = new THREE.CylinderGeometry(0.05, 0.06, 3.6, 6);
    pole.translate(0.95, 1.8, 0.4);

    const merged = mergeGeometries([
      bakePartForMerge(bunker, 0x475569, 0.82, 1.0, 0, 1.15),
      bakePartForMerge(cabin, 0xf97316, 0.85, 1.0, 0, 2.0),
      bakePartForMerge(roof, 0xe2e8f0, 0.9, 1.0, 1.9, 2.2),
      bakePartForMerge(pole, 0x334155, 0.9, 1.0, 0, 3.6),
    ]);
    bunker.dispose();
    cabin.dispose();
    roof.dispose();
    pole.dispose();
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

  if (circuitId === 'us-2012' || circuitId === 'bh-2002' || circuitId === 'at-1969' || circuitId === 'au-1953') {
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
    // Monza historic banking viaduct buttresses & Park Autodrome timing spire
    const concreteMat = pool.getMaterial(
      'landmark:monzaConcrete',
      () => new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.86, metalness: 0.05 })
    );
    const slabGeo = pool.getGeometry('landmark:monzaBankSlab', () => {
      const g = new THREE.BoxGeometry(28, 1.1, 11);
      g.rotateX(0.48);
      return g;
    });
    const slab = new THREE.Mesh(slabGeo, concreteMat);
    slab.position.set(0, 5.2, -3.5);
    const pillarGeo = pool.getGeometry('landmark:monzaPillar', () => new THREE.BoxGeometry(1.4, 9.2, 1.8));
    for (let px = -10; px <= 10; px += 5) {
      const p = new THREE.Mesh(pillarGeo, darkBaseMat);
      p.position.set(px, 4.6, -6.2);
      landmark.add(p);
    }
    const spireGeo = pool.getGeometry('landmark:monzaSpire', () => new THREE.BoxGeometry(4.2, 22, 4.2));
    const spire = new THREE.Mesh(spireGeo, accentRedMat);
    spire.position.set(16.5, 11, 0);
    spire.castShadow = !deviceIsMobile;
    landmark.add(slab, spire);
    return landmark;
  }

  if (circuitId === 'be-1925') {
    // Spa Ardennes chalet pavilion & Raidillon hilltop media tower
    const timberMat = pool.getMaterial(
      'landmark:spaTimber',
      () => new THREE.MeshStandardMaterial({ color: 0x5c4033, roughness: 0.88, metalness: 0.04 })
    );
    const baseGeo = pool.getGeometry('landmark:spaBase', () => new THREE.BoxGeometry(24, 5.2, 12));
    const base = new THREE.Mesh(baseGeo, darkBaseMat);
    base.position.set(0, 2.6, 0);
    const chaletGeo = pool.getGeometry('landmark:spaChalet', () => new THREE.BoxGeometry(21, 4.2, 10.5));
    const chalet = new THREE.Mesh(chaletGeo, timberMat);
    chalet.position.set(0, 7.2, 0);
    const roofGeo = pool.getGeometry('landmark:spaRoof', () => {
      const r = new THREE.ConeGeometry(16, 4.8, 4);
      r.rotateY(Math.PI * 0.25);
      return r;
    });
    const roof = new THREE.Mesh(roofGeo, accentRedMat);
    roof.position.set(0, 11.4, 0);
    const boxTowerGeo = pool.getGeometry('landmark:spaTower', () => new THREE.CylinderGeometry(1.8, 2.2, 24, 12));
    const boxTower = new THREE.Mesh(boxTowerGeo, glassMat);
    boxTower.position.set(-14, 12, 2);
    landmark.add(base, chalet, roof, boxTower);
    return landmark;
  }

  if (circuitId === 'gb-1948') {
    // Silverstone sweeping gull-wing paddock complex
    const wingBaseGeo = pool.getGeometry('landmark:silvBase', () => new THREE.BoxGeometry(32, 6.4, 13));
    const wingBase = new THREE.Mesh(wingBaseGeo, darkBaseMat);
    wingBase.position.y = 3.2;
    const glassSpineGeo = pool.getGeometry('landmark:silvGlass', () => new THREE.BoxGeometry(30, 3.8, 11.2));
    const glassSpine = new THREE.Mesh(glassSpineGeo, glassMat);
    glassSpine.position.y = 8.1;
    const gullLeftGeo = pool.getGeometry('landmark:silvGullL', () => {
      const g = new THREE.BoxGeometry(19, 0.75, 16);
      g.rotateZ(-0.14);
      return g;
    });
    const gullRightGeo = pool.getGeometry('landmark:silvGullR', () => {
      const g = new THREE.BoxGeometry(19, 0.75, 16);
      g.rotateZ(0.14);
      return g;
    });
    const gullL = new THREE.Mesh(gullLeftGeo, steelMat);
    gullL.position.set(-8.5, 11.4, 0);
    const gullR = new THREE.Mesh(gullRightGeo, steelMat);
    gullR.position.set(8.5, 11.4, 0);
    landmark.add(wingBase, glassSpine, gullL, gullR);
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
