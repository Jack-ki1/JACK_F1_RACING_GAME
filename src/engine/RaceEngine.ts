import * as THREE from 'three';
import { getCarEraSpec } from '../data/cars';
import { CIRCUITS, LIVERIES } from '../data/circuits';
import { resolveWeatherProfile } from '../domain/weather';
import { DEFAULT_RACE_CONFIG, DEFAULT_SETTINGS } from '../persistence/settingsStore';
import { CameraRig } from '../rendering/CameraRig';
import { isPerfOverlayEnabled, PerfStatsSampler } from './perfStats';
import {
  CameraMode,
  CircuitMeta,
  GamePhase,
  GameSettings,
  HudTelemetry,
  LiveryOption,
  RaceConfig,
  RaceResultsSummary,
  SteeringSensitivity,
  TireCompound,
  TrackData,
} from '../types/racing';
import { hasGlbAssetForEra, preloadCarGlb, preloadVisibleGarageCars } from './glbCarRig';
import { getDeviceProfile, refreshDeviceProfile } from './deviceProfile';
import { ReplayRecorder } from '../simulation/ReplayRecorder';
import { publishHudTelemetry } from '../ui/hudStore';
import { RendererHost } from './services/RendererHost';
import { InputService } from './services/InputService';
import { AudioService } from './services/AudioService';
import { SceneService } from './services/SceneService';
import { RaceSession } from './services/RaceSession';
import { getCircuitVenueProfile } from './terrainBuilder';

const CAMERA_MODES: CameraMode[] = ['Chase', 'Nose', 'Deep', 'In-Vehicle'];

export interface RaceEngineCallbacks {
  onTelemetry: (t: HudTelemetry) => void;
  onTrackLoaded: (track: TrackData) => void;
  onRaceFinished: (summary: RaceResultsSummary) => void;
  onSettingsSync: (patch: {
    cameraMode?: CameraMode;
    steeringSensitivity?: SteeringSensitivity;
    phase?: GamePhase;
    paused?: boolean;
    hudHidden?: boolean;
    muted?: boolean;
  }) => void;
  onContextLost: (lost: boolean) => void;
  onTrackLoadState?: (loading: boolean, error: string | null) => void;
}

export class RaceEngine {
  private readonly callbacks: RaceEngineCallbacks;
  private readonly rendererHost: RendererHost;
  private readonly sceneService: SceneService;
  private readonly inputService: InputService;
  private readonly audioService: AudioService;
  private readonly session: RaceSession;
  private readonly cameraRig = new CameraRig();

  private phase: GamePhase = 'home';
  private paused = false;
  private externalPaused = false;
  private homeOrbitAngle = 0.72;
  private homeOrbitPauseTimer = 0;
  private cameraMode: CameraMode = 'Chase';
  private hudHidden = false;
  private selectedLivery: LiveryOption = LIVERIES[0];
  private settings: GameSettings = structuredClone(DEFAULT_SETTINGS);
  private raceConfig: RaceConfig = structuredClone(DEFAULT_RACE_CONFIG);

  private frameId = 0;
  private disposed = false;
  private tickActive = false;
  private tabHidden = false;
  private device = getDeviceProfile();
  private menuSettleFrames = 2;
  private lastMenuRenderMs = 0;
  private lastTime = performance.now();
  private hudEmitAccum = 0;
  private gridIntroElapsedSec = 0;
  private gridIntroSkipped = false;
  private tvDirectorEnabled = false;
  private perfSampler: PerfStatsSampler | null = isPerfOverlayEnabled()
    ? new PerfStatsSampler()
    : null;
  private homePerfAccum = 0;
  private initialCircuitStarted = false;
  private initialCircuitTimer: number | null = null;
  private ffbMod: typeof import('../input/webHidFfb') | null = null;
  private prevFfbSteerRad = 0;
  private readonly camForwardScratch = new THREE.Vector3();

