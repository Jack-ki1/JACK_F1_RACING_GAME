import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { TrackDesignData } from '../../track/TrackDesign';
import { TrackData } from '../../types/racing';
import { ProceduralTexturePack } from '../proceduralTextures';
import { TerrainSystemHandle, VenueProfile } from '../terrainBuilder';
import { TrackAssetPool } from '../trackAssetPool';
import { safeLateralOffset } from '../track/ribbonGeometry';

export interface AlpineShowcaseParams {
  track: TrackData;
  design: TrackDesignData;
  profile: VenueProfile;
  textures: ProceduralTexturePack;
  terrain: TerrainSystemHandle;
  pool: TrackAssetPool;
  leftFenceMask: boolean[];
  rightFenceMask: boolean[];
  isOffsetClearOfTrack: (
    samples: TrackData['samples'],
    idx: number,
    offset: number,
    minDist: number
  ) => boolean;
  deviceIsMobile: boolean;
  group: THREE.Group;
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T;
  trackMat: <T extends THREE.Material>(m: T) => T;
}

function buildCatchFenceMeshGeometry(
  samples: TrackData['samples'],
  lateralOffsetFn: (i: number) => number,
  mask: boolean[],
  side: -1 | 1,
  yBottom: number,
  yBend: number,
  yTop: number,
  overhangInward: number,
  segTileMeters: number
): THREE.BufferGeometry | null {
  const n = samples.length;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  // Build cumulative arc length for clean non-stretched diamond mesh tiling
  const arcU = new Float32Array(n + 1);
  for (let i = 1; i <= n; i++) {
    const a = samples[(i - 1) % n].position;
    const b = samples[i % n].position;
    arcU[i] = arcU[i - 1] + a.distanceTo(b) / segTileMeters;
  }

  let vertCursor = 0;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    if (!mask[i] || !mask[j]) continue;

    const s0 = samples[i];
    const s1 = samples[j];
    const off0 = safeLateralOffset(lateralOffsetFn(i), s0.curvature, 3.0);
    const off1 = safeLateralOffset(lateralOffsetFn(j), s1.curvature, 3.0);
    // Inward toward track center
    const in0 = off0 - side * overhangInward;
    const in1 = off1 - side * overhangInward;

    const u0 = arcU[i];
    const u1 = arcU[i + 1];

    // 3 rows per sample: bottom (yBottom), bend (yBend), top inward overhang (yTop)
    const bx0 = s0.position.x + s0.right.x * off0;
    const bz0 = s0.position.z + s0.right.z * off0;
    const bx1 = s1.position.x + s1.right.x * off1;
    const bz1 = s1.position.z + s1.right.z * off1;

    const tx0 = s0.position.x + s0.right.x * in0;
    const tz0 = s0.position.z + s0.right.z * in0;
    const tx1 = s1.position.x + s1.right.x * in1;
    const tz1 = s1.position.z + s1.right.z * in1;

    // Lower vertical panel
    positions.push(
      bx0, s0.position.y + yBottom, bz0,
      bx1, s1.position.y + yBottom, bz1,
      bx0, s0.position.y + yBend, bz0,
      bx1, s1.position.y + yBend, bz1
    );
    uvs.push(u0, 0.0, u1, 0.0, u0, 0.82, u1, 0.82);
    indices.push(
      vertCursor, vertCursor + 1, vertCursor + 2,
      vertCursor + 2, vertCursor + 1, vertCursor + 3
    );
    vertCursor += 4;

    // Upper inward-angled debris overhang panel
    positions.push(
      bx0, s0.position.y + yBend, bz0,
      bx1, s1.position.y + yBend, bz1,
      tx0, s0.position.y + yTop, tz0,
      tx1, s1.position.y + yTop, tz1
    );
    uvs.push(u0, 0.82, u1, 0.82, u0, 1.0, u1, 1.0);
    indices.push(
      vertCursor, vertCursor + 1, vertCursor + 2,
      vertCursor + 2, vertCursor + 1, vertCursor + 3
    );
    vertCursor += 4;
  }

  if (vertCursor === 0) return null;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function buildCatchFenceTopRailGeometry(
  samples: TrackData['samples'],
  lateralOffsetFn: (i: number) => number,
  mask: boolean[],
  side: -1 | 1,
  yTop: number,
  overhangInward: number
): THREE.BufferGeometry | null {
  const n = samples.length;
  const positions: number[] = [];
  const indices: number[] = [];
  let cursor = 0;
  const r = 0.048;

  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    if (!mask[i] || !mask[j]) continue;
    const s0 = samples[i];
    const s1 = samples[j];
    const off0 = safeLateralOffset(lateralOffsetFn(i), s0.curvature, 3.0) - side * overhangInward;
    const off1 = safeLateralOffset(lateralOffsetFn(j), s1.curvature, 3.0) - side * overhangInward;

    const p0x = s0.position.x + s0.right.x * off0;
    const p0y = s0.position.y + yTop;
    const p0z = s0.position.z + s0.right.z * off0;
    const p1x = s1.position.x + s1.right.x * off1;
    const p1y = s1.position.y + yTop;
    const p1z = s1.position.z + s1.right.z * off1;

    // Cross-facing thin horizontal beam
    positions.push(
      p0x - s0.right.x * r, p0y + r, p0z - s0.right.z * r,
      p1x - s1.right.x * r, p1y + r, p1z - s1.right.z * r,
      p0x + s0.right.x * r, p0y + r, p0z + s0.right.z * r,
      p1x + s1.right.x * r, p1y + r, p1z + s1.right.z * r,
      p0x - s0.right.x * r, p0y - r, p0z - s0.right.z * r,
      p1x - s1.right.x * r, p1y - r, p1z - s1.right.z * r
    );
    indices.push(
      cursor, cursor + 1, cursor + 2,
      cursor + 2, cursor + 1, cursor + 3,
      cursor + 4, cursor + 1, cursor,
      cursor + 4, cursor + 5, cursor + 1
    );
    cursor += 6;
  }

  if (cursor === 0) return null;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function buildFencePostGeometry(yBottom: number, yBend: number, yTop: number, overhangInward: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const h = yBend - yBottom;
  const upright = new THREE.BoxGeometry(0.11, h, 0.14);
  upright.translate(0, yBottom + h * 0.5, 0);
  parts.push(upright);

  // Diagonal angled overhang arm facing +X (inward toward track)
  const dx = overhangInward;
  const dy = yTop - yBend;
  const armLen = Math.hypot(dx, dy);
  const arm = new THREE.BoxGeometry(0.085, armLen, 0.11);
  arm.rotateZ(-Math.atan2(dx, dy));
  arm.translate(dx * 0.5, yBend + dy * 0.5, 0);
  parts.push(arm);

  // Base flange collar seated cleanly on top of barrier
  const collar = new THREE.BoxGeometry(0.24, 0.16, 0.24);
  collar.translate(0, yBottom + 0.06, 0);
  parts.push(collar);

  const merged = mergeGeometries(parts.map((p) => (p.index ? p.toNonIndexed() : p)));
  for (const p of parts) p.dispose();
  merged.computeVertexNormals();
  return merged;
}

