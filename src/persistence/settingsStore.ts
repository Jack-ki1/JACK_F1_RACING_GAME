import { GameSettings, RaceConfig } from '../types/racing';
import {
  DEFAULT_AI_TUNING,
  DEFAULT_CAR_SETUP,
  DEFAULT_RACE_CONFIG,
  DEFAULT_SETTINGS,
  migrateRaceConfig,
  migrateSettings,
  PERSISTENCE_SCHEMA_VERSION,
} from './schema';

export { DEFAULT_AI_TUNING, DEFAULT_CAR_SETUP, DEFAULT_RACE_CONFIG, DEFAULT_SETTINGS };

const SETTINGS_KEY = 'jackrace_settings_v2';
const LEGACY_SETTINGS_KEY = 'jackrace_settings_v1';
const RACE_CFG_KEY = 'jackrace_racecfg_v2';
const LEGACY_RACE_CFG_KEY = 'jackrace_racecfg_v1';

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
    desc: 'Max front/rear aero & short acceleration gears for tight hairpins or wet asphalt',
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
];

export function loadSettings(): GameSettings {
  try {
    if (typeof localStorage === 'undefined') return structuredClone(DEFAULT_SETTINGS);
    const raw = localStorage.getItem(SETTINGS_KEY) ?? localStorage.getItem(LEGACY_SETTINGS_KEY);
    if (!raw) return structuredClone(DEFAULT_SETTINGS);
    return migrateSettings(JSON.parse(raw));
  } catch {
    return structuredClone(DEFAULT_SETTINGS);
  }
}

export function saveSettings(settings: GameSettings): boolean {
  try {
    if (typeof localStorage === 'undefined') return false;
    localStorage.setItem(
      SETTINGS_KEY,
      JSON.stringify({
        schemaVersion: PERSISTENCE_SCHEMA_VERSION,
        updatedAt: Date.now(),
        settings,
      })
    );
    return true;
  } catch {
    return false;
  }
}

export function loadRaceConfig(): RaceConfig {
  try {
    if (typeof localStorage === 'undefined') return structuredClone(DEFAULT_RACE_CONFIG);
    const raw = localStorage.getItem(RACE_CFG_KEY) ?? localStorage.getItem(LEGACY_RACE_CFG_KEY);
    if (!raw) return structuredClone(DEFAULT_RACE_CONFIG);
    return migrateRaceConfig(JSON.parse(raw));
  } catch {
    return structuredClone(DEFAULT_RACE_CONFIG);
  }
}

export function saveRaceConfig(cfg: RaceConfig): boolean {
  try {
    if (typeof localStorage === 'undefined') return false;
    localStorage.setItem(RACE_CFG_KEY, JSON.stringify(cfg));
    return true;
  } catch {
    return false;
  }
}

export function formatKeyCode(code: string): string {
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  switch (code) {
    case 'ArrowUp':
      return '↑';
    case 'ArrowDown':
      return '↓';
    case 'ArrowLeft':
      return '←';
    case 'ArrowRight':
      return '→';
    case 'Space':
      return 'Space';
    case 'ShiftLeft':
    case 'ShiftRight':
      return 'Shift';
    default:
      return code;
  }
}
