import * as THREE from 'three';
import { getEraRuleset } from '../../domain/rulesets';
import { computeTheoreticalBestMs } from '../../domain/timing';
import { VehicleAuthoritativeState } from '../../domain/vehicleState';
import { recordSessionWear } from '../../persistence/garageStore';
import { DEFAULT_RACE_CONFIG, DEFAULT_SETTINGS } from '../../persistence/settingsStore';
import { CameraRig } from '../../rendering/CameraRig';
import { CollisionEvent, resolveVehicleCollisions } from '../../simulation/CollisionWorld';
import { getAssistPresetSpec } from '../../simulation/HandlingTuning';
import { RaceControl } from '../../simulation/RaceControl';
import { RaceDirector } from '../../simulation/RaceDirector';
import { ReplayRecorder } from '../../simulation/ReplayRecorder';
import { SimulationClock } from '../../simulation/SimulationClock';
import { TrackEvolutionField } from '../../simulation/TrackEvolution';
import { TrackSpatialIndex } from '../../track/TrackSpatialIndex';
import { normalizeWeatherMode, resolveDynamicWeatherAtProgress, resolveWeatherProfile } from '../../domain/weather';
import {
  DriverStanding,
  GamePhase,
  GameSettings,
  HudTelemetry,
  LiveryOption,
  RaceConfig,
  RaceResultsSummary,
  TireCompound,
  TrackData,
  WeatherMode,
} from '../../types/racing';
import { CarInputState, F1PhysicsController, TrafficWakeContext } from '../carPhysics';
import { PerfStatsSampler } from '../perfStats';
import { RivalFieldManager } from '../rivalField';
import { AudioService } from './AudioService';
import { InputService } from './InputService';
import { SceneService } from './SceneService';

const FLASHBACK_RING_SIZE = 24;
const FLASHBACK_CAPTURE_INTERVAL_MS = 500;

export interface FlashbackSnapshot {
  simTimeMs: number;
  stepCount: number;
  effectiveWeather: WeatherMode;
  lastHandledLapTrigger: number;
  prevPlayerPos: number;
  overtakesCount: number;
  battleSustainedSec: number;
  activeBattleRival: { name: string; gapSeconds: number } | null;
  lastSpotterSimMs: number;
  lastSpokenRadioId: number;
  physics: ReturnType<F1PhysicsController['getFlashbackSnapshot']>;
  raceControl: ReturnType<RaceControl['getFlashbackSnapshot']>;
  raceDirector: ReturnType<RaceDirector['getFlashbackSnapshot']>;
  rivals: ReturnType<RivalFieldManager['getFlashbackSnapshot']>;
}

export class RaceSession {
  public readonly clock = new SimulationClock();
  public readonly raceControl = new RaceControl(DEFAULT_RACE_CONFIG);
  public readonly raceDirector = new RaceDirector();
  public readonly replayRecorder = new ReplayRecorder('it-1922', 2026);
  public readonly physics = new F1PhysicsController();
  public readonly trackEvolution = new TrackEvolutionField();

  public qualifiedGridSlot = 0;
  public qualifyingOrderIds: readonly string[] = [];
  public sessionWearRecorded = false;
  public resultsTriggered = false;
  public lapEventSeq = 0;
  public lapEventKind: 'start' | 'lap' | 'final' | 'finish' | null = null;
  public lapEventTitle: string | null = null;
  public lapEventSub: string | null = null;
  public lastHandledLapTrigger = 0;
  public prevPlayerPos = 1;
  public overtakesCount = 0;
  private battleSustainedSec = 0;
  private activeBattleRival: { name: string; gapSeconds: number } | null = null;
  private lastSpotterSimMs = -5000;
  private lastSpokenRadioId = -1;
  public effectiveWeather: WeatherMode = 'Dry';
  public nextPitCompound: TireCompound = 'Medium';
  public dailyChallengeActive = false;
  private readonly flashbackRing: (FlashbackSnapshot | null)[] = new Array(FLASHBACK_RING_SIZE).fill(null);
  private flashbackHead = 0;
  private lastFlashbackCaptureSimMs = -FLASHBACK_CAPTURE_INTERVAL_MS;

  private trafficWake: TrafficWakeContext = {
    frontGapM: Infinity,
    frontRelLatM: 0,
    frontClosingMs: 0,
    rearGapM: Infinity,
    leftClearNorm: 1,
    rightClearNorm: 1,
  };
  private collisionEventsScratch: CollisionEvent[] = [];
  private cachedStandings: DriverStanding[] = [];
  private cachedPlayerPosition = 1;
  private cachedLiveTelemetry: HudTelemetry['liveTelemetry'] = {
    tireTempC: 85,
    tirePeakWindowPct: 100,
    dirtyAirLossPct: 0,
    slipstreamGainKmh: 0,
    trackRubberPct: 0,
    grooveGripBonusPct: 0,
    surfaceDrynessPct: 100,
  };
  private cachedSectors: HudTelemetry['sectors'] = [
    { timeMs: null, delta: 'neutral' },
    { timeMs: null, delta: 'neutral' },
    { timeMs: null, delta: 'neutral' },
  ];
  private stepOptionsScratch = {
    deadzone: DEFAULT_SETTINGS.steeringDeadzone,
    linearity: DEFAULT_SETTINGS.steeringLinearity,
    autoThrottle: DEFAULT_SETTINGS.autoThrottle,
    stabilityAssist: DEFAULT_SETTINGS.stabilityAssist,
    tractionControl: DEFAULT_SETTINGS.tractionControl ?? 'Low',
    absEnabled: DEFAULT_SETTINGS.absEnabled ?? true,
    brakingAssist: DEFAULT_SETTINGS.brakingAssist,
    weather: DEFAULT_RACE_CONFIG.weather,
    carSetup: DEFAULT_SETTINGS.carSetup,
  };