function buildHospitalityTentGroup(
  pool: TrackAssetPool,
  fabricMat: THREE.Material,
  frameMat: THREE.Material,
  floorMat: THREE.Material,
  glowMat: THREE.Material
): THREE.Group {
  const g = new THREE.Group();
  const baseGeo = pool.getGeometry('alpine:tentFloor', () => new THREE.BoxGeometry(8.6, 0.7, 8.6));
  const base = new THREE.Mesh(baseGeo, floorMat);
  base.position.y = -0.15;
  base.receiveShadow = true;

  const legGeo = pool.getGeometry('alpine:tentLegs', () => {
    const legs: THREE.BufferGeometry[] = [];
    for (const sx of [-3.9, 3.9]) {
      for (const sz of [-3.9, 3.9]) {
        const leg = new THREE.BoxGeometry(0.14, 3.1, 0.14);
        leg.translate(sx, 1.55, sz);
        legs.push(leg);
      }
    }
    const merged = mergeGeometries(legs);
    for (const l of legs) l.dispose();
    return merged;
  });
  const legsMesh = new THREE.Mesh(legGeo, frameMat);
  legsMesh.castShadow = true;

  // Peaked 4-sided white pagoda canopy + crisp fascia valance
  const roofGeo = pool.getGeometry('alpine:tentCanopy', () => {
    const cone = new THREE.ConeGeometry(6.15, 2.55, 4);
    cone.rotateY(Math.PI / 4);
    cone.translate(0, 4.32, 0);
    const valance = new THREE.BoxGeometry(8.45, 0.42, 8.45);
    valance.translate(0, 3.05, 0);
    const finial = new THREE.CylinderGeometry(0.05, 0.08, 0.55, 6);
    finial.translate(0, 5.75, 0);
    const merged = mergeGeometries([cone, valance, finial].map((p) => (p.index ? p.toNonIndexed() : p)));
    cone.dispose();
    valance.dispose();
    finial.dispose();
    merged.computeVertexNormals();
    return merged;
  });
  const roof = new THREE.Mesh(roofGeo, fabricMat);
  roof.castShadow = true;
  roof.receiveShadow = true;

  const lightStripGeo = pool.getGeometry('alpine:tentInnerGlow', () => new THREE.BoxGeometry(6.2, 0.12, 6.2));
  const lightStrip = new THREE.Mesh(lightStripGeo, glowMat);
  lightStrip.position.y = 2.75;

  g.add(base, legsMesh, roof, lightStrip);
  return g;
}

