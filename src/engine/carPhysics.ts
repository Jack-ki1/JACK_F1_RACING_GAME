import * as THREE from 'three';
import { getCarEraSpec, getCarVariantSpec } from '../data/cars';
import { interpolateTraceElapsedMs, resampleLapTrace } from '../domain/lapTelemetryTrace';
import { advanceLapTiming, cloneTimingState, createInitialTimingState, LapTimingState } from '../domain/timing';
import { getEraRuleset } from '../domain/rulesets';
import { cloneVehicleState, DriverControlCommand, VehicleAuthoritativeState } from '../domain/vehicleState';
import { getCarUpgradeModifiers, loadGarageCondition } from '../persistence/garageStore';
import { loadLapRecord, saveLapRecord } from '../persistence/lapStore';
import { DEFAULT_CAR_SETUP } from '../persistence/settingsStore';
import { FIXED_DT } from '../simulation/SimulationClock';
import { DEFAULT_HANDLING_TUNING, HandlingTuning } from '../simulation/HandlingTuning';
import { RaceControl } from '../simulation/RaceControl';
import { TrackEvolutionField } from '../simulation/TrackEvolution';
import { createVehicleState, getInterpolatedPose, stepVehicleDynamics } from '../simulation/VehicleModel';
import { resolvePitCorridorEnvelope } from '../simulation/WheelContact';
import { TrackSpatialIndex } from '../track/TrackSpatialIndex';
import {
  AssistLevel,
  CarEraId,
  CarTuningSetup,
  GameMode,
  GhostFrame,
  LapRecord,
  LapTracePoint,
  RaceFlagState,
  SectorDeltaColor,
  SectorState,
  SteeringSensitivity,
  TireCompound,
  TrackData,
  WeatherMode,
} from '../types/racing';
import { getCircuitVenueProfile } from './terrainBuilder';
import { TRACK_HALF_WIDTH } from './trackMeshBuilder';

export interface CarInputState {
  throttle: number; // 0..1
  brake: number; // 0..1
  steer: number; // -1 (right) .. +1 (left)
  handbrake: boolean;
  ersBoost: boolean;
  drsToggle: boolean;
  pitRequest?: boolean;
  boost?: boolean;
}

export interface PhysicsTuning {
  deadzone: number;
  linearity: number;
  autoThrottle: boolean;
  stabilityAssist: AssistLevel;
  tractionControl?: AssistLevel;
  absEnabled?: boolean;
  brakingAssist: boolean;
  weather: WeatherMode;
  carSetup?: CarTuningSetup;
}

export interface TrafficWakeContext {
  frontGapM: number;
  frontRelLatM: number;
  frontClosingMs: number;
  rearGapM: number;
  leftClearNorm: number;
  rightClearNorm: number;
}

const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);
const _lookMat = new THREE.Matrix4();
const _targetQuat = new THREE.Quaternion();
const _alignedForward = new THREE.Vector3();
const _interpPose = { x: 0, y: 0, z: 0, heading: 0 };

function computeLookaheadCornerBrake(
  speedMs: number,
  curv35: number,
  curv65: number,
  curv110: number
): number {
  const peakCurv = Math.max(Math.abs(curv35), Math.abs(curv65) * 0.86, Math.abs(curv110) * 0.65);
  if (peakCurv < 0.0028) return 0;
  const maxCornerSpeedMs = Math.sqrt(31.5 / Math.max(0.002, peakCurv));
  const overspeed = speedMs - maxCornerSpeedMs;
  if (overspeed <= 1.2) return 0;
  return Math.min(1, overspeed / 22);
}

export class F1PhysicsController {
  public vehicle!: VehicleAuthoritativeState;
  public timing: LapTimingState = createInitialTimingState();
  public position = new THREE.Vector3();
  public quaternion = new THREE.Quaternion();
  public forward = new THREE.Vector3(0, 0, 1);
  public velocity = new THREE.Vector3();

  public speedMs = 0;
  public gear = 0;
  public rpmRatio = 0.2;
  public steerAngle = 0;
  public wheelSpinAngle = 0;
  public bodyPitch = 0;
  public bodyRoll = 0;
  public slipAmount = 0;
  public offTrack = false;
  public onCurb = false;
  public throttleAmount = 0;
  public brakeAmount = 0;
  public brakingVisual = false;
  public barrierImpactStrength = 0;

