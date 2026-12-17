import { CarTuningSetup, ErsDeployMode, GameSettings, GearRatioPreset } from '../types/racing';
import { DEFAULT_CAR_SETUP } from './schema';

export const CAR_SETUP_PRESETS: { id: string; label: string; desc: string; setup: GameSettings['carSetup'] }[] = [
  {
    id: 'low-drag',
    label: 'Monza Low Drag',
    desc: 'Minimal wing drag, tall top gear & forward brake stability for 340+ km/h straights',
    setup: {
      frontWing: 12,
      rearWing: 10,
      rideHeightMm: 21,
      brakeBiasPct: 58,
      antiRollStiffness: 7,
      diffLockPct: 74,
      gearRatio: 'Tall',
      ersMode: 'Attack',
    },
  },
  {
    id: 'balanced',
    label: 'Balanced GP',
    desc: 'All-round cornering load, neutral diff & steady tire preservation over full stints',
    setup: { ...DEFAULT_CAR_SETUP },
  },
  {
    id: 'high-df',
    label: 'High Downforce',
    desc: 'Max front/rear aero & short acceleration gears for tight hairpins',
    setup: {
      frontWing: 44,
      rearWing: 46,
      rideHeightMm: 27,
      brakeBiasPct: 54,
      antiRollStiffness: 4,
      diffLockPct: 58,
      gearRatio: 'Short',
      ersMode: 'Balanced',
    },
  },
  {
    id: 'quali',
    label: 'Quali Hotlap',
    desc: 'Low Venturi floor height, aggressive rear diff lock & maximum electric deployment',
    setup: {
      frontWing: 31,
      rearWing: 27,
      rideHeightMm: 19,
      brakeBiasPct: 55,
      antiRollStiffness: 9,
      diffLockPct: 82,
      gearRatio: 'Balanced',
      ersMode: 'Quali',
    },
  },
  {
    id: 'lc26-aero',
    label: '2026 Z/X Aero',
    desc: 'Active X/Z wing balance with stiff roll bars and 19mm floor clearance for hybrid efficiency',
    setup: {
      frontWing: 28,
      rearWing: 22,
      rideHeightMm: 19,
      brakeBiasPct: 56,
      antiRollStiffness: 8,
      diffLockPct: 72,
      gearRatio: 'Balanced',
      ersMode: 'Attack',
    },
  },
  {
    id: 'lmdh-lemans',
    label: 'LMDh Le Mans',
    desc: 'Low drag endurance trim with tall ratios & harvest bias for high-speed prototype straights',
    setup: {
      frontWing: 16,
      rearWing: 14,
      rideHeightMm: 25,
      brakeBiasPct: 57,
      antiRollStiffness: 6,
      diffLockPct: 70,
      gearRatio: 'Tall',
      ersMode: 'Harvest',
    },
  },
  {
    id: 'gt3-endurance',
    label: 'GT3 / Cup Grip',
    desc: 'Compliant anti-roll bars for heavy curbing, neutral brake bias & progressive diff lock',
    setup: {
      frontWing: 34,
      rearWing: 36,
      rideHeightMm: 30,
      brakeBiasPct: 54.5,
      antiRollStiffness: 5,
      diffLockPct: 62,
      gearRatio: 'Short',
      ersMode: 'Balanced',
    },
  },
  {
    id: 'wet-aquaplane',
    label: 'Wet Clearance',
    desc: 'Raised ride height to clear standing water & softer roll bars to prevent snap aquaplaning',
    setup: {
      frontWing: 42,
      rearWing: 44,
      rideHeightMm: 36,
      brakeBiasPct: 52.5,
      antiRollStiffness: 3,
      diffLockPct: 50,
      gearRatio: 'Short',
      ersMode: 'Harvest',
    },
  },
];