function buildVipGlassPavilionGroup(
  pool: TrackAssetPool,
  concreteMat: THREE.Material,
  steelMat: THREE.Material,
  glassMat: THREE.Material,
  interiorGlowMat: THREE.Material
): THREE.Group {
  const g = new THREE.Group();
  const len = 28;
  const depth = 12;

  // Grounded plinth sunken deeply to handle alpine hillside slopes with zero floating gap
  const plinthGeo = pool.getGeometry('alpine:vipPlinth', () => new THREE.BoxGeometry(depth + 2.4, 3.0, len + 2.6));
  const plinth = new THREE.Mesh(plinthGeo, concreteMat);
  plinth.position.y = -1.1;
  plinth.receiveShadow = true;

  // Cantilevered brushed-steel floor slabs + overhang roof canopy
  const slabsGeo = pool.getGeometry('alpine:vipSlabs', () => {
    const parts: THREE.BufferGeometry[] = [];
    for (const y of [0.42, 4.15, 7.85, 11.45]) {
      const overhang = y > 10 ? 1.8 : 0.7;
      const slab = new THREE.BoxGeometry(depth + overhang * 2, y > 10 ? 0.62 : 0.44, len + overhang * 2);
      slab.translate(0, y, 0);
      parts.push(slab);
    }
    // Corner stair tower core
    const core = new THREE.BoxGeometry(5.2, 11.8, 5.4);
    core.translate(depth * 0.25, 5.9, -len * 0.34);
    parts.push(core);
    // Vertical steel glazing mullions
    for (let z = -len * 0.46; z <= len * 0.46; z += 4.2) {
      for (const sx of [-depth * 0.49, depth * 0.49]) {
        const mul = new THREE.BoxGeometry(0.18, 10.9, 0.18);
        mul.translate(sx, 5.9, z);
        parts.push(mul);
      }
    }
    // Roof terrace safety parapet rails
    const railL = new THREE.BoxGeometry(0.14, 1.0, len + 2.4);
    railL.translate(-(depth * 0.5 + 1.15), 12.25, 0);
    const railR = new THREE.BoxGeometry(0.14, 1.0, len + 2.4);
    railR.translate(depth * 0.5 + 1.15, 12.25, 0);
    parts.push(railL, railR);

    const merged = mergeGeometries(parts.map((p) => (p.index ? p.toNonIndexed() : p)));
    for (const p of parts) p.dispose();
    merged.computeVertexNormals();
    return merged;
  });
  const slabs = new THREE.Mesh(slabsGeo, steelMat);
  slabs.castShadow = true;
  slabs.receiveShadow = true;

  // Panoramic dark tinted sky-reflecting curtain wall glass
  const glassGeo = pool.getGeometry('alpine:vipGlass', () => {
    const box = new THREE.BoxGeometry(depth - 0.15, 10.7, len - 0.2);
    box.translate(0, 5.9, 0);
    return box;
  });
  const glass = new THREE.Mesh(glassGeo, glassMat);

  // Subtle warm interior lounge bands behind dark reflective glazing
  const coreGeo = pool.getGeometry('alpine:vipCoreGlow', () => {
    const parts: THREE.BufferGeometry[] = [];
    for (const y of [2.15, 5.9, 9.55]) {
      const band = new THREE.BoxGeometry(depth - 1.5, 1.35, len - 2.6);
      band.translate(0, y, 0);
      parts.push(band);
    }
    const merged = mergeGeometries(parts);
    for (const p of parts) p.dispose();
    return merged;
  });
  const coreGlow = new THREE.Mesh(coreGeo, interiorGlowMat);

  g.add(plinth, coreGlow, glass, slabs);
  return g;
}

