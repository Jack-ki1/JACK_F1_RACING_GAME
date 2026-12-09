import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { ensureTrackDesign } from '../track/TrackDesign';
import { TrackData } from '../types/racing';
import { getDeviceProfile } from './deviceProfile';
import { ProceduralTexturePack } from './proceduralTextures';
import { TerrainSystemHandle, VenueProfile } from './terrainBuilder';
import { TrackAssetPool } from './trackAssetPool';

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

function detRng(seed: number): number {
  const x = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return x - Math.floor(x);
}

/**
 * Prepares a BufferGeometry for safe merging: converts to non-indexed, ensures normals & uvs,
 * and paints per-vertex AO / height-gradient colors.
 */
function bakePartForMerge(
  src: THREE.BufferGeometry,
  baseColorHex: number,
  aoBottom = 0.65,
  aoTop = 1.05,
  yMin = 0,
  yMax = 1
): THREE.BufferGeometry {
  const g = src.index ? src.toNonIndexed() : src.clone();
  if (!g.attributes.normal) g.computeVertexNormals();
  const pos = g.attributes.position as THREE.BufferAttribute;
  if (!g.attributes.uv) {
    const uvs = new Float32Array(pos.count * 2);
    g.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  }
  const col = new THREE.Color(baseColorHex);
  const colors = new Float32Array(pos.count * 3);
  const invSpan = 1 / Math.max(0.01, yMax - yMin);
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    const t = Math.max(0, Math.min(1, (y - yMin) * invSpan));
    const shade = aoBottom + (aoTop - aoBottom) * t;
    colors[i * 3] = col.r * shade;
    colors[i * 3 + 1] = col.g * shade;
    colors[i * 3 + 2] = col.b * shade;
  }
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  // Strip tangent or extra attributes so all parts match cleanly
  for (const key of Object.keys(g.attributes)) {
    if (key !== 'position' && key !== 'normal' && key !== 'uv' && key !== 'color') {
      g.deleteAttribute(key);
    }
  }
  return g;
}

/**
 * Deforms a geometry's vertices with deterministic organic jitter so foliage & rocks never look like primitives.
 */
function displaceOrganic(geo: THREE.BufferGeometry, ampX: number, ampY: number, ampZ: number, seed: number): void {
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const n1 = Math.sin(x * 3.1 + y * 2.3 + seed) * Math.cos(z * 2.7 - y * 1.9 + seed * 0.7);
    const n2 = Math.cos(x * 5.7 - z * 4.9 + seed * 1.3);
    pos.setXYZ(i, x + n1 * ampX, y + n2 * ampY, z + n1 * ampZ);
  }
  geo.computeVertexNormals();
}

function buildPineGeometries(pool: TrackAssetPool) {
  const trunkGeo = pool.getGeometry('foliage:pineTrunk', () => {
    const rootFlare = new THREE.CylinderGeometry(0.28, 0.52, 0.9, 7);
    rootFlare.translate(0, 0.45, 0);
    const stem = new THREE.CylinderGeometry(0.11, 0.3, 6.2, 7);
    stem.translate(0, 3.1, 0);
    const merged = mergeGeometries([
      bakePartForMerge(rootFlare, 0x3b281a, 0.7, 0.95, 0, 1),
      bakePartForMerge(stem, 0x4c3423, 0.75, 1.0, 0, 6.2),
    ]);
    rootFlare.dispose();
    stem.dispose();
    return merged;
  });

  const canopyGeo = pool.getGeometry('foliage:pineCanopy', () => {
    const tiers = [
      { r: 2.35, h: 2.5, y: 2.9, tiltX: 0.03, tiltZ: -0.02 },
      { r: 2.0, h: 2.35, y: 4.35, tiltX: -0.02, tiltZ: 0.03 },
      { r: 1.62, h: 2.15, y: 5.75, tiltX: 0.02, tiltZ: 0.02 },
      { r: 1.22, h: 1.85, y: 7.05, tiltX: -0.03, tiltZ: -0.02 },
      { r: 0.78, h: 1.55, y: 8.2, tiltX: 0.01, tiltZ: 0.02 },
    ];
    const parts: THREE.BufferGeometry[] = [];
    tiers.forEach((tier, idx) => {
      const cone = new THREE.ConeGeometry(tier.r, tier.h, 9, 2);
      // Jagged bough tips along alternating radial ribs
      const pos = cone.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < pos.count; i++) {
        const px = pos.getX(i);
        const py = pos.getY(i);
        const pz = pos.getZ(i);
        const r = Math.hypot(px, pz);
        if (r > 0.25) {
          const ang = Math.atan2(pz, px);
          const rib = 1 + Math.sin(ang * 5 + idx * 1.4) * 0.18 + Math.cos(ang * 3 - idx) * 0.1;
          const droop = py < 0 ? -0.18 * (r / tier.r) : 0;
          pos.setXYZ(i, px * rib, py + droop, pz * rib);
        }
      }
      cone.rotateX(tier.tiltX);
      cone.rotateZ(tier.tiltZ);
      cone.rotateY(idx * 0.65);
      cone.translate(0, tier.y, 0);
      cone.computeVertexNormals();
      parts.push(bakePartForMerge(cone, 0xffffff, 0.56, 1.08, tier.y - tier.h * 0.5, tier.y + tier.h * 0.5));
      cone.dispose();
    });
    const merged = mergeGeometries(parts);
    parts.forEach((p) => p.dispose());
    return merged;
  });

  return { trunkGeo, canopyGeo };
}

function buildBroadleafGeometries(pool: TrackAssetPool) {
  const trunkGeo = pool.getGeometry('foliage:broadleafTrunk', () => {
    const main = new THREE.CylinderGeometry(0.24, 0.46, 3.2, 8);
    main.translate(0, 1.6, 0);
    const limb1 = new THREE.CylinderGeometry(0.11, 0.21, 2.2, 6);
    limb1.rotateZ(0.55);
    limb1.translate(-0.55, 3.2, 0.2);
    const limb2 = new THREE.CylinderGeometry(0.11, 0.2, 2.1, 6);
    limb2.rotateZ(-0.48);
    limb2.rotateX(0.32);
    limb2.translate(0.5, 3.15, -0.25);
    const limb3 = new THREE.CylinderGeometry(0.1, 0.18, 1.9, 6);
    limb3.rotateX(-0.5);
    limb3.translate(0.1, 3.1, 0.5);

    const merged = mergeGeometries([
      bakePartForMerge(main, 0x523a28, 0.68, 0.98, 0, 3.2),
      bakePartForMerge(limb1, 0x523a28, 0.72, 1.0, 2.2, 4.2),
      bakePartForMerge(limb2, 0x523a28, 0.72, 1.0, 2.2, 4.2),
      bakePartForMerge(limb3, 0x523a28, 0.72, 1.0, 2.2, 4.2),
    ]);
    main.dispose();
    limb1.dispose();
    limb2.dispose();
    limb3.dispose();
    return merged;
  });

  const canopyGeo = pool.getGeometry('foliage:broadleafCanopy', () => {
    const clusters = [
      { r: 1.78, sx: 1.18, sy: 0.84, sz: 1.12, x: 0, y: 4.78, z: 0, seed: 1.1 },
      { r: 1.4, sx: 1.12, sy: 0.86, sz: 1.08, x: -1.18, y: 4.32, z: 0.48, seed: 2.7 },
      { r: 1.34, sx: 1.1, sy: 0.85, sz: 1.14, x: 1.14, y: 4.42, z: -0.52, seed: 4.3 },
      { r: 1.28, sx: 1.06, sy: 0.88, sz: 1.06, x: 0.25, y: 4.22, z: 1.15, seed: 6.2 },
      { r: 1.32, sx: 1.14, sy: 0.82, sz: 1.04, x: -0.35, y: 5.58, z: -0.28, seed: 8.4 },
      { r: 1.08, sx: 1.04, sy: 0.9, sz: 1.04, x: 0.68, y: 5.38, z: 0.58, seed: 10.1 },
    ];
    const parts: THREE.BufferGeometry[] = [];
    clusters.forEach((c) => {
      const ico = new THREE.IcosahedronGeometry(c.r, 2);
      ico.scale(c.sx, c.sy, c.sz);
      displaceOrganic(ico, 0.2, 0.16, 0.2, c.seed);
      ico.translate(c.x, c.y, c.z);
      parts.push(bakePartForMerge(ico, 0xffffff, 0.52, 1.08, 3.2, 6.4));
      ico.dispose();
    });
    const merged = mergeGeometries(parts);
    parts.forEach((p) => p.dispose());
    return merged;
  });

  return { trunkGeo, canopyGeo };
}