  constructor(container: HTMLElement, callbacks: RaceEngineCallbacks) {
    this.callbacks = callbacks;

    this.rendererHost = new RendererHost(container, this.device, callbacks.onContextLost);
    this.sceneService = new SceneService(
      this.rendererHost.scene,
      this.rendererHost.renderer,
      this.raceConfig.carEra,
      this.selectedLivery,
      this.rendererHost.isSoftwareGl
    );
    this.sceneService.skyRig.applyPreset(
      this.raceConfig.timePreset ?? 'Day',
      this.rendererHost.renderer,
      this.raceConfig.weather
    );
    this.audioService = new AudioService();
    this.audioService.setVoice(getCarEraSpec(this.raceConfig.carEra).audioVoice);
    this.session = new RaceSession();

    this.inputService = new InputService(this.device.isMobileOrTablet, {
      onUnlockAudio: () => this.audioService.unlock(),
      getSettings: () => this.settings,
      isRacing: () => this.phase === 'racing',
      onTogglePause: () => this.togglePause(),
      onCycleCamera: () => {
        const next = CAMERA_MODES[(CAMERA_MODES.indexOf(this.cameraMode) + 1) % CAMERA_MODES.length];
        this.setCameraMode(next);
      },
      onTriggerPit: () => this.triggerPitStop(),
      onAdjustSteeringSensitivity: (delta) => {
        const next = Math.max(
          1,
          Math.min(5, this.session.physics.steeringSensitivity + delta)
        ) as SteeringSensitivity;
        this.setSteeringSensitivity(next);
      },
      onToggleMute: () => this.toggleMute(),
      onToggleHud: () => {
        this.hudHidden = !this.hudHidden;
        this.callbacks.onSettingsSync({ hudHidden: this.hudHidden });
        this.emitTelemetry(true);
      },
      onTriggerFlashback: () => {
        this.triggerFlashback(4);
      },
      onSelectPitCompound: (compound) => {
        this.setNextPitCompound(compound);
      },
    });

    window.addEventListener('resize', this.handleResize);
    window.addEventListener('orientationchange', this.handleResize);
    window.visualViewport?.addEventListener('resize', this.handleResize);
    document.addEventListener('visibilitychange', this.handleVisibilityChange);
    window.addEventListener('jackrace-ffb-connected', this.handleFfbConnected);

    const initialCircuit = CIRCUITS.find((c) => c.id === 'at-1969') ?? CIRCUITS[0];
    const startInitialCircuit = () => {
      if (this.disposed || this.initialCircuitStarted) return;
      this.initialCircuitStarted = true;
      if (this.initialCircuitTimer !== null) {
        clearTimeout(this.initialCircuitTimer);
        this.initialCircuitTimer = null;
      }
      void this.selectCircuit(initialCircuit).then(() => {
        if (!this.disposed && !this.device.isMobileOrTablet) {
          preloadVisibleGarageCars(this.raceConfig.carEra);
        }
      });
    };

    if (hasGlbAssetForEra(this.raceConfig.carEra)) {
      void preloadCarGlb(this.raceConfig.carEra);
      const initSpec = getCarEraSpec(this.raceConfig.carEra);
      const initVariant =
        initSpec.variants.find((v) => v.id === this.raceConfig.carVariantId) ?? initSpec.variants[0];
      // Prioritize hero car GLB before circuit mesh + PBR textures so the showcase car appears cleanly (longer window on mobile networks)
      this.initialCircuitTimer = window.setTimeout(
        startInitialCircuit,
        this.device.isMobileOrTablet ? 900 : 350
      );
      void this.sceneService
        .loadGlbPlayerCar(
          this.raceConfig.carEra,
          this.selectedLivery,
          this.raceConfig.tireCompound,
          () => this.disposed,
          () => {
            if (this.phase === 'menu' || this.phase === 'home') this.wakeMenuBackdrop();
          },
          initVariant?.number ?? '26'
        )
        .finally(startInitialCircuit);
    } else {
      startInitialCircuit();
    }

    this.lastTime = performance.now();
    this.tabHidden = typeof document !== 'undefined' ? document.hidden : false;
    this.ensureTickRunning();
  }

  private ensureTickRunning(): void {
    if (this.disposed || this.tickActive || this.tabHidden || this.externalPaused) return;
    this.tickActive = true;
    this.lastTime = performance.now();
    if (this.rendererHost.isSoftwareGl) {
      this.rendererHost.afterDraw(
        () => this.disposed,
        (id) => {
          this.frameId = id;
        },
        this.tick
      );
    } else {
      this.frameId = requestAnimationFrame(this.tick);
    }
  }

  private wakeMenuBackdrop(): void {
    this.menuSettleFrames = 2;
    this.ensureTickRunning();
  }

