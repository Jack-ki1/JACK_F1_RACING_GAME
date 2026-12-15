import { CircuitMeta, TrackSample } from '../types/racing';
import {
  CornerPhase,
  CornerZoneSpec,
  curbDefaultDimensions,
  generateDefaultTrackDesign,
  hashTrackDesignSamples,
  PitLaneNode,
  TRACK_DESIGN_SCHEMA_VERSION,
  TrackAnchorMarker,
  TrackDesignData,
  TrackDesignSample,
  VenueArchetype,
} from '../track/TrackDesign';
import { EXTRA_AUTHORED_BLUEPRINTS } from './trackBlueprintsExtra';

interface AuthoredCircuitBlueprint {
  circuitId: string;
  venueType: VenueArchetype;
  sectorSplitsT: [number, number];
  pitSide: -1 | 1;
  baseHalfWidthM: number;
  corners: CornerZoneSpec[];
  pitPath: PitLaneNode[];
  anchors: TrackAnchorMarker[];
  overtakingArcsT: [number, number][];
}

/**
 * Showcase 1: Circuit de Spa-Francorchamps (be-1925)
 * Permanent high-elevation Ardennes classic with compression at Eau Rouge/Raidillon,
 * wide Kemmel overtaking corridor, gravel traps at Les Combes/Bruxelles, banked Pouhon double-apex,
 * and dedicated endurance/GP parallel pit lane.
 */