function buildPalmGeometries(pool: TrackAssetPool) {
  const trunkGeo = pool.getGeometry('foliage:palmTrunk', () => {
    const parts: THREE.BufferGeometry[] = [];
    const segs = 5;
    let curX = 0;
    let curY = 0;
    for (let i = 0; i < segs; i++) {
      const rBot = 0.3 - i * 0.032;
      const rTop = 0.26 - i * 0.032;
      const seg = new THREE.CylinderGeometry(rTop, rBot, 1.55, 7);
      const lean = i * 0.045;
      seg.rotateZ(-lean);
      curX += Math.sin(lean) * 0.72;
      seg.translate(curX, curY + 0.75, 0);
      parts.push(bakePartForMerge(seg, 0x735842, 0.75, 1.02, 0, 7.6));
      seg.dispose();
      curY += 1.48;
    }
    const merged = mergeGeometries(parts);
    parts.forEach((p) => p.dispose());
    return merged;
  });

  const frondGeo = pool.getGeometry('foliage:palmFrond', () => {
    const parts: THREE.BufferGeometry[] = [];
    const frondCount = 9;
    const crownX = 0.42;
    const crownY = 7.35;

    for (let f = 0; f < frondCount; f++) {
      const yaw = (f / frondCount) * Math.PI * 2 + (f % 2) * 0.18;
      const pitchTier = f % 2 === 0 ? 0.25 : -0.05;
      const length = 3.2 + (f % 3) * 0.35;

      // Arched V-section palm frond blade built with 4 lengthwise segments
      const segs = 4;
      const positions: number[] = [];
      const colors: number[] = [];
      const indices: number[] = [];
      const cBase = new THREE.Color(0x2d5a20);
      const cTip = new THREE.Color(0x528f34);
      const tmp = new THREE.Color();

      for (let s = 0; s <= segs; s++) {
        const u = s / segs;
        const dist = u * length;
        const archY = Math.sin(u * Math.PI * 0.72) * 0.68 - u * u * 1.15 + u * pitchTier;
        const width = Math.sin(u * Math.PI * 0.92) * 0.56 + 0.06;
        const droopY = -width * 0.28;

        // Left, Center-spine, Right
        positions.push(
          -width, archY + droopY, dist,
          0, archY, dist,
          width, archY + droopY, dist
        );
        tmp.copy(cBase).lerp(cTip, u);
        for (let v = 0; v < 3; v++) {
          colors.push(tmp.r, tmp.g, tmp.b);
        }
        if (s < segs) {
          const row = s * 3;
          const next = (s + 1) * 3;
          indices.push(row, next, row + 1, row + 1, next, next + 1);
          indices.push(row + 1, next + 1, row + 2, row + 2, next + 1, next + 2);
        }
      }

      const blade = new THREE.BufferGeometry();
      blade.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      blade.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
      blade.setIndex(indices);
      blade.computeVertexNormals();
      const nonIdx = blade.index ? blade.toNonIndexed() : blade.clone();
      const posAttr = nonIdx.attributes.position as THREE.BufferAttribute;
      nonIdx.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(posAttr.count * 2), 2));
      nonIdx.rotateY(yaw);
      nonIdx.translate(crownX, crownY, 0);
      parts.push(nonIdx);
      blade.dispose();
    }

    const merged = mergeGeometries(parts);
    parts.forEach((p) => p.dispose());
    return merged;
  });

  return { trunkGeo, frondGeo };
}

function buildMidTreeGeometries(pool: TrackAssetPool) {
  const pineMidGeo = pool.getGeometry('foliage:pineMid', () => {
    const trunk = new THREE.CylinderGeometry(0.16, 0.34, 2.4, 5);
    trunk.translate(0, 1.2, 0);
    const coneLow = new THREE.ConeGeometry(2.35, 4.2, 7, 1);
    coneLow.translate(0, 4.1, 0);
    const coneTop = new THREE.ConeGeometry(1.55, 4.4, 7, 1);
    coneTop.translate(0, 6.9, 0);
    const merged = mergeGeometries([
      bakePartForMerge(trunk, 0x452e1e, 0.72, 0.96, 0, 2.4),
      bakePartForMerge(coneLow, 0xffffff, 0.54, 1.0, 2.0, 6.2),
      bakePartForMerge(coneTop, 0xffffff, 0.65, 1.08, 4.7, 9.1),
    ]);
    trunk.dispose();
    coneLow.dispose();
    coneTop.dispose();
    return merged;
  });

  const broadleafMidGeo = pool.getGeometry('foliage:broadleafMid', () => {
    const trunk = new THREE.CylinderGeometry(0.22, 0.42, 3.0, 5);
    trunk.translate(0, 1.5, 0);
    const crownA = new THREE.IcosahedronGeometry(2.15, 1);
    crownA.scale(1.18, 0.85, 1.12);
    crownA.translate(0, 4.7, 0);
    const crownB = new THREE.IcosahedronGeometry(1.45, 1);
    crownB.scale(1.1, 0.85, 1.1);
    crownB.translate(0.95, 5.1, -0.45);
    const merged = mergeGeometries([
      bakePartForMerge(trunk, 0x523a28, 0.7, 0.96, 0, 3.0),
      bakePartForMerge(crownA, 0xffffff, 0.54, 1.06, 2.8, 6.8),
      bakePartForMerge(crownB, 0xffffff, 0.62, 1.08, 3.4, 6.8),
    ]);
    trunk.dispose();
    crownA.dispose();
    crownB.dispose();
    return merged;
  });

  const palmMidGeo = pool.getGeometry('foliage:palmMid', () => {
    const trunk = new THREE.CylinderGeometry(0.2, 0.32, 7.2, 5);
    trunk.translate(0.18, 3.6, 0);
    const parts: THREE.BufferGeometry[] = [bakePartForMerge(trunk, 0x735842, 0.75, 1.0, 0, 7.2)];
    trunk.dispose();
    for (let f = 0; f < 5; f++) {
      const frond = new THREE.ConeGeometry(0.55, 3.2, 3);
      frond.rotateX(Math.PI * 0.58);
      frond.translate(0, 0, 1.4);
      frond.rotateY((f / 5) * Math.PI * 2);
      frond.translate(0.18, 7.35, 0);
      parts.push(bakePartForMerge(frond, f % 2 === 0 ? 0x3b7228 : 0x458531, 0.72, 1.08, 6.4, 8.2));
      frond.dispose();
    }
    const merged = mergeGeometries(parts);
    parts.forEach((p) => p.dispose());
    return merged;
  });

  // Far-distance 3D low-poly tree silhouettes (~18-24 tris per tree — eliminates flat solid rectangles on horizon ridges)
  const pineFarGeo = pool.getGeometry('foliage:pineFar3d', () => {
    const trunk = new THREE.CylinderGeometry(0.18, 0.34, 2.4, 4);
    trunk.translate(0, 1.2, 0);
    const coneA = new THREE.ConeGeometry(2.4, 4.6, 5, 1);
    coneA.translate(0, 4.3, 0);
    const coneB = new THREE.ConeGeometry(1.5, 4.2, 5, 1);
    coneB.translate(0, 7.1, 0);
    const merged = mergeGeometries([
      bakePartForMerge(trunk, 0x452e1e, 0.72, 0.96, 0, 2.4),
      bakePartForMerge(coneA, 0xffffff, 0.55, 1.02, 2.0, 6.6),
      bakePartForMerge(coneB, 0xffffff, 0.65, 1.1, 5.0, 9.2),
    ]);
    trunk.dispose();
    coneA.dispose();
    coneB.dispose();
    return merged;
  });

  const broadleafFarGeo = pool.getGeometry('foliage:broadleafFar3d', () => {
    const trunk = new THREE.CylinderGeometry(0.22, 0.4, 2.9, 4);
    trunk.translate(0, 1.45, 0);
    const crown = new THREE.IcosahedronGeometry(2.35, 0);
    crown.scale(1.16, 0.86, 1.12);
    crown.translate(0, 4.85, 0);
    const merged = mergeGeometries([
      bakePartForMerge(trunk, 0x523a28, 0.7, 0.96, 0, 2.9),
      bakePartForMerge(crown, 0xffffff, 0.56, 1.08, 2.8, 6.9),
    ]);
    trunk.dispose();
    crown.dispose();
    return merged;
  });

  const palmFarGeo = pool.getGeometry('foliage:palmFar3d', () => {
    const trunk = new THREE.CylinderGeometry(0.2, 0.32, 7.2, 4);
    trunk.translate(0.18, 3.6, 0);
    const parts: THREE.BufferGeometry[] = [bakePartForMerge(trunk, 0x735842, 0.75, 1.0, 0, 7.2)];
    trunk.dispose();
    for (let f = 0; f < 4; f++) {
      const frond = new THREE.ConeGeometry(0.48, 3.0, 3);
      frond.rotateX(Math.PI * 0.56);
      frond.translate(0, 0, 1.35);
      frond.rotateY((f / 4) * Math.PI * 2 + 0.35);
      frond.translate(0.18, 7.35, 0);
      parts.push(bakePartForMerge(frond, 0x458531, 0.72, 1.08, 6.4, 8.2));
      frond.dispose();
    }
    const merged = mergeGeometries(parts);
    parts.forEach((p) => p.dispose());
    return merged;
  });

  return {
    pineMidGeo,
    broadleafMidGeo,
    palmMidGeo,
    pineFarGeo,
    broadleafFarGeo,
    palmFarGeo,
  };
}

function attachWindSwayShader(
  mat: THREE.MeshStandardMaterial,
  windUniform: { value: number },
  swayAmp: number,
  key: string
): THREE.MeshStandardMaterial {
  mat.customProgramCacheKey = () => `foliage-wind-${key}`;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uWindTime = windUniform;
    shader.uniforms.uSwayAmp = { value: swayAmp };
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
uniform float uWindTime;
uniform float uSwayAmp;`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
{
  vec3 instPos = vec3(0.0);
#ifdef USE_INSTANCING
  instPos = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
#endif
  float heightWeight = clamp((position.y - 1.4) * 0.22, 0.0, 1.8);
  float phase = instPos.x * 0.13 + instPos.z * 0.17 + uWindTime * 1.45;
  transformed.x += sin(phase) * heightWeight * uSwayAmp;
  transformed.z += cos(phase * 0.87) * heightWeight * uSwayAmp * 0.72;
}`
      );
  };
  return mat;
}