const VALID_GEARS = new Set<GearRatioPreset>(['Short', 'Balanced', 'Tall']);
const VALID_ERS = new Set<ErsDeployMode>(['Harvest', 'Balanced', 'Attack', 'Quali']);

function clampSetupVal(raw: unknown, min: number, max: number, fallback: number, step = 1): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return fallback;
  const clamped = Math.max(min, Math.min(max, raw));
  return Math.round(clamped / step) * step;
}

export function serializeCarSetupJson(setup: CarTuningSetup): string {
  return JSON.stringify(
    {
      format: 'jackrace-setup-v1',
      setup: {
        frontWing: clampSetupVal(setup.frontWing, 1, 50, DEFAULT_CAR_SETUP.frontWing),
        rearWing: clampSetupVal(setup.rearWing, 1, 50, DEFAULT_CAR_SETUP.rearWing),
        rideHeightMm: clampSetupVal(setup.rideHeightMm, 18, 42, DEFAULT_CAR_SETUP.rideHeightMm),
        brakeBiasPct: clampSetupVal(setup.brakeBiasPct, 50, 62, DEFAULT_CAR_SETUP.brakeBiasPct, 0.5),
        antiRollStiffness: clampSetupVal(setup.antiRollStiffness, 1, 10, DEFAULT_CAR_SETUP.antiRollStiffness),
        diffLockPct: clampSetupVal(setup.diffLockPct, 40, 95, DEFAULT_CAR_SETUP.diffLockPct),
        gearRatio: VALID_GEARS.has(setup.gearRatio) ? setup.gearRatio : DEFAULT_CAR_SETUP.gearRatio,
        ersMode: VALID_ERS.has(setup.ersMode) ? setup.ersMode : DEFAULT_CAR_SETUP.ersMode,
      },
    },
    null,
    2
  );
}

export function parseCarSetupJson(
  rawText: string
): { ok: true; setup: CarTuningSetup } | { ok: false; error: string } {
  try {
    const parsed = JSON.parse(rawText) as Record<string, unknown> | null;
    if (!parsed || typeof parsed !== 'object') {
      return { ok: false, error: 'Setup JSON must be an object.' };
    }
    const src =
      parsed.setup && typeof parsed.setup === 'object'
        ? (parsed.setup as Record<string, unknown>)
        : parsed;
    if (
      typeof src.frontWing !== 'number' &&
      typeof src.rearWing !== 'number' &&
      typeof src.rideHeightMm !== 'number' &&
      typeof src.brakeBiasPct !== 'number'
    ) {
      return { ok: false, error: 'Missing required car setup parameters.' };
    }
    return {
      ok: true,
      setup: {
        frontWing: clampSetupVal(src.frontWing, 1, 50, DEFAULT_CAR_SETUP.frontWing),
        rearWing: clampSetupVal(src.rearWing, 1, 50, DEFAULT_CAR_SETUP.rearWing),
        rideHeightMm: clampSetupVal(src.rideHeightMm, 18, 42, DEFAULT_CAR_SETUP.rideHeightMm),
        brakeBiasPct: clampSetupVal(src.brakeBiasPct, 50, 62, DEFAULT_CAR_SETUP.brakeBiasPct, 0.5),
        antiRollStiffness: clampSetupVal(src.antiRollStiffness, 1, 10, DEFAULT_CAR_SETUP.antiRollStiffness),
        diffLockPct: clampSetupVal(src.diffLockPct, 40, 95, DEFAULT_CAR_SETUP.diffLockPct),
        gearRatio: VALID_GEARS.has(src.gearRatio as GearRatioPreset)
          ? (src.gearRatio as GearRatioPreset)
          : DEFAULT_CAR_SETUP.gearRatio,
        ersMode: VALID_ERS.has(src.ersMode as ErsDeployMode)
          ? (src.ersMode as ErsDeployMode)
          : DEFAULT_CAR_SETUP.ersMode,
      },
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Unable to parse setup JSON.',
    };
  }
}
