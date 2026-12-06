import type * as THREE from 'three';
import type { TrackDesignData } from '../track/TrackDesign';

export type TrackDirection = 'Clockwise' | 'Counter-clockwise';
export type TimePreset = 'Auto' | 'Dawn' | 'Day' | 'Dusk' | 'Night';
export type CameraMode = 'Chase' | 'T-cam' | 'Cockpit' | 'Hood' | 'TV Pod' | 'Top' | 'Map';
export type GamePhase = 'home' | 'menu' | 'racing' | 'results';
export type GameMode = 'grandprix' | 'timetrial' | 'qualifying';
export type WeatherMode = 'Dry' | 'Overcast' | 'Wet';
export type TireCompound = 'Soft' | 'Medium' | 'Hard';
export type AiDifficulty = 'Rookie' | 'Pro' | 'Ace';
export type SteeringSensitivity = 1 | 2 | 3 | 4 | 5;
export type ControlScheme = 'auto' | 'keyboard' | 'wheel' | 'buttons' | 'tilt' | 'gamepad';
export type AssistLevel = 'Off' | 'Low' | 'High';
export type SpeedUnit = 'kmh' | 'mph';
export type GraphicsQuality = 'Auto' | 'Performance' | 'High';
export type CarEraId = '2026' | '2022' | '2017' | '2009' | '2004';
export type TrackSourceStatus = 'ready' | 'cached' | 'procedural' | 'unavailable';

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
  name: string;
  eraLabel: string;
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
  audioVoice: 'v6_hybrid' | 'v8_scream' | 'v10_classic';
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
  elevationSource: 'open-meteo' | 'cached' | 'procedural';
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

export interface LapRecord {
  bestLapMs: number | null;
  bestSectorsMs: [number | null, number | null, number | null];
  ghostFrames: GhostFrame[] | null;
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

export interface AiTuningCapabilities {
  aggression: number; // 0.5..1.5
  brakingPrecision: number; // 0.5..1.5
  apexAdherence: number; // 0.5..1.5
  tireConservation: number; // 0.5..1.5
  ersStrategy: number; // 0.5..1.5
  neuralPaceScale: number; // 0.75..1.25 (legacy key preserved for settings migration compatibility)
}

export interface AiRecommendationPatch {
  actionLabel: string;
  carSetup?: Partial<CarTuningSetup>;
  aiTuning?: Partial<AiTuningCapabilities>;
  tireCompound?: TireCompound;
  copilotAssist?: boolean;
}

export interface AiRecommendationItem {
  id: string;
  category:
    | 'Aerodynamics'
    | 'Braking'
    | 'Suspension'
    | 'Gearbox'
    | 'Differential'
    | 'Powertrain & ERS'
    | 'Tires & Strategy'
    | 'Racecraft & Wake'
    | 'Surface Evolution'
    | 'Driver Policy'
    | 'Driver Coach';
  priority: 'Critical' | 'High' | 'Optimization';
  title: string;
  finding: string;
  recommendation: string;
  targetDelta: string;
  actionPatch?: AiRecommendationPatch;
}

export interface TrackLearnedTelemetry {
  circuitId: string;
  racesCompleted: number;
  aiDrivenMeters: number;
  humanDrivenMeters: number;
  aiLapsCompleted: number;
  peakSpeedKmh: number;
  avgSpeedKmh: number;
  maxTireTempC: number;
  minCornerSpeedKmh: number;
  slipSpikes: number;
  lockupEvents: number;
  curbStrikes: number;
  dirtyAirSamples: number;
  maxWakeLossPct: number;
  maxTowGainKmh: number;
  peakRubberPct: number;
  lastRaceBestLapMs: number | null;
  lastRaceFinishPos: number | null;
  lastRaceTireLeftPct: number | null;
  lastRaceOvertakes: number;
  lastRaceSkillScore: number | null;
  lastRacePeakSpeedKmh: number;
  lastRaceMaxTireTempC: number;
  lastRaceLockups: number;
  lastRaceSlipSpikes: number;
  lastRaceCurbStrikes: number;
  lastRaceMaxWakeLossPct: number;
  lastRaceUpdatedAt: number | null;
  lastUpdatedAt: number;
}

export interface TrackAiAnalysisReport {
  circuitId: string;
  circuitName: string;
  racesCompleted: number;
  lastRaceHeadline: string | null;
  hasLiveAiDrive: boolean;
  aiDrivenKm: number;
  aiLapsCompleted: number;
  archetypeLabel: string;
  heavyBrakingZones: number;
  hairpinCorners: number;
  highSpeedSweepers: number;
  longestStraightM: number;
  maxGradePct: number;
  elevationDeltaM: number;
  predictedBestCompound: TireCompound;
  predictedPitWindow: string;
  recommendedSetup: CarTuningSetup;
  recommendedAiTuning: AiTuningCapabilities;
  recommendations: AiRecommendationItem[];
}

export interface RaceResultsSummary {
  standings: DriverStanding[];
  lapTimeMs: number | null;
  totalRaceMs: number;
  topSpeedKmh: number;
  pitStops: number;
  overtakes: number;
  remainingTireWear: number;
  driverSkillScore: number;
  engineerDebrief: string;
  bestSectorsMs: [number | null, number | null, number | null];
  theoreticalBestMs?: number | null;
  penaltySeconds?: number;
  trackLimitWarnings?: number;
  reactionTimeMs?: number | null;
  jumpStart?: boolean;
  damagePct?: number;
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
  brakingAssist: boolean;
  copilotAssist: boolean;
  cameraTuning: CameraTuning;
  hudLayout: HudLayoutSettings;
  speedUnit: SpeedUnit;
  masterVolume: number;
  engineVolume: number;
  sfxVolume: number;
  graphicsQuality: GraphicsQuality;
  tvMode: boolean;
  reducedMotion?: boolean;
  highContrastHud?: boolean;
  showAiDebugOverlay?: boolean;
  showTrackDebugOverlay?: boolean;
  carSetup: CarTuningSetup;
  aiTuning: AiTuningCapabilities;
  autoApplyAiRecommendations: boolean;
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
  difficulty: AiDifficulty;
  weather: WeatherMode;
  tireCompound: TireCompound;
  carEra: CarEraId;
  carVariantId?: string;
  seed?: number;
}

export type RaceFlagState = 'GREEN' | 'YELLOW' | 'VSC' | 'SC' | 'RED' | 'BLUE' | 'CHEQUERED';

export interface AiDebugCarOverlay {
  id: string;
  name: string;
  x: number;
  y: number;
  z: number;
  targetX: number;
  targetZ: number;
  brakePointX: number;
  brakePointZ: number;
  riskState: 'clear' | 'attack' | 'defend' | 'caution' | 'recover';
  intentReason: string;
  speedKmh: number;
}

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
  autopilot: boolean;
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
  copilotActive: boolean;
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
  aiLearnedKm: number;
  aiDebugOverlays?: AiDebugCarOverlay[];
  aiTelemetry: {
    tireTempC: number;
    tirePeakWindowPct: number;
    dirtyAirLossPct: number;
    slipstreamGainKmh: number;
    trackRubberPct: number;
    grooveGripBonusPct: number;
    surfaceDrynessPct: number;
    lapsToCliff: number | null;
    pitWindowLabel: string;
    engineerBrief: string;
    driverSkillScore: number;
    coachTip: string;
    copilotInterventionPct: number;
    aiInferenceMs: number;
    aeroBalancePct?: number;
    floorStallActive?: boolean;
    peakBrakeTempC?: number;
    normLoadVariance?: number;
  };
}