  public ersEnergy = 100;
  public ersActive = false;
  public drsAvailable = false;
  public drsOpen = false;
  public tireCompound: TireCompound = 'Soft';
  public tireWear = 100;
  public tireTempC = 86;
  public tirePeakWindowPct = 92;
  public dirtyAirLossPct = 0;
  public slipstreamGainKmh = 0;
  public activeAeroMode: 'Z' | 'X' = 'Z';
  public aquaplaningNorm = 0;
  public tireBands: {
    frontAvg: [number, number, number];
    rearAvg: [number, number, number];
  } = {
    frontAvg: [72, 72, 72],
    rearAvg: [74, 74, 74],
  };
  public aeroBalancePct = 41.5;
  public floorStallActive = false;
  public peakBrakeTempC = 260;
  public normLoadVariance = 0;
  public trackRubberPct = 8;
  public grooveGripBonusPct = 0.4;
  public surfaceDrynessPct = 100;
  public lastLatOffsetM = 0;
  public pitting = false;
  public pitTimerSec = 0;
  public pitStopCount = 0;
  public pitLimiterActive = false;
  public topSpeedKmh = 0;
  public canPitHere = false;
  public completedLapTrigger = 0;

  public nearestIdx = 0;
  public progressT = 0;
  public totalDistanceMeters = 0;
  public currentElevationM = 0;
  public currentGradePct = 0;

  public raceMode: GameMode = 'grandprix';
  public carEra: CarEraId = '2026';
  public carVariantId?: string;
  public totalLaps = 5;
  public isOutLap = true;
  public lapNumber = 0;
  public currentLapMs = 0;
  public lastLapMs: number | null = null;
  public lapInvalid = false;
  public raceFinished = false;
  public raceFinishTimeMs: number | null = null;
  public totalRaceMs = 0;

  public lapRecord: LapRecord = {
    bestLapMs: null,
    bestSectorsMs: [null, null, null],
    ghostFrames: null,
  };
  public sectors: [SectorState, SectorState, SectorState] = [
    { timeMs: null, delta: 'neutral' },
    { timeMs: null, delta: 'neutral' },
    { timeMs: null, delta: 'neutral' },
  ];

  public steeringSensitivity: SteeringSensitivity = 3;
  public ghostEnabled = false;
  public handlingTuning: HandlingTuning = { ...DEFAULT_HANDLING_TUNING };

  public ghostPosition = new THREE.Vector3();
  public ghostQuaternion = new THREE.Quaternion();
  public ghostWheelSpin = 0;
  public ghostSteerAngle = 0;
  public ghostProgressT: number | null = null;
  public ghostVisible = false;

  private track: TrackData | null = null;
  private spatialIndex: TrackSpatialIndex | null = null;
  private menuCruise = false;
  private drsManualOpen = false;
  private lastDrsToggle = false;
  private offTrackTimer = 0;
  private smoothedSteerInput = 0;
  private currentGhostRecording: GhostFrame[] = [];
  private ghostRecordTimer = 0;
  private currentLapTrace: LapTracePoint[] = [];
  private lastTraceSampleT = -1;
  public lastCompletedLapTrace: LapTracePoint[] | null = null;
  public sessionBestLapTrace: LapTracePoint[] | null = null;

  private trafficCtx: TrafficWakeContext = {
    frontGapM: Infinity,
    frontRelLatM: 0,
    frontClosingMs: 0,
    rearGapM: Infinity,
    leftClearNorm: 1,
    rightClearNorm: 1,
  };

  private cmdScratch: DriverControlCommand = {
    steer: 0,
    throttle: 0,
    brake: 0,
    handbrake: false,
    ersDeploy: false,
    drsRequest: false,
    pitRequest: false,
  };

  public attachTrack(
    track: TrackData,
    startInMenuCruise: boolean,
    mode: GameMode,
    totalLaps: number,
    tireCompound: TireCompound,
    spatialIndex?: TrackSpatialIndex
  ): void {
    this.track = track;
    this.spatialIndex = spatialIndex ?? new TrackSpatialIndex(track);
    this.raceMode = mode;
    this.totalLaps = totalLaps;
    this.tireCompound = tireCompound;
    this.menuCruise = startInMenuCruise;
    this.lapRecord = loadLapRecord(track.circuit.id);
    this.resetToGrid(0);
  }