  public triggerLapEvent(
    kind: 'start' | 'lap' | 'final' | 'finish',
    title: string,
    sub: string | null
  ): void {
    this.lapEventSeq++;
    this.lapEventKind = kind;
    this.lapEventTitle = title;
    this.lapEventSub = sub;
  }

  public setupSession(params: {
    track: TrackData;
    spatialIndex: TrackSpatialIndex;
    raceConfig: RaceConfig;
    sceneService: SceneService;
    audioService: AudioService;
    cameraRig: CameraRig;
    inMenuAttract: boolean;
    inHomeShowroom: boolean;
  }): void {
    const {
      track,
      spatialIndex,
      raceConfig,
      sceneService,
      audioService,
      cameraRig,
      inMenuAttract,
      inHomeShowroom,
    } = params;

    const sessionSeed = raceConfig.seed ?? 2026;
    const initialWeather =
      raceConfig.weather === 'Dynamic'
        ? resolveDynamicWeatherAtProgress(sessionSeed, 0)
        : normalizeWeatherMode(raceConfig.weather);
    this.effectiveWeather = initialWeather;
    this.nextPitCompound = raceConfig.tireCompound === 'Soft' ? 'Medium' : raceConfig.tireCompound;

    this.clock.reset(0);
    this.raceControl.reset(inMenuAttract || inHomeShowroom ? 'timetrial' : raceConfig.mode, sessionSeed);
    this.raceDirector.reset(sessionSeed, initialWeather);
    this.replayRecorder.reset(track.circuit.id, sessionSeed);
    this.battleSustainedSec = 0;
    this.activeBattleRival = null;
    this.lastSpotterSimMs = -5000;
    this.lastSpokenRadioId = -1;
    this.flashbackRing.fill(null);
    this.flashbackHead = 0;
    this.lastFlashbackCaptureSimMs = -FLASHBACK_CAPTURE_INTERVAL_MS;

    this.physics.carEra = raceConfig.carEra;
    this.physics.carVariantId = raceConfig.carVariantId;
    const assistSpec = getAssistPresetSpec(raceConfig.assistPreset);
    this.physics.handlingTuning = { ...assistSpec.tuning };
    this.physics.attachTrack(
      track,
      inMenuAttract,
      raceConfig.mode,
      raceConfig.totalLaps,
      raceConfig.tireCompound,
      spatialIndex
    );
    this.trackEvolution.reset(initialWeather);
    sceneService.playerCar.setTireCompound(raceConfig.tireCompound);
    if (raceConfig.weather === 'Dynamic') {
      sceneService.applyWeather(initialWeather, raceConfig.timePreset ?? 'Day');
    }

    const showRivals = !inHomeShowroom && (raceConfig.mode === 'grandprix' || inMenuAttract);
    sceneService.rivalField.setVisible(showRivals);
    if (showRivals) {
      const slot = inMenuAttract ? 0 : this.qualifiedGridSlot;
      sceneService.rivalField.setupGrid(
        track,
        raceConfig.difficulty,
        raceConfig.totalLaps,
        slot,
        spatialIndex,
        sessionSeed,
        initialWeather,
        inMenuAttract ? undefined : this.qualifyingOrderIds
      );
      if (!inMenuAttract) {
        this.physics.resetToGrid(slot * 7.5);
      }
    }

    this.resultsTriggered = false;
    this.sessionWearRecorded = false;
    this.lastHandledLapTrigger = 0;
    this.prevPlayerPos = this.qualifiedGridSlot + 1;
    this.overtakesCount = 0;

    if (!inMenuAttract && !inHomeShowroom && raceConfig.mode === 'grandprix') {
      sceneService.trackHandle?.setStartLights(1);
      audioService.playStartLightBeep(false);
      this.lapEventKind = null;
      this.lapEventTitle = null;
      this.lapEventSub = null;
    } else {
      sceneService.trackHandle?.setStartLights(0);
      if (!inMenuAttract && !inHomeShowroom) {
        this.triggerLapEvent(
          'start',
          raceConfig.mode === 'free' ? 'FREE MODE START' : 'SESSION START',
          `${track.circuit.name} · Green Flag`
        );
      } else {
        this.lapEventKind = null;
        this.lapEventTitle = null;
        this.lapEventSub = null;
      }
    }

    cameraRig.reset();
    sceneService.skidmarks.clear();
  }

