import { GameSettings, RaceConfig } from '../types/racing';
import {
  DEFAULT_CAR_SETUP,
  DEFAULT_RACE_CONFIG,
  DEFAULT_SETTINGS,
  migrateRaceConfig,
  migrateSettings,
  PERSISTENCE_SCHEMA_VERSION,
} from './schema';

export { DEFAULT_CAR_SETUP, DEFAULT_RACE_CONFIG, DEFAULT_SETTINGS };

const SETTINGS_KEY = 'jackrace_settings_v2';
const LEGACY_SETTINGS_KEY = 'jackrace_settings_v1';
const RACE_CFG_KEY = 'jackrace_racecfg_v2';
const LEGACY_RACE_CFG_KEY = 'jackrace_racecfg_v1';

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
