import * as THREE from 'three';
import { TrackDesignData } from '../../track/TrackDesign';
import { TrackData } from '../../types/racing';

export const TRACK_HALF_WIDTH = 7.2;
export const RUNOFF_HALF_WIDTH = 12.6;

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
export function fastSin(rad: number): number {
  return SIN_LUT[((rad * RAD_TO_LUT) | 0) & TRIG_LUT_MASK];
}
export function fastCos(rad: number): number {
  return COS_LUT[((rad * RAD_TO_LUT) | 0) & TRIG_LUT_MASK];
}

export function safeLateralOffset(offset: number, curvature: number, minInnerOffset = 1.5): number {
  const sign = Math.sign(offset) || 1;
  const absOff = Math.abs(offset);
  // Inside of a turn only. Clamp to just short of the turn centre so a wide
  // verge or kerb cannot fold across the racing line. Never pull a vertex
  // inward of `minInnerOffset` (pass the asphalt edge when the ribbon must
  // stay off the tarmac).
  if (offset * curvature < -0.45 && absOff > minInnerOffset) {
    const turnRadius = 1 / Math.max(0.001, Math.abs(curvature));
    const maxSafe = Math.min(absOff, Math.max(minInnerOffset, turnRadius * 0.9));
    return sign * maxSafe;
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

export function getRoadCamberSin(camberRad: number): number {
  return Math.sin(THREE.MathUtils.clamp(camberRad, -0.1, 0.1) * 0.62);
}

export function getRoadCamberLift(lateralOffsetM: number, camberRad: number): number {
  return lateralOffsetM * getRoadCamberSin(camberRad);
}

function smoothstep01(edge0: number, edge1: number, x: number): number {
  const t = THREE.MathUtils.clamp((x - edge0) / Math.max(1e-6, edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

export function buildRibbonGeometry(
  samples: TrackData['samples'],
  offsetLeft: number | ((idx: number) => number),
  offsetRight: number | ((idx: number) => number),
  yOffset: number | ((idx: number) => number),
  uRepeatAlongLength: number,
  mask?: boolean[],
  clampInner = true,
  yOuterDelta: number | ((idx: number) => number) = 0,
  design?: TrackDesignData,
  camberBySample?: (idx: number) => number
): THREE.BufferGeometry {
  const n = samples.length;
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const surfAttr: number[] = [];
  const indices: number[] = [];
  const spans: number[] = [];

  for (let i = 0; i <= n; i++) {
    const idx = i % n;
    const s = samples[idx];
    const baseL = typeof offsetLeft === 'function' ? offsetLeft(idx) : offsetLeft;
    const baseR = typeof offsetRight === 'function' ? offsetRight(idx) : offsetRight;
    const effL = clampInner ? safeLateralOffset(baseL, s.curvature, 0.8) : baseL;
    const effR = clampInner ? safeLateralOffset(baseR, s.curvature, 0.8) : baseR;
    spans.push(Math.abs(effR - effL));
    const yBase = typeof yOffset === 'function' ? yOffset(idx) : yOffset;
    const yOut = typeof yOuterDelta === 'function' ? yOuterDelta(idx) : yOuterDelta;
    const leftDelta = Math.abs(baseL) > Math.abs(baseR) ? yOut : 0;
    const rightDelta = Math.abs(baseR) > Math.abs(baseL) ? yOut : 0;
    const camberRad = camberBySample ? camberBySample(idx) : 0;
    const camberLiftL = camberBySample ? getRoadCamberLift(effL, camberRad) : 0;
    const camberLiftR = camberBySample ? getRoadCamberLift(effR, camberRad) : 0;

    _tmpPL.copy(s.position).addScaledVector(s.right, effL);
    _tmpPR.copy(s.position).addScaledVector(s.right, effR);
    _tmpPL.y += yBase + leftDelta + camberLiftL;
    _tmpPR.y += yBase + rightDelta + camberLiftR;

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
    if (spans[i] < 0.45 || spans[i + 1] < 0.45) continue;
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
const SWEPT_ROAD_DY = [-0.022, 0.0, 0.014, 0.028, 0.035, 0.028, 0.014, 0.0, -0.022];
const SWEPT_ROAD_AO = [0.78, 1.04, 0.99, 0.94, 0.91, 0.94, 0.99, 1.04, 0.78];

export function buildSweptAsphaltGeometry(
  samples: TrackData['samples'],
  design: TrackDesignData,
  uRepeatAlongLength: number,
  baseYOffset = 0.02
): THREE.BufferGeometry {
  const n = samples.length;
  const cols = SWEPT_ROAD_U.length;
  const totalCols = cols + 2;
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
    const effL = safeLateralOffset(-ds.halfWidthLeftM, s.curvature, 2.4);
    const effR = safeLateralOffset(ds.halfWidthRightM, s.curvature, 2.4);
    const normGroove = Math.max(
      0,
      Math.min(1, (ds.racingLineLatM + ds.halfWidthLeftM) / Math.max(4, ds.halfWidthLeftM + ds.halfWidthRightM))
    );
    const brakingWeight = ds.cornerPhase === 'entry' ? 1.0 : ds.cornerPhase === 'apex' ? 0.55 : 0.0;
    const camberSin = getRoadCamberSin(ds.camberRad);
    // FIA Grade 1 cross-section engineering: crowned drainage on straights transitions smoothly
    // into a single-plane superelevated crossfall inside banked corners to remove the upsetting crest.
    const crownScale = 1.0 - smoothstep01(0.015, 0.045, Math.abs(ds.camberRad));
    const v = (i / n) * uRepeatAlongLength;

    _tmpPL.copy(s.position).addScaledVector(s.right, effL - 0.09);
    _tmpPL.y += baseYOffset + effL * camberSin - 0.24;
    positions.push(_tmpPL.x, _tmpPL.y, _tmpPL.z);
    normals.push(-s.right.x, 0.25, -s.right.z);
    uvs.push(0, v);
    surfAttr.push(ds.rubberLevel, ds.patchMask, normGroove, brakingWeight);
    crossAoAttr.push(0.62);

    for (let c = 0; c < cols; c++) {
      const u = SWEPT_ROAD_U[c];
      const lat = effL + (effR - effL) * u;
      // Preserve crisp drainage bevel at the outer white-line shoulder even when banked.
      const edgeDrop = c === 0 || c === cols - 1 ? SWEPT_ROAD_DY[c] : SWEPT_ROAD_DY[c] * crownScale;
      _tmpPL.copy(s.position).addScaledVector(s.right, lat);
      _tmpPL.y += baseYOffset + edgeDrop + lat * camberSin;

      positions.push(_tmpPL.x, _tmpPL.y, _tmpPL.z);
      normals.push(s.normal.x, s.normal.y, s.normal.z);
      uvs.push(u, v);
      surfAttr.push(ds.rubberLevel, ds.patchMask, normGroove, brakingWeight);
      crossAoAttr.push(SWEPT_ROAD_AO[c]);
    }

    _tmpPL.copy(s.position).addScaledVector(s.right, effR + 0.09);
    _tmpPL.y += baseYOffset + effR * camberSin - 0.24;
    positions.push(_tmpPL.x, _tmpPL.y, _tmpPL.z);
    normals.push(s.right.x, 0.25, s.right.z);
    uvs.push(1, v);
    surfAttr.push(ds.rubberLevel, ds.patchMask, normGroove, brakingWeight);
    crossAoAttr.push(0.62);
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

  // Decouple road-deck normals from the -0.24m outer drop skirt so the white track-limit line
  // never suffers bent or darkened normal shading along corner borders.
  const nAttr = geo.attributes.normal as THREE.Float32BufferAttribute;
  const pAttr = geo.attributes.position as THREE.Float32BufferAttribute;
  const _nLat = new THREE.Vector3();
  const _nFwd = new THREE.Vector3();
  const _nDeck = new THREE.Vector3();
  for (let i = 0; i <= n; i++) {
    const row = i * totalCols;
    const prevRow = ((i - 1 + n) % n) * totalCols;
    const nextRow = ((i + 1) % n) * totalCols;
    const s = samples[i % n];

    // Keep skirt columns strictly outward-facing.
    const lLen = Math.hypot(-s.right.x, 0.22, -s.right.z) || 1;
    nAttr.setXYZ(row, -s.right.x / lLen, 0.22 / lLen, -s.right.z / lLen);
    nAttr.setXYZ(row + totalCols - 1, s.right.x / lLen, 0.22 / lLen, s.right.z / lLen);

    // Recompute edge deck normals (c=1 and c=cols) using only top-deck neighbors.
    for (const edgeCol of [1, cols]) {
      const idxV = row + edgeCol;
      const inCol = edgeCol === 1 ? edgeCol + 1 : edgeCol - 1;
      const idxIn = row + inCol;
      const idxPrev = prevRow + edgeCol;
      const idxNext = nextRow + edgeCol;
      if (edgeCol === 1) {
        _nLat.set(
          pAttr.getX(idxIn) - pAttr.getX(idxV),
          pAttr.getY(idxIn) - pAttr.getY(idxV),
          pAttr.getZ(idxIn) - pAttr.getZ(idxV)
        );
      } else {
        _nLat.set(
          pAttr.getX(idxV) - pAttr.getX(idxIn),
          pAttr.getY(idxV) - pAttr.getY(idxIn),
          pAttr.getZ(idxV) - pAttr.getZ(idxIn)
        );
      }
      _nFwd.set(
        pAttr.getX(idxNext) - pAttr.getX(idxPrev),
        pAttr.getY(idxNext) - pAttr.getY(idxPrev),
        pAttr.getZ(idxNext) - pAttr.getZ(idxPrev)
      );
      _nDeck.crossVectors(_nFwd, _nLat);
      if (_nDeck.y < 0) _nDeck.negate();
      if (_nDeck.lengthSq() > 1e-8) {
        _nDeck.normalize();
        nAttr.setXYZ(idxV, _nDeck.x, _nDeck.y, _nDeck.z);
      }
    }
  }
  nAttr.needsUpdate = true;
  return geo;
}

export function buildProfiledCurbGeometry(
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
    const cType = side === 'left' ? ds.curbLeftType : ds.curbRightType;
    const cw = Math.max(0.55, side === 'left' ? ds.curbLeftWidthM : ds.curbRightWidthM);
    const rawH = Math.max(0.032, side === 'left' ? ds.curbLeftHeightM : ds.curbRightHeightM);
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

    // Distinct FIA Grade 1 kerb cross-sections while preserving exact 6-ring topology.
    let f1 = 0.14;
    let f2 = 0.44;
    let f3 = 0.74;
    let f4 = 0.92;
    let y0 = 0.012;
    let y1 = 0.024 + rawH * 0.92;
    let y2 = 0.03 + rawH * 1.18;
    let y3 = 0.024 + rawH * 1.02;
    let y4 = 0.008 + rawH * 0.34;

    if (cType === 'negative_exit') {
      // Type 1 flat/negative exit kerb: subtle lip rising minimally and dipping to drain edge.
      f1 = 0.12; f2 = 0.46; f3 = 0.78; f4 = 0.93;
      y0 = 0.008;
      y1 = 0.016 + rawH * 0.28;
      y2 = 0.012 + rawH * 0.16;
      y3 = 0.004 + rawH * 0.04;
      y4 = -0.006;
    } else if (cType === 'bevelled') {
      // Type 2 beveled wedge kerb: linear ramp up to sharp outer crest.
      f1 = 0.18; f2 = 0.48; f3 = 0.76; f4 = 0.91;
      y0 = 0.010;
      y1 = 0.020 + rawH * 0.56;
      y2 = 0.026 + rawH * 1.05;
      y3 = 0.024 + rawH * 0.98;
      y4 = 0.006 + rawH * 0.26;
    } else if (cType === 'positive_apex') {
      // Type 3 positive apex rumble kerb: crisp step rise & flat high plateau.
      f1 = 0.10; f2 = 0.34; f3 = 0.72; f4 = 0.90;
      y0 = 0.012;
      y1 = 0.028 + rawH * 1.12;
      y2 = 0.034 + rawH * 1.32;
      y3 = 0.030 + rawH * 1.18;
      y4 = 0.010 + rawH * 0.38;
    } else if (cType === 'sausage') {
      // Reinforced backing kerb beneath instanced FIA sausage deterrents.
      f1 = 0.12; f2 = 0.40; f3 = 0.76; f4 = 0.92;
      y0 = 0.012;
      y1 = 0.026 + rawH * 0.95;
      y2 = 0.032 + rawH * 1.18;
      y3 = 0.028 + rawH * 1.08;
      y4 = 0.008 + rawH * 0.32;
    } else if (cType === 'combo') {
      // Double-step transition kerb (inner bevel + raised outer rumble crest).
      f1 = 0.16; f2 = 0.44; f3 = 0.68; f4 = 0.89;
      y0 = 0.010;
      y1 = 0.022 + rawH * 0.62;
      y2 = 0.026 + rawH * 0.78;
      y3 = 0.034 + rawH * 1.24;
      y4 = 0.010 + rawH * 0.34;
    } else {
      // Painted low-relief kerb strip.
      f1 = 0.14; f2 = 0.44; f3 = 0.76; f4 = 0.92;
      y0 = 0.010;
      y1 = 0.018 + rawH * 0.42;
      y2 = 0.020 + rawH * 0.48;
      y3 = 0.016 + rawH * 0.38;
      y4 = 0.004 + rawH * 0.12;
    }

    const o0 = safeLateralOffset(innerBase, s.curvature, 0.75);
    const o1 = safeLateralOffset(innerBase + dir * (cw * f1), s.curvature, 0.75);
    const o2 = safeLateralOffset(innerBase + dir * (cw * f2), s.curvature, 0.75);
    const o3 = safeLateralOffset(innerBase + dir * (cw * f3), s.curvature, 0.75);
    const o4 = safeLateralOffset(innerBase + dir * (cw * f4), s.curvature, 0.75);
    const o5 = safeLateralOffset(innerBase + dir * cw, s.curvature, 0.75);

    y0 *= taper;
    y1 *= taper;
    y2 *= taper;
    y3 *= taper;
    y4 *= taper;
    const y5 = -0.085;

    const ring =
      side === 'left'
        ? [
            { off: o5, dy: y5, u: 1.0 },
            { off: o4, dy: y4, u: f4 },
            { off: o3, dy: y3, u: f3 },
            { off: o2, dy: y2, u: f2 },
            { off: o1, dy: y1, u: f1 },
            { off: o0, dy: y0, u: 0.0 },
          ]
        : [
            { off: o0, dy: y0, u: 0.0 },
            { off: o1, dy: y1, u: f1 },
            { off: o2, dy: y2, u: f2 },
            { off: o3, dy: y3, u: f3 },
            { off: o4, dy: y4, u: f4 },
            { off: o5, dy: y5, u: 1.0 },
          ];

    const v = (i / n) * uRepeatAlongLength;
    for (let k = 0; k < 6; k++) {
      const pt = ring[k];
      _tmpPL.copy(s.position).addScaledVector(s.right, pt.off);
      // Snap kerb vertically to exact road banking elevation so zero gap or burial occurs.
      const bankLift = getRoadCamberLift(pt.off, ds.camberRad);
      positions.push(_tmpPL.x, _tmpPL.y + pt.dy + bankLift, _tmpPL.z);
      uvs.push(pt.u, v);
    }
  }

  for (let i = 0; i < n; i++) {
    if (!mask[i] || !mask[(i + 1) % n]) continue;
    const row0 = i * 6;
    const row1 = (i + 1) * 6;
    for (let k = 0; k < 5; k++) {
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

export function buildWallStripGeometry(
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

export function buildProfiledBarrierGeometry(
  samples: TrackData['samples'],
  lateralOffset: (idx: number) => number,
  height: number,
  mask: boolean[],
  vScale: number,
  style: 'armco' | 'tecpro' | 'concrete' = 'armco'
): THREE.BufferGeometry {
  const n = samples.length;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const profilePts =
    style === 'tecpro'
      ? [
          { latIn: 0.48, dy: -0.42, vTex: 0.0 },
          { latIn: 0.42, dy: 0.24, vTex: 0.18 },
          { latIn: 0.37, dy: height * 0.52, vTex: 0.48 },
          { latIn: 0.33, dy: height - 0.12, vTex: 0.88 },
          { latIn: 0.20, dy: height + 0.05, vTex: 1.0 },
          { latIn: -0.40, dy: height + 0.05, vTex: 0.86 },
          { latIn: -0.46, dy: -0.42, vTex: 0.0 },
        ]
      : style === 'concrete'
        ? [
            { latIn: 0.44, dy: -0.42, vTex: 0.0 },
            { latIn: 0.36, dy: 0.22, vTex: 0.16 },
            { latIn: 0.22, dy: 0.44, vTex: 0.32 },
            { latIn: 0.14, dy: height - 0.08, vTex: 0.94 },
            { latIn: 0.08, dy: height + 0.04, vTex: 1.0 },
            { latIn: -0.32, dy: height + 0.04, vTex: 0.88 },
            { latIn: -0.36, dy: -0.42, vTex: 0.0 },
          ]
        : [
            { latIn: 0.32, dy: -0.42, vTex: 0.0 },
            { latIn: 0.22, dy: 0.24, vTex: 0.18 },
            { latIn: 0.08, dy: 0.36, vTex: 0.28 },
            { latIn: 0.22, dy: 0.52, vTex: 0.40 },
            { latIn: 0.08, dy: 0.78, vTex: 0.58 },
            { latIn: 0.22, dy: height - 0.16, vTex: 0.84 },
            { latIn: 0.22, dy: height - 0.04, vTex: 0.94 },
            { latIn: 0.06, dy: height + 0.05, vTex: 1.0 },
            { latIn: -0.24, dy: height + 0.05, vTex: 0.88 },
            { latIn: -0.24, dy: -0.42, vTex: 0.0 },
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

export function isOffsetClearOfTrack(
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

export function buildTrackDebugOverlay(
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
