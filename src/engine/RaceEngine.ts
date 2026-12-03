import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { getCarEraSpec } from '../data/cars';
import { CIRCUITS, LIVERIES } from '../data/circuits';
import { DEFAULT_RACE_CONFIG, DEFAULT_SETTINGS } from '../services/settingsStorage';
import { loadTrackData } from '../services/trackLoader';
import {
  CameraMode,
  CarEraId,
  CircuitMeta,
  DriverStanding,
  GamePhase,
  GameSettings,
  HudTelemetry,
  LiveryOption,
  RaceConfig,
  RaceResultsSummary,
  SteeringSensitivity,
  TimePreset,
  TrackData,
} from '../types/racing';
import { DriverCoachSystem } from './ai/driverCoach';
import { RaceEngineerSystem } from './ai/raceEngineer';
import { TrackEvolutionField } from './ai/trackEvolution';
import { TrackLearningAnalyzer } from './ai/trackLearningAnalyzer';
import { AiFieldManager } from './aiField';
import { ProceduralAudioEngine } from './audioEngine';
import { CarInputState, F1PhysicsController, TrafficWakeContext } from './carPhysics';
import { createF1Car, F1CarRig } from './f1CarBuilder';
import { createGlbF1CarRig, preloadCarGlb } from './glbCarRig';
import {
  getDeviceProfile,
  getRecommendedPixelRatio,
  shouldEnableShadows,
  shouldUseAntialias,
} from './deviceProfile';
import { RaceParticleSystem } from './particleSystem';
import { createProceduralTextures, ProceduralTexturePack } from './proceduralTextures';
import { createSkyAndLighting, SkyLightingRig } from './skyAndLighting';
import { TrackAssetPool } from './trackAssetPool';
import { buildTrackScene, TrackSceneHandle } from './trackMeshBuilder';

const CAMERA_MODES: CameraMode[] = ['Chase', 'T-cam', 'Cockpit', 'Hood', 'TV Pod', 'Top', 'Map'];
const TIME_PRESETS: TimePreset[] = ['Auto', 'Dawn', 'Day', 'Dusk', 'Night'];

const _camDesiredPos = new THREE.Vector3();
const _camDesiredLook = new THREE.Vector3();
const _camCurrentPos = new THREE.Vector3();
const _camCurrentLook = new THREE.Vector3();
const _carRight = new THREE.Vector3();
const _carUp = new THREE.Vector3();

export interface RaceEngineCallbacks {
  onTelemetry: (t: HudTelemetry) => void;
  onTrackLoaded: (track: TrackData) => void;
  onRaceFinished: (summary: RaceResultsSummary) => void;
  onSettingsSync: (patch: {
    cameraMode?: CameraMode;
    timePreset?: TimePreset;
    steeringSensitivity?: SteeringSensitivity;
    phase?: GamePhase;
    paused?: boolean;
    hudHidden?: boolean;
    muted?: boolean;
    autopilot?: boolean;
    ghostEnabled?: boolean;
  }) => void;
  onContextLost: (lost: boolean) => void;
}

export class RaceEngine {
  private container: HTMLElement;
  private callbacks: RaceEngineCallbacks;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private mirrorCamera: THREE.PerspectiveCamera;
  private isSoftwareGl: boolean;
  private textures: ProceduralTexturePack;
  private skyRig: SkyLightingRig;
  private playerCar: F1CarRig;
  private ghostCar: F1CarRig;
  private aiField: AiFieldManager;
  private particles: RaceParticleSystem;
  private physics = new F1PhysicsController();
  private audio = new ProceduralAudioEngine();
  private trackEvolution = new TrackEvolutionField();
  private raceEngineer = new RaceEngineerSystem();
  private driverCoach = new DriverCoachSystem();
  private trackLearning = new TrackLearningAnalyzer();
  private trafficWake: TrafficWakeContext = {
    frontGapM: Infinity,
    frontRelLatM: 0,
    frontClosingMs: 0,
    rearGapM: Infinity,
    leftClearNorm: 1,
    rightClearNorm: 1,
  };

  private trackHandle: TrackSceneHandle | null = null;
  private currentTrack: TrackData | null = null;
  private loadingCircuitId: string | null = null;
  private playerCarLoadSeq = 0;

  private phase: GamePhase = 'home';
  private paused = false;
  private homeOrbitAngle = 0.72;
  private homeOrbitPauseTimer = 0;
  private cameraMode: CameraMode = 'Chase';
  private timePreset: TimePreset = 'Auto';
  private hudHidden = false;
  private cameraInitialized = false;
  private cameraShake = 0;

  private settings: GameSettings = structuredClone(DEFAULT_SETTINGS);
  private raceConfig: RaceConfig = structuredClone(DEFAULT_RACE_CONFIG);
  private selectedLivery: LiveryOption = LIVERIES[0];
  private qualifiedGridSlot = 0; // P1 by default, updated if Qualifying completes

  // Grand Prix 5-Light Start Sequence & Lap/End Banners
  private startLightsCount = -1; // 0..5 during countdown, -1 = GO
  private countdownTimer = 0;
  private raceStarted = true;
  private resultsTriggered = false;
  private lapEventSeq = 0;
  private lapEventKind: 'start' | 'lap' | 'final' | 'finish' | null = null;
  private lapEventTitle: string | null = null;
  private lapEventSub: string | null = null;
  private lastHandledLapTrigger = 0;
  private prevPlayerPos = 1;
  private overtakesCount = 0;

  // Input channels (keyboard + touch/wheel + gamepad + gyro)
  private heldKeys = new Set<string>();
  private analogInput = {
    active: false,
    steer: 0,
    throttle: 0,
    brake: 0,
    ersBoost: false,
    drsToggle: false,
  };
  private touchButtons = {
    throttle: false,
    brake: false,
    steerLeft: false,
    steerRight: false,
    ersBoost: false,
    drsToggle: false,
  };
  private gyroSteer = 0;
  private gamepadConnected = false;
  private prevGamepadCamBtn = false;

  private frameId = 0;
  private disposed = false;
  private tickActive = false;
  private tabHidden = false;
  private device = getDeviceProfile();
  private viewportWidth = 1024;
  private viewportHeight = 768;
  private lastVpW = -1;
  private lastVpH = -1;
  private scissorActive = false;
  private lastMirrorAspect = -1;
  private menuSettleFrames = 2;
  private lastMenuRenderMs = 0;
  private gamepadPollCounter = 0;
  private lastBriefUpdateMs = -2000;
  private cachedEngineerBrief = '';
  private lastCameraFov = 62;
  private lastTime = performance.now();
  private hudEmitAccum = 0;

  private trackAssetPool = new TrackAssetPool();
  private idleTelemetryHandle: number | null = null;
  private idleTelemetryIsRic = false;
  private idleTelemetryPending = false;
  private idleEmitPending = false;
  private cachedStandings: DriverStanding[] = [];
  private cachedPlayerPosition = 1;
  private cachedEngineerSnap = {
    lapNumber: 1,
    totalLaps: 3,
    raceMode: 'grandprix' as RaceConfig['mode'],
    tireCompound: 'Medium' as RaceConfig['tireCompound'],
    tireWear: 100,
    tireTempC: 85,
    weather: 'Dry' as RaceConfig['weather'],
    ersEnergy: 100,
    drsAvailable: false,
    playerPosition: 1,
    standings: [] as DriverStanding[],
    trackRubberPct: 0,
    grooveBonusPct: 0,
    surfaceDrynessPct: 100,
    dirtyAirLossPct: 0,
    slipstreamGainKmh: 0,
    coachTip: '',
  };
  private cachedAiTelemetry: HudTelemetry['aiTelemetry'] = {
    tireTempC: 85,
    tirePeakWindowPct: 100,
    dirtyAirLossPct: 0,
    slipstreamGainKmh: 0,
    trackRubberPct: 0,
    grooveGripBonusPct: 0,
    surfaceDrynessPct: 100,
    lapsToCliff: null,
    pitWindowLabel: 'Optimal',
    engineerBrief: '',
    driverSkillScore: 75,
    coachTip: '',
    copilotInterventionPct: 0,
    aiInferenceMs: 0,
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
    brakingAssist: DEFAULT_SETTINGS.brakingAssist,
    copilotAssist: DEFAULT_SETTINGS.copilotAssist,
    weather: DEFAULT_RACE_CONFIG.weather,
    carSetup: DEFAULT_SETTINGS.carSetup,
    aiTuning: DEFAULT_SETTINGS.aiTuning,
  };
  private learnStepScratch = {
    aiDriving: false,
    stepMeters: 0,
    speedKmh: 0,
    tireTempC: 85,
    slipAmount: 0,
    brakingHard: false,
    onCurb: false,
    inCorner: false,
    dirtyAirLossPct: 0,
    slipstreamGainKmh: 0,
    trackRubberPct: 0,
    dt: 0,
  };