function buildAlpineConiferGeometry(pool: TrackAssetPool): THREE.BufferGeometry {
  return pool.getGeometry('alpine:heroSpruceV2', () => {
    const parts: THREE.BufferGeometry[] = [];
    const paint = (geo: THREE.BufferGeometry, r: number, g: number, b: number, yLow?: number, yHigh?: number) => {
      const non = geo.index ? geo.toNonIndexed() : geo;
      const pos = non.attributes.position as THREE.BufferAttribute;
      const col = new Float32Array(pos.count * 3);
      for (let i = 0; i < pos.count; i++) {
        // Darken inner/lower undersides of each bough whorl for rich volumetric conifer depth
        let shade = 1.0;
        if (yLow !== undefined && yHigh !== undefined) {
          const yT = Math.max(0, Math.min(1, (pos.getY(i) - yLow) / Math.max(0.01, yHigh - yLow)));
          const rad = Math.hypot(pos.getX(i), pos.getZ(i));
          shade = 0.56 + yT * 0.48 + Math.min(0.18, rad * 0.045);
        }
        col[i * 3] = r * shade;
        col[i * 3 + 1] = g * shade;
        col[i * 3 + 2] = b * shade;
      }
      non.setAttribute('color', new THREE.BufferAttribute(col, 3));
      if (non !== geo) geo.dispose();
      return non;
    };

    const trunk = new THREE.CylinderGeometry(0.15, 0.36, 4.6, 7);
    trunk.translate(0, 2.3, 0);
    parts.push(paint(trunk, 0.25, 0.16, 0.10));

    // 9 staggered scalloped star-skirted bough whorls with drooping tips (zero smooth toy cones)
    const tiers = 9;
    for (let ti = 0; ti < tiers; ti++) {
      const f = ti / (tiers - 1);
      const baseR = 3.45 * (1 - f * 0.78);
      const h = 2.65 * (1 - f * 0.32);
      const yCenter = 3.55 + ti * 1.48;
      const segs = 12; // alternating outer bough tip / inner notch = 6 star fronds per whorl
      const cone = new THREE.ConeGeometry(baseR, h, segs, 2, false);
      const pos = cone.attributes.position as THREE.BufferAttribute;
      for (let v = 0; v < pos.count; v++) {
        const vx = pos.getX(v);
        const vy = pos.getY(v);
        const vz = pos.getZ(v);
        const r = Math.hypot(vx, vz);
        if (r > 0.08) {
          const ang = Math.atan2(vz, vx);
          const lobe = (Math.cos(ang * 6 + ti * 0.73) * 0.5 + 0.5);
          const radialScale = 0.68 + lobe * 0.44;
          const jitter = Math.sin(ang * 13 + ti * 2.1) * 0.06;
          pos.setX(v, vx * (radialScale + jitter));
          pos.setZ(v, vz * (radialScale + jitter));
          // Subtle natural downward spruce branch droop at outer frond tips
          if (vy < 0) {
            pos.setY(v, vy - lobe * 0.38 * (1 - f * 0.45));
          }
        }
      }
      cone.translate(0, yCenter, 0);
      cone.computeVertexNormals();
      parts.push(
        paint(
          cone,
          0.11 + f * 0.11,
          0.22 + f * 0.19,
          0.11 + f * 0.10,
          yCenter - h * 0.65,
          yCenter + h * 0.5
        )
      );
    }

    const merged = mergeGeometries(parts);
    for (const p of parts) p.dispose();
    merged.computeVertexNormals();
    return merged;
  });
}