function buildShrubAndGrassGeometries(pool: TrackAssetPool) {
  const shrubGeo = pool.getGeometry('foliage:shrub', () => {
    const lobes = [
      { r: 0.95, x: 0, y: 0.45, z: 0, s: 1.0 },
      { r: 0.72, x: -0.62, y: 0.36, z: 0.35, s: 2.1 },
      { r: 0.68, x: 0.58, y: 0.38, z: -0.32, s: 3.4 },
      { r: 0.62, x: 0.15, y: 0.58, z: 0.42, s: 4.8 },
    ];
    const parts: THREE.BufferGeometry[] = [];
    lobes.forEach((l) => {
      const ico = new THREE.IcosahedronGeometry(l.r, 1);
      ico.scale(1.15, 0.72, 1.15);
      displaceOrganic(ico, 0.18, 0.14, 0.18, l.s);
      ico.translate(l.x, l.y, l.z);
      parts.push(bakePartForMerge(ico, 0xffffff, 0.52, 1.05, 0, 1.25));
      ico.dispose();
    });
    const merged = mergeGeometries(parts);
    parts.forEach((p) => p.dispose());
    return merged;
  });

  const grassTuftGeo = pool.getGeometry('foliage:grassTuft', () => {
    const positions: number[] = [];
    const colors: number[] = [];
    const cRoot = new THREE.Color(0x3a4a24);
    const cTip = new THREE.Color(0x7fa348);

    const bladeCount = 7;
    for (let b = 0; b < bladeCount; b++) {
      const yaw = (b / bladeCount) * Math.PI * 2 + detRng(b * 3.1) * 0.4;
      const lean = 0.25 + detRng(b * 7.3) * 0.38;
      const height = 0.68 + detRng(b * 11.7) * 0.55;
      const halfW = 0.085;

      const cosY = Math.cos(yaw);
      const sinY = Math.sin(yaw);
      const lx = -cosY * halfW;
      const lz = sinY * halfW;
      const rx = cosY * halfW;
      const rz = -sinY * halfW;

      const midX = sinY * lean * 0.42;
      const midZ = cosY * lean * 0.42;
      const tipX = sinY * lean;
      const tipZ = cosY * lean;

      // Two quads tapering to tip triangle
      // Lower quad
      positions.push(
        lx, 0, lz,
        rx, 0, rz,
        midX + rx * 0.55, height * 0.52, midZ + rz * 0.55,
        lx, 0, lz,
        midX + rx * 0.55, height * 0.52, midZ + rz * 0.55,
        midX + lx * 0.55, height * 0.52, midZ + lz * 0.55
      );
      colors.push(
        cRoot.r, cRoot.g, cRoot.b,
        cRoot.r, cRoot.g, cRoot.b,
        (cRoot.r + cTip.r) * 0.5, (cRoot.g + cTip.g) * 0.5, (cRoot.b + cTip.b) * 0.5,
        cRoot.r, cRoot.g, cRoot.b,
        (cRoot.r + cTip.r) * 0.5, (cRoot.g + cTip.g) * 0.5, (cRoot.b + cTip.b) * 0.5,
        (cRoot.r + cTip.r) * 0.5, (cRoot.g + cTip.g) * 0.5, (cRoot.b + cTip.b) * 0.5
      );
      // Upper tip triangle
      positions.push(
        midX + lx * 0.55, height * 0.52, midZ + lz * 0.55,
        midX + rx * 0.55, height * 0.52, midZ + rz * 0.55,
        tipX, height, tipZ
      );
      colors.push(
        (cRoot.r + cTip.r) * 0.5, (cRoot.g + cTip.g) * 0.5, (cRoot.b + cTip.b) * 0.5,
        (cRoot.r + cTip.r) * 0.5, (cRoot.g + cTip.g) * 0.5, (cRoot.b + cTip.b) * 0.5,
        cTip.r, cTip.g, cTip.b
      );
    }

    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    g.computeVertexNormals();
    return g;
  });

  const rockGeo = pool.getGeometry('foliage:rockCluster', () => {
    const main = new THREE.DodecahedronGeometry(1.0, 1);
    main.scale(1.25, 0.92, 1.05);
    displaceOrganic(main, 0.24, 0.2, 0.24, 3.7);
    const side = new THREE.DodecahedronGeometry(0.68, 1);
    side.scale(1.1, 0.75, 1.0);
    displaceOrganic(side, 0.16, 0.14, 0.16, 7.1);
    side.translate(0.78, -0.18, 0.38);

    const merged = mergeGeometries([
      bakePartForMerge(main, 0xffffff, 0.62, 1.05, -0.9, 0.95),
      bakePartForMerge(side, 0xffffff, 0.58, 0.95, -0.9, 0.6),
    ]);
    main.dispose();
    side.dispose();
    return merged;
  });

  return { shrubGeo, grassTuftGeo, rockGeo };
}

