import type * as THREE from 'three';
import type { RadioMessage } from '../simulation/RaceDirector';
import type { TrackDesignData } from '../track/TrackDesign';

export type TrackDirection = 'Clockwise' | 'Counter-clockwise';
export type TimePreset =
  | 'Auto'
  | 'Dawn'
  | 'Morning'
  | 'Day'
  | 'Overcast'
  | 'GoldenRain'
  | 'Sunset'
  | 'Dusk'
  | 'Night';
export type CameraMode = 'Chase' | 'Nose' | 'Deep' | 'In-Vehicle';
export type GamePhase = 'home' | 'menu' | 'racing' | 'results';
export type GameMode = 'grandprix' | 'timetrial' | 'free';
export type WeatherMode =
  | 'Dry'
  | 'Clear'
  | 'Overcast'
  | 'Drizzle'
  | 'Wet'
  | 'Rain'
  | 'HeavyRain'
  | 'PostRain'
  | 'Dynamic';
export type TireCompound = 'Soft' | 'Medium' | 'Hard';
export type RivalDifficulty = 'Rookie' | 'Pro' | 'Ace';
export type SteeringSensitivity = 1 | 2 | 3 | 4 | 5;
export type ControlScheme = 'auto' | 'keyboard' | 'mouse' | 'wheel' | 'buttons' | 'tilt' | 'gamepad';
export type AssistLevel = 'Off' | 'Low' | 'High';
export type AssistPresetId = 'Rookie' | 'Club' | 'Pro' | 'Sim';
export type HudTier = 'Minimal' | 'Standard' | 'Broadcast';
export type SpeedUnit = 'kmh' | 'mph';
export type GraphicsQuality = 'Auto' | 'Performance' | 'High';
export type DriveLayout = 'RWD' | 'AWD' | 'FWD';
export type CarEraId =
  | '2026'
  | 'f1-2007'
  | 'gt3-evo'
  | 'lmdh'
  | 'fwd-touring'
  | 'ferrari'
  | 'porsche'
  | 'mclaren'
  | 'bmw'
  | 'valkyrie';
export type CarId = CarEraId;
export type RulesetId =
  | 'f1-2026'
  | 'f1-2007'
  | 'gt3-evo'
  | 'lmdh'
  | 'fwd-touring'
  | 'hypercar-phev'
  | 'gt3-na'
  | 'supercar-v8'
  | 'touring-i4'
  | 'hypercar-v12';
export type TrackSourceStatus = 'ready' | 'baked' | 'procedural' | 'unavailable';

export type GaragePartId =
  | 'frontAero'
  | 'rearWing'
  | 'suspension'
  | 'brakes'
  | 'tires'
  | 'powertrain'
  | 'chassis';

export type GarageCarCondition = Record<GaragePartId, number>;

export type EngineAudioVoice =
  | 'v6_hybrid'
  | 'v8_na_19k'
  | 'v8_gt3'
  | 'v8_lmdh'
  | 'v8_tt'
  | 'flat6_na'
  | 'v12_na'
  | 'i4_na'
  | 'v10_hybrid';

export interface CarVariantSpec {
  id: string;
  name: string;
  number: string;
  liveryId: string;
  trimFocus: string;
  notes: string;
  speedBonusKmh: number;
  downforceBias: number;
}

export interface CarEraSpec {
  id: CarEraId;
  code: string;
  shortLabel: string;
  name: string;
  eraLabel: string;
  bodyStyle: 'f1' | 'supercar';
  summary: string;
  powertrain: string;
  tireSpec: string;
  massKg: number;
  topSpeedKmh: number;
  wheelbaseMm: number;
  widthMm: number;
  icePowerKw: number;
  mguKPowerKw: number;
  rpmLimit: number;
  aeroReg: string;
  wheelRadiusFront: number;
  wheelRadiusRear: number;
  wheelWidthFront: number;
  wheelWidthRear: number;
  trackWidth: number;
  wheelbase: number;
  hasHalo: boolean;
  hasWheelCovers: boolean;
  hasSharkFin: boolean;
  hasActiveFrontWing: boolean;
  hasTwoToneCowl: boolean;
  hasGroovedTires: boolean;
  audioVoice: EngineAudioVoice;
  driveLayout?: DriveLayout;
  category?: 'Formula' | 'Prototype' | 'GT' | 'Touring' | 'Supercar';
  physics: {
    accelScale: number;
    downforceScale: number;
    dragCoeff: number;
    maxSpeedKmh: number;
    steerGain: number;
    ersCapacity: number;
  };
  variants: CarVariantSpec[];
}

