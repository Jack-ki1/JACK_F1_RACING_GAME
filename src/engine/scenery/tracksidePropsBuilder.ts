import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { ensureTrackDesign } from '../../track/TrackDesign';
import { TrackData } from '../../types/racing';
import { getDeviceProfile } from '../deviceProfile';
import { ProceduralTexturePack } from '../proceduralTextures';
import { TerrainSystemHandle, VenueProfile } from '../terrainBuilder';
import { TrackAssetPool } from '../trackAssetPool';
import { buildCompositeSpectatorGeometry, buildGrandstandGroup } from './grandstandsBuilder';
import {
  buildFloodlightGeometries,
  buildMarshalPostGeometries,
  buildVenueLandmarkGroup,
} from './lightsAndLandmarksBuilder';
import { attachClothWaveShader, attachSpectatorCrowdShader, attachWindSwayShader, bakePartForMerge, detRng } from './sceneryMath';
import {
  buildAcaciaGeometries,
  buildBroadleafGeometries,
  buildMidTreeGeometries,
  buildPalmGeometries,
  buildPineGeometries,
  buildShrubAndGrassGeometries,
} from './treesAndNatureBuilder';

export interface FoliageSystemHandle {
  group: THREE.Group;
  updateLod: (timeSec: number, cameraPos?: THREE.Vector3) => void;
  updateSignals: (marshalHex: number, marshalEmissive: number, drsHex: number, drsEmissive: number) => void;
  dispose: () => void;
}

export interface FoliageAndPropsParams {
  track: TrackData;
  profile: VenueProfile;
  textures: ProceduralTexturePack;
  pool: TrackAssetPool;
  terrain: TerrainSystemHandle;
  bridgeMask: boolean[];
  leftTecproMask: boolean[];
  rightTecproMask: boolean[];
  leftBarrierMask: boolean[];
  rightBarrierMask: boolean[];
  trackHalfWidth: number;
  runoffHalfWidth: number;
  safeLateralOffset: (offset: number, curvature: number, minInner?: number) => number;
  isOffsetClearOfTrack: (
    samples: TrackData['samples'],
    idx: number,
    lateralOffset: number,
    minClearance: number
  ) => boolean;
  floodlightLampMaterial: THREE.MeshStandardMaterial;
}

function buildTireStackGeometry(pool: TrackAssetPool): THREE.BufferGeometry {
  return pool.getGeometry('prop:tireStack3Tier', () => {
    const pts: THREE.Vector2[] = [new THREE.Vector2(0.01, 0)];
    const tireH = 0.34;
    for (let t = 0; t < 3; t++) {
      const y0 = t * tireH;
      pts.push(new THREE.Vector2(0.46, y0 + 0.02));
      pts.push(new THREE.Vector2(0.51, y0 + 0.08));
      pts.push(new THREE.Vector2(0.51, y0 + tireH - 0.08));
      pts.push(new THREE.Vector2(0.45, y0 + tireH - 0.01));
    }
    pts.push(new THREE.Vector2(0.28, 3 * tireH));
    pts.push(new THREE.Vector2(0.01, 3 * tireH));
    const g = new THREE.LatheGeometry(pts, 14);
    g.computeVertexNormals();
    return g;
  });
}

