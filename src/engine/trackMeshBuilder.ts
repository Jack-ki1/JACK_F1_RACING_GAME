import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { resolveRaceSignals } from '../domain/raceSignals';
import { ensureTrackDesign, TrackDesignData } from '../track/TrackDesign';
import { RaceFlagState, TrackData, WeatherMode } from '../types/racing';
import { getDeviceProfile } from './deviceProfile';
import { buildCompositeSpectatorGeometry, populateFoliageAndProps } from './foliageAndProps';
import { ProceduralTexturePack } from './proceduralTextures';
import { RainOcclusionVolume } from './particleSystem';
import { buildTerrainSystem, getCircuitVenueProfile } from './terrainBuilder';
import { TrackAssetPool } from './trackAssetPool';

export interface TrackSceneHandle {
  group: THREE.Group;
  floodlightLampMaterial: THREE.MeshStandardMaterial;
  startLightMaterials: THREE.MeshStandardMaterial[];
  setNightModeFactor: (factor: number) => void;
  setAtmosphere: (
    horizonColor: THREE.Color,
    sunDir: THREE.Vector3,
    sunColor: THREE.Color,
    nightFactor: number,
    cloudCover?: number
  ) => void;
  setWetMode: (wet: boolean) => void;
  setSurfaceEvolution?: (
    wetness: number,
    dryness: number,
    rainIntensity?: number,
    puddleCoverage?: number,
    rippleSpeed?: number
  ) => void;
  setReflectionTexture?: (tex: THREE.Texture | null, vpMatrix?: THREE.Matrix4, strength?: number) => void;
  setReflectionPassActive?: (active: boolean) => void;
  setStartLights: (litCount: number) => void;
  setTrackDebugVisible: (visible: boolean) => void;
  setRaceSignals?: (flagState: RaceFlagState, weather: WeatherMode, drsActive: boolean, timeSec?: number) => void;
  updateTime?: (timeSec: number, cameraPos?: THREE.Vector3) => void;
  sampleTerrainHeight?: (x: number, z: number) => number;
  rainOcclusionVolumes?: RainOcclusionVolume[];
  dispose: () => void;
}

export const TRACK_HALF_WIDTH = 7.2;
export const RUNOFF_HALF_WIDTH = 12.6;

// Pre-computed trigonometric LUT
const TRIG_LUT_SIZE = 4096;
const TRIG_LUT_MASK = TRIG_LUT_SIZE - 1;
const RAD_TO_LUT = TRIG_LUT_SIZE / (Math.PI * 2);
const SIN_LUT = new Float32Array(TRIG_LUT_SIZE);
const COS_LUT = new Float32Array(TRIG_LUT_SIZE);
for (let i = 0; i < TRIG_LUT_SIZE; i++) {
  const angle = (i / TRIG_LUT_SIZE) * Math.PI * 2;
  SIN_LUT[i] = Math.sin(angle);
  COS_LUT[i] = Math.cos(angle);
}
function fastSin(rad: number): number {
  return SIN_LUT[((rad * RAD_TO_LUT) | 0) & TRIG_LUT_MASK];
}
function fastCos(rad: number): number {
  return COS_LUT[((rad * RAD_TO_LUT) | 0) & TRIG_LUT_MASK];
}

/**
 * Clamps inner-corner lateral offset on tight hairpins so adjacent vertices never cross
 * and invert triangles.
 */
function safeLateralOffset(offset: number, curvature: number, minInnerOffset = 1.5): number {
  if (offset * curvature < -0.72) {
    const maxSafe = Math.max(minInnerOffset, 0.72 / Math.max(0.001, Math.abs(curvature)));
    return Math.sign(offset) * Math.min(Math.abs(offset), maxSafe);
  }
  return offset;
}

const _tmpPL = new THREE.Vector3();
const _tmpPR = new THREE.Vector3();
const _tmpC0 = new THREE.Vector3();
const _tmpC1 = new THREE.Vector3();
const _tmpIn0 = new THREE.Vector3();
const _tmpOut0 = new THREE.Vector3();
const _tmpIn1 = new THREE.Vector3();
const _tmpOut1 = new THREE.Vector3();