  constructor(container: HTMLElement, callbacks: RaceEngineCallbacks) {
    this.container = container;
    this.callbacks = callbacks;

    this.isSoftwareGl = (() => {
      try {
        const gl = document.createElement('canvas').getContext('webgl2');
        if (!gl) return true;
        const ext = gl.getExtension('WEBGL_debug_renderer_info');
        const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
        const gpu = String(gl.getParameter(param));
        gl.getExtension('WEBGL_lose_context')?.loseContext();
        return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
      } catch {
        return true;
      }
    })();

    this.renderer = new THREE.WebGLRenderer({
      antialias: shouldUseAntialias(this.isSoftwareGl, this.device),
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.1;
    this.renderer.setPixelRatio(getRecommendedPixelRatio('Auto', this.isSoftwareGl, this.device));
    this.viewportWidth = container.clientWidth || window.innerWidth;
    this.viewportHeight = Math.max(1, container.clientHeight || window.innerHeight);
    this.renderer.setSize(this.viewportWidth, this.viewportHeight);
    this.renderer.shadowMap.enabled = shouldEnableShadows('Auto', this.isSoftwareGl, this.device);
    this.renderer.shadowMap.type = this.device.isMobileOrTablet
      ? THREE.BasicShadowMap
      : THREE.PCFSoftShadowMap;

    const canvas = this.renderer.domElement;
    canvas.style.display = 'block';
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    container.appendChild(canvas);

    canvas.addEventListener('webglcontextlost', this.handleContextLost);
    canvas.addEventListener('webglcontextrestored', this.handleContextRestored);

    this.scene = new THREE.Scene();

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const roomEnv = new RoomEnvironment();
    this.scene.environment = pmrem.fromScene(roomEnv, 0.04).texture;
    roomEnv.dispose();
    pmrem.dispose();

    const aspect = this.viewportWidth / this.viewportHeight;
    this.camera = new THREE.PerspectiveCamera(62, aspect, 0.15, 7500);
    this.lastCameraFov = 62;
    this.mirrorCamera = new THREE.PerspectiveCamera(58, 3.2, 0.2, 1200);

    this.textures = createProceduralTextures(this.renderer.capabilities.getMaxAnisotropy());
    this.skyRig = createSkyAndLighting(this.scene, this.isSoftwareGl);
    this.skyRig.applyPreset(this.timePreset, this.renderer, this.raceConfig.weather);

    this.playerCar = createF1Car(this.selectedLivery, this.textures, false, this.raceConfig.carEra, '16');
    this.ghostCar = createF1Car(this.selectedLivery, this.textures, true, this.raceConfig.carEra, '16', true);
    this.ghostCar.group.visible = false;

    this.aiField = new AiFieldManager(this.textures, this.raceConfig.carEra);
    this.particles = new RaceParticleSystem(this.textures);

    this.scene.add(
      this.playerCar.group,
      this.ghostCar.group,
      this.aiField.group,
      this.particles.group
    );

    window.addEventListener('resize', this.handleResize);
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('blur', this.handleWindowBlur);
    window.addEventListener('deviceorientation', this.handleDeviceOrientation);
    window.addEventListener('gamepadconnected', this.handleGamepadChange);
    window.addEventListener('gamepaddisconnected', this.handleGamepadChange);
    document.addEventListener('visibilitychange', this.handleVisibilityChange);

    const monza = CIRCUITS.find((c) => c.id === 'it-1922') ?? CIRCUITS[0];
    void this.selectCircuit(monza);
    void preloadCarGlb();
    if (this.raceConfig.carEra === '2026') {
      void this.loadGlbPlayerCar('2026');
    }

    this.lastTime = performance.now();
    this.tabHidden = typeof document !== 'undefined' ? document.hidden : false;
    this.ensureTickRunning();
  }

  private ensureTickRunning(): void {
    if (this.disposed || this.tickActive || this.tabHidden) return;
    this.tickActive = true;
    this.lastTime = performance.now();
    if (this.isSoftwareGl) {
      this.afterDraw(this.tick);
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
    this.audio.setVolumes(next.masterVolume, next.engineVolume, next.sfxVolume);

    if (!this.isSoftwareGl) {
      this.renderer.setPixelRatio(
        getRecommendedPixelRatio(next.graphicsQuality, this.isSoftwareGl, this.device)
      );
      this.renderer.shadowMap.enabled = shouldEnableShadows(
        next.graphicsQuality,
        this.isSoftwareGl,
        this.device
      );
    }
    this.skyRig.setShadowQuality(next.graphicsQuality);
    if (this.phase === 'menu') this.wakeMenuBackdrop();
  }

  public applyRaceConfig(cfg: RaceConfig): void {
    const weatherChanged = cfg.weather !== this.raceConfig.weather;
    const eraChanged =
      cfg.carEra !== this.raceConfig.carEra || cfg.carVariantId !== this.raceConfig.carVariantId;
    this.raceConfig = cfg;
    this.physics.tireCompound = cfg.tireCompound;
    this.physics.totalLaps = cfg.totalLaps;
    this.physics.raceMode = cfg.mode;
    this.physics.carEra = cfg.carEra;
    this.physics.carVariantId = cfg.carVariantId;

    if (eraChanged) {
      this.rebuildPlayerCar(cfg.carEra, cfg.carVariantId);
      this.aiField.setEra(cfg.carEra, this.textures);
    }
    this.playerCar.setTireCompound(cfg.tireCompound);
    this.audio.setVoice(getCarEraSpec(cfg.carEra).audioVoice);

    if (weatherChanged) {
      this.skyRig.applyPreset(this.timePreset, this.renderer, cfg.weather);
      this.trackHandle?.setWetMode(cfg.weather === 'Wet');
      this.syncTrackAtmosphere();
      this.trackEvolution.reset(cfg.weather);
    }
    if (this.phase === 'menu') this.wakeMenuBackdrop();
  }

  private async loadGlbPlayerCar(eraId: CarEraId): Promise<void> {
    const seq = ++this.playerCarLoadSeq;
    try {
      const glbRig = await createGlbF1CarRig(
        this.selectedLivery,
        this.textures,
        eraId,
        this.renderer.capabilities.getMaxAnisotropy()
      );
      if (this.disposed || seq !== this.playerCarLoadSeq) {
        glbRig.dispose();
        return;
      }
      glbRig.setTireCompound(this.raceConfig.tireCompound);
      glbRig.group.position.copy(this.playerCar.group.position);
      glbRig.group.quaternion.copy(this.playerCar.group.quaternion);
      this.scene.remove(this.playerCar.group);
      this.playerCar.dispose();
      this.playerCar = glbRig;
      this.scene.add(this.playerCar.group);
      if (this.phase === 'menu') this.wakeMenuBackdrop();
    } catch {
      // Fall back to procedural F1 rig if GLB fails to load
    }
  }

  private rebuildPlayerCar(eraId: CarEraId, variantId?: string): void {
    ++this.playerCarLoadSeq;
    const eraSpec = getCarEraSpec(eraId);
    const variant = eraSpec.variants.find((v) => v.id === variantId) ?? eraSpec.variants[0];
    const num = variant?.number ?? '16';

    this.scene.remove(this.playerCar.group, this.ghostCar.group);
    this.playerCar.dispose();
    this.ghostCar.dispose();

    this.playerCar = createF1Car(this.selectedLivery, this.textures, false, eraId, num);
    this.playerCar.setTireCompound(this.raceConfig.tireCompound);
    this.ghostCar = createF1Car(this.selectedLivery, this.textures, true, eraId, num, true);
    this.ghostCar.group.visible = false;
    this.scene.add(this.playerCar.group, this.ghostCar.group);

    if (eraId === '2026') {
      void this.loadGlbPlayerCar('2026');
    }
  }

  public async selectCircuit(circuit: CircuitMeta): Promise<void> {
    this.loadingCircuitId = circuit.id;
    const track = await loadTrackData(circuit);
    if (this.disposed || this.loadingCircuitId !== circuit.id) return;

    if (this.trackHandle) {
      this.scene.remove(this.trackHandle.group);
      this.trackHandle.dispose();
      this.trackHandle = null;
    }

    this.currentTrack = track;
    this.trackHandle = buildTrackScene(track, this.textures, this.trackAssetPool);
    this.trackHandle.setNightModeFactor(this.skyRig.nightFactor);
    this.trackHandle.setWetMode(this.raceConfig.weather === 'Wet');
    this.syncTrackAtmosphere();
    this.scene.add(this.trackHandle.group);

    this.qualifiedGridSlot = 0;
    this.setupSession(this.phase === 'menu', this.phase === 'home');
    this.callbacks.onTrackLoaded(track);
    this.emitTelemetry(true);
    if (this.phase === 'menu') this.wakeMenuBackdrop();
  }

  private setupSession(inMenuAttract: boolean, inHomeShowroom = false): void {
    if (!this.currentTrack) return;

    this.physics.carEra = this.raceConfig.carEra;
    this.physics.carVariantId = this.raceConfig.carVariantId;
    this.physics.attachTrack(
      this.currentTrack,
      inMenuAttract,
      this.raceConfig.mode,
      this.raceConfig.totalLaps,
      this.raceConfig.tireCompound
    );
    this.trackEvolution.reset(this.raceConfig.weather);
    this.raceEngineer.reset(this.raceConfig.tireCompound);
    this.driverCoach.reset();
    this.trackLearning.startCircuit(this.currentTrack.circuit.id);
    this.playerCar.setTireCompound(this.raceConfig.tireCompound);

    const showAi = !inHomeShowroom && (this.raceConfig.mode === 'grandprix' || inMenuAttract);
    this.aiField.setVisible(showAi);
    if (showAi) {
      const slot = inMenuAttract ? 0 : this.qualifiedGridSlot;
      this.aiField.setupGrid(
        this.currentTrack,
        this.raceConfig.difficulty,
        this.raceConfig.totalLaps,
        slot
      );
      if (!inMenuAttract) {
        this.physics.resetToGrid(slot * 7.5);
      }
    }

    this.resultsTriggered = false;
    this.paused = false;
    this.lastHandledLapTrigger = 0;
    this.prevPlayerPos = this.qualifiedGridSlot + 1;
    this.overtakesCount = 0;

    if (!inMenuAttract && !inHomeShowroom && this.raceConfig.mode === 'grandprix') {
      // 5-Red-Light Countdown
      this.startLightsCount = 1;
      this.countdownTimer = 0;
      this.raceStarted = false;
      this.lapEventKind = null;
      this.lapEventTitle = null;
      this.lapEventSub = null;
      this.trackHandle?.setStartLights(1);
      this.audio.playStartLightBeep(false);
    } else {
      this.startLightsCount = -1;
      this.raceStarted = true;
      this.trackHandle?.setStartLights(0);
      if (!inMenuAttract && !inHomeShowroom) {
        this.triggerLapEvent(
          'start',
          this.raceConfig.mode === 'qualifying' ? 'QUALIFYING START' : 'SESSION START',
          `${this.currentTrack.circuit.name} · Green Flag`
        );
      } else {
        this.lapEventKind = null;
        this.lapEventTitle = null;
        this.lapEventSub = null;
      }
    }

    this.cameraInitialized = false;
  }

  private triggerLapEvent(
    kind: 'start' | 'lap' | 'final' | 'finish',
    title: string,
    sub: string | null
  ): void {
    this.lapEventSeq++;
    this.lapEventKind = kind;
    this.lapEventTitle = title;
    this.lapEventSub = sub;
  }

  public setPaused(paused: boolean): void {
    if (this.phase !== 'racing') return;
    this.paused = paused;
    if (paused) {
      this.clearInputs();
      this.trackLearning.flush();
    } else {
      this.lastTime = performance.now();
    }
    this.callbacks.onSettingsSync({ paused });
    this.emitTelemetry(true);
  }

  public togglePause(): void {
    this.setPaused(!this.paused);
  }

  public openHome(): void {
    this.phase = 'home';
    this.paused = false;
    this.trackLearning.flush();
    this.clearInputs();
    this.setupSession(false, true);
    this.callbacks.onSettingsSync({ phase: 'home', paused: false, autopilot: false });
    this.emitTelemetry(true);
    this.ensureTickRunning();
  }

  public nudgeHomeOrbit(deltaRad: number): void {
    if (this.phase !== 'home') return;
    this.homeOrbitAngle += deltaRad;
    this.homeOrbitPauseTimer = 2.6;
  }

  public startRace(): void {
    this.audio.unlock();
    this.phase = 'racing';
    this.paused = false;
    this.setupSession(false, false);
    this.callbacks.onSettingsSync({ phase: 'racing', paused: false, autopilot: false });
    this.emitTelemetry(true);
    this.ensureTickRunning();
  }

  public openMenu(): void {
    this.phase = 'menu';
    this.paused = false;
    this.trackLearning.flush();
    this.clearInputs();
    this.setupSession(true, false);
    this.callbacks.onSettingsSync({ phase: 'menu', paused: false, autopilot: true });
    this.emitTelemetry(true);
    this.wakeMenuBackdrop();
  }

  public setSteeringSensitivity(val: SteeringSensitivity): void {
    this.physics.steeringSensitivity = val;
    this.callbacks.onSettingsSync({ steeringSensitivity: val });
  }

  private syncTrackAtmosphere(): void {
    this.trackHandle?.setAtmosphere(
      this.skyRig.horizonColor,
      this.skyRig.sunDirection,
      this.skyRig.sunColor,
      this.skyRig.nightFactor
    );
  }

  public setTimePreset(preset: TimePreset): void {
    this.timePreset = preset;
    this.skyRig.applyPreset(preset, this.renderer, this.raceConfig.weather);
    this.trackHandle?.setNightModeFactor(this.skyRig.nightFactor);
    this.syncTrackAtmosphere();
    this.callbacks.onSettingsSync({ timePreset: preset });
    if (this.phase === 'menu') this.wakeMenuBackdrop();
  }

  public setCameraMode(mode: CameraMode): void {
    this.cameraMode = mode;
    this.cameraInitialized = false;
    this.callbacks.onSettingsSync({ cameraMode: mode });
  }

  public setLivery(livery: LiveryOption): void {
    this.selectedLivery = livery;
    this.playerCar.setLivery(livery);
    if (this.phase === 'menu') this.wakeMenuBackdrop();
  }

  public toggleMute(): void {
    this.audio.unlock();
    const muted = this.audio.toggleMute();
    this.callbacks.onSettingsSync({ muted });
    this.emitTelemetry(true);
  }

  public toggleAutopilot(): void {
    this.audio.unlock();
    this.physics.autopilot = !this.physics.autopilot;
    this.callbacks.onSettingsSync({ autopilot: this.physics.autopilot });
    this.emitTelemetry(true);
  }

  public toggleGhost(): void {
    this.physics.ghostEnabled = !this.physics.ghostEnabled;
    this.callbacks.onSettingsSync({ ghostEnabled: this.physics.ghostEnabled });
    this.emitTelemetry(true);
  }

  public triggerPitStop(): void {
    if (this.physics.triggerPitStop(this.raceConfig.tireCompound)) {
      this.audio.playPitWheelGun();
    }
  }

  public resetCar(): void {
    this.setupSession(false);
    this.emitTelemetry(true);
  }

  public askPitWall(query: string): string {
    const standings =
      this.raceConfig.mode === 'grandprix' || this.phase === 'menu'
        ? this.getCurrentStandings()
        : [];
    const playerStanding = standings.find((s) => s.isPlayer);
    const coachSnap = this.driverCoach.getSnapshot(this.physics.copilotInterventionPct);
    return this.raceEngineer.answerPitWallQuery(query, {
      lapNumber: Math.max(1, this.physics.lapNumber),
      totalLaps: this.raceConfig.totalLaps,
      raceMode: this.raceConfig.mode,
      tireCompound: this.physics.tireCompound,
      tireWear: this.physics.tireWear,
      tireTempC: this.physics.tireTempC,
      weather: this.raceConfig.weather,
      ersEnergy: this.physics.ersEnergy,
      drsAvailable: this.physics.drsAvailable,
      playerPosition: playerStanding?.position ?? 1,
      standings,
      trackRubberPct: this.physics.trackRubberPct,
      grooveBonusPct: this.physics.grooveGripBonusPct,
      surfaceDrynessPct: this.physics.surfaceDrynessPct,
      dirtyAirLossPct: this.physics.dirtyAirLossPct,
      slipstreamGainKmh: this.physics.slipstreamGainKmh,
      coachTip: coachSnap.coachTip,
    });
  }

  public setTouchInput(patch: Partial<typeof this.touchButtons>): void {
    this.audio.unlock();
    Object.assign(this.touchButtons, patch);
  }

  public setAnalogInput(patch: Partial<typeof this.analogInput>): void {
    this.audio.unlock();
    Object.assign(this.analogInput, patch);
  }

  private handleContextLost = (e: Event) => {
    e.preventDefault();
    this.callbacks.onContextLost(true);
  };

  private handleContextRestored = () => {
    this.callbacks.onContextLost(false);
  };

  private handleGamepadChange = () => {
    const pads = navigator.getGamepads?.() ?? [];
    this.gamepadConnected = Array.from(pads).some((p) => Boolean(p && p.connected));
  };

  private handleDeviceOrientation = (e: DeviceOrientationEvent) => {
    if (this.settings.controlScheme !== 'tilt') return;
    const gamma = e.gamma ?? 0; // -90..90 deg tilt
    this.gyroSteer = THREE.MathUtils.clamp(-gamma / 34, -1, 1);
  };

  private handleVisibilityChange = () => {
    this.tabHidden = typeof document !== 'undefined' ? document.hidden : false;
    if (this.tabHidden) {
      this.clearInputs();
      this.tickActive = false;
      this.cancelIdleAiTelemetry();
      cancelAnimationFrame(this.frameId);
      clearTimeout(this.frameId);
    } else {
      this.lastTime = performance.now();
      this.ensureTickRunning();
    }
  };

  private handleResize = () => {
    if (this.disposed) return;
    const w = this.container.clientWidth || window.innerWidth;
    const h = Math.max(1, this.container.clientHeight || window.innerHeight);
    if (w === this.viewportWidth && h === this.viewportHeight) return;
    this.viewportWidth = w;
    this.viewportHeight = h;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    this.lastVpW = w;
    this.lastVpH = h;
    if (this.phase === 'menu') this.wakeMenuBackdrop();
  };

  private clearInputs(): void {
    this.heldKeys.clear();
    this.analogInput = {
      active: false,
      steer: 0,
      throttle: 0,
      brake: 0,
      ersBoost: false,
      drsToggle: false,
    };
    this.touchButtons = {
      throttle: false,
      brake: false,
      steerLeft: false,
      steerRight: false,
      ersBoost: false,
      drsToggle: false,
    };
  }

  private handleWindowBlur = () => {
    this.clearInputs();
  };

  private handleKeyDown = (e: KeyboardEvent) => {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
    this.audio.unlock();

    this.heldKeys.add(e.code);

    const kb = this.settings.keyBindings;
    if (
      e.code === kb.throttle ||
      e.code === kb.brake ||
      e.code === kb.steerLeft ||
      e.code === kb.steerRight ||
      e.code === kb.handbrake
    ) {
      if (this.phase === 'racing') {
        e.preventDefault();
      }
    }

    if (e.repeat) return;

    if (e.code === 'Escape' && this.phase === 'racing') {
      e.preventDefault();
      this.togglePause();
      return;
    }

    if (e.code === kb.camera || e.code === 'KeyC') {
      const next = CAMERA_MODES[(CAMERA_MODES.indexOf(this.cameraMode) + 1) % CAMERA_MODES.length];
      this.setCameraMode(next);
    } else if (e.code === 'KeyT') {
      const next = TIME_PRESETS[(TIME_PRESETS.indexOf(this.timePreset) + 1) % TIME_PRESETS.length];
      this.setTimePreset(next);
    } else if (e.code === kb.reset && this.phase === 'racing') {
      this.resetCar();
    } else if (e.code === kb.pit && this.phase === 'racing') {
      this.triggerPitStop();
    } else if (e.code === 'KeyP' && this.phase === 'racing') {
      this.toggleAutopilot();
    } else if (e.code === 'KeyG') {
      this.toggleGhost();
    } else if (e.code === 'BracketLeft') {
      const next = Math.max(1, this.physics.steeringSensitivity - 1) as SteeringSensitivity;
      this.setSteeringSensitivity(next);
    } else if (e.code === 'BracketRight') {
      const next = Math.min(5, this.physics.steeringSensitivity + 1) as SteeringSensitivity;
      this.setSteeringSensitivity(next);
    } else if (e.code === 'KeyM') {
      this.toggleMute();
    } else if (e.code === 'KeyH' && this.phase === 'racing') {
      this.hudHidden = !this.hudHidden;
      this.callbacks.onSettingsSync({ hudHidden: this.hudHidden });
      this.emitTelemetry(true);
    }
  };

  private handleKeyUp = (e: KeyboardEvent) => {
    this.heldKeys.delete(e.code);
  };

  private gatherInputState(): CarInputState {
    const kb = this.settings.keyBindings;

    let throttle =
      this.heldKeys.has(kb.throttle) ||
      this.heldKeys.has('KeyW') ||
      this.heldKeys.has('ArrowUp') ||
      this.touchButtons.throttle
        ? 1
        : 0;
    let brake =
      this.heldKeys.has(kb.brake) ||
      this.heldKeys.has('KeyS') ||
      this.heldKeys.has('ArrowDown') ||
      this.touchButtons.brake
        ? 1
        : 0;
    let steer = 0;
    if (
      this.heldKeys.has(kb.steerLeft) ||
      this.heldKeys.has('KeyA') ||
      this.heldKeys.has('ArrowLeft') ||
      this.touchButtons.steerLeft
    ) {
      steer += 1;
    }
    if (
      this.heldKeys.has(kb.steerRight) ||
      this.heldKeys.has('KeyD') ||
      this.heldKeys.has('ArrowRight') ||
      this.touchButtons.steerRight
    ) {
      steer -= 1;
    }

    let handbrake = this.heldKeys.has(kb.handbrake) || this.heldKeys.has('Space');
    let ersBoost = this.heldKeys.has(kb.ers) || this.heldKeys.has('KeyE') || this.touchButtons.ersBoost;
    let drsToggle = this.heldKeys.has(kb.drs) || this.touchButtons.drsToggle;

    // Virtual Steering Wheel analog override
    if (this.analogInput.active) {
      if (Math.abs(this.analogInput.steer) > 0.001) {
        steer = this.analogInput.steer;
      }
      throttle = Math.max(throttle, this.analogInput.throttle);
      brake = Math.max(brake, this.analogInput.brake);
      ersBoost = ersBoost || this.analogInput.ersBoost;
      drsToggle = drsToggle || this.analogInput.drsToggle;
    }

    // Gyroscope steering
    if (this.settings.controlScheme === 'tilt' && Math.abs(this.gyroSteer) > 0.02) {
      steer = this.gyroSteer;
    }

    // Gamepad API polling (active controller or low-frequency fallback check on touch devices)
    const gamepadPollStride = this.device.isMobileOrTablet ? 180 : 60;
    if (this.gamepadConnected || ++this.gamepadPollCounter % gamepadPollStride === 0) {
      const pads = navigator.getGamepads?.();
      if (pads) {
        let found = false;
        for (const pad of pads) {
          if (!pad || !pad.connected) continue;
          found = true;
          this.gamepadConnected = true;
          const axisX = pad.axes[0] ?? 0;
          if (Math.abs(axisX) > 0.05) {
            steer = -axisX;
          } else if (pad.buttons[14]?.pressed) {
            steer = 1;
          } else if (pad.buttons[15]?.pressed) {
            steer = -1;
          }
          const rt = pad.buttons[7]?.value ?? 0;
          const lt = pad.buttons[6]?.value ?? 0;
          if (rt > 0.05) throttle = Math.max(throttle, rt);
          if (lt > 0.05) brake = Math.max(brake, lt);
          if (pad.buttons[0]?.pressed) throttle = 1; // A / Cross
          if (pad.buttons[1]?.pressed) handbrake = true; // B / Circle
          if (pad.buttons[2]?.pressed) ersBoost = true; // X / Square
          const camBtn = Boolean(pad.buttons[3]?.pressed); // Y / Triangle
          if (camBtn && !this.prevGamepadCamBtn) {
            const next = CAMERA_MODES[(CAMERA_MODES.indexOf(this.cameraMode) + 1) % CAMERA_MODES.length];
            this.setCameraMode(next);
          }
          this.prevGamepadCamBtn = camBtn;
          break;
        }
        if (!found) this.gamepadConnected = false;
      }
    }

    return { throttle, brake, steer, handbrake, ersBoost, drsToggle };
  }

  private updateCamera(dt: number): void {
    const p = this.physics.position;
    const f = this.physics.forward;
    const q = this.physics.quaternion;
    const tune = this.settings.cameraTuning;

    _carUp.set(0, 1, 0).applyQuaternion(q);
    _carRight.set(-1, 0, 0).applyQuaternion(q);

    const aspect = Math.max(0.42, this.camera.aspect || 1);
    const isPortrait = aspect < 1.0;
    const portraitBoost =
      aspect < 1.15 ? Math.min(28, (1.15 / Math.max(0.45, aspect) - 1) * 18) : 0;
    const portraitDistMul = isPortrait
      ? THREE.MathUtils.clamp(1.0 + (1.0 - aspect) * 0.65, 1.0, 1.38)
      : 1.0;

    if (this.phase === 'home') {
      if (this.homeOrbitPauseTimer > 0) {
        this.homeOrbitPauseTimer = Math.max(0, this.homeOrbitPauseTimer - dt);
      } else {
        this.homeOrbitAngle += dt * 0.22;
      }
      const dist = isPortrait ? 6.1 * portraitDistMul : 5.65;
      const rightBias = isPortrait ? 0 : 0.92;
      const camX = p.x + Math.sin(this.homeOrbitAngle) * dist - _carRight.x * rightBias;
      const camZ = p.z + Math.cos(this.homeOrbitAngle) * dist - _carRight.z * rightBias;
      _camDesiredPos.set(camX, p.y + (isPortrait ? 1.56 : 1.42), camZ);
      _camDesiredLook
        .copy(p)
        .addScaledVector(_carUp, isPortrait ? 0.42 : 0.45)
        .addScaledVector(_carRight, isPortrait ? 0 : -0.68);
      _camCurrentPos.copy(_camDesiredPos);
      _camCurrentLook.copy(_camDesiredLook);
      const homeFov = 44 + portraitBoost * 0.72;
      if (Math.abs(homeFov - this.lastCameraFov) > 0.02) {
        this.camera.fov = homeFov;
        this.lastCameraFov = homeFov;
        this.camera.updateProjectionMatrix();
      }
      this.camera.position.copy(_camCurrentPos);
      this.camera.lookAt(_camCurrentLook);
      return;
    }

    const speedKmh = Math.abs(this.physics.speedMs) * 3.6;
    const speedRatio = THREE.MathUtils.clamp(speedKmh / 335, 0, 1);

    let targetFov = 62 + tune.fovOffset + portraitBoost;
    let posDamp = 11;
    let lookDamp = 15;

    if (this.cameraMode === 'Chase') {
      targetFov = THREE.MathUtils.lerp(60, 78, speedRatio) + tune.fovOffset + portraitBoost;
      const lateralLag = -this.physics.steerAngle * 2.2;
      _camDesiredPos
        .copy(p)
        .addScaledVector(f, (-6.9 - speedRatio * 0.75) * tune.distanceScale * portraitDistMul)
        .addScaledVector(_carUp, 2.35 * tune.heightScale * (isPortrait ? 1.08 : 1))
        .addScaledVector(_carRight, lateralLag);
      _camDesiredLook
        .copy(p)
        .addScaledVector(f, 11 * tune.lookAheadScale)
        .addScaledVector(_carUp, 0.75);
      posDamp = 10;
      lookDamp = 14;
    } else if (this.cameraMode === 'T-cam') {
      targetFov = THREE.MathUtils.lerp(66, 76, speedRatio) + tune.fovOffset + portraitBoost * 0.78;
      _camDesiredPos.copy(p).addScaledVector(f, -0.22).addScaledVector(_carUp, 1.3);
      _camDesiredLook
        .copy(p)
        .addScaledVector(f, 24 * tune.lookAheadScale)
        .addScaledVector(_carUp, 0.86);
      posDamp = 60;
      lookDamp = 45;
    } else if (this.cameraMode === 'Cockpit') {
      targetFov = THREE.MathUtils.lerp(68, 76, speedRatio) + tune.fovOffset + portraitBoost * 0.78;
      _camDesiredPos.copy(p).addScaledVector(f, 0.04).addScaledVector(_carUp, 0.82);
      _camDesiredLook
        .copy(p)
        .addScaledVector(f, 22 * tune.lookAheadScale)
        .addScaledVector(_carUp, 0.7);
      posDamp = 60;
      lookDamp = 50;
    } else if (this.cameraMode === 'Hood') {
      targetFov = THREE.MathUtils.lerp(70, 82, speedRatio) + tune.fovOffset + portraitBoost * 0.75;
      _camDesiredPos.copy(p).addScaledVector(f, 1.45).addScaledVector(_carUp, 0.56);
      _camDesiredLook.copy(p).addScaledVector(f, 26).addScaledVector(_carUp, 0.42);
      posDamp = 60;
      lookDamp = 55;
    } else if (this.cameraMode === 'TV Pod') {
      targetFov = 54 + tune.fovOffset + portraitBoost;
      _camDesiredPos
        .copy(p)
        .addScaledVector(f, -10.5 * tune.distanceScale * portraitDistMul)
        .addScaledVector(_carUp, 4.2 * tune.heightScale)
        .addScaledVector(_carRight, isPortrait ? 2.4 : 3.8);
      _camDesiredLook.copy(p).addScaledVector(f, 6).addScaledVector(_carUp, 0.5);
      posDamp = 7;
      lookDamp = 12;
    } else if (this.cameraMode === 'Top') {
      targetFov = 54 + tune.fovOffset + portraitBoost * 0.65;
      _camDesiredPos
        .copy(p)
        .addScaledVector(f, -19 * tune.distanceScale * portraitDistMul)
        .addScaledVector(_carUp, 36 * tune.heightScale);
      _camDesiredLook.copy(p).addScaledVector(f, 14);
      posDamp = 8;
      lookDamp = 10;
    } else {
      targetFov = 50 + portraitBoost * 0.5;
      if (this.currentTrack) {
        const b = this.currentTrack.bounds;
        const alt = Math.max(420, b.radius * 2.35) * portraitDistMul;
        _camDesiredPos.set(b.centerX, alt, b.centerZ + alt * 0.18);
        _camDesiredLook.set(b.centerX, 0, b.centerZ);
      } else {
        _camDesiredPos.set(p.x, 500, p.z + 80);
        _camDesiredLook.copy(p);
      }
      posDamp = 6;
      lookDamp = 8;
    }

    if (
      !this.cameraInitialized ||
      this.cameraMode === 'T-cam' ||
      this.cameraMode === 'Cockpit' ||
      this.cameraMode === 'Hood'
    ) {
      _camCurrentPos.copy(_camDesiredPos);
      _camCurrentLook.copy(_camDesiredLook);
      this.cameraInitialized = true;
    } else {
      const aPos = 1 - Math.exp(-posDamp * dt);
      const aLook = 1 - Math.exp(-lookDamp * dt);
      _camCurrentPos.lerp(_camDesiredPos, aPos);
      _camCurrentLook.lerp(_camDesiredLook, aLook);
    }

    const nextFov = THREE.MathUtils.clamp(
      THREE.MathUtils.damp(this.camera.fov, targetFov, 8, dt),
      40,
      110
    );
    if (Math.abs(nextFov - this.lastCameraFov) > 0.02) {
      this.camera.fov = nextFov;
      this.lastCameraFov = nextFov;
      this.camera.updateProjectionMatrix();
    }

    // Decaying camera shake on impacts / heavy curbs
    if (this.cameraShake > 0.001) {
      const sx = (Math.random() - 0.5) * this.cameraShake;
      const sy = (Math.random() - 0.5) * this.cameraShake;
      this.camera.position.set(_camCurrentPos.x + sx, _camCurrentPos.y + sy, _camCurrentPos.z);
      this.cameraShake = THREE.MathUtils.damp(this.cameraShake, 0, 12, dt);
    } else {
      this.camera.position.copy(_camCurrentPos);
    }
    this.camera.lookAt(_camCurrentLook);
  }

  private getCurrentStandings(): DriverStanding[] {
    return this.aiField.getStandings(
      'You',
      this.selectedLivery.primary,
      Math.max(1, this.physics.lapNumber),
      this.physics.progressT,
      this.physics.totalDistanceMeters,
      this.physics.raceFinished,
      this.physics.raceFinishTimeMs,
      this.physics.pitting
    );
  }

  private refreshNonCriticalAiTelemetry(): void {
    const standings =
      this.raceConfig.mode === 'grandprix' || this.phase === 'menu'
        ? this.getCurrentStandings()
        : [];
    const playerStanding = standings.find((s) => s.isPlayer);
    this.cachedStandings = standings;
    this.cachedPlayerPosition = playerStanding?.position ?? 1;

    const coachSnap = this.driverCoach.getSnapshot(this.physics.copilotInterventionPct);
    const eng = this.cachedEngineerSnap;
    eng.lapNumber = Math.max(1, this.physics.lapNumber);
    eng.totalLaps = this.raceConfig.totalLaps;
    eng.raceMode = this.raceConfig.mode;
    eng.tireCompound = this.physics.tireCompound;
    eng.tireWear = this.physics.tireWear;
    eng.tireTempC = this.physics.tireTempC;
    eng.weather = this.raceConfig.weather;
    eng.ersEnergy = this.physics.ersEnergy;
    eng.drsAvailable = this.physics.drsAvailable;
    eng.playerPosition = this.cachedPlayerPosition;
    eng.standings = standings;
    eng.trackRubberPct = this.physics.trackRubberPct;
    eng.grooveBonusPct = this.physics.grooveGripBonusPct;
    eng.surfaceDrynessPct = this.physics.surfaceDrynessPct;
    eng.dirtyAirLossPct = this.physics.dirtyAirLossPct;
    eng.slipstreamGainKmh = this.physics.slipstreamGainKmh;
    eng.coachTip = coachSnap.coachTip;

    const nowMs = performance.now();
    if (nowMs - this.lastBriefUpdateMs >= 1000 || !this.cachedEngineerBrief) {
      this.lastBriefUpdateMs = nowMs;
      this.cachedEngineerBrief = this.raceEngineer.generateLiveBrief(eng);
    }

    this.cachedAiTelemetry = {
      tireTempC: Math.round(this.physics.tireTempC),
      tirePeakWindowPct: this.physics.tirePeakWindowPct,
      dirtyAirLossPct: this.physics.dirtyAirLossPct,
      slipstreamGainKmh: this.physics.slipstreamGainKmh,
      trackRubberPct: this.physics.trackRubberPct,
      grooveGripBonusPct: this.physics.grooveGripBonusPct,
      surfaceDrynessPct: this.physics.surfaceDrynessPct,
      lapsToCliff: this.raceEngineer.computeLapsToCliff(this.physics.tireWear),
      pitWindowLabel: this.raceEngineer.computePitWindowLabel(eng),
      engineerBrief: this.cachedEngineerBrief,
      driverSkillScore: coachSnap.skillScore,
      coachTip: coachSnap.coachTip,
      copilotInterventionPct: coachSnap.copilotInterventionPct,
      aiInferenceMs: Math.round(this.physics.aiInferenceMs * 100) / 100,
    };
  }

  private scheduleIdleAiTelemetry(): void {
    if (this.idleTelemetryPending || this.disposed || this.tabHidden) return;
    this.idleTelemetryPending = true;

    const run = () => {
      this.idleTelemetryPending = false;
      this.idleTelemetryHandle = null;
      if (this.disposed || this.tabHidden) return;
      this.refreshNonCriticalAiTelemetry();
      if (this.idleEmitPending) {
        this.idleEmitPending = false;
        this.emitCachedTelemetry();
      }
    };

    const ric =
      typeof window !== 'undefined'
        ? (window as unknown as {
            requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
          }).requestIdleCallback
        : undefined;

    if (ric) {
      this.idleTelemetryIsRic = true;
      this.idleTelemetryHandle = ric(run, { timeout: 140 });
    } else {
      this.idleTelemetryIsRic = false;
      this.idleTelemetryHandle = window.setTimeout(run, 24);
    }
  }

  private cancelIdleAiTelemetry(): void {
    if (this.idleTelemetryHandle !== null) {
      if (this.idleTelemetryIsRic) {
        const cancelRic =
          typeof window !== 'undefined'
            ? (window as unknown as { cancelIdleCallback?: (id: number) => void }).cancelIdleCallback
            : undefined;
        cancelRic?.(this.idleTelemetryHandle);
      } else {
        clearTimeout(this.idleTelemetryHandle);
      }
      this.idleTelemetryHandle = null;
    }
    this.idleTelemetryPending = false;
    this.idleEmitPending = false;
  }

  private emitCachedTelemetry(): void {
    this.cachedSectors[0].timeMs = this.physics.sectors[0].timeMs;
    this.cachedSectors[0].delta = this.physics.sectors[0].delta;
    this.cachedSectors[1].timeMs = this.physics.sectors[1].timeMs;
    this.cachedSectors[1].delta = this.physics.sectors[1].delta;
    this.cachedSectors[2].timeMs = this.physics.sectors[2].timeMs;
    this.cachedSectors[2].delta = this.physics.sectors[2].delta;

    this.callbacks.onTelemetry({
      speedKmh: Math.round(Math.abs(this.physics.speedMs) * 3.6),
      topSpeedKmh: this.physics.topSpeedKmh,
      gear: this.physics.gear,
      rpmRatio: this.physics.rpmRatio,
      lapNumber: this.physics.lapNumber,
      totalLaps: this.raceConfig.totalLaps,
      isOutLap: this.physics.isOutLap,
      currentLapMs: this.physics.currentLapMs,
      lastLapMs: this.physics.lastLapMs,
      bestLapMs: this.physics.lapRecord.bestLapMs,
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
      autopilot: this.physics.autopilot,
      paused: this.paused,
      ghostEnabled: this.physics.ghostEnabled,
      muted: this.audio.isMuted(),
      hudHidden: this.hudHidden,
      raceMode: this.raceConfig.mode,
      carEra: this.raceConfig.carEra,
      startLightsCount: this.startLightsCount,
      raceStarted: this.raceStarted,
      playerPosition: this.cachedPlayerPosition,
      totalCars: this.raceConfig.mode === 'grandprix' ? 11 : 1,
      standings: this.cachedStandings,
      ersEnergy: this.physics.ersEnergy,
      ersActive: this.physics.ersActive,
      drsAvailable: this.physics.drsAvailable,
      drsOpen: this.physics.drsOpen,
      tireCompound: this.physics.tireCompound,
      tireWear: this.physics.tireWear,
      pitting: this.physics.pitting,
      pitTimerSec: this.physics.pitTimerSec,
      pitStopCount: this.physics.pitStopCount,
      overtakesCount: this.overtakesCount,
      canPitHere: this.physics.canPitHere,
      steerVisualDeg: THREE.MathUtils.radToDeg(this.physics.steerAngle),
      gamepadConnected: this.gamepadConnected,
      copilotActive: this.settings.copilotAssist && !this.physics.autopilot,
      lapEventSeq: this.lapEventSeq,
      lapEventKind: this.lapEventKind,
      lapEventTitle: this.lapEventTitle,
      lapEventSub: this.lapEventSub,
      aiLearnedKm: this.trackLearning.getAiLearnedKm(),
      aiTelemetry: this.cachedAiTelemetry,
    });
  }

  private emitTelemetry(forceSync = false): void {
    if (forceSync) {
      this.cancelIdleAiTelemetry();
      this.refreshNonCriticalAiTelemetry();
      this.emitCachedTelemetry();
      return;
    }
    this.idleEmitPending = true;
    this.scheduleIdleAiTelemetry();
  }

  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    const sync = gl.fenceSync?.(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    if (!sync) {
      this.frameId = window.setTimeout(cb, 80);
      return;
    }
    gl.flush();
    const poll = () => {
      if (this.disposed) {
        gl.deleteSync(sync);
        return;
      }
      const state = gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  private tick = () => {
    if (this.disposed || this.tabHidden) {
      this.tickActive = false;
      return;
    }

    const now = performance.now();

    // Throttle/pause background 3D race attract when inside Paddock so 3D Explorer & UI scroll stay 60fps
    if (this.phase === 'menu') {
      if (this.device.isMobileOrTablet) {
        if (this.menuSettleFrames <= 0) {
          this.tickActive = false;
          return;
        }
        this.menuSettleFrames--;
      } else if (now - this.lastMenuRenderMs < 48) {
        if (this.isSoftwareGl) {
          this.afterDraw(this.tick);
        } else {
          this.frameId = requestAnimationFrame(this.tick);
        }
        return;
      }
      this.lastMenuRenderMs = now;
    }

    const rawDt = Math.max(0.001, (now - this.lastTime) / 1000);
    this.lastTime = now;
    const dt = Math.min(rawDt, 0.05);

    const isPausedRace = this.phase === 'racing' && this.paused;

    if (this.currentTrack && !isPausedRace) {
      // Grand Prix 5-Light F1 Start Procedure
      if (this.phase === 'racing' && !this.raceStarted && this.startLightsCount >= 1) {
        this.countdownTimer += dt;
        if (this.countdownTimer >= 0.85) {
          this.countdownTimer -= 0.85;
          if (this.startLightsCount < 5) {
            this.startLightsCount++;
            this.trackHandle?.setStartLights(this.startLightsCount);
            this.audio.playStartLightBeep(false);
          } else {
            // Lights out and away we go!
            this.startLightsCount = -1;
            this.raceStarted = true;
            this.trackHandle?.setStartLights(0);
            this.audio.playStartLightBeep(true);
            this.triggerLapEvent(
              'start',
              'LIGHTS OUT · RACE START',
              `${this.currentTrack.circuit.name} · ${this.raceConfig.totalLaps} Laps`
            );
          }
          this.emitTelemetry(true);
        }
      }

      const input = this.gatherInputState();
      const canMove = this.phase === 'menu' || (this.phase === 'racing' && this.raceStarted);

      if (this.phase !== 'home') {
        const playerS = this.physics.progressT * this.currentTrack.totalLength;
        this.aiField.computePlayerTrafficWake(
          playerS,
          this.physics.lastLatOffsetM,
          this.physics.speedMs,
          this.trafficWake
        );
        this.stepOptionsScratch.deadzone = this.settings.steeringDeadzone;
        this.stepOptionsScratch.linearity = this.settings.steeringLinearity;
        this.stepOptionsScratch.autoThrottle = this.settings.autoThrottle;
        this.stepOptionsScratch.stabilityAssist = this.settings.stabilityAssist;
        this.stepOptionsScratch.brakingAssist = this.settings.brakingAssist;
        this.stepOptionsScratch.copilotAssist = this.settings.copilotAssist;
        this.stepOptionsScratch.weather = this.raceConfig.weather;
        this.stepOptionsScratch.carSetup = this.settings.carSetup;
        this.stepOptionsScratch.aiTuning = this.settings.aiTuning;
        this.physics.step(
          dt,
          input,
          this.stepOptionsScratch,
          canMove,
          this.trafficWake,
          this.trackEvolution,
          this.driverCoach
        );
        this.raceEngineer.updateWearForecast(
          this.physics.totalDistanceMeters,
          this.currentTrack.totalLength,
          this.physics.tireWear
        );

        if (this.phase === 'racing' && canMove) {
          const curSample = this.currentTrack.samples[this.physics.nearestIdx];
          this.learnStepScratch.aiDriving = this.physics.autopilot;
          this.learnStepScratch.stepMeters = Math.max(0, this.physics.speedMs) * dt;
          this.learnStepScratch.speedKmh = Math.abs(this.physics.speedMs) * 3.6;
          this.learnStepScratch.tireTempC = this.physics.tireTempC;
          this.learnStepScratch.slipAmount = this.physics.slipAmount;
          this.learnStepScratch.brakingHard = input.brake > 0.7 || this.physics.brakingVisual;
          this.learnStepScratch.onCurb = this.physics.onCurb;
          this.learnStepScratch.inCorner = curSample ? Math.abs(curSample.curvature) > 0.004 : false;
          this.learnStepScratch.dirtyAirLossPct = this.physics.dirtyAirLossPct;
          this.learnStepScratch.slipstreamGainKmh = this.physics.slipstreamGainKmh;
          this.learnStepScratch.trackRubberPct = this.physics.trackRubberPct;
          this.learnStepScratch.dt = dt;
          this.trackLearning.recordStep(this.learnStepScratch);

          if (this.physics.completedLapTrigger > this.lastHandledLapTrigger) {
            this.lastHandledLapTrigger = this.physics.completedLapTrigger;
            this.trackLearning.recordCompletedLap(this.physics.completedLapWasAi);
            if (!this.physics.raceFinished) {
              const nextLap = Math.max(1, this.physics.lapNumber);
              const isFinal = this.raceConfig.mode === 'grandprix' && nextLap === this.raceConfig.totalLaps;
              const lastStr = this.physics.lastLapMs
                ? `Last ${(this.physics.lastLapMs / 1000).toFixed(3)}s`
                : 'Timed laps active';
              this.triggerLapEvent(
                isFinal ? 'final' : 'lap',
                isFinal
                  ? `FINAL LAP · LAP ${nextLap} / ${this.raceConfig.totalLaps}`
                  : this.raceConfig.mode === 'grandprix'
                    ? `LAP ${nextLap} / ${this.raceConfig.totalLaps}`
                    : `LAP ${nextLap}`,
                lastStr
              );
            }
          }
        }
      }

      if (this.physics.barrierImpactStrength > 0.1) {
        this.cameraShake = Math.max(this.cameraShake, this.physics.barrierImpactStrength * 0.45);
        this.audio.playImpact(this.physics.barrierImpactStrength);
        // Orange spark burst
        for (let i = 0; i < 6; i++) {
          this.particles.spawnBurst(
            this.physics.position.x,
            this.physics.position.y + 0.35,
            this.physics.position.z,
            (Math.random() - 0.5) * 9,
            1.5 + Math.random() * 4,
            (Math.random() - 0.5) * 9,
            1.0,
            0.65,
            0.15,
            0.35
          );
        }
      }

      // High-speed titanium skid-block floor sparks over heavy curbs
      if (this.physics.onCurb && Math.abs(this.physics.speedMs) * 3.6 > 205 && Math.random() < 0.45) {
        for (let i = 0; i < 3; i++) {
          this.particles.spawnBurst(
            this.physics.position.x - this.physics.forward.x * 1.4 + (Math.random() - 0.5) * 0.5,
            this.physics.position.y + 0.08,
            this.physics.position.z - this.physics.forward.z * 1.4 + (Math.random() - 0.5) * 0.5,
            -this.physics.forward.x * 6 + (Math.random() - 0.5) * 2.5,
            0.7 + Math.random() * 1.9,
            -this.physics.forward.z * 6 + (Math.random() - 0.5) * 2.5,
            1.0,
            0.78,
            0.25,
            0.22
          );
        }
      }

      // Tire smoke / wet spray particles
      if (
        (this.physics.slipAmount > 0.35 || (this.raceConfig.weather === 'Wet' && this.physics.speedMs > 28)) &&
        Math.random() < 0.6
      ) {
        const isSpray = this.raceConfig.weather === 'Wet';
        this.particles.spawnBurst(
          this.physics.position.x - this.physics.forward.x * 1.5 + (Math.random() - 0.5) * 1.4,
          this.physics.position.y + 0.2,
          this.physics.position.z - this.physics.forward.z * 1.5 + (Math.random() - 0.5) * 1.4,
          (Math.random() - 0.5) * 2.2,
          isSpray ? 1.8 : 0.9,
          (Math.random() - 0.5) * 2.2,
          isSpray ? 0.85 : 0.9,
          isSpray ? 0.9 : 0.9,
          isSpray ? 0.96 : 0.9,
          isSpray ? 0.35 : 0.6
        );
      }

      // Step AI Field only when not inside 3D Showroom
      if (this.phase !== 'home') {
        const playerS = this.physics.progressT * this.currentTrack.totalLength;
        this.aiField.step(
          dt,
          canMove,
          this.raceConfig.weather,
          this.skyRig.nightFactor,
          this.physics.position,
          playerS,
          this.physics.lastLatOffsetM,
          this.physics.speedMs,
          this.handleAiPlayerBump,
          this.trackEvolution,
          this.settings.aiTuning
        );
      }

      // Update Player Car Rig
      const rainBlink =
        this.raceConfig.weather === 'Wet' && Math.floor(now / 220) % 2 === 0;
      this.playerCar.group.position.copy(this.physics.position);
      this.playerCar.group.quaternion.copy(this.physics.quaternion);
      this.playerCar.updateVisuals(
        this.physics.wheelSpinAngle,
        this.physics.steerAngle,
        this.physics.brakingVisual,
        this.skyRig.nightFactor,
        this.physics.bodyPitch,
        this.physics.bodyRoll,
        this.physics.drsOpen,
        rainBlink
      );
      if (this.cameraMode === 'Cockpit' || this.cameraMode === 'T-cam' || this.phase === 'home') {
        this.playerCar.updateCockpitDisplay(
          Math.abs(this.physics.speedMs) * 3.6,
          this.physics.gear,
          this.physics.rpmRatio,
          this.physics.ersEnergy,
          this.physics.drsOpen,
          this.physics.drsAvailable
        );
      }

      // Update Ghost Car Rig
      this.ghostCar.group.visible =
        this.physics.ghostVisible &&
        this.phase === 'racing' &&
        this.raceConfig.mode !== 'grandprix';
      if (this.ghostCar.group.visible) {
        this.ghostCar.group.position.copy(this.physics.ghostPosition);
        this.ghostCar.group.quaternion.copy(this.physics.ghostQuaternion);
        this.ghostCar.updateVisuals(
          this.physics.ghostWheelSpin,
          this.physics.ghostSteerAngle,
          false,
          0,
          0,
          0
        );
      }

      this.particles.update(dt, this.physics.position, this.raceConfig.weather);
      this.skyRig.updateAnchor(this.physics.position, this.physics.forward);
      this.updateCamera(dt);

      const speedKmh = Math.abs(this.physics.speedMs) * 3.6;
      this.audio.update(
        this.physics.rpmRatio,
        this.physics.throttleAmount,
        speedKmh,
        this.physics.slipAmount,
        this.physics.onCurb,
        this.physics.ersActive,
        this.phase === 'racing' && !this.paused
      );

      // Zero-allocation overtake tracking
      if (this.phase === 'racing' && this.raceConfig.mode === 'grandprix') {
        const curPos = this.aiField.getPlayerPosition(
          this.physics.totalDistanceMeters,
          this.physics.raceFinished,
          this.physics.raceFinishTimeMs
        );
        if (curPos < this.prevPlayerPos && this.raceStarted) {
          this.overtakesCount += this.prevPlayerPos - curPos;
        }
        this.prevPlayerPos = curPos;
      }

      if (this.phase === 'racing' && this.physics.raceFinished && !this.resultsTriggered) {
        this.resultsTriggered = true;
        const coachSnap = this.driverCoach.getSnapshot(this.physics.copilotInterventionPct);

        if (this.raceConfig.mode === 'qualifying') {
          const lapS = (this.physics.lastLapMs ?? 90000) / 1000;
          const refS = this.currentTrack.circuit.lengthKm / 0.062;
          const ratio = lapS / refS;
          this.qualifiedGridSlot = THREE.MathUtils.clamp(Math.round((ratio - 0.92) * 35), 0, 10);
          this.trackLearning.recordCompletedRace({
            bestLapMs: this.physics.lapRecord.bestLapMs ?? this.physics.lastLapMs,
            finishPos: this.qualifiedGridSlot + 1,
            remainingTireWear: Math.round(this.physics.tireWear),
            overtakes: 0,
            driverSkillScore: coachSnap.skillScore,
            topSpeedKmh: this.physics.topSpeedKmh,
          });
          const qualStandings: DriverStanding[] = [
            {
              id: 'player',
              name: 'You',
              color: this.selectedLivery.primary,
              position: this.qualifiedGridSlot + 1,
              lap: 1,
              progressT: 1,
              totalDistance: this.currentTrack.totalLength,
              gapSeconds: 0,
              isPlayer: true,
              finished: true,
              finishTimeMs: this.physics.lastLapMs,
              pitting: false,
            },
          ];
          this.callbacks.onRaceFinished({
            standings: qualStandings,
            lapTimeMs: this.physics.lastLapMs,
            totalRaceMs: this.physics.totalRaceMs,
            topSpeedKmh: this.physics.topSpeedKmh,
            pitStops: this.physics.pitStopCount,
            overtakes: 0,
            remainingTireWear: Math.round(this.physics.tireWear),
            driverSkillScore: coachSnap.skillScore,
            engineerDebrief: `Qualified P${this.qualifiedGridSlot + 1}. ${coachSnap.coachTip}`,
            bestSectorsMs: [...this.physics.lapRecord.bestSectorsMs],
          });
        } else {
          const finalStandings = this.getCurrentStandings();
          const finalPos = finalStandings.find((s) => s.isPlayer)?.position ?? 1;
          this.trackLearning.recordCompletedRace({
            bestLapMs: this.physics.lapRecord.bestLapMs ?? this.physics.lastLapMs,
            finishPos: finalPos,
            remainingTireWear: Math.round(this.physics.tireWear),
            overtakes: this.overtakesCount,
            driverSkillScore: coachSnap.skillScore,
            topSpeedKmh: this.physics.topSpeedKmh,
          });
          this.callbacks.onRaceFinished({
            standings: finalStandings,
            lapTimeMs: this.physics.lastLapMs,
            totalRaceMs: this.physics.totalRaceMs,
            topSpeedKmh: this.physics.topSpeedKmh,
            pitStops: this.physics.pitStopCount,
            overtakes: this.overtakesCount,
            remainingTireWear: Math.round(this.physics.tireWear),
            driverSkillScore: coachSnap.skillScore,
            engineerDebrief: `Checkered flag P${finalPos} (${this.overtakesCount} overtakes, peak ${this.physics.topSpeedKmh} km/h). ${coachSnap.coachTip}`,
            bestSectorsMs: [...this.physics.lapRecord.bestSectorsMs],
          });
        }
      }

      const emitInterval = this.device.isMobileOrTablet ? 0.1 : 0.066;
      this.hudEmitAccum += dt;
      if (this.phase !== 'home' && this.hudEmitAccum >= emitInterval) {
        this.hudEmitAccum = 0;
        this.emitTelemetry(false);
      }
    } else if (isPausedRace) {
      this.audio.update(0.2, 0, 0, 0, false, false, false);
    }

    // Main Viewport Render (uses cached viewport dimensions & state guards, zero layout reflow)
    const w = this.viewportWidth;
    const h = this.viewportHeight;
    if (this.scissorActive) {
      this.renderer.setScissorTest(false);
      this.scissorActive = false;
    }
    if (w !== this.lastVpW || h !== this.lastVpH) {
      this.renderer.setViewport(0, 0, w, h);
      this.lastVpW = w;
      this.lastVpH = h;
    }
    this.renderer.render(this.scene, this.camera);

    // Optional Live Virtual Rear-View Mirror (PiP viewport at top-center, desktop/tablet only)
    if (
      this.phase === 'racing' &&
      !this.device.isMobilePhone &&
      w >= 640 &&
      this.settings.cameraTuning.rearMirror &&
      !this.isSoftwareGl &&
      this.cameraMode !== 'Map' &&
      this.cameraMode !== 'Top'
    ) {
      const mw = Math.min(280, Math.round(w * 0.24));
      const mh = Math.round(mw * 0.28);
      const mx = Math.round((w - mw) * 0.5);
      const my = h - mh - 18;

      _carUp.set(0, 1, 0).applyQuaternion(this.physics.quaternion);
      this.mirrorCamera.position
        .copy(this.physics.position)
        .addScaledVector(_carUp, 1.35)
        .addScaledVector(this.physics.forward, -0.4);
      _camDesiredLook
        .copy(this.mirrorCamera.position)
        .addScaledVector(this.physics.forward, -35);
      const nextMirrorAspect = mw / Math.max(1, mh);
      if (Math.abs(nextMirrorAspect - this.lastMirrorAspect) > 0.001) {
        this.mirrorCamera.aspect = nextMirrorAspect;
        this.mirrorCamera.updateProjectionMatrix();
        this.lastMirrorAspect = nextMirrorAspect;
      }
      this.mirrorCamera.lookAt(_camDesiredLook);

      this.renderer.setScissorTest(true);
      this.scissorActive = true;
      this.renderer.setScissor(mx, my, mw, mh);
      this.renderer.setViewport(mx, my, mw, mh);
      this.lastVpW = mw;
      this.lastVpH = mh;
      this.renderer.clearDepth();
      this.renderer.render(this.scene, this.mirrorCamera);
      this.renderer.setScissorTest(false);
      this.scissorActive = false;
    }

    if (this.phase === 'menu' && this.device.isMobileOrTablet && this.menuSettleFrames <= 0) {
      this.tickActive = false;
      return;
    }

    if (this.isSoftwareGl) {
      this.afterDraw(this.tick);
    } else {
      this.frameId = requestAnimationFrame(this.tick);
    }
  };

  private handleAiPlayerBump = (dx: number, dz: number, strength: number): void => {
    this.physics.nudgePosition(dx, dz);
    this.cameraShake = Math.max(this.cameraShake, strength * 0.25);
    this.audio.playImpact(strength * 0.6);
  };

  public dispose(): void {
    this.disposed = true;
    this.tickActive = false;
    this.cancelIdleAiTelemetry();
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);

    window.removeEventListener('resize', this.handleResize);
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('blur', this.handleWindowBlur);
    window.removeEventListener('deviceorientation', this.handleDeviceOrientation);
    window.removeEventListener('gamepadconnected', this.handleGamepadChange);
    window.removeEventListener('gamepaddisconnected', this.handleGamepadChange);
    document.removeEventListener('visibilitychange', this.handleVisibilityChange);

    const canvas = this.renderer.domElement;
    canvas.removeEventListener('webglcontextlost', this.handleContextLost);
    canvas.removeEventListener('webglcontextrestored', this.handleContextRestored);

    this.trackHandle?.dispose();
    this.trackAssetPool.dispose();
    this.playerCar.dispose();
    this.ghostCar.dispose();
    this.aiField.dispose();
    this.particles.dispose();
    this.skyRig.dispose();
    this.textures.dispose();
    this.audio.dispose();

    this.renderer.dispose();
    if (canvas.parentElement === this.container) {
      this.container.removeChild(canvas);
    }
  }
}