  public resetToGrid(gridOffsetMeters = 0): void {
    if (!this.track) return;
    const backMeters = 6.5 + gridOffsetMeters;
    const startS = (this.track.totalLength - backMeters + this.track.totalLength) % this.track.totalLength;

    this.vehicle = createVehicleState({
      id: 'player',
      name: 'You',
      color: '#e11d48',
      isPlayer: true,
      eraId: this.carEra,
      compound: this.tireCompound,
      track: this.track,
      startS,
      startLateralOffsetM: 0,
    });

    if (this.menuCruise) {
      this.vehicle.forwardSpeedMs = 38;
      this.vehicle.vx = Math.sin(this.vehicle.heading) * 38;
      this.vehicle.vz = Math.cos(this.vehicle.heading) * 38;
      this.vehicle.gear = 3;
    }

    const standingStart = this.raceMode === 'grandprix' && !this.menuCruise;
    this.timing = createInitialTimingState(
      this.lapRecord.bestLapMs,
      this.lapRecord.bestSectorsMs,
      !standingStart
    );

    this.isOutLap = this.timing.isOutLap;
    this.lapNumber = this.timing.lapNumber;
    this.currentLapMs = 0;
    this.lastLapMs = null;
    this.lapInvalid = false;
    this.raceFinished = false;
    this.raceFinishTimeMs = null;
    this.totalRaceMs = 0;
    this.sectors = [
      { timeMs: null, delta: 'neutral' },
      { timeMs: null, delta: 'neutral' },
      { timeMs: null, delta: 'neutral' },
    ];
    this.topSpeedKmh = 0;
    this.completedLapTrigger = 0;
    this.currentGhostRecording = [];
    this.ghostRecordTimer = 0;
    this.currentLapTrace = [];
    this.lastTraceSampleT = -1;
    this.lastCompletedLapTrace = null;
    this.sessionBestLapTrace = this.lapRecord.bestLapTrace ?? null;
    this.ghostVisible = false;
    this.drsManualOpen = false;
    this.offTrackTimer = 0;
    this.smoothedSteerInput = 0;

    this.syncVisualPose(1);
  }

  public triggerPitStop(compound?: TireCompound): boolean {
    if (!this.canPitHere || this.vehicle.pitting) return false;
    this.vehicle.pitting = true;
    this.vehicle.inPitLane = true;
    this.vehicle.pitTimerSec = 2.4;
    if (compound) {
      this.vehicle.tireCompound = compound;
      this.tireCompound = compound;
    }
    this.pitting = true;
    this.pitTimerSec = this.vehicle.pitTimerSec;
    return true;
  }

  public nudgePosition(dx: number, dz: number): void {
    if (!this.vehicle) return;
    this.vehicle.x += dx;
    this.vehicle.z += dz;
  }

  public getFlashbackSnapshot() {
    return {
      vehicle: cloneVehicleState(this.vehicle),
      timing: cloneTimingState(this.timing),
      wheelSpinAngle: this.wheelSpinAngle,
      steerAngle: this.steerAngle,
      smoothedSteerInput: this.smoothedSteerInput,
      drsManualOpen: this.drsManualOpen,
      lastDrsToggle: this.lastDrsToggle,
      offTrackTimer: this.offTrackTimer,
      topSpeedKmh: this.topSpeedKmh,
      completedLapTrigger: this.completedLapTrigger,
      totalRaceMs: this.totalRaceMs,
      raceFinished: this.raceFinished,
      raceFinishTimeMs: this.raceFinishTimeMs,
      lastLapTraceCount: this.currentLapTrace.length,
      ghostFrameCount: this.currentGhostRecording.length,
      lastTraceSampleT: this.lastTraceSampleT,
      ghostRecordTimer: this.ghostRecordTimer,
    };
  }

  public restoreFlashbackSnapshot(
    snap: ReturnType<F1PhysicsController['getFlashbackSnapshot']>,
    invalidateLap = false
  ): void {
    this.vehicle = cloneVehicleState(snap.vehicle);
    this.timing = cloneTimingState(snap.timing);
    if (invalidateLap) {
      this.timing.lapInvalid = true;
    }
    this.isOutLap = this.timing.isOutLap;
    this.lapNumber = this.timing.lapNumber;
    this.currentLapMs = this.timing.currentLapMs;
    this.lastLapMs = this.timing.lastLapMs;
    this.lapInvalid = this.timing.lapInvalid;
    for (let i = 0; i < 3; i++) {
      this.sectors[i] = { ...this.timing.sectors[i] };
    }
    this.wheelSpinAngle = snap.wheelSpinAngle;
    this.steerAngle = snap.steerAngle;
    this.smoothedSteerInput = snap.smoothedSteerInput;
    this.drsManualOpen = snap.drsManualOpen;
    this.lastDrsToggle = snap.lastDrsToggle;
    this.offTrackTimer = snap.offTrackTimer;
    this.topSpeedKmh = snap.topSpeedKmh;
    this.completedLapTrigger = snap.completedLapTrigger;
    this.totalRaceMs = snap.totalRaceMs;
    this.raceFinished = snap.raceFinished;
    this.raceFinishTimeMs = snap.raceFinishTimeMs;
    if (this.currentLapTrace.length > snap.lastLapTraceCount) {
      this.currentLapTrace.length = snap.lastLapTraceCount;
    }
    if (this.currentGhostRecording.length > snap.ghostFrameCount) {
      this.currentGhostRecording.length = snap.ghostFrameCount;
    }
    this.lastTraceSampleT = snap.lastTraceSampleT;
    this.ghostRecordTimer = snap.ghostRecordTimer;
    this.syncVisualPose(1);
  }