function buildLimestoneOutcropGeometry(pool: TrackAssetPool): THREE.BufferGeometry {
  return pool.getGeometry('alpine:limestoneOutcrop', () => {
    const geo = new THREE.DodecahedronGeometry(1.0, 1);
    const pos = geo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      const z = pos.getZ(i);
      const crag = 0.78 + 0.28 * Math.sin(x * 3.1 + y * 2.4) * Math.cos(z * 2.9 - x * 1.8);
      pos.setXYZ(i, x * crag * 1.55, y * crag * 0.72, z * crag * 1.15);
    }
    const non = geo.index ? geo.toNonIndexed() : geo;
    if (non !== geo) geo.dispose();
    non.computeVertexNormals();
    const p = non.attributes.position as THREE.BufferAttribute;
    const col = new Float32Array(p.count * 3);
    for (let i = 0; i < p.count; i++) {
      const yT = Math.max(0, Math.min(1, (p.getY(i) + 0.6) / 1.4));
      const shade = 0.68 + yT * 0.34;
      col[i * 3] = 0.56 * shade;
      col[i * 3 + 1] = 0.59 * shade;
      col[i * 3 + 2] = 0.62 * shade;
    }
    non.setAttribute('color', new THREE.BufferAttribute(col, 3));
    return non;
  });
}

/**
 * Adds FIA woven-steel debris catch-fencing (using textures.catchFenceMap),
 * peaked white paddock hospitality marquee tents, reflective glass VIP pavilions,
 * and dense foreground spruce framing for alpine showcase circuits.
 * Skips Spa (be-1925) and Monza (it-1922) to preserve locked geometry fingerprints.
 */