  private captureFlashbackSnapshot(simTimeMs: number, stepCount: number, sceneService: SceneService): void {
    this.lastFlashbackCaptureSimMs = simTimeMs;
    this.flashbackRing[this.flashbackHead] = {
      simTimeMs,
      stepCount,
      effectiveWeather: this.effectiveWeather,
      lastHandledLapTrigger: this.lastHandledLapTrigger,
      prevPlayerPos: this.prevPlayerPos,
      overtakesCount: this.overtakesCount,
      battleSustainedSec: this.battleSustainedSec,
      activeBattleRival: this.activeBattleRival ? { ...this.activeBattleRival } : null,
      lastSpotterSimMs: this.lastSpotterSimMs,
      lastSpokenRadioId: this.lastSpokenRadioId,
      physics: this.physics.getFlashbackSnapshot(),
      raceControl: this.raceControl.getFlashbackSnapshot(),
      raceDirector: this.raceDirector.getFlashbackSnapshot(),
      rivals: sceneService.rivalField.getFlashbackSnapshot(),
    };
    this.flashbackHead = (this.flashbackHead + 1) % FLASHBACK_RING_SIZE;
  }

  private findFlashbackSnapshot(targetBackMs: number, minRewindMs = 900): FlashbackSnapshot | null {
    const nowMs = this.clock.getSimTimeMs();
    const desiredSimMs = Math.max(0, nowMs - targetBackMs);
    let best: FlashbackSnapshot | null = null;
    let bestDist = Infinity;
    for (let i = 0; i < FLASHBACK_RING_SIZE; i++) {
      const slot = this.flashbackRing[i];
      if (!slot) continue;
      if (nowMs - slot.simTimeMs < minRewindMs) continue;
      const dist = Math.abs(slot.simTimeMs - desiredSimMs);
      if (dist < bestDist) {
        bestDist = dist;
        best = slot;
      }
    }
    return best;
  }

  public isFlashbackAvailable(phase: GamePhase): boolean {
    return (
      phase === 'racing' &&
      !this.dailyChallengeActive &&
      this.raceControl.state.raceStarted &&
      !this.physics.raceFinished &&
      this.findFlashbackSnapshot(4000, 900) !== null
    );
  }

  public triggerFlashback(params: {
    secondsBack?: number;
    phase: GamePhase;
    raceConfig: RaceConfig;
    sceneService: SceneService;
    cameraRig: CameraRig;
  }): boolean {
    const { secondsBack = 4, phase, raceConfig, sceneService, cameraRig } = params;
    if (phase !== 'racing' || this.dailyChallengeActive || !this.raceControl.state.raceStarted || this.physics.raceFinished) {
      return false;
    }
    const targetBackMs = Math.max(1000, secondsBack * 1000);
    const snap = this.findFlashbackSnapshot(targetBackMs, 900);
    if (!snap) return false;

    const rewoundSec = Math.max(0.5, (this.clock.getSimTimeMs() - snap.simTimeMs) / 1000);

    // Discard snapshots newer than the restored point so repeated flashbacks step further back cleanly
    for (let i = 0; i < FLASHBACK_RING_SIZE; i++) {
      const slot = this.flashbackRing[i];
      if (slot && slot.simTimeMs > snap.simTimeMs) {
        this.flashbackRing[i] = null;
      }
    }
    this.lastFlashbackCaptureSimMs = snap.simTimeMs;

    this.clock.rewindTo(snap.stepCount, snap.simTimeMs);
    this.raceControl.restoreFlashbackSnapshot(snap.raceControl);
    this.raceDirector.restoreFlashbackSnapshot(snap.raceDirector);
    const invalidateLap = raceConfig.mode === 'timetrial';
    this.physics.restoreFlashbackSnapshot(snap.physics, invalidateLap);
    sceneService.rivalField.restoreFlashbackSnapshot(snap.rivals);
    this.replayRecorder.truncateAfter(snap.simTimeMs);

    this.lastHandledLapTrigger = snap.lastHandledLapTrigger;
    this.prevPlayerPos = snap.prevPlayerPos;
    this.overtakesCount = snap.overtakesCount;
    this.battleSustainedSec = snap.battleSustainedSec;
    this.activeBattleRival = snap.activeBattleRival ? { ...snap.activeBattleRival } : null;
    this.lastSpotterSimMs = snap.lastSpotterSimMs;
    this.lastSpokenRadioId = snap.lastSpokenRadioId;
    this.resultsTriggered = false;

    if (snap.effectiveWeather !== this.effectiveWeather) {
      this.effectiveWeather = snap.effectiveWeather;
      this.trackEvolution.setWeather(snap.effectiveWeather);
      sceneService.applyWeather(snap.effectiveWeather, raceConfig.timePreset ?? 'Day');
    }

    sceneService.playerCar.setTireCompound(this.physics.tireCompound);
    sceneService.rivalField.syncVisuals(
      1,
      sceneService.skyRig.nightFactor,
      resolveWeatherProfile(this.effectiveWeather).isWet
    );
    sceneService.skidmarks.clear();
    cameraRig.reset();

    this.triggerLapEvent(
      'lap',
      'FLASHBACK REWIND',
      `-${rewoundSec.toFixed(1)}s${invalidateLap ? ' · Time Trial Lap Invalidated' : ''}`
    );
    return true;
  }

