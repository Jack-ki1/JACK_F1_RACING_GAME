import {
  AiTuningCapabilities,
  CarTuningSetup,
  GameSettings,
  GhostFrame,
  LapRecord,
  RaceConfig,
} from '../types/racing';

export const PERSISTENCE_SCHEMA_VERSION = 2;

export interface VersionedSettingsEnvelope {
  schemaVersion: number;
  updatedAt: number;
  settings: GameSettings;
}

export interface VersionedLapRecord extends LapRecord {
  schemaVersion: number;
  circuitId: string;
  updatedAt: number;
}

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
  tiltMaxAngleDeg: 34,
  tiltZeroOffsetDeg: 0,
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
  reducedMotion: false,
  highContrastHud: false,
  showAiDebugOverlay: false,
  showTrackDebugOverlay: false,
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

function clampNum(val: unknown, min: number, max: number, fallback: number): number {
  if (typeof val !== 'number' || !Number.isFinite(val)) return fallback;
  return Math.max(min, Math.min(max, val));
}

export function migrateSettings(raw: unknown): GameSettings {
  const base = structuredClone(DEFAULT_SETTINGS);
  if (!raw || typeof raw !== 'object') return base;

  const obj = raw as Record<string, unknown>;
  const payload =
    obj.settings && typeof obj.settings === 'object'
      ? (obj.settings as Partial<GameSettings>)
      : (obj as Partial<GameSettings>);

  return {
    ...base,
    ...payload,
    steeringDeadzone: clampNum(payload.steeringDeadzone, 0, 0.25, base.steeringDeadzone),
    steeringLinearity: clampNum(payload.steeringLinearity, 0.5, 2.0, base.steeringLinearity),
    wheelMaxAngleDeg: clampNum(payload.wheelMaxAngleDeg, 90, 180, base.wheelMaxAngleDeg),
    tiltMaxAngleDeg: clampNum(payload.tiltMaxAngleDeg, 12, 60, base.tiltMaxAngleDeg ?? 34),
    tiltZeroOffsetDeg: clampNum(payload.tiltZeroOffsetDeg, -45, 45, base.tiltZeroOffsetDeg ?? 0),
    masterVolume: clampNum(payload.masterVolume, 0, 1, base.masterVolume),
    engineVolume: clampNum(payload.engineVolume, 0, 1, base.engineVolume),
    sfxVolume: clampNum(payload.sfxVolume, 0, 1, base.sfxVolume),
    reducedMotion: Boolean(payload.reducedMotion),
    highContrastHud: Boolean(payload.highContrastHud),
    showAiDebugOverlay: Boolean(payload.showAiDebugOverlay),
    showTrackDebugOverlay: Boolean(payload.showTrackDebugOverlay),
    keyBindings: {
      ...base.keyBindings,
      ...(payload.keyBindings ?? {}),
    },
    cameraTuning: {
      ...base.cameraTuning,
      ...(payload.cameraTuning ?? {}),
    },
    hudLayout: {
      ...base.hudLayout,
      ...(payload.hudLayout ?? {}),
    },
    carSetup: {
      ...DEFAULT_CAR_SETUP,
      ...(payload.carSetup ?? {}),
    },
    aiTuning: {
      ...DEFAULT_AI_TUNING,
      ...(payload.aiTuning ?? {}),
    },
  };
}

export function migrateRaceConfig(raw: unknown): RaceConfig {
  const base = structuredClone(DEFAULT_RACE_CONFIG);
  if (!raw || typeof raw !== 'object') return base;
  const parsed = raw as Partial<Omit<RaceConfig, 'difficulty'>> & { difficulty?: string };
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
    ...base,
    ...parsed,
    difficulty: diff,
    totalLaps: clampNum(parsed.totalLaps, 1, 78, base.totalLaps),
    carEra: parsed.carEra ?? '2026',
    carVariantId: safeVariantId,
  };
}

function sanitizeGhostFrame(f: unknown): GhostFrame | null {
  if (!f || typeof f !== 'object') return null;
  const r = f as Record<string, unknown>;
  if (
    typeof r.t !== 'number' ||
    typeof r.x !== 'number' ||
    typeof r.y !== 'number' ||
    typeof r.z !== 'number' ||
    !Number.isFinite(r.t) ||
    !Number.isFinite(r.x) ||
    !Number.isFinite(r.y) ||
    !Number.isFinite(r.z)
  ) {
    return null;
  }
  return {
    t: +r.t.toFixed(3),
    x: +r.x.toFixed(2),
    y: +r.y.toFixed(2),
    z: +r.z.toFixed(2),
    qx: typeof r.qx === 'number' && Number.isFinite(r.qx) ? +r.qx.toFixed(4) : 0,
    qy: typeof r.qy === 'number' && Number.isFinite(r.qy) ? +r.qy.toFixed(4) : 0,
    qz: typeof r.qz === 'number' && Number.isFinite(r.qz) ? +r.qz.toFixed(4) : 0,
    qw: typeof r.qw === 'number' && Number.isFinite(r.qw) ? +r.qw.toFixed(4) : 1,
    wheelSpin: typeof r.wheelSpin === 'number' && Number.isFinite(r.wheelSpin) ? +r.wheelSpin.toFixed(2) : 0,
    steerAngle: typeof r.steerAngle === 'number' && Number.isFinite(r.steerAngle) ? +r.steerAngle.toFixed(3) : 0,
  };
}

export function migrateLapRecord(circuitId: string, raw: unknown): VersionedLapRecord {
  const empty: VersionedLapRecord = {
    schemaVersion: PERSISTENCE_SCHEMA_VERSION,
    circuitId,
    updatedAt: Date.now(),
    bestLapMs: null,
    bestSectorsMs: [null, null, null],
    ghostFrames: null,
  };
  if (!raw || typeof raw !== 'object') return empty;
  const obj = raw as Partial<VersionedLapRecord>;

  const bestLapMs =
    typeof obj.bestLapMs === 'number' && Number.isFinite(obj.bestLapMs) && obj.bestLapMs > 0
      ? obj.bestLapMs
      : null;

  const s = obj.bestSectorsMs;
  const bestSectorsMs: [number | null, number | null, number | null] =
    Array.isArray(s) && s.length === 3
      ? [
          typeof s[0] === 'number' && Number.isFinite(s[0]) ? s[0] : null,
          typeof s[1] === 'number' && Number.isFinite(s[1]) ? s[1] : null,
          typeof s[2] === 'number' && Number.isFinite(s[2]) ? s[2] : null,
        ]
      : [null, null, null];

  let ghostFrames: GhostFrame[] | null = null;
  if (Array.isArray(obj.ghostFrames)) {
    const cleaned: GhostFrame[] = [];
    for (let i = 0; i < obj.ghostFrames.length; i++) {
      const f = sanitizeGhostFrame(obj.ghostFrames[i]);
      if (f) cleaned.push(f);
    }
    ghostFrames = cleaned.length > 0 ? cleaned : null;
  }

  return {
    schemaVersion: PERSISTENCE_SCHEMA_VERSION,
    circuitId,
    updatedAt: typeof obj.updatedAt === 'number' ? obj.updatedAt : Date.now(),
    bestLapMs,
    bestSectorsMs,
    ghostFrames,
  };
}