export function populateFoliageAndProps(params: FoliageAndPropsParams): FoliageSystemHandle {
  const {
    track,
    profile,
    textures,
    pool,
    terrain,
    bridgeMask,
    leftTecproMask,
    rightTecproMask,
    leftBarrierMask,
    rightBarrierMask,
    trackHalfWidth,
    runoffHalfWidth,
    safeLateralOffset,
    isOffsetClearOfTrack,
    floodlightLampMaterial,
  } = params;

  const device = getDeviceProfile();
  const group = new THREE.Group();
  const windTimeUniform = pool.shaderTimeUniform;
  const dedicatedCellMeshes: THREE.InstancedMesh[] = [];
  const samples = track.samples;
  const n = samples.length;
  const sf = samples[0];
  const segLen = track.totalLength / n;

  const waterY = track.minElevationM - 1.25;
  const treeLineY = track.minElevationM + profile.treeLineOffset;

  const design = ensureTrackDesign(track);
  const designSamples = design.samples;

  const dummy = new THREE.Object3D();
  const pushDummy = (
    scratchKey: string,
    x: number,
    y: number,
    z: number,
    yaw = 0,
    sx = 1,
    sy = sx,
    sz = sx
  ) => {
    dummy.position.set(x, y, z);
    dummy.rotation.set(0, yaw, 0);
    dummy.scale.set(sx, sy, sz);
    dummy.updateMatrix();
    pool.pushMatrixScratch(scratchKey, dummy.matrix);
  };
  const mergeAndDispose = (parts: THREE.BufferGeometry[]) => {
    const merged = mergeGeometries(parts);
    parts.forEach((p) => p.dispose());
    return merged;
  };

  // ── 1. Multi-Tiered Tire Barrier Walls + Conveyor Aprons in Corner Catch Zones ──
  pool.resetMatrixScratch('tireStacks');
  pool.resetMatrixScratch('tireBelts');
  const tireColors: number[] = [];
  const tireStep = Math.max(2, Math.round(1.55 / segLen));

  for (let i = 0; i < n; i += tireStep) {
    const s = samples[i];
    if (Math.abs(s.curvature) < 0.0075 || bridgeMask[i]) continue;
    const ds = designSamples[i];
    const yaw = Math.atan2(s.tangent.x, s.tangent.z);
    for (const side of [-1, 1] as const) {
      const bMask = side < 0 ? leftBarrierMask : rightBarrierMask;
      const tMask = side < 0 ? leftTecproMask : rightTecproMask;
      // Place tire walls cleanly flush inside Armco corner catch zones, never inside TecPro
      if (!bMask[i] || tMask[i]) continue;
      const bOff = side < 0 ? -ds.barrierLeftOffsetM : ds.barrierRightOffsetM;
      const tOff = safeLateralOffset(bOff - side * 0.56, s.curvature, 3.0);
      pushDummy('tireStacks', s.position.x + s.right.x * tOff, s.position.y - 0.04, s.position.z + s.right.z * tOff, yaw);
      const band = Math.floor(i / tireStep) % 4;
      tireColors.push(band === 0 ? 0xdc2626 : band === 1 ? 0xf8fafc : 0x1c1f24);

      const beltOff = safeLateralOffset(bOff - side * 1.06, s.curvature, 3.0);
      pushDummy(
        'tireBelts',
        s.position.x + s.right.x * beltOff,
        s.position.y + 0.52,
        s.position.z + s.right.z * beltOff,
        yaw + (side < 0 ? Math.PI * 0.5 : -Math.PI * 0.5)
      );
    }
  }
  const addInstancedGroup = (
    imKey: string,
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    scratchKey: string,
    onBuild?: (im: THREE.InstancedMesh, count: number) => void
  ): THREE.InstancedMesh | null => {
    const scratch = pool.getMatrixScratch(scratchKey);
    if (scratch.count === 0) return null;
    const im = pool.acquireInstancedMesh(imKey, geo, mat, scratch.count, Boolean(onBuild));
    for (let idx = 0; idx < scratch.count; idx++) im.setMatrixAt(idx, scratch.list[idx]);
    onBuild?.(im, scratch.count);
    im.instanceMatrix.needsUpdate = true;
    if (im.instanceColor) im.instanceColor.needsUpdate = true;
    im.computeBoundingSphere();
    group.add(im);
    return im;
  };

  const tireScratch = pool.getMatrixScratch('tireStacks');
  if (tireScratch.count > 0) {
    const tireGeo = buildTireStackGeometry(pool);
    const tireMat = pool.getMaterial(
      'prop:tireStack3Tier',
      () => new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.78, metalness: 0.05, envMapIntensity: 0.88 })
    );
    const tc = new THREE.Color();
    addInstancedGroup('im:tireStacks', tireGeo, tireMat, 'tireStacks', (im, count) => {
      for (let idx = 0; idx < count; idx++) {
        tc.setHex(tireColors[idx]);
        im.setColorAt(idx, tc);
      }
    });

    const beltGeo = pool.getGeometry('prop:tireBeltApron', () => new THREE.BoxGeometry(1.65, 0.96, 0.09));
    const beltMat = pool.getMaterial(
      'prop:tireBeltMat',
      () => new THREE.MeshStandardMaterial({ color: 0x181a1f, roughness: 0.78, metalness: 0.08, envMapIntensity: 0.88 })
    );
    addInstancedGroup('im:tireBelts', beltGeo, beltMat, 'tireBelts');
  }

  // ── 2. FIA Trackside Marshal Posts Driven by TrackDesign Anchors ────────────
  pool.resetMatrixScratch('marshalPosts');
  pool.resetMatrixScratch('marshalSigns');
  const marshalPlacedIndices: number[] = [];

  const pushMarshalAt = (idx: number, preferredSide?: -1 | 1) => {
    if (bridgeMask[idx]) return;
    const s = samples[idx];
    const ds = designSamples[idx];
    const side = preferredSide ?? ((idx & 1) === 0 ? 1 : -1);
    const sideEdge = side < 0 ? ds.halfWidthLeftM + ds.runoffLeftWidthM : ds.halfWidthRightM + ds.runoffRightWidthM;
    const off = side * Math.max(runoffHalfWidth + 1.6, sideEdge + 1.4);
    if (!isOffsetClearOfTrack(samples, idx, off, trackHalfWidth + 4.5)) return;

    const mx = s.position.x + s.right.x * off;
    const mz = s.position.z + s.right.z * off;
    const groundY = Math.max(s.position.y - 0.15, terrain.sampleHeight(mx, mz));
    const yaw = Math.atan2(-s.right.x * side, -s.right.z * side);

    pushDummy('marshalPosts', mx, groundY, mz, yaw);
    pushDummy(
      'marshalSigns',
      mx - s.right.x * side * 0.45,
      groundY + 2.85,
      mz - s.right.z * side * 0.45,
      Math.atan2(s.tangent.x, s.tangent.z)
    );
    marshalPlacedIndices.push(idx);
  };

  const marshalAnchors = design.anchors.filter((a) => a.type === 'marshal_post');
  for (const anchor of marshalAnchors) {
    const idx = Math.floor((((anchor.t % 1) + 1) % 1) * n) % n;
    pushMarshalAt(idx, anchor.side);
  }
  const marshalInterval = Math.max(18, Math.round(320 / segLen));
  const minMarshalSepIdx = Math.max(10, Math.round(140 / segLen));
  for (let i = 14; i < n - 14; i += marshalInterval) {
    const tooClose = marshalPlacedIndices.some((pIdx) => {
      const diff = Math.abs(pIdx - i);
      return Math.min(diff, n - diff) < minMarshalSepIdx;
    });
    if (!tooClose) {
      pushMarshalAt(i);
    }
  }

  const { shelterGeo, signGeo } = buildMarshalPostGeometries(pool);
  const shelterMat = pool.getMaterial(
    'prop:marshalShelter',
    () => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.58, metalness: 0.28, envMapIntensity: 1.1 })
  );
  addInstancedGroup('im:marshalPosts', shelterGeo, shelterMat, 'marshalPosts');

  const signMat = pool.getMaterial(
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
  addInstancedGroup('im:marshalSigns', signGeo, signMat, 'marshalSigns');

  const padGeo = pool.getGeometry('prop:marshalServicePad', () => {
    const g = new THREE.BoxGeometry(4.4, 0.14, 7.6);
    g.translate(0, 0.05, 0);
    return g;
  });
  const padMat = pool.getMaterial('prop:marshalServicePadMat', () => {
    const hasRough = !device.isMobilePhone && Boolean(textures.asphaltRoughnessMap);
    const opts: THREE.MeshStandardMaterialParameters = {
      map: textures.asphaltMap,
      color: 0x68717b,
      roughness: hasRough ? 1.0 : 0.88,
    };
    if (!device.isMobilePhone) {
      if (textures.asphaltNormalMap) {
        opts.normalMap = textures.asphaltNormalMap;
        opts.normalScale = new THREE.Vector2(0.52, 0.52);
      }
      if (textures.asphaltRoughnessMap) {
        opts.roughnessMap = textures.asphaltRoughnessMap;
      }
    }
    return new THREE.MeshStandardMaterial(opts);
  });
  addInstancedGroup('im:marshalServicePads', padGeo, padMat, 'marshalPosts');

  // ── 3. FIA Braking Distance Marker Boards + Chevrons + DRS ─────────────────
  const boardGeo = pool.getGeometry('prop:markerBoard', () => new THREE.BoxGeometry(1.24, 1.24, 0.14));
  const boardMats = [
    pool.getMaterial('prop:board200', () => new THREE.MeshStandardMaterial({ map: textures.board200Map, roughness: 0.56, metalness: 0.08 })),
    pool.getMaterial('prop:board150', () => new THREE.MeshStandardMaterial({ map: textures.board150Map, roughness: 0.56, metalness: 0.08 })),
    pool.getMaterial('prop:board100', () => new THREE.MeshStandardMaterial({ map: textures.board100Map, roughness: 0.56, metalness: 0.08 })),
    pool.getMaterial('prop:board50', () => new THREE.MeshStandardMaterial({ map: textures.board50Map, roughness: 0.56, metalness: 0.08 })),
  ];
  const drsBoardMat = pool.getMaterial(
    'prop:drsBoard',
    () => new THREE.MeshStandardMaterial({ map: textures.drsBoardMap, roughness: 0.54, metalness: 0.08 })
  );
  const postGeo = pool.getGeometry('prop:signPostDual', () => {
    const footL = new THREE.BoxGeometry(0.22, 0.14, 0.24);
    footL.translate(-0.42, 0.07, 0);
    const footR = new THREE.BoxGeometry(0.22, 0.14, 0.24);
    footR.translate(0.42, 0.07, 0);
    const pL = new THREE.BoxGeometry(0.08, 1.88, 0.08);
    pL.translate(-0.42, 0.94, 0);
    const pR = new THREE.BoxGeometry(0.08, 1.88, 0.08);
    pR.translate(0.42, 0.94, 0);
    const braceL = new THREE.BoxGeometry(0.06, 1.42, 0.06);
    braceL.rotateX(0.46);
    braceL.translate(-0.42, 0.64, -0.32);
    const braceR = new THREE.BoxGeometry(0.06, 1.42, 0.06);
    braceR.rotateX(0.46);
    braceR.translate(0.42, 0.64, -0.32);
    const bezel = new THREE.BoxGeometry(1.36, 1.36, 0.08);
    bezel.translate(0, 1.72, -0.05);
    return mergeAndDispose([footL, footR, pL, pR, braceL, braceR, bezel]);
  });
  const postMat = pool.getMaterial(
    'prop:signPost',
    () => new THREE.MeshStandardMaterial({ color: 0x64748b, metalness: 0.76, roughness: 0.32, envMapIntensity: 1.35 })
  );
  const chevGeo = pool.getGeometry('prop:chevron', () => new THREE.BoxGeometry(3.4, 1.45, 0.16));
  const chevMat = pool.getMaterial('prop:chevron', () => {
    const m = new THREE.MeshStandardMaterial({
      map: textures.chevronMap,
      emissiveMap: textures.chevronMap,
      emissive: 0xffffff,
      emissiveIntensity: 0.04,
      roughness: 0.44,
      metalness: 0.14,
    });
    m.userData.nightGlowBase = 0.04;
    m.userData.nightGlowMax = 0.48;
    return m;
  });

  const boardScratchKeys = ['board200', 'board150', 'board100', 'board50'] as const;
  boardScratchKeys.forEach((k) => pool.resetMatrixScratch(k));
  pool.resetMatrixScratch('drsBoard');
  pool.resetMatrixScratch('signPosts');
  pool.resetMatrixScratch('chevrons');
  pool.resetMatrixScratch('chevPosts');
  pool.resetMatrixScratch('fiaPanels');
  pool.resetMatrixScratch('fiaPanelFaces');

  const propBaseY = (x: number, trackY: number, z: number) => {
    const ground = terrain.sampleHeight(x, z);
    if (!Number.isFinite(ground)) return trackY;
    if (ground < trackY - 0.04 && ground > trackY - 2.6) return ground;
    return trackY;
  };

  const pushBrakeBoardCluster = (turnIdx: number, side: -1 | 1, include200m: boolean) => {
    const offsets = [
      ...(include200m ? [{ distM: 185, matIdx: 0 }] : []),
      { distM: 140, matIdx: 1 },
      { distM: 92, matIdx: 2 },
      { distM: 46, matIdx: 3 },
    ];
    for (const b of offsets) {
      const bIdx = (turnIdx - Math.round(b.distM / segLen) + n) % n;
      const bds = designSamples[bIdx];
      const edgeW = side < 0 ? bds.halfWidthLeftM : bds.halfWidthRightM;
      const off = side * (edgeW + 2.25);
      if (!isOffsetClearOfTrack(samples, bIdx, off, trackHalfWidth + 2.4)) continue;
      const bs = samples[bIdx];
      if (b.matIdx === 0 && Math.abs(bs.curvature) > 0.0045) continue;

      const bx = bs.position.x + bs.right.x * off;
      const bz = bs.position.z + bs.right.z * off;
      const yaw = Math.atan2(bs.tangent.x, bs.tangent.z);
      const baseY = propBaseY(bx, bs.position.y, bz);

      pushDummy(boardScratchKeys[b.matIdx], bx, baseY + 1.55, bz, yaw);
      pushDummy('signPosts', bx, baseY, bz, yaw);
    }

    // Curved 5-board FIA chevron arc wrapping outer corner barrier
    const chevOffsetsM = include200m ? [-16, -8, 0, 8, 16] : [-12, -4, 4, 12];
    for (const dm of chevOffsetsM) {
      const cIdx = (turnIdx + Math.round(dm / segLen) + n) % n;
      if (bridgeMask[cIdx]) continue;
      const cds = designSamples[cIdx];
      const edgeW = side < 0 ? cds.halfWidthLeftM + cds.runoffLeftWidthM : cds.halfWidthRightM + cds.runoffRightWidthM;
      const chevOff = side * Math.max(runoffHalfWidth + 0.6, edgeW + 0.45);
      if (!isOffsetClearOfTrack(samples, cIdx, chevOff, trackHalfWidth + 3.0)) continue;
      const cs = samples[cIdx];
      const ax = cs.position.x + cs.right.x * chevOff;
      const az = cs.position.z + cs.right.z * chevOff;
      const baseY = propBaseY(ax, cs.position.y, az);
      const cYaw = Math.atan2(cs.tangent.x, cs.tangent.z) + side * 0.24;
      pushDummy('chevrons', ax, baseY + 1.32, az, cYaw);
      pushDummy('chevPosts', ax, baseY, az, cYaw);
    }

    // FIA Digital LED Track Status Flag Panel at braking zone entry
    const panIdx = (turnIdx - Math.round(62 / segLen) + n) % n;
    if (!bridgeMask[panIdx]) {
      const pds = designSamples[panIdx];
      const pEdge = side < 0 ? pds.halfWidthLeftM : pds.halfWidthRightM;
      const pOff = side * (pEdge + 2.65);
      if (isOffsetClearOfTrack(samples, panIdx, pOff, trackHalfWidth + 2.5)) {
        const ps = samples[panIdx];
        const px = ps.position.x + ps.right.x * pOff;
        const pz = ps.position.z + ps.right.z * pOff;
        const py = propBaseY(px, ps.position.y, pz);
        const pYaw = Math.atan2(ps.tangent.x, ps.tangent.z);
        pushDummy('fiaPanels', px, py, pz, pYaw);
        pushDummy('fiaPanelFaces', px, py + 2.22, pz, pYaw);
      }
    }
  };

  if (design.corners.length > 0) {
    for (const corner of design.corners) {
      const speedDrop = corner.targetEntryKmh - corner.targetApexKmh;
      if (speedDrop < 32) continue;
      const turnIdx = Math.floor((((corner.startT % 1) + 1) % 1) * n) % n;
      const side: -1 | 1 = corner.direction > 0 ? 1 : -1;
      pushBrakeBoardCluster(turnIdx, side, (corner.brakingDistM ?? 0) >= 115);
    }
  } else {
    let lastBrakeZoneIdx = -999;
    for (let i = 10; i < n - 10; i++) {
      const prevC = Math.abs(samples[(i - 4 + n) % n].curvature);
      const currC = Math.abs(samples[i].curvature);
      if (currC > 0.0095 && prevC <= 0.0068 && i - lastBrakeZoneIdx > Math.round(165 / segLen)) {
        lastBrakeZoneIdx = i;
        const side: -1 | 1 = samples[i].curvature > 0 ? 1 : -1;
        pushBrakeBoardCluster(i, side, true);
      }
    }
  }

  const pushDrsBoardAt = (dIdx: number, dOff: number) => {
    if (!isOffsetClearOfTrack(samples, dIdx, dOff, trackHalfWidth + 2)) return;
    const ds = samples[dIdx];
    const dx = ds.position.x + ds.right.x * dOff;
    const dz = ds.position.z + ds.right.z * dOff;
    const yaw = Math.atan2(ds.tangent.x, ds.tangent.z);
    const drsBase = propBaseY(dx, ds.position.y, dz);
    pushDummy('drsBoard', dx, drsBase + 1.55, dz, yaw);
    pushDummy('signPosts', dx, drsBase, dz, yaw);
  };

  const drsAnchors = design.anchors.filter((a) => a.type === 'drs_board');
  if (drsAnchors.length > 0) {
    for (const anchor of drsAnchors) {
      const dIdx = Math.floor((((anchor.t % 1) + 1) % 1) * n) % n;
      const dds = designSamples[dIdx];
      const edgeW = anchor.side < 0 ? dds.halfWidthLeftM : dds.halfWidthRightM;
      pushDrsBoardAt(dIdx, anchor.side * (edgeW + 2.1));
    }
  } else {
    for (const frac of [0.06, 0.48]) {
      const dIdx = Math.floor(n * frac);
      if (Math.abs(samples[dIdx].curvature) < 0.0028) {
        pushDrsBoardAt(dIdx, -(trackHalfWidth + 2.1));
      }
    }
  }

  // ── 3b. Signature Venue Landmarks Driven by TrackDesign Landmark Anchors ───
  const landmarkAnchors = design.anchors.filter((a) => a.type === 'landmark').slice(0, 2);
  for (const lAnchor of landmarkAnchors) {
    const lIdx = Math.floor((((lAnchor.t % 1) + 1) % 1) * n) % n;
    if (bridgeMask[lIdx]) continue;
    const ls = samples[lIdx];
    const lds = designSamples[lIdx];
    const sideEdge = lAnchor.side < 0 ? lds.halfWidthLeftM + lds.runoffLeftWidthM : lds.halfWidthRightM + lds.runoffRightWidthM;
    const latOff = lAnchor.side * (sideEdge + 16.5);
    const lx = ls.position.x + ls.right.x * latOff;
    const lz = ls.position.z + ls.right.z * latOff;
    if (terrain.sampleTrackDistance(lx, lz) < 18) continue;
    const gy = Math.max(ls.position.y - 0.4, terrain.sampleHeight(lx, lz) - 0.2);
    if (profile.hasWater && gy < waterY + 0.5) continue;

    const lMesh = buildVenueLandmarkGroup(track.circuit.id, pool, device.isMobileOrTablet);
    lMesh.position.set(lx, gy, lz);
    lMesh.rotation.y = Math.atan2(-ls.right.x * lAnchor.side, -ls.right.z * lAnchor.side);
    group.add(lMesh);
  }

  boardScratchKeys.forEach((key, idx) =>
    addInstancedGroup(`im:${key}`, boardGeo, boardMats[idx], key)
  );
  addInstancedGroup('im:drsBoard', boardGeo, drsBoardMat, 'drsBoard');
  addInstancedGroup('im:signPosts', postGeo, postMat, 'signPosts');
  addInstancedGroup('im:chevrons', chevGeo, chevMat, 'chevrons');

  const chevPostGeo = pool.getGeometry('prop:chevPost', () => {
    const pL = new THREE.BoxGeometry(0.11, 2.08, 0.11);
    pL.translate(-1.15, 1.04, -0.08);
    const pR = new THREE.BoxGeometry(0.11, 2.08, 0.11);
    pR.translate(1.15, 1.04, -0.08);
    const fL = new THREE.BoxGeometry(0.28, 0.12, 0.28);
    fL.translate(-1.15, 0.06, -0.08);
    const fR = new THREE.BoxGeometry(0.28, 0.12, 0.28);
    fR.translate(1.15, 0.06, -0.08);
    return mergeAndDispose([pL, pR, fL, fR]);
  });
  addInstancedGroup('im:chevPosts', chevPostGeo, postMat, 'chevPosts');

  const fiaPanelPostGeo = pool.getGeometry('prop:fiaPanelFrame', () => {
    const foot = new THREE.BoxGeometry(0.42, 0.14, 0.42);
    foot.translate(0, 0.07, 0);
    const mast = new THREE.BoxGeometry(0.14, 2.25, 0.14);
    mast.translate(0, 1.12, 0);
    const hood = new THREE.BoxGeometry(1.14, 0.88, 0.22);
    hood.translate(0, 2.22, -0.04);
    return mergeAndDispose([foot, mast, hood]);
  });
  const fiaPanelFaceGeo = pool.getGeometry('prop:fiaPanelFace', () => new THREE.BoxGeometry(0.98, 0.72, 0.08));
  addInstancedGroup('im:fiaPanels', fiaPanelPostGeo, postMat, 'fiaPanels');
  addInstancedGroup('im:fiaPanelFaces', fiaPanelFaceGeo, signMat, 'fiaPanelFaces');

  const signAniso = Math.max(1, textures.gantrySignMap.anisotropy || 1);
  const makeCanvasSignMat = (
    key: string,
    w: number,
    h: number,
    roughness: number,
    draw: (ctx: CanvasRenderingContext2D) => void
  ) =>
    pool.getMaterial(key, () => {
      if (typeof document === 'undefined') {
        return new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness });
      }
      const cv = document.createElement('canvas');
      cv.width = w;
      cv.height = h;
      const ctx = cv.getContext('2d')!;
      draw(ctx);
      const tex = new THREE.CanvasTexture(cv);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = signAniso;
      return new THREE.MeshStandardMaterial({ map: tex, roughness, metalness: 0.08 });
    });

  // Corner Number Marker Boards (T1, T2...) on grounded steel posts
  if (design.corners.length > 0) {
    pool.resetMatrixScratch('turnPosts');
    const turnBoardGeo = pool.getGeometry('prop:turnNumBoard', () => new THREE.BoxGeometry(0.98, 0.74, 0.1));
    const turnPostGeo = pool.getGeometry('prop:turnPost', () => {
      const foot = new THREE.BoxGeometry(0.24, 0.12, 0.24);
      foot.translate(0, 0.06, 0);
      const mast = new THREE.BoxGeometry(0.08, 1.56, 0.08);
      mast.translate(0, 0.78, -0.04);
      return mergeAndDispose([foot, mast]);
    });
    const maxCorners = Math.min(20, design.corners.length);
    for (let cIdx = 0; cIdx < maxCorners; cIdx++) {
      const corner = design.corners[cIdx];
      const tIdx = Math.floor((((corner.startT % 1) + 1) % 1) * n) % n;
      const cs = samples[tIdx];
      const cds = designSamples[tIdx];
      const side: -1 | 1 = corner.direction > 0 ? 1 : -1;
      const edgeW = side < 0 ? cds.halfWidthLeftM : cds.halfWidthRightM;
      const off = side * (edgeW + 2.35);
      if (!isOffsetClearOfTrack(samples, tIdx, off, trackHalfWidth + 2.2)) continue;

      const labelNum = String(cIdx + 1);
      const tw = device.isMobileOrTablet ? 128 : 256;
      const th = device.isMobileOrTablet ? 96 : 192;
      const ts = tw / 128;
      const turnMat = makeCanvasSignMat(`prop:turnNumMat:${labelNum}`, tw, th, 0.50, (ctx) => {
        ctx.fillStyle = '#0c1322';
        ctx.fillRect(0, 0, tw, th);
        ctx.fillStyle = '#facc15';
        ctx.fillRect(4 * ts, 4 * ts, 120 * ts, 12 * ts);
        ctx.strokeStyle = '#facc15';
        ctx.lineWidth = 5.5 * ts;
        ctx.strokeRect(4 * ts, 4 * ts, 120 * ts, 88 * ts);
        ctx.fillStyle = '#0c1322';
        ctx.font = `900 ${7.5 * ts}px "Plus Jakarta Sans", sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('TURN', 64 * ts, 10 * ts);
        ctx.fillStyle = '#f8fafc';
        ctx.font = `900 ${42 * ts}px "JetBrains Mono", monospace`;
        ctx.fillText(`T${labelNum}`, 64 * ts, 54 * ts);
      });

      const tx = cs.position.x + cs.right.x * off;
      const tz = cs.position.z + cs.right.z * off;
      const tYaw = Math.atan2(cs.tangent.x, cs.tangent.z);
      const tBaseY = propBaseY(tx, cs.position.y, tz);
      const signMesh = new THREE.Mesh(turnBoardGeo, turnMat);
      signMesh.position.set(tx, tBaseY + 1.48, tz);
      signMesh.rotation.y = tYaw;
      group.add(signMesh);
      pushDummy('turnPosts', tx, tBaseY, tz, tYaw);
    }
    addInstancedGroup('im:turnPosts', turnPostGeo, postMat, 'turnPosts');
  }

  // ── 3c. Multi-Brand Atlas Sponsor Hoardings & Freestanding A-Frame Billboards ─
  const buildAtlasBoardGeo = (cacheKey: string, w: number, h: number, d: number, slot: number) =>
    pool.getGeometry(cacheKey, () => {
      const g = new THREE.BoxGeometry(w, h, d);
      const colIdx = slot & 1;
      const rowIdx = slot >> 1;
      const u0 = colIdx * 0.5 + 0.01;
      const u1 = (colIdx + 1) * 0.5 - 0.01;
      const v1 = 1 - rowIdx * 0.25 - 0.01;
      const v0 = 1 - (rowIdx + 1) * 0.25 + 0.01;
      const uv = g.attributes.uv as THREE.BufferAttribute;
      for (let i = 0; i < uv.count; i++) {
        uv.setXY(i, u0 + uv.getX(i) * (u1 - u0), v0 + uv.getY(i) * (v1 - v0));
      }
      uv.needsUpdate = true;
      return g;
    });

  const sponsorAtlasMat = pool.getMaterial(
    'prop:sponsorAtlasMat',
    () => new THREE.MeshStandardMaterial({ map: textures.sponsorAtlasMap, roughness: 0.62, metalness: 0.06 })
  );

  for (let slot = 0; slot < 8; slot++) {
    pool.resetMatrixScratch(`barrierHoarding:${slot}`);
    pool.resetMatrixScratch(`freestandingBoard:${slot}`);
  }
  pool.resetMatrixScratch('freestandingTrusses');

  const hoardingStep = Math.max(2, Math.round(7.6 / segLen));
  for (let i = 2; i < n - 2; i += hoardingStep) {
    if (bridgeMask[i]) continue;
    const s = samples[i];
    if (Math.abs(s.curvature) > 0.032) continue;
    const d = designSamples[i];
    const yaw = Math.atan2(s.tangent.x, s.tangent.z);
    for (const side of [-1, 1] as const) {
      const bMask = side < 0 ? leftBarrierMask : rightBarrierMask;
      const tMask = side < 0 ? leftTecproMask : rightTecproMask;
      if (!bMask[i] || tMask[i]) continue;
      const bOff = side < 0 ? -d.barrierLeftOffsetM : d.barrierRightOffsetM;
      const off = safeLateralOffset(bOff - side * 0.22, s.curvature, 3.0);
      if (!isOffsetClearOfTrack(samples, i, off, trackHalfWidth + 2.8)) continue;
      const slot = (Math.floor(i / hoardingStep) + (side > 0 ? 3 : 0)) % 8;
      pushDummy(
        `barrierHoarding:${slot}`,
        s.position.x + s.right.x * off,
        propBaseY(s.position.x + s.right.x * off, s.position.y, s.position.z + s.right.z * off) + 0.62,
        s.position.z + s.right.z * off,
        yaw + (side < 0 ? Math.PI * 0.5 : -Math.PI * 0.5)
      );
    }
  }

  const freeStep = Math.max(8, Math.floor(n / 18));
  for (let i = 16; i < n - 16; i += freeStep) {
    if (bridgeMask[i]) continue;
    const s = samples[i];
    const side: -1 | 1 = (Math.floor(i / freeStep) & 1) === 0 ? 1 : -1;
    const ds = designSamples[i];
    const edge = side < 0 ? ds.halfWidthLeftM + ds.runoffLeftWidthM : ds.halfWidthRightM + ds.runoffRightWidthM;
    const lat = side * Math.max(runoffHalfWidth + 2.8, edge + 2.6);
    if (!isOffsetClearOfTrack(samples, i, lat, trackHalfWidth + 4.8)) continue;
    const bx = s.position.x + s.right.x * lat;
    const bz = s.position.z + s.right.z * lat;
    if (Math.hypot(bx - sf.position.x, bz - sf.position.z) < 68) continue;
    const sampled = terrain.sampleHeight(bx, bz);
    const by = Number.isFinite(sampled) ? propBaseY(bx, s.position.y, bz) : s.position.y;
    if (profile.hasWater && by < waterY + 0.5) continue;
    const yaw = Math.atan2(-s.right.x * side, -s.right.z * side) + side * 0.14;
    const slot = (Math.floor(i / freeStep) * 3 + (side > 0 ? 1 : 5)) % 8;
    pushDummy(`freestandingBoard:${slot}`, bx, by + 0.96, bz, yaw);
    pushDummy('freestandingTrusses', bx, by, bz, yaw);
  }

  for (let slot = 0; slot < 8; slot++) {
    addInstancedGroup(
      `im:barrierHoarding:${slot}`,
      buildAtlasBoardGeo(`prop:barrierHoarding:${slot}`, 7.4, 0.92, 0.12, slot),
      sponsorAtlasMat,
      `barrierHoarding:${slot}`
    );
    addInstancedGroup(
      `im:freestandingBoard:${slot}`,
      buildAtlasBoardGeo(`prop:freeBoard:${slot}`, 5.6, 1.38, 0.14, slot),
      sponsorAtlasMat,
      `freestandingBoard:${slot}`
    );
  }

  const trussGeo = pool.getGeometry('prop:freestandingTruss', () => {
    const parts: THREE.BufferGeometry[] = [];
    for (const sx of [-2.2, 0, 2.2]) {
      const leg = new THREE.BoxGeometry(0.1, 1.72, 0.1);
      leg.translate(sx, 0.86, -0.06);
      const strut = new THREE.BoxGeometry(0.08, 1.85, 0.08);
      strut.rotateX(-0.56);
      strut.translate(sx, 0.75, -0.58);
      const foot = new THREE.BoxGeometry(0.16, 0.1, 1.28);
      foot.translate(sx, 0.05, -0.54);
      parts.push(leg, strut, foot);
    }
    return mergeAndDispose(parts);
  });
  const trussMat = pool.getMaterial(
    'prop:freeTrussMat',
    () => new THREE.MeshStandardMaterial({ color: 0xcbd5e1, metalness: 0.78, roughness: 0.3, envMapIntensity: 1.42 })
  );
  addInstancedGroup('im:freestandingTrusses', trussGeo, trussMat, 'freestandingTrusses');

  if (design.pitPath.length >= 4) {
    const makePitSignMat = (key: string, title: string, accent: string) => {
      const pw = device.isMobileOrTablet ? 256 : 512;
      const ph = device.isMobileOrTablet ? 128 : 256;
      const ps = pw / 256;
      return makeCanvasSignMat(key, pw, ph, 0.48, (ctx) => {
        ctx.fillStyle = '#0c1322';
        ctx.fillRect(0, 0, pw, ph);
        ctx.fillStyle = accent;
        ctx.fillRect(0, 0, pw, 18 * ps);
        ctx.fillRect(0, 110 * ps, pw, 18 * ps);
        ctx.strokeStyle = 'rgba(248, 250, 252, 0.25)';
        ctx.lineWidth = 2 * ps;
        ctx.strokeRect(8 * ps, 24 * ps, 240 * ps, 80 * ps);
        ctx.fillStyle = '#f8fafc';
        ctx.font = `900 ${40 * ps}px "Plus Jakarta Sans", Inter, system-ui, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(title, 128 * ps, 66 * ps);
      });
    };

    const pitSignGeo = pool.getGeometry('prop:pitGateSign', () => new THREE.BoxGeometry(2.1, 1.05, 0.12));
    const pitNodes = [
      { node: design.pitPath[0], mat: makePitSignMat('prop:pitEntrySign', 'PIT IN 80', '#f59e0b') },
      { node: design.pitPath[design.pitPath.length - 1], mat: makePitSignMat('prop:pitExitSign', 'PIT EXIT', '#38bdf8') },
    ];
    for (const item of pitNodes) {
      const pIdx = Math.floor((((item.node.sRatio % 1) + 1) % 1) * n) % n;
      const ps = samples[pIdx];
      const lat = item.node.lateralOffsetM + (design.pitSide < 0 ? -3.4 : 3.4);
      if (!isOffsetClearOfTrack(samples, pIdx, lat, trackHalfWidth + 1.5)) continue;
      const signMesh = new THREE.Mesh(pitSignGeo, item.mat);
      signMesh.position.set(ps.position.x + ps.right.x * lat, ps.position.y + 2.1, ps.position.z + ps.right.z * lat);
      signMesh.rotation.y = Math.atan2(ps.tangent.x, ps.tangent.z);
      group.add(signMesh);
    }
  }

  // ── 4. Multiple Architectural Sponsor Gantry Bridges ────────────────────────
  const bannerMat = pool.getMaterial(
    'prop:banner',
    () => new THREE.MeshStandardMaterial({ map: textures.bannerMap, roughness: 0.64, metalness: 0.05 })
  );
  const gantryMat = pool.getMaterial(
    'prop:gantry',
    () => new THREE.MeshStandardMaterial({ color: 0xd5dbe3, roughness: 0.28, metalness: 0.78, envMapIntensity: 1.48 })
  );
  const gantryAccentMat = pool.getMaterial(
    'prop:gantryAccent',
    () =>
      new THREE.MeshStandardMaterial({
        color: 0x38bdf8,
        emissive: 0x0ea5e9,
        emissiveIntensity: 0.9,
        roughness: 0.25,
      })
  );

  const isArchitecturalGP = profile.biome !== 'street';
  const archGlassMat = isArchitecturalGP
    ? pool.getMaterial(
        'prop:bridgeArchGlass',
        () =>
          new THREE.MeshStandardMaterial({
            color: 0x1e3a5f,
            roughness: 0.16,
            metalness: 0.76,
            transparent: true,
            opacity: 0.84,
          })
      )
    : null;

  const bridgeConcreteMat = pool.getMaterial('prop:bridgeConcrete', () => {
    const hasRough = !device.isMobilePhone && Boolean(textures.concreteRoughnessMap);
    const opts: THREE.MeshStandardMaterialParameters = {
      map: textures.concreteMap,
      color: 0xd2dbe6,
      roughness: hasRough ? 1.0 : 0.88,
    };
    if (!device.isMobilePhone) {
      if (textures.concreteNormalMap) {
        opts.normalMap = textures.concreteNormalMap;
        opts.normalScale = new THREE.Vector2(0.68, 0.68);
      }
      if (textures.concreteRoughnessMap) {
        opts.roughnessMap = textures.concreteRoughnessMap;
      }
    }
    return new THREE.MeshStandardMaterial(opts);
  });

  for (const frac of [0.27, 0.54, 0.79]) {
    const bridgeIdx = Math.floor(n * frac);
    const brSample = samples[bridgeIdx];
    if (
      !bridgeMask[bridgeIdx] &&
      Math.abs(brSample.curvature) < 0.0042 &&
      isOffsetClearOfTrack(samples, bridgeIdx, -12.5, 9) &&
      isOffsetClearOfTrack(samples, bridgeIdx, 12.5, 9)
    ) {
      const brGroup = new THREE.Group();
      brGroup.position.copy(brSample.position);
      brGroup.rotation.y = Math.atan2(brSample.tangent.x, brSample.tangent.z);

      const spanW = runoffHalfWidth * 2 + 3.2;
      const spanKey = Math.round(spanW);
      // Stepped chamfered concrete abutment piers seated -0.6m into verge with side stair tower cores
      const pierGeo = pool.getGeometry(`prop:skyPierV2:${spanKey}`, () => {
        const plinth = new THREE.BoxGeometry(3.2, 1.45, 4.4);
        plinth.translate(0, 0.125, 0);
        const cap = new THREE.BoxGeometry(2.7, 0.45, 3.8);
        cap.translate(0, 1.05, 0);
        const tower = new THREE.BoxGeometry(2.1, 8.6, 3.2);
        tower.translate(0, 5.5, 0);
        const stairBlock = new THREE.BoxGeometry(2.2, 6.2, 4.6);
        stairBlock.translate(0.95, 2.8, 1.25);
        const roofCap = new THREE.BoxGeometry(2.55, 0.36, 3.7);
        roofCap.translate(0, 9.92, 0);
        return mergeAndDispose([plinth, cap, tower, stairBlock, roofCap]);
      });
      const pL = new THREE.Mesh(pierGeo, bridgeConcreteMat);
      pL.position.set(-runoffHalfWidth - 1.1, 0, 0);
      pL.rotation.y = Math.PI;
      pL.castShadow = !device.isMobileOrTablet;
      pL.receiveShadow = true;
      const pR = new THREE.Mesh(pierGeo, bridgeConcreteMat);
      pR.position.set(runoffHalfWidth + 1.1, 0, 0);
      pR.castShadow = !device.isMobileOrTablet;
      pR.receiveShadow = true;

      // Grounded structural deck slab + steel Pratt-truss tied-arch superstructure
      const deckGeo = pool.getGeometry(`prop:skyDeckV2:${spanKey}`, () => {
        const soffit = new THREE.BoxGeometry(spanW, 0.52, 3.15);
        soffit.translate(0, 6.22, 0);
        const sideBeamF = new THREE.BoxGeometry(spanW, 0.86, 0.34);
        sideBeamF.translate(0, 6.84, 1.46);
        const sideBeamB = new THREE.BoxGeometry(spanW, 0.86, 0.34);
        sideBeamB.translate(0, 6.84, -1.46);
        const roofSlab = new THREE.BoxGeometry(spanW + 0.6, 0.24, 3.65);
        roofSlab.translate(0, 9.18, 0);
        return mergeAndDispose([soffit, sideBeamF, sideBeamB, roofSlab]);
      });
      const deck = new THREE.Mesh(deckGeo, bridgeConcreteMat);
      deck.castShadow = !device.isMobileOrTablet;
      deck.receiveShadow = true;

      const trussGeo = pool.getGeometry(`prop:skyTrussV2:${spanKey}`, () => {
        const parts: THREE.BufferGeometry[] = [];
        const bayCount = 8;
        const bayW = (spanW - 1.6) / bayCount;
        const xStart = -(spanW - 1.6) * 0.5;
        for (const zSide of [-1.42, 1.42]) {
          // Lower and upper longitudinal truss chords
          const lowerChord = new THREE.BoxGeometry(spanW - 0.8, 0.2, 0.22);
          lowerChord.translate(0, 6.48, zSide);
          parts.push(lowerChord);
          const upperTie = new THREE.BoxGeometry(spanW - 0.8, 0.18, 0.2);
          upperTie.translate(0, 9.08, zSide);
          parts.push(upperTie);

          for (let b = 0; b <= bayCount; b++) {
            const x = xStart + b * bayW;
            const post = new THREE.BoxGeometry(0.16, 2.75, 0.18);
            post.translate(x, 7.82, zSide);
            parts.push(post);
            if (b < bayCount) {
              const t0 = b / bayCount;
              const t1 = (b + 1) / bayCount;
              const archY0 = 9.08 + Math.sin(t0 * Math.PI) * 2.45;
              const archY1 = 9.08 + Math.sin(t1 * Math.PI) * 2.45;
              const dx = bayW;
              const dy = archY1 - archY0;
              const segLen = Math.hypot(dx, dy);
              const archSeg = new THREE.BoxGeometry(segLen + 0.1, 0.22, 0.24);
              archSeg.rotateZ(Math.atan2(dy, dx));
              archSeg.translate(x + dx * 0.5, (archY0 + archY1) * 0.5, zSide);
              parts.push(archSeg);

              // Arch suspender hanger strut
              const hangerH = Math.max(0.2, (archY0 + archY1) * 0.5 - 9.08);
              const hanger = new THREE.BoxGeometry(0.1, hangerH, 0.1);
              hanger.translate(x + dx * 0.5, 9.08 + hangerH * 0.5, zSide);
              parts.push(hanger);

              // Pratt diagonal web strut inside glazed gallery
              const diagLen = Math.hypot(bayW, 2.55);
              const diag = new THREE.BoxGeometry(diagLen, 0.1, 0.12);
              const sign = b < bayCount * 0.5 ? 1 : -1;
              diag.rotateZ(sign * Math.atan2(2.55, bayW));
              diag.translate(x + bayW * 0.5, 7.78, zSide);
              parts.push(diag);
            }
          }
        }
        // Overhead arch cross-bracing ties
        for (let b = 1; b < bayCount; b++) {
          const t = b / bayCount;
          const x = xStart + b * bayW;
          const archY = 9.08 + Math.sin(t * Math.PI) * 2.45;
          const brace = new THREE.BoxGeometry(0.18, 0.16, 2.95);
          brace.translate(x, archY, 0);
          parts.push(brace);
        }
        return mergeAndDispose(parts);
      });
      const truss = new THREE.Mesh(trussGeo, gantryMat);
      truss.castShadow = !device.isMobileOrTablet;

      const fasciaGeo = pool.getGeometry(`prop:skyFascia:${spanKey}`, () => {
        const fFront = new THREE.PlaneGeometry(spanW - 1.2, 1.38);
        fFront.translate(0, 6.8, 1.66);
        const fBack = new THREE.PlaneGeometry(spanW - 1.2, 1.38);
        fBack.rotateY(Math.PI);
        fBack.translate(0, 6.8, -1.66);
        return mergeAndDispose([fFront, fBack]);
      });
      const fascia = new THREE.Mesh(fasciaGeo, bannerMat);

      brGroup.add(pL, pR, deck, truss, fascia);
      if (archGlassMat) {
        const walkGlassGeo = pool.getGeometry(
          `prop:skyWalkGlassV2:${spanKey}`,
          () => new THREE.BoxGeometry(spanW - 1.6, 1.85, 2.58)
        );
        const walkGlass = new THREE.Mesh(walkGlassGeo, archGlassMat);
        walkGlass.position.set(0, 8.12, 0);
        brGroup.add(walkGlass);
      }
      group.add(brGroup);
    }
  }

  // ── 5. Trackside Corner Grandstands ─────────────────────────────────────────
  const extraStandSpecs = [
    { frac: 0.16, side: 1 as const, length: 50, key: 'im:crowdExtA', variant: 0 },
    { frac: 0.36, side: -1 as const, length: 56, key: 'im:crowdExtB', variant: 1 },
    { frac: 0.62, side: 1 as const, length: 60, key: 'im:crowdExtC', variant: 2 },
  ];
  for (const spec of extraStandSpecs) {
    const idx = Math.floor(n * spec.frac);
    if (bridgeMask[idx]) continue;
    const s = samples[idx];
    const latOff = spec.side * 24.5;
    if (
      !isOffsetClearOfTrack(samples, idx, latOff, 15.5) ||
      !isOffsetClearOfTrack(samples, (idx + 6) % n, latOff, 15.5) ||
      !isOffsetClearOfTrack(samples, (idx - 6 + n) % n, latOff, 15.5)
    ) {
      continue;
    }
    const gx = s.position.x + s.right.x * latOff;
    const gz = s.position.z + s.right.z * latOff;
    if (Math.hypot(gx - sf.position.x, gz - sf.position.z) < 95) continue;

    const groundY = Math.max(s.position.y - 0.4, terrain.sampleHeight(gx, gz) - 0.25);
    if (profile.hasWater && groundY < waterY + 0.8) continue;

    const stand = buildGrandstandGroup(
      pool,
      bannerMat,
      gantryMat,
      textures,
      device.isMobileOrTablet,
      spec.length,
      spec.key,
      spec.variant
    );
    stand.position.set(gx, groundY, gz);
    const yaw = Math.atan2(s.tangent.x, s.tangent.z) + (spec.side < 0 ? Math.PI : 0);
    stand.rotation.y = yaw;
    group.add(stand);

    if (!device.isMobileOrTablet && profile.biome !== 'street' && (spec.frac === 0.16 || spec.frac === 0.62)) {
      const hillSpecGeo = buildCompositeSpectatorGeometry(pool);
      const hillSpecMat = pool.getMaterial('prop:spectator', () =>
        attachSpectatorCrowdShader(
          new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.82 }),
          pool.shaderTimeUniform
        )
      );
      const bankCount = 12;
      const bankCrowd = pool.acquireInstancedMesh(`${spec.key}:hill`, hillSpecGeo, hillSpecMat, bankCount, true);
      const bDummy = new THREE.Object3D();
      const bCol = new THREE.Color();
      const bPalette = [0x1e3a5f, 0xdc2626, 0xe2e8f0, 0xea580c, 0x0f766e, 0x334155];
      for (let bi = 0; bi < bankCount; bi++) {
        const sOff = (idx + Math.round((bi - bankCount * 0.5) * 1.4) + n) % n;
        const bs = samples[sOff];
        const bLat = spec.side * (18.5 + detRng(bi * 17 + idx) * 6.5);
        const bx = bs.position.x + bs.right.x * bLat;
        const bz = bs.position.z + bs.right.z * bLat;
        const by = terrain.sampleHeight(bx, bz) - 0.04;
        bDummy.position.set(bx, by, bz);
        bDummy.rotation.set(0, Math.atan2(-bs.right.x * spec.side, -bs.right.z * spec.side), 0);
        const sc = 0.94 + detRng(bi * 29 + idx) * 0.14;
        bDummy.scale.set(sc, sc, sc);
        bDummy.updateMatrix();
        bankCrowd.setMatrixAt(bi, bDummy.matrix);
        bCol.setHex(bPalette[(bi * 3 + spec.variant) % bPalette.length]);
        bankCrowd.setColorAt(bi, bCol);
      }
      bankCrowd.instanceMatrix.needsUpdate = true;
      if (bankCrowd.instanceColor) bankCrowd.instanceColor.needsUpdate = true;
      bankCrowd.computeBoundingSphere();
      group.add(bankCrowd);
    }

    // Trackside giant LED video screen / jumbotron beside corner grandstand
    if (spec.variant !== 1) {
      const jScreenMat = pool.getMaterial('prop:jumbotronScreenMat', () => {
        if (typeof document === 'undefined') {
          const m = new THREE.MeshStandardMaterial({
            color: 0x0f172a,
            emissive: 0x38bdf8,
            emissiveIntensity: 0.5,
            roughness: 0.25,
          });
          m.userData.nightGlowBase = 0.45;
          m.userData.nightGlowMax = 0.85;
          return m;
        }
        const jw = device.isMobileOrTablet ? 512 : 1024;
        const jh = device.isMobileOrTablet ? 256 : 512;
        const js = jw / 512;
        const cv = document.createElement('canvas');
        cv.width = jw;
        cv.height = jh;
        const ctx = cv.getContext('2d')!;
        const bg = ctx.createLinearGradient(0, 0, jw, jh);
        bg.addColorStop(0, '#070b14');
        bg.addColorStop(1, '#111c33');
        ctx.fillStyle = bg;
        ctx.fillRect(0, 0, jw, jh);
        ctx.fillStyle = '#ef4444';
        ctx.fillRect(0, 0, jw, 52 * js);
        ctx.fillStyle = '#f8fafc';
        ctx.font = `900 ${28 * js}px "Plus Jakarta Sans", system-ui, sans-serif`;
        ctx.textAlign = 'left';
        ctx.fillText('GRAND PRIX CIRCUIT', 24 * js, 35 * js);
        ctx.fillStyle = '#fde047';
        ctx.font = `800 ${20 * js}px "JetBrains Mono", monospace`;
        ctx.textAlign = 'right';
        ctx.fillText('LIVE TIMING', 488 * js, 33 * js);
        // Amber & white diagonal racing stripes
        ctx.fillStyle = '#f59e0b';
        for (let sx = 0; sx < 5; sx++) {
          ctx.beginPath();
          ctx.moveTo((28 + sx * 42) * js, 224 * js);
          ctx.lineTo((54 + sx * 42) * js, 224 * js);
          ctx.lineTo((86 + sx * 42) * js, 134 * js);
          ctx.lineTo((60 + sx * 42) * js, 134 * js);
          ctx.closePath();
          ctx.fill();
        }
        ctx.fillStyle = '#f8fafc';
        ctx.font = `900 ${44 * js}px "Plus Jakarta Sans", system-ui, sans-serif`;
        ctx.textAlign = 'left';
        ctx.fillText('RACE DAY', 28 * js, 114 * js);
        ctx.strokeStyle = '#38bdf8';
        ctx.lineWidth = 7 * js;
        ctx.beginPath();
        ctx.ellipse(394 * js, 152 * js, 82 * js, 54 * js, -0.22, 0, Math.PI * 2);
        ctx.stroke();
        ctx.fillStyle = '#10b981';
        ctx.beginPath();
        ctx.arc(462 * js, 122 * js, 9 * js, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#f8fafc';
        ctx.fillRect(306 * js, 178 * js, 14 * js, 14 * js);
        ctx.fillRect(320 * js, 192 * js, 14 * js, 14 * js);
        ctx.fillRect(334 * js, 178 * js, 14 * js, 14 * js);
        // Subtle LED display scanline grid
        ctx.fillStyle = 'rgba(0, 0, 0, 0.14)';
        for (let ly = 0; ly < jh; ly += 6 * js) {
          ctx.fillRect(0, ly, jw, Math.max(1, js));
        }
        const tex = new THREE.CanvasTexture(cv);
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.anisotropy = signAniso;
        const m = new THREE.MeshStandardMaterial({
          map: tex,
          emissiveMap: tex,
          emissive: 0xffffff,
          emissiveIntensity: 0.56,
          roughness: 0.28,
          metalness: 0.14,
        });
        m.userData.nightGlowBase = 0.52;
        m.userData.nightGlowMax = 0.90;
        return m;
      });
      const jFrameGeo = pool.getGeometry('prop:jumbotronFrame', () => {
        const legL = new THREE.BoxGeometry(0.42, 4.8, 0.42);
        legL.translate(-4.1, 2.4, 0);
        const legR = new THREE.BoxGeometry(0.42, 4.8, 0.42);
        legR.translate(4.1, 2.4, 0);
        const cross = new THREE.BoxGeometry(9.2, 0.42, 0.46);
        cross.translate(0, 4.6, 0);
        const box = new THREE.BoxGeometry(10.8, 5.6, 0.62);
        box.translate(0, 7.6, 0);
        return mergeAndDispose([legL, legR, cross, box]);
      });
      const jScreenGeo = pool.getGeometry('prop:jumbotronScreen', () => new THREE.PlaneGeometry(10.1, 5.0));
      const jIdx = (idx + 12) % n;
      const js = samples[jIdx];
      const jLat = spec.side * 19.5;
      if (isOffsetClearOfTrack(samples, jIdx, jLat, 14.0)) {
        const jx = js.position.x + js.right.x * jLat;
        const jz = js.position.z + js.right.z * jLat;
        const jy = Math.max(js.position.y - 0.3, terrain.sampleHeight(jx, jz) - 0.15);
        if (!profile.hasWater || jy >= waterY + 0.6) {
          const jGroup = new THREE.Group();
          const jFrame = new THREE.Mesh(jFrameGeo, gantryMat);
          jFrame.castShadow = !device.isMobileOrTablet;
          const jScreen = new THREE.Mesh(jScreenGeo, jScreenMat);
          jScreen.position.set(0, 7.6, 0.34);
          jGroup.add(jFrame, jScreen);
          jGroup.position.set(jx, jy, jz);
          jGroup.rotation.y = Math.atan2(-js.tangent.x, -js.tangent.z) + (spec.side < 0 ? 0.36 : -0.36);
          group.add(jGroup);
        }
      }
    }
  }

  // ── 6. Curved Sweeping Silver Tubular Light Poles + Vertical Blue/Orange Banners ─
  pool.resetMatrixScratch('floodPoles');
  pool.resetMatrixScratch('floodLamps');
  pool.resetMatrixScratch('poleBannersBlue');
  pool.resetMatrixScratch('poleBannersOrange');
  const poleInterval = Math.max(
    10,
    Math.floor(n / (profile.biome === 'desert' || profile.biome === 'street' ? 60 : 44))
  );

  let poleBannerIdx = 0;
  for (let i = 0; i < n; i += poleInterval) {
    const s = samples[i];
    const side = (i / poleInterval) % 2 === 0 ? 1 : -1;
    const offset = side * (runoffHalfWidth + 1.35);
    if (!isOffsetClearOfTrack(samples, i, offset, trackHalfWidth + 4)) continue;

    const px = s.position.x + s.right.x * offset;
    const pz = s.position.z + s.right.z * offset;
    const py = bridgeMask[i] ? s.position.y - 0.15 : Math.max(s.position.y - 0.2, terrain.sampleHeight(px, pz) - 0.12);
    const yaw = Math.atan2(-s.right.x * side, -s.right.z * side);

    pushDummy('floodPoles', px, py, pz, yaw);
    pushDummy('floodLamps', px - s.right.x * side * 2.65, py + 10.75, pz - s.right.z * side * 2.65, yaw);

    if (!bridgeMask[i]) {
      pushDummy(
        poleBannerIdx % 2 === 0 ? 'poleBannersBlue' : 'poleBannersOrange',
        px - s.right.x * side * 0.78,
        py + 6.3,
        pz - s.right.z * side * 0.78,
        yaw
      );
      poleBannerIdx++;
    }
  }

  const { mastGeo, housingGeo, lampGeo, poleBannerGeo } = buildFloodlightGeometries(pool);
  if (pool.getMatrixScratch('floodPoles').count > 0) {
    const mastMat = pool.getMaterial(
      'prop:floodMastMat',
      () => new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.78, roughness: 0.26, envMapIntensity: 1.38 })
    );
    const housingMat = pool.getMaterial(
      'prop:floodHousingMat',
      () => new THREE.MeshStandardMaterial({ color: 0xcbd5e1, metalness: 0.74, roughness: 0.26, envMapIntensity: 1.4 })
    );
    addInstancedGroup('im:floodPoles', mastGeo, mastMat, 'floodPoles');
    addInstancedGroup('im:floodHousings', housingGeo, housingMat, 'floodLamps');
    addInstancedGroup('im:floodLamps', lampGeo, floodlightLampMaterial, 'floodLamps');
  }

  for (const [imKey, matKey, mapTex, scratchKey, tag] of [
    ['im:poleBannersBlue', 'prop:poleBannerBlueMat', textures.bannerVerticalBlueMap, 'poleBannersBlue', 'blue'],
    ['im:poleBannersOrange', 'prop:poleBannerOrangeMat', textures.bannerVerticalOrangeMap, 'poleBannersOrange', 'orange'],
  ] as const) {
    const bannerMatSpec = pool.getMaterial(matKey, () =>
      attachClothWaveShader(
        new THREE.MeshStandardMaterial({ map: mapTex, roughness: 0.55, metalness: 0.08 }),
        windTimeUniform,
        'pole',
        tag
      )
    );
    addInstancedGroup(imKey, poleBannerGeo, bannerMatSpec, scratchKey);
  }

  // ── 7. Sculpted Rock Outcrops Along Cuttings & Ridges ───────────────────────
  const { shrubGeo, grassTuftGeo, rockGeo } = buildShrubAndGrassGeometries(pool);
  if (profile.biome === 'alpine' || profile.biome === 'desert' || profile.customTheme === 'canyon') {
    pool.resetMatrixScratch('rockCliffs');
    const rockStep = Math.max(6, Math.floor(n / (device.isMobileOrTablet ? 36 : 64)));
    for (let i = 0; i < n; i += rockStep) {
      if (bridgeMask[i]) continue;
      const s = samples[i];
      const side = (i & 1) === 0 ? 1 : -1;
      const rDist = 28 + detRng(i * 1.7 + 3) * 95;
      const rx = s.position.x + s.right.x * side * rDist;
      const rz = s.position.z + s.right.z * side * rDist;
      if (Math.hypot(rx - sf.position.x, rz - sf.position.z) < 62) continue;
      if (terrain.sampleTrackDistance(rx, rz) < 23) continue;

      const gy = terrain.sampleHeight(rx, rz);
      if (profile.hasWater && gy < waterY + 0.6) continue;

      const sx = 3.5 + detRng(i + 17) * 7.5;
      const sy = 2.8 + detRng(i + 31) * 8.5;
      const sz = 3.5 + detRng(i + 43) * 7.5;
      pushDummy('rockCliffs', rx, gy - sy * 0.28, rz, detRng(i + 13) * Math.PI * 2, sx, sy, sz);
    }
    if (pool.getMatrixScratch('rockCliffs').count > 0) {
      const rockMat = pool.getMaterial(
        'prop:rockClusterMat',
        () => new THREE.MeshStandardMaterial({ color: profile.cRock, vertexColors: true, roughness: 0.92, flatShading: true })
      );
      rockMat.color.set(profile.cRock);
      addInstancedGroup('im:rockCliffs', rockGeo, rockMat, 'rockCliffs');
    }
  }

  // ── 8. Organic Grove-Distributed Multi-Species Foliage ──────────────────────
  const SAVANNA_ACACIA_IDS = new Set([
    'lc-rise',
    'es-1991',
    'hu-1986',
    'us-2012',
    'es-valencia',
    'mx-1962',
    'bh-2002',
    'ae-2009',
  ]);
  const useAcacia = SAVANNA_ACACIA_IDS.has(track.circuit.id);
  interface TreeSpot {
    x: number;
    y: number;
    z: number;
    scale: number;
    yaw: number;
    tiltX: number;
    tiltZ: number;
    kind: 'pine' | 'broadleaf' | 'palm' | 'acacia';
  }
  const treeSpots: TreeSpot[] = [];
  const shrubSpots: { x: number; y: number; z: number; scale: number; yaw: number }[] = [];
  const grassSpots: { x: number; y: number; z: number; scale: number; yaw: number }[] = [];

  const isMonzaPark = track.circuit.id === 'it-1922';
  const groveCount = isMonzaPark
    ? device.isMobileOrTablet
      ? 64
      : 115
    : profile.biome === 'desert'
      ? device.isMobileOrTablet
        ? 24
        : 40
      : profile.biome === 'street'
        ? device.isMobileOrTablet
          ? 22
          : 38
        : device.isMobileOrTablet
          ? 44
          : 80;

  const treesPerGrove = isMonzaPark
    ? device.isMobileOrTablet
      ? 7
      : 11
    : profile.biome === 'desert'
      ? device.isMobileOrTablet
        ? 2
        : 3
      : profile.biome === 'street'
        ? device.isMobileOrTablet
          ? 3
          : 4
        : device.isMobileOrTablet
          ? 5
          : 8;

  const pickTreeKind = (seedA: number, seedB: number, ty: number): TreeSpot['kind'] | null => {
    const rKind = detRng(seedA * 31 + seedB * 17);
    if (useAcacia) {
      if (profile.biome === 'desert') return rKind > 0.55 ? 'palm' : 'acacia';
      return rKind < 0.78 ? 'acacia' : 'broadleaf';
    }
    if (profile.hasPalms && (profile.biome === 'desert' || rKind > 0.62)) return 'palm';
    if (profile.hasPines && (!profile.hasBroadleaf || ty > treeLineY - 45 || rKind < 0.56)) return 'pine';
    if (profile.hasBroadleaf) return 'broadleaf';
    return profile.hasPines ? 'pine' : null;
  };

  // Trackside Perimeter Corridor Woodlands framing corners & straights closely behind barriers
  if (profile.biome !== 'street' && profile.biome !== 'desert') {
    const periDensity = isMonzaPark
      ? device.isMobileOrTablet
        ? 64
        : 128
      : device.isMobileOrTablet
        ? 48
        : 95;
    const periStep = Math.max(2, Math.floor(n / periDensity));
    const minPeriLat = isMonzaPark ? 16.4 : 19.2;
    const minPeriTrackDist = isMonzaPark ? 15.8 : 17.8;
    for (let i = 0; i < n; i += periStep) {
      if (bridgeMask[i]) continue;
      const s = samples[i];
      for (const side of [-1, 1] as const) {
        if (!isMonzaPark && Math.abs(s.curvature) < 0.003 && detRng(i * 17 + side * 7) < 0.42) continue;
        if (isMonzaPark && Math.abs(s.curvature) < 0.002 && detRng(i * 17 + side * 7) < 0.16) continue;
        const pLat = side * (minPeriLat + detRng(i * 23 + side * 13) * (isMonzaPark ? 20.5 : 16.5));
        const tx = s.position.x + s.right.x * pLat;
        const tz = s.position.z + s.right.z * pLat;
        if (Math.hypot(tx - sf.position.x, tz - sf.position.z) < (isMonzaPark ? 56 : 48)) continue;
        if (terrain.sampleTrackDistance(tx, tz) < minPeriTrackDist) continue;
        const ty = terrain.sampleHeight(tx, tz);
        if ((profile.hasWater && ty < waterY + 0.7) || ty > treeLineY) continue;
        const dyX = terrain.sampleHeight(tx + 2.5, tz) - terrain.sampleHeight(tx - 2.5, tz);
        const dyZ = terrain.sampleHeight(tx, tz + 2.5) - terrain.sampleHeight(tx, tz - 2.5);
        if (Math.hypot(dyX, dyZ) / 5 > 0.68) continue;
        const kind = pickTreeKind(i + side * 5, 3, ty);
        if (!kind) continue;
        const baseScale = (isMonzaPark ? 0.88 : 0.76) + detRng(i * 29 + side * 11) * (isMonzaPark ? 0.68 : 0.56);
        treeSpots.push({
          x: tx,
          y: ty - 0.14,
          z: tz,
          scale: kind === 'acacia' ? baseScale * 1.15 : baseScale,
          yaw: detRng(i * 37 + side * 19) * Math.PI * 2,
          tiltX: (detRng(i * 43 + side) - 0.5) * 0.07,
          tiltZ: (detRng(i * 59 + side) - 0.5) * 0.07,
          kind,
        });
      }
    }
  }

  const groveStep = Math.max(2, Math.floor(n / groveCount));
  for (let i = 0; i < n; i += groveStep) {
    if (bridgeMask[i]) continue;
    const s = samples[i];
    const side = (Math.floor(i / groveStep) % 2 === 0 ? 1 : -1) * (detRng(i + 5) > 0.2 ? 1 : -1);
    const centerDist = 26 + detRng(i + 11) * 112;
    const gx = s.position.x + s.right.x * side * centerDist;
    const gz = s.position.z + s.right.z * side * centerDist;

    for (let k = 0; k < treesPerGrove; k++) {
      const ang = detRng(i * 13 + k * 7) * Math.PI * 2;
      const rad = detRng(i * 19 + k * 11) * 29;
      const tx = gx + Math.cos(ang) * rad;
      const tz = gz + Math.sin(ang) * rad;

      if (Math.hypot(tx - sf.position.x, tz - sf.position.z) < 64) continue;
      if (terrain.sampleTrackDistance(tx, tz) < 20.5) continue;

      const ty = terrain.sampleHeight(tx, tz);
      if (profile.hasWater && ty < waterY + 0.7) continue;
      if (ty > treeLineY) continue;

      const dyX = terrain.sampleHeight(tx + 3, tz) - terrain.sampleHeight(tx - 3, tz);
      const dyZ = terrain.sampleHeight(tx, tz + 3) - terrain.sampleHeight(tx, tz - 3);
      const slopeApprox = Math.hypot(dyX, dyZ) / 6;
      if (slopeApprox > 0.62) continue;

      const kind = pickTreeKind(i, k, ty);
      if (!kind) continue;

      const baseScale = 0.78 + detRng(i * 23 + k * 29) * 0.64;
      treeSpots.push({
        x: tx,
        y: ty - 0.16,
        z: tz,
        scale: kind === 'acacia' ? baseScale * 1.18 : baseScale,
        yaw: detRng(i * 41 + k * 3) * Math.PI * 2,
        tiltX: (detRng(i * 47 + k) - 0.5) * 0.08,
        tiltZ: (detRng(i * 53 + k) - 0.5) * 0.08,
        kind,
      });

      if (k % 2 === 0 && (profile.biome !== 'desert' || detRng(i + k * 43) > 0.42)) {
        const sx = tx + (detRng(i + k * 61) - 0.5) * 9;
        const sz = tz + (detRng(i + k * 67) - 0.5) * 9;
        if (terrain.sampleTrackDistance(sx, sz) > 16.5) {
          const sy = terrain.sampleHeight(sx, sz);
          if (!profile.hasWater || sy >= waterY + 0.4) {
            shrubSpots.push({
              x: sx,
              y: sy - 0.1,
              z: sz,
              scale: (profile.biome === 'desert' ? 0.52 : 0.65) + detRng(i + k * 71) * 0.68,
              yaw: detRng(i + k * 79) * Math.PI * 2,
            });
          }
        }
      }
    }
  }

  if (profile.biome === 'desert') {
    const scrubTotal = device.isMobileOrTablet ? 40 : 85;
    const sStep = Math.max(2, Math.floor(n / scrubTotal));
    for (let i = 0; i < n; i += sStep) {
      if (bridgeMask[i]) continue;
      const s = samples[i];
      const side = (i & 1) === 0 ? 1 : -1;
      const dist = runoffHalfWidth + 6.5 + detRng(i * 4.3) * 32;
      const sx = s.position.x + s.right.x * side * dist;
      const sz = s.position.z + s.right.z * side * dist;
      if (Math.hypot(sx - sf.position.x, sz - sf.position.z) < 55) continue;
      if (terrain.sampleTrackDistance(sx, sz) < runoffHalfWidth + 4.5) continue;
      const sy = terrain.sampleHeight(sx, sz);
      if (profile.hasWater && sy < waterY + 0.5) continue;
      shrubSpots.push({
        x: sx,
        y: sy - 0.1,
        z: sz,
        scale: 0.48 + detRng(i * 8.1) * 0.55,
        yaw: detRng(i * 12.7) * Math.PI * 2,
      });
    }
  }



  if (
    design.venueType !== 'street_circuit' &&
    profile.biome !== 'desert' &&
    profile.customTheme !== 'glacier' &&
    profile.customTheme !== 'caldera'
  ) {
    const tuftTotal = device.isMobileOrTablet ? 210 : 540;
    const tStep = Math.max(1, Math.floor(n / tuftTotal));
    for (let i = 0; i < n; i += tStep) {
      if (bridgeMask[i]) continue;
      const s = samples[i];
      const side = (i & 1) === 0 ? 1 : -1;
      const dist = runoffHalfWidth + 2.0 + detRng(i * 7.7) * 16.5;
      const gx = s.position.x + s.right.x * side * dist;
      const gz = s.position.z + s.right.z * side * dist;
      if (terrain.sampleTrackDistance(gx, gz) < runoffHalfWidth + 1.35) continue;
      const gy = terrain.sampleHeight(gx, gz);
      if (profile.hasWater && gy < waterY + 0.3) continue;
      grassSpots.push({
        x: gx,
        y: gy - 0.06,
        z: gz,
        scale: 0.72 + detRng(i * 9.3) * 0.68,
        yaw: detRng(i * 11.1) * Math.PI * 2,
      });
      // Natural botanical twin/trio clump satellite around verge anchors (desktop only)
      if (!device.isMobileOrTablet && detRng(i * 13.9) > 0.44) {
        const satAng = detRng(i * 23.1) * Math.PI * 2;
        const satR = 0.65 + detRng(i * 29.7) * 1.15;
        const sx = gx + Math.cos(satAng) * satR;
        const sz = gz + Math.sin(satAng) * satR;
        if (terrain.sampleTrackDistance(sx, sz) >= runoffHalfWidth + 1.25) {
          const sy = terrain.sampleHeight(sx, sz);
          if (!profile.hasWater || sy >= waterY + 0.3) {
            grassSpots.push({
              x: sx,
              y: sy - 0.06,
              z: sz,
              scale: 0.56 + detRng(i * 31.3) * 0.48,
              yaw: detRng(i * 37.9) * Math.PI * 2,
            });
          }
        }
      }
    }
  }

  const fCol = new THREE.Color();

  const marshalSignMatRef = pool.getMaterial(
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

  // ── Spatial Cell Partitioning & 3-Tier LODs ─────────────────────────────────
  const CELL_SIZE = 220;
  interface FoliageCellBucket {
    cx: number;
    cz: number;
    nearGroup: THREE.Group;
    midGroup: THREE.Group;
    farGroup: THREE.Group;
    state: 'near' | 'mid' | 'far' | 'hidden';
    pines: TreeSpot[];
    broadleaf: TreeSpot[];
    palms: TreeSpot[];
    acacia: TreeSpot[];
    shrubs: { x: number; y: number; z: number; scale: number; yaw: number }[];
  }
  const cellMap = new Map<string, FoliageCellBucket>();
  const ensureCell = (wx: number, wz: number): FoliageCellBucket => {
    const gx = Math.floor(wx / CELL_SIZE);
    const gz = Math.floor(wz / CELL_SIZE);
    const key = `${gx}:${gz}`;
    let cell = cellMap.get(key);
    if (!cell) {
      cell = {
        cx: (gx + 0.5) * CELL_SIZE,
        cz: (gz + 0.5) * CELL_SIZE,
        nearGroup: new THREE.Group(),
        midGroup: new THREE.Group(),
        farGroup: new THREE.Group(),
        state: 'near',
        pines: [],
        broadleaf: [],
        palms: [],
        acacia: [],
        shrubs: [],
      };
      cell.midGroup.visible = false;
      cell.farGroup.visible = false;
      group.add(cell.nearGroup, cell.midGroup, cell.farGroup);
      cellMap.set(key, cell);
    }
    return cell;
  };

  for (let i = 0; i < treeSpots.length; i++) {
    const tp = treeSpots[i];
    const cell = ensureCell(tp.x, tp.z);
    if (tp.kind === 'pine') cell.pines.push(tp);
    else if (tp.kind === 'broadleaf') cell.broadleaf.push(tp);
    else if (tp.kind === 'acacia') cell.acacia.push(tp);
    else cell.palms.push(tp);
  }
  for (let i = 0; i < shrubSpots.length; i++) {
    const sp = shrubSpots[i];
    ensureCell(sp.x, sp.z).shrubs.push(sp);
  }

  const pineGeos = buildPineGeometries(pool);
  const broadleafGeos = buildBroadleafGeometries(pool);
  const palmGeos = buildPalmGeometries(pool);
  const midFarGeos = buildMidTreeGeometries(pool);
  const acaciaGeos = useAcacia ? buildAcaciaGeometries(pool) : null;

  const pineTrunkMat = pool.getMaterial('foliage:pineTrunkMat', () => {
    const opts: THREE.MeshStandardMaterialParameters = {
      map: textures.barkMap,
      vertexColors: true,
      roughness: 0.92,
    };
    if (textures.barkNormalMap) {
      opts.normalMap = textures.barkNormalMap;
      opts.normalScale = new THREE.Vector2(0.75, 0.75);
    }
    return new THREE.MeshStandardMaterial(opts);
  });
  const foliageAtmo = {
    sunDir: pool.shaderSunDirUniform,
    sunColor: pool.shaderSunColorUniform,
    nightFactor: pool.shaderNightUniform,
  };
  const pineCanopyMat = pool.getMaterial('foliage:pineCanopyMat', () =>
    attachWindSwayShader(
      new THREE.MeshStandardMaterial({
        color: 0xffffff,
        vertexColors: true,
        roughness: 0.8,
        envMapIntensity: 0.92,
      }),
      windTimeUniform,
      0.11,
      'pine',
      foliageAtmo
    )
  );
  const broadleafTrunkMat = pool.getMaterial('foliage:broadleafTrunkMat', () => {
    const opts: THREE.MeshStandardMaterialParameters = {
      map: textures.barkMap,
      vertexColors: true,
      roughness: 0.92,
    };
    if (textures.barkNormalMap) {
      opts.normalMap = textures.barkNormalMap;
      opts.normalScale = new THREE.Vector2(0.82, 0.82);
    }
    return new THREE.MeshStandardMaterial(opts);
  });
  const broadleafCanopyMat = pool.getMaterial('foliage:broadleafCanopyMat', () =>
    attachWindSwayShader(
      new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.86 }),
      windTimeUniform,
      0.13,
      'broad',
      foliageAtmo
    )
  );
  const leafCardMat = pool.getMaterial('foliage:leafCardMat', () =>
    attachWindSwayShader(
      new THREE.MeshStandardMaterial({
        map: textures.leafCardMap,
        alphaTest: 0.42,
        side: THREE.DoubleSide,
        vertexColors: true,
        roughness: 0.78,
        envMapIntensity: 0.9,
      }),
      windTimeUniform,
      0.14,
      'leafcard',
      foliageAtmo
    )
  );
  const palmTrunkMat = pool.getMaterial('foliage:palmTrunkMat', () => {
    const opts: THREE.MeshStandardMaterialParameters = {
      map: textures.barkMap,
      vertexColors: true,
      roughness: 0.9,
    };
    if (textures.barkNormalMap) {
      opts.normalMap = textures.barkNormalMap;
      opts.normalScale = new THREE.Vector2(0.68, 0.68);
    }
    return new THREE.MeshStandardMaterial(opts);
  });
  const palmFrondMat = pool.getMaterial('foliage:palmFrondMat', () =>
    attachWindSwayShader(
      new THREE.MeshStandardMaterial({
        map: textures.palmFrondMap,
        alphaTest: 0.36,
        color: 0xffffff,
        vertexColors: true,
        roughness: 0.74,
        side: THREE.DoubleSide,
      }),
      windTimeUniform,
      0.16,
      'palm',
      foliageAtmo
    )
  );
  const midTreeMat = pool.getMaterial('foliage:midTreeMat', () =>
    attachWindSwayShader(
      new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.88 }),
      windTimeUniform,
      0.08,
      'mid',
      foliageAtmo
    )
  );
  const farImpostorMat = pool.getMaterial(
    'foliage:farLowPolyMat',
    () =>
      new THREE.MeshStandardMaterial({
        color: 0xffffff,
        vertexColors: true,
        roughness: 0.94,
      })
  );
  const shrubMat = pool.getMaterial('foliage:shrubMat', () =>
    attachWindSwayShader(
      new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.88 }),
      windTimeUniform,
      0.06,
      'shrub',
      foliageAtmo
    )
  );

  const registerCellIm = (
    targetGroup: THREE.Group,
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    count: number
  ): THREE.InstancedMesh => {
    const im = new THREE.InstancedMesh(geo, mat, count);
    im.castShadow = false;
    im.receiveShadow = false;
    dedicatedCellMeshes.push(im);
    targetGroup.add(im);
    return im;
  };

  const commitCellIm = (m: THREE.InstancedMesh) => {
    m.instanceMatrix.needsUpdate = true;
    if (m.instanceColor) m.instanceColor.needsUpdate = true;
    m.computeBoundingSphere();
  };

  const populateTreeSpecies = (
    cell: FoliageCellBucket,
    spots: TreeSpot[],
    trunkGeo: THREE.BufferGeometry,
    trunkMat: THREE.Material,
    crownGeo: THREE.BufferGeometry,
    crownMat: THREE.Material,
    cardGeo: THREE.BufferGeometry | null,
    midGeo: THREE.BufferGeometry,
    farGeo: THREE.BufferGeometry,
    receiveShadowCrown: boolean,
    colorFn: (seed: number, crown: THREE.InstancedMesh, cards: THREE.InstancedMesh | null, mid: THREE.InstancedMesh, far: THREE.InstancedMesh, idx: number) => void
  ) => {
    const cnt = spots.length;
    if (cnt === 0) return;
    const trunks = registerCellIm(cell.nearGroup, trunkGeo, trunkMat, cnt);
    const crowns = registerCellIm(cell.nearGroup, crownGeo, crownMat, cnt);
    crowns.receiveShadow = receiveShadowCrown;
    const cards = cardGeo ? registerCellIm(cell.nearGroup, cardGeo, leafCardMat, cnt) : null;
    const mid = registerCellIm(cell.midGroup, midGeo, midTreeMat, cnt);
    const far = registerCellIm(cell.farGroup, farGeo, farImpostorMat, cnt);

    for (let idx = 0; idx < cnt; idx++) {
      const tp = spots[idx];
      colorSeed++;
      dummy.position.set(tp.x, tp.y, tp.z);
      dummy.rotation.set(tp.tiltX, tp.yaw, tp.tiltZ);
      dummy.scale.setScalar(tp.scale);
      dummy.updateMatrix();
      trunks.setMatrixAt(idx, dummy.matrix);
      crowns.setMatrixAt(idx, dummy.matrix);
      cards?.setMatrixAt(idx, dummy.matrix);
      mid.setMatrixAt(idx, dummy.matrix);
      dummy.rotation.set(0, tp.yaw, 0);
      dummy.updateMatrix();
      far.setMatrixAt(idx, dummy.matrix);
      colorFn(colorSeed, crowns, cards, mid, far, idx);
    }
    commitCellIm(trunks);
    commitCellIm(crowns);
    if (cards) commitCellIm(cards);
    commitCellIm(mid);
    commitCellIm(far);
  };

  let colorSeed = 0;
  for (const cell of cellMap.values()) {
    populateTreeSpecies(
      cell,
      cell.pines,
      pineGeos.trunkGeo,
      pineTrunkMat,
      pineGeos.canopyGeo,
      pineCanopyMat,
      pineGeos.cardGeo,
      midFarGeos.pineMidGeo,
      midFarGeos.pineFarGeo,
      !device.isMobilePhone,
      (seed, crowns, cards, mid, far, idx) => {
        const spruceBlue = detRng(seed + 43) > 0.62 ? 0.042 : 0;
        const sunlitOlive = detRng(seed + 29) > 0.65 ? 0.032 : 0;
        fCol.setRGB(
          0.14 + sunlitOlive + detRng(seed + 5) * 0.068,
          0.25 + sunlitOlive * 0.8 + detRng(seed + 19) * 0.125,
          0.12 + spruceBlue + detRng(seed + 9) * 0.062
        );
        crowns.setColorAt(idx, fCol);
        mid.setColorAt(idx, fCol);
        fCol.multiplyScalar(1.24);
        cards?.setColorAt(idx, fCol);
        fCol.multiplyScalar(0.76);
        far.setColorAt(idx, fCol);
      }
    );
    populateTreeSpecies(
      cell,
      cell.broadleaf,
      broadleafGeos.trunkGeo,
      broadleafTrunkMat,
      broadleafGeos.canopyGeo,
      broadleafCanopyMat,
      broadleafGeos.cardGeo,
      midFarGeos.broadleafMidGeo,
      midFarGeos.broadleafFarGeo,
      !device.isMobilePhone,
      (seed, crowns, cards, mid, far, idx) => {
        const isSakura = profile.biome === 'street' && detRng(seed + 41) > 0.72;
        if (isSakura) {
          fCol.setRGB(0.88 + detRng(seed + 7) * 0.1, 0.44 + detRng(seed + 23) * 0.14, 0.62 + detRng(seed + 13) * 0.14);
        } else {
          const isAmber = !profile.hasPalms && detRng(seed + 71) > 0.86;
          const warmShift = isAmber ? 0.16 : detRng(seed + 41) > 0.68 ? 0.07 : 0;
          fCol.setRGB(
            0.14 + warmShift + detRng(seed + 7) * 0.07,
            (isAmber ? 0.20 : 0.23) + detRng(seed + 23) * 0.09,
            0.09 + detRng(seed + 13) * 0.04
          );
        }
        crowns.setColorAt(idx, fCol);
        mid.setColorAt(idx, fCol);
        fCol.multiplyScalar(1.26);
        cards?.setColorAt(idx, fCol);
        fCol.multiplyScalar(0.74);
        far.setColorAt(idx, fCol);
      }
    );
    if (acaciaGeos) {
      populateTreeSpecies(
        cell,
        cell.acacia,
        acaciaGeos.trunkGeo,
        broadleafTrunkMat,
        acaciaGeos.canopyGeo,
        broadleafCanopyMat,
        null,
        acaciaGeos.midGeo,
        acaciaGeos.farGeo,
        !device.isMobilePhone,
        (seed, crowns, _cards, mid, far, idx) => {
          fCol.setRGB(0.17 + detRng(seed + 5) * 0.08, 0.28 + detRng(seed + 19) * 0.09, 0.09 + detRng(seed + 11) * 0.04);
          crowns.setColorAt(idx, fCol);
          mid.setColorAt(idx, fCol);
          fCol.multiplyScalar(0.82);
          far.setColorAt(idx, fCol);
        }
      );
    }
    populateTreeSpecies(
      cell,
      cell.palms,
      palmGeos.trunkGeo,
      palmTrunkMat,
      palmGeos.frondGeo,
      palmFrondMat,
      null,
      midFarGeos.palmMidGeo,
      midFarGeos.palmFarGeo,
      false,
      (seed, crowns, _cards, mid, far, idx) => {
        fCol.setRGB(0.85 + detRng(seed + 3) * 0.2, 0.9 + detRng(seed + 11) * 0.15, 0.8 + detRng(seed + 17) * 0.15);
        crowns.setColorAt(idx, fCol);
        mid.setColorAt(idx, fCol);
        far.setColorAt(idx, fCol);
      }
    );

    if (cell.shrubs.length > 0) {
      const shrubs = registerCellIm(cell.nearGroup, shrubGeo, shrubMat, cell.shrubs.length);
      const isDes = profile.biome === 'desert';
      cell.shrubs.forEach((sp, idx) => {
        colorSeed++;
        dummy.position.set(sp.x, sp.y, sp.z);
        dummy.rotation.set(0, sp.yaw, 0);
        dummy.scale.setScalar(sp.scale);
        dummy.updateMatrix();
        shrubs.setMatrixAt(idx, dummy.matrix);
        fCol.setRGB(
          (isDes ? 0.34 : 0.14) + detRng(colorSeed + 13) * (isDes ? 0.1 : 0.07),
          (isDes ? 0.31 : 0.25) + detRng(colorSeed + 29) * 0.09,
          (isDes ? 0.19 : 0.11) + detRng(colorSeed + 37) * 0.05
        );
        shrubs.setColorAt(idx, fCol);
      });
      commitCellIm(shrubs);
    }
  }

  if (grassSpots.length > 0) {
    const grassMat = pool.getMaterial('foliage:grassTuftMat', () =>
      attachWindSwayShader(
        new THREE.MeshStandardMaterial({
          color: 0xffffff,
          vertexColors: true,
          roughness: 0.86,
          side: THREE.DoubleSide,
        }),
        windTimeUniform,
        0.09,
        'grass',
        foliageAtmo
      )
    );
    const biomeTuftCol = new THREE.Color(profile.cMid);
    const tufts = pool.acquireInstancedMesh('im:grassTufts', grassTuftGeo, grassMat, grassSpots.length, true);
    grassSpots.forEach((gp, idx) => {
      dummy.position.set(gp.x, gp.y, gp.z);
      dummy.rotation.set(0, gp.yaw, 0);
      dummy.scale.setScalar(gp.scale);
      dummy.updateMatrix();
      tufts.setMatrixAt(idx, dummy.matrix);
      fCol.setRGB(
        0.62 + detRng(idx + 7) * 0.24,
        0.68 + detRng(idx + 19) * 0.20,
        0.54 + detRng(idx + 31) * 0.18
      );
      fCol.lerp(biomeTuftCol, 0.26);
      tufts.setColorAt(idx, fCol);
    });
    tufts.instanceMatrix.needsUpdate = true;
    if (tufts.instanceColor) tufts.instanceColor.needsUpdate = true;
    tufts.computeBoundingSphere();
    group.add(tufts);
  }

  const lodMult = device.isMobileOrTablet ? 0.72 : 1.0;
  const nearMaxSq = (120 * lodMult) * (120 * lodMult);
  const nearMinSq = (100 * lodMult) * (100 * lodMult);
  const midMaxSq = (360 * lodMult) * (360 * lodMult);
  const midMinSq = (325 * lodMult) * (325 * lodMult);
  const farMaxSq = (1350 * lodMult) * (1350 * lodMult);
  const farMinSq = (1260 * lodMult) * (1260 * lodMult);
  const cellsList = Array.from(cellMap.values());

  const updateLod = (timeSec: number, cameraPos?: THREE.Vector3) => {
    windTimeUniform.value = timeSec;
    if (!cameraPos) return;
    const camX = cameraPos.x;
    const camZ = cameraPos.z;
    for (let i = 0; i < cellsList.length; i++) {
      const cell = cellsList[i];
      const dx = cell.cx - camX;
      const dz = cell.cz - camZ;
      const dSq = dx * dx + dz * dz;

      let nextState = cell.state;
      if (cell.state === 'near') {
        if (dSq > farMaxSq) nextState = 'hidden';
        else if (dSq > midMaxSq) nextState = 'far';
        else if (dSq > nearMaxSq) nextState = 'mid';
      } else if (cell.state === 'mid') {
        if (dSq < nearMinSq) nextState = 'near';
        else if (dSq > farMaxSq) nextState = 'hidden';
        else if (dSq > midMaxSq) nextState = 'far';
      } else if (cell.state === 'far') {
        if (dSq < nearMinSq) nextState = 'near';
        else if (dSq < midMinSq) nextState = 'mid';
        else if (dSq > farMaxSq) nextState = 'hidden';
      } else {
        if (dSq < nearMinSq) nextState = 'near';
        else if (dSq < midMinSq) nextState = 'mid';
        else if (dSq < farMinSq) nextState = 'far';
      }

      if (nextState !== cell.state) {
        cell.state = nextState;
        cell.nearGroup.visible = nextState === 'near';
        cell.midGroup.visible = nextState === 'mid';
        cell.farGroup.visible = nextState === 'far';
      }
    }
  };

  updateLod(0, sf.position);

  return {
    group,
    updateLod,
    updateSignals: (marshalHex: number, marshalEmissive: number, drsHex: number, drsEmissive: number) => {
      marshalSignMatRef.emissive.setHex(marshalHex);
      marshalSignMatRef.emissiveIntensity = marshalEmissive;
      gantryAccentMat.emissive.setHex(drsHex);
      gantryAccentMat.emissiveIntensity = drsEmissive;
    },
    dispose: () => {
      for (let i = 0; i < dedicatedCellMeshes.length; i++) {
        dedicatedCellMeshes[i].dispose();
      }
      dedicatedCellMeshes.length = 0;
    },
  };
}