  public recordGarageWearFromSession(phase: GamePhase, raceConfig: RaceConfig): void {
    if (this.sessionWearRecorded) return;
    if (phase !== 'racing' || this.physics.totalDistanceMeters < 150) return;
    this.sessionWearRecorded = true;
    recordSessionWear(raceConfig.carEra, {
      damagePct: this.physics.vehicle?.damage.totalDamagePct ?? 0,
      remainingTireWearPct: this.physics.tireWear,
      peakBrakeTempC: this.physics.peakBrakeTempC,
      distanceKm: this.physics.totalDistanceMeters / 1000,
    });
  }

  public advanceFrame(params: {
    dt: number;
    phase: GamePhase;
    track: TrackData;
    raceConfig: RaceConfig;
    settings: GameSettings;
    sampledInput: CarInputState;
    sceneService: SceneService;
    audioService: AudioService;
    inputService: InputService;
    cameraRig: CameraRig;
    onStartLightsTick: () => void;
  }): { stepsExecuted: number; alpha: number } {
    const {
      dt,
      phase,
      track,
      raceConfig,
      settings,
      sampledInput,
      sceneService,
      audioService,
      inputService,
      cameraRig,
      onStartLightsTick,
    } = params;

    let nextWeather: WeatherMode;
    if (raceConfig.weather === 'Dynamic') {
      const progress01 =
        phase === 'racing' && this.raceControl.state.raceStarted
          ? THREE.MathUtils.clamp(
              (Math.max(0, this.physics.lapNumber - 1) + this.physics.progressT) /
                Math.max(1, raceConfig.totalLaps),
              0,
              1
            )
          : 0;
      nextWeather = resolveDynamicWeatherAtProgress(raceConfig.seed ?? 2026, progress01);
    } else {
      nextWeather = normalizeWeatherMode(raceConfig.weather);
    }

    if (nextWeather !== this.effectiveWeather) {
      this.effectiveWeather = nextWeather;
      this.trackEvolution.setWeather(nextWeather);
      sceneService.applyWeather(nextWeather, raceConfig.timePreset ?? 'Day');
    }

    this.stepOptionsScratch.deadzone = settings.steeringDeadzone;
    this.stepOptionsScratch.linearity = settings.steeringLinearity;
    this.stepOptionsScratch.autoThrottle = settings.autoThrottle;
    this.stepOptionsScratch.stabilityAssist = raceConfig.assistPreset
      ? getAssistPresetSpec(raceConfig.assistPreset).stabilityAssist
      : settings.stabilityAssist;
    this.stepOptionsScratch.tractionControl =
      settings.tractionControl ?? this.stepOptionsScratch.stabilityAssist;
    this.stepOptionsScratch.absEnabled = settings.absEnabled ?? true;
    this.stepOptionsScratch.brakingAssist = settings.brakingAssist;
    this.stepOptionsScratch.weather = this.effectiveWeather;
    this.stepOptionsScratch.carSetup = settings.carSetup;
    this.physics.ghostEnabled = settings.ghostEnabled ?? true;

    const simStats = this.clock.advance(dt, (fixedDt, stepIndex, simTimeMs) => {
      const canMove = phase === 'menu' || (phase === 'racing' && this.raceControl.state.raceStarted);
      const rivalVehicles = sceneService.rivalField.getVehicles();
      const allCars: VehicleAuthoritativeState[] = [this.physics.vehicle, ...rivalVehicles].filter(
        Boolean
      );

      this.collisionEventsScratch.length = 0;
      if (raceConfig.mode === 'grandprix' && sceneService.rivalField.group.visible && canMove) {
        resolveVehicleCollisions(allCars, this.collisionEventsScratch, track.totalLength);
      }

      const rcStep = this.raceControl.step({
        dt: fixedDt,
        simTimeMs,
        player: this.physics.vehicle,
        allCars,
        playerThrottle: sampledInput.throttle,
        track,
        collisions: this.collisionEventsScratch,
        mode: phase === 'menu' ? 'timetrial' : raceConfig.mode,
      });

      if (phase === 'racing' && raceConfig.mode === 'grandprix') {
        const rdStep = this.raceDirector.step({
          dt: fixedDt,
          simTimeMs,
          raceStarted: this.raceControl.state.raceStarted,
          player: this.physics.vehicle,
          allCars,
          collisions: this.collisionEventsScratch,
          weather: this.effectiveWeather,
          trackLengthM: track.totalLength,
        });
        if (rdStep.flagState !== 'GREEN') {
          this.raceControl.state.flagState = rdStep.flagState;
        }
        if (rdStep.newPenaltySec > 0) {
          this.raceControl.state.penaltySeconds += rdStep.newPenaltySec;
        }
        if (rdStep.incidentLabel) {
          this.replayRecorder.addIncident(
            simTimeMs,
            rdStep.incidentLabel,
            rdStep.flagState === 'SC' ? 'incident' : 'warning'
          );
        }
        if (rdStep.radioFired) {
          audioService.playRadioStatic();
          const msg = this.raceDirector.lastRadio;
          if (
            msg &&
            settings.radioSpeechEnabled &&
            !audioService.isMuted() &&
            msg.seq !== this.lastSpokenRadioId &&
            typeof window !== 'undefined' &&
            'speechSynthesis' in window
          ) {
            this.lastSpokenRadioId = msg.seq;
            try {
              const utt = new SpeechSynthesisUtterance(msg.text);
              utt.rate = 1.08;
              utt.volume = Math.min(1, settings.sfxVolume);
              window.speechSynthesis.speak(utt);
            } catch {
              // Web Speech unavailable
            }
          }
        }
      }

      // Battle graphic detector: closest rival within 1.0s for >= 3.0 consecutive seconds
      if (phase === 'racing' && raceConfig.mode === 'grandprix' && this.raceControl.state.raceStarted) {
        const refSpd = Math.max(20, Math.abs(this.physics.vehicle.forwardSpeedMs));
        let closestGapS = Infinity;
        let closestName = '';
        for (let i = 0; i < rivalVehicles.length; i++) {
          const rv = rivalVehicles[i];
          if (!rv || rv.pitting || rv.finished) continue;
          let ds = Math.abs(rv.s - this.physics.vehicle.s);
          if (ds > track.totalLength * 0.5) ds = track.totalLength - ds;
          const gapS = ds / refSpd;
          if (gapS < closestGapS) {
            closestGapS = gapS;
            closestName = rv.name;
          }
        }
        if (closestGapS < 1.0 && closestName) {
          this.battleSustainedSec += fixedDt;
          if (this.battleSustainedSec >= 3.0) {
            this.activeBattleRival = {
              name: closestName,
              gapSeconds: Number(closestGapS.toFixed(2)),
            };
          }
        } else {
          this.battleSustainedSec = Math.max(0, this.battleSustainedSec - fixedDt * 2);
          if (this.battleSustainedSec <= 0) {
            this.activeBattleRival = null;
          }
        }
      } else {
        this.battleSustainedSec = 0;
        this.activeBattleRival = null;
      }

      if (rcStep.startLightTick !== null) {
        sceneService.trackHandle?.setStartLights(rcStep.startLightTick);
        audioService.playStartLightBeep(rcStep.startLightTick === 0);
        if (rcStep.startLightTick === 0) {
          this.triggerLapEvent(
            'start',
            'LIGHTS OUT · RACE START',
            `${track.circuit.name} · ${raceConfig.totalLaps} Laps`
          );
        }
        onStartLightsTick();
      }

      if (rcStep.pitBoxComplete) {
        audioService.playPitWheelGun();
        sceneService.playerCar.setTireCompound(this.physics.tireCompound);
      }

      const playerS = this.physics.vehicle.s;
      sceneService.rivalField.computePlayerTrafficWake(
        playerS,
        this.physics.vehicle.lateralOffsetM,
        this.physics.vehicle.forwardSpeedMs,
        this.trafficWake
      );

      const drsCheck = this.raceControl.isCarDrsEligible(
        this.physics.vehicle,
        allCars,
        track,
        phase === 'menu' ? 'timetrial' : raceConfig.mode
      );

      this.physics.stepFixed(
        fixedDt,
        simTimeMs,
        sampledInput,
        this.stepOptionsScratch,
        canMove,
        this.raceControl.state.flagState,
        drsCheck.inZone,
        drsCheck.eligible,
        this.raceControl,
        this.trafficWake,
        this.trackEvolution
      );

      if (sceneService.rivalField.group.visible) {
        sceneService.rivalField.stepFixed({
          dt: fixedDt,
          simTimeMs,
          stepIndex,
          canMove,
          weather: this.effectiveWeather,
          playerVehicle: this.physics.vehicle,
          raceControl: this.raceControl,
          mode: phase === 'menu' ? 'timetrial' : raceConfig.mode,
          flagState: this.raceControl.state.flagState,
          trackEvolution: this.trackEvolution,
        });
      }

      if (
        phase === 'racing' &&
        settings.spotterCallouts &&
        raceConfig.mode === 'grandprix' &&
        this.raceControl.state.raceStarted &&
        stepIndex % 15 === 0 &&
        simTimeMs - this.lastSpotterSimMs >= 2400
      ) {
        const halfLen = track.totalLength * 0.5;
        for (let r = 0; r < rivalVehicles.length; r++) {
          const rv = rivalVehicles[r];
          if (!rv || rv.pitting || rv.finished) continue;
          let ds = rv.s - this.physics.vehicle.s;
          if (ds > halfLen) ds -= track.totalLength;
          else if (ds < -halfLen) ds += track.totalLength;
          const dLat = rv.lateralOffsetM - this.physics.vehicle.lateralOffsetM;
          if (Math.abs(ds) < 5.0 && Math.abs(dLat) > 1.2 && Math.abs(dLat) < 5.0) {
            const side: 'left' | 'right' = dLat < 0 ? 'left' : 'right';
            this.lastSpotterSimMs = simTimeMs;
            audioService.playSpotterCalloutTone(side);
            if (
              settings.radioSpeechEnabled &&
              !audioService.isMuted() &&
              typeof window !== 'undefined' &&
              'speechSynthesis' in window
            ) {
              try {
                const utt = new SpeechSynthesisUtterance(side === 'left' ? 'Car left' : 'Car right');
                utt.rate = 1.15;
                utt.volume = Math.min(1, settings.sfxVolume);
                window.speechSynthesis.speak(utt);
              } catch {
                // Ignore SpeechSynthesis error
              }
            }
            break;
          }
        }
      }

      if (
        phase === 'racing' &&
        this.physics.onCurb &&
        Math.abs(this.physics.speedMs) > 22 &&
        stepIndex % 12 === 0
      ) {
        inputService.triggerRumble(0.28, 0.45, 55);
      }

      if (this.collisionEventsScratch.length > 0) {
        for (let c = 0; c < this.collisionEventsScratch.length; c++) {
          const ev = this.collisionEventsScratch[c];
          if (ev.carId === 'player' || ev.otherId === 'player') {
            const hitNorm = Math.min(1, ev.impactSpeedMs / 26);
            let sideBias = 0;
            if (ev.type === 'wall') {
              const lat = this.physics.vehicle.lateralOffsetM;
              sideBias = lat === 0 ? 0 : Math.sign(lat) * 0.72;
            } else {
              const otherId = ev.carId === 'player' ? ev.otherId : ev.carId;
              const otherRival = otherId ? rivalVehicles.find((rv) => rv.id === otherId) : undefined;
              if (otherRival) {
                const dLat = otherRival.lateralOffsetM - this.physics.vehicle.lateralOffsetM;
                sideBias = Math.max(-0.85, Math.min(0.85, dLat * 0.35));
              }
            }
            cameraRig.addShake(Math.min(0.42, ev.impactSpeedMs * 0.015));
            audioService.playImpact(hitNorm, sideBias);
            inputService.triggerRumble(
              Math.max(0.25, hitNorm),
              Math.max(0.2, hitNorm * 0.8),
              130
            );
            this.replayRecorder.addIncident(
              simTimeMs,
              `Contact with ${ev.otherId ?? 'car'} (${Math.round(ev.impactSpeedMs * 3.6)} km/h)`,
              'incident'
            );
          }
        }
      }

      if (phase === 'racing') {
        this.replayRecorder.capture(
          simTimeMs,
          this.raceControl.state.flagState,
          allCars.map((c) => ({
            id: c.id,
            x: c.x,
            y: c.y,
            z: c.z,
            heading: c.heading,
            speedKmh: Math.round(Math.abs(c.forwardSpeedMs) * 3.6),
            gear: c.gear,
            throttle: c.id === 'player' ? Number(this.physics.throttleAmount.toFixed(2)) : undefined,
            brake: c.id === 'player' ? Number(this.physics.brakeAmount.toFixed(2)) : undefined,
            progressT: Number(c.progressT.toFixed(4)),
            drsOpen: c.drsOpen,
            ersActive: c.ersActive,
          }))
        );
        if (
          this.raceControl.state.raceStarted &&
          !this.physics.raceFinished &&
          simTimeMs - this.lastFlashbackCaptureSimMs >= FLASHBACK_CAPTURE_INTERVAL_MS
        ) {
          this.captureFlashbackSnapshot(simTimeMs, stepIndex, sceneService);
        }
      }
    });

    this.physics.syncVisualPose(simStats.alpha);
    return simStats;
  }

