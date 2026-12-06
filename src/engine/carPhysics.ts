import * as THREE from 'three';
import { getCarEraSpec, getCarVariantSpec } from '../data/cars';
import { advanceLapTiming, createInitialTimingState, LapTimingState } from '../domain/timing';
import { getEraRuleset } from '../domain/rulesets';
import { DriverControlCommand, VehicleAuthoritativeState } from '../domain/vehicleState';
import { loadLapRecord, saveLapRecord } from '../services/lapStorage';
import { DEFAULT_AI_TUNING, DEFAULT_CAR_SETUP } from '../services/settingsStorage';
import { FIXED_DT } from '../simulation/SimulationClock';
import { RaceControl } from '../simulation/RaceControl';
import { createVehicleState, getInterpolatedPose, stepVehicleDynamics } from '../simulation/VehicleModel';
import { TrackSpatialIndex } from '../track/TrackSpatialIndex';
import {
  AiTuningCapabilities,
  AssistLevel,
  CarEraId,
  CarTuningSetup,
  GameMode,
  GhostFrame,
  LapRecord,
  RaceFlagState,
  SectorDeltaColor,
  SectorState,
  SteeringSensitivity,
  TireCompound,
  TrackData,
  TrackSample,
  WeatherMode,
} from '../types/racing';
import {
  DriverCoachSystem,
  SharedControlInput,
  SharedControlOutput,
} from './ai/driverCoach';
import {
  DriverObservationState,
  evaluateHeuristicDriverPolicy,
  HeuristicPolicyAction,
} from './ai/heuristicDriverPolicy';
import { TrackEvolutionField } from './ai/trackEvolution';
import { TRACK_HALF_WIDTH } from './trackMeshBuilder';

export interface CarInputState {
  throttle: number; // 0..1
  brake: number; // 0..1
  steer: number; // -1 (right) .. +1 (left)
  handbrake: boolean;
  ersBoost: boolean;
  drsToggle: boolean;
  pitRequest?: boolean;
}

export interface PhysicsTuning {
  deadzone: number;
  linearity: number;
  autoThrottle: boolean;
  stabilityAssist: AssistLevel;
  brakingAssist: boolean;
  copilotAssist: boolean;
  weather: WeatherMode;
  carSetup?: CarTuningSetup;
  aiTuning?: AiTuningCapabilities;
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

const _policyState: DriverObservationState = {
  speedNorm: 0,
  lateralNorm: 0,
  headingErrRad: 0,
  curv15: 0,
  curv35: 0,
  curv65: 0,
  curv110: 0,
  curv160: 0,
  grade: 0,
  tireWearNorm: 1,
  ersNorm: 1,
  frontGapNorm: 1,
  frontRelLatNorm: 0,
  frontClosingNorm: 0,
  rearGapNorm: 1,
  leftClearNorm: 1,
  rightClearNorm: 1,
  drsAvailable: 0,
};
const _policyAction: HeuristicPolicyAction = {
  targetLateralM: 0,
  steerCmd: 0,
  throttle: 0,
  brake: 0,
  ersDeploy: false,
};
const _sharedIn: SharedControlInput = {
  playerThrottle: 0,
  playerBrake: 0,
  playerSteer: 0,
  aiThrottle: 0,
  aiBrake: 0,
  aiSteer: 0,
  speedMs: 0,
  slipAmount: 0,
  offTrack: false,
  latOffsetM: 0,
  headingErrRad: 0,
};
const _sharedOut: SharedControlOutput = {
  throttle: 0,
  brake: 0,
  steer: 0,
  interventionPct: 0,
};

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
  public aeroBalancePct = 41.5;
  public floorStallActive = false;
  public peakBrakeTempC = 260;
  public normLoadVariance = 0;
  public trackRubberPct = 8;
  public grooveGripBonusPct = 0.4;
  public surfaceDrynessPct = 100;
  public copilotInterventionPct = 0;
  public aiInferenceMs = 0;
  public lastLatOffsetM = 0;
  public pitting = false;
  public pitTimerSec = 0;
  public pitStopCount = 0;
  public pitLimiterActive = false;
  public topSpeedKmh = 0;
  public canPitHere = false;
  public completedLapTrigger = 0;
  public completedLapWasAi = false;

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
  public autopilot = true;
  public ghostEnabled = true;