export interface LiveryOption {
  id: string;
  name: string;
  primary: string;
  secondary: string;
  accent: string;
}

export interface CarSpec {
  id: CarId;
  displayName: string;
  rulesetId: RulesetId;
  rigConfigId: string;
  liveries: readonly LiveryOption[];
  eraSpec: CarEraSpec;
}

export type CustomTrackTheme = 'orbital' | 'caldera' | 'canyon' | 'glacier' | 'quantum';

export interface CircuitCriticReport {
  overallScore: number;
  brakingZones: number;
  overtakeStraights: number;
  flowScore: number;
  hasOverpass: boolean;
}

export interface CircuitMeta {
  id: string;
  bacingerId?: string;
  name: string;
  gpName: string;
  country: string;
  city: string;
  lengthKm: number;
  direction: TrackDirection;
  elevationDeltaM: number;
  seasons: number[];
  seasonsLabel: string;
  centerLonLat: [number, number];
  isCustom?: boolean;
  customTheme?: CustomTrackTheme;
  customControlPoints?: [number, number, number][];
  criticReport?: CircuitCriticReport;
}

export interface TrackSample {
  s: number;
  t: number;
  position: THREE.Vector3;
  tangent: THREE.Vector3;
  right: THREE.Vector3;
  normal: THREE.Vector3;
  curvature: number;
  elevation: number;
  rawElevation: number;
  grade: number;
}

export interface TrackZone {
  startS: number;
  endS: number;
  detectionS?: number;
  label?: string;
}

export interface TrackValidationIssue {
  code:
    | 'OPEN_LOOP'
    | 'SELF_INTERSECTION'
    | 'TIGHT_RADIUS'
    | 'EXCESSIVE_GRADE'
    | 'BRIDGE_CLEARANCE'
    | 'INSUFFICIENT_RUNOFF'
    | 'SPAWN_BLOCKED'
    | 'SHORT_TRACK';
  severity: 'error' | 'warning';
  message: string;
  s?: number;
}

export interface TrackValidationReport {
  valid: boolean;
  schemaVersion: number;
  seed: number;
  assetHash: string;
  sampleCount: number;
  totalLengthM: number;
  minRadiusM: number;
  maxGradePct: number;
  minBridgeClearanceM: number | null;
  issues: TrackValidationIssue[];
}

export interface TrackData {
  circuit: CircuitMeta;
  curve: THREE.CatmullRomCurve3;
  samples: TrackSample[];
  totalLength: number;
  minElevationM: number;
  maxElevationM: number;
  elevationDeltaM: number;
  bounds: {
    minX: number;
    maxX: number;
    minZ: number;
    maxZ: number;
    centerX: number;
    centerZ: number;
    radius: number;
  };
  elevationSource: 'baked' | 'open-meteo' | 'procedural';
  sourceStatus?: TrackSourceStatus;
  statusDetail?: string;
  drsZones?: TrackZone[];
  pitLaneRange?: { entryS: number; boxS: number; exitS: number; speedLimitKmh: number };
  validation?: TrackValidationReport;
  design?: TrackDesignData;
}

export interface GhostFrame {
  t: number;
  x: number;
  y: number;
  z: number;
  qx: number;
  qy: number;
  qz: number;
  qw: number;
  wheelSpin: number;
  steerAngle: number;
}

export type SectorDeltaColor = 'neutral' | 'purple' | 'green' | 'yellow';

export interface SectorState {
  timeMs: number | null;
  delta: SectorDeltaColor;
}

export interface LapTracePoint {
  tNorm: number;
  elapsedMs: number;
  speedKmh: number;
  throttle: number;
  brake: number;
  gear: number;
  ersActive?: boolean;
  drsOpen?: boolean;
}

export interface LapRecord {
  bestLapMs: number | null;
  bestSectorsMs: [number | null, number | null, number | null];
  ghostFrames: GhostFrame[] | null;
  bestLapTrace?: LapTracePoint[] | null;
}

