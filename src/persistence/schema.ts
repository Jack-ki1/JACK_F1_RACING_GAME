import { resolveRulesetIdForCar } from '../domain/carCatalog';
import { resolveActiveCarEra } from '../domain/featureFlags';
import { normalizeWeatherMode } from '../domain/weather';
import {
  CarId,
  CarTuningSetup,
  GameSettings,
  GhostFrame,
  LapRecord,
  RaceConfig,
} from '../types/racing';

export const PERSISTENCE_SCHEMA_VERSION = 4;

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
  tractionControl: 'Low',
  absEnabled: true,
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
  envVolume: 0.8,
  musicVolume: 0.35,
  graphicsQuality: 'Auto',
  tvMode: false,
  reducedMotion: false,
  highContrastHud: false,
  colorBlindFlags: false,
  hapticsEnabled: true,
  hudTextScale: 1.0,
  spotterCallouts: false,
  radioSpeechEnabled: false,
  ghostEnabled: true,
  showTrackDebugOverlay: false,
  mousePedalMode: 'off',
  mousePedalTravelPct: 60,
  mouseCenterDeadzonePct: 3,
  keyboardThrottleRise: 8.5,
  keyboardBrakeRise: 11.0,
  ffbGain: 0.65,
  ffbDamper: 0.25,
  ffbInvert: false,
  carSetup: { ...DEFAULT_CAR_SETUP },
};

export const DEFAULT_RACE_CONFIG: RaceConfig = {
  mode: 'grandprix',
  totalLaps: 5,
  difficulty: 'Pro',
  weather: 'Dry',
  tireCompound: 'Soft',
  assistPreset: 'Rookie',
  carEra: '2026',
  carId: '2026',
  rulesetId: 'f1-2026',
  carVariantId: 'jr26-studio',
  timePreset: 'Day',
};

const DEPRECATED_VARIANTS = new Set(['jr26-corsa', 'jr26-papaya', 'jr26-stealth']);
const VALID_HUD_TIERS = new Set(['Minimal', 'Standard', 'Broadcast']);
const VALID_TIME_PRESETS = new Set([
  'Auto',
  'Dawn',
  'Morning',
  'Day',
  'Overcast',
  'GoldenRain',
  'Sunset',
  'Dusk',
  'Night',
]);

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
    controlScheme: payload.controlScheme ?? base.controlScheme,
    keyBindings: {
      ...base.keyBindings,
      ...(payload.keyBindings ?? {}),
    },
    steeringDeadzone: clampNum(payload.steeringDeadzone, 0, 0.25, base.steeringDeadzone),
    steeringLinearity: clampNum(payload.steeringLinearity, 0.5, 2.0, base.steeringLinearity),
    wheelMaxAngleDeg: clampNum(payload.wheelMaxAngleDeg, 90, 180, base.wheelMaxAngleDeg),
    tiltMaxAngleDeg: clampNum(payload.tiltMaxAngleDeg, 12, 60, base.tiltMaxAngleDeg ?? 34),
    tiltZeroOffsetDeg: clampNum(payload.tiltZeroOffsetDeg, -45, 45, base.tiltZeroOffsetDeg ?? 0),
    autoThrottle: typeof payload.autoThrottle === 'boolean' ? payload.autoThrottle : base.autoThrottle,
    stabilityAssist: payload.stabilityAssist ?? base.stabilityAssist,
    tractionControl:
      payload.tractionControl === 'Off' ||
      payload.tractionControl === 'Low' ||
      payload.tractionControl === 'High'
        ? payload.tractionControl
        : payload.stabilityAssist ?? base.tractionControl ?? 'Low',
    absEnabled: typeof payload.absEnabled === 'boolean' ? payload.absEnabled : base.absEnabled ?? true,
    brakingAssist: typeof payload.brakingAssist === 'boolean' ? payload.brakingAssist : base.brakingAssist,
    cameraTuning: {
      ...base.cameraTuning,
      ...(payload.cameraTuning ?? {}),
    },
    hudLayout: {
      ...base.hudLayout,
      ...(payload.hudLayout ?? {}),
    },
    speedUnit: payload.speedUnit ?? base.speedUnit,
    masterVolume: clampNum(payload.masterVolume, 0, 1, base.masterVolume),
    engineVolume: clampNum(payload.engineVolume, 0, 1, base.engineVolume),
    sfxVolume: clampNum(payload.sfxVolume, 0, 1, base.sfxVolume),
    envVolume: clampNum(payload.envVolume, 0, 1, base.envVolume),
    musicVolume: clampNum(payload.musicVolume, 0, 1, base.musicVolume),
    graphicsQuality: payload.graphicsQuality ?? base.graphicsQuality,
    tvMode: typeof payload.tvMode === 'boolean' ? payload.tvMode : base.tvMode,
    reducedMotion: Boolean(payload.reducedMotion),
    highContrastHud: Boolean(payload.highContrastHud),
    colorBlindFlags: Boolean(payload.colorBlindFlags),
    hapticsEnabled:
      typeof payload.hapticsEnabled === 'boolean' ? payload.hapticsEnabled : base.hapticsEnabled,
    hudTextScale: clampNum(payload.hudTextScale, 0.85, 1.35, base.hudTextScale ?? 1.0),
    spotterCallouts: Boolean(payload.spotterCallouts),
    radioSpeechEnabled: Boolean(payload.radioSpeechEnabled),
    hudTier:
      typeof payload.hudTier === 'string' && VALID_HUD_TIERS.has(payload.hudTier)
        ? (payload.hudTier as GameSettings['hudTier'])
        : undefined,
    ghostEnabled:
      typeof payload.ghostEnabled === 'boolean' ? payload.ghostEnabled : base.ghostEnabled,
    showTrackDebugOverlay: Boolean(payload.showTrackDebugOverlay),
    mousePedalMode:
      payload.mousePedalMode === 'height' || payload.mousePedalMode === 'buttons'
        ? payload.mousePedalMode
        : 'off',
    mousePedalTravelPct: clampNum(payload.mousePedalTravelPct, 25, 100, base.mousePedalTravelPct ?? 60),
    mouseCenterDeadzonePct: clampNum(payload.mouseCenterDeadzonePct, 0, 15, base.mouseCenterDeadzonePct ?? 3),
    keyboardThrottleRise: clampNum(payload.keyboardThrottleRise, 2, 25, base.keyboardThrottleRise ?? 8.5),
    keyboardBrakeRise: clampNum(payload.keyboardBrakeRise, 2, 25, base.keyboardBrakeRise ?? 11.0),
    ffbGain: clampNum(payload.ffbGain, 0, 1.5, base.ffbGain ?? 0.65),
    ffbDamper: clampNum(payload.ffbDamper, 0, 1.0, base.ffbDamper ?? 0.25),
    ffbInvert: Boolean(payload.ffbInvert),
    carSetup: {
      ...DEFAULT_CAR_SETUP,
      ...(payload.carSetup ?? {}),
    },
  };
}