  public ghostPosition = new THREE.Vector3();
  public ghostQuaternion = new THREE.Quaternion();
  public ghostWheelSpin = 0;
  public ghostSteerAngle = 0;
  public ghostProgressT: number | null = null;
  public ghostVisible = false;

  private track: TrackData | null = null;
  private spatialIndex: TrackSpatialIndex | null = null;
  private drsManualOpen = false;
  private lastDrsToggle = false;
  private usedAutopilotThisLap = false;
  private offTrackTimer = 0;
  private smoothedSteerInput = 0;
  private currentGhostRecording: GhostFrame[] = [];
  private ghostRecordTimer = 0;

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
    startInAutopilot: boolean,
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
    this.lapRecord = loadLapRecord(track.circuit.id);
    this.autopilot = startInAutopilot;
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

    if (this.autopilot) {
      this.vehicle.forwardSpeedMs = 38;
      this.vehicle.vx = Math.sin(this.vehicle.heading) * 38;
      this.vehicle.vz = Math.cos(this.vehicle.heading) * 38;
      this.vehicle.gear = 3;
    }

    const standingStart = this.raceMode === 'grandprix' && !this.autopilot;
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
    this.completedLapWasAi = false;
    this.usedAutopilotThisLap = this.autopilot;
    this.currentGhostRecording = [];
    this.ghostRecordTimer = 0;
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
    trackEvolution?: TrackEvolutionField,
    driverCoach?: DriverCoachSystem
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
    this.canPitHere =
      (distFromSf < 95 || this.vehicle.inPitLane) && Math.abs(this.vehicle.forwardSpeedMs) * 3.6 < 145;

    if (!canMove) {
      // Allow clutch/engine revving before lights out, only launching if jump-start threshold tripped
      const revTarget = 0.22 + input.throttle * 0.68;
      this.rpmRatio += (revTarget - this.rpmRatio) * Math.min(1, dt * 12);
      this.gear = 1;
      if (this.autopilot || input.throttle < 0.88) {
        return;
      }
    }

    const aiTuning = tuning.aiTuning ?? DEFAULT_AI_TUNING;
    const carSetup = tuning.carSetup ?? DEFAULT_CAR_SETUP;
    const tInfStart = typeof performance !== 'undefined' ? performance.now() : 0;

    // Evaluate heuristic driver policy for autopilot / braking assist / adaptive co-pilot
    const segLen = this.track.totalLength / n;
    const idx15 = (sampleIdx + Math.max(1, Math.round(15 / segLen))) % n;
    const idx35 = (sampleIdx + Math.max(2, Math.round(35 / segLen))) % n;
    const idx65 = (sampleIdx + Math.max(3, Math.round(65 / segLen))) % n;
    const idx110 = (sampleIdx + Math.max(4, Math.round(110 / segLen))) % n;
    const idx160 = (sampleIdx + Math.max(6, Math.round(160 / segLen))) % n;
    const lookMeters = 18 + Math.abs(this.vehicle.forwardSpeedMs) * 0.34;
    const targetSample = samples[(sampleIdx + Math.max(3, Math.round(lookMeters / segLen))) % n];

