import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { TrackDesignData } from '../../track/TrackDesign';
import { TrackData } from '../../types/racing';
import { RainOcclusionVolume } from '../particleSystem';
import { ProceduralTexturePack } from '../proceduralTextures';
import { buildGrandstandGroup } from '../scenery/grandstandsBuilder';
import { TerrainSystemHandle } from '../terrainBuilder';
import { TrackAssetPool } from '../trackAssetPool';
import { isOffsetClearOfTrack } from './ribbonGeometry';

export interface PitAndGantryParams {
  track: TrackData;
  design: TrackDesignData;
  pool: TrackAssetPool;
  textures: ProceduralTexturePack;
  terrain: TerrainSystemHandle;
  concreteMat: THREE.MeshStandardMaterial;
  asphaltMat: THREE.MeshStandardMaterial;
  deviceIsMobile: boolean;
  deviceIsMobilePhone: boolean;
  group: THREE.Group;
  rainOcclusionVolumes: RainOcclusionVolume[];
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T;
  trackMat: <T extends THREE.Material>(m: T) => T;
}

export interface PitAndGantryResult {
  startLightMaterials: THREE.MeshStandardMaterial[];
}

export function buildPitAndGantryComplex(params: PitAndGantryParams): PitAndGantryResult {
  const {
    track,
    design,
    pool,
    textures,
    terrain,
    concreteMat,
    asphaltMat,
    deviceIsMobile,
    deviceIsMobilePhone,
    group,
    rainOcclusionVolumes,
    trackGeo,
    trackMat,
  } = params;

  const samples = track.samples;
  const designSamples = design.samples;
  const n = samples.length;

  const sf = samples[0];
  const sfDs = designSamples[0];
  const sfLeftW = sfDs.halfWidthLeftM;
  const sfRightW = sfDs.halfWidthRightM;
  const sfFullW = sfLeftW + sfRightW;
  const sfCenterOffX = (sfLeftW - sfRightW) * 0.5;
  const pitLocalSign = -design.pitSide;

  const sfGroup = new THREE.Group();
  sfGroup.position.copy(sf.position);
  sfGroup.rotation.y = Math.atan2(sf.tangent.x, sf.tangent.z);

  const sfWKey = Math.round(sfFullW * 10);
  const sfGeo = pool.getGeometry(`sf:strip:${sfWKey}`, () => {
    const g = new THREE.PlaneGeometry(Math.max(6, sfFullW - 0.5), 2.8);
    g.rotateX(-Math.PI / 2);
    return g;
  });
  const sfMat = pool.getMaterial(
    'sf:strip',
    () =>
      new THREE.MeshStandardMaterial({
        map: textures.startFinishMap,
        roughness: 0.7,
        polygonOffset: true,
        polygonOffsetFactor: -3,
        polygonOffsetUnits: -3,
      })
  );
  const sfStrip = new THREE.Mesh(sfGeo, sfMat);
  sfStrip.position.set(sfCenterOffX, 0.04, 0);
  sfStrip.receiveShadow = true;
  sfGroup.add(sfStrip);

  const timingStripMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xf8fafc,
      roughness: 0.52,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
    })
  );
  const drsLineMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x34d399,
      roughness: 0.48,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
    })
  );
  for (const splitT of design.sectorSplitsT) {
    const idx = Math.floor((((splitT % 1) + 1) % 1) * n) % n;
    const sp = samples[idx];
    const ds = designSamples[idx];
    const width = ds.halfWidthLeftM + ds.halfWidthRightM - 0.4;
    const barGeo = trackGeo(new THREE.PlaneGeometry(width, 0.42));
    barGeo.rotateX(-Math.PI / 2);
    const bar = new THREE.Mesh(barGeo, timingStripMat);
    const centerShift = (ds.halfWidthRightM - ds.halfWidthLeftM) * 0.5;
    bar.position.copy(sp.position).addScaledVector(sp.right, centerShift);
    bar.position.y += 0.036;
    bar.rotation.y = Math.atan2(sp.tangent.x, sp.tangent.z);
    group.add(bar);
  }
  for (const anchor of design.anchors) {
    if (anchor.type !== 'drs_board') continue;
    const idx = Math.floor((((anchor.t % 1) + 1) % 1) * n) % n;
    const sp = samples[idx];
    const ds = designSamples[idx];
    const width = ds.halfWidthLeftM + ds.halfWidthRightM - 0.5;
    const drsBarGeo = trackGeo(new THREE.PlaneGeometry(width, 0.34));
    drsBarGeo.rotateX(-Math.PI / 2);
    const drsBar = new THREE.Mesh(drsBarGeo, drsLineMat);
    drsBar.position.copy(sp.position).addScaledVector(sp.right, (ds.halfWidthRightM - ds.halfWidthLeftM) * 0.5);
    drsBar.position.y += 0.035;
    drsBar.rotation.y = Math.atan2(sp.tangent.x, sp.tangent.z);
    group.add(drsBar);
  }

  const gridLineMat = pool.getMaterial(
    'sf:gridLine',
    () => new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.58 })
  );
  const gridFrontGeo = pool.getGeometry('sf:gridFront', () => {
    const g = new THREE.PlaneGeometry(2.5, 0.16);
    g.rotateX(-Math.PI / 2);
    return g;
  });
  const gridSideGeo = pool.getGeometry('sf:gridSide', () => {
    const g = new THREE.PlaneGeometry(0.16, 1.9);
    g.rotateX(-Math.PI / 2);
    return g;
  });

  const gridFrontIm = pool.acquireInstancedMesh('im:gridFront', gridFrontGeo, gridLineMat, 12);
  const gridSideIm = pool.acquireInstancedMesh('im:gridSide', gridSideGeo, gridLineMat, 24);
  const burnoutMat = pool.getMaterial(
    'sf:burnout',
    () =>
      new THREE.MeshStandardMaterial({
        color: 0x090b0f,
        roughness: 0.56,
        transparent: true,
        opacity: 0.52,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      })
  );
  const burnoutGeo = pool.getGeometry('sf:burnoutTrack', () => {
    const g = new THREE.PlaneGeometry(0.46, 3.4);
    g.rotateX(-Math.PI / 2);
    return g;
  });
  const gridBurnoutIm = pool.acquireInstancedMesh('im:gridBurnout', burnoutGeo, burnoutMat, 24);
  const gDummy = new THREE.Object3D();
  for (let slot = 0; slot < 12; slot++) {
    const laneX = slot % 2 === 0 ? -2.4 : 2.4;
    const slotZ = -5.6 - slot * 7.2;
    gDummy.position.set(laneX, 0.042, slotZ);
    gDummy.updateMatrix();
    gridFrontIm.setMatrixAt(slot, gDummy.matrix);

    gDummy.position.set(laneX - 1.17, 0.042, slotZ - 0.9);
    gDummy.updateMatrix();
    gridSideIm.setMatrixAt(slot * 2, gDummy.matrix);

    gDummy.position.set(laneX + 1.17, 0.042, slotZ - 0.9);
    gDummy.updateMatrix();
    gridSideIm.setMatrixAt(slot * 2 + 1, gDummy.matrix);

    gDummy.position.set(laneX - 0.82, 0.037, slotZ - 0.65);
    gDummy.updateMatrix();
    gridBurnoutIm.setMatrixAt(slot * 2, gDummy.matrix);

    gDummy.position.set(laneX + 0.82, 0.037, slotZ - 0.65);
    gDummy.updateMatrix();
    gridBurnoutIm.setMatrixAt(slot * 2 + 1, gDummy.matrix);
  }
  const commitIm = (...meshes: THREE.InstancedMesh[]) => {
    for (const m of meshes) {
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
      m.computeBoundingSphere();
    }
  };

  commitIm(gridFrontIm, gridSideIm, gridBurnoutIm);
  sfGroup.add(gridFrontIm, gridSideIm, gridBurnoutIm);

  // Grid position stencils (1..12) painted inside each grid slot
  const gridNumMat = pool.getMaterial('sf:gridNumAtlas', () => {
    if (typeof document === 'undefined') {
      return new THREE.MeshStandardMaterial({ color: 0xeef2f6, roughness: 0.65, transparent: true, alphaTest: 0.2 });
    }
    const cv = document.createElement('canvas');
    cv.width = 512;
    cv.height = 512;
    const ctx = cv.getContext('2d')!;
    ctx.clearRect(0, 0, 512, 512);
    ctx.fillStyle = 'rgba(238, 242, 246, 0.88)';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let slot = 0; slot < 12; slot++) {
      const col = slot % 4;
      const row = Math.floor(slot / 4);
      const cx = col * 128 + 64;
      const cy = row * 128 + 64;
      ctx.font = '900 72px Impact, "Arial Black", sans-serif';
      ctx.fillText(String(slot + 1), cx, cy + 4);
    }
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    return new THREE.MeshStandardMaterial({
      map: tex,
      roughness: 0.65,
      transparent: true,
      alphaTest: 0.22,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
    });
  });
  const gridNumGeo = pool.getGeometry('sf:gridNumbers', () => {
    const parts: THREE.BufferGeometry[] = [];
    for (let slot = 0; slot < 12; slot++) {
      const col = slot % 4;
      const row = Math.floor(slot / 4);
      const laneX = slot % 2 === 0 ? -2.4 : 2.4;
      const slotZ = -5.6 - slot * 7.2;
      const quad = new THREE.PlaneGeometry(1.05, 1.05);
      quad.rotateX(-Math.PI / 2);
      const u0 = col / 4;
      const u1 = (col + 1) / 4;
      const vTop = 1 - row / 4;
      const vBot = 1 - (row + 1) / 4;
      const uv = quad.attributes.uv;
      uv.setXY(0, u0, vTop);
      uv.setXY(1, u1, vTop);
      uv.setXY(2, u0, vBot);
      uv.setXY(3, u1, vBot);
      quad.translate(laneX, 0.041, slotZ - 0.92);
      parts.push(quad);
    }
    const merged = mergeGeometries(parts);
    for (const p of parts) p.dispose();
    return merged;
  });
  const gridNumMesh = new THREE.Mesh(gridNumGeo, gridNumMat);
  gridNumMesh.receiveShadow = true;
  sfGroup.add(gridNumMesh);

  const gantryMat = pool.getMaterial(
    'prop:gantry',
    () => new THREE.MeshStandardMaterial({ color: 0xd5dbe3, roughness: 0.28, metalness: 0.78, envMapIntensity: 1.48 })
  );
  const bannerTiledMat = pool.getMaterial(
    'prop:bannerTiled',
    () => new THREE.MeshStandardMaterial({ map: textures.bannerMapTiled, roughness: 0.64, metalness: 0.05 })
  );
  const gantrySignMat = pool.getMaterial('prop:gantrySign', () => {
    const m = new THREE.MeshStandardMaterial({
      map: textures.gantrySignMap,
      emissiveMap: textures.gantrySignMap,
      emissive: 0xffffff,
      emissiveIntensity: 0.28,
      roughness: 0.34,
      metalness: 0.16,
    });
    m.userData.nightGlowBase = 0.28;
    m.userData.nightGlowMax = 0.92;
    return m;
  });
  const pillarGeo = pool.getGeometry('prop:gantryTowerV2', () => {
    const legF = new THREE.BoxGeometry(0.32, 6.8, 0.32);
    legF.translate(0, 3.4, 0.42);
    const legB = new THREE.BoxGeometry(0.32, 6.8, 0.32);
    legB.translate(0, 3.4, -0.42);
    const diagA = new THREE.BoxGeometry(0.14, 2.2, 0.14);
    diagA.rotateX(0.44);
    diagA.translate(0, 1.8, 0);
    const diagB = new THREE.BoxGeometry(0.14, 2.2, 0.14);
    diagB.rotateX(-0.44);
    diagB.translate(0, 3.8, 0);
    const diagC = new THREE.BoxGeometry(0.14, 2.2, 0.14);
    diagC.rotateX(0.44);
    diagC.translate(0, 5.6, 0);
    const cap = new THREE.BoxGeometry(0.74, 0.38, 1.24);
    cap.translate(0, 6.82, 0);
    const merged = mergeGeometries([legF, legB, diagA, diagB, diagC, cap]);
    legF.dispose();
    legB.dispose();
    diagA.dispose();
    diagB.dispose();
    diagC.dispose();
    cap.dispose();
    return merged;
  });
  const pillarPlinthGeo = pool.getGeometry('prop:gantryPlinth', () => new THREE.BoxGeometry(1.22, 0.85, 1.56));
  const trackRightPillar = new THREE.Mesh(pillarGeo, gantryMat);
  trackRightPillar.position.set(-(sfRightW + 1.5), 0, 0);
  trackRightPillar.castShadow = true;
  const trackLeftPillar = new THREE.Mesh(pillarGeo, gantryMat);
  trackLeftPillar.position.set(sfLeftW + 1.5, 0, 0);
  trackLeftPillar.castShadow = true;
  const trackRightPlinth = new THREE.Mesh(pillarPlinthGeo, concreteMat);
  trackRightPlinth.position.set(-(sfRightW + 1.5), 0.42, 0);
  const trackLeftPlinth = new THREE.Mesh(pillarPlinthGeo, concreteMat);
  trackLeftPlinth.position.set(sfLeftW + 1.5, 0.42, 0);

  const beamGeo = pool.getGeometry(`prop:gantryTrussBridge:${sfWKey}`, () => {
    const span = sfFullW + 4.2;
    const parts: THREE.BufferGeometry[] = [];
    const topChord = new THREE.BoxGeometry(span, 0.24, 1.12);
    topChord.translate(0, 7.18, 0);
    const botChord = new THREE.BoxGeometry(span, 0.24, 1.12);
    botChord.translate(0, 5.76, 0);
    const shroudL = new THREE.BoxGeometry(0.45, 1.62, 1.32);
    shroudL.translate(-span * 0.5 + 0.15, 6.48, 0);
    const shroudR = new THREE.BoxGeometry(0.45, 1.62, 1.32);
    shroudR.translate(span * 0.5 - 0.15, 6.48, 0);
    parts.push(topChord, botChord, shroudL, shroudR);
    const webSteps = Math.max(6, Math.round(span / 2.2));
    for (let w = 0; w < webSteps; w++) {
      const wx = -span * 0.46 + (w / Math.max(1, webSteps - 1)) * (span * 0.92);
      const strut = new THREE.BoxGeometry(0.14, 1.52, 0.14);
      strut.rotateZ(w % 2 === 0 ? 0.46 : -0.46);
      strut.translate(wx, 6.48, 0.48);
      parts.push(strut);
    }
    const merged = mergeGeometries(parts);
    parts.forEach((p) => p.dispose());
    return merged;
  });
  const beam = new THREE.Mesh(beamGeo, gantryMat);
  beam.position.set(sfCenterOffX, 0, 0);
  beam.castShadow = true;

  const gantryFasciaGeo = pool.getGeometry(
    `prop:gantryFascia:${sfWKey}`,
    () => new THREE.BoxGeometry(Math.max(8, sfFullW + 1.4), 1.08, 0.98)
  );
  const gantryFascia = new THREE.Mesh(gantryFasciaGeo, gantrySignMat);
  gantryFascia.position.set(sfCenterOffX, 6.48, 0);
  sfGroup.add(trackRightPillar, trackLeftPillar, trackRightPlinth, trackLeftPlinth, beam, gantryFascia);

  const gantryAccentMat = pool.getMaterial('prop:gantryAccent', () => {
    const m = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x0ea5e9,
      emissiveIntensity: 0.85,
      roughness: 0.25,
    });
    m.userData.nightGlowBase = 0.72;
    m.userData.nightGlowMax = 1.65;
    return m;
  });
  const gantryStripGeo = pool.getGeometry(
    `prop:gantryStrip:${sfWKey}`,
    () => new THREE.BoxGeometry(sfFullW + 3.8, 0.14, 1.24)
  );
  const gantryStrip = new THREE.Mesh(gantryStripGeo, gantryAccentMat);
  gantryStrip.position.set(sfCenterOffX, 7.36, 0);
  const gantryBotStripGeo = pool.getGeometry(
    `prop:gantryBotStrip:${sfWKey}`,
    () => new THREE.BoxGeometry(sfFullW + 2.8, 0.08, 1.18)
  );
  const gantryBotStrip = new THREE.Mesh(gantryBotStripGeo, gantryAccentMat);
  gantryBotStrip.position.set(sfCenterOffX, 5.62, 0);
  sfGroup.add(gantryStrip, gantryBotStrip);

  const lightBoxGeo = pool.getGeometry('prop:lightBoxV2', () => {
    const housing = new THREE.BoxGeometry(4.8, 0.96, 0.48);
    const armL = new THREE.BoxGeometry(0.18, 0.72, 0.24);
    armL.translate(-1.9, 0.68, 0);
    const armR = new THREE.BoxGeometry(0.18, 0.72, 0.24);
    armR.translate(1.9, 0.68, 0);
    const merged = mergeGeometries([housing, armL, armR]);
    housing.dispose();
    armL.dispose();
    armR.dispose();
    return merged;
  });
  const lightBox = new THREE.Mesh(lightBoxGeo, gantryMat);
  lightBox.position.set(sfCenterOffX, 5.18, 0);
  sfGroup.add(lightBox);

  // Twin Digital Flag Display Panels flanking Start Light Gantry
  const sideFlagMat = pool.getMaterial(
    'prop:marshalSignMat',
    () =>
      new THREE.MeshStandardMaterial({
        map: textures.marshalSignMap,
        emissiveMap: textures.marshalSignMap,
        emissive: 0x34d399,
        emissiveIntensity: 0.85,
        roughness: 0.35,
      })
  );
  const sideFlagGeo = pool.getGeometry('prop:gantrySideFlag', () => new THREE.BoxGeometry(1.15, 0.88, 0.26));
  for (const fx of [sfCenterOffX - 3.35, sfCenterOffX + 3.35]) {
    const flagPanel = new THREE.Mesh(sideFlagGeo, sideFlagMat);
    flagPanel.position.set(fx, 5.18, 0.04);
    sfGroup.add(flagPanel);
  }

  const startLightMaterials = pool.getStartLightMaterials();
  const podGeo = pool.getGeometry('prop:startPod', () => {
    const g = new THREE.CylinderGeometry(0.2, 0.2, 0.44, 16);
    g.rotateX(Math.PI / 2);
    return g;
  });
  const podHoodGeo = pool.getGeometry('prop:startPodHood', () => {
    const g = new THREE.CylinderGeometry(0.24, 0.24, 0.34, 14, 1, true, -Math.PI * 0.55, Math.PI * 1.1);
    g.rotateZ(Math.PI / 2);
    g.rotateY(Math.PI / 2);
    return g;
  });
  for (let i = 0; i < 5; i++) {
    const pod = new THREE.Mesh(podGeo, startLightMaterials[i]);
    pod.position.set(sfCenterOffX - 1.6 + i * 0.8, 5.18, 0.08);
    const hood = new THREE.Mesh(podHoodGeo, gantryMat);
    hood.position.set(sfCenterOffX - 1.6 + i * 0.8, 5.2, 0.18);
    sfGroup.add(pod, hood);
  }

  const standTrackSideLat = -design.pitSide * 23;
  if (isOffsetClearOfTrack(samples, 0, standTrackSideLat, 14)) {
    const standSideHalfW = design.pitSide < 0 ? sfRightW : sfLeftW;
    const standGroup = buildGrandstandGroup(
      pool,
      bannerTiledMat,
      gantryMat,
      textures,
      deviceIsMobile,
      76,
      'im:crowd',
      0
    );
    standGroup.position.set(-pitLocalSign * (standSideHalfW + 12.3), 0, -8);
    standGroup.rotation.y = pitLocalSign > 0 ? 0 : Math.PI;
    sfGroup.add(standGroup);
  }

  const midPitNodes = design.pitPath.filter((p) => Math.abs(p.lateralOffsetM) > 10.5);
  const pitCenterAbs =
    midPitNodes.length > 0
      ? midPitNodes.reduce((acc, p) => acc + Math.abs(p.lateralOffsetM), 0) / midPitNodes.length
      : 15.2;
  const pitSideHalfW = design.pitSide < 0 ? sfLeftW : sfRightW;
  const pitWallAbs = Math.max(pitSideHalfW + 3.1, pitCenterAbs - 4.4);

  const pitFootprintClear = (lenM: number, centerZ: number, latAbs: number): boolean => {
    const sfYaw = Math.atan2(sf.tangent.x, sf.tangent.z);
    const cosY = Math.cos(sfYaw);
    const sinY = Math.sin(sfYaw);
    const localX = pitLocalSign * latAbs;
    for (const dx of [-5.2, 0, 5.2]) {
      for (const dzFrac of [-0.48, -0.24, 0, 0.24, 0.48]) {
        const lz = centerZ + dzFrac * lenM;
        const lx = localX + dx;
        const wx = sf.position.x + lx * cosY + lz * sinY;
        const wz = sf.position.z - lx * sinY + lz * cosY;
        if (terrain.sampleTrackDistance(wx, wz) < 11.2) return false;
      }
    }
    return true;
  };

  let pitBldgLen = 0;
  let pitZCenter = -6;
  const pitBuildingCenterLat = pitCenterAbs + 9.3;
  for (const [candLen, candZ] of [
    [86, -6],
    [54, -4],
    [38, -2],
  ] as const) {
    if (pitFootprintClear(candLen, candZ, pitBuildingCenterLat)) {
      pitBldgLen = candLen;
      pitZCenter = candZ;
      break;
    }
  }

  if (pitBldgLen > 0) {
    const pitLenKey = String(pitBldgLen);
    const pitGeo = pool.getGeometry(`prop:pitBldg:${pitLenKey}`, () => new THREE.BoxGeometry(11, 8.2, pitBldgLen));
    const pitMat = pool.getMaterial(
      'prop:pitBldgV2',
      () =>
        new THREE.MeshStandardMaterial({
          map: textures.pitBuildingMap,
          roughness: 0.42,
          metalness: 0.28,
          envMapIntensity: 1.18,
        })
    );
    const pitMesh = new THREE.Mesh(pitGeo, pitMat);
    pitMesh.position.set(pitLocalSign * pitBuildingCenterLat, 4.1, pitZCenter);
    pitMesh.rotation.y = pitLocalSign < 0 ? Math.PI : 0;
    pitMesh.castShadow = !deviceIsMobile;
    pitMesh.receiveShadow = true;
    sfGroup.add(pitMesh);

    // Grounded concrete foundation plinth seated beneath pit complex
    const pitPlinthGeo = pool.getGeometry(`prop:pitPlinth:${pitLenKey}`, () => {
      const base = new THREE.BoxGeometry(14.8, 0.85, pitBldgLen + 5.0);
      base.translate(0, -0.24, 0);
      const rearCoreGeoA = new THREE.BoxGeometry(4.2, 10.6, 5.4);
      rearCoreGeoA.translate(pitLocalSign * 6.9, 5.1, -(pitBldgLen * 0.5 - 3.2));
      const rearCoreGeoB = new THREE.BoxGeometry(4.2, 10.6, 5.4);
      rearCoreGeoB.translate(pitLocalSign * 6.9, 5.1, pitBldgLen * 0.5 - 3.2);
      const coreCapA = new THREE.BoxGeometry(4.6, 0.42, 5.8);
      coreCapA.translate(pitLocalSign * 6.9, 10.55, -(pitBldgLen * 0.5 - 3.2));
      const coreCapB = new THREE.BoxGeometry(4.6, 0.42, 5.8);
      coreCapB.translate(pitLocalSign * 6.9, 10.55, pitBldgLen * 0.5 - 3.2);
      const merged = mergeGeometries([base, rearCoreGeoA, rearCoreGeoB, coreCapA, coreCapB]);
      base.dispose();
      rearCoreGeoA.dispose();
      rearCoreGeoB.dispose();
      coreCapA.dispose();
      coreCapB.dispose();
      return merged;
    });
    const pitPlinth = new THREE.Mesh(pitPlinthGeo, concreteMat);
    pitPlinth.position.set(pitLocalSign * (pitBuildingCenterLat + 0.4), 0, pitZCenter);
    pitPlinth.castShadow = !deviceIsMobile;
    pitPlinth.receiveShadow = true;
    sfGroup.add(pitPlinth);

    const pitRoofGeo = pool.getGeometry(`prop:pitRoofV2:${pitLenKey}`, () => {
      const parts: THREE.BufferGeometry[] = [];
      const deck = new THREE.BoxGeometry(13.2, 0.46, pitBldgLen + 2.6);
      parts.push(deck);
      const mezOverhang = new THREE.BoxGeometry(2.8, 0.28, pitBldgLen + 1.6);
      mezOverhang.translate(-pitLocalSign * 5.8, -4.42, 0);
      parts.push(mezOverhang);
      // 4-segment gently cambered cantilevered aero roof canopy
      for (let seg = 0; seg < 4; seg++) {
        const t = seg / 3;
        const w = 1.65;
        const canopySeg = new THREE.BoxGeometry(w, 0.16, pitBldgLen + 3.2);
        canopySeg.rotateZ(pitLocalSign * (0.14 - t * 0.12));
        canopySeg.translate(-pitLocalSign * (3.6 + seg * 1.48), 0.72 + Math.sin(t * Math.PI * 0.7) * 0.42, 0);
        parts.push(canopySeg);
      }
      // Parapet fascia trim running rear edge
      const rearParapet = new THREE.BoxGeometry(0.42, 0.92, pitBldgLen + 2.8);
      rearParapet.translate(pitLocalSign * 6.35, 0.56, 0);
      parts.push(rearParapet);
      const merged = mergeGeometries(parts);
      for (const p of parts) p.dispose();
      return merged;
    });
    const pitRoofMat = pool.getMaterial(
      'prop:pitRoof',
      () => new THREE.MeshStandardMaterial({ color: 0xe2e8f0, metalness: 0.45, roughness: 0.32 })
    );
    const sfYawOcc = sfGroup.rotation.y;
    const cosSf = Math.cos(sfYawOcc);
    const sinSf = Math.sin(sfYawOcc);
    const pushSfOcc = (lx: number, lz: number, minLocalY: number, maxLocalY: number, halfW: number, halfD: number) => {
      rainOcclusionVolumes.push({
        x: sf.position.x + lx * cosSf + lz * sinSf,
        z: sf.position.z - lx * sinSf + lz * cosSf,
        minY: sf.position.y + minLocalY,
        maxY: sf.position.y + maxLocalY,
        halfW,
        halfD,
        cosY: cosSf,
        sinY: sinSf,
      });
    };
    pushSfOcc(sfCenterOffX, 0, -0.5, 6.9, sfFullW * 0.55 + 1.5, 1.4);
    if (isOffsetClearOfTrack(samples, 0, standTrackSideLat, 14)) {
      const standSideHalfW = design.pitSide < 0 ? sfRightW : sfLeftW;
      pushSfOcc(-pitLocalSign * (standSideHalfW + 17.5), -8, -0.5, 11.2, 7.6, 38.5);
    }

    const pitRoof = new THREE.Mesh(pitRoofGeo, pitRoofMat);
    pitRoof.position.set(pitLocalSign * (pitCenterAbs + 9.0), 8.42, pitZCenter);
    pitRoof.castShadow = !deviceIsMobile;
    pitRoof.receiveShadow = true;

    const pitWingGeo = pool.getGeometry(`prop:pitAeroWingV2:${pitLenKey}`, () => {
      const parts: THREE.BufferGeometry[] = [];
      const leadingEdge = new THREE.BoxGeometry(0.44, 0.24, pitBldgLen + 3.4);
      leadingEdge.translate(0, 0.08, 0);
      parts.push(leadingEdge);
      const beamRear = new THREE.BoxGeometry(0.28, 0.36, pitBldgLen + 2.6);
      beamRear.translate(pitLocalSign * 6.8, -0.18, 0);
      parts.push(beamRear);
      // Longitudinal roof purlins beneath cantilevered canopy
      for (const ox of [1.4, 2.8, 4.2]) {
        const purlin = new THREE.BoxGeometry(0.18, 0.16, pitBldgLen + 2.8);
        purlin.translate(pitLocalSign * ox, -0.05 + ox * 0.04, 0);
        parts.push(purlin);
      }
      // Rooftop VIP hospitality pergola cross-beams
      const pergolaStep = 6.2;
      const pergolaCount = Math.max(3, Math.floor((pitBldgLen - 8) / pergolaStep));
      const startPz = -((pergolaCount - 1) * pergolaStep) * 0.5;
      for (let i = 0; i < pergolaCount; i++) {
        const pz = startPz + i * pergolaStep;
        const rib = new THREE.BoxGeometry(5.6, 0.16, 0.24);
        rib.translate(pitLocalSign * 9.8, 1.55, pz);
        parts.push(rib);
        const postL = new THREE.BoxGeometry(0.18, 1.65, 0.18);
        postL.translate(pitLocalSign * 7.2, 0.72, pz);
        parts.push(postL);
        const postR = new THREE.BoxGeometry(0.18, 1.65, 0.18);
        postR.translate(pitLocalSign * 12.4, 0.72, pz);
        parts.push(postR);
      }
      const pergolaRailL = new THREE.BoxGeometry(0.2, 0.2, pitBldgLen - 6);
      pergolaRailL.translate(pitLocalSign * 7.2, 1.52, 0);
      const pergolaRailR = new THREE.BoxGeometry(0.2, 0.2, pitBldgLen - 6);
      pergolaRailR.translate(pitLocalSign * 12.4, 1.52, 0);
      parts.push(pergolaRailL, pergolaRailR);
      const merged = mergeGeometries(parts);
      for (const p of parts) p.dispose();
      return merged;
    });
    const pitWing = new THREE.Mesh(pitWingGeo, gantryMat);
    pitWing.position.set(pitLocalSign * (pitCenterAbs + 0.9), 9.05, pitZCenter);
    pitWing.castShadow = !deviceIsMobile;
    sfGroup.add(pitRoof, pitWing);
    pushSfOcc(pitLocalSign * (pitCenterAbs + 8.8), pitZCenter, -0.5, 9.6, 7.6, pitBldgLen * 0.5 + 1.4);

    const towerGlassMat = pool.getMaterial(
      'prop:towerGlassV2',
      () =>
        new THREE.MeshPhysicalMaterial({
          color: 0x0b1f34,
          metalness: 0.88,
          roughness: 0.06,
          clearcoat: 1.0,
          clearcoatRoughness: 0.05,
          envMapIntensity: 1.82,
        })
    );
    const shutterMat = pool.getMaterial(
      'prop:pitShutter',
      () => new THREE.MeshStandardMaterial({ color: 0x1c222c, metalness: 0.62, roughness: 0.36, envMapIntensity: 1.2 })
    );
    const bayStep = 10.8;
    const bayCount = Math.max(3, Math.floor((pitBldgLen - 6) / bayStep));
    const pilasterCount = bayCount + 1;
    const startBayZ = pitZCenter - ((bayCount - 1) * bayStep) * 0.5;
    const startPilasterZ = pitZCenter - ((pilasterCount - 1) * bayStep) * 0.5;

    const pilasterGeo = pool.getGeometry('prop:pitPilaster', () => new THREE.BoxGeometry(0.65, 8.2, 0.78));
    const shutterGeo = pool.getGeometry('prop:pitShutterBay', () => new THREE.BoxGeometry(0.24, 3.15, 8.2));
    const hvacGeo = pool.getGeometry('prop:pitHvac', () => new THREE.BoxGeometry(2.6, 1.05, 3.8));
    const pitDummy = new THREE.Object3D();
    const pilasters = pool.acquireInstancedMesh('im:pitPilasters', pilasterGeo, gantryMat, pilasterCount);
    for (let idx = 0; idx < pilasterCount; idx++) {
      pitDummy.position.set(pitLocalSign * (pitCenterAbs + 3.65), 4.1, startPilasterZ + idx * bayStep);
      pitDummy.rotation.set(0, 0, 0);
      pitDummy.scale.set(1, 1, 1);
      pitDummy.updateMatrix();
      pilasters.setMatrixAt(idx, pitDummy.matrix);
    }
    commitIm(pilasters);
    sfGroup.add(pilasters);

    const shutters = pool.acquireInstancedMesh('im:pitShutters', shutterGeo, shutterMat, bayCount);
    const bayFasciaGeo = pool.getGeometry('prop:pitBayFascia', () => new THREE.BoxGeometry(0.18, 0.56, 8.6));
    const bayFasciaMat = pool.getMaterial(
      'prop:pitBayFasciaMat',
      () => new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.35, metalness: 0.25 })
    );
    const bayFascias = pool.acquireInstancedMesh('im:pitBayFascias', bayFasciaGeo, bayFasciaMat, bayCount, true);
    const bayTeamPalette = [0xb91c1c, 0x0369a1, 0x047857, 0xc2410c, 0x1e40af, 0x9f1239, 0x0f766e, 0x334155];
    const bayCol = new THREE.Color();
    for (let idx = 0; idx < bayCount; idx++) {
      pitDummy.position.set(pitLocalSign * (pitCenterAbs + 3.74), 1.62, startBayZ + idx * bayStep);
      pitDummy.rotation.set(0, 0, 0);
      pitDummy.scale.set(1, 1, 1);
      pitDummy.updateMatrix();
      shutters.setMatrixAt(idx, pitDummy.matrix);

      pitDummy.position.set(pitLocalSign * (pitCenterAbs + 3.68), 3.68, startBayZ + idx * bayStep);
      pitDummy.updateMatrix();
      bayFascias.setMatrixAt(idx, pitDummy.matrix);
      bayCol.setHex(bayTeamPalette[idx % bayTeamPalette.length]);
      bayFascias.setColorAt(idx, bayCol);
    }
    commitIm(shutters, bayFascias);
    sfGroup.add(shutters, bayFascias);

    const awningGeo = pool.getGeometry(`prop:pitAwning:${pitLenKey}`, () => new THREE.BoxGeometry(2.35, 0.18, pitBldgLen));
    const awning = new THREE.Mesh(awningGeo, gantryMat);
    awning.position.set(pitLocalSign * (pitCenterAbs + 2.75), 3.45, pitZCenter);
    awning.castShadow = !deviceIsMobile;
    sfGroup.add(awning);

    const pitInteriorLightMat = pool.getMaterial('prop:pitInteriorLightMat', () => {
      const m = new THREE.MeshStandardMaterial({
        color: 0xfff8eb,
        emissive: 0xffd599,
        emissiveIntensity: 0.35,
        roughness: 0.24,
      });
      m.userData.nightGlowBase = 0.28;
      m.userData.nightGlowMax = 2.4;
      return m;
    });
    const garageStripGeo = pool.getGeometry(
      `prop:pitGarageStrip:${pitLenKey}`,
      () => new THREE.BoxGeometry(0.16, 0.12, Math.max(12, pitBldgLen - 4))
    );
    const garageStrip = new THREE.Mesh(garageStripGeo, pitInteriorLightMat);
    garageStrip.position.set(pitLocalSign * (pitCenterAbs + 3.42), 3.30, pitZCenter);
    const paddockGlowGeo = pool.getGeometry(
      `prop:pitPaddockGlow:${pitLenKey}`,
      () => new THREE.BoxGeometry(0.16, 0.18, Math.max(12, pitBldgLen - 6))
    );
    const paddockGlow = new THREE.Mesh(paddockGlowGeo, pitInteriorLightMat);
    paddockGlow.position.set(pitLocalSign * (pitCenterAbs + 3.62), 6.72, pitZCenter);
    sfGroup.add(garageStrip, paddockGlow);

    const glazeLen = Math.max(24, pitBldgLen - 4);
    const paddockGlazeGeo = pool.getGeometry(
      `prop:pitPaddockGlaze:${pitLenKey}`,
      () => new THREE.BoxGeometry(0.22, 2.35, glazeLen)
    );
    const paddockGlaze = new THREE.Mesh(paddockGlazeGeo, towerGlassMat);
    paddockGlaze.position.set(pitLocalSign * (pitCenterAbs + 3.74), 5.65, pitZCenter);
    sfGroup.add(paddockGlaze);

    const mullionStep = 2.6;
    const mullionCount = Math.max(4, Math.floor(glazeLen / mullionStep));
    const mullionGeo = pool.getGeometry('prop:pitGlazeMullionV2', () => {
      const fin = new THREE.BoxGeometry(0.46, 2.52, 0.12);
      const bracket = new THREE.BoxGeometry(0.32, 0.16, 0.24);
      bracket.translate(0, 1.24, 0);
      const merged = mergeGeometries([fin, bracket]);
      fin.dispose();
      bracket.dispose();
      return merged;
    });
    const paddockMullions = pool.acquireInstancedMesh('im:pitGlazeMullions', mullionGeo, gantryMat, mullionCount);
    for (let idx = 0; idx < mullionCount; idx++) {
      const mz = pitZCenter - glazeLen * 0.48 + idx * (glazeLen * 0.96 / Math.max(1, mullionCount - 1));
      pitDummy.position.set(pitLocalSign * (pitCenterAbs + 3.55), 5.65, mz);
      pitDummy.rotation.set(0, 0, 0);
      pitDummy.scale.set(1, 1, 1);
      pitDummy.updateMatrix();
      paddockMullions.setMatrixAt(idx, pitDummy.matrix);
    }
    commitIm(paddockMullions);
    sfGroup.add(paddockMullions);

    const hvacCount = Math.max(2, Math.floor(pitBldgLen / 20));
    const hvacUnits = pool.acquireInstancedMesh('im:pitHvac', hvacGeo, pitRoofMat, hvacCount);
    for (let idx = 0; idx < hvacCount; idx++) {
      pitDummy.position.set(pitLocalSign * (pitCenterAbs + 10.8), 9.1, pitZCenter - (hvacCount - 1) * 8 + idx * 16);
      pitDummy.updateMatrix();
      hvacUnits.setMatrixAt(idx, pitDummy.matrix);
    }
    commitIm(hvacUnits);
    sfGroup.add(hvacUnits);

    const terraceRailGeo = pool.getGeometry(`prop:pitTerraceRail:${pitLenKey}`, () => new THREE.BoxGeometry(0.1, 0.98, pitBldgLen));
    const terraceRail = new THREE.Mesh(terraceRailGeo, towerGlassMat);
    terraceRail.position.set(pitLocalSign * (pitCenterAbs + 2.8), 9.06, pitZCenter);
    const terraceCapGeo = pool.getGeometry(`prop:pitTerraceCap:${pitLenKey}`, () => new THREE.BoxGeometry(0.18, 0.08, pitBldgLen + 0.1));
    const terraceCap = new THREE.Mesh(terraceCapGeo, gantryMat);
    terraceCap.position.set(pitLocalSign * (pitCenterAbs + 2.8), 9.58, pitZCenter);
    sfGroup.add(terraceRail, terraceCap);

    const pitWallLen = pitBldgLen + 8;
    const pitWallGeo = pool.getGeometry(`prop:pitWall:${pitLenKey}`, () => new THREE.BoxGeometry(0.46, 1.08, pitWallLen));
    const pitWall = new THREE.Mesh(pitWallGeo, concreteMat);
    pitWall.position.set(pitLocalSign * pitWallAbs, 0.54, pitZCenter);
    const pitWallCapGeo = pool.getGeometry(`prop:pitWallCap:${pitLenKey}`, () => new THREE.BoxGeometry(0.56, 0.14, pitWallLen + 0.2));
    const pitWallCap = new THREE.Mesh(pitWallCapGeo, gantryMat);
    pitWallCap.position.set(pitLocalSign * pitWallAbs, 1.12, pitZCenter);
    sfGroup.add(pitWall, pitWallCap);

    const pitApronGeo = pool.getGeometry(`prop:pitGarageApron:${pitLenKey}`, () => {
      const g = new THREE.PlaneGeometry(6.8, pitBldgLen + 6);
      g.rotateX(-Math.PI / 2);
      return g;
    });
    const pitApron = new THREE.Mesh(pitApronGeo, concreteMat);
    pitApron.position.set(pitLocalSign * (pitCenterAbs + 2.4), 0.029, pitZCenter);
    pitApron.receiveShadow = true;
    sfGroup.add(pitApron);

    const podCanopyGeo = pool.getGeometry('prop:pitCanopy', () => {
      const canopy = new THREE.BoxGeometry(1.7, 0.16, 4.4);
      const legA = new THREE.BoxGeometry(0.14, 1.45, 0.14);
      legA.translate(0, -0.78, -1.7);
      const legB = new THREE.BoxGeometry(0.14, 1.45, 0.14);
      legB.translate(0, -0.78, 1.7);
      const mast = new THREE.CylinderGeometry(0.03, 0.05, 1.6, 5);
      mast.translate(0, 0.85, 0);
      const desk = new THREE.BoxGeometry(0.55, 0.78, 3.6);
      desk.translate(0, -1.05, 0);
      const merged = mergeGeometries([canopy, legA, legB, mast, desk]);
      canopy.dispose();
      legA.dispose();
      legB.dispose();
      mast.dispose();
      desk.dispose();
      return merged;
    });
    const screenMat = pool.getMaterial(
      'prop:pitMonitorMat',
      () =>
        new THREE.MeshStandardMaterial({
          color: 0x0f172a,
          emissive: 0x0ea5e9,
          emissiveIntensity: 0.42,
          roughness: 0.22,
          metalness: 0.45,
        })
    );
    const pitMonitorGeo = pool.getGeometry('prop:pitMonitors', () => {
      const monL = new THREE.BoxGeometry(0.08, 0.42, 0.75);
      monL.rotateZ(0.28);
      monL.translate(0.18, -0.45, -1.1);
      const monC = new THREE.BoxGeometry(0.08, 0.42, 0.75);
      monC.rotateZ(0.28);
      monC.translate(0.18, -0.45, 0);
      const monR = new THREE.BoxGeometry(0.08, 0.42, 0.75);
      monR.rotateZ(0.28);
      monR.translate(0.18, -0.45, 1.1);
      const merged = mergeGeometries([monL, monC, monR]);
      monL.dispose();
      monC.dispose();
      monR.dispose();
      return merged;
    });
    const podCount = Math.max(3, Math.floor(pitBldgLen / 16));
    const podCanopies = pool.acquireInstancedMesh('im:podCanopies', podCanopyGeo, gantryMat, podCount);
    const podMonitors = pool.acquireInstancedMesh('im:podMonitors', pitMonitorGeo, screenMat, podCount);
    for (let idx = 0; idx < podCount; idx++) {
      pitDummy.position.set(pitLocalSign * (pitWallAbs + 0.7), 2.55, pitZCenter - ((podCount - 1) * 14) * 0.5 + idx * 14);
      pitDummy.rotation.set(0, pitLocalSign < 0 ? Math.PI : 0, 0);
      pitDummy.scale.set(1, 1, 1);
      pitDummy.updateMatrix();
      podCanopies.setMatrixAt(idx, pitDummy.matrix);
      podMonitors.setMatrixAt(idx, pitDummy.matrix);
    }
    commitIm(podCanopies, podMonitors);
    sfGroup.add(podCanopies, podMonitors);

    // Overhead pit-lane wheel-gun boom gantries extending from garage frontage over pit boxes
    const pitBoomGeo = pool.getGeometry('prop:pitWheelBoom', () => {
      const mount = new THREE.BoxGeometry(0.24, 0.36, 0.48);
      mount.translate(0, 3.65, 0);
      const arm = new THREE.BoxGeometry(3.3, 0.14, 0.18);
      arm.translate(1.65, 3.72, 0);
      const dropA = new THREE.CylinderGeometry(0.035, 0.045, 1.25, 6);
      dropA.translate(2.2, 3.08, -0.35);
      const dropB = new THREE.CylinderGeometry(0.035, 0.045, 1.25, 6);
      dropB.translate(2.9, 3.08, 0.35);
      const pod = new THREE.BoxGeometry(0.32, 0.18, 0.28);
      pod.translate(2.95, 3.62, 0);
      const merged = mergeGeometries([mount, arm, dropA, dropB, pod]);
      mount.dispose();
      arm.dispose();
      dropA.dispose();
      dropB.dispose();
      pod.dispose();
      return merged;
    });
    const pitBoomCount = Math.max(3, Math.floor(pitBldgLen / 14));
    const pitBooms = pool.acquireInstancedMesh('im:pitBooms', pitBoomGeo, gantryMat, pitBoomCount);
    for (let idx = 0; idx < pitBoomCount; idx++) {
      pitDummy.position.set(
        pitLocalSign * (pitCenterAbs + 3.55),
        0,
        pitZCenter - ((pitBoomCount - 1) * 12) * 0.5 + idx * 12
      );
      pitDummy.rotation.set(0, pitLocalSign > 0 ? Math.PI : 0, 0);
      pitDummy.scale.set(1, 1, 1);
      pitDummy.updateMatrix();
      pitBooms.setMatrixAt(idx, pitDummy.matrix);
    }
    commitIm(pitBooms);
    sfGroup.add(pitBooms);

    // Illuminated LED Race Timing Pylon at Pit Exit
    const pylonZ = pitZCenter + pitBldgLen * 0.5 + 7.5;
    const pylonX = pitLocalSign * (pitWallAbs + 0.15);
    const pylonChassisGeo = pool.getGeometry('prop:timingPylonBody', () => {
      const base = new THREE.BoxGeometry(1.15, 0.85, 1.15);
      base.translate(0, 0.425, 0);
      const tower = new THREE.BoxGeometry(0.74, 10.6, 0.78);
      tower.translate(0, 5.7, 0);
      const cap = new THREE.BoxGeometry(0.92, 0.42, 0.96);
      cap.translate(0, 11.15, 0);
      const merged = mergeGeometries([base, tower, cap]);
      base.dispose();
      tower.dispose();
      cap.dispose();
      return merged;
    });
    const pylonLedMat = pool.getMaterial('prop:timingPylonLedMat', () => {
      if (typeof document === 'undefined') {
        return new THREE.MeshStandardMaterial({
          color: 0xffffff,
          emissive: 0x38bdf8,
          emissiveIntensity: 0.75,
          roughness: 0.25,
        });
      }
      const cv = document.createElement('canvas');
      cv.width = 128;
      cv.height = 512;
      const ctx = cv.getContext('2d')!;
      ctx.fillStyle = '#070b14';
      ctx.fillRect(0, 0, 128, 512);
      ctx.fillStyle = '#e11d48';
      ctx.fillRect(8, 12, 112, 42);
      ctx.fillStyle = '#f8fafc';
      ctx.font = '900 22px Inter, system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('LIVE', 64, 41);
      const teamCols = ['#ef4444', '#38bdf8', '#f59e0b', '#10b981', '#a855f7', '#eab308', '#3b82f6', '#f43f5e'];
      for (let row = 0; row < 8; row++) {
        const y = 72 + row * 52;
        ctx.fillStyle = '#111827';
        ctx.fillRect(10, y, 108, 42);
        ctx.fillStyle = teamCols[row];
        ctx.fillRect(10, y, 10, 42);
        ctx.fillStyle = '#f8fafc';
        ctx.font = '800 22px monospace';
        ctx.textAlign = 'left';
        ctx.fillText(`P${row + 1}`, 26, y + 29);
        ctx.fillStyle = row === 0 ? '#a855f7' : '#34d399';
        ctx.fillRect(74, y + 14, 34, 12);
      }
      const tex = new THREE.CanvasTexture(cv);
      tex.colorSpace = THREE.SRGBColorSpace;
      return new THREE.MeshStandardMaterial({
        map: tex,
        emissiveMap: tex,
        emissive: 0xffffff,
        emissiveIntensity: 0.78,
        roughness: 0.24,
      });
    });
    const pylonBody = new THREE.Mesh(pylonChassisGeo, gantryMat);
    pylonBody.position.set(pylonX, 0, pylonZ);
    const pylonScreenGeo = pool.getGeometry('prop:timingPylonScreen', () => new THREE.BoxGeometry(0.8, 9.2, 0.84));
    const pylonScreen = new THREE.Mesh(pylonScreenGeo, pylonLedMat);
    pylonScreen.position.set(pylonX, 6.1, pylonZ);
    sfGroup.add(pylonBody, pylonScreen);

    const towerZ = pitZCenter + pitBldgLen * 0.5 + 4;
    const towerBaseGeo = pool.getGeometry('prop:towerBaseV2', () => {
      const parts: THREE.BufferGeometry[] = [];
      const foot = new THREE.CylinderGeometry(3.85, 4.3, 0.95, 16);
      foot.translate(0, 0.05, 0);
      parts.push(foot);
      const plinth = new THREE.CylinderGeometry(3.25, 3.65, 1.9, 16);
      plinth.translate(0, 1.35, 0);
      parts.push(plinth);
      const core = new THREE.CylinderGeometry(2.35, 2.75, 14.2, 20);
      core.translate(0, 8.9, 0);
      parts.push(core);
      // 8 vertical fluted structural concrete exterior fins
      for (let f = 0; f < 8; f++) {
        const ang = (f / 8) * Math.PI * 2;
        const fin = new THREE.BoxGeometry(0.46, 14.4, 1.15);
        fin.rotateY(-ang + Math.PI * 0.5);
        fin.translate(Math.cos(ang) * 2.55, 8.85, Math.sin(ang) * 2.55);
        parts.push(fin);
      }
      // Stepped cantilevered floor collars
      const collarLow = new THREE.CylinderGeometry(3.8, 2.7, 0.72, 20);
      collarLow.translate(0, 14.9, 0);
      parts.push(collarLow);
      const cantCollar = new THREE.CylinderGeometry(5.25, 2.95, 1.15, 24);
      cantCollar.translate(0, 15.72, 0);
      parts.push(cantCollar);
      const midSlab = new THREE.CylinderGeometry(5.65, 5.45, 0.34, 24);
      midSlab.translate(0, 17.55, 0);
      parts.push(midSlab);
      const merged = mergeGeometries(parts);
      for (const p of parts) p.dispose();
      return merged;
    });
    const towerBase = new THREE.Mesh(towerBaseGeo, concreteMat);
    towerBase.position.set(pitLocalSign * (pitCenterAbs + 7.1), 0, towerZ);
    towerBase.castShadow = !deviceIsMobile;
    towerBase.receiveShadow = true;

    // Authentic FIA Race Control outward-slanted panoramic acoustic glazing (eliminates interior glare)
    const towerDeckGeo = pool.getGeometry('prop:towerDeckV3', () => new THREE.CylinderGeometry(6.02, 4.92, 3.75, 24));
    const towerDeck = new THREE.Mesh(towerDeckGeo, towerGlassMat);
    towerDeck.position.set(pitLocalSign * (pitCenterAbs + 7.1), 17.95, towerZ);

    const towerInteriorMat = pool.getMaterial('prop:towerInteriorLightMat', () => {
      const m = new THREE.MeshStandardMaterial({
        color: 0xfff3db,
        emissive: 0xffcf88,
        emissiveIntensity: 0.42,
        roughness: 0.28,
      });
      m.userData.nightGlowBase = 0.32;
      m.userData.nightGlowMax = 2.15;
      return m;
    });
    const towerCoreGlowGeo = pool.getGeometry('prop:towerCoreGlow', () => new THREE.CylinderGeometry(4.65, 4.35, 2.2, 18));
    const towerCoreGlow = new THREE.Mesh(towerCoreGlowGeo, towerInteriorMat);
    towerCoreGlow.position.set(pitLocalSign * (pitCenterAbs + 7.1), 17.8, towerZ);

    const towerRoofMat = pool.getMaterial(
      'prop:towerRoofRed',
      () => new THREE.MeshStandardMaterial({ color: 0xdc2626, metalness: 0.44, roughness: 0.28, envMapIntensity: 1.32 })
    );
    const towerRingGeo = pool.getGeometry('prop:towerObsRingV3', () => {
      const parts: THREE.BufferGeometry[] = [];
      const deckRing = new THREE.CylinderGeometry(6.15, 6.05, 0.32, 24);
      parts.push(deckRing);
      // Catwalk guardrail top ring & vertical posts + outward-angled glazing mullions matching slanted glass
      for (let i = 0; i < 16; i++) {
        const ang = (i / 16) * Math.PI * 2;
        const post = new THREE.BoxGeometry(0.1, 1.05, 0.1);
        post.translate(Math.cos(ang) * 6.02, 0.68, Math.sin(ang) * 6.02);
        parts.push(post);
        const railSeg = new THREE.BoxGeometry(0.08, 0.08, 2.42);
        railSeg.rotateY(-ang);
        railSeg.translate(Math.cos(ang) * 6.02, 1.18, Math.sin(ang) * 6.02);
        parts.push(railSeg);
        // Outward-slanted mullion framing anti-glare panoramic windows
        const mul = new THREE.BoxGeometry(0.16, 3.98, 0.16);
        mul.rotateZ(-0.28);
        mul.rotateY(-ang);
        mul.translate(Math.cos(ang) * 5.56, 1.9, Math.sin(ang) * 5.56);
        parts.push(mul);
      }
      const merged = mergeGeometries(parts);
      for (const p of parts) p.dispose();
      return merged;
    });
    const towerRing = new THREE.Mesh(towerRingGeo, gantryMat);
    towerRing.position.set(pitLocalSign * (pitCenterAbs + 7.1), 16.1, towerZ);

    const towerCapGeo = pool.getGeometry('prop:towerCapV3', () => {
      const parts: THREE.BufferGeometry[] = [];
      const redFascia = new THREE.CylinderGeometry(6.65, 6.18, 0.72, 24);
      parts.push(redFascia);
      const upperCrown = new THREE.CylinderGeometry(4.4, 4.9, 0.65, 20);
      upperCrown.translate(0, 0.64, 0);
      parts.push(upperCrown);
      const radome = new THREE.CylinderGeometry(1.15, 1.38, 0.92, 14);
      radome.translate(-0.7, 1.3, 0.35);
      parts.push(radome);
      // Twin broadcast telemetry spires & aviation beacon finial
      const spireA = new THREE.CylinderGeometry(0.045, 0.14, 5.4, 6);
      spireA.translate(1.55, 3.3, -0.4);
      parts.push(spireA);
      const beacon = new THREE.SphereGeometry(0.16, 8, 6);
      beacon.translate(1.55, 6.08, -0.4);
      parts.push(beacon);
      const spireB = new THREE.CylinderGeometry(0.035, 0.1, 3.8, 6);
      spireB.translate(2.15, 2.5, 0.65);
      parts.push(spireB);
      const dish = new THREE.CylinderGeometry(0.55, 0.12, 0.25, 10);
      dish.rotateZ(Math.PI * 0.38);
      dish.translate(1.4, 1.48, 0.45);
      parts.push(dish);
      const merged = mergeGeometries(parts);
      for (const p of parts) p.dispose();
      return merged;
    });
    const towerCap = new THREE.Mesh(towerCapGeo, towerRoofMat);
    towerCap.position.set(pitLocalSign * (pitCenterAbs + 7.1), 20.0, towerZ);
    towerCap.castShadow = !deviceIsMobile;
    sfGroup.add(towerBase, towerRing, towerCoreGlow, towerDeck, towerCap);

    if (design.pitPath.length < 4) {
      const pitLaneGeo = pool.getGeometry(`prop:pitLane:${pitLenKey}`, () => {
        const g = new THREE.PlaneGeometry(8.4, pitBldgLen + 28);
        g.rotateX(-Math.PI / 2);
        return g;
      });
      const pitLaneMesh = new THREE.Mesh(pitLaneGeo, asphaltMat);
      pitLaneMesh.position.set(pitLocalSign * pitCenterAbs, 0.014, pitZCenter);
      pitLaneMesh.receiveShadow = true;
      sfGroup.add(pitLaneMesh);
    }

    const pitBoxMat = pool.getMaterial(
      'prop:pitBox',
      () => new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.55 })
    );
    const pitBoxGeo = pool.getGeometry('prop:pitBox', () => {
      const g = new THREE.PlaneGeometry(2.6, 0.22);
      g.rotateX(-Math.PI / 2);
      return g;
    });
    const pitBoxCount = Math.max(3, Math.floor(pitBldgLen / 14));
    const pitBoxMarks = pool.acquireInstancedMesh('im:pitBoxMarks', pitBoxGeo, pitBoxMat, pitBoxCount);
    for (let idx = 0; idx < pitBoxCount; idx++) {
      pitDummy.position.set(pitLocalSign * (pitCenterAbs + 2.3), 0.032, pitZCenter - ((pitBoxCount - 1) * 12) * 0.5 + idx * 12);
      pitDummy.updateMatrix();
      pitBoxMarks.setMatrixAt(idx, pitDummy.matrix);
    }
    commitIm(pitBoxMarks);
    sfGroup.add(pitBoxMarks);
  }

  group.add(sfGroup);

  if (design.pitPath.length >= 4) {
    const pitCenterPts: THREE.Vector3[] = [];
    const pitRights: THREE.Vector3[] = [];
    const pitWidths: number[] = [];
    const samplePt = (sRat: number, lat: number, outPos: THREE.Vector3, outRight: THREE.Vector3) => {
      const wrapT = ((sRat % 1) + 1) % 1;
      const f = wrapT * n;
      const i0 = Math.floor(f) % n;
      const i1 = (i0 + 1) % n;
      const a = f - Math.floor(f);
      const sp0 = samples[i0];
      const sp1 = samples[i1];
      outRight.copy(sp0.right).lerp(sp1.right, a).normalize();
      outPos.copy(sp0.position).lerp(sp1.position, a).addScaledVector(outRight, lat);
    };

    const segs = 36;
    const nodes = design.pitPath;
    for (let sIdx = 0; sIdx <= segs; sIdx++) {
      const u = sIdx / segs;
      const totalSpan = (() => {
        let sum = 0;
        for (let k = 0; k < nodes.length - 1; k++) {
          let dt = nodes[k + 1].sRatio - nodes[k].sRatio;
          if (dt < 0) dt += 1;
          sum += dt;
        }
        return Math.max(0.02, sum);
      })();
      let targetDist = u * totalSpan;
      let n0 = nodes[0];
      let n1 = nodes[1];
      let localAlpha = 0;
      for (let k = 0; k < nodes.length - 1; k++) {
        let dt = nodes[k + 1].sRatio - nodes[k].sRatio;
        if (dt < 0) dt += 1;
        if (targetDist <= dt || k === nodes.length - 2) {
          n0 = nodes[k];
          n1 = nodes[k + 1];
          localAlpha = dt > 1e-4 ? Math.min(1, Math.max(0, targetDist / dt)) : 0;
          break;
        }
        targetDist -= dt;
      }
      const smoothA = localAlpha * localAlpha * (3 - 2 * localAlpha);
      let dS = n1.sRatio - n0.sRatio;
      if (dS < 0) dS += 1;
      const curSRatio = n0.sRatio + dS * localAlpha;
      const curLat = n0.lateralOffsetM + (n1.lateralOffsetM - n0.lateralOffsetM) * smoothA;
      const curW = n0.widthM + (n1.widthM - n0.widthM) * smoothA;
      const pOut = new THREE.Vector3();
      const rOut = new THREE.Vector3();
      samplePt(curSRatio, curLat, pOut, rOut);
      pitCenterPts.push(pOut);
      pitRights.push(rOut);
      pitWidths.push(curW);
    }

    const pitPositions: number[] = [];
    const pitUvs: number[] = [];
    const pitIndices: number[] = [];
    for (let i = 0; i < pitCenterPts.length; i++) {
      const c = pitCenterPts[i];
      const r = pitRights[i];
      const hw = pitWidths[i] * 0.5;
      const lPtX = c.x - r.x * hw;
      const lPtZ = c.z - r.z * hw;
      const rPtX = c.x + r.x * hw;
      const rPtZ = c.z + r.z * hw;
      pitPositions.push(lPtX, c.y + 0.026, lPtZ, rPtX, c.y + 0.026, rPtZ);
      pitUvs.push(0, i * 0.6, 1, i * 0.6);
      if (i < pitCenterPts.length - 1) {
        const a = i * 2;
        const b = i * 2 + 1;
        const cIdx = (i + 1) * 2;
        const dIdx = (i + 1) * 2 + 1;
        pitIndices.push(a, b, cIdx, b, dIdx, cIdx);
      }
    }
    const pitSplineGeo = trackGeo(new THREE.BufferGeometry());
    pitSplineGeo.setAttribute('position', new THREE.Float32BufferAttribute(pitPositions, 3));
    pitSplineGeo.setAttribute('uv', new THREE.Float32BufferAttribute(pitUvs, 2));
    pitSplineGeo.setIndex(pitIndices);
    pitSplineGeo.computeVertexNormals();
    const hasPitRough = !deviceIsMobilePhone && Boolean(textures.asphaltRoughnessMap);
    const pitSplineMatOpts: THREE.MeshStandardMaterialParameters = {
      map: textures.asphaltMap,
      color: 0x525b66,
      roughness: hasPitRough ? 1.0 : 0.74,
      metalness: 0.06,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    };
    if (!deviceIsMobilePhone) {
      if (textures.asphaltNormalMap) {
        pitSplineMatOpts.normalMap = textures.asphaltNormalMap;
        pitSplineMatOpts.normalScale = new THREE.Vector2(0.45, 0.45);
      }
      if (textures.asphaltRoughnessMap) {
        pitSplineMatOpts.roughnessMap = textures.asphaltRoughnessMap;
      }
    }
    const pitSplineMat = trackMat(new THREE.MeshStandardMaterial(pitSplineMatOpts));
    const pitSplineMesh = new THREE.Mesh(pitSplineGeo, pitSplineMat);
    pitSplineMesh.receiveShadow = true;
    group.add(pitSplineMesh);

    const pitStripePositions: number[] = [];
    const pitStripeIndices: number[] = [];
    for (let i = 0; i < pitCenterPts.length; i++) {
      const c = pitCenterPts[i];
      const r = pitRights[i];
      const hw = pitWidths[i] * 0.5 - 0.12;
      const sideDir = design.pitSide < 0 ? 1 : -1;
      const bx = c.x + r.x * (sideDir * hw);
      const bz = c.z + r.z * (sideDir * hw);
      pitStripePositions.push(
        bx - r.x * 0.09, c.y + 0.034, bz - r.z * 0.09,
        bx + r.x * 0.09, c.y + 0.034, bz + r.z * 0.09
      );
      if (i < pitCenterPts.length - 1) {
        const a = i * 2;
        const b = i * 2 + 1;
        const cIdx = (i + 1) * 2;
        const dIdx = (i + 1) * 2 + 1;
        pitStripeIndices.push(a, b, cIdx, b, dIdx, cIdx);
      }
    }
    const pitStripeGeo = trackGeo(new THREE.BufferGeometry());
    pitStripeGeo.setAttribute('position', new THREE.Float32BufferAttribute(pitStripePositions, 3));
    pitStripeGeo.setIndex(pitStripeIndices);
    pitStripeGeo.computeVertexNormals();
    const pitStripeMesh = new THREE.Mesh(pitStripeGeo, timingStripMat);
    group.add(pitStripeMesh);

    // Overhead Pit Entry & Pit Exit Braced Steel Portal Arches
    const portalGeo = pool.getGeometry('prop:pitPortalArchV2', () => {
      const footL = new THREE.BoxGeometry(0.68, 0.36, 0.76);
      footL.translate(-4.6, 0.18, 0);
      const footR = new THREE.BoxGeometry(0.68, 0.36, 0.76);
      footR.translate(4.6, 0.18, 0);
      const legL = new THREE.BoxGeometry(0.28, 4.4, 0.32);
      legL.translate(-4.6, 2.2, 0);
      const legR = new THREE.BoxGeometry(0.28, 4.4, 0.32);
      legR.translate(4.6, 2.2, 0);
      const haunchL = new THREE.BoxGeometry(0.16, 1.35, 0.2);
      haunchL.rotateZ(-0.78);
      haunchL.translate(-4.1, 3.85, 0);
      const haunchR = new THREE.BoxGeometry(0.16, 1.35, 0.2);
      haunchR.rotateZ(0.78);
      haunchR.translate(4.1, 3.85, 0);
      const span = new THREE.BoxGeometry(9.8, 0.65, 0.46);
      span.translate(0, 4.55, 0);
      const cap = new THREE.BoxGeometry(10.1, 0.12, 0.56);
      cap.translate(0, 4.92, 0);
      const merged = mergeGeometries([footL, footR, legL, legR, haunchL, haunchR, span, cap]);
      footL.dispose();
      footR.dispose();
      legL.dispose();
      legR.dispose();
      haunchL.dispose();
      haunchR.dispose();
      span.dispose();
      cap.dispose();
      return merged;
    });
    for (const edgeNode of [nodes[1] ?? nodes[0], nodes[Math.max(1, nodes.length - 2)]]) {
      const pOut = new THREE.Vector3();
      const rOut = new THREE.Vector3();
      samplePt(edgeNode.sRatio, edgeNode.lateralOffsetM, pOut, rOut);
      const pIdx = Math.floor((((edgeNode.sRatio % 1) + 1) % 1) * n) % n;
      const arch = new THREE.Mesh(portalGeo, gantryMat);
      arch.position.copy(pOut);
      arch.rotation.y = Math.atan2(samples[pIdx].tangent.x, samples[pIdx].tangent.z);
      arch.castShadow = !deviceIsMobile;
      group.add(arch);
    }
  }

  return { startLightMaterials };
}