  public applySettings(next: GameSettings): void {
    this.settings = next;
    this.session.physics.ghostEnabled = true;
    const audioOn = next.audioEnabled !== false;
    this.audioService.setVolumes(
      audioOn ? 1 : 0,
      next.engineVolume,
      next.sfxVolume,
      next.envVolume
    );
    this.audioService.setMuted(!audioOn);
    this.rendererHost.applyGraphicsSettings(next, this.device);
    this.sceneService.skyRig.setShadowQuality(next.graphicsQuality);
    this.sceneService.trackHandle?.setTrackDebugVisible(false);
    if (this.phase === 'menu') this.wakeMenuBackdrop();
  }

  public applyRaceConfig(cfg: RaceConfig): void {
    const weatherChanged = cfg.weather !== this.raceConfig.weather;
    const timeChanged = cfg.timePreset !== this.raceConfig.timePreset;
    const eraChanged =
      cfg.carEra !== this.raceConfig.carEra || cfg.carVariantId !== this.raceConfig.carVariantId;
    this.raceConfig = cfg;
    this.session.physics.tireCompound = cfg.tireCompound;
    this.session.physics.totalLaps = cfg.totalLaps;
    this.session.physics.raceMode = cfg.mode;
    this.session.physics.carEra = cfg.carEra;
    this.session.physics.carVariantId = cfg.carVariantId;

    if (eraChanged) {
      this.sceneService.rebuildPlayerCar(
        cfg.carEra,
        cfg.carVariantId,
        this.selectedLivery,
        cfg.tireCompound,
        () => this.disposed,
        () => {
          if (this.phase === 'menu') this.wakeMenuBackdrop();
        }
      );
      this.sceneService.rivalField.setEra(cfg.carEra, this.sceneService.textures);
    }
    this.sceneService.playerCar.setTireCompound(cfg.tireCompound);
    this.audioService.setVoice(getCarEraSpec(cfg.carEra).audioVoice);

    if (weatherChanged || timeChanged) {
      this.sceneService.applyWeather(cfg.weather, cfg.timePreset ?? 'Day');
      if (weatherChanged) {
        this.session.trackEvolution.reset(cfg.weather);
      }
    }
    if (this.phase === 'menu') this.wakeMenuBackdrop();
  }

  public async selectCircuit(circuit: CircuitMeta, forceReload = false): Promise<void> {
    this.initialCircuitStarted = true;
    if (this.initialCircuitTimer !== null) {
      clearTimeout(this.initialCircuitTimer);
      this.initialCircuitTimer = null;
    }
    const track = await this.sceneService.loadCircuitScene({
      circuit,
      forceReload,
      raceConfig: this.raceConfig,
      settings: this.settings,
      isDisposed: () => this.disposed,
      onLoadState: this.callbacks.onTrackLoadState,
    });
    if (!track) {
      this.emitTelemetry(true);
      return;
    }
    this.session.qualifiedGridSlot = 0;
    this.session.qualifyingOrderIds = [];
    this.setupSession(this.phase === 'menu', this.phase === 'home');
    this.callbacks.onTrackLoadState?.(false, null);
    this.callbacks.onTrackLoaded(track);
    this.emitTelemetry(true);
    if (this.phase === 'menu') this.wakeMenuBackdrop();
  }

  public setHudHidden(hidden: boolean): void {
    this.hudHidden = hidden;
    this.callbacks.onSettingsSync({ hudHidden: hidden });
    this.emitTelemetry(true);
  }

  public getReplayRecorder(): ReplayRecorder {
    return this.session.replayRecorder;
  }

  public getHandlingTuning() {
    return { ...this.session.physics.handlingTuning };
  }

  public setHandlingTuning(next: import('../simulation/HandlingTuning').HandlingTuning): void {
    this.session.physics.handlingTuning = { ...next };
  }