  public updatePostStepProgress(
    phase: GamePhase,
    raceConfig: RaceConfig,
    sceneService: SceneService,
    selectedLivery: LiveryOption,
    onRaceFinished: (summary: RaceResultsSummary) => void
  ): void {
    if (phase === 'racing' && this.physics.completedLapTrigger > this.lastHandledLapTrigger) {
      this.lastHandledLapTrigger = this.physics.completedLapTrigger;
      if (!this.physics.raceFinished) {
        const nextLap = Math.max(1, this.physics.lapNumber);
        const isFinal = raceConfig.mode === 'grandprix' && nextLap === raceConfig.totalLaps;
        const lastStr = this.physics.lastLapMs
          ? `Last ${(this.physics.lastLapMs / 1000).toFixed(3)}s`
          : 'Timed laps active';
        this.triggerLapEvent(
          isFinal ? 'final' : 'lap',
          isFinal
            ? `FINAL LAP · LAP ${nextLap} / ${raceConfig.totalLaps}`
            : raceConfig.mode === 'grandprix'
              ? `LAP ${nextLap} / ${raceConfig.totalLaps}`
              : `LAP ${nextLap}`,
          lastStr
        );
      }
    }

    if (phase === 'racing' && raceConfig.mode === 'grandprix') {
      const curPos = sceneService.rivalField.getPlayerPosition(
        this.physics.totalDistanceMeters,
        this.physics.raceFinished,
        this.physics.raceFinishTimeMs
      );
      if (curPos < this.prevPlayerPos && this.raceControl.state.raceStarted) {
        this.overtakesCount += this.prevPlayerPos - curPos;
      }
      this.prevPlayerPos = curPos;
    }

    if (phase === 'racing' && this.physics.raceFinished && !this.resultsTriggered) {
      this.resultsTriggered = true;
      this.recordGarageWearFromSession(phase, raceConfig);
      const theoreticalBestMs = computeTheoreticalBestMs(this.physics.lapRecord.bestSectorsMs);
      const rcState = this.raceControl.state;
      const vState = this.physics.vehicle;
      const finalStandings = this.getCurrentStandings(sceneService, selectedLivery);
      onRaceFinished({
        standings: finalStandings,
        lapTimeMs: this.physics.lastLapMs,
        totalRaceMs: this.physics.totalRaceMs + rcState.penaltySeconds * 1000,
        topSpeedKmh: this.physics.topSpeedKmh,
        pitStops: this.physics.pitStopCount,
        overtakes: this.overtakesCount,
        remainingTireWear: Math.round(this.physics.tireWear),
        bestSectorsMs: [...this.physics.lapRecord.bestSectorsMs],
        theoreticalBestMs,
        penaltySeconds: rcState.penaltySeconds,
        trackLimitWarnings: rcState.trackLimitWarnings,
        reactionTimeMs: rcState.reactionTimeMs,
        jumpStart: rcState.jumpStart,
        damagePct: vState.damage.totalDamagePct,
        lastLapTrace: this.physics.lastCompletedLapTrace,
        bestLapTrace: this.physics.lapRecord.bestLapTrace ?? this.physics.sessionBestLapTrace,
      });
    }
  }