export function addAlpineShowcaseFeatures(params: AlpineShowcaseParams): () => void {
  const {
    track,
    design,
    profile,
    textures,
    terrain,
    pool,
    leftFenceMask,
    rightFenceMask,
    isOffsetClearOfTrack,
    deviceIsMobile,
    group,
    trackGeo,
    trackMat,
  } = params;

  const circuitId = track.circuit.id;
  if (profile.biome !== 'alpine' || circuitId === 'be-1925') return () => undefined;

  const samples = track.samples;
  const designSamples = design.samples;
  const n = samples.length;
  const segLen = track.totalLength / Math.max(1, n);

  // ── 1. Tall FIA Woven-Steel Debris Catch-Fencing atop Armco/Barriers ────────
  const yBottom = 1.44;
  const yBend = 4.25;
  const yTop = 4.78;
  const overhangInward = 0.58;

  const fenceTex = textures.catchFenceMap.clone();
  fenceTex.wrapS = THREE.RepeatWrapping;
  fenceTex.wrapT = THREE.ClampToEdgeWrapping;
  fenceTex.anisotropy = 8;
  fenceTex.needsUpdate = true;

  const fenceMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: fenceTex,
      color: 0xe6edf6,
      transparent: true,
      alphaTest: 0.05,
      side: THREE.DoubleSide,
      roughness: 0.38,
      metalness: 0.68,
      envMapIntensity: 1.32,
      depthWrite: false,
    })
  );

  const postMat = pool.getMaterial(
    'alpine:catchFencePost',
    () =>
      new THREE.MeshStandardMaterial({
        color: 0xbec8d6,
        metalness: 0.84,
        roughness: 0.28,
        envMapIntensity: 1.48,
      })
  );

  const fenceMeshL = buildCatchFenceMeshGeometry(
    samples,
    (i) => -designSamples[i].barrierLeftOffsetM,
    leftFenceMask,
    -1,
    yBottom,
    yBend,
    yTop,
    overhangInward,
    3.6
  );
  if (fenceMeshL) {
    const m = new THREE.Mesh(trackGeo(fenceMeshL), fenceMat);
    m.name = 'alpine_catch_fence_left';
    m.renderOrder = 2;
    group.add(m);
  }

  const fenceMeshR = buildCatchFenceMeshGeometry(
    samples,
    (i) => designSamples[i].barrierRightOffsetM,
    rightFenceMask,
    1,
    yBottom,
    yBend,
    yTop,
    overhangInward,
    3.6
  );
  if (fenceMeshR) {
    const m = new THREE.Mesh(trackGeo(fenceMeshR), fenceMat);
    m.name = 'alpine_catch_fence_right';
    m.renderOrder = 2;
    group.add(m);
  }

  const topRailL = buildCatchFenceTopRailGeometry(
    samples,
    (i) => -designSamples[i].barrierLeftOffsetM,
    leftFenceMask,
    -1,
    yTop,
    overhangInward
  );
  if (topRailL) {
    const m = new THREE.Mesh(trackGeo(topRailL), postMat);
    m.name = 'alpine_catch_fence_rail_left';
    group.add(m);
  }

  const topRailR = buildCatchFenceTopRailGeometry(
    samples,
    (i) => designSamples[i].barrierRightOffsetM,
    rightFenceMask,
    1,
    yTop,
    overhangInward
  );
  if (topRailR) {
    const m = new THREE.Mesh(trackGeo(topRailR), postMat);
    m.name = 'alpine_catch_fence_rail_right';
    group.add(m);
  }

  // Instanced galvanized I-beam posts with inward-angled debris arms
  const postStep = Math.max(2, Math.round(4.6 / segLen));
  const postMatrices: THREE.Matrix4[] = [];
  const dummy = new THREE.Object3D();
  for (let i = 0; i < n; i += postStep) {
    const s = samples[i];
    const d = designSamples[i];
    for (const side of [-1, 1] as const) {
      const mask = side < 0 ? leftFenceMask : rightFenceMask;
      if (!mask[i]) continue;
      const bOff = side < 0 ? -d.barrierLeftOffsetM : d.barrierRightOffsetM;
      const off = safeLateralOffset(bOff, s.curvature, 3.0);
      dummy.position.set(s.position.x + s.right.x * off, s.position.y, s.position.z + s.right.z * off);
      // Local +X points inward toward the track
      // For right side (side=1), inward is -s.right; for left side (side=-1), inward is +s.right
      const ix = -side * s.right.x;
      const iz = -side * s.right.z;
      dummy.rotation.set(0, Math.atan2(-iz, ix), 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      postMatrices.push(dummy.matrix.clone());
    }
  }
  if (postMatrices.length > 0) {
    const postGeo = trackGeo(buildFencePostGeometry(yBottom, yBend, yTop, overhangInward));
    const postIm = new THREE.InstancedMesh(postGeo, postMat, postMatrices.length);
    postIm.name = 'alpine_catch_fence_posts';
    for (let i = 0; i < postMatrices.length; i++) postIm.setMatrixAt(i, postMatrices[i]);
    postIm.instanceMatrix.needsUpdate = true;
    postIm.castShadow = !deviceIsMobile;
    postIm.computeBoundingSphere();
    group.add(postIm);
  }

  // Only Spielberg (at-1969) gets the full Alpine Grand Prix showcase hospitality village
  if (circuitId !== 'at-1969') return () => fenceTex.dispose();

  const tentFabricMat = pool.getMaterial(
    'alpine:tentFabric',
    () =>
      new THREE.MeshStandardMaterial({
        color: 0xf4f7fb,
        roughness: 0.68,
        metalness: 0.04,
        envMapIntensity: 0.9,
      })
  );
  const tentFrameMat = pool.getMaterial(
    'alpine:tentFrame',
    () =>
      new THREE.MeshStandardMaterial({
        color: 0xcbd5e1,
        roughness: 0.3,
        metalness: 0.78,
        envMapIntensity: 1.4,
      })
  );
  const concreteMat = pool.getMaterial(
    'alpine:vipConcrete',
    () =>
      new THREE.MeshStandardMaterial({
        color: 0xc6ced8,
        roughness: 0.82,
        metalness: 0.04,
        envMapIntensity: 0.82,
      })
  );
  const vipSteelMat = pool.getMaterial(
    'alpine:vipSteel',
    () =>
      new THREE.MeshStandardMaterial({
        color: 0x2f3742,
        roughness: 0.32,
        metalness: 0.76,
        envMapIntensity: 1.45,
      })
  );
  const vipGlassMat = pool.getMaterial(
    'alpine:vipGlass',
    () =>
      new THREE.MeshPhysicalMaterial({
        color: 0x102840,
        metalness: 0.90,
        roughness: 0.04,
        clearcoat: 1.0,
        clearcoatRoughness: 0.03,
        envMapIntensity: 1.9,
      })
  );
  const interiorGlowMat = pool.getMaterial('alpine:vipInteriorGlow', () => {
    const m = new THREE.MeshStandardMaterial({
      color: 0xfff3d8,
      emissive: 0xffd18c,
      emissiveIntensity: 0.38,
      roughness: 0.35,
    });
    m.userData.nightGlowBase = 0.32;
    m.userData.nightGlowMax = 2.1;
    return m;
  });

  // ── 2. Peaked White Paddock Hospitality Marquee Tents ───────────────────────
  // Placed along paddock side just ahead of Turn 1 and flanking the main straight
  const pitSide = design.pitSide === -1 ? -1 : 1;
  const tentRatios = [0.022, 0.032, 0.042, 0.052, 0.895, 0.906, 0.917, 0.928];
  for (const t of tentRatios) {
    const idx = Math.floor((((t % 1) + 1) % 1) * n) % n;
    const s = samples[idx];
    const ds = designSamples[idx];
    const bOff = pitSide < 0 ? ds.barrierLeftOffsetM : ds.barrierRightOffsetM;
    const lat = pitSide * (bOff + 8.5);
    if (!isOffsetClearOfTrack(samples, idx, lat, 18)) continue;
    const x = s.position.x + s.right.x * lat;
    const z = s.position.z + s.right.z * lat;
    const gy = terrain.sampleHeight(x, z);
    const tent = buildHospitalityTentGroup(pool, tentFabricMat, tentFrameMat, concreteMat, interiorGlowMat);
    tent.position.set(x, gy, z);
    tent.rotation.y = Math.atan2(s.tangent.x, s.tangent.z);
    group.add(tent);
  }

  // ── 3. Multi-Storey Reflective Glass Alpine VIP Pavilions ───────────────────
  const pavilionRatios = [0.072, 0.118, 0.865];
  for (const t of pavilionRatios) {
    const idx = Math.floor((((t % 1) + 1) % 1) * n) % n;
    const s = samples[idx];
    const ds = designSamples[idx];
    const bOff = pitSide < 0 ? ds.barrierLeftOffsetM : ds.barrierRightOffsetM;
    const lat = pitSide * (bOff + 19.5);
    if (!isOffsetClearOfTrack(samples, idx, lat, 22)) continue;
    const x = s.position.x + s.right.x * lat;
    const z = s.position.z + s.right.z * lat;
    const gy = terrain.sampleHeight(x, z);
    const pav = buildVipGlassPavilionGroup(pool, concreteMat, vipSteelMat, vipGlassMat, interiorGlowMat);
    pav.position.set(x, gy, z);
    pav.rotation.y = Math.atan2(s.tangent.x, s.tangent.z);
    group.add(pav);
  }

  // ── 4. Dense Foreground Alpine Spruce Framing Behind Grandstand Hillside ────
  const treeMatrices: THREE.Matrix4[] = [];
  const treeColors: THREE.Color[] = [];
  const rand = (seed: number) => {
    const x = Math.sin(seed * 127.1 + 311.7) * 43758.5453123;
    return x - Math.floor(x);
  };
  const standSide = -pitSide;
  const spruceStep = Math.max(1, Math.round(9.5 / segLen));
  for (let i = 0; i < n; i += spruceStep) {
    const t = i / n;
    // Focus dense forest wall along main straight, T1-T3 hillside, and closing corners
    const isHeroZone = t < 0.19 || t > 0.81 || (t > 0.34 && t < 0.62);
    if (!isHeroZone) continue;
    const s = samples[i];
    const ds = designSamples[i];
    const bOff = standSide < 0 ? ds.barrierLeftOffsetM : ds.barrierRightOffsetM;
    const rows = deviceIsMobile ? 1 : t < 0.16 || t > 0.84 ? 3 : 2;
    for (let r = 0; r < rows; r++) {
      const seed = i * 17 + r * 31;
      const dist = bOff + 25 + r * 11 + rand(seed) * 7.5;
      const lat = standSide * dist;
      if (!isOffsetClearOfTrack(samples, i, lat, 22)) continue;
      const x = s.position.x + s.right.x * lat + (rand(seed + 1) - 0.5) * 4.5;
      const z = s.position.z + s.right.z * lat + (rand(seed + 2) - 0.5) * 4.5;
      const gy = terrain.sampleHeight(x, z) - 0.45;
      const sc = 0.88 + rand(seed + 3) * 0.72;
      dummy.position.set(x, gy, z);
      dummy.rotation.set(0, rand(seed + 4) * Math.PI * 2, 0);
      dummy.scale.set(sc * (0.9 + rand(seed + 5) * 0.2), sc * (1.0 + rand(seed + 6) * 0.32), sc * (0.9 + rand(seed + 5) * 0.2));
      dummy.updateMatrix();
      treeMatrices.push(dummy.matrix.clone());

      // Sunlit emerald & blue-spruce Alpine hue variation
      const hueMix = rand(seed + 7);
      if (hueMix > 0.66) {
        treeColors.push(new THREE.Color(0.84, 1.0, 0.96)); // blue spruce
      } else if (hueMix > 0.33) {
        treeColors.push(new THREE.Color(0.95, 1.06, 0.88)); // sunlit emerald fir
      } else {
        treeColors.push(new THREE.Color(0.78, 0.92, 0.76)); // deep alpine pine
      }
    }
  }

  if (treeMatrices.length > 0) {
    const spruceGeo = buildAlpineConiferGeometry(pool);
    const spruceMat = pool.getMaterial(
      'alpine:heroSpruceMat',
      () =>
        new THREE.MeshStandardMaterial({
          color: 0xffffff,
          vertexColors: true,
          roughness: 0.82,
          metalness: 0.02,
          envMapIntensity: 0.88,
        })
    );
    const im = new THREE.InstancedMesh(spruceGeo, spruceMat, treeMatrices.length);
    im.name = 'alpine_hero_spruces';
    for (let i = 0; i < treeMatrices.length; i++) {
      im.setMatrixAt(i, treeMatrices[i]);
      im.setColorAt(i, treeColors[i]);
    }
    im.instanceMatrix.needsUpdate = true;
    if (im.instanceColor) im.instanceColor.needsUpdate = true;
    im.castShadow = !deviceIsMobile;
    im.receiveShadow = !deviceIsMobile;
    im.computeBoundingSphere();
    group.add(im);
  }

  // ── 5. Stratified Limestone Embankment Rock Outcrops Under Left Hillside ────
  const rockMatrices: THREE.Matrix4[] = [];
  const rockStep = Math.max(1, Math.round((deviceIsMobile ? 14 : 7.5) / segLen));
  for (let i = 0; i < n; i += rockStep) {
    const t = i / n;
    if (t > 0.18 && t < 0.82) continue;
    const s = samples[i];
    const ds = designSamples[i];
    const bOff = standSide < 0 ? ds.barrierLeftOffsetM : ds.barrierRightOffsetM;
    const sc = 0.85 + rand(i * 23 + 5) * 1.15;
    // Account for horizontal rock radius (crag * 1.55 * 1.3 * sc) so outcrops stay strictly behind the barrier
    const rockHalfSpan = sc * 1.9;
    const lat = standSide * (bOff + 1.2 + rockHalfSpan + rand(i * 19 + 3) * 3.2);
    if (!isOffsetClearOfTrack(samples, i, lat, 14)) continue;
    const x = s.position.x + s.right.x * lat;
    const z = s.position.z + s.right.z * lat;
    const gy = terrain.sampleHeight(x, z) - 0.35;
    dummy.position.set(x, gy, z);
    dummy.rotation.set((rand(i + 7) - 0.5) * 0.25, rand(i * 11) * Math.PI * 2, (rand(i + 9) - 0.5) * 0.25);
    dummy.scale.set(sc * 1.3, sc * 0.82, sc);
    dummy.updateMatrix();
    rockMatrices.push(dummy.matrix.clone());
  }
  if (rockMatrices.length > 0) {
    const rockGeo = buildLimestoneOutcropGeometry(pool);
    const rockMat = pool.getMaterial(
      'alpine:limestoneMat',
      () =>
        new THREE.MeshStandardMaterial({
          color: 0xffffff,
          vertexColors: true,
          roughness: 0.9,
          metalness: 0.04,
          envMapIntensity: 0.72,
          flatShading: true,
        })
    );
    const rockIm = new THREE.InstancedMesh(rockGeo, rockMat, rockMatrices.length);
    rockIm.name = 'alpine_rock_bank';
    for (let i = 0; i < rockMatrices.length; i++) rockIm.setMatrixAt(i, rockMatrices[i]);
    rockIm.instanceMatrix.needsUpdate = true;
    rockIm.receiveShadow = !deviceIsMobile;
    rockIm.computeBoundingSphere();
    group.add(rockIm);
  }

  return () => {
    fenceTex.dispose();
  };
}