function buildTireStackGeometry(pool: TrackAssetPool): THREE.BufferGeometry {
  return pool.getGeometry('prop:tireStack3Tier', () => {
    // 3-tier stacked F1 tire barrier profile via LatheGeometry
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

function buildFloodlightGeometries(pool: TrackAssetPool) {
  const mastGeo = pool.getGeometry('prop:floodMast', () => {
    const plinth = new THREE.CylinderGeometry(0.32, 0.4, 0.65, 10);
    plinth.translate(0, 0.325, 0);

    // Sweeping curved silver tubular light pole arching smoothly inward over track verge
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

  const poleBannerGeo = pool.getGeometry(
    'prop:poleBannerVert',
    () => new THREE.BoxGeometry(0.06, 2.58, 1.16)
  );

  return { mastGeo, housingGeo, lampGeo, poleBannerGeo };
}

function buildMarshalPostGeometries(pool: TrackAssetPool) {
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

/**
 * Multi-part merged human spectator silhouette (seated legs, torso, shoulders, neck & head)
 * with baked per-vertex AO so instanced crowd colors read cleanly at speed.
 */
export function buildCompositeSpectatorGeometry(pool: TrackAssetPool): THREE.BufferGeometry {
  return pool.getGeometry('prop:spectator', () => {
    const legs = new THREE.CylinderGeometry(0.14, 0.16, 0.34, 6);
    legs.scale(1.15, 1, 1.05);
    legs.translate(0, 0.17, 0.08);
    const torso = new THREE.CylinderGeometry(0.22, 0.18, 0.44, 7);
    torso.scale(1.05, 1, 0.68);
    torso.translate(0, 0.52, -0.02);
    const shoulders = new THREE.SphereGeometry(0.22, 8, 6);
    shoulders.scale(1.18, 0.45, 0.72);
    shoulders.translate(0, 0.69, -0.02);
    const head = new THREE.SphereGeometry(0.12, 8, 6);
    head.translate(0, 0.88, 0.0);
    const cap = new THREE.BoxGeometry(0.2, 0.04, 0.14);
    cap.translate(0, 0.96, 0.05);

    const merged = mergeGeometries([
      bakePartForMerge(legs, 0x64748b, 0.55, 0.78, 0, 0.34),
      bakePartForMerge(torso, 0xffffff, 0.78, 1.0, 0.3, 0.74),
      bakePartForMerge(shoulders, 0xffffff, 0.88, 1.04, 0.6, 0.78),
      bakePartForMerge(head, 0xd8b49a, 0.85, 1.04, 0.74, 1.0),
      bakePartForMerge(cap, 0xffffff, 0.82, 1.0, 0.94, 0.98),
    ]);
    legs.dispose();
    torso.dispose();
    shoulders.dispose();
    head.dispose();
    cap.dispose();
    return merged;
  });
}

/**
 * Adds an architectural tiered grandstand with cantilevered steel truss columns, shade canopy,
 * front safety balustrade, staircase aisles, sponsor fascia wall, and seated spectator crowd.
 */
function buildGrandstandGroup(
  pool: TrackAssetPool,
  bannerMat: THREE.Material,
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
    () => new THREE.MeshStandardMaterial({ map: textures.concreteMap, color: 0xd8dee6, roughness: 0.86 })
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

  const tiers = 5;
  for (let t = 0; t < tiers; t++) {
    const tierGeo = pool.getGeometry(
      `prop:standTier:${lengthM}:${t}`,
      () => new THREE.BoxGeometry(2.1, 1.05 + t * 0.95, lengthM - 2)
    );
    const tier = new THREE.Mesh(tierGeo, t % 2 === 0 ? seatDeckMat : concreteMat);
    tier.position.set(-2.0 - t * 2.0, (1.05 + t * 0.95) * 0.5 + 1.35, 0);
    tier.castShadow = !deviceIsMobile;
    tier.receiveShadow = true;
    standGroup.add(tier);
  }

  // Front safety balustrade rail along tier 0 & vertical concrete stairwell aisles
  const railGeo = pool.getGeometry(`prop:standRail:${lengthM}`, () => new THREE.BoxGeometry(0.1, 0.85, lengthM - 1));
  const rail = new THREE.Mesh(railGeo, gantryMat);
  rail.position.set(-0.92, 2.75, 0);
  standGroup.add(rail);

  const aisleGeo = pool.getGeometry('prop:standAisle', () => {
    const g = new THREE.BoxGeometry(10.8, 0.22, 1.35);
    g.rotateZ(-0.42);
    return g;
  });
  for (const az of [-lengthM * 0.26, lengthM * 0.26]) {
    const aisle = new THREE.Mesh(aisleGeo, concreteMat);
    aisle.position.set(-5.8, 4.1, az);
    standGroup.add(aisle);
  }

  // Steel A-frame rear support columns + cantilevered roof truss arms + diagonal knee braces
  const colGeo = pool.getGeometry('prop:standCol', () => new THREE.CylinderGeometry(0.18, 0.22, 10.6, 8));
  const trussArmGeo = pool.getGeometry('prop:standTrussArm', () => new THREE.BoxGeometry(12.2, 0.28, 0.26));
  const braceGeo = pool.getGeometry('prop:standBrace', () => {
    const b = new THREE.BoxGeometry(0.18, 3.8, 0.18);
    b.rotateZ(-0.68);
    return b;
  });
  const colStep = lengthM > 60 ? 11 : 9.5;
  const halfSpan = Math.floor((lengthM - 10) * 0.5);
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
  }

  // Shaded architectural canopy roof + crisp front valence accent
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

  // Canopy front sponsor fascia strip (uses tiled banner so text never stretches horizontally)
  const fasciaGeo = pool.getGeometry(`prop:standFascia:${lengthM}`, () => new THREE.BoxGeometry(0.28, 0.85, lengthM + 2));
  const fascia = new THREE.Mesh(fasciaGeo, bannerTiledMat);
  fascia.position.set(0.45, roofY - 0.9, 0);
  standGroup.add(fascia);

  // Multi-color instanced composite spectator crowd
  const spectatorGeo = buildCompositeSpectatorGeometry(pool);
  const spectatorMat = pool.getMaterial(
    'prop:spectator',
    () => new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.82 })
  );
  const crowdCount = deviceIsMobile
    ? Math.round(lengthM * 2.1)
    : Math.round(lengthM * 4.4);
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

function buildVenueLandmarkGroup(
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
        color: 0x38bdf8,
        emissive: 0x0ea5e9,
        emissiveIntensity: 0.38,
        roughness: 0.16,
        metalness: 0.78,
      })
  );
  const accentRedMat = pool.getMaterial(
    'landmark:accentRed',
    () => new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.4, metalness: 0.2 })
  );

  if (circuitId === 'jp-1962' || circuitId === 'sg-2008') {
    // Iconic Trackside Ferris Wheel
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
    // Architectural Viewing Spire / Observation Tower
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
    // Baku Old City Fortress Bastion & Maiden Tower Silhouette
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
    // Illuminated Yas-Style Marina Hotel Canopy Shell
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

  // Historic Wing Pavilion / VIP Paddock Suite (Monza, Silverstone, Zandvoort, Spa, Montreal, Interlagos, Monaco)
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
  const windTimeUniform = { value: 0 };
  const dedicatedCellMeshes: THREE.InstancedMesh[] = [];
  const samples = track.samples;
  const n = samples.length;
  const sf = samples[0];
  const segLen = track.totalLength / n;

  const waterY = track.minElevationM - 1.25;
  const treeLineY = track.minElevationM + profile.treeLineOffset;

  // ── 1. Multi-Tiered Tire Barrier Stacks in Corner Runoff Impact Zones ────────
  pool.resetMatrixScratch('tireStacks');
  const tireColors: number[] = [];
  const tDummy = new THREE.Object3D();
  const tireStep = Math.max(2, Math.round(1.65 / segLen));

  for (let i = 0; i < n; i += tireStep) {
    const s = samples[i];
    const yaw = Math.atan2(s.tangent.x, s.tangent.z);
    for (const side of [-1, 1]) {
      const tMask = side < 0 ? leftTecproMask : rightTecproMask;
      if (!tMask[i]) continue;
      const tOff = safeLateralOffset(side * (runoffHalfWidth - 0.62), s.curvature, 3.0);
      const tx = s.position.x + s.right.x * tOff;
      const tz = s.position.z + s.right.z * tOff;
      tDummy.position.set(tx, s.position.y - 0.04, tz);
      tDummy.rotation.set(0, yaw, 0);
      tDummy.scale.set(1, 1, 1);
      tDummy.updateMatrix();
      pool.pushMatrixScratch('tireStacks', tDummy.matrix);
      // Alternating FIA red / white / dark tire blocks
      const band = Math.floor(i / tireStep) % 4;
      tireColors.push(band === 0 ? 0xdc2626 : band === 1 ? 0xf8fafc : 0x1c1f24);
    }
  }
  const tireScratch = pool.getMatrixScratch('tireStacks');
  if (tireScratch.count > 0) {
    const tireGeo = buildTireStackGeometry(pool);
    const tireMat = pool.getMaterial(
      'prop:tireStack3Tier',
      () => new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85, metalness: 0.04 })
    );
    const tireStacks = pool.acquireInstancedMesh('im:tireStacks', tireGeo, tireMat, tireScratch.count, true);
    const tc = new THREE.Color();
    for (let idx = 0; idx < tireScratch.count; idx++) {
      tireStacks.setMatrixAt(idx, tireScratch.list[idx]);
      tc.setHex(tireColors[idx]);
      tireStacks.setColorAt(idx, tc);
    }
    tireStacks.instanceMatrix.needsUpdate = true;
    if (tireStacks.instanceColor) tireStacks.instanceColor.needsUpdate = true;
    tireStacks.computeBoundingSphere();
    group.add(tireStacks);
  }

  const design = ensureTrackDesign(track);
  const designSamples = design.samples;

  // ── 2. FIA Trackside Marshal Posts Driven by TrackDesign Anchors (with regular spacing backfill) ─
  pool.resetMatrixScratch('marshalPosts');
  pool.resetMatrixScratch('marshalSigns');
  const mDummy = new THREE.Object3D();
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

    mDummy.position.set(mx, groundY, mz);
    mDummy.rotation.set(0, yaw, 0);
    mDummy.scale.set(1, 1, 1);
    mDummy.updateMatrix();
    pool.pushMatrixScratch('marshalPosts', mDummy.matrix);

    mDummy.position.set(mx - s.right.x * side * 0.45, groundY + 2.85, mz - s.right.z * side * 0.45);
    mDummy.rotation.set(0, Math.atan2(s.tangent.x, s.tangent.z), 0);
    mDummy.updateMatrix();
    pool.pushMatrixScratch('marshalSigns', mDummy.matrix);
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
  const marshalPostScratch = pool.getMatrixScratch('marshalPosts');
  if (marshalPostScratch.count > 0) {
    const shelterMat = pool.getMaterial(
      'prop:marshalShelter',
      () => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.72, metalness: 0.15 })
    );
    const posts = pool.acquireInstancedMesh('im:marshalPosts', shelterGeo, shelterMat, marshalPostScratch.count);
    for (let idx = 0; idx < marshalPostScratch.count; idx++) posts.setMatrixAt(idx, marshalPostScratch.list[idx]);
    posts.instanceMatrix.needsUpdate = true;
    posts.computeBoundingSphere();
    group.add(posts);
  }
  const marshalSignScratch = pool.getMatrixScratch('marshalSigns');
  if (marshalSignScratch.count > 0) {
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
    const signs = pool.acquireInstancedMesh('im:marshalSigns', signGeo, signMat, marshalSignScratch.count);
    for (let idx = 0; idx < marshalSignScratch.count; idx++) signs.setMatrixAt(idx, marshalSignScratch.list[idx]);
    signs.instanceMatrix.needsUpdate = true;
    signs.computeBoundingSphere();
    group.add(signs);
  }

  // Service Access Road Pads & Safety Marshal Aprons behind track barriers
  if (marshalPostScratch.count > 0) {
    const padGeo = pool.getGeometry('prop:marshalServicePad', () => {
      const g = new THREE.BoxGeometry(4.4, 0.14, 7.6);
      g.translate(0, 0.05, 0);
      return g;
    });
    const padMat = pool.getMaterial(
      'prop:marshalServicePadMat',
      () => new THREE.MeshStandardMaterial({ map: textures.asphaltMap, color: 0x565f6b, roughness: 0.82 })
    );
    const pads = pool.acquireInstancedMesh('im:marshalServicePads', padGeo, padMat, marshalPostScratch.count);
    for (let idx = 0; idx < marshalPostScratch.count; idx++) {
      pads.setMatrixAt(idx, marshalPostScratch.list[idx]);
    }
    pads.instanceMatrix.needsUpdate = true;
    pads.computeBoundingSphere();
    group.add(pads);
  }

  // ── 3. FIA Braking Distance Marker Boards (200m, 150m, 100m, 50m) + Chevrons + DRS Driven by TrackDesign ─
  const boardGeo = pool.getGeometry('prop:markerBoard', () => new THREE.BoxGeometry(1.24, 1.24, 0.14));
  const boardMats = [
    pool.getMaterial('prop:board200', () => new THREE.MeshStandardMaterial({ map: textures.board200Map, roughness: 0.38 })),
    pool.getMaterial('prop:board150', () => new THREE.MeshStandardMaterial({ map: textures.board150Map, roughness: 0.38 })),
    pool.getMaterial('prop:board100', () => new THREE.MeshStandardMaterial({ map: textures.board100Map, roughness: 0.38 })),
    pool.getMaterial('prop:board50', () => new THREE.MeshStandardMaterial({ map: textures.board50Map, roughness: 0.38 })),
  ];
  const drsBoardMat = pool.getMaterial(
    'prop:drsBoard',
    () => new THREE.MeshStandardMaterial({ map: textures.drsBoardMap, roughness: 0.38 })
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
    const merged = mergeGeometries([footL, footR, pL, pR, braceL, braceR, bezel]);
    footL.dispose();
    footR.dispose();
    pL.dispose();
    pR.dispose();
    braceL.dispose();
    braceR.dispose();
    bezel.dispose();
    return merged;
  });
  const postMat = pool.getMaterial(
    'prop:signPost',
    () => new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.72, roughness: 0.38 })
  );
  const chevGeo = pool.getGeometry('prop:chevron', () => new THREE.BoxGeometry(3.4, 1.45, 0.16));
  const chevMat = pool.getMaterial(
    'prop:chevron',
    () => new THREE.MeshStandardMaterial({ map: textures.chevronMap, roughness: 0.42 })
  );

  const boardScratchKeys = ['board200', 'board150', 'board100', 'board50'] as const;
  boardScratchKeys.forEach((k) => pool.resetMatrixScratch(k));
  pool.resetMatrixScratch('drsBoard');
  pool.resetMatrixScratch('signPosts');
  pool.resetMatrixScratch('chevrons');
  const signDummy = new THREE.Object3D();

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

      signDummy.position.set(bx, bs.position.y + 1.72, bz);
      signDummy.rotation.set(0, yaw, 0);
      signDummy.scale.set(1, 1, 1);
      signDummy.updateMatrix();
      pool.pushMatrixScratch(boardScratchKeys[b.matIdx], signDummy.matrix);

      signDummy.position.set(bx, bs.position.y, bz);
      signDummy.updateMatrix();
      pool.pushMatrixScratch('signPosts', signDummy.matrix);
    }

    const ads = designSamples[turnIdx];
    const apexEdgeW = side < 0 ? ads.halfWidthLeftM + ads.runoffLeftWidthM : ads.halfWidthRightM + ads.runoffRightWidthM;
    const apexOff = side * Math.max(runoffHalfWidth + 0.5, apexEdgeW + 0.35);
    if (isOffsetClearOfTrack(samples, turnIdx, apexOff, trackHalfWidth + 3.2)) {
      const as = samples[turnIdx];
      const ax = as.position.x + as.right.x * apexOff;
      const az = as.position.z + as.right.z * apexOff;
      signDummy.position.set(ax, as.position.y + 1.8, az);
      signDummy.rotation.set(0, Math.atan2(as.tangent.x, as.tangent.z) + side * 0.35, 0);
      signDummy.scale.set(1, 1, 1);
      signDummy.updateMatrix();
      pool.pushMatrixScratch('chevrons', signDummy.matrix);
    }
  };

  if (design.corners.length > 0) {
    for (const corner of design.corners) {
      const speedDrop = corner.targetEntryKmh - corner.targetApexKmh;
      if (speedDrop < 38) continue;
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

  const drsAnchors = design.anchors.filter((a) => a.type === 'drs_board');
  if (drsAnchors.length > 0) {
    for (const anchor of drsAnchors) {
      const dIdx = Math.floor((((anchor.t % 1) + 1) % 1) * n) % n;
      const ds = samples[dIdx];
      const dds = designSamples[dIdx];
      const edgeW = anchor.side < 0 ? dds.halfWidthLeftM : dds.halfWidthRightM;
      const dOff = anchor.side * (edgeW + 2.1);
      if (!isOffsetClearOfTrack(samples, dIdx, dOff, trackHalfWidth + 2)) continue;
      const dx = ds.position.x + ds.right.x * dOff;
      const dz = ds.position.z + ds.right.z * dOff;
      const yaw = Math.atan2(ds.tangent.x, ds.tangent.z);

      signDummy.position.set(dx, ds.position.y + 1.7, dz);
      signDummy.rotation.set(0, yaw, 0);
      signDummy.scale.set(1, 1, 1);
      signDummy.updateMatrix();
      pool.pushMatrixScratch('drsBoard', signDummy.matrix);

      signDummy.position.set(dx, ds.position.y, dz);
      signDummy.updateMatrix();
      pool.pushMatrixScratch('signPosts', signDummy.matrix);
    }
  } else {
    for (const frac of [0.06, 0.48]) {
      const dIdx = Math.floor(n * frac);
      const ds = samples[dIdx];
      const dOff = -(trackHalfWidth + 2.1);
      if (Math.abs(ds.curvature) < 0.0028 && isOffsetClearOfTrack(samples, dIdx, dOff, trackHalfWidth + 2)) {
        const dx = ds.position.x + ds.right.x * dOff;
        const dz = ds.position.z + ds.right.z * dOff;
        const yaw = Math.atan2(ds.tangent.x, ds.tangent.z);

        signDummy.position.set(dx, ds.position.y + 1.7, dz);
        signDummy.rotation.set(0, yaw, 0);
        signDummy.scale.set(1, 1, 1);
        signDummy.updateMatrix();
        pool.pushMatrixScratch('drsBoard', signDummy.matrix);

        signDummy.position.set(dx, ds.position.y, dz);
        signDummy.updateMatrix();
        pool.pushMatrixScratch('signPosts', signDummy.matrix);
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

  const addInstancedGroup = (
    imKey: string,
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    scratchKey: string
  ) => {
    const scratch = pool.getMatrixScratch(scratchKey);
    if (scratch.count === 0) return;
    const im = pool.acquireInstancedMesh(imKey, geo, mat, scratch.count);
    for (let i = 0; i < scratch.count; i++) im.setMatrixAt(i, scratch.list[i]);
    im.instanceMatrix.needsUpdate = true;
    im.computeBoundingSphere();
    group.add(im);
  };
  boardScratchKeys.forEach((key, idx) =>
    addInstancedGroup(`im:${key}`, boardGeo, boardMats[idx], key)
  );
  addInstancedGroup('im:drsBoard', boardGeo, drsBoardMat, 'drsBoard');
  addInstancedGroup('im:signPosts', postGeo, postMat, 'signPosts');
  addInstancedGroup('im:chevrons', chevGeo, chevMat, 'chevrons');

  // Corner Number Marker Boards (T1, T2...) mounted along apex approaches
  if (design.corners.length > 0) {
    const turnBoardGeo = pool.getGeometry('prop:turnNumBoard', () => new THREE.BoxGeometry(0.95, 0.72, 0.1));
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
      const turnMat = pool.getMaterial(`prop:turnNumMat:${labelNum}`, () => {
        const cv = document.createElement('canvas');
        cv.width = 128;
        cv.height = 96;
        const ctx = cv.getContext('2d')!;
        ctx.fillStyle = '#0f172a';
        ctx.fillRect(0, 0, 128, 96);
        ctx.strokeStyle = '#facc15';
        ctx.lineWidth = 6;
        ctx.strokeRect(4, 4, 120, 88);
        ctx.fillStyle = '#facc15';
        ctx.font = '800 44px "JetBrains Mono", monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(`T${labelNum}`, 64, 50);
        const tex = new THREE.CanvasTexture(cv);
        tex.colorSpace = THREE.SRGBColorSpace;
        return new THREE.MeshStandardMaterial({ map: tex, roughness: 0.4 });
      });

      const tx = cs.position.x + cs.right.x * off;
      const tz = cs.position.z + cs.right.z * off;
      const tYaw = Math.atan2(cs.tangent.x, cs.tangent.z);
      const signMesh = new THREE.Mesh(turnBoardGeo, turnMat);
      signMesh.position.set(tx, cs.position.y + 2.35, tz);
      signMesh.rotation.y = tYaw;
      group.add(signMesh);
    }
  }

  // ── 3c. Trackside Barrier Sponsor Hoardings & Pit Entry/Exit Speed Signs ───
  pool.resetMatrixScratch('barrierHoardings');
  const hDummy = new THREE.Object3D();
  const hoardingStep = Math.max(4, Math.round(14.0 / segLen));
  for (let i = 8; i < n - 8; i += hoardingStep) {
    if (bridgeMask[i]) continue;
    const s = samples[i];
    if (Math.abs(s.curvature) > 0.009) continue;
    const d = designSamples[i];
    const yaw = Math.atan2(s.tangent.x, s.tangent.z);
    for (const side of [-1, 1] as const) {
      // Cluster hoardings naturally in 3-board runs separated by gaps
      if (((Math.floor(i / hoardingStep) + (side > 0 ? 2 : 0)) % 5) >= 3) continue;
      const bMask = side < 0 ? leftBarrierMask : rightBarrierMask;
      const tMask = side < 0 ? leftTecproMask : rightTecproMask;
      if (!bMask[i] || tMask[i]) continue;
      const bOff = side < 0 ? -d.barrierLeftOffsetM : d.barrierRightOffsetM;
      const off = safeLateralOffset(bOff - side * 0.06, s.curvature, 3.0);
      if (!isOffsetClearOfTrack(samples, i, off, trackHalfWidth + 2.8)) continue;
      hDummy.position.set(s.position.x + s.right.x * off, s.position.y + 1.44, s.position.z + s.right.z * off);
      // Orient box so long edge (X=6.2m) runs along track tangent: rotate Y by +PI/2
      hDummy.rotation.set(0, yaw + (side < 0 ? Math.PI * 0.5 : -Math.PI * 0.5), 0);
      hDummy.scale.set(1, 1, 1);
      hDummy.updateMatrix();
      pool.pushMatrixScratch('barrierHoardings', hDummy.matrix);
    }
  }
  const hoardingScratch = pool.getMatrixScratch('barrierHoardings');
  if (hoardingScratch.count > 0) {
    const hoardingGeo = pool.getGeometry('prop:barrierHoarding', () => new THREE.BoxGeometry(6.2, 0.72, 0.12));
    const hoardingMat = pool.getMaterial(
      'prop:barrierHoardingMat',
      () => new THREE.MeshStandardMaterial({ map: textures.bannerMap, roughness: 0.46, metalness: 0.14 })
    );
    const hoardings = pool.acquireInstancedMesh('im:barrierHoardings', hoardingGeo, hoardingMat, hoardingScratch.count);
    for (let idx = 0; idx < hoardingScratch.count; idx++) hoardings.setMatrixAt(idx, hoardingScratch.list[idx]);
    hoardings.instanceMatrix.needsUpdate = true;
    hoardings.computeBoundingSphere();
    group.add(hoardings);
  }

  if (design.pitPath.length >= 4) {
    const makePitSignMat = (key: string, title: string, accent: string) =>
      pool.getMaterial(key, () => {
        const cv = document.createElement('canvas');
        cv.width = 256;
        cv.height = 128;
        const ctx = cv.getContext('2d')!;
        ctx.fillStyle = '#0f172a';
        ctx.fillRect(0, 0, 256, 128);
        ctx.fillStyle = accent;
        ctx.fillRect(0, 0, 256, 18);
        ctx.fillRect(0, 110, 256, 18);
        ctx.fillStyle = '#f8fafc';
        ctx.font = '900 40px Inter, system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(title, 128, 66);
        const tex = new THREE.CanvasTexture(cv);
        tex.colorSpace = THREE.SRGBColorSpace;
        return new THREE.MeshStandardMaterial({ map: tex, roughness: 0.36 });
      });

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
    () => new THREE.MeshStandardMaterial({ map: textures.bannerMap, roughness: 0.55 })
  );
  const brMat = pool.getMaterial(
    'prop:bridgeSteel',
    () => new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.74, roughness: 0.34 })
  );
  const gantryMat = pool.getMaterial(
    'prop:gantry',
    () => new THREE.MeshStandardMaterial({ color: 0x16181c, roughness: 0.38, metalness: 0.72 })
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

  for (const frac of [0.34, 0.68]) {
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

      const colGeo = pool.getGeometry('prop:bridgeTrussLeg', () => {
        const legFront = new THREE.BoxGeometry(0.22, 7.6, 0.22);
        legFront.translate(0, 3.8, 0.62);
        const legBack = new THREE.BoxGeometry(0.22, 7.6, 0.22);
        legBack.translate(0, 3.8, -0.62);
        const legOut = new THREE.BoxGeometry(0.22, 7.6, 0.22);
        legOut.translate(0.55, 3.8, 0);
        const diag1 = new THREE.BoxGeometry(0.14, 0.14, 2.15);
        diag1.rotateX(0.86);
        diag1.translate(0, 2.4, 0);
        const diag2 = new THREE.BoxGeometry(0.14, 0.14, 2.15);
        diag2.rotateX(-0.86);
        diag2.translate(0, 4.9, 0);
        const horiz = new THREE.BoxGeometry(0.14, 0.16, 1.35);
        horiz.translate(0, 3.65, 0);
        const g = mergeGeometries([legFront, legBack, legOut, diag1, diag2, horiz]);
        legFront.dispose();
        legBack.dispose();
        legOut.dispose();
        diag1.dispose();
        diag2.dispose();
        horiz.dispose();
        return g;
      });
      const plinthGeo = pool.getGeometry('prop:bridgePlinth', () => new THREE.BoxGeometry(1.65, 1.15, 2.2));
      const brL = new THREE.Mesh(colGeo, brMat);
      brL.position.set(-runoffHalfWidth + 0.85, 0, 0);
      brL.rotation.y = Math.PI;
      const brR = new THREE.Mesh(colGeo, brMat);
      brR.position.set(runoffHalfWidth - 0.85, 0, 0);
      const plL = new THREE.Mesh(plinthGeo, brMat);
      plL.position.set(-runoffHalfWidth + 0.85, 0.57, 0);
      const plR = new THREE.Mesh(plinthGeo, brMat);
      plR.position.set(runoffHalfWidth - 0.85, 0.57, 0);

      const deckGeo = pool.getGeometry(
        'prop:bridgeDeck',
        () => new THREE.BoxGeometry(runoffHalfWidth * 2 - 0.6, 1.75, 2.3)
      );
      const deck = new THREE.Mesh(deckGeo, bannerMat);
      deck.position.set(0, 7.1, 0);
      deck.castShadow = !device.isMobileOrTablet;

      const trimGeo = pool.getGeometry(
        'prop:bridgeTrim',
        () => new THREE.BoxGeometry(runoffHalfWidth * 2 - 0.4, 0.16, 2.42)
      );
      const topTrim = new THREE.Mesh(trimGeo, gantryAccentMat);
      topTrim.position.set(0, 8.02, 0);

      const railBarGeo = pool.getGeometry(
        'prop:bridgeCatwalkRail',
        () => new THREE.BoxGeometry(runoffHalfWidth * 2 - 0.8, 0.12, 0.12)
      );
      const railF = new THREE.Mesh(railBarGeo, brMat);
      railF.position.set(0, 8.65, 1.05);
      const railB = new THREE.Mesh(railBarGeo, brMat);
      railB.position.set(0, 8.65, -1.05);

      brGroup.add(brL, brR, plL, plR, deck, topTrim, railF, railB);
      group.add(brGroup);
    }
  }

  // ── 5. Additional Trackside Corner Grandstands with Shaded Canopies ─────────
  const extraStandSpecs = [
    { frac: 0.24, side: -1, length: 48, key: 'im:crowdExtA', variant: 0 },
    { frac: 0.58, side: 1, length: 56, key: 'im:crowdExtB', variant: 1 },
    { frac: 0.84, side: -1, length: 42, key: 'im:crowdExtC', variant: 2 },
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

    // Populate nearby grassy embankment slope beside each grandstand with casual spectators
    if (!device.isMobileOrTablet && profile.biome !== 'street') {
      const hillSpecGeo = buildCompositeSpectatorGeometry(pool);
      const hillSpecMat = pool.getMaterial(
        'prop:spectator',
        () => new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.82 })
      );
      const bankCount = 18;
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
  }

  // ── 6. Curved Sweeping Silver Tubular Light Poles + Vertical Blue/Orange Banners ─
  pool.resetMatrixScratch('floodPoles');
  pool.resetMatrixScratch('floodLamps');
  pool.resetMatrixScratch('poleBannersBlue');
  pool.resetMatrixScratch('poleBannersOrange');
  const pDummy = new THREE.Object3D();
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
    // Point curved arm inward toward track centerline
    const yaw = Math.atan2(-s.right.x * side, -s.right.z * side);

    pDummy.position.set(px, py, pz);
    pDummy.rotation.set(0, yaw, 0);
    pDummy.scale.set(1, 1, 1);
    pDummy.updateMatrix();
    pool.pushMatrixScratch('floodPoles', pDummy.matrix);

    pDummy.position.set(
      px - s.right.x * side * 2.65,
      py + 10.75,
      pz - s.right.z * side * 2.65
    );
    pDummy.rotation.set(0, yaw, 0);
    pDummy.updateMatrix();
    pool.pushMatrixScratch('floodLamps', pDummy.matrix);

    if (!bridgeMask[i]) {
      pDummy.position.set(
        px - s.right.x * side * 0.78,
        py + 6.3,
        pz - s.right.z * side * 0.78
      );
      pDummy.rotation.set(0, yaw, 0);
      pDummy.updateMatrix();
      pool.pushMatrixScratch(
        poleBannerIdx % 2 === 0 ? 'poleBannersBlue' : 'poleBannersOrange',
        pDummy.matrix
      );
      poleBannerIdx++;
    }
  }

  const { mastGeo, housingGeo, lampGeo, poleBannerGeo } = buildFloodlightGeometries(pool);
  const poleScratch = pool.getMatrixScratch('floodPoles');
  const lampScratch = pool.getMatrixScratch('floodLamps');
  if (poleScratch.count > 0) {
    const mastMat = pool.getMaterial(
      'prop:floodMastMat',
      () => new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.78, roughness: 0.26 })
    );
    const housingMat = pool.getMaterial(
      'prop:floodHousingMat',
      () => new THREE.MeshStandardMaterial({ color: 0xcbd5e1, metalness: 0.68, roughness: 0.3 })
    );

    const masts = pool.acquireInstancedMesh('im:floodPoles', mastGeo, mastMat, poleScratch.count);
    const housings = pool.acquireInstancedMesh('im:floodHousings', housingGeo, housingMat, lampScratch.count);
    const lamps = pool.acquireInstancedMesh(
      'im:floodLamps',
      lampGeo,
      floodlightLampMaterial,
      lampScratch.count
    );

    for (let i = 0; i < poleScratch.count; i++) {
      masts.setMatrixAt(i, poleScratch.list[i]);
      housings.setMatrixAt(i, lampScratch.list[i]);
      lamps.setMatrixAt(i, lampScratch.list[i]);
    }
    masts.instanceMatrix.needsUpdate = true;
    housings.instanceMatrix.needsUpdate = true;
    lamps.instanceMatrix.needsUpdate = true;
    masts.computeBoundingSphere();
    housings.computeBoundingSphere();
    lamps.computeBoundingSphere();
    group.add(masts, housings, lamps);
  }

  const blueBannerScratch = pool.getMatrixScratch('poleBannersBlue');
  if (blueBannerScratch.count > 0) {
    const blueBannerMat = pool.getMaterial(
      'prop:poleBannerBlueMat',
      () => new THREE.MeshStandardMaterial({ map: textures.bannerVerticalBlueMap, roughness: 0.55, metalness: 0.1 })
    );
    const blueBanners = pool.acquireInstancedMesh(
      'im:poleBannersBlue',
      poleBannerGeo,
      blueBannerMat,
      blueBannerScratch.count
    );
    for (let i = 0; i < blueBannerScratch.count; i++) {
      blueBanners.setMatrixAt(i, blueBannerScratch.list[i]);
    }
    blueBanners.instanceMatrix.needsUpdate = true;
    blueBanners.computeBoundingSphere();
    group.add(blueBanners);
  }

  const orangeBannerScratch = pool.getMatrixScratch('poleBannersOrange');
  if (orangeBannerScratch.count > 0) {
    const orangeBannerMat = pool.getMaterial(
      'prop:poleBannerOrangeMat',
      () => new THREE.MeshStandardMaterial({ map: textures.bannerVerticalOrangeMap, roughness: 0.55, metalness: 0.1 })
    );
    const orangeBanners = pool.acquireInstancedMesh(
      'im:poleBannersOrange',
      poleBannerGeo,
      orangeBannerMat,
      orangeBannerScratch.count
    );
    for (let i = 0; i < orangeBannerScratch.count; i++) {
      orangeBanners.setMatrixAt(i, orangeBannerScratch.list[i]);
    }
    orangeBanners.instanceMatrix.needsUpdate = true;
    orangeBanners.computeBoundingSphere();
    group.add(orangeBanners);
  }

  // ── 7. Sculpted Rock Outcrops Along Cuttings & Ridges ───────────────────────
  const { shrubGeo, grassTuftGeo, rockGeo } = buildShrubAndGrassGeometries(pool);
  if (profile.biome === 'alpine' || profile.biome === 'desert' || profile.customTheme === 'canyon') {
    pool.resetMatrixScratch('rockCliffs');
    const rDummy = new THREE.Object3D();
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
      rDummy.position.set(rx, gy - sy * 0.28, rz);
      rDummy.rotation.set(0, detRng(i + 13) * Math.PI * 2, 0);
      rDummy.scale.set(sx, sy, sz);
      rDummy.updateMatrix();
      pool.pushMatrixScratch('rockCliffs', rDummy.matrix);
    }
    const rockScratch = pool.getMatrixScratch('rockCliffs');
    if (rockScratch.count > 0) {
      const rockMat = pool.getMaterial(
        'prop:rockClusterMat',
        () => new THREE.MeshStandardMaterial({ color: profile.cRock, vertexColors: true, roughness: 0.92, flatShading: true })
      );
      rockMat.color.set(profile.cRock);
      const rockMesh = pool.acquireInstancedMesh('im:rockCliffs', rockGeo, rockMat, rockScratch.count);
      for (let idx = 0; idx < rockScratch.count; idx++) rockMesh.setMatrixAt(idx, rockScratch.list[idx]);
      rockMesh.instanceMatrix.needsUpdate = true;
      rockMesh.computeBoundingSphere();
      group.add(rockMesh);
    }
  }

  // ── 8. Organic Grove-Distributed Multi-Species Foliage ──────────────────────
  interface TreeSpot {
    x: number;
    y: number;
    z: number;
    scale: number;
    yaw: number;
    tiltX: number;
    tiltZ: number;
    kind: 'pine' | 'broadleaf' | 'palm';
  }
  const treeSpots: TreeSpot[] = [];
  const shrubSpots: { x: number; y: number; z: number; scale: number; yaw: number }[] = [];
  const grassSpots: { x: number; y: number; z: number; scale: number; yaw: number }[] = [];

  const groveCount =
    profile.biome === 'desert'
      ? device.isMobileOrTablet
        ? 24
        : 40
      : profile.biome === 'street'
        ? device.isMobileOrTablet
          ? 24
          : 42
        : device.isMobileOrTablet
          ? 52
          : 96;

  const treesPerGrove =
    profile.biome === 'desert'
      ? device.isMobileOrTablet
        ? 2
        : 3
      : profile.biome === 'street'
        ? device.isMobileOrTablet
          ? 3
          : 4
        : device.isMobileOrTablet
          ? 5
          : 9;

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

      // Estimate local terrain slope to avoid planting trees on sheer rock cliffs
      const dyX = terrain.sampleHeight(tx + 3, tz) - terrain.sampleHeight(tx - 3, tz);
      const dyZ = terrain.sampleHeight(tx, tz + 3) - terrain.sampleHeight(tx, tz - 3);
      const slopeApprox = Math.hypot(dyX, dyZ) / 6;
      if (slopeApprox > 0.62) continue;

      let kind: TreeSpot['kind'] = 'broadleaf';
      const rKind = detRng(i * 31 + k * 17);
      if (profile.hasPalms && (profile.biome === 'desert' || rKind > 0.62)) {
        kind = 'palm';
      } else if (profile.hasPines && (!profile.hasBroadleaf || ty > treeLineY - 45 || rKind < 0.56)) {
        kind = 'pine';
      } else if (!profile.hasBroadleaf) {
        if (profile.hasPines) kind = 'pine';
        else continue;
      }

      treeSpots.push({
        x: tx,
        y: ty - 0.16,
        z: tz,
        scale: 0.78 + detRng(i * 23 + k * 29) * 0.64,
        yaw: detRng(i * 41 + k * 3) * Math.PI * 2,
        tiltX: (detRng(i * 47 + k) - 0.5) * 0.08,
        tiltZ: (detRng(i * 53 + k) - 0.5) * 0.08,
        kind,
      });

      // Scatter wild shrubs around grove bases (including dry desert scrub on arid circuits)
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

  // Additional sparse desert scrub & rocky verge bushes when desert biome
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

  // Paddock Hospitality Pavilions & Team Trailers tucked neatly behind pit straight
  if (profile.biome !== 'street') {
    pool.resetMatrixScratch('paddockHosp');
    const hDummy = new THREE.Object3D();
    const pitDir = design.pitSide;
    for (let h = 0; h < 4; h++) {
      const idx = (n - 8 + h * 4) % n;
      if (bridgeMask[idx]) continue;
      const s = samples[idx];
      const lat = pitDir * (runoffHalfWidth + 24.5);
      if (!isOffsetClearOfTrack(samples, idx, lat, trackHalfWidth + 18)) continue;
      const hx = s.position.x + s.right.x * lat;
      const hz = s.position.z + s.right.z * lat;
      const hy = Math.max(s.position.y - 0.4, terrain.sampleHeight(hx, hz) - 0.15);
      hDummy.position.set(hx, hy, hz);
      hDummy.rotation.set(0, Math.atan2(s.tangent.x, s.tangent.z), 0);
      hDummy.scale.set(1, 1, 1);
      hDummy.updateMatrix();
      pool.pushMatrixScratch('paddockHosp', hDummy.matrix);
    }
    const hospScratch = pool.getMatrixScratch('paddockHosp');
    if (hospScratch.count > 0) {
      const hospGeo = pool.getGeometry('prop:paddockHosp', () => {
        const body = new THREE.BoxGeometry(6.8, 3.6, 13.5);
        body.translate(0, 1.8, 0);
        const roof = new THREE.BoxGeometry(7.6, 0.35, 14.3);
        roof.translate(0, 3.75, 0);
        const awning = new THREE.BoxGeometry(2.2, 0.14, 12.0);
        awning.translate(-4.1, 2.7, 0);
        const merged = mergeGeometries([
          bakePartForMerge(body, 0xf1f5f9, 0.8, 1.0, 0, 3.6),
          bakePartForMerge(roof, 0x334155, 0.85, 1.0, 3.5, 4.0),
          bakePartForMerge(awning, 0x1e293b, 0.85, 1.0, 2.6, 2.8),
        ]);
        body.dispose();
        roof.dispose();
        awning.dispose();
        return merged;
      });
      const hospMat = pool.getMaterial(
        'prop:paddockHospMat',
        () => new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.48, metalness: 0.25 })
      );
      const hospMesh = pool.acquireInstancedMesh('im:paddockHosp', hospGeo, hospMat, hospScratch.count);
      hospMesh.castShadow = !device.isMobileOrTablet;
      hospMesh.receiveShadow = true;
      for (let idx = 0; idx < hospScratch.count; idx++) hospMesh.setMatrixAt(idx, hospScratch.list[idx]);
      hospMesh.instanceMatrix.needsUpdate = true;
      hospMesh.computeBoundingSphere();
      group.add(hospMesh);
    }
  }

  // Scatter tall grass tufts near verges, embankments & meadow edges (permanent non-desert circuits only)
  if (
    design.venueType !== 'street_circuit' &&
    profile.biome !== 'desert' &&
    profile.customTheme !== 'glacier' &&
    profile.customTheme !== 'caldera'
  ) {
    const tuftTotal = device.isMobileOrTablet ? 160 : 380;
    const tStep = Math.max(1, Math.floor(n / tuftTotal));
    for (let i = 0; i < n; i += tStep) {
      if (bridgeMask[i]) continue;
      const s = samples[i];
      const side = (i & 1) === 0 ? 1 : -1;
      const dist = runoffHalfWidth + 2.2 + detRng(i * 7.7) * 16;
      const gx = s.position.x + s.right.x * side * dist;
      const gz = s.position.z + s.right.z * side * dist;
      if (terrain.sampleTrackDistance(gx, gz) < runoffHalfWidth + 1.4) continue;
      const gy = terrain.sampleHeight(gx, gz);
      if (profile.hasWater && gy < waterY + 0.3) continue;
      grassSpots.push({
        x: gx,
        y: gy - 0.06,
        z: gz,
        scale: 0.75 + detRng(i * 9.3) * 0.65,
        yaw: detRng(i * 11.1) * Math.PI * 2,
      });
    }
  }

  const dummy = new THREE.Object3D();
  const fCol = new THREE.Color();

  // Track marshal LED sign material & drs board material for dynamic signal state updates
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

  // ── Spatial Cell Partitioning & 3-Tier LODs (Near 3D / Mid Low-Poly / Far Impostor Cards) ─
  const CELL_SIZE = 155;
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
    else cell.palms.push(tp);
  }
  for (let i = 0; i < shrubSpots.length; i++) {
    const sp = shrubSpots[i];
    ensureCell(sp.x, sp.z).shrubs.push(sp);
  }

  // Shared pooled geometries & materials
  const pineGeos = buildPineGeometries(pool);
  const broadleafGeos = buildBroadleafGeometries(pool);
  const palmGeos = buildPalmGeometries(pool);
  const midFarGeos = buildMidTreeGeometries(pool);

  const pineTrunkMat = pool.getMaterial(
    'foliage:pineTrunkMat',
    () => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92 })
  );
  const pineCanopyMat = pool.getMaterial('foliage:pineCanopyMat', () =>
    attachWindSwayShader(
      new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.86 }),
      windTimeUniform,
      0.11,
      'pine'
    )
  );
  const broadleafTrunkMat = pool.getMaterial(
    'foliage:broadleafTrunkMat',
    () => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92 })
  );
  const broadleafCanopyMat = pool.getMaterial('foliage:broadleafCanopyMat', () =>
    attachWindSwayShader(
      new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.86 }),
      windTimeUniform,
      0.13,
      'broad'
    )
  );
  const palmTrunkMat = pool.getMaterial(
    'foliage:palmTrunkMat',
    () => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92 })
  );
  const palmFrondMat = pool.getMaterial('foliage:palmFrondMat', () =>
    attachWindSwayShader(
      new THREE.MeshStandardMaterial({
        color: 0xffffff,
        vertexColors: true,
        roughness: 0.78,
        side: THREE.DoubleSide,
      }),
      windTimeUniform,
      0.16,
      'palm'
    )
  );
  const midTreeMat = pool.getMaterial('foliage:midTreeMat', () =>
    attachWindSwayShader(
      new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.88 }),
      windTimeUniform,
      0.08,
      'mid'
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
  const shrubMat = pool.getMaterial(
    'foliage:shrubMat',
    () => new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.88 })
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

  let colorSeed = 0;
  for (const cell of cellMap.values()) {
    if (cell.pines.length > 0) {
      const pCount = cell.pines.length;
      const pTrunks = registerCellIm(cell.nearGroup, pineGeos.trunkGeo, pineTrunkMat, pCount);
      const pCanopies = registerCellIm(cell.nearGroup, pineGeos.canopyGeo, pineCanopyMat, pCount);
      pCanopies.receiveShadow = !device.isMobilePhone;
      const pMid = registerCellIm(cell.midGroup, midFarGeos.pineMidGeo, midTreeMat, pCount);
      const pFar = registerCellIm(cell.farGroup, midFarGeos.pineFarGeo, farImpostorMat, pCount);

      cell.pines.forEach((tp, idx) => {
        colorSeed++;
        dummy.position.set(tp.x, tp.y, tp.z);
        dummy.rotation.set(tp.tiltX, tp.yaw, tp.tiltZ);
        dummy.scale.setScalar(tp.scale);
        dummy.updateMatrix();
        pTrunks.setMatrixAt(idx, dummy.matrix);
        pCanopies.setMatrixAt(idx, dummy.matrix);
        pMid.setMatrixAt(idx, dummy.matrix);
        dummy.rotation.set(0, tp.yaw, 0);
        dummy.updateMatrix();
        pFar.setMatrixAt(idx, dummy.matrix);

        fCol.setRGB(
          0.11 + detRng(colorSeed + 5) * 0.06,
          0.21 + detRng(colorSeed + 19) * 0.09,
          0.11 + detRng(colorSeed + 9) * 0.05
        );
        pCanopies.setColorAt(idx, fCol);
        pMid.setColorAt(idx, fCol);
        fCol.multiplyScalar(0.95);
        pFar.setColorAt(idx, fCol);
      });
      [pTrunks, pCanopies, pMid, pFar].forEach((m) => {
        m.instanceMatrix.needsUpdate = true;
        if (m.instanceColor) m.instanceColor.needsUpdate = true;
        m.computeBoundingSphere();
      });
    }

    if (cell.broadleaf.length > 0) {
      const bCount = cell.broadleaf.length;
      const bTrunks = registerCellIm(cell.nearGroup, broadleafGeos.trunkGeo, broadleafTrunkMat, bCount);
      const bCanopies = registerCellIm(cell.nearGroup, broadleafGeos.canopyGeo, broadleafCanopyMat, bCount);
      bCanopies.receiveShadow = !device.isMobilePhone;
      const bMid = registerCellIm(cell.midGroup, midFarGeos.broadleafMidGeo, midTreeMat, bCount);
      const bFar = registerCellIm(cell.farGroup, midFarGeos.broadleafFarGeo, farImpostorMat, bCount);

      cell.broadleaf.forEach((tp, idx) => {
        colorSeed++;
        dummy.position.set(tp.x, tp.y, tp.z);
        dummy.rotation.set(tp.tiltX, tp.yaw, tp.tiltZ);
        dummy.scale.setScalar(tp.scale);
        dummy.updateMatrix();
        bTrunks.setMatrixAt(idx, dummy.matrix);
        bCanopies.setMatrixAt(idx, dummy.matrix);
        bMid.setMatrixAt(idx, dummy.matrix);
        dummy.rotation.set(0, tp.yaw, 0);
        dummy.updateMatrix();
        bFar.setMatrixAt(idx, dummy.matrix);

        const warmShift = detRng(colorSeed + 41) > 0.74 ? 0.09 : 0;
        fCol.setRGB(
          0.16 + warmShift + detRng(colorSeed + 7) * 0.08,
          0.26 + detRng(colorSeed + 23) * 0.11,
          0.11 + detRng(colorSeed + 13) * 0.05
        );
        bCanopies.setColorAt(idx, fCol);
        bMid.setColorAt(idx, fCol);
        fCol.multiplyScalar(0.95);
        bFar.setColorAt(idx, fCol);
      });
      [bTrunks, bCanopies, bMid, bFar].forEach((m) => {
        m.instanceMatrix.needsUpdate = true;
        if (m.instanceColor) m.instanceColor.needsUpdate = true;
        m.computeBoundingSphere();
      });
    }

    if (cell.palms.length > 0) {
      const pmCount = cell.palms.length;
      const pmTrunks = registerCellIm(cell.nearGroup, palmGeos.trunkGeo, palmTrunkMat, pmCount);
      const pmFronds = registerCellIm(cell.nearGroup, palmGeos.frondGeo, palmFrondMat, pmCount);
      const pmMid = registerCellIm(cell.midGroup, midFarGeos.palmMidGeo, midTreeMat, pmCount);
      const pmFar = registerCellIm(cell.farGroup, midFarGeos.palmFarGeo, farImpostorMat, pmCount);

      cell.palms.forEach((tp, idx) => {
        colorSeed++;
        dummy.position.set(tp.x, tp.y, tp.z);
        dummy.rotation.set(tp.tiltX, tp.yaw, tp.tiltZ);
        dummy.scale.setScalar(tp.scale);
        dummy.updateMatrix();
        pmTrunks.setMatrixAt(idx, dummy.matrix);
        pmFronds.setMatrixAt(idx, dummy.matrix);
        pmMid.setMatrixAt(idx, dummy.matrix);
        dummy.rotation.set(0, tp.yaw, 0);
        dummy.updateMatrix();
        pmFar.setMatrixAt(idx, dummy.matrix);

        fCol.setRGB(
          0.85 + detRng(colorSeed + 3) * 0.2,
          0.9 + detRng(colorSeed + 11) * 0.15,
          0.8 + detRng(colorSeed + 17) * 0.15
        );
        pmFronds.setColorAt(idx, fCol);
        pmMid.setColorAt(idx, fCol);
        pmFar.setColorAt(idx, fCol);
      });
      [pmTrunks, pmFronds, pmMid, pmFar].forEach((m) => {
        m.instanceMatrix.needsUpdate = true;
        if (m.instanceColor) m.instanceColor.needsUpdate = true;
        m.computeBoundingSphere();
      });
    }

    if (cell.shrubs.length > 0) {
      const shrubs = registerCellIm(cell.nearGroup, shrubGeo, shrubMat, cell.shrubs.length);
      cell.shrubs.forEach((sp, idx) => {
        colorSeed++;
        dummy.position.set(sp.x, sp.y, sp.z);
        dummy.rotation.set(0, sp.yaw, 0);
        dummy.scale.setScalar(sp.scale);
        dummy.updateMatrix();
        shrubs.setMatrixAt(idx, dummy.matrix);
        if (profile.biome === 'desert') {
          fCol.setRGB(
            0.34 + detRng(colorSeed + 13) * 0.1,
            0.31 + detRng(colorSeed + 29) * 0.09,
            0.19 + detRng(colorSeed + 37) * 0.06
          );
        } else {
          fCol.setRGB(
            0.14 + detRng(colorSeed + 13) * 0.07,
            0.25 + detRng(colorSeed + 29) * 0.1,
            0.11 + detRng(colorSeed + 37) * 0.05
          );
        }
        shrubs.setColorAt(idx, fCol);
      });
      shrubs.instanceMatrix.needsUpdate = true;
      if (shrubs.instanceColor) shrubs.instanceColor.needsUpdate = true;
      shrubs.computeBoundingSphere();
    }
  }

  if (grassSpots.length > 0) {
    const grassMat = pool.getMaterial(
      'foliage:grassTuftMat',
      () =>
        new THREE.MeshStandardMaterial({
          color: 0xffffff,
          vertexColors: true,
          roughness: 0.86,
          side: THREE.DoubleSide,
        })
    );
    const tufts = pool.acquireInstancedMesh('im:grassTufts', grassTuftGeo, grassMat, grassSpots.length, true);
    grassSpots.forEach((gp, idx) => {
      dummy.position.set(gp.x, gp.y, gp.z);
      dummy.rotation.set(0, gp.yaw, 0);
      dummy.scale.setScalar(gp.scale);
      dummy.updateMatrix();
      tufts.setMatrixAt(idx, dummy.matrix);
      fCol.setRGB(
        0.64 + detRng(idx + 7) * 0.22,
        0.70 + detRng(idx + 19) * 0.18,
        0.58 + detRng(idx + 31) * 0.18
      );
      tufts.setColorAt(idx, fCol);
    });
    tufts.instanceMatrix.needsUpdate = true;
    if (tufts.instanceColor) tufts.instanceColor.needsUpdate = true;
    tufts.computeBoundingSphere();
    group.add(tufts);
  }

  const lodMult = device.isMobileOrTablet ? 0.72 : 1.0;
  const nearMaxSq = (190 * lodMult) * (190 * lodMult);
  const nearMinSq = (165 * lodMult) * (165 * lodMult);
  const midMaxSq = (440 * lodMult) * (440 * lodMult);
  const midMinSq = (400 * lodMult) * (400 * lodMult);
  const farMaxSq = (1650 * lodMult) * (1650 * lodMult);
  const farMinSq = (1560 * lodMult) * (1560 * lodMult);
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

  // Initial LOD state centered around start/finish camera neighborhood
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

