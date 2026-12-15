import { CircuitMeta, TrackData, TrackSample } from '../types/racing';

export type CurbType =
  | 'none'
  | 'positive_apex'
  | 'negative_exit'
  | 'bevelled'
  | 'combo'
  | 'painted'
  | 'sausage';

export type RunoffType = 'asphalt' | 'gravel' | 'grass' | 'street_apron';

export type BarrierType = 'armco' | 'tecpro' | 'concrete_wall' | 'safer';

export type CornerPhase = 'straight' | 'entry' | 'apex' | 'exit';

export type VenueArchetype =
  | 'permanent_high_speed'
  | 'street_circuit'
  | 'technical_parkland'
  | 'desert_modern'
  | 'custom';

export interface TrackDesignSample {
  sectorId: 1 | 2 | 3;
  cornerId: string | null;
  cornerName: string | null;
  cornerPhase: CornerPhase;
  targetEntryKmh: number;
  targetApexKmh: number;
  targetExitKmh: number;
  brakingDistM: number;
  halfWidthLeftM: number;
  halfWidthRightM: number;
  camberRad: number;
  curbLeftType: CurbType;
  curbLeftWidthM: number;
  curbLeftHeightM: number;
  curbRightType: CurbType;
  curbRightWidthM: number;
  curbRightHeightM: number;
  runoffLeftType: RunoffType;
  runoffLeftWidthM: number;
  runoffLeftSlope: number;
  runoffRightType: RunoffType;
  runoffRightWidthM: number;
  runoffRightSlope: number;
  barrierLeftType: BarrierType;
  barrierLeftOffsetM: number;
  barrierRightType: BarrierType;
  barrierRightOffsetM: number;
  legalLeftM: number;
  legalRightM: number;
  kerbLegalBonusM: number;
  offtrackPenaltyFactor: number;
  racingLineLatM: number;
  overtakingWidthM: number;
  rubberLevel: number;
  patchMask: number;
  drainageSlope: number;
}

export interface CornerZoneSpec {
  id: string;
  name: string;
  startT: number;
  apexT: number;
  endT: number;
  direction: -1 | 1; // -1 left turn, +1 right turn (in track-right coords)
  targetEntryKmh: number;
  targetApexKmh: number;
  targetExitKmh: number;
  brakingDistM?: number;
  halfWidthLeftM?: number;
  halfWidthRightM?: number;
  camberRad?: number;
  insideCurb?: CurbType;
  exitCurb?: CurbType;
  runoffType?: RunoffType;
  runoffWidthM?: number;
  barrierType?: BarrierType;
  barrierOffsetM?: number;
  overtakingZone?: boolean;
}

export interface PitLaneNode {
  sRatio: number;
  lateralOffsetM: number;
  widthM: number;
  speedLimitKmh: number;
  isBox?: boolean;
}

export interface TrackAnchorMarker {
  t: number;
  type: 'braking_board' | 'drs_board' | 'marshal_post' | 'grandstand' | 'landmark';
  side: -1 | 1;
  label: string;
  distanceM?: number;
}

export interface TrackDesignCriticCheck {
  id: string;
  label: string;
  passed: boolean;
  severity: 'pass' | 'warning' | 'error';
  detail: string;
}

export interface TrackDesignCriticReport {
  score: number;
  passed: boolean;
  source: 'authored' | 'derived-curvature';
  isFallbackPit: boolean;
  summary: string;
  checks: TrackDesignCriticCheck[];
}

export interface TrackDesignData {
  schemaVersion: number;
  circuitId: string;
  venueType: VenueArchetype;
  source: 'authored' | 'derived-curvature';
  isFallbackPit: boolean;
  designHash: string;
  sectorSplitsT: [number, number];
  pitSide: -1 | 1;
  corners: CornerZoneSpec[];
  samples: TrackDesignSample[];
  pitPath: PitLaneNode[];
  anchors: TrackAnchorMarker[];
  criticReport?: TrackDesignCriticReport;
}