function buildRibbonGeometry(
  samples: TrackData['samples'],
  offsetLeft: number | ((idx: number) => number),
  offsetRight: number | ((idx: number) => number),
  yOffset: number | ((idx: number) => number),
  uRepeatAlongLength: number,
  mask?: boolean[],
  clampInner = true,
  yOuterDelta: number | ((idx: number) => number) = 0,
  design?: TrackDesignData
): THREE.BufferGeometry {
  const n = samples.length;
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const surfAttr: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= n; i++) {
    const idx = i % n;
    const s = samples[idx];
    const baseL = typeof offsetLeft === 'function' ? offsetLeft(idx) : offsetLeft;
    const baseR = typeof offsetRight === 'function' ? offsetRight(idx) : offsetRight;
    const effL = clampInner ? safeLateralOffset(baseL, s.curvature, 0.8) : baseL;
    const effR = clampInner ? safeLateralOffset(baseR, s.curvature, 0.8) : baseR;
    const yBase = typeof yOffset === 'function' ? yOffset(idx) : yOffset;
    const yOut = typeof yOuterDelta === 'function' ? yOuterDelta(idx) : yOuterDelta;
    const leftDelta = Math.abs(baseL) > Math.abs(baseR) ? yOut : 0;
    const rightDelta = Math.abs(baseR) > Math.abs(baseL) ? yOut : 0;

    _tmpPL.copy(s.position).addScaledVector(s.right, effL);
    _tmpPR.copy(s.position).addScaledVector(s.right, effR);
    _tmpPL.y += yBase + leftDelta;
    _tmpPR.y += yBase + rightDelta;

    positions.push(_tmpPL.x, _tmpPL.y, _tmpPL.z);
    positions.push(_tmpPR.x, _tmpPR.y, _tmpPR.z);

    normals.push(s.normal.x, s.normal.y, s.normal.z);
    normals.push(s.normal.x, s.normal.y, s.normal.z);

    const v = (i / n) * uRepeatAlongLength;
    uvs.push(0, v);
    uvs.push(1, v);

    if (design) {
      const ds = design.samples[idx];
      const normGroove = Math.max(0, Math.min(1, (ds.racingLineLatM + ds.halfWidthLeftM) / Math.max(4, ds.halfWidthLeftM + ds.halfWidthRightM)));
      surfAttr.push(ds.rubberLevel, ds.patchMask, normGroove);
      surfAttr.push(ds.rubberLevel, ds.patchMask, normGroove);
    }
  }

  for (let i = 0; i < n; i++) {
    if (mask && (!mask[i] || !mask[(i + 1) % n])) continue;
    const a = i * 2;
    const b = i * 2 + 1;
    const c = (i + 1) * 2;
    const d = (i + 1) * 2 + 1;
    indices.push(a, b, c);
    indices.push(b, d, c);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  if (design && surfAttr.length > 0) {
    geo.setAttribute('aTrackSurf', new THREE.Float32BufferAttribute(surfAttr, 3));
  }
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

const SWEPT_ROAD_U = [0.0, 0.035, 0.14, 0.32, 0.5, 0.68, 0.86, 0.965, 1.0];
const SWEPT_ROAD_DY = [-0.018, 0.0, 0.0055, 0.0095, 0.011, 0.0095, 0.0055, 0.0, -0.018];
const SWEPT_ROAD_AO = [0.87, 1.02, 1.0, 0.965, 0.945, 0.965, 1.0, 1.02, 0.87];

function buildSweptAsphaltGeometry(
  samples: TrackData['samples'],
  design: TrackDesignData,
  uRepeatAlongLength: number,
  baseYOffset = 0.02
): THREE.BufferGeometry {
  const n = samples.length;
  const cols = SWEPT_ROAD_U.length;
  const totalCols = cols + 2; // + outer vertical physical thickness skirts (left & right -0.085m)
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const surfAttr: number[] = [];
  const crossAoAttr: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= n; i++) {
    const idx = i % n;
    const s = samples[idx];
    const ds = design.samples[idx];
    const effL = -ds.halfWidthLeftM;
    const effR = ds.halfWidthRightM;
    const normGroove = Math.max(
      0,
      Math.min(1, (ds.racingLineLatM + ds.halfWidthLeftM) / Math.max(4, ds.halfWidthLeftM + ds.halfWidthRightM))
    );
    const brakingWeight = ds.cornerPhase === 'entry' ? 1.0 : ds.cornerPhase === 'apex' ? 0.55 : 0.0;
    const camberSin = Math.sin(THREE.MathUtils.clamp(ds.camberRad, -0.1, 0.1) * 0.62);
    const v = (i / n) * uRepeatAlongLength;

    // Left physical 3D asphalt thickness drop-down edge (-0.085m)
    _tmpPL.copy(s.position).addScaledVector(s.right, effL - 0.045);
    _tmpPL.y += baseYOffset + effL * camberSin - 0.088;
    positions.push(_tmpPL.x, _tmpPL.y, _tmpPL.z);
    normals.push(-s.right.x, 0.25, -s.right.z);
    uvs.push(0, v);
    surfAttr.push(ds.rubberLevel, ds.patchMask, normGroove, brakingWeight);
    crossAoAttr.push(0.74);

    for (let c = 0; c < cols; c++) {
      const u = SWEPT_ROAD_U[c];
      const lat = effL + (effR - effL) * u;
      _tmpPL.copy(s.position).addScaledVector(s.right, lat);
      _tmpPL.y += baseYOffset + SWEPT_ROAD_DY[c] + lat * camberSin;

      positions.push(_tmpPL.x, _tmpPL.y, _tmpPL.z);
      normals.push(s.normal.x, s.normal.y, s.normal.z);
      uvs.push(u, v);
      surfAttr.push(ds.rubberLevel, ds.patchMask, normGroove, brakingWeight);
      crossAoAttr.push(SWEPT_ROAD_AO[c]);
    }

    // Right physical 3D asphalt thickness drop-down edge (-0.085m)
    _tmpPL.copy(s.position).addScaledVector(s.right, effR + 0.045);
    _tmpPL.y += baseYOffset + effR * camberSin - 0.088;
    positions.push(_tmpPL.x, _tmpPL.y, _tmpPL.z);
    normals.push(s.right.x, 0.25, s.right.z);
    uvs.push(1, v);
    surfAttr.push(ds.rubberLevel, ds.patchMask, normGroove, brakingWeight);
    crossAoAttr.push(0.74);
  }

  for (let i = 0; i < n; i++) {
    const row0 = i * totalCols;
    const row1 = (i + 1) * totalCols;
    for (let c = 0; c < totalCols - 1; c++) {
      const a = row0 + c;
      const b = row0 + c + 1;
      const cIdx = row1 + c;
      const d = row1 + c + 1;
      indices.push(a, b, cIdx, b, d, cIdx);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute('aTrackSurf', new THREE.Float32BufferAttribute(surfAttr, 4));
  geo.setAttribute('aRoadCrossAO', new THREE.Float32BufferAttribute(crossAoAttr, 1));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function buildProfiledCurbGeometry(
  samples: TrackData['samples'],
  designSamples: TrackDesignData['samples'],
  side: 'left' | 'right',
  uRepeatAlongLength: number,
  mask: boolean[]
): THREE.BufferGeometry {
  const n = samples.length;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const dir = side === 'left' ? -1 : 1;

  for (let i = 0; i <= n; i++) {
    const idx = i % n;
    const s = samples[idx];
    const ds = designSamples[idx];
    const hw = side === 'left' ? ds.halfWidthLeftM : ds.halfWidthRightM;
    const cw = Math.max(0.55, side === 'left' ? ds.curbLeftWidthM : ds.curbRightWidthM);
    const ch = Math.max(0.032, side === 'left' ? ds.curbLeftHeightM : ds.curbRightHeightM);
    const innerBase = dir * (hw - 0.16);

    const mPrev2 = mask[(idx - 2 + n) % n];
    const mPrev1 = mask[(idx - 1 + n) % n];
    const mCurr = mask[idx];
    const mNext1 = mask[(idx + 1) % n];
    const mNext2 = mask[(idx + 2) % n];
    let taper = 1.0;
    if (!mCurr || !mPrev1 || !mNext1) {
      taper = 0.16;
    } else if (!mPrev2 || !mNext2) {
      taper = 0.62;
    }

    const o0 = safeLateralOffset(innerBase, s.curvature, 0.75);
    const o1 = safeLateralOffset(innerBase + dir * (cw * 0.15), s.curvature, 0.75);
    const o2 = safeLateralOffset(innerBase + dir * (cw * 0.48), s.curvature, 0.75);
    const o3 = safeLateralOffset(innerBase + dir * (cw * 0.84), s.curvature, 0.75);
    const o4 = safeLateralOffset(innerBase + dir * cw, s.curvature, 0.75);

    const y0 = 0.008 * taper;
    const y1 = (0.018 + ch * 0.82) * taper;
    const y2 = (0.02 + ch) * taper;
    const y3 = (0.016 + ch * 0.88) * taper;
    const y4 = -0.022;

    const ring =
      side === 'left'
        ? [
            { off: o4, dy: y4, u: 1.0 },
            { off: o3, dy: y3, u: 0.84 },
            { off: o2, dy: y2, u: 0.48 },
            { off: o1, dy: y1, u: 0.15 },
            { off: o0, dy: y0, u: 0.0 },
          ]
        : [
            { off: o0, dy: y0, u: 0.0 },
            { off: o1, dy: y1, u: 0.15 },
            { off: o2, dy: y2, u: 0.48 },
            { off: o3, dy: y3, u: 0.84 },
            { off: o4, dy: y4, u: 1.0 },
          ];

    const v = (i / n) * uRepeatAlongLength;
    for (let k = 0; k < 5; k++) {
      const pt = ring[k];
      _tmpPL.copy(s.position).addScaledVector(s.right, pt.off);
      positions.push(_tmpPL.x, _tmpPL.y + pt.dy, _tmpPL.z);
      uvs.push(pt.u, v);
    }
  }

  for (let i = 0; i < n; i++) {
    if (!mask[i] || !mask[(i + 1) % n]) continue;
    const row0 = i * 5;
    const row1 = (i + 1) * 5;
    for (let k = 0; k < 4; k++) {
      const a = row0 + k;
      const b = row0 + k + 1;
      const c = row1 + k;
      const d = row1 + k + 1;
      indices.push(a, b, c, b, d, c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function buildWallStripGeometry(
  samples: TrackData['samples'],
  lateralOffset: number | ((idx: number) => number),
  height: number,
  thickness: number,
  mask: boolean[],
  vScale: number,
  yBase = 0
): THREE.BufferGeometry {
  const n = samples.length;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const halfT = thickness * 0.5;
  let vertCount = 0;

  for (let i = 0; i < n; i++) {
    if (!mask[i]) continue;
    const s0 = samples[i];
    const nextIdx = (i + 1) % n;
    const s1 = samples[nextIdx];

    const rawOff0 = typeof lateralOffset === 'function' ? lateralOffset(i) : lateralOffset;
    const rawOff1 = typeof lateralOffset === 'function' ? lateralOffset(nextIdx) : lateralOffset;
    const off0 = safeLateralOffset(rawOff0, s0.curvature, 3.0);
    const off1 = safeLateralOffset(rawOff1, s1.curvature, 3.0);

    const isRight = rawOff0 > 0;
    const innerSign = isRight ? -halfT : halfT;
    const outerSign = isRight ? halfT : -halfT;

    _tmpC0.copy(s0.position).addScaledVector(s0.right, off0);
    _tmpC1.copy(s1.position).addScaledVector(s1.right, off1);

    _tmpIn0.copy(_tmpC0).addScaledVector(s0.right, innerSign);
    _tmpOut0.copy(_tmpC0).addScaledVector(s0.right, outerSign);
    _tmpIn1.copy(_tmpC1).addScaledVector(s1.right, innerSign);
    _tmpOut1.copy(_tmpC1).addScaledVector(s1.right, outerSign);

    const base = vertCount;
    const v0 = (i / n) * vScale;
    const v1 = ((i + 1) / n) * vScale;
    const yBot0 = _tmpIn0.y + yBase - 0.16;
    const yBot1 = _tmpIn1.y + yBase - 0.16;
    const yTop0 = _tmpIn0.y + yBase + height;
    const yTop1 = _tmpIn1.y + yBase + height;

    positions.push(
      _tmpIn0.x, yBot0, _tmpIn0.z,
      _tmpIn1.x, yBot1, _tmpIn1.z,
      _tmpIn1.x, yTop1, _tmpIn1.z,
      _tmpIn0.x, yTop0, _tmpIn0.z,
      _tmpOut1.x, yBot1, _tmpOut1.z,
      _tmpOut0.x, yBot0, _tmpOut0.z,
      _tmpOut0.x, yTop0, _tmpOut0.z,
      _tmpOut1.x, yTop1, _tmpOut1.z,
      _tmpIn0.x, yTop0, _tmpIn0.z,
      _tmpIn1.x, yTop1, _tmpIn1.z,
      _tmpOut1.x, yTop1, _tmpOut1.z,
      _tmpOut0.x, yTop0, _tmpOut0.z
    );

    uvs.push(
      v0, 0, v1, 0, v1, 1, v0, 1,
      v1, 0, v0, 0, v0, 1, v1, 1,
      v0, 0, v1, 0, v1, 0.2, v0, 0.2
    );

    if (isRight) {
      // Right barrier: track-facing normal points -right, outer points +right, top points +up
      indices.push(
        base + 0, base + 2, base + 1, base + 0, base + 3, base + 2,
        base + 4, base + 6, base + 5, base + 4, base + 7, base + 6,
        base + 8, base + 10, base + 9, base + 8, base + 11, base + 10
      );
    } else {
      indices.push(
        base + 0, base + 1, base + 2, base + 0, base + 2, base + 3,
        base + 4, base + 5, base + 6, base + 4, base + 6, base + 7,
        base + 8, base + 9, base + 10, base + 8, base + 10, base + 11
      );
    }

    vertCount += 12;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Stepped FIA Armco / Jersey barrier cross-section: chamfered concrete base toe, recessed post channel,
 * protruding galvanized triple-beam rail face, and beveled top cap with verified outward winding on both sides.
 */
function buildProfiledBarrierGeometry(
  samples: TrackData['samples'],
  lateralOffset: (idx: number) => number,
  height: number,
  mask: boolean[],
  vScale: number
): THREE.BufferGeometry {
  const n = samples.length;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  // Cross-section profile points: { latIn (positive = toward track), dy, vTex }
  const profilePts = [
    { latIn: 0.24, dy: -0.18, vTex: 0.0 },    // buried toe
    { latIn: 0.16, dy: 0.24, vTex: 0.22 },    // chamfered concrete plinth top
    { latIn: 0.08, dy: 0.30, vTex: 0.28 },    // recessed flange below rail
    { latIn: 0.15, dy: 0.38, vTex: 0.34 },    // lower Armco beam edge
    { latIn: 0.15, dy: height - 0.04, vTex: 0.94 }, // upper Armco beam edge
    { latIn: 0.04, dy: height + 0.03, vTex: 1.0 },  // beveled top rail lip
    { latIn: -0.16, dy: height + 0.03, vTex: 0.88 }, // top back
    { latIn: -0.16, dy: -0.18, vTex: 0.0 },   // buried back base
  ];
  const pCount = profilePts.length;
  const _p0 = new THREE.Vector3();
  const _p1 = new THREE.Vector3();
  const _p2 = new THREE.Vector3();
  const _p3 = new THREE.Vector3();

  for (let i = 0; i < n; i++) {
    if (!mask[i]) continue;
    const s0 = samples[i];
    const nextIdx = (i + 1) % n;
    const s1 = samples[nextIdx];
    const rawOff0 = lateralOffset(i);
    const rawOff1 = lateralOffset(nextIdx);
    const off0 = safeLateralOffset(rawOff0, s0.curvature, 3.0);
    const off1 = safeLateralOffset(rawOff1, s1.curvature, 3.0);

    const isRight = rawOff0 > 0;
    const inDir = isRight ? -1 : 1;
    const u0 = (i / n) * vScale;
    const u1 = ((i + 1) / n) * vScale;

    for (let k = 0; k < pCount - 1; k++) {
      const aSpec = profilePts[k];
      const bSpec = profilePts[k + 1];

      _p0.copy(s0.position).addScaledVector(s0.right, off0 + inDir * aSpec.latIn);
      _p1.copy(s1.position).addScaledVector(s1.right, off1 + inDir * aSpec.latIn);
      _p2.copy(s1.position).addScaledVector(s1.right, off1 + inDir * bSpec.latIn);
      _p3.copy(s0.position).addScaledVector(s0.right, off0 + inDir * bSpec.latIn);

      const base = positions.length / 3;
      positions.push(
        _p0.x, _p0.y + aSpec.dy, _p0.z,
        _p1.x, _p1.y + aSpec.dy, _p1.z,
        _p2.x, _p2.y + bSpec.dy, _p2.z,
        _p3.x, _p3.y + bSpec.dy, _p3.z
      );
      uvs.push(u0, aSpec.vTex, u1, aSpec.vTex, u1, bSpec.vTex, u0, bSpec.vTex);

      if (isRight) {
        indices.push(base + 0, base + 2, base + 1, base + 0, base + 3, base + 2);
      } else {
        indices.push(base + 0, base + 1, base + 2, base + 0, base + 2, base + 3);
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function isOffsetClearOfTrack(
  samples: TrackData['samples'],
  idx: number,
  lateralOffset: number,
  minClearance: number
): boolean {
  const s = samples[idx];
  const eff = safeLateralOffset(lateralOffset, s.curvature, 3.0);
  const px = s.position.x + s.right.x * eff;
  const py = s.position.y;
  const pz = s.position.z + s.right.z * eff;

  const n = samples.length;
  const minDistSq = minClearance * minClearance;
  for (let j = 0; j < n; j += 2) {
    const diff = Math.min(Math.abs(j - idx), n - Math.abs(j - idx));
    if (diff < 12) continue;
    const other = samples[j];
    if (Math.abs(other.position.y - py) > 4.0) continue;
    const dx = other.position.x - px;
    const dz = other.position.z - pz;
    if (dx * dx + dz * dz < minDistSq) return false;
  }
  return true;
}

function buildTrackDebugOverlay(
  track: TrackData,
  design: TrackDesignData,
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T,
  trackMat: <T extends THREE.Material>(m: T) => T
): THREE.Group {
  const dbgGroup = new THREE.Group();
  dbgGroup.visible = false;
  const samples = track.samples;
  const n = samples.length;
  const dsArr = design.samples;

  // 1. Legal white boundary ribbons & center/racing lines
  const makeLine = (
    calcPt: (i: number, out: THREE.Vector3) => void,
    colorHex: number,
    yLift: number
  ) => {
    const pts: number[] = [];
    const tmp = new THREE.Vector3();
    for (let i = 0; i <= n; i += 2) {
      calcPt(i % n, tmp);
      pts.push(tmp.x, tmp.y + yLift, tmp.z);
    }
    const geo = trackGeo(new THREE.BufferGeometry());
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    const mat = trackMat(new THREE.LineBasicMaterial({ color: colorHex, depthTest: true }));
    return new THREE.Line(geo, mat);
  };

  dbgGroup.add(
    makeLine((i, o) => o.copy(samples[i].position), 0xe2e8f0, 0.24),
    makeLine(
      (i, o) => o.copy(samples[i].position).addScaledVector(samples[i].right, -dsArr[i].legalLeftM),
      0xfacc15,
      0.26
    ),
    makeLine(
      (i, o) => o.copy(samples[i].position).addScaledVector(samples[i].right, dsArr[i].legalRightM),
      0xfacc15,
      0.26
    ),
    makeLine(
      (i, o) => o.copy(samples[i].position).addScaledVector(samples[i].right, dsArr[i].racingLineLatM),
      0x22c55e,
      0.28
    )
  );

  // 2. Corner Phase colored strip (straight = slate, entry = amber, apex = rose, exit = cyan)
  const phasePos: number[] = [];
  const phaseCol: number[] = [];
  const col = new THREE.Color();
  for (let i = 0; i < n; i += 2) {
    const sp = samples[i];
    const spNext = samples[(i + 2) % n];
    const ds = dsArr[i];
    if (ds.cornerPhase === 'apex') col.setHex(0xf43f5e);
    else if (ds.cornerPhase === 'entry') col.setHex(0xf59e0b);
    else if (ds.cornerPhase === 'exit') col.setHex(0x06b6d4);
    else col.setHex(0x64748b);

    phasePos.push(sp.position.x, sp.position.y + 0.34, sp.position.z);
    phasePos.push(spNext.position.x, spNext.position.y + 0.34, spNext.position.z);
    phaseCol.push(col.r, col.g, col.b, col.r, col.g, col.b);
  }
  const phaseGeo = trackGeo(new THREE.BufferGeometry());
  phaseGeo.setAttribute('position', new THREE.Float32BufferAttribute(phasePos, 3));
  phaseGeo.setAttribute('color', new THREE.Float32BufferAttribute(phaseCol, 3));
  const phaseMat = trackMat(new THREE.LineBasicMaterial({ vertexColors: true }));
  dbgGroup.add(new THREE.LineSegments(phaseGeo, phaseMat));

  // 3. Pit path debug line
  if (design.pitPath.length >= 2) {
    const pitPts: THREE.Vector3[] = [];
    for (const node of design.pitPath) {
      const idx = Math.floor((((node.sRatio % 1) + 1) % 1) * n) % n;
      const sp = samples[idx];
      pitPts.push(
        new THREE.Vector3()
          .copy(sp.position)
          .addScaledVector(sp.right, node.lateralOffsetM)
          .add(new THREE.Vector3(0, 0.38, 0))
      );
    }
    const pitCurve = new THREE.CatmullRomCurve3(pitPts, false, 'centripetal', 0.4);
    const pitGeo = trackGeo(new THREE.BufferGeometry().setFromPoints(pitCurve.getPoints(48)));
    const pitMat = trackMat(new THREE.LineBasicMaterial({ color: 0xf97316 }));
    dbgGroup.add(new THREE.Line(pitGeo, pitMat));
  }

  return dbgGroup;
}

export function buildTrackScene(
  track: TrackData,
  textures: ProceduralTexturePack,
  externalPool?: TrackAssetPool
): TrackSceneHandle {
  const pool = externalPool ?? new TrackAssetPool();
  const group = new THREE.Group();
  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];
  const profile = getCircuitVenueProfile(track.circuit);

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geometries.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    materials.push(m);
    return m;
  };

  const device = getDeviceProfile();
  const design = ensureTrackDesign(track);
  const designSamples = design.samples;
  const samples = track.samples;
  const n = samples.length;
  const segLen = track.totalLength / n;

  const dilate = (mask: boolean[], radius: number) => {
    const out = [...mask];
    for (let i = 0; i < n; i++) {
      if (mask[i]) {
        for (let d = -radius; d <= radius; d++) {
          out[(i + d + n) % n] = true;
        }
      }
    }
    return out;
  };

  // Pre-compute Multi-Level Overpass Viaduct Bridge Mask (needed by terrain cuttings/underpasses)
  const rawBridgeMask = new Array<boolean>(n).fill(false);
  const bridgeFloorY = new Float32Array(n).fill(track.minElevationM - 1.2);
  for (let i = 0; i < n; i++) {
    const sp = samples[i].position;
    let minOtherY = Infinity;
    for (let j = 0; j < n; j += 2) {
      const diff = Math.min(Math.abs(j - i), n - Math.abs(j - i));
      if (diff < 16) continue;
      const op = samples[j].position;
      const dx = op.x - sp.x;
      if (dx > 68 || dx < -68) continue;
      const dz = op.z - sp.z;
      if (dz > 68 || dz < -68) continue;
      if (dx * dx + dz * dz < 68 * 68 && op.y < minOtherY) {
        minOtherY = op.y;
      }
    }
    if (sp.y - minOtherY > 6.0) {
      rawBridgeMask[i] = true;
      bridgeFloorY[i] = minOtherY;
    }
  }
  const bridgeMask = dilate(rawBridgeMask, 5);
  let hasBridge = false;
  for (let i = 0; i < n; i++) {
    if (bridgeMask[i]) {
      hasBridge = true;
      if (!rawBridgeMask[i]) {
        for (let d = 1; d <= 5; d++) {
          const prev = (i - d + n) % n;
          const next = (i + d) % n;
          if (rawBridgeMask[prev]) {
            bridgeFloorY[i] = bridgeFloorY[prev];
            break;
          }
          if (rawBridgeMask[next]) {
            bridgeFloorY[i] = bridgeFloorY[next];
            break;
          }
        }
      }
    }
  }

  // 1. Sculpted Multi-Tiered 3D Terrain Mesh + Geological Mountain Horizon + Multi-Texture Splatting
  const terrain = buildTerrainSystem(track, profile, textures, bridgeMask);
  group.add(terrain.mesh);

  const rainOcclusionVolumes: RainOcclusionVolume[] = [];
  if (hasBridge) {
    for (let i = 0; i < n; i += 2) {
      if (!bridgeMask[i]) continue;
      const sp = samples[i];
      const ds = designSamples[i];
      const halfW = (ds.halfWidthLeftM + ds.halfWidthRightM) * 0.5 + 2.4;
      const yaw = Math.atan2(sp.tangent.x, sp.tangent.z);
      rainOcclusionVolumes.push({
        x: sp.position.x,
        z: sp.position.z,
        minY: bridgeFloorY[i] - 1.2,
        maxY: sp.position.y - 0.12,
        halfW,
        halfD: 9.0,
        cosY: Math.cos(yaw),
        sinY: Math.sin(yaw),
      });
    }
  }

  const waterTimeUniform = { value: 0 };
  const waterSunDirUniform = { value: new THREE.Vector3(0.45, 0.72, 0.5) };
  const waterSunColorUniform = { value: new THREE.Color(0xfff1d6) };
  const waterHorizonUniform = { value: new THREE.Color(0xa6cbe3) };
  const waterNightUniform = { value: 0 };
  const cloudCoverUniform = { value: 0.25 };

  // 1a-water. Animated Coastal Ocean / Harbor / Caldera Plane with Fresnel & Wave Normals
  if (profile.hasWater) {
    const waterSize = track.bounds.radius * 3.8;
    const waterGeo = trackGeo(new THREE.PlaneGeometry(waterSize, waterSize, 1, 1));
    waterGeo.rotateX(-Math.PI / 2);
    const isCaldera = profile.customTheme === 'caldera';
    const isGlacier = profile.customTheme === 'glacier';
    const waterMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: profile.waterColor,
        emissive: profile.waterEmissive,
        emissiveIntensity: isCaldera ? 0.85 : profile.waterEmissiveIntensity,
        roughness: isCaldera ? 0.42 : isGlacier ? 0.16 : 0.08,
        metalness: isCaldera ? 0.12 : 0.35,
        envMapIntensity: isCaldera ? 0.65 : 1.55,
      })
    );
    waterMat.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = waterTimeUniform;
      shader.uniforms.uSunDir = waterSunDirUniform;
      shader.uniforms.uSunColor = waterSunColorUniform;
      shader.uniforms.uHorizonColor = waterHorizonUniform;
      shader.uniforms.uNightFactor = waterNightUniform;
      shader.uniforms.uCaldera = { value: isCaldera ? 1.0 : 0.0 };
      shader.uniforms.uTrackCenter = { value: new THREE.Vector2(track.bounds.centerX, track.bounds.centerZ) };
      shader.uniforms.uTrackRadius = { value: Math.max(90, track.bounds.radius) };

      shader.uniforms.uIsMobile = { value: device.isMobileOrTablet ? 1.0 : 0.0 };

      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
varying vec3 vWaterWPos;`
        )
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
vWaterWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;`
        );

      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
uniform float uTime;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uHorizonColor;
uniform float uNightFactor;
uniform float uCaldera;
uniform float uIsMobile;
uniform vec2 uTrackCenter;
uniform float uTrackRadius;
varying vec3 vWaterWPos;

float wHash(vec2 p) {
  p = fract(p * vec2(127.1, 311.7));
  p += dot(p, p + 19.19);
  return fract(p.x * p.y);
}

float wNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(wHash(i), wHash(i + vec2(1.0, 0.0)), u.x),
    mix(wHash(i + vec2(0.0, 1.0)), wHash(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

float waterWaveHeight(vec2 xz, float t) {
  float w1 = sin(xz.x * 0.14 + xz.y * 0.09 + t * 1.15) * 0.12;
  float w2 = sin(xz.x * -0.11 + xz.y * 0.19 - t * 1.45) * 0.08;
  if (uIsMobile > 0.5) {
    return w1 + w2;
  }
  float w3 = wNoise(xz * 0.28 + vec2(t * 0.42, -t * 0.31)) * 0.22;
  float w4 = wNoise(xz * 0.88 - vec2(t * 0.65, t * 0.52)) * 0.07;
  return w1 + w2 + w3 + w4;
}`
        )
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
float distFromCircuit = length(vWaterWPos.xz - uTrackCenter) / uTrackRadius;
if (uCaldera > 0.5) {
  float crust = smoothstep(0.32, 0.68, wNoise(vWaterWPos.xz * 0.09 + vec2(uTime * 0.04, 0.0)));
  vec3 basalt = vec3(0.055, 0.048, 0.052);
  vec3 magma = vec3(0.55, 0.12, 0.02);
  diffuseColor.rgb = mix(magma, basalt, crust);
} else {
  float shallowBand = 1.0 - smoothstep(0.65, 1.65, distFromCircuit);
  vec3 deepTint = diffuseColor.rgb * vec3(0.55, 0.68, 0.84);
  vec3 shallowTint = diffuseColor.rgb * vec3(0.85, 1.12, 1.06);
  diffuseColor.rgb = mix(deepTint, shallowTint, shallowBand * 0.72);
}`
        )
        .replace(
          '#include <normal_fragment_maps>',
          `#include <normal_fragment_maps>
if (uCaldera < 0.5) {
  float epsW = uIsMobile > 0.5 ? 0.55 : 0.35;
  float hC = waterWaveHeight(vWaterWPos.xz, uTime);
  float hX = waterWaveHeight(vWaterWPos.xz + vec2(epsW, 0.0), uTime);
  float hZ = waterWaveHeight(vWaterWPos.xz + vec2(0.0, epsW), uTime);
  float waveAmp = 0.24;
  vec3 wWaterN = normalize(vec3((hC - hX) * waveAmp / epsW, 1.0, (hC - hZ) * waveAmp / epsW));
  normal = normalize((viewMatrix * vec4(wWaterN, 0.0)).xyz);
}`
        )
        .replace(
          '#include <roughnessmap_fragment>',
          `#include <roughnessmap_fragment>
if (uCaldera < 0.5) {
  float windGust = wNoise(vWaterWPos.xz * 0.022 + vec2(uTime * 0.06, -uTime * 0.04));
  roughnessFactor = clamp(roughnessFactor + (windGust - 0.5) * 0.11, 0.04, 0.28);
}`
        )
        .replace(
          '#include <emissivemap_fragment>',
          `#include <emissivemap_fragment>
vec3 viewDirW = normalize(cameraPosition - vWaterWPos);
if (uCaldera > 0.5) {
  float crack = 1.0 - smoothstep(0.18, 0.44, wNoise(vWaterWPos.xz * 0.11 + vec2(uTime * 0.045, -uTime * 0.03)));
  totalEmissiveRadiance = vec3(1.15, 0.26, 0.04) * crack * (0.75 + 0.25 * sin(uTime * 1.4));
} else {
  float epsF = uIsMobile > 0.5 ? 0.55 : 0.35;
  float hFC = waterWaveHeight(vWaterWPos.xz, uTime);
  float hFX = waterWaveHeight(vWaterWPos.xz + vec2(epsF, 0.0), uTime);
  float hFZ = waterWaveHeight(vWaterWPos.xz + vec2(0.0, epsF), uTime);
  vec3 wSurfN = normalize(vec3((hFC - hFX) * 0.24 / epsF, 1.0, (hFC - hFZ) * 0.24 / epsF));
  float fresnel = pow(1.0 - max(dot(viewDirW, wSurfN), 0.0), 4.2);
  vec3 reflSky = mix(uHorizonColor * 0.72, uHorizonColor * 1.05, fresnel);
  vec3 sunDirN = normalize(uSunDir);
  vec3 halfV = normalize(sunDirN + viewDirW);
  float sunSpec = pow(max(dot(wSurfN, halfV), 0.0), uIsMobile > 0.5 ? 90.0 : 190.0) * (1.0 - uNightFactor * 0.75);
  totalEmissiveRadiance += reflSky * fresnel * (0.48 - uNightFactor * 0.24) + uSunColor * sunSpec * 1.35;
}`
        );
    };
    const waterMesh = new THREE.Mesh(waterGeo, waterMat);
    waterMesh.position.set(
      isCaldera || isGlacier
        ? track.bounds.centerX
        : track.bounds.centerX + track.bounds.radius * 1.48,
      track.minElevationM - 1.25,
      isCaldera || isGlacier
        ? track.bounds.centerZ
        : track.bounds.centerZ - track.bounds.radius * 0.45
    );
    waterMesh.receiveShadow = true;
    group.add(waterMesh);
  }

  // 1b. Continuous Verge Apron Skirt driven directly by TrackDesign per-sample widths
  const vergeRepeat = track.totalLength / 10;
  const leftVergeGeo = trackGeo(
    buildRibbonGeometry(
      samples,
      (i) => -(designSamples[i].halfWidthLeftM + designSamples[i].runoffLeftWidthM + 4.4),
      (i) => -(designSamples[i].halfWidthLeftM - 0.15),
      -0.022,
      vergeRepeat,
      undefined,
      true,
      -0.32
    )
  );
  const rightVergeGeo = trackGeo(
    buildRibbonGeometry(
      samples,
      (i) => designSamples[i].halfWidthRightM - 0.15,
      (i) => designSamples[i].halfWidthRightM + designSamples[i].runoffRightWidthM + 4.4,
      -0.022,
      vergeRepeat,
      undefined,
      true,
      -0.32
    )
  );
  const vergeMatOpts: THREE.MeshStandardMaterialParameters = {
    map: textures.vergeMap,
    color: profile.vergeTint,
    roughness: 0.92,
    metalness: 0.01,
    polygonOffset: true,
    polygonOffsetFactor: 1,
    polygonOffsetUnits: 1,
  };
  if (!device.isMobilePhone) {
    vergeMatOpts.normalMap = textures.terrainNormalMap;
    vergeMatOpts.normalScale = new THREE.Vector2(0.45, 0.45);
  }
  const vergeMat = trackMat(new THREE.MeshStandardMaterial(vergeMatOpts));
  const leftVerge = new THREE.Mesh(leftVergeGeo, vergeMat);
  const rightVerge = new THREE.Mesh(rightVergeGeo, vergeMat);
  leftVerge.receiveShadow = true;
  rightVerge.receiveShadow = true;
  group.add(leftVerge, rightVerge);

  // 1c. Organic Outer Soil & Loam Transition Skirt feathering runoff boundaries smoothly into terrain
  const soilMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: textures.soilDirtMap,
      normalMap: device.isMobilePhone ? undefined : textures.terrainNormalMap,
      normalScale: new THREE.Vector2(0.55, 0.55),
      color: profile.biome === 'desert' ? 0xd2b48c : 0xa39784,
      roughness: 0.94,
      metalness: 0.01,
      polygonOffset: true,
      polygonOffsetFactor: 2,
      polygonOffsetUnits: 2,
    })
  );
  const makeSoilOuterDelta = (sideDir: -1 | 1) => (idx: number) => {
    const s = samples[idx];
    const d = designSamples[idx];
    const hw = sideDir < 0 ? d.halfWidthLeftM : d.halfWidthRightM;
    const ro = sideDir < 0 ? d.runoffLeftWidthM : d.runoffRightWidthM;
    const lat = safeLateralOffset(sideDir * (hw + ro + 7.4), s.curvature, 0.8);
    const wx = s.position.x + s.right.x * lat;
    const wz = s.position.z + s.right.z * lat;
    const hDiff = terrain.sampleHeight(wx, wz) - s.position.y - 0.04;
    return THREE.MathUtils.clamp(hDiff, -0.95, 0.35);
  };
  const leftSoilGeo = trackGeo(
    buildRibbonGeometry(
      samples,
      (i) => -(designSamples[i].halfWidthLeftM + designSamples[i].runoffLeftWidthM + 7.4),
      (i) => -(designSamples[i].halfWidthLeftM + designSamples[i].runoffLeftWidthM + 1.4),
      -0.05,
      track.totalLength / 8,
      undefined,
      true,
      makeSoilOuterDelta(-1)
    )
  );
  const rightSoilGeo = trackGeo(
    buildRibbonGeometry(
      samples,
      (i) => designSamples[i].halfWidthRightM + designSamples[i].runoffRightWidthM + 1.4,
      (i) => designSamples[i].halfWidthRightM + designSamples[i].runoffRightWidthM + 7.4,
      -0.05,
      track.totalLength / 8,
      undefined,
      true,
      makeSoilOuterDelta(1)
    )
  );
  const leftSoilMesh = new THREE.Mesh(leftSoilGeo, soilMat);
  const rightSoilMesh = new THREE.Mesh(rightSoilGeo, soilMat);
  leftSoilMesh.receiveShadow = true;
  rightSoilMesh.receiveShadow = true;
  group.add(leftSoilMesh, rightSoilMesh);

  // 2. TrackDesign Multi-Subdivision Swept Asphalt Ribbon (camber, physical 3D slab edge, world-space ripples & planar reflection)
  const vRepeatAsphalt = track.totalLength / 14;
  const asphaltGeo = trackGeo(
    buildSweptAsphaltGeometry(samples, design, vRepeatAsphalt, 0.02)
  );
  const neutralReflTex = new THREE.DataTexture(new Uint8Array([32, 38, 48, 255]), 1, 1, THREE.RGBAFormat);
  neutralReflTex.needsUpdate = true;
  const wetUniform = { value: 0 };
  const drynessUniform = { value: 1 };
  const rainIntensityUniform = { value: 0 };
  const puddleCoverageUniform = { value: 0 };
  const rippleSpeedUniform = { value: 0 };
  const reflMapUniform: { value: THREE.Texture } = { value: neutralReflTex };
  const reflVPUniform = { value: new THREE.Matrix4() };
  const reflStrengthUniform = { value: 0 };
  const asphaltMatOpts: THREE.MeshStandardMaterialParameters = {
    map: textures.asphaltMap,
    roughness: 0.78,
    metalness: 0.06,
    envMapIntensity: 1.0,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  };
  if (!device.isMobilePhone) {
    asphaltMatOpts.normalMap = textures.asphaltNormalMap;
    asphaltMatOpts.normalScale = new THREE.Vector2(0.58, 0.58);
    asphaltMatOpts.roughnessMap = textures.asphaltRoughnessMap;
  }
  const asphaltMat = trackMat(new THREE.MeshStandardMaterial(asphaltMatOpts));
  asphaltMat.customProgramCacheKey = () => 'asphalt-dynamic-evo-v5-sdf';
  asphaltMat.onBeforeCompile = (shader) => {
    shader.uniforms.uWetness = wetUniform;
    shader.uniforms.uDryness = drynessUniform;
    shader.uniforms.uRainIntensity = rainIntensityUniform;
    shader.uniforms.uPuddleCoverage = puddleCoverageUniform;
    shader.uniforms.uRippleSpeed = rippleSpeedUniform;
    shader.uniforms.uReflectionMap = reflMapUniform;
    shader.uniforms.uReflVP = reflVPUniform;
    shader.uniforms.uReflStrength = reflStrengthUniform;
    shader.uniforms.uTime = waterTimeUniform;
    shader.uniforms.uSunDir = waterSunDirUniform;
    shader.uniforms.uSunColor = waterSunColorUniform;
    shader.uniforms.uHorizonColor = waterHorizonUniform;
    shader.uniforms.uNightFactor = waterNightUniform;
    shader.uniforms.uCloudCover = cloudCoverUniform;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
attribute vec4 aTrackSurf;
attribute float aRoadCrossAO;
varying vec2 vTrackUv;
varying vec3 vTrackWPos;
varying vec3 vTrackWNorm;
varying vec4 vTrackSurf;
varying float vRoadCrossAO;`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
vTrackUv = uv;
vTrackSurf = aTrackSurf;
vRoadCrossAO = aRoadCrossAO;
vTrackWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
vTrackWNorm = normalize(mat3(modelMatrix) * objectNormal);`
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform float uWetness;
uniform float uDryness;
uniform float uRainIntensity;
uniform float uPuddleCoverage;
uniform float uRippleSpeed;
uniform sampler2D uReflectionMap;
uniform mat4 uReflVP;
uniform float uReflStrength;
uniform float uTime;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uHorizonColor;
uniform float uNightFactor;
uniform float uCloudCover;
varying vec2 vTrackUv;
varying vec3 vTrackWPos;
varying vec3 vTrackWNorm;
varying vec4 vTrackSurf;
varying float vRoadCrossAO;
float microAggregate(vec2 p) {
  return fract(sin(dot(floor(p * 14.0), vec2(127.1, 311.7))) * 43758.5453);
}
float aNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(fract(sin(dot(i, vec2(127.1, 311.7))) * 43758.5453), fract(sin(dot(i + vec2(1.0, 0.0), vec2(127.1, 311.7))) * 43758.5453), u.x),
    mix(fract(sin(dot(i + vec2(0.0, 1.0), vec2(127.1, 311.7))) * 43758.5453), fract(sin(dot(i + vec2(1.0, 1.0), vec2(127.1, 311.7))) * 43758.5453), u.x),
    u.y
  );
}
float asphaltWhiteLineMask() {
  float fw = max(fwidth(vTrackUv.x) * 1.15, 0.0016);
  float dL = abs(vTrackUv.x - 0.030);
  float dR = abs(vTrackUv.x - 0.970);
  float mL = 1.0 - smoothstep(0.0082 - fw, 0.0082 + fw, dL);
  float mR = 1.0 - smoothstep(0.0082 - fw, 0.0082 + fw, dR);
  float onTop = smoothstep(0.79, 0.87, vRoadCrossAO);
  float paintWear = smoothstep(0.32, 0.88, aNoise(vTrackWPos.xz * 0.24 + vec2(3.1, 7.4))) * (0.22 + vTrackSurf.x * 0.30);
  float grain = 0.88 + 0.12 * aNoise(vTrackWPos.xz * 3.1);
  return clamp((mL + mR) * onTop * grain * (1.0 - paintWear * 0.42), 0.0, 1.0);
}
float asphaltCloudShadow(vec2 xz, float t, float cover) {
  vec2 wind = xz * 0.0042 + vec2(t * 0.011, -t * 0.007);
  float c1 = aNoise(wind);
  float c2 = aNoise(wind * 2.15 + vec2(4.2, 1.7));
  float density = c1 * 0.65 + c2 * 0.35;
  float thresh = mix(0.76, 0.34, clamp(cover, 0.0, 1.0));
  return smoothstep(thresh, thresh + 0.22, density);
}
vec2 worldRippleGrad(vec2 xz, float t, float rainAmt) {
  vec2 grad = vec2(0.0);
  if (rainAmt < 0.02) return grad;
  // Two world-space concentric drop grids + fine capillary wind waves
  for (int layer = 0; layer < 2; layer++) {
    float scale = layer == 0 ? 1.55 : 2.85;
    vec2 p = xz * scale + vec2(float(layer) * 13.7, float(layer) * 7.3);
    vec2 cell = floor(p);
    vec2 f = fract(p);
    float rnd = fract(sin(dot(cell, vec2(127.1, 311.7))) * 43758.5453);
    float rnd2 = fract(sin(dot(cell, vec2(269.5, 183.3))) * 43758.5453);
    vec2 center = vec2(0.25 + 0.5 * rnd, 0.25 + 0.5 * rnd2);
    float age = fract(t * (1.35 + rnd * 0.6) + rnd2);
    vec2 delta = f - center;
    float dist = length(delta);
    float radius = age * 0.52;
    float band = exp(-abs(dist - radius) * 26.0) * (1.0 - age) * sin((dist - radius) * 38.0);
    grad += normalize(delta + vec2(0.0001)) * band * (layer == 0 ? 0.28 : 0.20);
  }
  grad.x += sin(xz.x * 7.5 + xz.y * 3.1 + t * 4.2) * 0.055;
  grad.y += cos(xz.y * 8.1 - xz.x * 2.7 - t * 3.6) * 0.055;
  return grad * rainAmt;
}`
      )
      .replace(
        '#include <map_fragment>',
        `
#ifdef USE_MAP
  vec4 sampledDiffuseColor = texture2D(map, vMapUv);
  // Blend stochastic world-space tarmac aggregate cleanly across road without washing seams
  float laneInterior = smoothstep(0.048, 0.125, vTrackUv.x) * (1.0 - smoothstep(0.875, 0.952, vTrackUv.x));
  if (laneInterior > 0.01) {
    float wxA = 0.14 + 0.72 * abs(mod(vTrackWPos.x * 0.092 + vTrackWPos.z * 0.031, 2.0) - 1.0);
    float wxB = 0.14 + 0.72 * abs(mod(vTrackWPos.x * 0.037 - vTrackWPos.z * 0.043, 2.0) - 1.0);
    vec4 wTexA = texture2D(map, vec2(wxA, vTrackWPos.z * 0.115));
    vec4 wTexB = texture2D(map, vec2(wxB, (vTrackWPos.x + vTrackWPos.z) * 0.054));
    float wMix = aNoise(vTrackWPos.xz * 0.031);
    vec4 wBlended = mix(wTexA, wTexB, 0.35 + wMix * 0.35);
    sampledDiffuseColor.rgb = mix(sampledDiffuseColor.rgb, wBlended.rgb, laneInterior * 0.68);
  }
  diffuseColor *= sampledDiffuseColor;
#endif
`
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
float whiteLineM = asphaltWhiteLineMask();
float grooveDelta = vTrackUv.x - vTrackSurf.z;
float grooveDist = abs(grooveDelta);
float wheelTrackL = exp(-pow((grooveDelta + 0.062) / 0.048, 2.0));
float wheelTrackR = exp(-pow((grooveDelta - 0.062) / 0.048, 2.0));
float centerTrack = exp(-pow(grooveDelta / 0.14, 2.0));
float rubberBand = clamp((wheelTrackL + wheelTrackR) * 0.58 + centerTrack * 0.42, 0.0, 1.0);
float rubberDarken = rubberBand * (0.16 + vTrackSurf.x * 0.24) * (1.0 - whiteLineM * 0.72);
// Corner-entry twin tire braking lockup streaks
float brakeLeft = exp(-pow((grooveDelta + 0.056) / 0.022, 2.0));
float brakeRight = exp(-pow((grooveDelta - 0.056) / 0.022, 2.0));
float brakeStreak = vTrackSurf.w * (brakeLeft + brakeRight) * (0.12 + 0.10 * aNoise(vTrackWPos.xz * 0.75));
// Transverse paver joint seams & sealed bitumen cracks
float longSeam = smoothstep(0.976, 1.0, abs(sin(vTrackUv.x * 6.28318 * 1.5 + sin(vTrackWPos.x * 0.035) * 0.28))) * 0.082;
float crossJoint = smoothstep(0.992, 1.0, cos(vTrackUv.y * 2.85 + sin(vTrackUv.x * 3.14159) * 0.14)) * 0.075;
float tarVein = smoothstep(0.984, 1.0, sin(vTrackWPos.x * 0.22 + aNoise(vTrackWPos.xz * 0.34) * 4.5)) * 0.062;
float macroWear = (aNoise(vTrackWPos.xz * 0.016) - 0.5) * 0.095;
float patchBorder = smoothstep(0.08, 0.01, abs(vTrackSurf.y - 0.5)) * 0.055;
float patchShift = (vTrackSurf.y - 0.5) * 0.13 + macroWear - patchBorder;
float grain = (microAggregate(vTrackWPos.xz) - 0.5) * 0.052;
float edgeMarbles = smoothstep(0.39, 0.495, abs(vTrackUv.x - 0.5)) * (0.095 + 0.04 * aNoise(vTrackWPos.xz * 1.8));
diffuseColor.rgb *= clamp(vRoadCrossAO, 0.72, 1.05);
diffuseColor.rgb *= (1.0 - rubberDarken - brakeStreak - longSeam - crossJoint - tarVein - edgeMarbles + patchShift + grain);
vec3 fiaPaintCol = vec3(0.84, 0.86, 0.88) * (1.0 - edgeMarbles * 0.45);
diffuseColor.rgb = mix(diffuseColor.rgb, fiaPaintCol, whiteLineM * 0.92);
if (uWetness > 0.01) {
  float grooveWidth = mix(0.055, 0.21, clamp(uDryness, 0.0, 1.0));
  float dryGroove = (1.0 - smoothstep(grooveWidth * 0.45, grooveWidth * 1.45, grooveDist)) * (0.24 + clamp(uDryness, 0.0, 1.0) * 0.76);
  float dampDarken = mix(1.0, 0.40, uWetness * (1.0 - dryGroove * 0.68));
  diffuseColor.rgb *= dampDarken;
}
float aCloud = asphaltCloudShadow(vTrackWPos.xz, uTime, uCloudCover);
diffuseColor.rgb *= (1.0 - aCloud * 0.21 * (1.0 - uNightFactor * 0.85));`
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
if (uWetness > 0.02 && uRainIntensity > 0.02) {
  float nField = aNoise(vTrackWPos.xz * 0.14) * 0.62 + aNoise(vTrackWPos.xz * 0.36 + vec2(3.7, 1.9)) * 0.38;
  float nThresh = mix(0.62, 0.38, clamp(uPuddleCoverage, 0.0, 1.0));
  float nPuddle = smoothstep(nThresh, nThresh + 0.22, nField) * uWetness;
  if (nPuddle > 0.04) {
    vec2 rGrad = worldRippleGrad(vTrackWPos.xz, uTime * max(0.35, uRippleSpeed), uRainIntensity * (0.35 + nPuddle * 0.65));
    vec3 rippleWorldN = normalize(vec3(-rGrad.x * 0.36, 1.0, -rGrad.y * 0.36));
    vec3 rippleViewN = normalize((viewMatrix * vec4(rippleWorldN, 0.0)).xyz);
    normal = normalize(mix(normal, rippleViewN, clamp(nPuddle * 0.85, 0.0, 0.85)));
  }
}`
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
float whiteLineR = asphaltWhiteLineMask();
float gDeltaR = vTrackUv.x - vTrackSurf.z;
float wTrackRL = exp(-pow((gDeltaR + 0.062) / 0.048, 2.0));
float wTrackRR = exp(-pow((gDeltaR - 0.062) / 0.048, 2.0));
float rPolBand = clamp((wTrackRL + wTrackRR) * 0.58 + exp(-pow(gDeltaR / 0.14, 2.0)) * 0.42, 0.0, 1.0);
float rubberPolish = rPolBand * (0.075 + vTrackSurf.x * 0.15);
float patchRough = (aNoise(vTrackWPos.xz * 0.045) - 0.5) * 0.09;
roughnessFactor = clamp(roughnessFactor - rubberPolish + patchRough, 0.22, 0.96);
roughnessFactor = mix(roughnessFactor, 0.38, whiteLineR * 0.82);
if (uWetness > 0.01) {
  float groovePolDist = abs(gDeltaR);
  float dryRatio = clamp(uDryness, 0.0, 1.0);
  float grooveWidthR = mix(0.055, 0.21, dryRatio);
  float dryGroove = (1.0 - smoothstep(grooveWidthR * 0.45, grooveWidthR * 1.45, groovePolDist)) * (0.24 + dryRatio * 0.76);
  float puddleField = aNoise(vTrackWPos.xz * 0.14) * 0.62 + aNoise(vTrackWPos.xz * 0.36 + vec2(3.7, 1.9)) * 0.38;
  float pThresh = mix(0.60, 0.38, clamp(uPuddleCoverage, 0.0, 1.0));
  float puddle = smoothstep(pThresh, pThresh + 0.22, puddleField) * (1.0 - dryGroove * 0.88);
  float grooveRough = mix(0.22, 0.62, dryRatio);
  float asphaltWetRough = mix(0.36, 0.14, uWetness * (0.5 + 0.5 * uPuddleCoverage));
  roughnessFactor = mix(roughnessFactor, mix(mix(asphaltWetRough, grooveRough, dryGroove), 0.024, puddle), uWetness * 0.96);
}`
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
vec3 viewDirDry = normalize(cameraPosition - vTrackWPos);
vec3 sunDirDry = normalize(uSunDir);
float dryGrazing = pow(1.0 - max(dot(viewDirDry, vTrackWNorm), 0.0), 4.0);
float dryQuartz = step(0.965, microAggregate(vTrackWPos.xz * 1.37)) * max(dot(sunDirDry, vTrackWNorm), 0.0);
float drySheenMask = (1.0 - clamp(uWetness, 0.0, 1.0)) * (1.0 - uNightFactor * 0.75);
totalEmissiveRadiance += (uHorizonColor * dryGrazing * 0.075 + uSunColor * dryQuartz * 0.055) * drySheenMask;
if (uWetness > 0.01) {
  float wDist = abs(vTrackUv.x - vTrackSurf.z);
  float wDryRatio = clamp(uDryness, 0.0, 1.0);
  float wGrooveWidth = mix(0.055, 0.21, wDryRatio);
  float wDryGroove = (1.0 - smoothstep(wGrooveWidth * 0.45, wGrooveWidth * 1.45, wDist)) * (0.24 + wDryRatio * 0.76);
  float wField = aNoise(vTrackWPos.xz * 0.14) * 0.62 + aNoise(vTrackWPos.xz * 0.36 + vec2(3.7, 1.9)) * 0.38;
  float wThresh = mix(0.60, 0.38, clamp(uPuddleCoverage, 0.0, 1.0));
  float wPuddle = smoothstep(wThresh, wThresh + 0.22, wField) * (1.0 - wDryGroove * 0.88) * uWetness;
  float glossWeight = clamp(1.0 - roughnessFactor, 0.0, 1.0);
  float reflMask = clamp(wPuddle * 0.92 + uWetness * (1.0 - wDryGroove * 0.65) * 0.32, 0.0, 1.0) * glossWeight * glossWeight;
  if (reflMask > 0.015) {
    vec2 rGradE = worldRippleGrad(vTrackWPos.xz, uTime * max(0.35, uRippleSpeed), uRainIntensity * (0.28 + wPuddle * 0.72));
    vec3 surfNA = normalize(vTrackWNorm + vec3(-rGradE.x * 0.28, 0.0, -rGradE.y * 0.28));
    float fresnelA = 0.04 + 0.96 * pow(1.0 - max(dot(viewDirDry, surfNA), 0.0), 3.6);
    vec3 halfA = normalize(sunDirDry + viewDirDry);
    float sunGlint = pow(max(dot(surfNA, halfA), 0.0), 96.0) * (1.0 - uNightFactor * 0.72);
    vec3 skyRefl = mix(uHorizonColor * 0.42, uHorizonColor * 0.98, fresnelA);
    vec3 envRefl = skyRefl;
    if (uReflStrength > 0.01) {
      vec4 reflClip = uReflVP * vec4(vTrackWPos, 1.0);
      if (reflClip.w > 0.2) {
        vec2 rawUv = (reflClip.xy / reflClip.w) * 0.5 + 0.5;
        vec2 distUv = rawUv + rGradE * (0.018 + wPuddle * 0.026);
        float edgeMask = smoothstep(0.01, 0.08, distUv.x) * smoothstep(0.99, 0.92, distUv.x)
                       * smoothstep(0.01, 0.08, distUv.y) * smoothstep(0.99, 0.92, distUv.y);
        vec3 planarSample = texture2D(uReflectionMap, clamp(distUv, vec2(0.005), vec2(0.995))).rgb;
        envRefl = mix(skyRefl, planarSample, edgeMask * uReflStrength);
      }
    }
    totalEmissiveRadiance += (envRefl * fresnelA * 0.85 + uSunColor * sunGlint * 1.15) * reflMask;
  }
}`
      );
  };
  const asphaltMesh = new THREE.Mesh(asphaltGeo, asphaltMat);
  asphaltMesh.receiveShadow = true;
  group.add(asphaltMesh);

  // 3. TrackDesign Authored Curbs (positive_apex, negative_exit, bevelled, combo, painted, sausage) & Runoffs
  const leftCurbMask = new Array<boolean>(n).fill(false);
  const rightCurbMask = new Array<boolean>(n).fill(false);
  const leftGravelMask = new Array<boolean>(n).fill(false);
  const rightGravelMask = new Array<boolean>(n).fill(false);
  const leftAsphaltRunoffMask = new Array<boolean>(n).fill(false);
  const rightAsphaltRunoffMask = new Array<boolean>(n).fill(false);

  for (let i = 0; i < n; i++) {
    const d = designSamples[i];
    leftCurbMask[i] = d.curbLeftType !== 'none';
    rightCurbMask[i] = d.curbRightType !== 'none';

    if (d.runoffLeftType === 'gravel') leftGravelMask[i] = true;
    else if (d.runoffLeftType === 'asphalt' || d.runoffLeftType === 'street_apron') leftAsphaltRunoffMask[i] = true;

    if (d.runoffRightType === 'gravel') rightGravelMask[i] = true;
    else if (d.runoffRightType === 'asphalt' || d.runoffRightType === 'street_apron') rightAsphaltRunoffMask[i] = true;
  }

  const leftCurbFinal = dilate(leftCurbMask, 1);
  const rightCurbFinal = dilate(rightCurbMask, 1);
  const leftGravelFinal = dilate(leftGravelMask, 2);
  const rightGravelFinal = dilate(rightGravelMask, 2);
  const leftAsphaltRunoffFinal = dilate(leftAsphaltRunoffMask, 1).map((v, i) => v && !leftGravelFinal[i]);
  const rightAsphaltRunoffFinal = dilate(rightAsphaltRunoffMask, 1).map((v, i) => v && !rightGravelFinal[i]);

  const curbMatOpts: THREE.MeshStandardMaterialParameters = {
    map: textures.curbMap,
    roughness: 0.62,
    metalness: 0.04,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  };
  if (!device.isMobilePhone) {
    curbMatOpts.normalMap = textures.curbNormalMap;
    curbMatOpts.normalScale = new THREE.Vector2(0.85, 0.85);
    curbMatOpts.roughnessMap = textures.curbRoughnessMap;
  }
  const curbMat = trackMat(new THREE.MeshStandardMaterial(curbMatOpts));

  const curbRepeat = track.totalLength / 3.4;
  const leftCurbGeo = trackGeo(
    buildProfiledCurbGeometry(samples, designSamples, 'left', curbRepeat, leftCurbFinal)
  );
  const rightCurbGeo = trackGeo(
    buildProfiledCurbGeometry(samples, designSamples, 'right', curbRepeat, rightCurbFinal)
  );
  const leftCurbMesh = new THREE.Mesh(leftCurbGeo, curbMat);
  const rightCurbMesh = new THREE.Mesh(rightCurbGeo, curbMat);
  leftCurbMesh.receiveShadow = true;
  rightCurbMesh.receiveShadow = true;
  group.add(leftCurbMesh, rightCurbMesh);

  // Concrete Kerb Backing & Drainage Apron Slabs framing permanent-circuit kerbs
  const concreteMatOpts: THREE.MeshStandardMaterialParameters = {
    map: textures.concreteMap,
    color: 0xdbe0e6,
    roughness: 0.86,
    metalness: 0.03,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  };
  if (!device.isMobilePhone) {
    concreteMatOpts.normalMap = textures.concreteNormalMap;
    concreteMatOpts.normalScale = new THREE.Vector2(0.62, 0.62);
    concreteMatOpts.roughnessMap = textures.concreteRoughnessMap;
  }
  const concreteMat = trackMat(new THREE.MeshStandardMaterial(concreteMatOpts));
  const concreteRepeat = track.totalLength / 5.2;
  const leftKerbSlabGeo = trackGeo(
    buildRibbonGeometry(
      samples,
      (i) => -(designSamples[i].halfWidthLeftM + Math.max(0.55, designSamples[i].curbLeftWidthM) + 0.52),
      (i) => -(designSamples[i].halfWidthLeftM + Math.max(0.55, designSamples[i].curbLeftWidthM) - 0.14),
      0.004,
      concreteRepeat,
      leftCurbFinal
    )
  );
  const rightKerbSlabGeo = trackGeo(
    buildRibbonGeometry(
      samples,
      (i) => designSamples[i].halfWidthRightM + Math.max(0.55, designSamples[i].curbRightWidthM) - 0.14,
      (i) => designSamples[i].halfWidthRightM + Math.max(0.55, designSamples[i].curbRightWidthM) + 0.52,
      0.004,
      concreteRepeat,
      rightCurbFinal
    )
  );
  const leftKerbSlab = new THREE.Mesh(leftKerbSlabGeo, concreteMat);
  const rightKerbSlab = new THREE.Mesh(rightKerbSlabGeo, concreteMat);
  leftKerbSlab.receiveShadow = true;
  rightKerbSlab.receiveShadow = true;
  group.add(leftKerbSlab, rightKerbSlab);

  // Outer green Astroturf exit aprons on permanent circuits
  if (design.venueType !== 'street_circuit' && profile.biome !== 'desert') {
    const leftAstroMask = designSamples.map(
      (d, idx) => leftCurbFinal[idx] && (d.curbLeftType === 'negative_exit' || d.curbLeftType === 'bevelled' || d.curbLeftType === 'combo')
    );
    const rightAstroMask = designSamples.map(
      (d, idx) => rightCurbFinal[idx] && (d.curbRightType === 'negative_exit' || d.curbRightType === 'bevelled' || d.curbRightType === 'combo')
    );
    const astroMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x166534,
        roughness: 0.9,
        metalness: 0.02,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      })
    );
    const leftAstroGeo = trackGeo(
      buildRibbonGeometry(
        samples,
        (i) => -(designSamples[i].halfWidthLeftM + designSamples[i].curbLeftWidthM + 1.15),
        (i) => -(designSamples[i].halfWidthLeftM + designSamples[i].curbLeftWidthM - 0.05),
        0.008,
        track.totalLength / 6,
        leftAstroMask
      )
    );
    const rightAstroGeo = trackGeo(
      buildRibbonGeometry(
        samples,
        (i) => designSamples[i].halfWidthRightM + designSamples[i].curbRightWidthM - 0.05,
        (i) => designSamples[i].halfWidthRightM + designSamples[i].curbRightWidthM + 1.15,
        0.008,
        track.totalLength / 6,
        rightAstroMask
      )
    );
    const leftAstro = new THREE.Mesh(leftAstroGeo, astroMat);
    const rightAstro = new THREE.Mesh(rightAstroGeo, astroMat);
    leftAstro.receiveShadow = true;
    rightAstro.receiveShadow = true;
    group.add(leftAstro, rightAstro);
  }

  // Instanced 3D FIA Orange Sausage Kerbs where authored/detected curbType === 'sausage'
  pool.resetMatrixScratch('sausageKerbs');
  const sDummy = new THREE.Object3D();
  const sausageStep = Math.max(1, Math.round(3.4 / segLen));
  for (let i = 0; i < n; i += sausageStep) {
    const d = designSamples[i];
    const s = samples[i];
    const yaw = Math.atan2(s.tangent.x, s.tangent.z);
    if (d.curbLeftType === 'sausage') {
      const off = safeLateralOffset(-(d.halfWidthLeftM + d.curbLeftWidthM * 0.56), s.curvature, 0.8);
      sDummy.position.set(s.position.x + s.right.x * off, s.position.y + 0.065, s.position.z + s.right.z * off);
      sDummy.rotation.set(0, yaw, 0);
      sDummy.scale.set(1, 1, 1);
      sDummy.updateMatrix();
      pool.pushMatrixScratch('sausageKerbs', sDummy.matrix);
    }
    if (d.curbRightType === 'sausage') {
      const off = safeLateralOffset(d.halfWidthRightM + d.curbRightWidthM * 0.56, s.curvature, 0.8);
      sDummy.position.set(s.position.x + s.right.x * off, s.position.y + 0.065, s.position.z + s.right.z * off);
      sDummy.rotation.set(0, yaw, 0);
      sDummy.scale.set(1, 1, 1);
      sDummy.updateMatrix();
      pool.pushMatrixScratch('sausageKerbs', sDummy.matrix);
    }
  }
  const sausageScratch = pool.getMatrixScratch('sausageKerbs');
  if (sausageScratch.count > 0) {
    const sausageGeo = pool.getGeometry('prop:sausageKerbZ', () => {
      const g = new THREE.CapsuleGeometry(0.11, 1.35, 4, 8);
      g.rotateX(Math.PI / 2);
      return g;
    });
    const sausageMat = pool.getMaterial(
      'prop:sausageKerb',
      () => new THREE.MeshStandardMaterial({ color: 0xf97316, roughness: 0.42, metalness: 0.08 })
    );
    const sausages = pool.acquireInstancedMesh('im:sausageKerbs', sausageGeo, sausageMat, sausageScratch.count);
    for (let idx = 0; idx < sausageScratch.count; idx++) {
      sausages.setMatrixAt(idx, sausageScratch.list[idx]);
    }
    sausages.instanceMatrix.needsUpdate = true;
    sausages.computeBoundingSphere();
    group.add(sausages);
  }

  // Dark Asphalt High-Grip Runoff Aprons + Coarse Raked Gravel Traps driven by TrackDesign
  const usePaintedOnly = profile.biome === 'desert' || profile.biome === 'street' || design.venueType === 'street_circuit';
  const paintedRunoffMatOpts: THREE.MeshStandardMaterialParameters = {
    map: textures.paintedRunoffMap,
    color: profile.runoffTint,
    roughness: 0.72,
    metalness: 0.04,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  };
  if (!device.isMobilePhone) {
    paintedRunoffMatOpts.normalMap = textures.asphaltNormalMap;
    paintedRunoffMatOpts.normalScale = new THREE.Vector2(0.45, 0.45);
    paintedRunoffMatOpts.roughnessMap = textures.asphaltRoughnessMap;
  }
  const paintedRunoffMat = trackMat(new THREE.MeshStandardMaterial(paintedRunoffMatOpts));

  const gravelTrapMatOpts: THREE.MeshStandardMaterialParameters = {
    map: usePaintedOnly ? textures.paintedRunoffMap : textures.gravelMap,
    color: usePaintedOnly ? profile.runoffTint : 0xebe4d6,
    roughness: usePaintedOnly ? 0.72 : 0.94,
    metalness: 0.02,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  };
  if (!device.isMobilePhone) {
    gravelTrapMatOpts.normalMap = usePaintedOnly ? textures.asphaltNormalMap : textures.gravelNormalMap;
    gravelTrapMatOpts.normalScale = new THREE.Vector2(usePaintedOnly ? 0.45 : 0.85, usePaintedOnly ? 0.45 : 0.85);
    gravelTrapMatOpts.roughnessMap = usePaintedOnly ? textures.asphaltRoughnessMap : textures.gravelRoughnessMap;
  }
  const gravelTrapMat = trackMat(new THREE.MeshStandardMaterial(gravelTrapMatOpts));
  if (!usePaintedOnly) {
    gravelTrapMat.customProgramCacheKey = () => 'gravel-world-blend-v1';
    gravelTrapMat.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>\nvarying vec3 vGravWPos;`)
        .replace('#include <begin_vertex>', `#include <begin_vertex>\nvGravWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;`);
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>\nvarying vec3 vGravWPos;\nfloat gNoise(vec2 p){ vec2 i=floor(p),f=fract(p),u=f*f*(3.0-2.0*f); return mix(mix(fract(sin(dot(i,vec2(127.1,311.7)))*43758.5),fract(sin(dot(i+vec2(1,0),vec2(127.1,311.7)))*43758.5),u.x),mix(fract(sin(dot(i+vec2(0,1),vec2(127.1,311.7)))*43758.5),fract(sin(dot(i+vec2(1,1),vec2(127.1,311.7)))*43758.5),u.x),u.y); }`
        )
        .replace(
          '#include <map_fragment>',
          `#ifdef USE_MAP
  vec4 gA = texture2D(map, vGravWPos.xz * 0.24);
  vec4 gB = texture2D(map, vec2(vGravWPos.x * 0.17 - vGravWPos.z * 0.15, vGravWPos.x * 0.15 + vGravWPos.z * 0.17));
  float gMix = gNoise(vGravWPos.xz * 0.08);
  vec4 gBlended = mix(gA, gB, 0.35 + gMix * 0.35);
  float rakeBand = sin(vGravWPos.x * 0.8 + vGravWPos.z * 0.5) * 0.055;
  diffuseColor *= vec4(gBlended.rgb * (1.0 + rakeBand), 1.0);
#endif`
        );
    };
  }

  const gravelRepeat = track.totalLength / 6;
  const gravelY = usePaintedOnly ? 0.0 : -0.045;
  const leftGravelGeo = trackGeo(
    buildRibbonGeometry(
      samples,
      (i) => -(designSamples[i].halfWidthLeftM + designSamples[i].curbLeftWidthM + designSamples[i].runoffLeftWidthM),
      (i) => -(designSamples[i].halfWidthLeftM + designSamples[i].curbLeftWidthM),
      gravelY,
      gravelRepeat,
      leftGravelFinal
    )
  );
  const rightGravelGeo = trackGeo(
    buildRibbonGeometry(
      samples,
      (i) => designSamples[i].halfWidthRightM + designSamples[i].curbRightWidthM,
      (i) => designSamples[i].halfWidthRightM + designSamples[i].curbRightWidthM + designSamples[i].runoffRightWidthM,
      gravelY,
      gravelRepeat,
      rightGravelFinal
    )
  );
  const leftGravelMesh = new THREE.Mesh(leftGravelGeo, gravelTrapMat);
  const rightGravelMesh = new THREE.Mesh(rightGravelGeo, gravelTrapMat);
  leftGravelMesh.receiveShadow = true;
  rightGravelMesh.receiveShadow = true;
  group.add(leftGravelMesh, rightGravelMesh);

  if (!usePaintedOnly) {
    const leftLipGeo = trackGeo(
      buildRibbonGeometry(
        samples,
        (i) => -(designSamples[i].halfWidthLeftM + designSamples[i].curbLeftWidthM + 0.24),
        (i) => -(designSamples[i].halfWidthLeftM + designSamples[i].curbLeftWidthM - 0.04),
        0.006,
        concreteRepeat,
        leftGravelFinal
      )
    );
    const rightLipGeo = trackGeo(
      buildRibbonGeometry(
        samples,
        (i) => designSamples[i].halfWidthRightM + designSamples[i].curbRightWidthM - 0.04,
        (i) => designSamples[i].halfWidthRightM + designSamples[i].curbRightWidthM + 0.24,
        0.006,
        concreteRepeat,
        rightGravelFinal
      )
    );
    const leftLip = new THREE.Mesh(leftLipGeo, concreteMat);
    const rightLip = new THREE.Mesh(rightLipGeo, concreteMat);
    leftLip.receiveShadow = true;
    rightLip.receiveShadow = true;
    group.add(leftLip, rightLip);
  }

  const leftAsphaltRunoffGeo = trackGeo(
    buildRibbonGeometry(
      samples,
      (i) => -(designSamples[i].halfWidthLeftM + designSamples[i].curbLeftWidthM + designSamples[i].runoffLeftWidthM),
      (i) => -(designSamples[i].halfWidthLeftM + designSamples[i].curbLeftWidthM),
      0.0,
      gravelRepeat,
      leftAsphaltRunoffFinal
    )
  );
  const rightAsphaltRunoffGeo = trackGeo(
    buildRibbonGeometry(
      samples,
      (i) => designSamples[i].halfWidthRightM + designSamples[i].curbRightWidthM,
      (i) => designSamples[i].halfWidthRightM + designSamples[i].curbRightWidthM + designSamples[i].runoffRightWidthM,
      0.0,
      gravelRepeat,
      rightAsphaltRunoffFinal
    )
  );
  const leftAsphaltRunoff = new THREE.Mesh(leftAsphaltRunoffGeo, paintedRunoffMat);
  const rightAsphaltRunoff = new THREE.Mesh(rightAsphaltRunoffGeo, paintedRunoffMat);
  leftAsphaltRunoff.receiveShadow = true;
  rightAsphaltRunoff.receiveShadow = true;
  group.add(leftAsphaltRunoff, rightAsphaltRunoff);

  // 4. Armco Barriers + TecPro Impact Zones + Street Concrete Walls driven by TrackDesign offsets
  const leftBarrierMask = new Array<boolean>(n);
  const rightBarrierMask = new Array<boolean>(n);
  const leftTecproMask = new Array<boolean>(n);
  const rightTecproMask = new Array<boolean>(n);

  for (let i = 0; i < n; i++) {
    const d = designSamples[i];
    const clearL = isOffsetClearOfTrack(samples, i, -d.barrierLeftOffsetM, d.halfWidthLeftM + 2.8);
    const clearR = isOffsetClearOfTrack(samples, i, d.barrierRightOffsetM, d.halfWidthRightM + 2.8);
    leftBarrierMask[i] = clearL && d.barrierLeftType !== 'tecpro';
    rightBarrierMask[i] = clearR && d.barrierRightType !== 'tecpro';
    leftTecproMask[i] = clearL && d.barrierLeftType === 'tecpro';
    rightTecproMask[i] = clearR && d.barrierRightType === 'tecpro';
  }

  const barrierMatOpts: THREE.MeshStandardMaterialParameters = {
    map: textures.barrierMap,
    roughness: 0.38,
    metalness: 0.68,
  };
  if (!device.isMobilePhone) {
    barrierMatOpts.normalMap = textures.barrierNormalMap;
    barrierMatOpts.normalScale = new THREE.Vector2(0.95, 0.95);
  }
  const barrierMat = trackMat(new THREE.MeshStandardMaterial(barrierMatOpts));
  const tecproMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: textures.tecproMap,
      roughness: 0.52,
      metalness: 0.1,
    })
  );
  const fenceMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: textures.catchFenceMap,
      transparent: true,
      alphaTest: 0.3,
      alphaToCoverage: true,
      side: THREE.DoubleSide,
      roughness: 0.42,
      metalness: 0.72,
    })
  );

  const barrierRepeat = track.totalLength / 6;
  const leftBarrierGeo = trackGeo(
    buildProfiledBarrierGeometry(samples, (i) => -designSamples[i].barrierLeftOffsetM, 1.08, leftBarrierMask, barrierRepeat)
  );
  const rightBarrierGeo = trackGeo(
    buildProfiledBarrierGeometry(samples, (i) => designSamples[i].barrierRightOffsetM, 1.08, rightBarrierMask, barrierRepeat)
  );
  const leftTecproGeo = trackGeo(
    buildWallStripGeometry(samples, (i) => -designSamples[i].barrierLeftOffsetM, 1.25, 0.72, leftTecproMask, barrierRepeat)
  );
  const rightTecproGeo = trackGeo(
    buildWallStripGeometry(samples, (i) => designSamples[i].barrierRightOffsetM, 1.25, 0.72, rightTecproMask, barrierRepeat)
  );

  const leftBarrierMesh = new THREE.Mesh(leftBarrierGeo, barrierMat);
  const rightBarrierMesh = new THREE.Mesh(rightBarrierGeo, barrierMat);
  const leftTecproMesh = new THREE.Mesh(leftTecproGeo, tecproMat);
  const rightTecproMesh = new THREE.Mesh(rightTecproGeo, tecproMat);
  [leftBarrierMesh, rightBarrierMesh, leftTecproMesh, rightTecproMesh].forEach((m) => {
    m.castShadow = !device.isMobileOrTablet;
    m.receiveShadow = !device.isMobilePhone;
  });
  group.add(leftBarrierMesh, rightBarrierMesh, leftTecproMesh, rightTecproMesh);

  // Instanced galvanized steel H-posts anchoring Armco barriers into terrain
  pool.resetMatrixScratch('barrierHPosts');
  const hPostDummy = new THREE.Object3D();
  const hPostStep = Math.max(2, Math.round(4.6 / segLen));
  for (let i = 0; i < n; i += hPostStep) {
    const s = samples[i];
    const yaw = Math.atan2(s.tangent.x, s.tangent.z);
    for (const side of [-1, 1]) {
      const bMask = side < 0 ? leftBarrierMask : rightBarrierMask;
      if (!bMask[i]) continue;
      const d = designSamples[i];
      const bOff = side < 0 ? -d.barrierLeftOffsetM : d.barrierRightOffsetM;
      const off = safeLateralOffset(bOff + side * 0.14, s.curvature, 3.0);
      hPostDummy.position.set(s.position.x + s.right.x * off, s.position.y + 0.44, s.position.z + s.right.z * off);
      hPostDummy.rotation.set(0, yaw, 0);
      hPostDummy.scale.set(1, 1, 1);
      hPostDummy.updateMatrix();
      pool.pushMatrixScratch('barrierHPosts', hPostDummy.matrix);
    }
  }
  const hPostScratch = pool.getMatrixScratch('barrierHPosts');
  if (hPostScratch.count > 0) {
    const hPostGeo = pool.getGeometry('prop:barrierHPost', () => new THREE.BoxGeometry(0.14, 1.32, 0.16));
    const hPostMat = pool.getMaterial(
      'prop:barrierHPost',
      () => new THREE.MeshStandardMaterial({ color: 0x717d8c, metalness: 0.76, roughness: 0.36 })
    );
    const hPosts = pool.acquireInstancedMesh('im:barrierHPosts', hPostGeo, hPostMat, hPostScratch.count);
    hPosts.castShadow = !device.isMobileOrTablet;
    hPosts.receiveShadow = !device.isMobilePhone;
    for (let idx = 0; idx < hPostScratch.count; idx++) hPosts.setMatrixAt(idx, hPostScratch.list[idx]);
    hPosts.instanceMatrix.needsUpdate = true;
    hPosts.computeBoundingSphere();
    group.add(hPosts);
  }

  // Catch Fencing & Cantilevered Debris Posts mounted above barriers
  const leftFenceMask = leftBarrierMask.map((b, i) => b || leftTecproMask[i]);
  const rightFenceMask = rightBarrierMask.map((b, i) => b || rightTecproMask[i]);
  const fenceRepeat = track.totalLength / 3.2;
  const leftFenceGeo = trackGeo(
    buildWallStripGeometry(samples, (i) => -(designSamples[i].barrierLeftOffsetM + 0.12), 2.25, 0.04, leftFenceMask, fenceRepeat, 1.08)
  );
  const rightFenceGeo = trackGeo(
    buildWallStripGeometry(samples, (i) => designSamples[i].barrierRightOffsetM + 0.12, 2.25, 0.04, rightFenceMask, fenceRepeat, 1.08)
  );
  const leftFenceMesh = new THREE.Mesh(leftFenceGeo, fenceMat);
  const rightFenceMesh = new THREE.Mesh(rightFenceGeo, fenceMat);
  group.add(leftFenceMesh, rightFenceMesh);

  // Monaco T9 Tunnel Landmark Canopy + Overhead Lights
  const tunnelCorner = design.corners.find((c) => c.id === 'T9_TUNNEL');
  if (tunnelCorner) {
    const tunnelMask = samples.map((sp) => sp.t >= tunnelCorner.startT && sp.t <= tunnelCorner.endT);
    const tunnelMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x334155,
        roughness: 0.72,
        metalness: 0.18,
        side: THREE.DoubleSide,
      })
    );
    const roofGeo = trackGeo(
      buildRibbonGeometry(
        samples,
        (i) => -(designSamples[i].halfWidthLeftM + 2.2),
        (i) => designSamples[i].halfWidthRightM + 2.2,
        4.6,
        track.totalLength / 10,
        tunnelMask,
        false
      )
    );
    const sideLGeo = trackGeo(
      buildWallStripGeometry(samples, (i) => -(designSamples[i].halfWidthLeftM + 2.1), 4.8, 0.65, tunnelMask, 16, 0)
    );
    const sideRGeo = trackGeo(
      buildWallStripGeometry(samples, (i) => designSamples[i].halfWidthRightM + 2.1, 4.8, 0.65, tunnelMask, 16, 0)
    );
    group.add(new THREE.Mesh(roofGeo, tunnelMat), new THREE.Mesh(sideLGeo, tunnelMat), new THREE.Mesh(sideRGeo, tunnelMat));
    for (let i = 0; i < n; i += 2) {
      if (!tunnelMask[i]) continue;
      const sp = samples[i];
      const ds = designSamples[i];
      const yaw = Math.atan2(sp.tangent.x, sp.tangent.z);
      rainOcclusionVolumes.push({
        x: sp.position.x,
        z: sp.position.z,
        minY: sp.position.y - 1.0,
        maxY: sp.position.y + 5.1,
        halfW: Math.max(ds.halfWidthLeftM, ds.halfWidthRightM) + 2.4,
        halfD: 9.5,
        cosY: Math.cos(yaw),
        sinY: Math.sin(yaw),
      });
    }
  }

  pool.resetMatrixScratch('fencePosts');
  const fPostDummy = new THREE.Object3D();
  const postStep = Math.max(4, Math.floor(n / 130));
  for (let i = 0; i < n; i += postStep) {
    const s = samples[i];
    const yaw = Math.atan2(s.tangent.x, s.tangent.z);
    for (const side of [-1, 1]) {
      const mask = side < 0 ? leftFenceMask : rightFenceMask;
      if (!mask[i]) continue;
      const d = designSamples[i];
      const bOff = side < 0 ? -d.barrierLeftOffsetM : d.barrierRightOffsetM;
      const off = safeLateralOffset(bOff + side * 0.15, s.curvature, 3.0);
      fPostDummy.position.set(
        s.position.x + s.right.x * off,
        s.position.y,
        s.position.z + s.right.z * off
      );
      fPostDummy.rotation.set(0, yaw + (side < 0 ? Math.PI : 0), 0);
      fPostDummy.scale.set(1, 1, 1);
      fPostDummy.updateMatrix();
      pool.pushMatrixScratch('fencePosts', fPostDummy.matrix);
    }
  }
  const postScratch = pool.getMatrixScratch('fencePosts');
  if (postScratch.count > 0) {
    const fPostGeo = pool.getGeometry('prop:fencePostCantilever', () => {
      const mast = new THREE.BoxGeometry(0.11, 3.35, 0.11);
      mast.translate(0, 1.675, 0);
      const topArm = new THREE.BoxGeometry(0.09, 0.95, 0.09);
      topArm.rotateZ(0.58);
      topArm.translate(-0.24, 3.68, 0);
      const gusset = new THREE.BoxGeometry(0.16, 0.18, 0.14);
      gusset.translate(-0.04, 3.25, 0);
      const merged = mergeGeometries([mast, topArm, gusset]);
      mast.dispose();
      topArm.dispose();
      gusset.dispose();
      return merged;
    });
    const fPostMat = pool.getMaterial(
      'prop:fencePost',
      () => new THREE.MeshStandardMaterial({ color: 0x64748b, metalness: 0.78, roughness: 0.36 })
    );
    const fPosts = pool.acquireInstancedMesh('im:fencePosts', fPostGeo, fPostMat, postScratch.count);
    for (let idx = 0; idx < postScratch.count; idx++) fPosts.setMatrixAt(idx, postScratch.list[idx]);
    fPosts.instanceMatrix.needsUpdate = true;
    fPosts.computeBoundingSphere();
    group.add(fPosts);
  }

  // 5. Start/Finish Complex, S1/S2/DRS Surface Strips, 12 Staggered Grid Boxes, Main Grandstand & Pit Complex
  const sf = samples[0];
  const sfDs = designSamples[0];
  const sfLeftW = sfDs.halfWidthLeftM;
  const sfRightW = sfDs.halfWidthRightM;
  const sfFullW = sfLeftW + sfRightW;
  const sfCenterOffX = (sfLeftW - sfRightW) * 0.5;
  const pitLocalSign = -design.pitSide; // world +right maps to sfGroup -X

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

  // S1 & S2 White Timing Strips + DRS Activation Painted Bars on Track Surface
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
  gridFrontIm.instanceMatrix.needsUpdate = true;
  gridSideIm.instanceMatrix.needsUpdate = true;
  gridBurnoutIm.instanceMatrix.needsUpdate = true;
  gridFrontIm.computeBoundingSphere();
  gridSideIm.computeBoundingSphere();
  gridBurnoutIm.computeBoundingSphere();
  sfGroup.add(gridFrontIm, gridSideIm, gridBurnoutIm);

  // Overhead Start Gantry + 5 Start Lights
  const gantryMat = pool.getMaterial(
    'prop:gantry',
    () => new THREE.MeshStandardMaterial({ color: 0x16181c, roughness: 0.38, metalness: 0.72 })
  );
  const bannerMat = pool.getMaterial(
    'prop:banner',
    () => new THREE.MeshStandardMaterial({ map: textures.bannerMap, roughness: 0.55 })
  );
  const bannerTiledMat = pool.getMaterial(
    'prop:bannerTiled',
    () => new THREE.MeshStandardMaterial({ map: textures.bannerMapTiled, roughness: 0.55 })
  );
  const gantrySignMat = pool.getMaterial(
    'prop:gantrySign',
    () => new THREE.MeshStandardMaterial({ map: textures.gantrySignMap, roughness: 0.42, metalness: 0.18 })
  );
  const pillarGeo = pool.getGeometry('prop:gantryPillar', () => new THREE.BoxGeometry(0.64, 6.4, 0.64));
  const pillarPlinthGeo = pool.getGeometry('prop:gantryPlinth', () => new THREE.BoxGeometry(1.12, 0.75, 1.18));
  const leftPillar = new THREE.Mesh(pillarGeo, gantryMat);
  leftPillar.position.set(-(sfRightW + 1.5), 3.2, 0);
  leftPillar.castShadow = true;
  const rightPillar = new THREE.Mesh(pillarGeo, gantryMat);
  rightPillar.position.set(sfLeftW + 1.5, 3.2, 0);
  rightPillar.castShadow = true;
  const leftPlinth = new THREE.Mesh(pillarPlinthGeo, concreteMat);
  leftPlinth.position.set(-(sfRightW + 1.5), 0.37, 0);
  const rightPlinth = new THREE.Mesh(pillarPlinthGeo, concreteMat);
  rightPlinth.position.set(sfLeftW + 1.5, 0.37, 0);

  const beamGeo = pool.getGeometry(
    `prop:gantryBeam:${sfWKey}`,
    () => new THREE.BoxGeometry(sfFullW + 4.0, 0.88, 0.82)
  );
  const beam = new THREE.Mesh(beamGeo, gantryMat);
  beam.position.set(sfCenterOffX, 6.28, 0);
  beam.castShadow = true;

  // Overhead Start Timing Fascia Board mounted front & back of gantry beam
  const gantryFasciaGeo = pool.getGeometry(
    `prop:gantryFascia:${sfWKey}`,
    () => new THREE.BoxGeometry(Math.max(8, sfFullW + 1.6), 0.96, 0.94)
  );
  const gantryFascia = new THREE.Mesh(gantryFasciaGeo, gantrySignMat);
  gantryFascia.position.set(sfCenterOffX, 6.32, 0);
  sfGroup.add(leftPillar, rightPillar, leftPlinth, rightPlinth, beam, gantryFascia);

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
  const gantryStripGeo = pool.getGeometry(
    `prop:gantryStrip:${sfWKey}`,
    () => new THREE.BoxGeometry(sfFullW + 3.6, 0.12, 0.98)
  );
  const gantryStrip = new THREE.Mesh(gantryStripGeo, gantryAccentMat);
  gantryStrip.position.set(sfCenterOffX, 6.84, 0);
  sfGroup.add(gantryStrip);

  const lightBoxGeo = pool.getGeometry('prop:lightBox', () => new THREE.BoxGeometry(4.6, 0.92, 0.44));
  const lightBox = new THREE.Mesh(lightBoxGeo, gantryMat);
  lightBox.position.set(sfCenterOffX, 5.26, 0);
  sfGroup.add(lightBox);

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
    pod.position.set(sfCenterOffX - 1.6 + i * 0.8, 5.26, 0.06);
    const hood = new THREE.Mesh(podHoodGeo, gantryMat);
    hood.position.set(sfCenterOffX - 1.6 + i * 0.8, 5.28, 0.16);
    sfGroup.add(pod, hood);
  }

  // Architectural Main Grandstand on opposite side of design.pitSide
  const standTrackSideLat = -design.pitSide * 23;
  if (isOffsetClearOfTrack(samples, 0, standTrackSideLat, 14)) {
    const standGroup = new THREE.Group();
    const standSideHalfW = design.pitSide < 0 ? sfRightW : sfLeftW;
    standGroup.position.set(-pitLocalSign * (standSideHalfW + 12.3), 0, -8);
    standGroup.rotation.y = pitLocalSign > 0 ? 0 : Math.PI;

    const wallGeo = pool.getGeometry('prop:standWall', () => new THREE.BoxGeometry(2.0, 2.1, 76));
    const wall = new THREE.Mesh(wallGeo, concreteMat);
    wall.position.set(0, 1.05, 0);
    wall.castShadow = !device.isMobileOrTablet;
    wall.receiveShadow = true;
    standGroup.add(wall);

    const standTierMat = pool.getMaterial(
      'prop:standConcrete',
      () => new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.86 })
    );
    const seatDeckMat = pool.getMaterial(
      'prop:standDeck',
      () => new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.72 })
    );
    for (let t = 0; t < 5; t++) {
      const tierGeo = pool.getGeometry(
        `prop:standTier:${t}`,
        () => new THREE.BoxGeometry(2.1, 1.05 + t * 0.95, 74)
      );
      const tier = new THREE.Mesh(tierGeo, t % 2 === 0 ? seatDeckMat : standTierMat);
      tier.position.set(-2.0 - t * 2.0, (1.05 + t * 0.95) * 0.5 + 1.35, 0);
      tier.castShadow = !device.isMobileOrTablet;
      tier.receiveShadow = true;
      standGroup.add(tier);
    }

    const railGeo = pool.getGeometry('prop:mainStandRail', () => new THREE.BoxGeometry(0.1, 0.85, 74));
    const rail = new THREE.Mesh(railGeo, gantryMat);
    rail.position.set(-0.92, 2.75, 0);
    standGroup.add(rail);

    const aisleGeo = pool.getGeometry('prop:standAisle', () => {
      const g = new THREE.BoxGeometry(10.8, 0.22, 1.35);
      g.rotateZ(-0.42);
      return g;
    });
    for (const az of [-22, 0, 22]) {
      const aisle = new THREE.Mesh(aisleGeo, standTierMat);
      aisle.position.set(-5.8, 4.1, az);
      standGroup.add(aisle);
    }

    const colGeo = pool.getGeometry('prop:standCol', () => new THREE.CylinderGeometry(0.18, 0.22, 10.6, 8));
    const armGeo = pool.getGeometry('prop:standTrussArm', () => new THREE.BoxGeometry(12.2, 0.28, 0.26));
    const braceGeo = pool.getGeometry('prop:standBrace', () => {
      const b = new THREE.BoxGeometry(0.18, 3.8, 0.18);
      b.rotateZ(-0.68);
      return b;
    });
    for (let cz = -33; cz <= 33; cz += 11) {
      const col = new THREE.Mesh(colGeo, gantryMat);
      col.position.set(-11.2, 5.3, cz);
      standGroup.add(col);
      const arm = new THREE.Mesh(armGeo, gantryMat);
      arm.position.set(-6.0, 10.4, cz);
      arm.rotation.z = -0.13;
      standGroup.add(arm);
      const brace = new THREE.Mesh(braceGeo, gantryMat);
      brace.position.set(-9.6, 8.6, cz);
      standGroup.add(brace);
    }

    const roofGeo = pool.getGeometry('prop:standRoof', () => new THREE.BoxGeometry(13.2, 0.34, 76));
    const roofMat = pool.getMaterial(
      'prop:standRoof',
      () => new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.35, metalness: 0.45 })
    );
    const roof = new THREE.Mesh(roofGeo, roofMat);
    roof.position.set(-6.0, 10.6, 0);
    roof.rotation.z = -0.13;
    roof.castShadow = !device.isMobileOrTablet;
    standGroup.add(roof);

    const fasciaGeo = pool.getGeometry('prop:mainStandFascia', () => new THREE.BoxGeometry(0.28, 0.9, 76));
    const fascia = new THREE.Mesh(fasciaGeo, bannerTiledMat);
    fascia.position.set(0.45, 9.7, 0);
    standGroup.add(fascia);

    const spectatorGeo = buildCompositeSpectatorGeometry(pool);
    const spectatorMat = pool.getMaterial(
      'prop:spectator',
      () => new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.84 })
    );
    const crowdCount = device.isMobileOrTablet ? 180 : 360;
    const crowd = pool.acquireInstancedMesh('im:crowd', spectatorGeo, spectatorMat, crowdCount, true);
    const dummy = new THREE.Object3D();
    const palette = [0x1e3a5f, 0x334155, 0x991b1b, 0x0f766e, 0xd97706, 0xe2e8f0, 0x475569, 0x7c2d12, 0x1d4ed8];
    const col = new THREE.Color();
    for (let i = 0; i < crowdCount; i++) {
      const tierIdx = i % 5;
      const along = ((Math.floor(i / 5) / (crowdCount / 5)) - 0.5) * 70 + (((i * 17) % 11) - 5) * 0.09;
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
    sfGroup.add(standGroup);
  }

  // Modern Pit Complex + Concrete Pit Wall + Pit Lane Markings + Race Control Tower (symmetric to design.pitSide)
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
      'prop:pitBldg',
      () => new THREE.MeshStandardMaterial({ map: textures.pitBuildingMap, roughness: 0.48, metalness: 0.25 })
    );
    const pitMesh = new THREE.Mesh(pitGeo, pitMat);
    pitMesh.position.set(pitLocalSign * pitBuildingCenterLat, 4.1, pitZCenter);
    pitMesh.rotation.y = pitLocalSign < 0 ? Math.PI : 0;
    pitMesh.castShadow = !device.isMobileOrTablet;
    pitMesh.receiveShadow = true;
    sfGroup.add(pitMesh);

    const pitRoofGeo = pool.getGeometry(`prop:pitRoof:${pitLenKey}`, () => new THREE.BoxGeometry(12.8, 0.4, pitBldgLen + 2));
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
    pitRoof.position.set(pitLocalSign * (pitCenterAbs + 9.0), 8.4, pitZCenter);
    pitRoof.castShadow = !device.isMobileOrTablet;
    sfGroup.add(pitRoof);
    pushSfOcc(pitLocalSign * (pitCenterAbs + 8.8), pitZCenter, -0.5, 8.8, 7.2, pitBldgLen * 0.5 + 1.2);

    // Architectural pit garage pilasters, recessed dark garage shutter bays, pit apron canopy & rooftop HVAC modules
    const towerGlassMat = pool.getMaterial(
      'prop:towerGlass',
      () => new THREE.MeshStandardMaterial({ color: 0x38bdf8, metalness: 0.78, roughness: 0.12, envMapIntensity: 1.5 })
    );
    const shutterMat = pool.getMaterial(
      'prop:pitShutter',
      () => new THREE.MeshStandardMaterial({ color: 0x141820, metalness: 0.55, roughness: 0.42 })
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
    pilasters.instanceMatrix.needsUpdate = true;
    pilasters.computeBoundingSphere();
    sfGroup.add(pilasters);

    const shutters = pool.acquireInstancedMesh('im:pitShutters', shutterGeo, shutterMat, bayCount);
    const bayFasciaGeo = pool.getGeometry('prop:pitBayFascia', () => new THREE.BoxGeometry(0.18, 0.56, 8.6));
    const bayFasciaMat = pool.getMaterial(
      'prop:pitBayFasciaMat',
      () => new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.35, metalness: 0.25 })
    );
    const bayFascias = pool.acquireInstancedMesh('im:pitBayFascias', bayFasciaGeo, bayFasciaMat, bayCount, true);
    const bayTeamPalette = [0xdc2626, 0x0284c7, 0x059669, 0xea580c, 0x1d4ed8, 0xbe123c, 0x0f766e, 0x475569];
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
    shutters.instanceMatrix.needsUpdate = true;
    shutters.computeBoundingSphere();
    bayFascias.instanceMatrix.needsUpdate = true;
    if (bayFascias.instanceColor) bayFascias.instanceColor.needsUpdate = true;
    bayFascias.computeBoundingSphere();
    sfGroup.add(shutters, bayFascias);

    const awningGeo = pool.getGeometry(`prop:pitAwning:${pitLenKey}`, () => new THREE.BoxGeometry(2.35, 0.18, pitBldgLen));
    const awning = new THREE.Mesh(awningGeo, gantryMat);
    awning.position.set(pitLocalSign * (pitCenterAbs + 2.75), 3.45, pitZCenter);
    awning.castShadow = !device.isMobileOrTablet;
    sfGroup.add(awning);

    const paddockGlazeGeo = pool.getGeometry(
      `prop:pitPaddockGlaze:${pitLenKey}`,
      () => new THREE.BoxGeometry(0.22, 2.35, Math.max(24, pitBldgLen - 4))
    );
    const paddockGlaze = new THREE.Mesh(paddockGlazeGeo, towerGlassMat);
    paddockGlaze.position.set(pitLocalSign * (pitCenterAbs + 3.74), 5.65, pitZCenter);
    sfGroup.add(paddockGlaze);

    const hvacCount = Math.max(2, Math.floor(pitBldgLen / 20));
    const hvacUnits = pool.acquireInstancedMesh('im:pitHvac', hvacGeo, pitRoofMat, hvacCount);
    for (let idx = 0; idx < hvacCount; idx++) {
      pitDummy.position.set(pitLocalSign * (pitCenterAbs + 10.8), 9.1, pitZCenter - (hvacCount - 1) * 8 + idx * 16);
      pitDummy.updateMatrix();
      hvacUnits.setMatrixAt(idx, pitDummy.matrix);
    }
    hvacUnits.instanceMatrix.needsUpdate = true;
    hvacUnits.computeBoundingSphere();
    sfGroup.add(hvacUnits);

    const terraceRailGeo = pool.getGeometry(`prop:pitTerraceRail:${pitLenKey}`, () => new THREE.BoxGeometry(0.14, 1.05, pitBldgLen));
    const terraceRail = new THREE.Mesh(terraceRailGeo, towerGlassMat);
    terraceRail.position.set(pitLocalSign * (pitCenterAbs + 2.8), 9.1, pitZCenter);
    sfGroup.add(terraceRail);

    const pitWallLen = pitBldgLen + 8;
    const pitWallGeo = pool.getGeometry(`prop:pitWall:${pitLenKey}`, () => new THREE.BoxGeometry(0.46, 1.08, pitWallLen));
    const pitWall = new THREE.Mesh(pitWallGeo, concreteMat);
    pitWall.position.set(pitLocalSign * pitWallAbs, 0.54, pitZCenter);
    const pitWallCapGeo = pool.getGeometry(`prop:pitWallCap:${pitLenKey}`, () => new THREE.BoxGeometry(0.56, 0.14, pitWallLen + 0.2));
    const pitWallCap = new THREE.Mesh(pitWallCapGeo, gantryMat);
    pitWallCap.position.set(pitLocalSign * pitWallAbs, 1.12, pitZCenter);
    sfGroup.add(pitWall, pitWallCap);

    // Brushed Concrete Pit Garage Apron beneath pit stops & garage doors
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
      const merged = mergeGeometries([canopy, legA, legB, mast]);
      canopy.dispose();
      legA.dispose();
      legB.dispose();
      mast.dispose();
      return merged;
    });
    const podCount = Math.max(3, Math.floor(pitBldgLen / 16));
    const podCanopies = pool.acquireInstancedMesh('im:podCanopies', podCanopyGeo, gantryMat, podCount);
    for (let idx = 0; idx < podCount; idx++) {
      pitDummy.position.set(pitLocalSign * (pitWallAbs + 0.7), 2.55, pitZCenter - ((podCount - 1) * 14) * 0.5 + idx * 14);
      pitDummy.updateMatrix();
      podCanopies.setMatrixAt(idx, pitDummy.matrix);
    }
    podCanopies.instanceMatrix.needsUpdate = true;
    podCanopies.computeBoundingSphere();
    sfGroup.add(podCanopies);

    const towerZ = pitZCenter + pitBldgLen * 0.5 + 4;
    const towerBaseGeo = pool.getGeometry('prop:towerBase', () => {
      const plinth = new THREE.CylinderGeometry(3.2, 3.6, 1.8, 12);
      plinth.translate(0, 0.9, 0);
      const core = new THREE.CylinderGeometry(2.35, 2.75, 14.8, 16);
      core.translate(0, 8.6, 0);
      const cantCollar = new THREE.CylinderGeometry(4.9, 2.55, 1.4, 20);
      cantCollar.translate(0, 15.6, 0);
      const merged = mergeGeometries([plinth, core, cantCollar]);
      plinth.dispose();
      core.dispose();
      cantCollar.dispose();
      return merged;
    });
    const towerBase = new THREE.Mesh(towerBaseGeo, concreteMat);
    towerBase.position.set(pitLocalSign * (pitCenterAbs + 7.1), 0, towerZ);
    towerBase.castShadow = !device.isMobileOrTablet;

    // Prominent cantilevered curved glass Race Control observation drum
    const towerDeckGeo = pool.getGeometry('prop:towerDeck', () => new THREE.CylinderGeometry(5.6, 5.1, 3.6, 20));
    const towerDeck = new THREE.Mesh(towerDeckGeo, towerGlassMat);
    towerDeck.position.set(pitLocalSign * (pitCenterAbs + 7.1), 17.9, towerZ);

    // Bold crimson-red overhanging roof fascia cap + observation deck collar + telemetry spire
    const towerRoofMat = pool.getMaterial(
      'prop:towerRoofRed',
      () => new THREE.MeshStandardMaterial({ color: 0xdc2626, metalness: 0.36, roughness: 0.34 })
    );
    const towerRingGeo = pool.getGeometry('prop:towerObsRing', () => new THREE.CylinderGeometry(5.85, 5.85, 0.32, 20));
    const towerRing = new THREE.Mesh(towerRingGeo, gantryMat);
    towerRing.position.set(pitLocalSign * (pitCenterAbs + 7.1), 16.1, towerZ);

    const towerCapGeo = pool.getGeometry('prop:towerCap', () => {
      const redFascia = new THREE.CylinderGeometry(6.15, 5.95, 0.78, 20);
      const radome = new THREE.CylinderGeometry(1.15, 1.35, 0.75, 12);
      radome.translate(0, 0.72, 0);
      const spire = new THREE.CylinderGeometry(0.05, 0.14, 4.8, 6);
      spire.translate(1.4, 2.55, 0);
      const merged = mergeGeometries([redFascia, radome, spire]);
      redFascia.dispose();
      radome.dispose();
      spire.dispose();
      return merged;
    });
    const towerCap = new THREE.Mesh(towerCapGeo, towerRoofMat);
    towerCap.position.set(pitLocalSign * (pitCenterAbs + 7.1), 19.95, towerZ);
    sfGroup.add(towerBase, towerRing, towerDeck, towerCap);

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
    pitBoxMarks.instanceMatrix.needsUpdate = true;
    pitBoxMarks.computeBoundingSphere();
    sfGroup.add(pitBoxMarks);
  }

  group.add(sfGroup);

  // 5b-pit. Real Parallel Pit-Lane Ribbon Built from TrackDesign Pit Path Spline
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
      // Piecewise-smooth interpolation across pitPath waypoints handling t wraparound cleanly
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
    const pitSplineMatOpts: THREE.MeshStandardMaterialParameters = {
      map: textures.asphaltMap,
      color: 0x525b66,
      roughness: 0.74,
      metalness: 0.06,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    };
    if (!device.isMobilePhone) {
      pitSplineMatOpts.normalMap = textures.asphaltNormalMap;
      pitSplineMatOpts.normalScale = new THREE.Vector2(0.45, 0.45);
      pitSplineMatOpts.roughnessMap = textures.asphaltRoughnessMap;
    }
    const pitSplineMat = trackMat(new THREE.MeshStandardMaterial(pitSplineMatOpts));
    const pitSplineMesh = new THREE.Mesh(pitSplineGeo, pitSplineMat);
    pitSplineMesh.receiveShadow = true;
    group.add(pitSplineMesh);

    // Crisp white pit-lane boundary stripes & entry/exit amber blend bars
    const pitStripePositions: number[] = [];
    const pitStripeIndices: number[] = [];
    for (let i = 0; i < pitCenterPts.length; i++) {
      const c = pitCenterPts[i];
      const r = pitRights[i];
      const hw = pitWidths[i] * 0.5 - 0.12;
      const sideDir = design.pitSide < 0 ? 1 : -1; // track-facing edge of pit lane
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
  }

  // 5c. Multi-Level Overpass Viaduct Bridge Decks, Structural Fascias & Support Piers
  if (hasBridge) {
    const deckMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x1f2937,
        roughness: 0.72,
        metalness: 0.32,
        side: THREE.DoubleSide,
      })
    );
    const soffitGeo = trackGeo(
      buildRibbonGeometry(
        samples,
        -RUNOFF_HALF_WIDTH + 0.35,
        RUNOFF_HALF_WIDTH - 0.35,
        -1.08,
        vRepeatAsphalt,
        bridgeMask
      )
    );
    const soffitMesh = new THREE.Mesh(soffitGeo, deckMat);
    soffitMesh.castShadow = false;
    soffitMesh.receiveShadow = true;

    const fasciaLGeo = trackGeo(
      buildWallStripGeometry(
        samples,
        -RUNOFF_HALF_WIDTH + 0.32,
        1.08,
        0.55,
        bridgeMask,
        barrierRepeat,
        -1.08
      )
    );
    const fasciaRGeo = trackGeo(
      buildWallStripGeometry(
        samples,
        RUNOFF_HALF_WIDTH - 0.32,
        1.08,
        0.55,
        bridgeMask,
        barrierRepeat,
        -1.08
      )
    );
    const fasciaL = new THREE.Mesh(fasciaLGeo, deckMat);
    const fasciaR = new THREE.Mesh(fasciaRGeo, deckMat);
    group.add(soffitMesh, fasciaL, fasciaR);

    pool.resetMatrixScratch('bridgePiers');
    const pierDummy = new THREE.Object3D();
    const pierInterval = Math.max(4, Math.round(45 / segLen));
    const pierClearSq = (TRACK_HALF_WIDTH + 2.8) * (TRACK_HALF_WIDTH + 2.8);

    for (let i = 0; i < n; i += pierInterval) {
      if (!bridgeMask[i]) continue;
      const s = samples[i];
      const topY = s.position.y - 0.95;
      const botY = bridgeFloorY[i] - 1.4;
      const pierH = topY - botY;
      if (pierH < 3.5) continue;

      for (const side of [-1, 1]) {
        const off = safeLateralOffset(side * (TRACK_HALF_WIDTH + 1.8), s.curvature, 3.0);
        const px = s.position.x + s.right.x * off;
        const pz = s.position.z + s.right.z * off;

        let pierHitsLowerRoad = false;
        for (let j = 0; j < n; j += 2) {
          const other = samples[j];
          if (other.position.y >= s.position.y - 2.0) continue;
          const dx = other.position.x - px;
          const dz = other.position.z - pz;
          if (dx * dx + dz * dz < pierClearSq) {
            pierHitsLowerRoad = true;
            break;
          }
        }
        if (pierHitsLowerRoad) continue;

        pierDummy.position.set(px, botY + pierH * 0.5, pz);
        pierDummy.rotation.set(0, 0, 0);
        pierDummy.scale.set(1, pierH, 1);
        pierDummy.updateMatrix();
        pool.pushMatrixScratch('bridgePiers', pierDummy.matrix);
      }
    }

    const pierScratch = pool.getMatrixScratch('bridgePiers');
    if (pierScratch.count > 0) {
      const pierGeo = pool.getGeometry(
        'prop:bridgePier',
        () => new THREE.CylinderGeometry(0.95, 1.2, 1, 10)
      );
      const pierMat = pool.getMaterial(
        'prop:bridgePier',
        () =>
          new THREE.MeshStandardMaterial({
            color: 0x334155,
            roughness: 0.76,
            metalness: 0.22,
          })
      );
      const piers = pool.acquireInstancedMesh('im:bridgePiers', pierGeo, pierMat, pierScratch.count);
      piers.castShadow = !device.isMobileOrTablet;
      piers.receiveShadow = true;
      for (let idx = 0; idx < pierScratch.count; idx++) piers.setMatrixAt(idx, pierScratch.list[idx]);
      piers.instanceMatrix.needsUpdate = true;
      piers.computeBoundingSphere();
      group.add(piers);
    }
  }

  // 5b. Multi-Tier Venue-Styled Street Skyline Towers & Riviera Facades (grounded on sculpted terrain)
  let cityFacadeMat: THREE.MeshStandardMaterial | null = null;
  let cityBeaconMat: THREE.MeshStandardMaterial | null = null;
  const isHistoricStreet = profile.buildingStyle === 'historic';
  const isNeonStreet = profile.buildingStyle === 'neon';
  if (profile.biome === 'street') {
    pool.resetMatrixScratch('cityPodium');
    pool.resetMatrixScratch('citySkyline');
    pool.resetMatrixScratch('cityCrown');
    pool.resetMatrixScratch('cityBeacons');
    const cityColorsHex: number[] = [];
    const historicPalette = [0xf5e8d3, 0xe8cfa8, 0xd9a77e, 0xe3b896, 0xede5d8, 0xd8c3a5];
    const modernPalette = [0xdbe4ee, 0xc7d2de, 0xe2e8f0, 0xb8c4d4, 0xcbd5e1];
    const bDummy = new THREE.Object3D();
    const bRng = (seed: number) => {
      const x = Math.sin(seed * 91.3458) * 47453.5453;
      return x - Math.floor(x);
    };

    const stepB = Math.max(3, Math.floor(n / (isHistoricStreet ? 76 : 64)));
    for (let i = 0; i < n; i += stepB) {
      if (bridgeMask[i]) continue;
      const s = samples[i];
      for (const side of [-1, 1]) {
        const dist = 26 + bRng(i * 3 + (side > 0 ? 1 : 2)) * 56;
        const bx = s.position.x + s.right.x * side * dist;
        const bz = s.position.z + s.right.z * side * dist;
        if (Math.hypot(bx - sf.position.x, bz - sf.position.z) < 58) continue;
        if (terrain.sampleTrackDistance(bx, bz) < 23) continue;

        const groundY = terrain.sampleHeight(bx, bz) - 1.5;
        if (profile.hasWater && groundY < track.minElevationM - 1.0) continue;

        const w = (isHistoricStreet ? 14 : 13) + bRng(i + 11 + side * 5) * 15;
        const d = (isHistoricStreet ? 13 : 13) + bRng(i + 19 + side * 7) * 14;
        const h = (isHistoricStreet ? 14 : 26) + bRng(i + 37 + side * 11) * (isHistoricStreet ? 26 : 68);
        const baseYaw = Math.atan2(s.tangent.x, s.tangent.z);
        const podH = 5.5 + bRng(i + 7) * 4.5;

        bDummy.position.set(bx, groundY + podH * 0.5, bz);
        bDummy.rotation.set(0, baseYaw, 0);
        bDummy.scale.set(w * 1.15, podH, d * 1.15);
        bDummy.updateMatrix();
        pool.pushMatrixScratch('cityPodium', bDummy.matrix);

        bDummy.position.set(bx, groundY + h * 0.5, bz);
        bDummy.scale.set(w, h, d);
        bDummy.updateMatrix();
        pool.pushMatrixScratch('citySkyline', bDummy.matrix);
        const pal = isHistoricStreet ? historicPalette : modernPalette;
        cityColorsHex.push(pal[Math.floor(bRng(i + 53 + side * 19) * pal.length) % pal.length]);

        const crownH = isHistoricStreet ? 2.4 + bRng(i + 61) * 2.4 : 3.5 + bRng(i + 61) * 6.0;
        bDummy.position.set(bx, groundY + h + crownH * 0.5, bz);
        bDummy.scale.set(w * (isHistoricStreet ? 0.94 : 0.72), crownH, d * (isHistoricStreet ? 0.94 : 0.72));
        bDummy.updateMatrix();
        pool.pushMatrixScratch('cityCrown', bDummy.matrix);

        if (!isHistoricStreet) {
          bDummy.position.set(bx, groundY + h + crownH + 0.35, bz);
          bDummy.scale.set(w * 0.74, 0.7, d * 0.74);
          bDummy.updateMatrix();
          pool.pushMatrixScratch('cityBeacons', bDummy.matrix);
        }
      }
    }

    const bGeo = pool.getGeometry('prop:cityUnitBox', () => new THREE.BoxGeometry(1, 1, 1));
    const towerCrownGeo = pool.getGeometry('prop:cityCrownTiered', () => {
      const tier = new THREE.BoxGeometry(1, 0.65, 1);
      tier.translate(0, -0.175, 0);
      const upper = new THREE.BoxGeometry(0.68, 0.45, 0.68);
      upper.translate(0, 0.375, 0);
      const spire = new THREE.CylinderGeometry(0.025, 0.06, 0.9, 5);
      spire.translate(0, 0.95, 0);
      const merged = mergeGeometries([tier, upper, spire]);
      tier.dispose();
      upper.dispose();
      spire.dispose();
      return merged;
    });
    const rivieraRoofGeo = pool.getGeometry('prop:cityRivieraRoof', () => {
      const cornice = new THREE.BoxGeometry(1.06, 0.24, 1.06);
      cornice.translate(0, -0.36, 0);
      const roofHip = new THREE.CylinderGeometry(0.45, 0.72, 0.68, 4);
      roofHip.rotateY(Math.PI * 0.25);
      roofHip.translate(0, 0.1, 0);
      const cornNon = cornice.index ? cornice.toNonIndexed() : cornice.clone();
      const roofNon = roofHip.index ? roofHip.toNonIndexed() : roofHip.clone();
      const merged = mergeGeometries([cornNon, roofNon]);
      cornice.dispose();
      roofHip.dispose();
      cornNon.dispose();
      roofNon.dispose();
      merged.computeVertexNormals();
      return merged;
    });

    const podiumScratch = pool.getMatrixScratch('cityPodium');
    if (podiumScratch.count > 0) {
      const podMat = pool.getMaterial(
        'prop:cityPodium',
        () => new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.48, metalness: 0.45 })
      );
      podMat.color.setHex(isHistoricStreet ? 0xb8aa94 : 0x1e293b);
      podMat.roughness = isHistoricStreet ? 0.82 : 0.48;
      podMat.metalness = isHistoricStreet ? 0.08 : 0.45;
      const podMesh = pool.acquireInstancedMesh('im:cityPodium', bGeo, podMat, podiumScratch.count);
      for (let idx = 0; idx < podiumScratch.count; idx++) podMesh.setMatrixAt(idx, podiumScratch.list[idx]);
      podMesh.instanceMatrix.needsUpdate = true;
      podMesh.computeBoundingSphere();
      group.add(podMesh);
    }

    const cityScratch = pool.getMatrixScratch('citySkyline');
    if (cityScratch.count > 0) {
      cityFacadeMat = pool.getMaterial(
        isHistoricStreet ? 'prop:cityFacadeHistoric' : 'prop:cityFacadeModern',
        () =>
          new THREE.MeshStandardMaterial({
            map: isHistoricStreet ? textures.historicFacadeMap : textures.cityFacadeMap,
            emissiveMap: isHistoricStreet ? textures.historicFacadeMap : textures.cityFacadeMap,
            emissive: isHistoricStreet ? 0xffdfb0 : 0xffe6ba,
            emissiveIntensity: isHistoricStreet ? 0.0 : 0.14,
            roughness: isHistoricStreet ? 0.72 : 0.24,
            metalness: isHistoricStreet ? 0.08 : 0.62,
            envMapIntensity: isHistoricStreet ? 0.65 : 1.35,
          })
      );
      cityFacadeMat.color.setHex(isHistoricStreet ? 0xffffff : 0xffffff);
      cityFacadeMat.metalness = isHistoricStreet ? 0.08 : 0.62;
      cityFacadeMat.roughness = isHistoricStreet ? 0.72 : 0.24;
      cityFacadeMat.emissiveIntensity = isHistoricStreet ? 0.0 : 0.14;
      const cityMesh = pool.acquireInstancedMesh(
        'im:citySkyline',
        bGeo,
        cityFacadeMat,
        cityScratch.count,
        true
      );
      cityMesh.castShadow = false;
      cityMesh.receiveShadow = !device.isMobilePhone;
      const cCol = new THREE.Color();
      for (let idx = 0; idx < cityScratch.count; idx++) {
        cityMesh.setMatrixAt(idx, cityScratch.list[idx]);
        cCol.setHex(cityColorsHex[idx]);
        cityMesh.setColorAt(idx, cCol);
      }
      cityMesh.instanceMatrix.needsUpdate = true;
      if (cityMesh.instanceColor) cityMesh.instanceColor.needsUpdate = true;
      cityMesh.computeBoundingSphere();
      group.add(cityMesh);
    }

    const crownScratch = pool.getMatrixScratch('cityCrown');
    if (crownScratch.count > 0) {
      const crownMat = pool.getMaterial(
        'prop:cityCrown',
        () => new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.3, metalness: 0.72 })
      );
      crownMat.color.setHex(isHistoricStreet ? 0xb55d42 : 0x334155);
      crownMat.roughness = isHistoricStreet ? 0.78 : 0.3;
      crownMat.metalness = isHistoricStreet ? 0.08 : 0.72;
      const crownMesh = pool.acquireInstancedMesh(
        'im:cityCrown',
        isHistoricStreet ? rivieraRoofGeo : towerCrownGeo,
        crownMat,
        crownScratch.count
      );
      for (let idx = 0; idx < crownScratch.count; idx++) crownMesh.setMatrixAt(idx, crownScratch.list[idx]);
      crownMesh.instanceMatrix.needsUpdate = true;
      crownMesh.computeBoundingSphere();
      group.add(crownMesh);
    }

    const beaconScratch = pool.getMatrixScratch('cityBeacons');
    if (beaconScratch.count > 0) {
      cityBeaconMat = pool.getMaterial(
        'prop:cityBeacon',
        () =>
          new THREE.MeshStandardMaterial({
            color: 0x38bdf8,
            emissive: 0x38bdf8,
            emissiveIntensity: 0.45,
            roughness: 0.25,
          })
      );
      const beaconHex = isNeonStreet ? 0xe879f9 : 0x38bdf8;
      cityBeaconMat.color.setHex(beaconHex);
      cityBeaconMat.emissive.setHex(beaconHex);
      cityBeaconMat.emissiveIntensity = 0.45;
      const beaconMesh = pool.acquireInstancedMesh('im:cityBeacons', bGeo, cityBeaconMat, beaconScratch.count);
      for (let idx = 0; idx < beaconScratch.count; idx++) beaconMesh.setMatrixAt(idx, beaconScratch.list[idx]);
      beaconMesh.instanceMatrix.needsUpdate = true;
      beaconMesh.computeBoundingSphere();
      group.add(beaconMesh);
    }
  }

  // 5d. Coastal Harbor Yachts (sculpted pointed-bow hull + multi-tier flybridge + tinted wrap glazing)
  if (profile.hasWater && profile.customTheme !== 'caldera' && profile.customTheme !== 'glacier') {
    const yachtCount = device.isMobileOrTablet ? 10 : 18;
    const hullGeo = pool.getGeometry('prop:yachtHullSculpted', () => {
      const hullShape = new THREE.Shape();
      hullShape.moveTo(0, 6.8);     // pointed bow
      hullShape.quadraticCurveTo(1.75, 2.4, 1.82, -2.5);
      hullShape.lineTo(1.62, -6.2); // transom corner
      hullShape.lineTo(-1.62, -6.2);
      hullShape.lineTo(-1.82, -2.5);
      hullShape.quadraticCurveTo(-1.75, 2.4, 0, 6.8);
      const hull = new THREE.ExtrudeGeometry(hullShape, {
        depth: 1.45,
        bevelEnabled: true,
        bevelThickness: 0.14,
        bevelSize: 0.1,
        bevelSegments: 2,
      });
      hull.rotateX(Math.PI / 2);
      hull.translate(0, 1.45, 0);

      const deckHouse = new THREE.BoxGeometry(2.45, 0.72, 6.8);
      deckHouse.translate(0, 1.78, -1.25);
      const hullNonIdx = hull.index ? hull.toNonIndexed() : hull.clone();
      const deckNonIdx = deckHouse.index ? deckHouse.toNonIndexed() : deckHouse.clone();
      const merged = mergeGeometries([hullNonIdx, deckNonIdx]);
      hull.dispose();
      deckHouse.dispose();
      hullNonIdx.dispose();
      deckNonIdx.dispose();
      merged.computeVertexNormals();
      return merged;
    });
    const cabinGeo = pool.getGeometry('prop:yachtCabinSculpted', () => {
      const bridgeGlass = new THREE.BoxGeometry(2.2, 0.92, 5.2);
      bridgeGlass.translate(0, 2.52, -0.8);
      const flyRoof = new THREE.BoxGeometry(2.1, 0.18, 4.4);
      flyRoof.translate(0, 3.1, -1.1);
      const radarMast = new THREE.CylinderGeometry(0.06, 0.12, 1.5, 6);
      radarMast.translate(0, 3.85, -1.2);
      const bgNonIdx = bridgeGlass.index ? bridgeGlass.toNonIndexed() : bridgeGlass.clone();
      const frNonIdx = flyRoof.index ? flyRoof.toNonIndexed() : flyRoof.clone();
      const rmNonIdx = radarMast.index ? radarMast.toNonIndexed() : radarMast.clone();
      const merged = mergeGeometries([bgNonIdx, frNonIdx, rmNonIdx]);
      bridgeGlass.dispose();
      flyRoof.dispose();
      radarMast.dispose();
      bgNonIdx.dispose();
      frNonIdx.dispose();
      rmNonIdx.dispose();
      merged.computeVertexNormals();
      return merged;
    });
    const hullMat = pool.getMaterial(
      'prop:yachtHull',
      () => new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.2, metalness: 0.15 })
    );
    const cabinMat = pool.getMaterial(
      'prop:yachtCabin',
      () => new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.14, metalness: 0.72, envMapIntensity: 1.45 })
    );
    const hulls = pool.acquireInstancedMesh('im:yachtHulls', hullGeo, hullMat, yachtCount);
    const cabins = pool.acquireInstancedMesh('im:yachtCabins', cabinGeo, cabinMat, yachtCount);
    const yDummy = new THREE.Object3D();
    const waterCx = track.bounds.centerX + track.bounds.radius * 1.48;
    const waterCz = track.bounds.centerZ - track.bounds.radius * 0.45;
    const waterY = track.minElevationM - 1.25;

    for (let idx = 0; idx < yachtCount; idx++) {
      const ang = (idx / yachtCount) * Math.PI * 1.6 - 0.8;
      const rad = track.bounds.radius * (0.42 + ((idx * 37) % 100) / 145);
      const yx = waterCx + fastCos(ang) * rad * 0.65;
      const yz = waterCz + fastSin(ang) * rad * 0.85;
      const scale = 0.8 + ((idx * 19) % 7) * 0.12;
      yDummy.position.set(yx, waterY, yz);
      yDummy.rotation.set(0, ((idx * 53) % 628) * 0.01, 0);
      yDummy.scale.setScalar(scale);
      yDummy.updateMatrix();
      hulls.setMatrixAt(idx, yDummy.matrix);
      cabins.setMatrixAt(idx, yDummy.matrix);
    }
    hulls.instanceMatrix.needsUpdate = true;
    cabins.instanceMatrix.needsUpdate = true;
    hulls.computeBoundingSphere();
    cabins.computeBoundingSphere();
    group.add(hulls, cabins);
  }

  // 6. Varied Multi-Layered Procedural Foliage & Authentic Grand Prix Trackside Props
  const floodlightLampMaterial = pool.getMaterial(
    'prop:floodLamp',
    () =>
      new THREE.MeshStandardMaterial({
        color: 0xe2e8f0,
        emissive: 0xfff3d1,
        emissiveIntensity: 0.0,
        roughness: 0.3,
      })
  );
  floodlightLampMaterial.emissiveIntensity = 0.0;

  const propsHandle = populateFoliageAndProps({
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
    trackHalfWidth: TRACK_HALF_WIDTH,
    runoffHalfWidth: RUNOFF_HALF_WIDTH,
    safeLateralOffset,
    isOffsetClearOfTrack,
    floodlightLampMaterial,
  });
  group.add(propsHandle.group);

  const groundMeshesForReflPass: THREE.Object3D[] = [
    terrain.mesh,
    asphaltMesh,
    leftVerge,
    rightVerge,
    leftSoilMesh,
    rightSoilMesh,
    leftGravelMesh,
    rightGravelMesh,
    leftAsphaltRunoff,
    rightAsphaltRunoff,
  ];

  const debugOverlayGroup = buildTrackDebugOverlay(track, design, trackGeo, trackMat);
  group.add(debugOverlayGroup);

  return {
    group,
    floodlightLampMaterial,
    startLightMaterials,
    setNightModeFactor: (factor: number) => {
      floodlightLampMaterial.emissiveIntensity = factor * 4.2;
      if (cityFacadeMat) {
        cityFacadeMat.emissiveIntensity = isHistoricStreet ? factor * 0.45 : 0.12 + factor * 1.25;
      }
      if (cityBeaconMat) {
        cityBeaconMat.emissiveIntensity = 0.45 + factor * 1.85;
      }
    },
    setAtmosphere: (horizonColor, sunDir, sunColor, nightFactor, cloudCover = 0.25) => {
      terrain.updateAtmosphere(horizonColor, sunDir, sunColor, nightFactor, cloudCover);
      waterHorizonUniform.value.copy(horizonColor);
      waterSunDirUniform.value.copy(sunDir).normalize();
      waterSunColorUniform.value.copy(sunColor);
      waterNightUniform.value = nightFactor;
      cloudCoverUniform.value = cloudCover;
    },
    setWetMode: (wet: boolean) => {
      wetUniform.value = wet ? 1.0 : 0.0;
      drynessUniform.value = wet ? 0.12 : 1.0;
      rainIntensityUniform.value = wet ? 0.72 : 0.0;
      puddleCoverageUniform.value = wet ? 0.68 : 0.0;
      rippleSpeedUniform.value = wet ? 1.05 : 0.0;
      terrain.setWetMode(wet);
      asphaltMat.roughness = wet ? 0.24 : 0.76;
      asphaltMat.metalness = wet ? 0.3 : 0.07;
      asphaltMat.envMapIntensity = wet ? 1.65 : 1.05;
      asphaltMat.color.setHex(wet ? 0x9aa3ae : 0xffffff);
    },
    setSurfaceEvolution: (
      wetness: number,
      dryness: number,
      rainIntensity = 0,
      puddleCoverage = 0,
      rippleSpeed = 0.9
    ) => {
      const w = THREE.MathUtils.clamp(wetness, 0, 1);
      const d = THREE.MathUtils.clamp(dryness, 0, 1);
      wetUniform.value = w;
      drynessUniform.value = d;
      rainIntensityUniform.value = THREE.MathUtils.clamp(rainIntensity, 0, 1);
      puddleCoverageUniform.value = THREE.MathUtils.clamp(puddleCoverage, 0, 1);
      rippleSpeedUniform.value = THREE.MathUtils.clamp(rippleSpeed, 0, 2);
      terrain.setWetMode(w > 0.35);
      asphaltMat.roughness = THREE.MathUtils.lerp(0.76, THREE.MathUtils.lerp(0.20, 0.46, d * 0.65), w);
      asphaltMat.metalness = THREE.MathUtils.lerp(0.07, 0.28, w);
      asphaltMat.envMapIntensity = THREE.MathUtils.lerp(1.05, 1.65, w);
      asphaltMat.color.setRGB(
        THREE.MathUtils.lerp(1, 0.62, w * (1 - d * 0.4)),
        THREE.MathUtils.lerp(1, 0.66, w * (1 - d * 0.4)),
        THREE.MathUtils.lerp(1, 0.71, w * (1 - d * 0.4))
      );
    },
    setReflectionTexture: (tex: THREE.Texture | null, vpMatrix?: THREE.Matrix4, strength = 0) => {
      reflMapUniform.value = tex ?? neutralReflTex;
      if (vpMatrix) {
        reflVPUniform.value.copy(vpMatrix);
      }
      reflStrengthUniform.value = tex ? THREE.MathUtils.clamp(strength, 0, 1) : 0;
    },
    setReflectionPassActive: (active: boolean) => {
      for (let i = 0; i < groundMeshesForReflPass.length; i++) {
        groundMeshesForReflPass[i].visible = !active;
      }
    },
    setTrackDebugVisible: (visible: boolean) => {
      debugOverlayGroup.visible = visible;
    },
    setRaceSignals: (flagState: RaceFlagState, weather: WeatherMode, drsActive: boolean, timeSec = 0) => {
      const sig = resolveRaceSignals({ flagState, weather, drsActive, timeSec });
      propsHandle.updateSignals(sig.marshalHex, sig.marshalEmissive, sig.drsHex, sig.drsEmissive);
    },
    updateTime: (timeSec: number, cameraPos?: THREE.Vector3) => {
      waterTimeUniform.value = timeSec;
      terrain.updateTime?.(timeSec);
      propsHandle.updateLod(timeSec, cameraPos);
    },
    setStartLights: (litCount: number) => {
      for (let i = 0; i < startLightMaterials.length; i++) {
        startLightMaterials[i].emissiveIntensity = i < litCount ? 3.8 : 0.0;
      }
    },
    sampleTerrainHeight: (x: number, z: number) => terrain.sampleHeight(x, z),
    rainOcclusionVolumes,
    dispose: () => {
      neutralReflTex.dispose();
      propsHandle.dispose();
      terrain.dispose();
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
      pool.releaseActiveAssets();
      if (!externalPool) {
        pool.dispose();
      }
    },
  };
}