    const rules = getEraRuleset(this.carEra);
    _policyState.speedNorm = Math.min(1.1, Math.abs(this.vehicle.forwardSpeedMs) / 95);
    _policyState.lateralNorm = Math.max(-1.3, Math.min(1.3, this.vehicle.lateralOffsetM / TRACK_HALF_WIDTH));
    _policyState.curv15 = samples[idx15].curvature;
    _policyState.curv35 = samples[idx35].curvature;
    _policyState.curv65 = samples[idx65].curvature;
    _policyState.curv110 = samples[idx110].curvature;
    _policyState.curv160 = samples[idx160].curvature;
    _policyState.grade = sample.grade;
    _policyState.tireWearNorm = this.vehicle.tireWear;
    _policyState.ersNorm = rules.ersMaxCapacity > 0 ? this.vehicle.ersEnergy / rules.ersMaxCapacity : 0;
    _policyState.frontGapNorm = Number.isFinite(this.trafficCtx.frontGapM)
      ? Math.min(1, this.trafficCtx.frontGapM / 50)
      : 1;
    _policyState.frontRelLatNorm = Math.max(-1, Math.min(1, this.trafficCtx.frontRelLatM / TRACK_HALF_WIDTH));
    _policyState.frontClosingNorm = Math.max(-1, Math.min(1, this.trafficCtx.frontClosingMs / 30));
    _policyState.rearGapNorm = Number.isFinite(this.trafficCtx.rearGapM)
      ? Math.min(1, this.trafficCtx.rearGapM / 40)
      : 1;
    _policyState.leftClearNorm = this.trafficCtx.leftClearNorm;
    _policyState.rightClearNorm = this.trafficCtx.rightClearNorm;
    _policyState.drsAvailable = this.vehicle.drsAvailable ? 1 : 0;

    evaluateHeuristicDriverPolicy(_policyState, _policyAction, aiTuning);
    _v1
      .copy(targetSample.position)
      .addScaledVector(targetSample.right, _policyAction.targetLateralM);
    const desiredHeading = Math.atan2(_v1.x - this.vehicle.x, _v1.z - this.vehicle.z);
    let angleErr = desiredHeading - this.vehicle.heading;
    while (angleErr > Math.PI) angleErr -= Math.PI * 2;
    while (angleErr < -Math.PI) angleErr += Math.PI * 2;
    _policyAction.steerCmd = Math.max(-1, Math.min(1, angleErr * 2.6));

    let throttle = 0;
    let brake = 0;
    let steerInput = 0;
    let wantErs = false;
    let drsRequest = false;
    this.copilotInterventionPct = 0;

    if (this.autopilot) {
      this.usedAutopilotThisLap = true;
      throttle = _policyAction.throttle;
      brake = _policyAction.brake;
      steerInput = _policyAction.steerCmd;
      wantErs = _policyAction.ersDeploy;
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

      if (tuning.brakingAssist && _policyAction.brake > 0.35 && this.vehicle.forwardSpeedMs > 28) {
        throttle = Math.min(throttle, _policyAction.throttle);
        brake = Math.max(brake, _policyAction.brake * 0.85);
      }

      if (tuning.copilotAssist && driverCoach) {
        const trackHeading = Math.atan2(sample.tangent.x, sample.tangent.z);
        let hErr = trackHeading - this.vehicle.heading;
        while (hErr > Math.PI) hErr -= Math.PI * 2;
        while (hErr < -Math.PI) hErr += Math.PI * 2;

        _sharedIn.playerThrottle = throttle;
        _sharedIn.playerBrake = brake;
        _sharedIn.playerSteer = steerInput;
        _sharedIn.aiThrottle = _policyAction.throttle;
        _sharedIn.aiBrake = _policyAction.brake;
        _sharedIn.aiSteer = _policyAction.steerCmd;
        _sharedIn.speedMs = this.vehicle.forwardSpeedMs;
        _sharedIn.slipAmount = this.slipAmount;
        _sharedIn.offTrack = this.vehicle.offTrack;
        _sharedIn.latOffsetM = this.vehicle.lateralOffsetM;
        _sharedIn.headingErrRad = hErr;

        driverCoach.computeSharedControlBlend(_sharedIn, _sharedOut);
        throttle = _sharedOut.throttle;
        brake = _sharedOut.brake;
        steerInput = _sharedOut.steer;
        this.copilotInterventionPct = _sharedOut.interventionPct;
      }
    }

    // Speed-adaptive steering smoothing: crisp turn-in for slow hairpins, composed at 220+ km/h
    const absV = Math.abs(this.vehicle.forwardSpeedMs);
    const speedNorm = Math.min(1, absV / 75);
    const steerRiseRate = THREE.MathUtils.lerp(16.0, 9.0, speedNorm);
    const inputFilterRate = Math.abs(steerInput) > 0.05 ? steerRiseRate : 18.0;
    this.smoothedSteerInput = this.autopilot
      ? steerInput
      : THREE.MathUtils.damp(this.smoothedSteerInput, steerInput, inputFilterRate, dt);