  public getLiveHandlingSnapshot() {
    const v = this.session.physics.vehicle;
    if (!v) {
      return {
        speedKmh: 0,
        yawRateDegS: 0,
        latG: 0,
        longG: 0,
        steerDeg: 0,
        understeerDegPerG: 0,
        wheels: [0, 1, 2, 3].map((i) => ({ id: i, slipDeg: 0, loadN: 0, tempC: 70 })),
      };
    }
    const speedMs = Math.max(0, v.forwardSpeedMs);
    const latG = (v.forwardSpeedMs * v.yawRateRadS) / 9.81;
    const totalLongN = v.wheels[2].longitudinalForceN + v.wheels[3].longitudinalForceN;
    const longG = totalLongN / (768 * 9.81);
    const avgFrontSlip = (v.wheels[0].slipAngleRad + v.wheels[1].slipAngleRad) * 0.5;
    const avgRearSlip = (v.wheels[2].slipAngleRad + v.wheels[3].slipAngleRad) * 0.5;
    const understeerRad = avgFrontSlip - avgRearSlip;
    const understeerDegPerG =
      Math.abs(latG) > 0.25 ? ((understeerRad * 180) / Math.PI) / Math.abs(latG) : 0;

    return {
      speedKmh: Math.round(speedMs * 3.6),
      yawRateDegS: Number(((v.yawRateRadS * 180) / Math.PI).toFixed(1)),
      latG: Number(latG.toFixed(2)),
      longG: Number(longG.toFixed(2)),
      steerDeg: Number(this.session.physics.steerAngle * (180 / Math.PI)).valueOf(),
      understeerDegPerG: Number(understeerDegPerG.toFixed(2)),
      wheels: v.wheels.map((w, idx) => ({
        id: idx,
        slipDeg: Number(((w.slipAngleRad * 180) / Math.PI).toFixed(1)),
        loadN: Math.round(w.normalLoadN),
        tempC: Math.round(w.tempC),
      })),
    };
  }

  public getCurrentCircuitId(): string | null {
    return this.sceneService.currentTrack?.circuit.id ?? null;
  }

  public async retryCurrentCircuit(): Promise<void> {
    const id =
      this.sceneService.loadingCircuitId ?? this.sceneService.currentTrack?.circuit.id ?? 'it-1922';
    const target = CIRCUITS.find((c) => c.id === id) ?? CIRCUITS[0];
    await this.selectCircuit(target, true);
  }

  private setupSession(inMenuAttract: boolean, inHomeShowroom = false): void {
    if (!this.sceneService.currentTrack || !this.sceneService.spatialIndex) return;
    this.paused = false;
    this.session.setupSession({
      track: this.sceneService.currentTrack,
      spatialIndex: this.sceneService.spatialIndex,
      raceConfig: this.raceConfig,
      sceneService: this.sceneService,
      audioService: this.audioService,
      cameraRig: this.cameraRig,
      inMenuAttract,
      inHomeShowroom,
    });
  }

  public setPaused(paused: boolean): void {
    if (this.phase !== 'racing') return;
    this.paused = paused;
    if (paused) {
      this.inputService.clearInputs();
    } else {
      this.lastTime = performance.now();
    }
    this.callbacks.onSettingsSync({ paused });
    this.emitTelemetry(true);
  }

  public setExternalPause(paused: boolean): void {
    this.externalPaused = paused;
    if (paused) {
      this.tickActive = false;
      cancelAnimationFrame(this.frameId);
      clearTimeout(this.frameId);
    } else {
      this.lastTime = performance.now();
      if (this.phase === 'menu') {
        this.wakeMenuBackdrop();
      } else {
        this.ensureTickRunning();
      }
    }
  }

  public togglePause(): void {
    this.setPaused(!this.paused);
  }

  public openHome(): void {
    this.session.recordGarageWearFromSession(this.phase, this.raceConfig);
    this.phase = 'home';
    this.paused = false;
    this.inputService.clearInputs();
    this.setupSession(false, true);
    this.callbacks.onSettingsSync({ phase: 'home', paused: false });
    this.emitTelemetry(true);
    this.ensureTickRunning();
  }

  public nudgeHomeOrbit(deltaRad: number): void {
    if (this.phase !== 'home') return;
    this.homeOrbitAngle += deltaRad;
    this.homeOrbitPauseTimer = 2.6;
  }

  public setQualifiedGridSlot(slot: number): void {
    this.session.qualifiedGridSlot = Math.max(0, Math.min(10, Math.floor(slot)));
  }

  public setQualifyingOrder(ids: readonly string[]): void {
    this.session.qualifyingOrderIds = ids.filter((id) => id && id !== 'player');
  }

  public startRace(): void {
    this.audioService.unlock();
    if (!this.initialCircuitStarted) {
      const initialCircuit = CIRCUITS.find((c) => c.id === 'at-1969') ?? CIRCUITS[0];
      void this.selectCircuit(initialCircuit);
    }
    if (this.raceConfig.mode === 'grandprix') {
      this.sceneService.rivalField.ensureGlbRivalsLoaded(
        this.sceneService.textures,
        this.rendererHost.renderer.capabilities.getMaxAnisotropy()
      );
    }
    this.phase = 'racing';
    this.paused = false;
    this.gridIntroElapsedSec = 0;
    this.gridIntroSkipped = this.settings.reducedMotion ?? false;
    this.tvDirectorEnabled = false;
    this.setupSession(false, false);
    this.callbacks.onSettingsSync({ phase: 'racing', paused: false });
    this.emitTelemetry(true);
    this.ensureTickRunning();
  }