export interface KeyBindings {
  throttle: string;
  brake: string;
  steerLeft: string;
  steerRight: string;
  ers: string;
  drs: string;
  handbrake: string;
  pit: string;
  camera: string;
  reset: string;
}

export interface CameraTuning {
  fovOffset: number;
  distanceScale: number;
  heightScale: number;
  lookAheadScale: number;
  rearMirror: boolean;
}

export interface HudLayoutSettings {
  tvSafeMarginPct: number;
  hudScale: number;
  showLeaderboard: boolean;
  showTiming: boolean;
  showMinimap: boolean;
  showElevation: boolean;
  showTelemetry: boolean;
  showKeybinds: boolean;
}

export type ErsDeployMode = 'Harvest' | 'Balanced' | 'Attack' | 'Quali';
export type GearRatioPreset = 'Short' | 'Balanced' | 'Tall';

export interface CarTuningSetup {
  frontWing: number; // 1..50
  rearWing: number; // 1..50
  rideHeightMm: number; // 18..42
  brakeBiasPct: number; // 50..62
  antiRollStiffness: number; // 1..10
  diffLockPct: number; // 40..95
  gearRatio: GearRatioPreset;
  ersMode: ErsDeployMode;
}

export interface RaceResultsSummary {
  standings: DriverStanding[];
  lapTimeMs: number | null;
  totalRaceMs: number;
  topSpeedKmh: number;
  pitStops: number;
  overtakes: number;
  remainingTireWear: number;
  bestSectorsMs: [number | null, number | null, number | null];
  theoreticalBestMs?: number | null;
  penaltySeconds?: number;
  trackLimitWarnings?: number;
  reactionTimeMs?: number | null;
  jumpStart?: boolean;
  damagePct?: number;
  lastLapTrace?: LapTracePoint[] | null;
  bestLapTrace?: LapTracePoint[] | null;
  qualifyingPosition?: number;
  championshipRound?: number;
  championshipTotalRounds?: number;
  championshipPointsAwarded?: number;
  creditsEarned?: number;
  creditsBreakdown?: {
    base: number;
    positionBonus: number;
    fastestLapBonus: number;
    cleanRaceBonus: number;
  };
}

export interface GameSettings {
  controlScheme: ControlScheme;
  keyBindings: KeyBindings;
  steeringDeadzone: number;
  steeringLinearity: number;
  wheelMaxAngleDeg: number;
  tiltMaxAngleDeg?: number;
  tiltZeroOffsetDeg?: number;
  autoThrottle: boolean;
  stabilityAssist: AssistLevel;
  tractionControl?: AssistLevel;
  absEnabled?: boolean;
  brakingAssist: boolean;
  cameraTuning: CameraTuning;
  hudLayout: HudLayoutSettings;
  speedUnit: SpeedUnit;
  audioEnabled?: boolean;
  masterVolume: number;
  engineVolume: number;
  sfxVolume: number;
  envVolume: number;
  graphicsQuality: GraphicsQuality;
  tvMode: boolean;
  reducedMotion?: boolean;
  highContrastHud?: boolean;
  colorBlindFlags?: boolean;
  hapticsEnabled?: boolean;
  hudTextScale?: number;
  spotterCallouts?: boolean;
  radioSpeechEnabled?: boolean;
  hudTier?: HudTier;
  ghostEnabled?: boolean;
  showTrackDebugOverlay?: boolean;
  mousePedalMode?: 'off' | 'height' | 'buttons';
  mousePedalTravelPct?: number;
  mouseCenterDeadzonePct?: number;
  keyboardThrottleRise?: number;
  keyboardBrakeRise?: number;
  ffbGain?: number;
  ffbDamper?: number;
  ffbInvert?: boolean;
  carSetup: CarTuningSetup;
}

export interface DriverStanding {
  id: string;
  name: string;
  color: string;
  isPlayer: boolean;
  position: number;
  lap: number;
  progressT: number;
  totalDistance: number;
  gapSeconds: number;
  finished: boolean;
  finishTimeMs: number | null;
  pitting: boolean;
  penaltySeconds?: number;
}