const SPA_BLUEPRINT: AuthoredCircuitBlueprint = {
  circuitId: 'be-1925',
  venueType: 'permanent_high_speed',
  sectorSplitsT: [0.31, 0.72],
  pitSide: 1,
  baseHalfWidthM: 7.4,
  overtakingArcsT: [
    [0.08, 0.235], // Kemmel straight into Les Combes
    [0.83, 0.945], // Blanchimont exit into Bus Stop
  ],
  corners: [
    {
      id: 'T1_LA_SOURCE',
      name: 'La Source',
      startT: 0.015,
      apexT: 0.036,
      endT: 0.06,
      direction: 1,
      targetEntryKmh: 286,
      targetApexKmh: 68,
      targetExitKmh: 152,
      brakingDistM: 128,
      halfWidthLeftM: 8.6,
      halfWidthRightM: 7.5,
      camberRad: -0.042,
      insideCurb: 'positive_apex',
      exitCurb: 'negative_exit',
      runoffType: 'asphalt',
      runoffWidthM: 7.4,
      barrierType: 'tecpro',
      barrierOffsetM: 15.8,
      overtakingZone: true,
    },
    {
      id: 'T2_4_EAU_ROUGE_RAIDILLON',
      name: 'Eau Rouge – Raidillon',
      startT: 0.082,
      apexT: 0.108,
      endT: 0.136,
      direction: -1,
      targetEntryKmh: 304,
      targetApexKmh: 282,
      targetExitKmh: 294,
      brakingDistM: 0,
      halfWidthLeftM: 7.8,
      halfWidthRightM: 8.1,
      camberRad: 0.055,
      insideCurb: 'combo',
      exitCurb: 'negative_exit',
      runoffType: 'asphalt',
      runoffWidthM: 8.2,
      barrierType: 'tecpro',
      barrierOffsetM: 16.5,
    },
    {
      id: 'T5_7_LES_COMBES',
      name: 'Les Combes',
      startT: 0.225,
      apexT: 0.252,
      endT: 0.282,
      direction: 1,
      targetEntryKmh: 326,
      targetApexKmh: 124,
      targetExitKmh: 168,
      brakingDistM: 118,
      halfWidthLeftM: 8.2,
      halfWidthRightM: 7.6,
      camberRad: -0.048,
      insideCurb: 'bevelled',
      exitCurb: 'positive_apex',
      runoffType: 'gravel',
      runoffWidthM: 7.6,
      barrierType: 'tecpro',
      barrierOffsetM: 16.0,
      overtakingZone: true,
    },
    {
      id: 'T8_BRUXELLES',
      name: 'Bruxelles',
      startT: 0.305,
      apexT: 0.332,
      endT: 0.36,
      direction: 1,
      targetEntryKmh: 238,
      targetApexKmh: 118,
      targetExitKmh: 175,
      brakingDistM: 84,
      halfWidthLeftM: 7.5,
      halfWidthRightM: 7.4,
      camberRad: -0.058,
      insideCurb: 'positive_apex',
      exitCurb: 'negative_exit',
      runoffType: 'gravel',
      runoffWidthM: 6.8,
      barrierType: 'armco',
      barrierOffsetM: 15.2,
    },
    {
      id: 'T10_POUHON',
      name: 'Pouhon',
      startT: 0.438,
      apexT: 0.472,
      endT: 0.512,
      direction: -1,
      targetEntryKmh: 292,
      targetApexKmh: 232,
      targetExitKmh: 256,
      brakingDistM: 42,
      halfWidthLeftM: 8.1,
      halfWidthRightM: 8.5,
      camberRad: 0.068,
      insideCurb: 'positive_apex',
      exitCurb: 'negative_exit',
      runoffType: 'asphalt',
      runoffWidthM: 8.4,
      barrierType: 'tecpro',
      barrierOffsetM: 16.8,
    },
    {
      id: 'T12_FAGNES',
      name: 'Fagnes',
      startT: 0.562,
      apexT: 0.59,
      endT: 0.625,
      direction: 1,
      targetEntryKmh: 266,
      targetApexKmh: 142,
      targetExitKmh: 184,
      brakingDistM: 92,
      halfWidthLeftM: 7.6,
      halfWidthRightM: 7.5,
      camberRad: -0.04,
      insideCurb: 'bevelled',
      exitCurb: 'negative_exit',
      runoffType: 'gravel',
      runoffWidthM: 6.6,
      barrierType: 'armco',
      barrierOffsetM: 14.8,
    },
    {
      id: 'T14_STAVELOT',
      name: 'Stavelot',
      startT: 0.662,
      apexT: 0.688,
      endT: 0.72,
      direction: 1,
      targetEntryKmh: 245,
      targetApexKmh: 158,
      targetExitKmh: 222,
      brakingDistM: 68,
      halfWidthLeftM: 7.8,
      halfWidthRightM: 7.6,
      camberRad: -0.052,
      insideCurb: 'positive_apex',
      exitCurb: 'negative_exit',
      runoffType: 'gravel',
      runoffWidthM: 6.4,
      barrierType: 'armco',
      barrierOffsetM: 15.0,
    },
    {
      id: 'T16_BLANCHIMONT',
      name: 'Blanchimont',
      startT: 0.81,
      apexT: 0.84,
      endT: 0.87,
      direction: -1,
      targetEntryKmh: 318,
      targetApexKmh: 298,
      targetExitKmh: 314,
      brakingDistM: 0,
      halfWidthLeftM: 7.9,
      halfWidthRightM: 8.3,
      camberRad: 0.048,
      insideCurb: 'painted',
      exitCurb: 'negative_exit',
      runoffType: 'asphalt',
      runoffWidthM: 8.0,
      barrierType: 'tecpro',
      barrierOffsetM: 16.4,
    },
    {
      id: 'T18_BUS_STOP',
      name: 'Bus Stop Chicane',
      startT: 0.912,
      apexT: 0.94,
      endT: 0.968,
      direction: 1,
      targetEntryKmh: 318,
      targetApexKmh: 76,
      targetExitKmh: 146,
      brakingDistM: 134,
      halfWidthLeftM: 8.6,
      halfWidthRightM: 7.8,
      camberRad: -0.032,
      insideCurb: 'sausage',
      exitCurb: 'combo',
      runoffType: 'asphalt',
      runoffWidthM: 7.2,
      barrierType: 'tecpro',
      barrierOffsetM: 15.6,
      overtakingZone: true,
    },
  ],
  pitPath: [
    { sRatio: 0.905, lateralOffsetM: 5.4, widthM: 4.6, speedLimitKmh: 80 },
    { sRatio: 0.938, lateralOffsetM: 13.8, widthM: 5.2, speedLimitKmh: 80 },
    { sRatio: 0.982, lateralOffsetM: 15.4, widthM: 6.4, speedLimitKmh: 80, isBox: true },
    { sRatio: 0.032, lateralOffsetM: 14.0, widthM: 5.0, speedLimitKmh: 80 },
    { sRatio: 0.068, lateralOffsetM: 5.6, widthM: 4.5, speedLimitKmh: 80 },
  ],
  anchors: [
    { t: 0.008, type: 'braking_board', side: -1, label: '150m La Source', distanceM: 150 },
    { t: 0.016, type: 'braking_board', side: -1, label: '100m La Source', distanceM: 100 },
    { t: 0.024, type: 'braking_board', side: -1, label: '50m La Source', distanceM: 50 },
    { t: 0.1, type: 'landmark', side: 1, label: 'Raidillon Crest' },
    { t: 0.155, type: 'drs_board', side: -1, label: 'Kemmel DRS' },
    { t: 0.214, type: 'braking_board', side: -1, label: '100m Les Combes', distanceM: 100 },
    { t: 0.25, type: 'marshal_post', side: 1, label: 'MP Les Combes' },
    { t: 0.468, type: 'marshal_post', side: 1, label: 'MP Pouhon' },
    { t: 0.896, type: 'braking_board', side: -1, label: '150m Chicane', distanceM: 150 },
    { t: 0.904, type: 'braking_board', side: -1, label: '100m Chicane', distanceM: 100 },
    { t: 0.975, type: 'grandstand', side: -1, label: 'Gold Main Grandstand' },
  ],
};