  /**
   * Advances one fixed deterministic simulation step (1/120s).
   */
  public stepFixed(
    dt: number,
    simTimeMs: number,
    input: CarInputState,
    tuning: PhysicsTuning,
    canMove: boolean,
    flagState: RaceFlagState,
    inDrsZone: boolean,
    drsEligible: boolean,
    raceControl?: RaceControl,
    trafficCtx?: TrafficWakeContext,
    trackEvolution?: TrackEvolutionField
  ): void {
    if (!this.track || !this.spatialIndex || !this.vehicle) return;
    if (trafficCtx) this.trafficCtx = trafficCtx;

    this.barrierImpactStrength = 0;
    if (input.drsToggle && !this.lastDrsToggle) {
      this.drsManualOpen = !this.drsManualOpen;
    }
    this.lastDrsToggle = input.drsToggle;

    const samples = this.track.samples;
    const n = samples.length;
    const sampleIdx = Math.floor(this.vehicle.progressT * n) % n;
    const sample = samples[sampleIdx];
    this.nearestIdx = sampleIdx;
    this.currentElevationM = sample.rawElevation;
    this.currentGradePct = sample.grade * 100;

    const distFromSf = Math.min(this.vehicle.progressT, 1 - this.vehicle.progressT) * this.track.totalLength;
    const pitEnv = this.track.design
      ? resolvePitCorridorEnvelope(this.track.design, this.vehicle.s, this.track.totalLength, this.vehicle.lateralOffsetM)
      : null;
    const inOrNearPitZone = pitEnv
      ? pitEnv.isInsidePitCorridor || (pitEnv.inPitWindow && Math.abs(this.vehicle.lateralOffsetM) > 3.2) || distFromSf < 55
      : distFromSf < 95;
    this.canPitHere =
      (inOrNearPitZone || this.vehicle.inPitLane) && Math.abs(this.vehicle.forwardSpeedMs) * 3.6 < 145;

    if (!canMove) {
      // Allow clutch/engine revving before lights out, only launching if jump-start threshold tripped
      const revTarget = 0.22 + input.throttle * 0.68;
      this.rpmRatio += (revTarget - this.rpmRatio) * Math.min(1, dt * 12);
      this.gear = 1;
      if (this.menuCruise || input.throttle < 0.88) {
        return;
      }
    }

    const carSetup = tuning.carSetup ?? DEFAULT_CAR_SETUP;
    const segLen = this.track.totalLength / n;
    const idx35 = (sampleIdx + Math.max(2, Math.round(35 / segLen))) % n;
    const idx65 = (sampleIdx + Math.max(3, Math.round(65 / segLen))) % n;
    const idx110 = (sampleIdx + Math.max(4, Math.round(110 / segLen))) % n;

    let throttle = 0;
    let brake = 0;
    let steerInput = 0;
    let wantErs = false;
    let drsRequest = false;

    if (this.menuCruise) {
      const lookMeters = 18 + Math.abs(this.vehicle.forwardSpeedMs) * 0.34;
      const targetSample = samples[(sampleIdx + Math.max(3, Math.round(lookMeters / segLen))) % n];
      _v1.copy(targetSample.position);
      const desiredHeading = Math.atan2(_v1.x - this.vehicle.x, _v1.z - this.vehicle.z);
      let angleErr = desiredHeading - this.vehicle.heading;
      while (angleErr > Math.PI) angleErr -= Math.PI * 2;
      while (angleErr < -Math.PI) angleErr += Math.PI * 2;
      steerInput = Math.max(-1, Math.min(1, angleErr * 2.6));

      const brakeNeed = computeLookaheadCornerBrake(
        this.vehicle.forwardSpeedMs,
        samples[idx35].curvature,
        samples[idx65].curvature,
        samples[idx110].curvature
      );
      brake = brakeNeed;
      throttle = brakeNeed > 0.15 ? 0 : Math.min(0.88, Math.max(0.25, 0.85 - Math.abs(angleErr) * 0.45));
      drsRequest = this.vehicle.drsAvailable && throttle > 0.7 && brake < 0.05;
    } else {
      throttle = tuning.autoThrottle && input.brake < 0.15 ? 1 : input.throttle;
      brake = input.brake;
      wantErs = input.ersBoost;
      drsRequest = this.drsManualOpen;

      const rawS = input.steer;
      const absS = Math.abs(rawS);
      if (absS > tuning.deadzone) {
        const norm = (absS - tuning.deadzone) / Math.max(0.01, 1 - tuning.deadzone);
        const sensMul = 0.72 + (this.steeringSensitivity - 1) * 0.14;
        steerInput = Math.sign(rawS) * Math.min(1, Math.pow(norm, tuning.linearity) * sensMul);
      }

      if (input.boost) {
        throttle = 1;
        brake = 0;
        wantErs = true;
      }

      if (!input.boost && tuning.brakingAssist && this.vehicle.forwardSpeedMs > 28) {
        const assistBrake = computeLookaheadCornerBrake(
          this.vehicle.forwardSpeedMs,
          samples[idx35].curvature,
          samples[idx65].curvature,
          samples[idx110].curvature
        );
        if (assistBrake > 0.35) {
          throttle = Math.min(throttle, 0.15);
          brake = Math.max(brake, assistBrake * 0.85);
        }
      }
    }

    // Speed-adaptive steering smoothing: crisp turn-in for slow hairpins, composed at 220+ km/h
    const absV = Math.abs(this.vehicle.forwardSpeedMs);
    const speedNorm = Math.min(1, absV / 75);
    const steerRiseRate = THREE.MathUtils.lerp(16.0, 9.0, speedNorm);
    const inputFilterRate = Math.abs(steerInput) > 0.05 ? steerRiseRate : 18.0;
    this.smoothedSteerInput = this.menuCruise
      ? steerInput
      : THREE.MathUtils.damp(this.smoothedSteerInput, steerInput, inputFilterRate, dt);

    this.cmdScratch.steer = this.smoothedSteerInput;
    this.cmdScratch.throttle = throttle;
    this.cmdScratch.brake = brake;
    this.cmdScratch.handbrake = !this.menuCruise && input.handbrake;
    this.cmdScratch.ersDeploy = wantErs;
    this.cmdScratch.drsRequest = drsRequest;
    this.cmdScratch.pitRequest = Boolean(input.pitRequest);
    this.cmdScratch.boost = !this.menuCruise && Boolean(input.boost);

    this.throttleAmount = throttle;
    this.brakeAmount = brake;
    this.brakingVisual = brake > 0.1 || this.cmdScratch.handbrake;

    const variantSpec = getCarVariantSpec(this.carEra, this.carVariantId);
    const garage = loadGarageCondition(this.carEra);
    const upgrades = getCarUpgradeModifiers(this.carEra);
    const aeroHealth =
      (0.76 + 0.24 * (garage.frontAero / 100)) *
      (0.82 + 0.18 * (garage.rearWing / 100)) *
      (0.88 + 0.12 * (garage.chassis / 100));
    const powerHealth = 0.88 + 0.12 * (garage.powertrain / 100);
    const prevT = this.vehicle.progressT;
    const collision = stepVehicleDynamics(
      this.vehicle,
      this.cmdScratch,
      {
        track: this.track,
        spatialIndex: this.spatialIndex,
        weather: tuning.weather,
        setup: carSetup,
        stabilityAssist: tuning.stabilityAssist,
        tractionControl: tuning.tractionControl,
        absEnabled: tuning.absEnabled,
        trackRubberLevel: this.trackRubberPct / 100,
        flagState,
        raceStarted: canMove,
        leadGapM: this.trafficCtx.frontGapM,
        leadLateralDeltaM: this.trafficCtx.frontRelLatM,
        inDrsZone,
        drsEligible,
        pitSpeedLimitMs: (raceControl?.state.pitSpeedLimitKmh ?? 80) / 3.6,
        downforceBias: (variantSpec?.downforceBias ?? 1.0) * aeroHealth * upgrades.aeroDownforceMul,
        aeroDragScale: upgrades.aeroDragMul,
        powertrainScale: upgrades.powertrainMul,
        tireWearScale: upgrades.tireWearMul,
        speedBonusKmh: (variantSpec?.speedBonusKmh ?? 0) - (1 - powerHealth) * 28,
        mechanicalGripScale: 0.84 + 0.16 * (garage.tires / 100) * (0.92 + 0.08 * (garage.suspension / 100)),
        brakeForceScale: (0.78 + 0.22 * (garage.brakes / 100)) * upgrades.brakeTorqueMul,
        handlingTuning: this.handlingTuning,
        biome: getCircuitVenueProfile(this.track.circuit).biome,
      },
      dt
    );

    if (collision && collision.type === 'wall') {
      this.barrierImpactStrength = Math.max(
        this.barrierImpactStrength,
        Math.min(1, collision.impactSpeedMs / 32)
      );
    }

    // Surface rubber & drying line evolution
    if (trackEvolution) {
      trackEvolution.recordCarPass(
        this.vehicle.progressT,
        this.vehicle.lateralOffsetM,
        Math.abs(this.vehicle.forwardSpeedMs),
        this.slipAmount,
        dt
      );
      const surf = trackEvolution.sampleSurface(this.vehicle.progressT, this.vehicle.lateralOffsetM, {
        gripMultiplier: 1,
        rubberPct: 8,
        grooveBonusPct: 0.4,
        drynessPct: 100,
      });
      this.trackRubberPct = surf.rubberPct;
      this.grooveGripBonusPct = surf.grooveBonusPct;
      this.surfaceDrynessPct = surf.drynessPct;
    }

    // Track limits invalidation timer (used for TT / Quali clean lap tracking)
    if (this.vehicle.offTrack && Math.abs(this.vehicle.lateralOffsetM) > TRACK_HALF_WIDTH + 1.8) {
      this.offTrackTimer += dt;
      if (this.offTrackTimer > 0.45 && !this.timing.isOutLap && !this.menuCruise) {
        this.timing.lapInvalid = true;
      }
    } else {
      this.offTrackTimer = 0;
    }

    // Deterministic timing & ghost recording
    if (!this.raceFinished && canMove) {
      this.totalRaceMs = simTimeMs;
      const tickRes = advanceLapTiming(
        this.timing,
        simTimeMs,
        prevT,
        this.vehicle.progressT,
        this.vehicle.forwardSpeedMs,
        true
      );
      this.isOutLap = this.timing.isOutLap;
      this.lapNumber = this.timing.lapNumber;
      this.currentLapMs = this.timing.currentLapMs;
      this.lastLapMs = this.timing.lastLapMs;
      this.lapInvalid = this.timing.lapInvalid;
      for (let i = 0; i < 3; i++) {
        this.sectors[i] = { ...this.timing.sectors[i] };
      }

      if (tickRes.lapCompleted && tickRes.completedLapMs !== null) {
        const completedTrace =
          this.currentLapTrace.length >= 4 ? resampleLapTrace(this.currentLapTrace, 120) : null;
        if (completedTrace) {
          this.lastCompletedLapTrace = completedTrace;
          if (!this.sessionBestLapTrace) {
            this.sessionBestLapTrace = completedTrace;
          }
        }

        if (!this.menuCruise && !this.lapInvalid) {
          let recordDirty = false;
          const nextSectors: [number | null, number | null, number | null] = [
            ...this.lapRecord.bestSectorsMs,
          ] as [number | null, number | null, number | null];
          for (let i = 0; i < 3; i++) {
            const st = this.timing.bestSectorsMs[i];
            if (st !== null && (nextSectors[i] === null || st < nextSectors[i]!)) {
              nextSectors[i] = st;
              recordDirty = true;
            }
          }
          if (
            this.lapRecord.bestLapMs === null ||
            tickRes.completedLapMs < this.lapRecord.bestLapMs
          ) {
            this.lapRecord = {
              bestLapMs: tickRes.completedLapMs,
              bestSectorsMs: nextSectors,
              ghostFrames: [...this.currentGhostRecording],
              bestLapTrace: completedTrace ?? this.lapRecord.bestLapTrace ?? null,
            };
            if (completedTrace) {
              this.sessionBestLapTrace = completedTrace;
            }
            recordDirty = true;
          } else {
            if (!this.lapRecord.bestLapTrace && completedTrace) {
              this.lapRecord = { ...this.lapRecord, bestLapTrace: completedTrace };
              recordDirty = true;
            }
            if (recordDirty) {
              this.lapRecord = { ...this.lapRecord, bestSectorsMs: nextSectors };
            }
          }
          if (recordDirty) {
            saveLapRecord(this.track.circuit.id, this.lapRecord);
          }
        }

        this.completedLapTrigger++;
        this.currentGhostRecording = [];
        this.ghostRecordTimer = 0;
        this.currentLapTrace = [];
        this.lastTraceSampleT = -1;

        if (this.raceMode === 'grandprix' && this.lapNumber > this.totalLaps && !this.raceFinished) {
          this.raceFinished = true;
          this.vehicle.finished = true;
          this.raceFinishTimeMs = this.totalRaceMs;
          this.vehicle.finishTimeMs = this.totalRaceMs;
        }
      }

      if (!this.isOutLap && !this.raceFinished) {
        if (
          this.currentLapTrace.length === 0 ||
          this.vehicle.progressT - this.lastTraceSampleT >= 0.008
        ) {
          this.lastTraceSampleT = this.vehicle.progressT;
          this.currentLapTrace.push({
            tNorm: Number(this.vehicle.progressT.toFixed(4)),
            elapsedMs: Math.round(this.currentLapMs),
            speedKmh: Math.round(Math.abs(this.vehicle.forwardSpeedMs) * 3.6),
            throttle: Number(throttle.toFixed(2)),
            brake: Number(brake.toFixed(2)),
            gear: this.vehicle.gear,
            ersActive: this.vehicle.ersActive,
            drsOpen: this.vehicle.drsOpen,
          });
        }
      }

      if (!this.isOutLap && !this.menuCruise && !this.raceFinished) {
        this.ghostRecordTimer += dt;
        if (this.ghostRecordTimer >= 0.04) {
          this.ghostRecordTimer -= 0.04;
          const halfH = this.vehicle.heading * 0.5;
          this.currentGhostRecording.push({
            t: this.currentLapMs / 1000,
            x: this.vehicle.x,
            y: this.vehicle.y,
            z: this.vehicle.z,
            qx: 0,
            qy: Math.sin(halfH),
            qz: 0,
            qw: Math.cos(halfH),
            wheelSpin: this.wheelSpinAngle,
            steerAngle: this.steerAngle,
          });
        }
      }
    }

    const wheelRad = Math.max(0.28, getCarEraSpec(this.carEra).wheelRadiusRear);
    this.wheelSpinAngle += (this.vehicle.forwardSpeedMs / wheelRad) * dt;
    const speedKmh = Math.abs(this.vehicle.forwardSpeedMs) * 3.6;
    if (speedKmh > this.topSpeedKmh) this.topSpeedKmh = Math.round(speedKmh);

    const avgLatSlip =
      (Math.abs(this.vehicle.wheels[0].slipAngleRad) + Math.abs(this.vehicle.wheels[2].slipAngleRad)) *
      0.5;
    this.slipAmount = Math.min(1, avgLatSlip * 3.2 + (this.vehicle.offTrack && speedKmh > 40 ? 0.25 : 0));

    this.updateGhostPlayback();
  }

