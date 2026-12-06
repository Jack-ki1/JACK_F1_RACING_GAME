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
      { r: 1.75, sx: 1.15, sy: 0.85, sz: 1.1, x: 0, y: 4.75, z: 0, seed: 1.1 },
      { r: 1.38, sx: 1.1, sy: 0.88, sz: 1.05, x: -1.15, y: 4.35, z: 0.45, seed: 2.7 },
      { r: 1.32, sx: 1.08, sy: 0.86, sz: 1.12, x: 1.1, y: 4.4, z: -0.5, seed: 4.3 },
      { r: 1.25, sx: 1.05, sy: 0.9, sz: 1.05, x: 0.25, y: 4.25, z: 1.1, seed: 6.2 },
      { r: 1.28, sx: 1.12, sy: 0.82, sz: 1.02, x: -0.35, y: 5.55, z: -0.25, seed: 8.4 },
      { r: 1.05, sx: 1.0, sy: 0.92, sz: 1.0, x: 0.65, y: 5.35, z: 0.55, seed: 10.1 },
    ];
    const parts: THREE.BufferGeometry[] = [];
    clusters.forEach((c) => {
      const ico = new THREE.IcosahedronGeometry(c.r, 1);
      ico.scale(c.sx, c.sy, c.sz);
      displaceOrganic(ico, 0.24, 0.18, 0.24, c.seed);
      ico.translate(c.x, c.y, c.z);
      parts.push(bakePartForMerge(ico, 0xffffff, 0.54, 1.08, 3.2, 6.4));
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
      const nonIdx = blade.toNonIndexed();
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

function buildCrossImpostorGeo(
  pool: TrackAssetPool,
  key: string,
  width: number,
  height: number,
  trunkHex: number,
  canopyHex: number
): THREE.BufferGeometry {
  return pool.getGeometry(key, () => {
    const p1 = new THREE.PlaneGeometry(width, height, 1, 2);
    p1.translate(0, height * 0.5, 0);
    const p2 = new THREE.PlaneGeometry(width, height, 1, 2);
    p2.rotateY(Math.PI * 0.5);
    p2.translate(0, height * 0.5, 0);

    const paintImpostor = (geo: THREE.BufferGeometry) => {
      const nonIdx = geo.toNonIndexed();
      const pos = nonIdx.attributes.position as THREE.BufferAttribute;
      const col = new Float32Array(pos.count * 3);
      const cTrunk = new THREE.Color(trunkHex);
      const cLeaf = new THREE.Color(canopyHex);
      const cTmp = new THREE.Color();
      for (let i = 0; i < pos.count; i++) {
        const yFrac = Math.max(0, Math.min(1, pos.getY(i) / Math.max(0.1, height)));
        if (yFrac < 0.24) {
          cTmp.copy(cTrunk).multiplyScalar(0.8 + yFrac * 0.6);
        } else {
          cTmp.copy(cLeaf).multiplyScalar(0.62 + (yFrac - 0.24) * 0.62);
        }
        col[i * 3] = cTmp.r;
        col[i * 3 + 1] = cTmp.g;
        col[i * 3 + 2] = cTmp.b;
      }
      nonIdx.setAttribute('color', new THREE.BufferAttribute(col, 3));
      nonIdx.computeVertexNormals();
      for (const k of Object.keys(nonIdx.attributes)) {
        if (k !== 'position' && k !== 'normal' && k !== 'uv' && k !== 'color') {
          nonIdx.deleteAttribute(k);
        }
      }
      return nonIdx;
    };

    const g1 = paintImpostor(p1);
    const g2 = paintImpostor(p2);
    const merged = mergeGeometries([g1, g2]);
    p1.dispose();
    p2.dispose();
    g1.dispose();
    g2.dispose();
    return merged;
  });
}

function buildMidTreeGeometries(pool: TrackAssetPool) {
  const pineMidGeo = pool.getGeometry('foliage:pineMid', () => {
    const trunk = new THREE.CylinderGeometry(0.16, 0.34, 2.4, 5);
    trunk.translate(0, 1.2, 0);
    const cone = new THREE.ConeGeometry(2.25, 7.2, 6, 1);
    cone.translate(0, 5.4, 0);
    const merged = mergeGeometries([
      bakePartForMerge(trunk, 0x452e1e, 0.72, 0.96, 0, 2.4),
      bakePartForMerge(cone, 0xffffff, 0.56, 1.06, 1.8, 9.0),
    ]);
    trunk.dispose();
    cone.dispose();
    return merged;
  });

  const broadleafMidGeo = pool.getGeometry('foliage:broadleafMid', () => {
    const trunk = new THREE.CylinderGeometry(0.22, 0.42, 3.0, 5);
    trunk.translate(0, 1.5, 0);
    const crown = new THREE.IcosahedronGeometry(2.35, 0);
    crown.scale(1.12, 0.85, 1.12);
    crown.translate(0, 4.75, 0);
    const merged = mergeGeometries([
      bakePartForMerge(trunk, 0x523a28, 0.7, 0.96, 0, 3.0),
      bakePartForMerge(crown, 0xffffff, 0.54, 1.06, 2.8, 6.8),
    ]);
    trunk.dispose();
    crown.dispose();
    return merged;
  });

  const palmMidGeo = pool.getGeometry('foliage:palmMid', () => {
    const trunk = new THREE.CylinderGeometry(0.2, 0.32, 7.2, 5);
    trunk.translate(0.18, 3.6, 0);
    const crown1 = new THREE.BoxGeometry(4.6, 0.45, 0.95);
    crown1.translate(0.2, 7.3, 0);
    const crown2 = new THREE.BoxGeometry(0.95, 0.45, 4.6);
    crown2.translate(0.2, 7.3, 0);
    const merged = mergeGeometries([
      bakePartForMerge(trunk, 0x735842, 0.75, 1.0, 0, 7.2),
      bakePartForMerge(crown1, 0x3b7228, 0.72, 1.08, 7.0, 7.6),
      bakePartForMerge(crown2, 0x458531, 0.72, 1.08, 7.0, 7.6),
    ]);
    trunk.dispose();
    crown1.dispose();
    crown2.dispose();
    return merged;
  });

  const pineFarGeo = buildCrossImpostorGeo(pool, 'foliage:pineFar', 4.4, 9.2, 0x402a1b, 0x264b26);
  const broadleafFarGeo = buildCrossImpostorGeo(pool, 'foliage:broadleafFar', 4.8, 7.2, 0x4d3624, 0x375f28);
  const palmFarGeo = buildCrossImpostorGeo(pool, 'foliage:palmFar', 4.8, 8.2, 0x6b513b, 0x457c2d);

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
    const plinth = new THREE.CylinderGeometry(0.36, 0.44, 0.7, 8);
    plinth.translate(0, 0.35, 0);
    const shaft = new THREE.CylinderGeometry(0.12, 0.24, 9.6, 8);
    shaft.translate(0, 5.1, 0);
    const boom = new THREE.BoxGeometry(0.18, 0.22, 1.85);
    boom.rotateX(-0.22);
    boom.translate(0, 9.95, 0.72);
    const merged = mergeGeometries([
      bakePartForMerge(plinth, 0x64748b, 0.85, 1.0, 0, 0.7),
      bakePartForMerge(shaft, 0x475569, 0.9, 1.0, 0.7, 9.9),
      bakePartForMerge(boom, 0x334155, 0.95, 1.0, 9.6, 10.3),
    ]);
    plinth.dispose();
    shaft.dispose();
    boom.dispose();
    return merged;
  });

  const housingGeo = pool.getGeometry('prop:floodHousing', () => {
    const hood = new THREE.BoxGeometry(2.15, 0.56, 0.65);
    hood.rotateX(0.38);
    return hood;
  });

  const lampGeo = pool.getGeometry('prop:floodLampArray', () => {
    const face = new THREE.BoxGeometry(1.92, 0.42, 0.14);
    face.rotateX(0.38);
    face.translate(0, -0.05, 0.28);
    return face;
  });

  return { mastGeo, housingGeo, lampGeo };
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
 * Adds an architectural tiered grandstand with cantilevered steel truss columns, shade canopy,
 * sponsor fascia wall, and seated spectator crowd at (x, y, z) rotated by `yaw`.
 */
function buildGrandstandGroup(
  pool: TrackAssetPool,
  bannerMat: THREE.Material,
  gantryMat: THREE.Material,
  textures: ProceduralTexturePack,
  deviceIsMobile: boolean,
  lengthM: number,
  imPrefix: string
): THREE.Group {
  const standGroup = new THREE.Group();

  const wallGeo = pool.getGeometry(`prop:standWall:${lengthM}`, () => new THREE.BoxGeometry(2.0, 2.1, lengthM));
  const wall = new THREE.Mesh(wallGeo, bannerMat);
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

  // Steel A-frame rear support columns + cantilevered roof truss arms
  const colGeo = pool.getGeometry('prop:standCol', () => new THREE.CylinderGeometry(0.18, 0.22, 10.6, 8));
  const trussArmGeo = pool.getGeometry('prop:standTrussArm', () => new THREE.BoxGeometry(12.2, 0.28, 0.26));
  const colStep = lengthM > 60 ? 11 : 9.5;
  const halfSpan = Math.floor((lengthM - 10) * 0.5);
  for (let cz = -halfSpan; cz <= halfSpan; cz += colStep) {
    const col = new THREE.Mesh(colGeo, gantryMat);
    col.position.set(-11.2, 5.3, cz);
    standGroup.add(col);

    const arm = new THREE.Mesh(trussArmGeo, gantryMat);
    arm.position.set(-6.0, 10.4, cz);
    arm.rotation.z = -0.13;
    standGroup.add(arm);
  }

  // Shaded architectural canopy roof
  const roofGeo = pool.getGeometry(`prop:standRoof:${lengthM}`, () => new THREE.BoxGeometry(13.4, 0.34, lengthM + 2));
  const roofMat = pool.getMaterial(
    'prop:standRoof',
    () => new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.35, metalness: 0.45 })
  );
  const roof = new THREE.Mesh(roofGeo, roofMat);
  roof.position.set(-6.0, 10.65, 0);
  roof.rotation.z = -0.13;
  roof.castShadow = !deviceIsMobile;
  standGroup.add(roof);

  // Canopy front sponsor fascia strip
  const fasciaGeo = pool.getGeometry(`prop:standFascia:${lengthM}`, () => new THREE.BoxGeometry(0.28, 0.85, lengthM + 2));
  const fasciaMat = pool.getMaterial(
    'prop:standFascia',
    () => new THREE.MeshStandardMaterial({ map: textures.bannerMap, roughness: 0.5 })
  );
  const fascia = new THREE.Mesh(fasciaGeo, fasciaMat);
  fascia.position.set(0.45, 9.75, 0);
  standGroup.add(fascia);

  // Multi-color instanced spectator crowd
  const spectatorGeo = pool.getGeometry('prop:spectator', () => new THREE.BoxGeometry(0.46, 0.72, 0.46));
  const spectatorMat = pool.getMaterial(
    'prop:spectator',
    () => new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85 })
  );
  const crowdCount = deviceIsMobile
    ? Math.round(lengthM * 2.1)
    : Math.round(lengthM * 4.4);
  const crowd = pool.acquireInstancedMesh(imPrefix, spectatorGeo, spectatorMat, crowdCount, true);
  const dummy = new THREE.Object3D();
  const palette = [0xef4444, 0x3b82f6, 0xfacc15, 0xf8fafc, 0x10b981, 0xf97316, 0x334155];
  const col = new THREE.Color();
  for (let i = 0; i < crowdCount; i++) {
    const tierIdx = i % tiers;
    const along = ((Math.floor(i / tiers) / (crowdCount / tiers)) - 0.5) * (lengthM - 5) + ((i * 17) % 7 - 3) * 0.08;
    dummy.position.set(-2.0 - tierIdx * 2.0, 2.7 + tierIdx * 0.95, along);
    dummy.updateMatrix();
    crowd.setMatrixAt(i, dummy.matrix);
    col.setHex(palette[i % palette.length]);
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
    const pL = new THREE.BoxGeometry(0.08, 1.7, 0.08);
    pL.translate(-0.42, 0.85, 0);
    const pR = new THREE.BoxGeometry(0.08, 1.7, 0.08);
    pR.translate(0.42, 0.85, 0);
    const merged = mergeGeometries([pL, pR]);
    pL.dispose();
    pR.dispose();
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

      const colGeo = pool.getGeometry('prop:bridgeCol', () => new THREE.BoxGeometry(0.95, 7.6, 1.55));
      const plinthGeo = pool.getGeometry('prop:bridgePlinth', () => new THREE.BoxGeometry(1.5, 1.1, 2.1));
      const brL = new THREE.Mesh(colGeo, brMat);
      brL.position.set(-runoffHalfWidth + 0.85, 3.8, 0);
      const brR = new THREE.Mesh(colGeo, brMat);
      brR.position.set(runoffHalfWidth - 0.85, 3.8, 0);
      const plL = new THREE.Mesh(plinthGeo, brMat);
      plL.position.set(-runoffHalfWidth + 0.85, 0.55, 0);
      const plR = new THREE.Mesh(plinthGeo, brMat);
      plR.position.set(runoffHalfWidth - 0.85, 0.55, 0);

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

      brGroup.add(brL, brR, plL, plR, deck, topTrim);
      group.add(brGroup);
    }
  }

  // ── 5. Additional Trackside Corner Grandstands with Shaded Canopies ─────────
  const extraStandSpecs = [
    { frac: 0.24, side: -1, length: 48, key: 'im:crowdExtA' },
    { frac: 0.58, side: 1, length: 48, key: 'im:crowdExtB' },
    { frac: 0.84, side: -1, length: 48, key: 'im:crowdExtC' },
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
      spec.key
    );
    stand.position.set(gx, groundY, gz);
    const yaw = Math.atan2(s.tangent.x, s.tangent.z) + (spec.side < 0 ? Math.PI : 0);
    stand.rotation.y = yaw;
    group.add(stand);
  }

  // ── 6. Realistic Cantilevered Floodlight Poles ──────────────────────────────
  pool.resetMatrixScratch('floodPoles');
  pool.resetMatrixScratch('floodLamps');
  const pDummy = new THREE.Object3D();
  const poleInterval = Math.max(12, Math.floor(n / 44));

  for (let i = 0; i < n; i += poleInterval) {
    const s = samples[i];
    const side = (i / poleInterval) % 2 === 0 ? 1 : -1;
    const offset = side * (runoffHalfWidth + 1.35);
    if (!isOffsetClearOfTrack(samples, i, offset, trackHalfWidth + 4)) continue;

    const px = s.position.x + s.right.x * offset;
    const pz = s.position.z + s.right.z * offset;
    const py = bridgeMask[i] ? s.position.y - 0.15 : Math.max(s.position.y - 0.2, terrain.sampleHeight(px, pz) - 0.12);
    // Point boom arm inward toward track centerline
    const yaw = Math.atan2(-s.right.x * side, -s.right.z * side);

    pDummy.position.set(px, py, pz);
    pDummy.rotation.set(0, yaw, 0);
    pDummy.scale.set(1, 1, 1);
    pDummy.updateMatrix();
    pool.pushMatrixScratch('floodPoles', pDummy.matrix);

    pDummy.position.set(
      px - s.right.x * side * 1.45,
      py + 10.15,
      pz - s.right.z * side * 1.45
    );
    pDummy.rotation.set(0, yaw, 0);
    pDummy.updateMatrix();
    pool.pushMatrixScratch('floodLamps', pDummy.matrix);
  }

  const { mastGeo, housingGeo, lampGeo } = buildFloodlightGeometries(pool);
  const poleScratch = pool.getMatrixScratch('floodPoles');
  const lampScratch = pool.getMatrixScratch('floodLamps');
  if (poleScratch.count > 0) {
    const mastMat = pool.getMaterial(
      'prop:floodMastMat',
      () => new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.65, roughness: 0.42 })
    );
    const housingMat = pool.getMaterial(
      'prop:floodHousingMat',
      () => new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.72, roughness: 0.35 })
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
        ? 22
        : 36
      : profile.biome === 'street'
        ? device.isMobileOrTablet
          ? 24
          : 40
        : device.isMobileOrTablet
          ? 44
          : 78;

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
          ? 4
          : 7;

  const groveStep = Math.max(2, Math.floor(n / groveCount));
  for (let i = 0; i < n; i += groveStep) {
    if (bridgeMask[i]) continue;
    const s = samples[i];
    const side = (Math.floor(i / groveStep) % 2 === 0 ? 1 : -1) * (detRng(i + 5) > 0.2 ? 1 : -1);
    const centerDist = 26 + detRng(i + 11) * 105;
    const gx = s.position.x + s.right.x * side * centerDist;
    const gz = s.position.z + s.right.z * side * centerDist;

    for (let k = 0; k < treesPerGrove; k++) {
      const ang = detRng(i * 13 + k * 7) * Math.PI * 2;
      const rad = detRng(i * 19 + k * 11) * 26;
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
        scale: 0.78 + detRng(i * 23 + k * 29) * 0.62,
        yaw: detRng(i * 41 + k * 3) * Math.PI * 2,
        tiltX: (detRng(i * 47 + k) - 0.5) * 0.08,
        tiltZ: (detRng(i * 53 + k) - 0.5) * 0.08,
        kind,
      });

      // Scatter wild shrubs around grove bases
      if (profile.biome !== 'desert' && k % 2 === 0) {
        const sx = tx + (detRng(i + k * 61) - 0.5) * 8;
        const sz = tz + (detRng(i + k * 67) - 0.5) * 8;
        if (terrain.sampleTrackDistance(sx, sz) > 16.5) {
          const sy = terrain.sampleHeight(sx, sz);
          if (!profile.hasWater || sy >= waterY + 0.4) {
            shrubSpots.push({
              x: sx,
              y: sy - 0.1,
              z: sz,
              scale: 0.65 + detRng(i + k * 71) * 0.7,
              yaw: detRng(i + k * 79) * Math.PI * 2,
            });
          }
        }
      }
    }
  }

  // Scatter tall grass tufts near verges, embankments & meadow edges (non-desert)
  if (profile.biome !== 'desert' && profile.customTheme !== 'glacier' && profile.customTheme !== 'caldera') {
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
    'foliage:farImpostorMat',
    () =>
      new THREE.MeshStandardMaterial({
        color: 0xffffff,
        vertexColors: true,
        roughness: 0.94,
        side: THREE.DoubleSide,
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
        fCol.setRGB(
          0.14 + detRng(colorSeed + 13) * 0.07,
          0.25 + detRng(colorSeed + 29) * 0.1,
          0.11 + detRng(colorSeed + 37) * 0.05
        );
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