/**
 * Showcase 2: Circuit de Monaco (mc-1929)
 * Tight harbor street circuit with immediate Armco/concrete walls, zero gravel,
 * painted/bevelled apex kerbs, Tunnel high-speed bend, TecPro at Sainte Dévote & Nouvelle Chicane,
 * and narrow harbor-front pit lane.
 */
const MONACO_BLUEPRINT: AuthoredCircuitBlueprint = {
  circuitId: 'mc-1929',
  venueType: 'street_circuit',
  sectorSplitsT: [0.34, 0.7],
  pitSide: 1,
  baseHalfWidthM: 5.85,
  overtakingArcsT: [
    [0.93, 0.04], // Main straight into Sainte Devote
    [0.54, 0.625], // Tunnel exit into Nouvelle Chicane
  ],
  corners: [
    {
      id: 'T1_SAINTE_DEVOTE',
      name: 'Sainte Dévote',
      startT: 0.045,
      apexT: 0.068,
      endT: 0.095,
      direction: 1,
      targetEntryKmh: 282,
      targetApexKmh: 84,
      targetExitKmh: 162,
      brakingDistM: 112,
      halfWidthLeftM: 6.4,
      halfWidthRightM: 5.9,
      camberRad: -0.028,
      insideCurb: 'bevelled',
      exitCurb: 'painted',
      runoffType: 'street_apron',
      runoffWidthM: 2.1,
      barrierType: 'tecpro',
      barrierOffsetM: 8.6,
      overtakingZone: true,
    },
    {
      id: 'T3_MASSENET',
      name: 'Massenet',
      startT: 0.215,
      apexT: 0.242,
      endT: 0.27,
      direction: -1,
      targetEntryKmh: 256,
      targetApexKmh: 146,
      targetExitKmh: 178,
      brakingDistM: 66,
      halfWidthLeftM: 5.9,
      halfWidthRightM: 6.0,
      camberRad: 0.032,
      insideCurb: 'painted',
      exitCurb: 'none',
      runoffType: 'street_apron',
      runoffWidthM: 1.5,
      barrierType: 'concrete_wall',
      barrierOffsetM: 7.4,
    },
    {
      id: 'T4_CASINO',
      name: 'Casino Square',
      startT: 0.28,
      apexT: 0.305,
      endT: 0.33,
      direction: 1,
      targetEntryKmh: 212,
      targetApexKmh: 128,
      targetExitKmh: 165,
      brakingDistM: 54,
      halfWidthLeftM: 5.8,
      halfWidthRightM: 5.7,
      camberRad: -0.025,
      insideCurb: 'painted',
      exitCurb: 'painted',
      runoffType: 'street_apron',
      runoffWidthM: 1.5,
      barrierType: 'concrete_wall',
      barrierOffsetM: 7.3,
    },
    {
      id: 'T6_FAIRMONT_HAIRPIN',
      name: 'Fairmont Hairpin',
      startT: 0.382,
      apexT: 0.415,
      endT: 0.448,
      direction: -1,
      targetEntryKmh: 148,
      targetApexKmh: 48,
      targetExitKmh: 108,
      brakingDistM: 78,
      halfWidthLeftM: 6.2,
      halfWidthRightM: 6.5,
      camberRad: 0.02,
      insideCurb: 'bevelled',
      exitCurb: 'painted',
      runoffType: 'street_apron',
      runoffWidthM: 1.6,
      barrierType: 'armco',
      barrierOffsetM: 7.8,
    },
    {
      id: 'T8_PORTIER',
      name: 'Portier',
      startT: 0.488,
      apexT: 0.512,
      endT: 0.538,
      direction: 1,
      targetEntryKmh: 192,
      targetApexKmh: 92,
      targetExitKmh: 168,
      brakingDistM: 64,
      halfWidthLeftM: 5.9,
      halfWidthRightM: 5.8,
      camberRad: -0.032,
      insideCurb: 'positive_apex',
      exitCurb: 'painted',
      runoffType: 'street_apron',
      runoffWidthM: 1.6,
      barrierType: 'armco',
      barrierOffsetM: 7.5,
    },
    {
      id: 'T9_TUNNEL',
      name: 'Tunnel',
      startT: 0.548,
      apexT: 0.585,
      endT: 0.612,
      direction: 1,
      targetEntryKmh: 268,
      targetApexKmh: 288,
      targetExitKmh: 292,
      brakingDistM: 0,
      halfWidthLeftM: 6.0,
      halfWidthRightM: 6.0,
      camberRad: -0.038,
      insideCurb: 'painted',
      exitCurb: 'none',
      runoffType: 'street_apron',
      runoffWidthM: 1.4,
      barrierType: 'concrete_wall',
      barrierOffsetM: 7.4,
    },
    {
      id: 'T10_NOUVELLE_CHICANE',
      name: 'Nouvelle Chicane',
      startT: 0.625,
      apexT: 0.65,
      endT: 0.678,
      direction: -1,
      targetEntryKmh: 290,
      targetApexKmh: 66,
      targetExitKmh: 148,
      brakingDistM: 114,
      halfWidthLeftM: 6.3,
      halfWidthRightM: 6.6,
      camberRad: 0.015,
      insideCurb: 'sausage',
      exitCurb: 'bevelled',
      runoffType: 'street_apron',
      runoffWidthM: 2.2,
      barrierType: 'tecpro',
      barrierOffsetM: 8.8,
      overtakingZone: true,
    },
    {
      id: 'T12_TABAC',
      name: 'Tabac',
      startT: 0.72,
      apexT: 0.742,
      endT: 0.766,
      direction: -1,
      targetEntryKmh: 256,
      targetApexKmh: 162,
      targetExitKmh: 215,
      brakingDistM: 48,
      halfWidthLeftM: 5.8,
      halfWidthRightM: 5.9,
      camberRad: 0.035,
      insideCurb: 'bevelled',
      exitCurb: 'painted',
      runoffType: 'street_apron',
      runoffWidthM: 1.4,
      barrierType: 'armco',
      barrierOffsetM: 7.3,
    },
    {
      id: 'T13_SWIMMING_POOL',
      name: 'Swimming Pool',
      startT: 0.778,
      apexT: 0.815,
      endT: 0.855,
      direction: 1,
      targetEntryKmh: 252,
      targetApexKmh: 122,
      targetExitKmh: 168,
      brakingDistM: 62,
      halfWidthLeftM: 6.0,
      halfWidthRightM: 5.8,
      camberRad: -0.025,
      insideCurb: 'combo',
      exitCurb: 'sausage',
      runoffType: 'street_apron',
      runoffWidthM: 1.5,
      barrierType: 'tecpro',
      barrierOffsetM: 7.6,
    },
    {
      id: 'T17_RASCASSE',
      name: 'La Rascasse',
      startT: 0.888,
      apexT: 0.916,
      endT: 0.946,
      direction: 1,
      targetEntryKmh: 218,
      targetApexKmh: 62,
      targetExitKmh: 122,
      brakingDistM: 82,
      halfWidthLeftM: 6.0,
      halfWidthRightM: 5.8,
      camberRad: -0.022,
      insideCurb: 'bevelled',
      exitCurb: 'painted',
      runoffType: 'street_apron',
      runoffWidthM: 1.6,
      barrierType: 'armco',
      barrierOffsetM: 7.5,
    },
  ],
  pitPath: [
    { sRatio: 0.948, lateralOffsetM: 4.5, widthM: 4.2, speedLimitKmh: 60 },
    { sRatio: 0.968, lateralOffsetM: 10.6, widthM: 4.6, speedLimitKmh: 60 },
    { sRatio: 0.992, lateralOffsetM: 11.4, widthM: 5.2, speedLimitKmh: 60, isBox: true },
    { sRatio: 0.022, lateralOffsetM: 10.6, widthM: 4.6, speedLimitKmh: 60 },
    { sRatio: 0.044, lateralOffsetM: 4.6, widthM: 4.2, speedLimitKmh: 60 },
  ],
  anchors: [
    { t: 0.03, type: 'braking_board', side: -1, label: '100m Ste Devote', distanceM: 100 },
    { t: 0.039, type: 'braking_board', side: -1, label: '50m Ste Devote', distanceM: 50 },
    { t: 0.302, type: 'landmark', side: -1, label: 'Place du Casino' },
    { t: 0.415, type: 'marshal_post', side: 1, label: 'MP Hairpin' },
    { t: 0.578, type: 'landmark', side: -1, label: 'Monaco Tunnel' },
    { t: 0.614, type: 'braking_board', side: 1, label: '100m Chicane', distanceM: 100 },
    { t: 0.785, type: 'landmark', side: 1, label: 'Port Hercule Quayside' },
    { t: 0.916, type: 'marshal_post', side: -1, label: 'MP Rascasse' },
    { t: 0.978, type: 'drs_board', side: -1, label: 'Pit Straight DRS' },
  ],
};

