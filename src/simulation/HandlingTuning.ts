import type { AssistLevel, AssistPresetId } from '../types/racing';

export interface HandlingTuning {
  steerMaxRad: number;
  speedSteerRefMs: number;
  speedSteerTaperLinear: number;
  speedSteerTaperQuad: number;
  tcCapHigh: number;
  tcCapLow: number;
  tcCapOff: number;
  tractionFloorN: number;
  tractionHeadroomN: number;
  tractionFxMult: number;
  stabDampingHigh: number;
  stabDampingLow: number;
  stabDampingOff: number;
  lateralDamperBaseline: number;
  lateralDamperStabMult: number;
  yawTorqueScale: number;
  maxGripYawFactor: number;
  baseYawDamp: number;
  stabYawDampMult: number;
  excessYawDampBase: number;
  excessYawDampStabMult: number;
  kinematicYawTargetWeight: number;
  gradeGravityFactor: number;
  tirePeakGripScale: number;
  aeroDownforceScale: number;
}

/**
 * Exact extraction of VehicleModel/AeroModel/TireModel literals before lab tuning.
 * All defaults preserve bit-identical simulation behavior with existing determinism tests.
 */
export const DEFAULT_HANDLING_TUNING: HandlingTuning = {
  steerMaxRad: 0.34,
  speedSteerRefMs: 36,
  speedSteerTaperLinear: 1.05,
  speedSteerTaperQuad: 0.45,
  tcCapHigh: 0.16,
  tcCapLow: 0.22,
  tcCapOff: 0.30,
  tractionFloorN: 4400,
  tractionHeadroomN: 6400,
  tractionFxMult: 1.2,
  stabDampingHigh: 0.58,
  stabDampingLow: 0.28,
  stabDampingOff: 0.08,
  lateralDamperBaseline: 0.35,
  lateralDamperStabMult: 1.8,
  yawTorqueScale: 1.08,
  maxGripYawFactor: 48,
  baseYawDamp: 1.05,
  stabYawDampMult: 1.6,
  excessYawDampBase: 3.4,
  excessYawDampStabMult: 4.8,
  kinematicYawTargetWeight: 1.0,
  gradeGravityFactor: 0.9,
  tirePeakGripScale: 1.0,
  aeroDownforceScale: 1.0,
};

export interface AssistPresetSpec {
  id: AssistPresetId;
  label: string;
  description: string;
  stabilityAssist: AssistLevel;
  tuning: HandlingTuning;
}

export const ASSIST_LADDER_ORDER: readonly AssistPresetId[] = ['Rookie', 'Club', 'Pro', 'Sim'];

export const ASSIST_LADDER_PRESETS: Record<AssistPresetId, AssistPresetSpec> = {
  Rookie: {
    id: 'Rookie',
    label: 'Rookie',
    description: 'Forgiving balance, strong drift damping, and progressive traction control.',
    stabilityAssist: 'Low',
    tuning: { ...DEFAULT_HANDLING_TUNING },
  },
  Club: {
    id: 'Club',
    label: 'Club',
    description: 'Reduced yaw stabilization for cleaner apex rotation and moderate throttle slip.',
    stabilityAssist: 'Low',
    tuning: {
      ...DEFAULT_HANDLING_TUNING,
      tcCapLow: 0.25,
      stabDampingLow: 0.18,
      lateralDamperBaseline: 0.22,
      kinematicYawTargetWeight: 0.65,
      excessYawDampBase: 2.2,
      yawTorqueScale: 1.12,
      speedSteerTaperLinear: 0.98,
    },
  },
  Pro: {
    id: 'Pro',
    label: 'Pro',
    description: 'Stability assist off, lively trail-braking turn-in, and driver-managed exit traction.',
    stabilityAssist: 'Off',
    tuning: {
      ...DEFAULT_HANDLING_TUNING,
      tcCapOff: 0.35,
      stabDampingOff: 0.04,
      lateralDamperBaseline: 0.09,
      kinematicYawTargetWeight: 0.3,
      baseYawDamp: 0.78,
      excessYawDampBase: 1.15,
      yawTorqueScale: 1.18,
      speedSteerTaperLinear: 0.92,
      tractionFloorN: 3400,
    },
  },
  Sim: {
    id: 'Sim',
    label: 'Sim',
    description: 'Minimal synthetic yaw/drift damping: full trail-brake rotation, lift oversteer, and raw throttle slip.',
    stabilityAssist: 'Off',
    tuning: {
      ...DEFAULT_HANDLING_TUNING,
      steerMaxRad: 0.36,
      tcCapOff: 0.44,
      stabDampingOff: 0.015,
      lateralDamperBaseline: 0.02,
      kinematicYawTargetWeight: 0.08,
      baseYawDamp: 0.56,
      excessYawDampBase: 0.42,
      yawTorqueScale: 1.24,
      maxGripYawFactor: 54,
      speedSteerTaperLinear: 0.85,
      tractionFloorN: 2600,
    },
  },
};

export function getAssistPresetSpec(presetId?: AssistPresetId): AssistPresetSpec {
  if (presetId && presetId in ASSIST_LADDER_PRESETS) {
    return ASSIST_LADDER_PRESETS[presetId];
  }
  return ASSIST_LADDER_PRESETS.Rookie;
}

export function resolveStabDamping(tuning: HandlingTuning, assist: AssistLevel): number {
  return assist === 'High'
    ? tuning.stabDampingHigh
    : assist === 'Low'
      ? tuning.stabDampingLow
      : tuning.stabDampingOff;
}

export function resolveTcCap(tuning: HandlingTuning, assist: AssistLevel): number {
  return assist === 'High' ? tuning.tcCapHigh : assist === 'Low' ? tuning.tcCapLow : tuning.tcCapOff;
}