  public getCurrentStandings(
    sceneService: SceneService,
    selectedLivery: LiveryOption
  ): DriverStanding[] {
    return sceneService.rivalField.getStandings(
      'You',
      selectedLivery.primary,
      Math.max(1, this.physics.lapNumber),
      this.physics.progressT,
      this.physics.totalDistanceMeters,
      this.physics.raceFinished,
      this.physics.raceFinishTimeMs,
      this.physics.pitting,
      this.raceControl.state.penaltySeconds
    );
  }

  public refreshLiveTelemetrySnapshot(
    phase: GamePhase,
    raceConfig: RaceConfig,
    sceneService: SceneService,
    selectedLivery: LiveryOption
  ): void {
    const standings =
      raceConfig.mode === 'grandprix' || phase === 'menu'
        ? this.getCurrentStandings(sceneService, selectedLivery)
        : [];
    const playerStanding = standings.find((s) => s.isPlayer);
    this.cachedStandings = standings;
    this.cachedPlayerPosition = playerStanding?.position ?? 1;

    this.cachedLiveTelemetry = {
      tireTempC: Math.round(this.physics.tireTempC),
      tirePeakWindowPct: this.physics.tirePeakWindowPct,
      dirtyAirLossPct: this.physics.dirtyAirLossPct,
      slipstreamGainKmh: this.physics.slipstreamGainKmh,
      trackRubberPct: this.physics.trackRubberPct,
      grooveGripBonusPct: this.physics.grooveGripBonusPct,
      surfaceDrynessPct: this.physics.surfaceDrynessPct,
      aeroBalancePct: this.physics.aeroBalancePct,
      floorStallActive: this.physics.floorStallActive,
      peakBrakeTempC: this.physics.peakBrakeTempC,
      normLoadVariance: this.physics.normLoadVariance,
      aquaplaningNorm: Number(this.physics.aquaplaningNorm.toFixed(2)),
      tireBands: {
        frontAvg: [...this.physics.tireBands.frontAvg] as [number, number, number],
        rearAvg: [...this.physics.tireBands.rearAvg] as [number, number, number],
      },
    };
  }