  public openMenu(): void {
    this.session.recordGarageWearFromSession(this.phase, this.raceConfig);
    if (!this.initialCircuitStarted) {
      const initialCircuit = CIRCUITS.find((c) => c.id === 'at-1969') ?? CIRCUITS[0];
      void this.selectCircuit(initialCircuit);
    }
    this.phase = 'menu';
    this.paused = false;
    this.inputService.clearInputs();
    this.setupSession(true, false);
    this.callbacks.onSettingsSync({ phase: 'menu', paused: false });
    this.emitTelemetry(true);
    this.wakeMenuBackdrop();
  }

  public setSteeringSensitivity(val: SteeringSensitivity): void {
    this.session.physics.steeringSensitivity = val;
    this.callbacks.onSettingsSync({ steeringSensitivity: val });
  }

  public setCameraMode(mode: CameraMode): void {
    this.cameraMode = mode;
    this.tvDirectorEnabled = false;
    if (this.phase === 'racing') {
      this.gridIntroSkipped = true;
    }
    this.cameraRig.reset();
    this.callbacks.onSettingsSync({ cameraMode: mode });
  }

  public setDirectorCamera(enabled: boolean): void {
    this.tvDirectorEnabled = enabled;
    this.cameraRig.reset();
  }

  public isDirectorCameraEnabled(): boolean {
    return this.tvDirectorEnabled;
  }

  public setLivery(livery: LiveryOption): void {
    this.selectedLivery = livery;
    this.sceneService.playerCar.setLivery(livery);
    if (this.phase === 'menu') this.wakeMenuBackdrop();
  }

  public toggleMute(): void {
    this.audioService.unlock();
    const muted = this.audioService.toggleMute();
    this.callbacks.onSettingsSync({ muted });
    this.emitTelemetry(true);
  }

  public setNextPitCompound(compound: TireCompound): void {
    this.session.nextPitCompound = compound;
    this.emitTelemetry(true);
  }

  public setDailyChallengeActive(active: boolean): void {
    this.session.dailyChallengeActive = active;
  }

  public triggerFlashback(secondsBack = 4): boolean {
    if (this.paused) return false;
    const ok = this.session.triggerFlashback({
      secondsBack,
      phase: this.phase,
      raceConfig: this.raceConfig,
      sceneService: this.sceneService,
      cameraRig: this.cameraRig,
    });
    if (ok) {
      this.hudEmitAccum = 0;
      this.emitTelemetry(true);
    }
    return ok;
  }

  public triggerPitStop(): void {
    if (
      this.phase === 'racing' &&
      this.raceConfig.mode === 'grandprix' &&
      !this.session.raceDirector.pitLaneOpen
    ) {
      return;
    }
    const chosenCompound = this.session.nextPitCompound ?? this.raceConfig.tireCompound;
    if (this.session.physics.triggerPitStop(chosenCompound)) {
      this.sceneService.playerCar.setTireCompound(chosenCompound);
      this.audioService.playPitWheelGun();
      this.emitTelemetry(true);
    }
  }

  public resetCar(): void {
    this.session.recordGarageWearFromSession(this.phase, this.raceConfig);
    this.setupSession(false);
    this.emitTelemetry(true);
  }

  public setTouchInput(patch: {
    throttle?: boolean;
    brake?: boolean;
    steerLeft?: boolean;
    steerRight?: boolean;
    ersBoost?: boolean;
    drsToggle?: boolean;
  }): void {
    this.inputService.setTouchInput(patch);
  }

  public setAnalogInput(patch: {
    active?: boolean;
    steer?: number;
    throttle?: number;
    brake?: number;
    ersBoost?: boolean;
    drsToggle?: boolean;
  }): void {
    this.inputService.setAnalogInput(patch);
  }

  private handleVisibilityChange = () => {
    this.tabHidden = typeof document !== 'undefined' ? document.hidden : false;
    if (this.tabHidden) {
      this.inputService.clearInputs();
      this.tickActive = false;
      cancelAnimationFrame(this.frameId);
      clearTimeout(this.frameId);
    } else {
      this.lastTime = performance.now();
      this.ensureTickRunning();
    }
  };

