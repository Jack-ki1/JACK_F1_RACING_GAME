import { AiTuningCapabilities, CarTuningSetup, GameSettings, RaceConfig } from '../types/racing';

const SETTINGS_KEY = 'jackrace_settings_v1';
const RACE_CFG_KEY = 'jackrace_racecfg_v1';

export const DEFAULT_CAR_SETUP: CarTuningSetup = {
  frontWing: 26,
  rearWing: 24,
  rideHeightMm: 24,
  brakeBiasPct: 56,
  antiRollStiffness: 6,
  diffLockPct: 68,
  gearRatio: 'Balanced',
  ersMode: 'Balanced',
};

export const CAR_SETUP_PRESETS: { id: string; label: string; desc: string; setup: CarTuningSetup }[] = [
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
    desc: 'Low Venturi floor height, aggressive rear diff lock & maximum MGU-K Quali deployment',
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

export const DEFAULT_AI_TUNING: AiTuningCapabilities = {
  aggression: 1.0,
  brakingPrecision: 1.0,
  apexAdherence: 1.0,
  tireConservation: 1.0,
  ersStrategy: 1.0,
  neuralPaceScale: 1.0,
};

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
  copilotAssist: false,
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
  carSetup: { ...DEFAULT_CAR_SETUP },
  aiTuning: { ...DEFAULT_AI_TUNING },
  autoApplyAiRecommendations: false,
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
      carSetup: {
        ...DEFAULT_CAR_SETUP,
        ...(parsed.carSetup ?? {}),
      },
      aiTuning: {
        ...DEFAULT_AI_TUNING,
        ...(parsed.aiTuning ?? {}),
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