  private buildCriticalAlert(): HudTelemetry['criticalAlert'] {
    const rc = this.raceControl.state;
    const v = this.physics.vehicle;
    if (rc.penaltySeconds > 0) {
      return { code: 'PENALTY', label: `+${rc.penaltySeconds}s Time Penalty`, severity: 'danger' };
    }
    if (rc.flagState === 'SC' || rc.flagState === 'VSC' || rc.flagState === 'YELLOW') {
      return { code: 'FLAG', label: `${rc.flagState} Flag — Slow Zone`, severity: 'warning' };
    }
    if (v?.damage.punctureActive) {
      return { code: 'DAMAGE', label: 'Tire Puncture — Box This Lap', severity: 'danger' };
    }
    if (this.physics.tireWear <= 32) {
      return { code: 'WEAR', label: 'Tire Cliff (<32%)', severity: 'warning' };
    }
    if (rc.blueFlagWarning) {
      return { code: 'BLUE', label: 'Blue Flag — Leader Closing', severity: 'info' };
    }
    return null;
  }

  public buildTelemetry(params: {
    phase: GamePhase;
    paused: boolean;
    hudHidden: boolean;
    raceConfig: RaceConfig;
    settings?: GameSettings;
    audioService: AudioService;
    inputService: InputService;
    sceneService: SceneService;
    renderer: THREE.WebGLRenderer;
    perfSampler: PerfStatsSampler | null;
  }): HudTelemetry {
    const {
      phase,
      paused,
      hudHidden,
      raceConfig,
      settings,
      audioService,
      inputService,
      sceneService,
      renderer,
      perfSampler,
    } = params;

    this.cachedSectors[0].timeMs = this.physics.sectors[0].timeMs;
    this.cachedSectors[0].delta = this.physics.sectors[0].delta;
    this.cachedSectors[1].timeMs = this.physics.sectors[1].timeMs;
    this.cachedSectors[1].delta = this.physics.sectors[1].delta;
    this.cachedSectors[2].timeMs = this.physics.sectors[2].timeMs;
    this.cachedSectors[2].delta = this.physics.sectors[2].delta;

    const rules = getEraRuleset(raceConfig.carEra);
    const rc = this.raceControl.state;
    const v = this.physics.vehicle;
    const bestLapMs = this.physics.lapRecord.bestLapMs;
    const lapDeltaMs = this.physics.computeLiveDeltaMs();
    const lastIn = inputService.getLastSampledInput();
    const latG = v ? Number(((v.forwardSpeedMs * v.yawRateRadS) / 9.81).toFixed(2)) : 0;
    const totalLongN = v
      ? v.wheels[0].longitudinalForceN +
        v.wheels[1].longitudinalForceN +
        v.wheels[2].longitudinalForceN +
        v.wheels[3].longitudinalForceN
      : 0;
    const longG = Number((totalLongN / (Math.max(500, rules.massKg) * 9.81)).toFixed(2));

    return {
      speedKmh: Math.round(Math.abs(this.physics.speedMs) * 3.6),
      topSpeedKmh: this.physics.topSpeedKmh,
      gear: this.physics.gear,
      rpmRatio: this.physics.rpmRatio,
      lapNumber: this.physics.lapNumber,
      totalLaps: raceConfig.totalLaps,
      isOutLap: this.physics.isOutLap,
      currentLapMs: this.physics.currentLapMs,
      lastLapMs: this.physics.lastLapMs,
      bestLapMs,
      lapDeltaMs,
      lapInvalid: this.physics.lapInvalid,
      sectors: [
        { ...this.cachedSectors[0] },
        { ...this.cachedSectors[1] },
        { ...this.cachedSectors[2] },
      ],
      progressT: this.physics.progressT,
      ghostProgressT: this.physics.ghostProgressT,
      currentElevationM: this.physics.currentElevationM,
      currentGradePct: this.physics.currentGradePct,
      offTrack: this.physics.offTrack,
      paused,
      ghostEnabled: this.physics.ghostEnabled,
      muted: audioService.isMuted(),
      hudHidden,
      raceMode: raceConfig.mode,
      carEra: raceConfig.carEra,
      startLightsCount: rc.raceStarted ? -1 : rc.startLightsCount,
      raceStarted: rc.raceStarted,
      reactionTimeMs: rc.reactionTimeMs,
      jumpStart: rc.jumpStart,
      playerPosition: this.cachedPlayerPosition,
      totalCars: raceConfig.mode === 'grandprix' ? 11 : 1,
      standings: this.cachedStandings,
      ersEnergy: this.physics.ersEnergy,
      ersActive: this.physics.ersActive,
      ersAllowed: rules.hasHybridErs || rules.hasKersOnly,
      ersLabel: rules.ersHudLabel,
      drsAvailable: this.physics.drsAvailable,
      drsOpen: this.physics.drsOpen,
      drsAllowed: rules.hasDrsZones,
      activeAeroMode: rules.hasZXActiveAero ? this.physics.activeAeroMode : undefined,
      tireCompound: this.physics.tireCompound,
      tireWear: this.physics.tireWear,
      pitting: this.physics.pitting,
      pitLimiterActive: this.physics.pitLimiterActive,
      pitSpeedKmh: rc.pitSpeedLimitKmh,
      pitTimerSec: this.physics.pitTimerSec,
      pitStopCount: this.physics.pitStopCount,
      overtakesCount: this.overtakesCount,
      canPitHere: this.physics.canPitHere,
      steerVisualDeg: THREE.MathUtils.radToDeg(this.physics.steerAngle),
      gamepadConnected: inputService.isGamepadConnected(),
      mouseSteerActive: inputService.isMouseSteerActive() || settings?.controlScheme === 'mouse',
      pedals: {
        throttle: Number(this.physics.throttleAmount.toFixed(3)),
        brake: Number(this.physics.brakeAmount.toFixed(3)),
        steer: Number(THREE.MathUtils.clamp(lastIn.steer, -1, 1).toFixed(3)),
        latG,
        longG,
      },
      flagState: rc.flagState,
      blueFlagWarning: rc.blueFlagWarning,
      trackLimitWarnings: rc.trackLimitWarnings,
      penaltySeconds: rc.penaltySeconds,
      damagePct: v?.damage.totalDamagePct ?? 0,
      punctureRisk: Boolean(v?.damage.punctureActive),
      performanceMode: this.clock.isPerformanceMode(),
      trackStatus: sceneService.trackLoadError
        ? 'unavailable'
        : (sceneService.currentTrack?.sourceStatus ?? 'ready'),
      trackStatusDetail: sceneService.trackLoadError ?? sceneService.currentTrack?.statusDetail,
      criticalAlert: this.buildCriticalAlert(),
      lapEventSeq: this.lapEventSeq,
      lapEventKind: this.lapEventKind,
      lapEventTitle: this.lapEventTitle,
      lapEventSub: this.lapEventSub,
      liveTelemetry: this.cachedLiveTelemetry,
      radioMessage: null,
      battleRival: this.activeBattleRival,
      pitLaneOpen: this.raceDirector.pitLaneOpen,
      driveThroughPending: false,
      overallBestSectorsMs: [...this.physics.lapRecord.bestSectorsMs],
      nextPitCompound: this.nextPitCompound,
      flashbackAvailable: false,
      activeWeather: this.effectiveWeather,
      perfStats: perfSampler
        ? perfSampler.snapshot(
            this.clock.isPerformanceMode(),
            renderer.info.render.calls,
            renderer.info.render.triangles,
            renderer.info.memory.geometries,
            renderer.info.memory.textures
          )
        : undefined,
    };
  }
}