  /**
   * Backward-compatible adapter stepping at FIXED_DT.
   */
  public step(
    _rawDt: number,
    input: CarInputState,
    tuning: PhysicsTuning,
    canMove: boolean,
    trafficCtx?: TrafficWakeContext,
    trackEvolution?: TrackEvolutionField
  ): void {
    this.stepFixed(
      FIXED_DT,
      this.totalRaceMs + FIXED_DT * 1000,
      input,
      tuning,
      canMove,
      'GREEN',
      Math.abs(this.track?.samples[this.nearestIdx]?.curvature ?? 0) < 0.0024,
      true,
      undefined,
      trafficCtx,
      trackEvolution
    );
    this.syncVisualPose(1);
  }

  /**
   * Synchronizes Three.js visual pose & mirrored HUD properties using fixed-step interpolation alpha.
   */
  public syncVisualPose(alpha: number): void {
    if (!this.vehicle || !this.track) return;
    getInterpolatedPose(this.vehicle, alpha, _interpPose);
    this.position.set(_interpPose.x, _interpPose.y + 0.028, _interpPose.z);
    this.forward.set(Math.sin(_interpPose.heading), 0, Math.cos(_interpPose.heading)).normalize();

    const samples = this.track.samples;
    const n = samples.length;
    const fIdx = (((this.vehicle.s % this.track.totalLength) + this.track.totalLength) % this.track.totalLength) / this.track.totalLength * n;
    const i0 = Math.floor(fIdx) % n;
    const i1 = (i0 + 1) % n;
    const segT = fIdx - Math.floor(fIdx);
    const s0 = samples[i0];
    const s1 = samples[i1];
    _v2.copy(s0.normal).lerp(s1.normal, segT).normalize();
    _v1.crossVectors(_v2, this.forward).normalize();
    _alignedForward.crossVectors(_v1, _v2).normalize();
    _lookMat.makeBasis(_v1, _v2, _alignedForward);
    this.quaternion.setFromRotationMatrix(_lookMat);

    this.speedMs = this.vehicle.forwardSpeedMs;
    this.gear = this.vehicle.gear;
    this.rpmRatio = this.vehicle.rpmRatio;
    this.steerAngle = this.cmdScratch.steer * 0.34;
    this.bodyPitch = this.vehicle.pitch;
    this.bodyRoll = this.vehicle.roll;
    this.offTrack = this.vehicle.offTrack;
    this.onCurb = this.vehicle.onCurb;
    this.ersEnergy = this.vehicle.ersEnergy;
    this.ersActive = this.vehicle.ersActive;
    this.drsAvailable = this.vehicle.drsAvailable;
    this.drsOpen = this.vehicle.drsOpen;
    this.tireCompound = this.vehicle.tireCompound;
    this.tireWear = Math.round(this.vehicle.tireWear * 100);
    this.tireTempC = Math.round(this.vehicle.tireTempC);
    this.dirtyAirLossPct = this.vehicle.dirtyAirLossPct;
    this.slipstreamGainKmh = this.vehicle.slipstreamGainKmh;
    this.activeAeroMode = this.vehicle.activeAeroMode ?? 'Z';
    this.aquaplaningNorm = this.vehicle.aquaplaningNorm ?? 0;
    const fl = this.vehicle.wheels[0];
    const fr = this.vehicle.wheels[1];
    const rl = this.vehicle.wheels[2];
    const rr = this.vehicle.wheels[3];
    this.tireBands.frontAvg[0] = Math.round(((fl.innerTempC ?? fl.tempC) + (fr.innerTempC ?? fr.tempC)) * 0.5);
    this.tireBands.frontAvg[1] = Math.round(((fl.midTempC ?? fl.tempC) + (fr.midTempC ?? fr.tempC)) * 0.5);
    this.tireBands.frontAvg[2] = Math.round(((fl.outerTempC ?? fl.tempC) + (fr.outerTempC ?? fr.tempC)) * 0.5);
    this.tireBands.rearAvg[0] = Math.round(((rl.innerTempC ?? rl.tempC) + (rr.innerTempC ?? rr.tempC)) * 0.5);
    this.tireBands.rearAvg[1] = Math.round(((rl.midTempC ?? rl.tempC) + (rr.midTempC ?? rr.tempC)) * 0.5);
    this.tireBands.rearAvg[2] = Math.round(((rl.outerTempC ?? rl.tempC) + (rr.outerTempC ?? rr.tempC)) * 0.5);
    this.aeroBalancePct = this.vehicle.aeroBalancePct;
    this.floorStallActive = this.vehicle.floorStallFactor > 0.25;
    this.peakBrakeTempC = this.vehicle.peakBrakeTempC;
    this.normLoadVariance = this.vehicle.normLoadVariance;
    this.pitting = this.vehicle.pitting;
    this.pitTimerSec = this.vehicle.pitTimerSec;
    this.pitStopCount = this.vehicle.pitStopCount;
    this.pitLimiterActive = this.vehicle.pitLimiterActive;
    this.progressT = this.vehicle.progressT;
    this.lastLatOffsetM = this.vehicle.lateralOffsetM;
    this.totalDistanceMeters = this.vehicle.totalDistance;
  }