export interface RaceConfig {
  mode: GameMode;
  totalLaps: number;
  difficulty: RivalDifficulty;
  weather: WeatherMode;
  tireCompound: TireCompound;
  assistPreset?: AssistPresetId;
  qualifyingEnabled?: boolean;
  championshipId?: string;
  championshipRounds?: 3 | 5 | 8;
  carEra: CarEraId;
  carId?: CarId;
  rulesetId?: RulesetId;
  carVariantId?: string;
  timePreset?: TimePreset;
  seed?: number;
}

export type RaceFlagState = 'GREEN' | 'YELLOW' | 'VSC' | 'SC' | 'RED' | 'BLUE' | 'CHEQUERED';

export interface HudTelemetry {
  speedKmh: number;
  topSpeedKmh: number;
  gear: number;
  rpmRatio: number;
  lapNumber: number;
  totalLaps: number;
  isOutLap: boolean;
  currentLapMs: number;
  lastLapMs: number | null;
  bestLapMs: number | null;
  lapDeltaMs: number | null;
  lapInvalid: boolean;
  sectors: [SectorState, SectorState, SectorState];
  progressT: number;
  ghostProgressT: number | null;
  currentElevationM: number;
  currentGradePct: number;
  offTrack: boolean;
  paused: boolean;
  ghostEnabled: boolean;
  muted: boolean;
  hudHidden: boolean;
  raceMode: GameMode;
  carEra: CarEraId;
  startLightsCount: number;
  raceStarted: boolean;
  reactionTimeMs: number | null;
  jumpStart: boolean;
  playerPosition: number;
  totalCars: number;
  standings: DriverStanding[];
  ersEnergy: number;
  ersActive: boolean;
  ersAllowed: boolean;
  ersLabel: string;
  drsAvailable: boolean;
  drsOpen: boolean;
  drsAllowed: boolean;
  tireCompound: TireCompound;
  tireWear: number;
  pitting: boolean;
  pitLimiterActive: boolean;
  pitSpeedKmh: number;
  pitTimerSec: number;
  pitStopCount: number;
  overtakesCount: number;
  canPitHere: boolean;
  steerVisualDeg: number;
  gamepadConnected: boolean;
  flagState: RaceFlagState;
  blueFlagWarning: boolean;
  trackLimitWarnings: number;
  penaltySeconds: number;
  damagePct: number;
  punctureRisk: boolean;
  performanceMode: boolean;
  trackStatus: TrackSourceStatus;
  trackStatusDetail?: string;
  criticalAlert: {
    code: 'FLAG' | 'PENALTY' | 'LIMITER' | 'DAMAGE' | 'WEAR' | 'BLUE' | 'OFFTRACK';
    label: string;
    severity: 'info' | 'warning' | 'danger';
  } | null;
  lapEventSeq: number;
  lapEventKind: 'start' | 'lap' | 'final' | 'finish' | null;
  lapEventTitle: string | null;
  lapEventSub: string | null;
  liveTelemetry: {
    tireTempC: number;
    tirePeakWindowPct: number;
    dirtyAirLossPct: number;
    slipstreamGainKmh: number;
    trackRubberPct: number;
    grooveGripBonusPct: number;
    surfaceDrynessPct: number;
    aeroBalancePct?: number;
    floorStallActive?: boolean;
    peakBrakeTempC?: number;
    normLoadVariance?: number;
    aquaplaningNorm?: number;
    tireBands?: {
      frontAvg: [number, number, number];
      rearAvg: [number, number, number];
    };
  };
  activeAeroMode?: 'Z' | 'X';
  mouseSteerActive?: boolean;
  pedals?: {
    throttle: number;
    brake: number;
    steer: number;
    latG: number;
    longG: number;
  };
  perfStats?: PerfOverlayStats;
  radioMessage?: RadioMessage | null;
  battleRival?: { name: string; gapSeconds: number } | null;
  pitLaneOpen?: boolean;
  driveThroughPending?: boolean;
  overallBestSectorsMs?: [number | null, number | null, number | null];
  nextPitCompound?: TireCompound;
  flashbackAvailable?: boolean;
  activeWeather?: WeatherMode;
}

export interface PerfOverlayStats {
  fps: number;
  avgFrameMs: number;
  p95FrameMs: number;
  simStepsPerFrame: number;
  performanceMode: boolean;
  drawCalls: number;
  triangles: number;
  geometries: number;
  textures: number;
}