const VALID_CAR_ERAS = new Set([
  '2026',
  'f1-2007',
  'lmdh',
  'gt3-evo',
  'fwd-touring',
  'ferrari',
  'porsche',
  'mclaren',
  'bmw',
  'valkyrie',
]);
const VALID_GAME_MODES = new Set(['grandprix', 'timetrial', 'free']);

export function migrateRaceConfig(raw: unknown): RaceConfig {
  const base = structuredClone(DEFAULT_RACE_CONFIG);
  if (!raw || typeof raw !== 'object') return base;
  const parsed = raw as Partial<Omit<RaceConfig, 'difficulty' | 'mode' | 'carEra' | 'carId'>> & {
    difficulty?: string;
    mode?: string;
    carEra?: string;
    carId?: string;
  };
  const rawDiff = parsed.difficulty;
  const diff =
    rawDiff === 'F1 Ace' || rawDiff === 'Ace'
      ? 'Ace'
      : rawDiff === 'Rookie'
        ? 'Rookie'
        : 'Pro';
  const safeMode =
    parsed.mode && VALID_GAME_MODES.has(parsed.mode)
      ? (parsed.mode as RaceConfig['mode'])
      : parsed.mode === 'qualifying'
        ? 'free'
        : base.mode;
  const requestedCarId =
    parsed.carId && VALID_CAR_ERAS.has(parsed.carId)
      ? parsed.carId
      : parsed.carEra && VALID_CAR_ERAS.has(parsed.carEra)
        ? parsed.carEra
        : '2026';
  const parsedCarEra = requestedCarId as RaceConfig['carEra'];
  const safeCarEra = resolveActiveCarEra(parsedCarEra);
  const safeCarId: CarId = safeCarEra;
  const safeRulesetId = resolveRulesetIdForCar(safeCarId);
  const safeVariantId =
    parsed.carVariantId && !DEPRECATED_VARIANTS.has(parsed.carVariantId) && parsedCarEra === safeCarEra
      ? parsed.carVariantId
      : safeCarEra === '2026'
        ? 'jr26-studio'
        : undefined;

  const safeAssistPreset =
    parsed.assistPreset === 'Rookie' ||
    parsed.assistPreset === 'Club' ||
    parsed.assistPreset === 'Pro' ||
    parsed.assistPreset === 'Sim'
      ? parsed.assistPreset
      : base.assistPreset;

  const safeTimePreset =
    typeof parsed.timePreset === 'string' && VALID_TIME_PRESETS.has(parsed.timePreset)
      ? (parsed.timePreset as RaceConfig['timePreset'])
      : base.timePreset;

  return {
    ...base,
    ...parsed,
    mode: safeMode,
    weather: normalizeWeatherMode(parsed.weather),
    timePreset: safeTimePreset,
    difficulty: diff,
    assistPreset: safeAssistPreset,
    qualifyingEnabled:
      typeof parsed.qualifyingEnabled === 'boolean' ? parsed.qualifyingEnabled : base.qualifyingEnabled,
    championshipId:
      typeof parsed.championshipId === 'string' && parsed.championshipId.trim().length > 0
        ? parsed.championshipId
        : undefined,
    totalLaps: clampNum(parsed.totalLaps, 1, 78, base.totalLaps),
    carEra: safeCarEra,
    carId: safeCarId,
    rulesetId: safeRulesetId,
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