  private handleFfbConnected = () => {
    if (!this.ffbMod) {
      void import('../input/webHidFfb').then((mod) => {
        if (!this.disposed) this.ffbMod = mod;
      });
    }
  };

  private handleResize = () => {
    if (this.disposed) return;
    this.device = refreshDeviceProfile();
    this.inputService.setIsMobileOrTablet(this.device.isMobileOrTablet);
    if (this.rendererHost.resize(this.settings, this.device) && this.phase === 'menu') {
      this.wakeMenuBackdrop();
    }
  };

  private updateCamera(dt: number, timeSec = 0): void {
    this.cameraRig.update({
      camera: this.rendererHost.camera,
      dt,
      phase: this.phase,
      cameraMode: this.cameraMode,
      homeOrbitAngle: this.homeOrbitAngle,
      pos: this.session.physics.position,
      forward: this.session.physics.forward,
      quat: this.session.physics.quaternion,
      speedMs: this.session.physics.speedMs,
      steerAngle: this.session.physics.steerAngle,
      tuning: this.settings.cameraTuning,
      track: this.sceneService.currentTrack,
      onCurb: this.session.physics.onCurb,
      compactTouchHud: this.device.isTouchDevice && this.device.isCompactViewport,
      throttle: this.session.physics.throttleAmount,
      brake: this.session.physics.brakeAmount,
      timeSec,
      terrainHeightSampler: this.sceneService.trackHandle?.sampleTerrainHeight,
      bodyStyle: getCarEraSpec(this.raceConfig.carEra).bodyStyle,
      cockpitEyeOffset: this.sceneService.playerCar.cockpitEyeOffset,
      reducedMotion: Boolean(this.settings.reducedMotion),
      directorMode:
        this.tvDirectorEnabled
          ? 'tv_director'
          : this.phase === 'racing' &&
              this.cameraMode === 'Chase' &&
              !this.session.raceControl.state.raceStarted &&
              !this.gridIntroSkipped &&
              this.gridIntroElapsedSec < 2.2
            ? 'grid_intro'
            : this.phase === 'results' && this.raceConfig.mode === 'grandprix'
              ? 'podium'
              : 'none',
      directorElapsedSec: this.gridIntroElapsedSec,
    });
  }

  private emitCachedTelemetry(forceSync = false): void {
    const snap = this.session.buildTelemetry({
      phase: this.phase,
      paused: this.paused,
      hudHidden: this.hudHidden,
      raceConfig: this.raceConfig,
      settings: this.settings,
      audioService: this.audioService,
      inputService: this.inputService,
      sceneService: this.sceneService,
      renderer: this.rendererHost.renderer,
      perfSampler: this.perfSampler,
    });
    publishHudTelemetry(snap, forceSync);
    this.callbacks.onTelemetry(snap);
  }

  private emitTelemetry(forceSync = false): void {
    this.session.refreshLiveTelemetrySnapshot(
      this.phase,
      this.raceConfig,
      this.sceneService,
      this.selectedLivery
    );
    this.emitCachedTelemetry(forceSync);
  }