  public computeLiveDeltaMs(): number | null {
    if (!this.vehicle || this.isOutLap || this.currentLapMs <= 100) return null;
    const refTrace = this.lapRecord.bestLapTrace ?? this.sessionBestLapTrace;
    if (refTrace && refTrace.length >= 2) {
      const refMs = interpolateTraceElapsedMs(refTrace, this.vehicle.progressT);
      if (refMs !== null) {
        return Math.round(this.currentLapMs - refMs);
      }
    }
    const bestLapMs = this.lapRecord.bestLapMs;
    if (bestLapMs !== null) {
      return Math.round(this.currentLapMs - bestLapMs * this.vehicle.progressT);
    }
    return null;
  }

  public updateGhostPlayback(): void {
    const frames = this.lapRecord.ghostFrames;
    if (!this.ghostEnabled || this.isOutLap || !frames || frames.length < 2) {
      this.ghostVisible = false;
      this.ghostProgressT = null;
      return;
    }

    const elapsedSec = this.currentLapMs / 1000;
    if (elapsedSec > frames[frames.length - 1].t) {
      this.ghostVisible = false;
      this.ghostProgressT = null;
      return;
    }

    this.ghostVisible = true;
    let lo = 0;
    let hi = frames.length - 1;
    while (lo + 1 < hi) {
      const mid = (lo + hi) >> 1;
      if (frames[mid].t <= elapsedSec) lo = mid;
      else hi = mid;
    }

    const a = frames[lo];
    const b = frames[hi];
    const span = Math.max(0.0001, b.t - a.t);
    const alpha = THREE.MathUtils.clamp((elapsedSec - a.t) / span, 0, 1);

    this.ghostPosition.set(
      THREE.MathUtils.lerp(a.x, b.x, alpha),
      THREE.MathUtils.lerp(a.y, b.y, alpha),
      THREE.MathUtils.lerp(a.z, b.z, alpha)
    );
    _targetQuat.set(a.qx, a.qy, a.qz, a.qw);
    this.ghostQuaternion.set(b.qx, b.qy, b.qz, b.qw);
    _targetQuat.slerp(this.ghostQuaternion, alpha);
    this.ghostQuaternion.copy(_targetQuat);
    this.ghostWheelSpin = THREE.MathUtils.lerp(a.wheelSpin, b.wheelSpin, alpha);
    this.ghostSteerAngle = THREE.MathUtils.lerp(a.steerAngle, b.steerAngle, alpha);

    if (this.lapRecord.bestLapMs) {
      this.ghostProgressT = THREE.MathUtils.clamp(this.currentLapMs / this.lapRecord.bestLapMs, 0, 1);
    }
  }
}