export const TRACK_DESIGN_SCHEMA_VERSION = 2;

export function inferVenueArchetype(circuit: CircuitMeta): VenueArchetype {
  if (circuit.isCustom) return 'custom';
  if (circuit.id === 'mc-1929' || circuit.id === 'az-2016' || circuit.id === 'sg-2008' || circuit.id === 'us-2023') {
    return 'street_circuit';
  }
  if (circuit.id === 'be-1925' || circuit.id === 'it-1922' || circuit.id === 'gb-1948' || circuit.id === 'at-1969') {
    return 'permanent_high_speed';
  }
  if (circuit.id === 'bh-2002' || circuit.id === 'bh-2004' || circuit.id === 'sa-2021' || circuit.id === 'qa-2004' || circuit.id === 'qa-2021' || circuit.id === 'ae-2009') {
    return 'desert_modern';
  }
  return 'technical_parkland';
}

export function curbDefaultDimensions(type: CurbType): { widthM: number; heightM: number } {
  switch (type) {
    case 'none':
      return { widthM: 0.4, heightM: 0.0 };
    case 'painted':
      return { widthM: 1.0, heightM: 0.008 };
    case 'positive_apex':
      return { widthM: 1.25, heightM: 0.045 };
    case 'negative_exit':
      return { widthM: 1.35, heightM: 0.025 };
    case 'bevelled':
      return { widthM: 1.15, heightM: 0.055 };
    case 'combo':
      return { widthM: 1.45, heightM: 0.065 };
    case 'sausage':
      return { widthM: 1.1, heightM: 0.092 };
  }
}