  private tick = () => {
    if (this.disposed || this.tabHidden || this.externalPaused) {
      this.tickActive = false;
      return;
    }

    const now = performance.now();

    if (this.phase === 'menu') {
      if (this.device.isMobileOrTablet) {
        if (this.menuSettleFrames <= 0) {
          this.tickActive = false;
          return;
        }
        this.menuSettleFrames--;
      } else if (now - this.lastMenuRenderMs < 48) {
        if (this.rendererHost.isSoftwareGl) {
          this.rendererHost.afterDraw(
            () => this.disposed,
            (id) => {
              this.frameId = id;
            },
            this.tick
          );
        } else {
          this.frameId = requestAnimationFrame(this.tick);
        }
        return;
      }
      this.lastMenuRenderMs = now;
    }

    const rawDtMs = Math.max(0.1, now - this.lastTime);
    const rawDt = Math.max(0.001, rawDtMs / 1000);
    this.lastTime = now;
    const dt = Math.min(rawDt, 0.25);

    const isPausedRace = this.phase === 'racing' && this.paused;
    let frameSimSteps = 0;

    if (this.sceneService.currentTrack && !isPausedRace) {
      const sampledInput = this.inputService.sample();
      const track = this.sceneService.currentTrack;
      let simAlpha = 1;

      if (this.phase === 'home') {
        if (this.homeOrbitPauseTimer > 0) {
          this.homeOrbitPauseTimer = Math.max(0, this.homeOrbitPauseTimer - dt);
        } else {
          this.homeOrbitAngle += dt * 0.22;
        }
        if (this.perfSampler) {
          this.homePerfAccum += dt;
          if (this.homePerfAccum >= 0.2) {
            this.homePerfAccum = 0;
            this.emitCachedTelemetry();
          }
        }
      } else {
        const simStats = this.session.advanceFrame({
          dt,
          phase: this.phase,
          track,
          raceConfig: this.raceConfig,
          settings: this.settings,
          sampledInput,
          sceneService: this.sceneService,
          audioService: this.audioService,
          inputService: this.inputService,
          cameraRig: this.cameraRig,
          onStartLightsTick: () => this.emitTelemetry(true),
        });
        frameSimSteps = simStats.stepsExecuted;
        simAlpha = simStats.alpha;

        this.session.updatePostStepProgress(
          this.phase,
          this.raceConfig,
          this.sceneService,
          this.selectedLivery,
          this.callbacks.onRaceFinished
        );
      }

      if (this.session.physics.barrierImpactStrength > 0.1) {
        const wallLat = this.session.physics.vehicle?.lateralOffsetM ?? 0;
        const wallSideBias = wallLat === 0 ? 0 : Math.sign(wallLat) * 0.72;
        this.cameraRig.addShake(this.session.physics.barrierImpactStrength * 0.45);
        this.audioService.playImpact(this.session.physics.barrierImpactStrength, wallSideBias);
        this.inputService.triggerRumble(
          Math.min(1, this.session.physics.barrierImpactStrength),
          Math.min(1, this.session.physics.barrierImpactStrength * 0.85),
          140
        );
      }

      if (this.phase === 'racing' && this.ffbMod && this.ffbMod.getFfbDeviceStatus().connected) {
        const v = this.session.physics.vehicle;
        const steerRad = this.session.physics.steerAngle;
        const steerRate = (steerRad - this.prevFfbSteerRad) / Math.max(0.004, dt);
        this.prevFfbSteerRad = steerRad;
        const ffbRes = this.ffbMod.computeSteeringFeedbackTorqueNm({
          frontLeftSlipRad: v.wheels[0].slipAngleRad,
          frontRightSlipRad: v.wheels[1].slipAngleRad,
          frontLeftLoadN: v.wheels[0].normalLoadN,
          frontRightLoadN: v.wheels[1].normalLoadN,
          speedMs: v.forwardSpeedMs,
          steerAngleRad: steerRad,
          maxSteerRad: 0.48,
          steerRateRadS: steerRate,
          onCurb: this.session.physics.onCurb,
          barrierImpactStrength: this.session.physics.barrierImpactStrength,
          ffbGain: this.settings.ffbGain,
          ffbDamper: this.settings.ffbDamper,
          ffbInvert: this.settings.ffbInvert,
          simTimeMs: this.session.clock.getSimTimeMs(),
        });
        void this.ffbMod.sendFfbTorque(ffbRes.normalized);
      } else {
        this.prevFfbSteerRad = this.session.physics.steerAngle;
      }

      const timeSec = now * 0.001;
      if (this.phase === 'racing' && !this.session.raceControl.state.raceStarted) {
        this.gridIntroElapsedSec += Math.min(dt, 0.05);
        if (
          Math.abs(sampledInput.steer) > 0.12 ||
          sampledInput.throttle > 0.25 ||
          sampledInput.brake > 0.25
        ) {
          this.gridIntroSkipped = true;
        }
      }
      const liveWeather = this.session.effectiveWeather ?? this.raceConfig.weather;
      this.sceneService.syncFrameVisuals({
        nowMs: now,
        dt,
        timeSec,
        alpha: simAlpha,
        phase: this.phase,
        cameraMode: this.cameraMode,
        flagState: this.session.raceControl.state.flagState,
        raceConfig: this.raceConfig,
        effectiveWeather: liveWeather,
        physics: this.session.physics,
        camPos: this.rendererHost.camera.position,
      });

      this.updateCamera(Math.min(dt, 0.05), timeSec);

      this.rendererHost.camera.getWorldDirection(this.camForwardScratch);
      const audioLive = this.phase === 'racing' && !this.paused;
      this.audioService.syncFrame({
        nowMs: now,
        audioLive,
        raceStarted: this.session.raceControl.state.raceStarted,
        gear: this.session.physics.gear,
        rpmRatio: this.session.physics.rpmRatio,
        throttleAmount: this.session.physics.throttleAmount,
        speedMs: this.session.physics.speedMs,
        slipAmount: this.session.physics.slipAmount,
        onCurb: this.session.physics.onCurb,
        ersActive: this.session.physics.ersActive,
        drsOpen: this.session.physics.drsOpen,
        slipstreamGainKmh: this.session.physics.slipstreamGainKmh,
        inPitLane: Boolean(this.session.physics.vehicle?.inPitLane || this.session.physics.pitting),
        pitLimiterActive: this.session.physics.pitLimiterActive,
        weather: liveWeather,
        surface: this.session.physics.vehicle?.surface,
        cameraMode: this.cameraMode,
        phase: this.phase,
        raceMode: this.raceConfig.mode,
        rivalsVisible: this.sceneService.rivalField.group.visible,
        rivalVehicles: this.sceneService.rivalField.getVehicles(),
        camPos: this.rendererHost.camera.position,
        camForward: this.camForwardScratch,
        playerPos: this.session.physics.position,
        playerForward: this.session.physics.forward,
        particles: this.sceneService.particles,
        inputService: this.inputService,
        track: this.sceneService.currentTrack,
      });

      const emitInterval = this.device.isMobileOrTablet ? 0.1 : 0.066;
      this.hudEmitAccum += Math.min(dt, 0.05);
      if (this.phase !== 'home' && this.hudEmitAccum >= emitInterval) {
        this.hudEmitAccum = 0;
        this.emitTelemetry(false);
      }
    } else if (isPausedRace) {
      this.audioService.updatePaused();
    }

    const wpRender = resolveWeatherProfile(this.session.effectiveWeather ?? this.raceConfig.weather);
    const biomeRender = this.sceneService.currentTrack
      ? getCircuitVenueProfile(this.sceneService.currentTrack.circuit).biome
      : undefined;
    const heatHaze =
      biomeRender === 'desert' && !wpRender.isWet && this.sceneService.skyRig.nightFactor < 0.35
        ? 1.0 - this.sceneService.skyRig.nightFactor / 0.35
        : 0;
    this.rendererHost.renderFrame({
      trackHandle: this.sceneService.trackHandle,
      wetness: wpRender.wetness,
      rainIntensity: wpRender.rainIntensity,
      nightFactor: this.sceneService.skyRig.nightFactor,
      heatHaze,
      speedMs: this.session.physics.speedMs,
      timeSec: now * 0.001,
      playerY: this.session.physics.position.y,
      playerPos: this.session.physics.position,
      playerForward: this.session.physics.forward,
      playerQuat: this.session.physics.quaternion,
      settings: this.settings,
      device: this.device,
      phase: this.phase,
      hudHidden: this.hudHidden,
    });

    if (this.perfSampler) {
      this.perfSampler.recordFrame(rawDtMs, frameSimSteps);
    }

    if (this.phase === 'menu' && this.device.isMobileOrTablet && this.menuSettleFrames <= 0) {
      this.tickActive = false;
      return;
    }

    if (this.rendererHost.isSoftwareGl) {
      this.rendererHost.afterDraw(
        () => this.disposed,
        (id) => {
          this.frameId = id;
        },
        this.tick
      );
    } else {
      this.frameId = requestAnimationFrame(this.tick);
    }
  };

  public dispose(): void {
    this.disposed = true;
    this.tickActive = false;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);
    if (this.initialCircuitTimer !== null) {
      clearTimeout(this.initialCircuitTimer);
      this.initialCircuitTimer = null;
    }

    window.removeEventListener('resize', this.handleResize);
    window.removeEventListener('orientationchange', this.handleResize);
    window.visualViewport?.removeEventListener('resize', this.handleResize);
    document.removeEventListener('visibilitychange', this.handleVisibilityChange);
    window.removeEventListener('jackrace-ffb-connected', this.handleFfbConnected);
    if (this.ffbMod?.getFfbDeviceStatus().connected) {
      void this.ffbMod.sendFfbTorque(0, true);
    }

    this.inputService.dispose();
    this.sceneService.dispose();
    this.audioService.dispose();
    this.rendererHost.dispose();
  }
}