const AUTHORED_BLUEPRINTS: Record<string, AuthoredCircuitBlueprint> = {
  'be-1925': SPA_BLUEPRINT,
  'mc-1929': MONACO_BLUEPRINT,
  ...EXTRA_AUTHORED_BLUEPRINTS,
};

function circularDistT(a: number, b: number): number {
  const d = Math.abs(a - b);
  return Math.min(d, 1 - d);
}

function isTInArc(t: number, startT: number, endT: number): boolean {
  if (startT <= endT) return t >= startT && t <= endT;
  return t >= startT || t <= endT;
}

function applyAuthoredBlueprint(
  circuit: CircuitMeta,
  samples: TrackSample[],
  totalLength: number,
  bp: AuthoredCircuitBlueprint
): TrackDesignData {
  const base = generateDefaultTrackDesign(circuit, samples, totalLength);
  const designedSamples: TrackDesignSample[] = base.samples.map((sp: TrackDesignSample, idx: number) => {
    const raw = samples[idx];
    const t = raw.t;
    const sectorId: 1 | 2 | 3 =
      t < bp.sectorSplitsT[0] ? 1 : t < bp.sectorSplitsT[1] ? 2 : 3;

    // Start from authored venue base
    const out: TrackDesignSample = {
      ...sp,
      sectorId,
      halfWidthLeftM: bp.baseHalfWidthM,
      halfWidthRightM: bp.baseHalfWidthM,
      overtakingWidthM: bp.baseHalfWidthM * 2,
      legalLeftM: bp.baseHalfWidthM + 0.85,
      legalRightM: bp.baseHalfWidthM + 0.85,
    };

    // Overtaking corridors get clear double-wide surface & generous exit margin
    for (const [aStart, aEnd] of bp.overtakingArcsT) {
      if (isTInArc(t, aStart, aEnd)) {
        const extra = bp.venueType === 'street_circuit' ? 0.55 : 1.05;
        out.halfWidthLeftM = Math.max(out.halfWidthLeftM, bp.baseHalfWidthM + extra);
        out.halfWidthRightM = Math.max(out.halfWidthRightM, bp.baseHalfWidthM + extra);
        out.overtakingWidthM = out.halfWidthLeftM + out.halfWidthRightM;
      }
    }

    // Blend authored corner definitions smoothly across entry -> apex -> exit
    for (const c of bp.corners) {
      if (!isTInArc(t, c.startT, c.endT)) continue;
      const span = c.endT >= c.startT ? c.endT - c.startT : 1 - c.startT + c.endT;
      const rel = c.endT >= c.startT ? (t - c.startT) / Math.max(1e-4, span) : ((t - c.startT + 1) % 1) / Math.max(1e-4, span);
      const bell = Math.sin(Math.min(1, Math.max(0, rel)) * Math.PI);
      const distApex = circularDistT(t, c.apexT);
      const phase: CornerPhase =
        rel < 0.34 ? 'entry' : rel > 0.68 ? 'exit' : 'apex';

      out.cornerId = c.id;
      out.cornerName = c.name;
      out.cornerPhase = phase;
      out.targetEntryKmh = c.targetEntryKmh;
      out.targetApexKmh = c.targetApexKmh;
      out.targetExitKmh = c.targetExitKmh;
      out.brakingDistM = c.brakingDistM ?? 0;

      const targetWLeft = c.halfWidthLeftM ?? bp.baseHalfWidthM;
      const targetWRight = c.halfWidthRightM ?? bp.baseHalfWidthM;
      out.halfWidthLeftM = bp.baseHalfWidthM + (targetWLeft - bp.baseHalfWidthM) * bell;
      out.halfWidthRightM = bp.baseHalfWidthM + (targetWRight - bp.baseHalfWidthM) * bell;
      out.overtakingWidthM = out.halfWidthLeftM + out.halfWidthRightM;

      if (c.camberRad !== undefined) {
        out.camberRad = Math.max(-0.016, Math.min(0.016, c.camberRad)) * bell;
      }

      const insideSide = c.direction; // -1 = left, +1 = right
      const insideCurb = c.insideCurb ?? 'positive_apex';
      const exitCurb = c.exitCurb ?? 'negative_exit';

      if (insideSide < 0) {
        out.curbLeftType = insideCurb;
        const dimIn = curbDefaultDimensions(insideCurb);
        out.curbLeftWidthM = dimIn.widthM;
        out.curbLeftHeightM = dimIn.heightM;

        if (phase === 'exit' || rel > 0.45) {
          out.curbRightType = exitCurb;
          const dimEx = curbDefaultDimensions(exitCurb);
          out.curbRightWidthM = dimEx.widthM;
          out.curbRightHeightM = dimEx.heightM;
        }
      } else {
        out.curbRightType = insideCurb;
        const dimIn = curbDefaultDimensions(insideCurb);
        out.curbRightWidthM = dimIn.widthM;
        out.curbRightHeightM = dimIn.heightM;

        if (phase === 'exit' || rel > 0.45) {
          out.curbLeftType = exitCurb;
          const dimEx = curbDefaultDimensions(exitCurb);
          out.curbLeftWidthM = dimEx.widthM;
          out.curbLeftHeightM = dimEx.heightM;
        }
      }

      const authoredRunoff = !c.runoffType || c.runoffType === 'grass' ? 'asphalt' : c.runoffType;
      const outsideRunoff = authoredRunoff === 'street_apron' ? 'street_apron' : 'asphalt';
      const runoffWidth = Math.max(6.2, c.runoffWidthM ?? 6.2);
      if (insideSide < 0) {
        out.runoffLeftType = authoredRunoff;
        out.runoffLeftWidthM = runoffWidth;
        out.runoffRightType = outsideRunoff;
        out.runoffRightWidthM = Math.max(5.4, out.runoffRightWidthM);
      } else {
        out.runoffRightType = authoredRunoff;
        out.runoffRightWidthM = runoffWidth;
        out.runoffLeftType = outsideRunoff;
        out.runoffLeftWidthM = Math.max(5.4, out.runoffLeftWidthM);
      }

      if (c.barrierType) {
        if (insideSide > 0) {
          out.barrierLeftType = c.barrierType;
          if (c.barrierOffsetM) out.barrierLeftOffsetM = Math.max(out.halfWidthLeftM + 1.1, c.barrierOffsetM);
        } else {
          out.barrierRightType = c.barrierType;
          if (c.barrierOffsetM) out.barrierRightOffsetM = Math.max(out.halfWidthRightM + 1.1, c.barrierOffsetM);
        }
      }

      // Authored out-in-out racing line coordinate
      const apexLat = insideSide * ( (insideSide < 0 ? out.halfWidthLeftM : out.halfWidthRightM) - 1.35 );
      const entryLat = -insideSide * ( (insideSide < 0 ? out.halfWidthRightM : out.halfWidthLeftM) - 1.55 );
      const apexWeight = Math.max(0, 1 - distApex / Math.max(0.012, span * 0.45));
      out.racingLineLatM = entryLat * (1 - apexWeight) + apexLat * apexWeight;
      out.rubberLevel = Math.min(1, 0.42 + bell * 0.56);
      out.legalLeftM = out.halfWidthLeftM + 0.9;
      out.legalRightM = out.halfWidthRightM + 0.9;
      break;
    }

    return out;
  });

  // Ensure showcase tracks keep physical sample banking synced with authored camberRad
  for (let i = 0; i < samples.length; i++) {
    const sp = samples[i];
    const d = designedSamples[i];
    const bank = Math.max(-0.016, Math.min(0.016, d.camberRad));
    if (Math.abs(bank) > 0.0008) {
      // Smooth blend between terrain banking and authored camber without rotating upside down
      const horizRightX = sp.right.x;
      const horizRightZ = sp.right.z;
      const horizLen = Math.hypot(horizRightX, horizRightZ) || 1;
      sp.right.set(
        (horizRightX / horizLen) * Math.cos(bank),
        Math.sin(bank),
        (horizRightZ / horizLen) * Math.cos(bank)
      ).normalize();
      sp.normal.crossVectors(sp.right, sp.tangent).normalize();
    }
  }

  return {
    schemaVersion: TRACK_DESIGN_SCHEMA_VERSION,
    circuitId: circuit.id,
    venueType: bp.venueType,
    source: 'authored',
    isFallbackPit: false,
    designHash: hashTrackDesignSamples(designedSamples, `authored:${circuit.id}`),
    sectorSplitsT: bp.sectorSplitsT,
    pitSide: bp.pitSide,
    corners: bp.corners,
    samples: designedSamples,
    pitPath: bp.pitPath,
    anchors: bp.anchors,
  };
}

export function buildTrackDesignForCircuit(
  circuit: CircuitMeta,
  samples: TrackSample[],
  totalLength: number
): TrackDesignData {
  const bp = AUTHORED_BLUEPRINTS[circuit.id];
  if (bp) {
    return applyAuthoredBlueprint(circuit, samples, totalLength, bp);
  }
  return generateDefaultTrackDesign(circuit, samples, totalLength);
}