export function hashTrackDesignSamples(samples: TrackDesignSample[], source: string): string {
  let h = 0x811c9dc5;
  const stride = Math.max(1, Math.floor(samples.length / 48));
  for (let i = 0; i < samples.length; i += stride) {
    const sp = samples[i];
    const v =
      Math.round(sp.halfWidthLeftM * 10) +
      Math.round(sp.halfWidthRightM * 10) * 31 +
      Math.round(sp.camberRad * 1000) * 17 +
      sp.sectorId * 131;
    h ^= v & 0xffff;
    h = Math.imul(h, 0x01000193);
  }
  for (let i = 0; i < source.length; i++) {
    h ^= source.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

export function createDerivedSampleDefaults(
  sample: TrackSample,
  venueType: VenueArchetype,
  sectorSplitsT: [number, number]
): TrackDesignSample {
  const isStreet = venueType === 'street_circuit';
  const baseHalf = isStreet ? 5.9 : venueType === 'permanent_high_speed' ? 7.45 : 7.15;
  const curvAbs = Math.abs(sample.curvature);
  const signCurv = Math.sign(sample.curvature);
  const cornerStrength = Math.min(1, curvAbs / 0.012);

  // Subtle natural track widening at corner entries for overtaking
  const extraEntryW = cornerStrength * (isStreet ? 0.35 : 0.75);
  const halfWidthLeftM = baseHalf + extraEntryW;
  const halfWidthRightM = baseHalf + extraEntryW;

  const isRightTurn = sample.curvature > 0.0022;
  const isLeftTurn = sample.curvature < -0.0022;
  const inCorner = isRightTurn || isLeftTurn;

  const cornerSalt = Math.abs(Math.sin(sample.s * 0.015 + curvAbs * 48));
  const insideCurb: CurbType =
    curvAbs > 0.011 && cornerSalt > 0.55
      ? 'sausage'
      : curvAbs > 0.008 && cornerSalt > 0.78
        ? 'bevelled'
        : 'positive_apex';
  const outsideCurb: CurbType = isStreet ? 'painted' : cornerSalt > 0.7 ? 'painted' : 'negative_exit';
  const curbLeftType: CurbType = isLeftTurn ? insideCurb : isRightTurn ? outsideCurb : 'none';
  const curbRightType: CurbType = isRightTurn ? insideCurb : isLeftTurn ? outsideCurb : 'none';

  const leftCurbDim = curbDefaultDimensions(curbLeftType);
  const rightCurbDim = curbDefaultDimensions(curbRightType);

  const heavyCorner = curvAbs >= 0.0065;

  // Corners are a flat paved surface. Slow corners keep a gravel trap on the
  // inside only. Grass is never the racing surface.
  const runoffLeftType: RunoffType = isStreet
    ? 'street_apron'
    : heavyCorner && isLeftTurn
      ? 'gravel'
      : 'asphalt';
  const runoffRightType: RunoffType = isStreet
    ? 'street_apron'
    : heavyCorner && isRightTurn
      ? 'gravel'
      : 'asphalt';

  const runoffSpan = isStreet ? 2.4 : heavyCorner ? 7.2 : inCorner ? 6.4 : 3.2;
  const runoffLeftWidthM = isLeftTurn ? runoffSpan : runoffSpan * 0.82;
  const runoffRightWidthM = isRightTurn ? runoffSpan : runoffSpan * 0.82;

  const barrierLeftType: BarrierType = isStreet
    ? heavyCorner && isRightTurn
      ? 'tecpro'
      : 'concrete_wall'
    : heavyCorner
      ? 'tecpro'
      : 'armco';
  const barrierRightType: BarrierType = isStreet
    ? heavyCorner && isLeftTurn
      ? 'tecpro'
      : 'concrete_wall'
    : heavyCorner
      ? 'tecpro'
      : 'armco';

  const barrierLeftOffsetM = Math.max(halfWidthLeftM + 1.1, Math.min(18, halfWidthLeftM + runoffLeftWidthM));
  const barrierRightOffsetM = Math.max(halfWidthRightM + 1.1, Math.min(18, halfWidthRightM + runoffRightWidthM));

  // Drainage crown only. A larger bank lifts the outside of the corner into a grass hill.
  const camberRad = -signCurv * Math.min(0.012, curvAbs * 0.85);
  const racingLineLatM = inCorner
    ? Math.max(
        -halfWidthLeftM + 1.1,
        Math.min(halfWidthRightM - 1.1, -signCurv * Math.min(4.8, curvAbs * 290))
      )
    : 0;

  const estTargetSpeed =
    curvAbs > 0.0018 ? Math.min(325, Math.max(62, Math.sqrt(32 / curvAbs) * 3.6)) : 328;

  const sectorId: 1 | 2 | 3 =
    sample.t < sectorSplitsT[0] ? 1 : sample.t < sectorSplitsT[1] ? 2 : 3;

  // Deterministic surface aging / asphalt patch & drainage slope
  const patchMask = Math.max(0, Math.min(1, Math.sin(sample.s * 0.023 + 0.8) * 0.5 + 0.35));

  return {
    sectorId,
    cornerId: null,
    cornerName: null,
    cornerPhase: curvAbs > 0.0038 ? 'apex' : curvAbs > 0.002 ? 'entry' : 'straight',
    targetEntryKmh: Math.round(Math.min(335, estTargetSpeed * 1.12)),
    targetApexKmh: Math.round(estTargetSpeed),
    targetExitKmh: Math.round(Math.min(338, estTargetSpeed * 1.18)),
    brakingDistM: curvAbs > 0.0055 ? 115 : curvAbs > 0.003 ? 72 : 0,
    halfWidthLeftM,
    halfWidthRightM,
    camberRad,
    curbLeftType,
    curbLeftWidthM: leftCurbDim.widthM,
    curbLeftHeightM: leftCurbDim.heightM,
    curbRightType,
    curbRightWidthM: rightCurbDim.widthM,
    curbRightHeightM: rightCurbDim.heightM,
    runoffLeftType,
    runoffLeftWidthM,
    runoffLeftSlope: isStreet ? 0.01 : 0.025,
    runoffRightType,
    runoffRightWidthM,
    runoffRightSlope: isStreet ? 0.01 : 0.025,
    barrierLeftType,
    barrierLeftOffsetM,
    barrierRightType,
    barrierRightOffsetM,
    legalLeftM: halfWidthLeftM + 0.95,
    legalRightM: halfWidthRightM + 0.95,
    kerbLegalBonusM: inCorner ? 1.15 : 0.75,
    offtrackPenaltyFactor: isStreet ? 0.95 : heavyCorner ? 0.78 : 0.86,
    racingLineLatM,
    overtakingWidthM: halfWidthLeftM + halfWidthRightM,
    rubberLevel: Math.min(1, 0.32 + cornerStrength * 0.58),
    patchMask,
    drainageSlope: isStreet ? 0.015 : 0.022,
  };
}

export function generateDefaultTrackDesign(
  circuit: CircuitMeta,
  samples: TrackSample[],
  totalLength: number
): TrackDesignData {
  const venueType = inferVenueArchetype(circuit);
  const sectorSplitsT: [number, number] = [0.33, 0.67];
  const designSamples = samples.map((sp) => createDerivedSampleDefaults(sp, venueType, sectorSplitsT));

  // Choose pit side away from sharp early corners so pit ribbon never collides with T1 inside wall
  const earlyCurv = samples.slice(0, Math.min(80, samples.length)).reduce((acc, sp) => acc + sp.curvature, 0);
  const pitSide: -1 | 1 = earlyCurv >= 0 ? -1 : 1;
  const pitOffsetBase = venueType === 'street_circuit' ? 11.4 : 13.8;

  const pitPath: PitLaneNode[] = [
    { sRatio: 0.915, lateralOffsetM: pitSide * 5.2, widthM: 4.5, speedLimitKmh: 80 },
    { sRatio: 0.942, lateralOffsetM: pitSide * pitOffsetBase, widthM: 5.2, speedLimitKmh: 80 },
    { sRatio: 0.985, lateralOffsetM: pitSide * (pitOffsetBase + 1.2), widthM: 6.2, speedLimitKmh: 80, isBox: true },
    { sRatio: 0.028, lateralOffsetM: pitSide * pitOffsetBase, widthM: 5.0, speedLimitKmh: 80 },
    { sRatio: 0.056, lateralOffsetM: pitSide * 5.2, widthM: 4.4, speedLimitKmh: 80 },
  ];

  // Detect contiguous corner clusters from curvature & populate real CornerZoneSpec[] + braking/DRS anchors
  const corners: CornerZoneSpec[] = [];
  const anchors: TrackAnchorMarker[] = [];
  const n = samples.length;
  const ds = totalLength / Math.max(1, n);
  let i = 0;
  let cornerNum = 1;

  while (i < n) {
    if (Math.abs(samples[i].curvature) > 0.0024) {
      const startIdx = i;
      const domSign: -1 | 1 = samples[i].curvature >= 0 ? 1 : -1;
      let peakIdx = i;
      let peakCurv = Math.abs(samples[i].curvature);
      while (i < n && Math.abs(samples[i].curvature) > 0.0018 && Math.sign(samples[i].curvature) === domSign) {
        const ca = Math.abs(samples[i].curvature);
        if (ca > peakCurv) {
          peakCurv = ca;
          peakIdx = i;
        }
        i++;
      }
      const endIdx = Math.min(n - 1, i);
      const spanM = (endIdx - startIdx) * ds;
      if (spanM >= 22 && peakCurv > 0.0032) {
        const startT = samples[startIdx].t;
        const apexT = samples[peakIdx].t;
        const endT = samples[endIdx].t;
        const apexKmh = Math.round(Math.min(285, Math.max(58, Math.sqrt(32 / peakCurv) * 3.6)));
        const entryKmh = Math.round(Math.min(328, apexKmh + Math.min(180, spanM * 1.45)));
        const dv = Math.max(0, entryKmh - apexKmh);
        const brakingDistM = dv > 55 ? Math.round(Math.min(145, 58 + dv * 0.45)) : 0;

        const cid = `T${cornerNum}`;
        corners.push({
          id: cid,
          name: `Turn ${cornerNum}`,
          startT,
          apexT,
          endT,
          direction: domSign,
          targetEntryKmh: entryKmh,
          targetApexKmh: apexKmh,
          targetExitKmh: Math.round(Math.min(320, apexKmh + 55)),
          brakingDistM,
          insideCurb: peakCurv > 0.0085 ? 'bevelled' : 'positive_apex',
          exitCurb: venueType === 'street_circuit' ? 'painted' : 'negative_exit',
        });

        // Stamp contiguous design metadata cleanly onto sample window
        for (let k = startIdx; k <= endIdx; k++) {
          const sp = designSamples[k];
          const rel = (k - startIdx) / Math.max(1, endIdx - startIdx);
          sp.cornerId = cid;
          sp.cornerName = `Turn ${cornerNum}`;
          sp.cornerPhase = rel < 0.34 ? 'entry' : rel > 0.68 ? 'exit' : 'apex';
          sp.targetEntryKmh = entryKmh;
          sp.targetApexKmh = apexKmh;
          sp.brakingDistM = brakingDistM;
        }

        const outsideSide: -1 | 1 = domSign > 0 ? -1 : 1;
        if (brakingDistM >= 75) {
          for (const dBoard of [150, 100, 50]) {
            const bt = ((samples[startIdx].s - dBoard) / Math.max(100, totalLength) + 1) % 1;
            anchors.push({
              t: bt,
              type: 'braking_board',
              side: outsideSide,
              label: `${dBoard}m`,
              distanceM: dBoard,
            });
          }
        } else if (brakingDistM >= 45) {
          const bt = ((samples[startIdx].s - 80) / Math.max(100, totalLength) + 1) % 1;
          anchors.push({
            t: bt,
            type: 'braking_board',
            side: outsideSide,
            label: '100m',
            distanceM: 100,
          });
        }
        anchors.push({
          t: apexT,
          type: 'marshal_post',
          side: outsideSide,
          label: `MP T${cornerNum}`,
        });
        cornerNum++;
      }
    } else {
      i++;
    }
  }

  return {
    schemaVersion: TRACK_DESIGN_SCHEMA_VERSION,
    circuitId: circuit.id,
    venueType,
    source: 'derived-curvature',
    isFallbackPit: true,
    designHash: hashTrackDesignSamples(designSamples, 'derived-curvature'),
    sectorSplitsT,
    pitSide,
    corners,
    samples: designSamples,
    pitPath,
    anchors: anchors.slice(0, 32),
  };
}

/**
 * Ensures any TrackData object (including synthetic test tracks) exposes valid TrackDesignData
 * and lazily caches it cleanly without mutating callers that never inspect it.
 */
export function ensureTrackDesign(track: TrackData): TrackDesignData {
  if (track.design && track.design.samples.length === track.samples.length) {
    return track.design;
  }
  const derived = generateDefaultTrackDesign(track.circuit, track.samples, track.totalLength);
  track.design = derived;
  return derived;
}

export function getDesignSampleAtS(track: TrackData, s: number): TrackDesignSample {
  const design = ensureTrackDesign(track);
  const n = design.samples.length;
  if (n === 0) {
    throw new Error('Track has zero samples');
  }
  const wrapped = ((s % track.totalLength) + track.totalLength) % track.totalLength;
  const idx = Math.floor((wrapped / track.totalLength) * n) % n;
  return design.samples[idx];
}

export function getDesignSampleByIndex(track: TrackData, index: number): TrackDesignSample {
  const design = ensureTrackDesign(track);
  const n = design.samples.length;
  const idx = ((index % n) + n) % n;
  return design.samples[idx];
}