    this.cmdScratch.steer = this.smoothedSteerInput;
    this.cmdScratch.throttle = throttle;
    this.cmdScratch.brake = brake;
    this.cmdScratch.handbrake = !this.autopilot && input.handbrake;
    this.cmdScratch.ersDeploy = wantErs;
    this.cmdScratch.drsRequest = drsRequest;
    this.cmdScratch.pitRequest = Boolean(input.pitRequest);

    this.throttleAmount = throttle;
    this.brakingVisual = brake > 0.1 || this.cmdScratch.handbrake;

    const variantSpec = getCarVariantSpec(this.carEra, this.carVariantId);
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
        trackRubberLevel: this.trackRubberPct / 100,
        flagState,
        raceStarted: canMove,
        leadGapM: this.trafficCtx.frontGapM,
        leadLateralDeltaM: this.trafficCtx.frontRelLatM,
        inDrsZone,
        drsEligible,
        pitSpeedLimitMs: (raceControl?.state.pitSpeedLimitKmh ?? 80) / 3.6,
        downforceBias: variantSpec?.downforceBias ?? 1.0,
        speedBonusKmh: variantSpec?.speedBonusKmh ?? 0,
      },
      dt
    );

    if (collision && collision.type === 'wall') {
      this.barrierImpactStrength = Math.max(
        this.barrierImpactStrength,
        Math.min(1, collision.impactSpeedMs / 32)
      );
    }

    if (typeof performance !== 'undefined') {
      this.aiInferenceMs = Math.round((performance.now() - tInfStart) * 1000) / 1000;
    }

    // Surface evolution & driver coach telemetry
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

    if (driverCoach && !this.autopilot) {
      driverCoach.analyzeTelemetry(
        this.track,
        sampleIdx,
        sample,
        this.vehicle.forwardSpeedMs,
        this.vehicle.lateralOffsetM,
        throttle,
        brake,
        this.slipAmount,
        this.vehicle.offTrack,
        dt
      );
    }

    // Track limits invalidation timer (used for TT / Quali clean lap tracking)
    if (this.vehicle.offTrack && Math.abs(this.vehicle.lateralOffsetM) > TRACK_HALF_WIDTH + 1.8) {
      this.offTrackTimer += dt;
      if (this.offTrackTimer > 0.45 && !this.timing.isOutLap && !this.autopilot) {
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
        if (!this.usedAutopilotThisLap && !this.lapInvalid) {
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
            };
            recordDirty = true;
          } else if (recordDirty) {
            this.lapRecord = { ...this.lapRecord, bestSectorsMs: nextSectors };
          }
          if (recordDirty) {
            saveLapRecord(this.track.circuit.id, this.lapRecord);
          }
        }

        this.completedLapWasAi = this.usedAutopilotThisLap;
        this.completedLapTrigger++;
        this.usedAutopilotThisLap = this.autopilot;
        this.currentGhostRecording = [];
        this.ghostRecordTimer = 0;

        if (this.raceMode === 'grandprix' && this.lapNumber > this.totalLaps && !this.raceFinished) {
          this.raceFinished = true;
          this.vehicle.finished = true;
          this.raceFinishTimeMs = this.totalRaceMs;
          this.vehicle.finishTimeMs = this.totalRaceMs;
        } else if (this.raceMode === 'qualifying' && this.lapNumber > 1 && !this.raceFinished) {
          this.raceFinished = true;
          this.vehicle.finished = true;
          this.raceFinishTimeMs = tickRes.completedLapMs;
          this.vehicle.finishTimeMs = tickRes.completedLapMs;
        }
      }

      if (!this.isOutLap && !this.usedAutopilotThisLap && !this.raceFinished) {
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
    trackEvolution?: TrackEvolutionField,
    driverCoach?: DriverCoachSystem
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
      trackEvolution,
      driverCoach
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

  private updateGhostPlayback(): void {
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
