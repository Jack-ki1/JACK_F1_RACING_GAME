import { GameSettings, RaceConfig } from '../types/racing';

const SETTINGS_KEY = 'jackrace_settings_v1';
const RACE_CFG_KEY = 'jackrace_racecfg_v1';

export const DEFAULT_SETTINGS: GameSettings = {
  controlScheme: 'auto',
  keyBindings: {
    throttle: 'ArrowUp',
    brake: 'ArrowDown',
    steerLeft: 'ArrowLeft',
    steerRight: 'ArrowRight',
    ers: 'ShiftLeft',
    drs: 'KeyF',
    handbrake: 'Space',
    pit: 'KeyB',
    camera: 'KeyC',
    reset: 'KeyR',
  },
  steeringDeadzone: 0.04,
  steeringLinearity: 1.0,
  wheelMaxAngleDeg: 135,
  autoThrottle: false,
  stabilityAssist: 'Low',
  brakingAssist: false,
  cameraTuning: {
    fovOffset: 0,
    distanceScale: 1.0,
    heightScale: 1.0,
    lookAheadScale: 1.0,
    rearMirror: false,
  },
  hudLayout: {
    tvSafeMarginPct: 0,
    hudScale: 1.0,
    showLeaderboard: true,
    showTiming: true,
    showMinimap: true,
    showElevation: true,
    showTelemetry: true,
    showKeybinds: true,
  },
  speedUnit: 'kmh',
  masterVolume: 0.8,
  engineVolume: 0.85,
  sfxVolume: 0.8,
  graphicsQuality: 'Auto',
  tvMode: false,
};

export const DEFAULT_RACE_CONFIG: RaceConfig = {
  mode: 'grandprix',
  totalLaps: 5,
  difficulty: 'Pro',
  weather: 'Dry',
  tireCompound: 'Soft',
  carEra: '2026',
  carVariantId: 'jr26-studio',
};

const DEPRECATED_VARIANTS = new Set(['jr26-corsa', 'jr26-papaya', 'jr26-stealth']);

export function loadSettings(): GameSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return structuredClone(DEFAULT_SETTINGS);
    const parsed = JSON.parse(raw) as Partial<GameSettings>;
    return {
      ...DEFAULT_SETTINGS,
      ...parsed,
      keyBindings: {
        ...DEFAULT_SETTINGS.keyBindings,
        ...(parsed.keyBindings ?? {}),
      },
      cameraTuning: {
        ...DEFAULT_SETTINGS.cameraTuning,
        ...(parsed.cameraTuning ?? {}),
      },
      hudLayout: {
        ...DEFAULT_SETTINGS.hudLayout,
        ...(parsed.hudLayout ?? {}),
      },
    };
  } catch {
    return structuredClone(DEFAULT_SETTINGS);
  }
}

export function saveSettings(settings: GameSettings): void {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // ignore storage errors
  }
}

export function loadRaceConfig(): RaceConfig {
  try {
    const raw = localStorage.getItem(RACE_CFG_KEY);
    if (!raw) return structuredClone(DEFAULT_RACE_CONFIG);
    const parsed = JSON.parse(raw) as Partial<Omit<RaceConfig, 'difficulty'>> & {
      difficulty?: string;
    };
    const rawDiff = parsed.difficulty;
    const diff =
      rawDiff === 'F1 Ace' || rawDiff === 'Ace'
        ? 'Ace'
        : rawDiff === 'Rookie'
          ? 'Rookie'
          : 'Pro';
    const safeVariantId =
      parsed.carVariantId && !DEPRECATED_VARIANTS.has(parsed.carVariantId)
        ? parsed.carVariantId
        : 'jr26-studio';
    return {
      ...DEFAULT_RACE_CONFIG,
      ...parsed,
      difficulty: diff,
      carEra: parsed.carEra ?? '2026',
      carVariantId: safeVariantId,
    };
  } catch {
    return structuredClone(DEFAULT_RACE_CONFIG);
  }
}

export function saveRaceConfig(cfg: RaceConfig): void {
  try {
    localStorage.setItem(RACE_CFG_KEY, JSON.stringify(cfg));
  } catch {
    // ignore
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
