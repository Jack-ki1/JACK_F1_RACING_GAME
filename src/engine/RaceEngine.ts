import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { getCarEraSpec } from '../data/cars';
import { CIRCUITS, LIVERIES } from '../data/circuits';
import { resolveRaceSignals } from '../domain/raceSignals';
import { getEraRuleset } from '../domain/rulesets';
import { computeTheoreticalBestMs } from '../domain/timing';
import { VehicleAuthoritativeState } from '../domain/vehicleState';
import { isWetWeather, resolveWeatherProfile } from '../domain/weather';
import { CameraRig } from '../rendering/CameraRig';
import { emitExhaustBackfire, emitRaceEffects, emitRivalWetSpray } from '../rendering/Effects';
import { DEFAULT_RACE_CONFIG, DEFAULT_SETTINGS } from '../persistence/settingsStore';
import { clearTrackCache, loadValidatedTrack } from '../track/TrackLoader';
import { CollisionEvent, resolveVehicleCollisions } from '../simulation/CollisionWorld';
import { RaceControl } from '../simulation/RaceControl';
import { ReplayRecorder } from '../simulation/ReplayRecorder';
import { SimulationClock } from '../simulation/SimulationClock';
import { TrackEvolutionField } from '../simulation/TrackEvolution';
import { TrackSpatialIndex } from '../track/TrackSpatialIndex';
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
  TrackData,
} from '../types/racing';
import { RivalFieldManager } from './rivalField';
import { NearbyAudioCar, ProceduralAudioEngine } from './audioEngine';
import { CarInputState, F1PhysicsController, TrafficWakeContext } from './carPhysics';
import { F1CarRig } from './f1CarBuilder';
import { createGlbF1CarRig, hasGlbAssetForEra, preloadCarGlb } from './glbCarRig';
import { createVehicleRig } from './supercarBuilder';
import { recordSessionWear } from '../persistence/garageStore';
import {
  getDeviceProfile,
  getRecommendedPixelRatio,
  refreshDeviceProfile,
  shouldEnableShadows,
  shouldUseAntialias,
} from './deviceProfile';
import { RaceParticleSystem } from './particleSystem';
import { PlanarReflectionSystem } from './planarReflection';
import { createProceduralTextures, ProceduralTexturePack } from './proceduralTextures';
import { createSkyAndLighting, SkyLightingRig } from './skyAndLighting';
import { getCircuitVenueProfile, VenueBiome } from './terrainBuilder';
import { TrackAssetPool } from './trackAssetPool';
import { buildTrackScene, TrackSceneHandle } from './trackMeshBuilder';
import { InputController } from './InputController';
import { SkidmarkTrailSystem } from './SkidmarkTrailSystem';

const CAMERA_MODES: CameraMode[] = ['Chase', 'T-Cam', 'Cockpit', 'Hood'];

const LensAtmosphereShader = {
  uniforms: {
    tDiffuse: { value: null },
    uSpeedNorm: { value: 0 },
    uWetness: { value: 0 },
    uNight: { value: 0 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uSpeedNorm;
    uniform float uWetness;
    uniform float uNight;
    varying vec2 vUv;
    void main() {
      vec2 centered = vUv - 0.5;
      float r2 = dot(centered, centered);
      float disp = (0.0012 + uSpeedNorm * 0.0038) * r2;
      vec2 dir = centered * disp;
      float r = texture2D(tDiffuse, vUv + dir).r;
      float g = texture2D(tDiffuse, vUv).g;
      float b = texture2D(tDiffuse, vUv - dir).b;
      vec3 col = vec3(r, g, b);
      float vig = 1.0 - r2 * (0.16 + uSpeedNorm * 0.24 + uWetness * 0.10 + uNight * 0.14);
      col *= clamp(vig, 0.52, 1.0);
      gl_FragColor = vec4(col, 1.0);
    }
  `,
};

const _camDesiredLook = new THREE.Vector3();
const _carUp = new THREE.Vector3();
const _rivalPosScratch = new THREE.Vector3();
const _rivalFwdScratch = new THREE.Vector3();
const _rivalQuatScratch = new THREE.Quaternion();
const _playerWheelLoads: [number, number, number, number] = [1850, 1850, 2150, 2150];
const _playerBrakeTemps: [number, number, number, number] = [320, 320, 300, 300];
const _playerWheelBumps: [number, number, number, number] = [0, 0, 0, 0];
const _playerWheelSlips: [number, number, number, number] = [0, 0, 0, 0];
const _sprayTintScratch = { r: 0.9, g: 0.92, b: 0.96 };
const _skyLightScratch = {
  sunColor: new THREE.Color(),
  horizonColor: new THREE.Color(),
  nightFactor: 0,
};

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
  private rivalField: RivalFieldManager;
  private particles: RaceParticleSystem;
  private skidmarks: SkidmarkTrailSystem;
  private inputController: InputController;
  private physics = new F1PhysicsController();
  private audio = new ProceduralAudioEngine();
  private trackEvolution = new TrackEvolutionField();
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
  private spatialIndex: TrackSpatialIndex | null = null;
  private loadingCircuitId: string | null = null;
  private playerCarLoadSeq = 0;

  private clock = new SimulationClock();
  private raceControl = new RaceControl(DEFAULT_RACE_CONFIG);
  private replayRecorder = new ReplayRecorder('it-1922', 2026);
  private cameraRig = new CameraRig();

  private phase: GamePhase = 'home';
  private paused = false;
  private homeOrbitAngle = 0.72;
  private homeOrbitPauseTimer = 0;
  private cameraMode: CameraMode = 'Chase';
  private hudHidden = false;
  private selectedLivery: LiveryOption = LIVERIES[0];
  private settings: GameSettings = structuredClone(DEFAULT_SETTINGS);
  private raceConfig: RaceConfig = structuredClone(DEFAULT_RACE_CONFIG);
  private qualifiedGridSlot = 0;
  private sessionWearRecorded = false;
  private resultsTriggered = false;
  private lapEventSeq = 0;
  private lapEventKind: 'start' | 'lap' | 'final' | 'finish' | null = null;
  private lapEventTitle: string | null = null;
  private lapEventSub: string | null = null;
  private lastHandledLapTrigger = 0;
  private prevPlayerPos = 1;
  private overtakesCount = 0;
  private collisionEventsScratch: CollisionEvent[] = [];
  private trackLoadError: string | null = null;
  private prevAudioGear = 1;
  private prevAudioDrsOpen = false;
  private prevAudioThrottle = 0;
  private lastBackfireMs = 0;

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
  private lastTime = performance.now();
  private hudEmitAccum = 0;

  private trackAssetPool = new TrackAssetPool();
  private planarReflection: PlanarReflectionSystem;
  private composer: EffectComposer | null = null;
  private bloomPass: UnrealBloomPass | null = null;
  private lensPass: ShaderPass | null = null;
  private outputPass: OutputPass | null = null;
  private renderPass: RenderPass | null = null;
  private lastReflStrength = 0;
  private nearbyAudioCars: NearbyAudioCar[] = [
    { distSq: 0, dx: 0, dy: 0, dz: 0, speedMs: 0, rpmRatio: 0.4, closingRateMs: 0 },
    { distSq: 0, dx: 0, dy: 0, dz: 0, speedMs: 0, rpmRatio: 0.4, closingRateMs: 0 },
    { distSq: 0, dx: 0, dy: 0, dz: 0, speedMs: 0, rpmRatio: 0.4, closingRateMs: 0 },
  ];
  private nearbyAudioSlice: NearbyAudioCar[] = [];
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
    brakingAssist: DEFAULT_SETTINGS.brakingAssist,
    weather: DEFAULT_RACE_CONFIG.weather,
    carSetup: DEFAULT_SETTINGS.carSetup,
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
    this.renderer.toneMapping = THREE.AgXToneMapping;
    this.renderer.toneMappingExposure = 1.04;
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

    const aspect = this.viewportWidth / this.viewportHeight;
    const camNear = this.device.isMobilePhone ? 0.24 : 0.15;
    this.camera = new THREE.PerspectiveCamera(62, aspect, camNear, 7500);
    this.mirrorCamera = new THREE.PerspectiveCamera(58, 3.2, 0.2, 1200);

    this.textures = createProceduralTextures(this.renderer.capabilities.getMaxAnisotropy());
    this.skyRig = createSkyAndLighting(this.scene, this.isSoftwareGl);
    this.skyRig.applyPreset('Day', this.renderer, this.raceConfig.weather);
    this.planarReflection = new PlanarReflectionSystem(this.isSoftwareGl);

    if (!this.isSoftwareGl && !this.device.isMobilePhone) {
      this.composer = new EffectComposer(this.renderer);
      this.composer.setPixelRatio(getRecommendedPixelRatio('Auto', this.isSoftwareGl, this.device));
      this.composer.setSize(this.viewportWidth, this.viewportHeight);
      this.renderPass = new RenderPass(this.scene, this.camera);
      this.bloomPass = new UnrealBloomPass(
        new THREE.Vector2(this.viewportWidth, this.viewportHeight),
        0.22,
        0.42,
        0.88
      );
      this.lensPass = new ShaderPass(LensAtmosphereShader);
      this.outputPass = new OutputPass();
      this.composer.addPass(this.renderPass);
      this.composer.addPass(this.bloomPass);
      this.composer.addPass(this.lensPass);
      this.composer.addPass(this.outputPass);
    }

    this.playerCar = createVehicleRig(this.raceConfig.carEra, this.selectedLivery, this.textures, false, '16');

    this.rivalField = new RivalFieldManager(this.textures, this.raceConfig.carEra);
    this.particles = new RaceParticleSystem(this.textures);
    this.skidmarks = new SkidmarkTrailSystem();
    this.inputController = new InputController(this.device.isMobileOrTablet, {
      onUnlockAudio: () => this.audio.unlock(),
      getSettings: () => this.settings,
      isRacing: () => this.phase === 'racing',
      onTogglePause: () => this.togglePause(),
      onCycleCamera: () => {
        const next = CAMERA_MODES[(CAMERA_MODES.indexOf(this.cameraMode) + 1) % CAMERA_MODES.length];
        this.setCameraMode(next);
      },
      onTriggerPit: () => this.triggerPitStop(),
      onAdjustSteeringSensitivity: (delta) => {
        const next = Math.max(1, Math.min(5, this.physics.steeringSensitivity + delta)) as SteeringSensitivity;
        this.setSteeringSensitivity(next);
      },
      onToggleMute: () => this.toggleMute(),
      onToggleHud: () => {
        this.hudHidden = !this.hudHidden;
        this.callbacks.onSettingsSync({ hudHidden: this.hudHidden });
        this.emitTelemetry(true);
      },
    });

    this.scene.add(
      this.playerCar.group,
      this.rivalField.group,
      this.particles.group,
      this.skidmarks.group
    );

    window.addEventListener('resize', this.handleResize);
    window.addEventListener('orientationchange', this.handleResize);
    window.visualViewport?.addEventListener('resize', this.handleResize);
    document.addEventListener('visibilitychange', this.handleVisibilityChange);

    const monza = CIRCUITS.find((c) => c.id === 'it-1922') ?? CIRCUITS[0];
    void this.selectCircuit(monza);
    if (hasGlbAssetForEra(this.raceConfig.carEra)) {
      void preloadCarGlb(this.raceConfig.carEra);
      void this.loadGlbPlayerCar(this.raceConfig.carEra);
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
    this.audio.setVolumes(
      next.masterVolume,
      next.engineVolume,
      next.sfxVolume,
      next.envVolume,
      next.musicVolume
    );

    if (!this.isSoftwareGl) {
      const pr = getRecommendedPixelRatio(next.graphicsQuality, this.isSoftwareGl, this.device);
      this.renderer.setPixelRatio(pr);
      this.composer?.setPixelRatio(pr);
      this.renderer.shadowMap.enabled = shouldEnableShadows(
        next.graphicsQuality,
        this.isSoftwareGl,
        this.device
      );
    }
    this.skyRig.setShadowQuality(next.graphicsQuality);
    this.trackHandle?.setTrackDebugVisible(Boolean(next.showTrackDebugOverlay));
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
      this.rivalField.setEra(cfg.carEra, this.textures);
    }
    this.playerCar.setTireCompound(cfg.tireCompound);
    this.audio.setVoice(getCarEraSpec(cfg.carEra).audioVoice);

    if (weatherChanged) {
      const wp = resolveWeatherProfile(cfg.weather);
      this.skyRig.applyPreset('Day', this.renderer, cfg.weather, this.getCurrentBiome());
      this.trackHandle?.setWetMode(wp.isWet);
      this.trackHandle?.setSurfaceEvolution?.(
        wp.wetness,
        wp.isWet ? 0.14 : 1.0,
        wp.rainIntensity,
        wp.puddleCoverage,
        wp.rippleSpeed
      );
      this.syncTrackAtmosphere();
      this.trackEvolution.reset(cfg.weather);
    }
    if (this.phase === 'menu') this.wakeMenuBackdrop();
  }

  private async loadGlbPlayerCar(eraId: CarEraId): Promise<void> {
    if (!hasGlbAssetForEra(eraId)) return;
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

    this.scene.remove(this.playerCar.group);
    this.playerCar.dispose();

    this.playerCar = createVehicleRig(eraId, this.selectedLivery, this.textures, false, num);
    this.playerCar.setTireCompound(this.raceConfig.tireCompound);
    this.scene.add(this.playerCar.group);

    if (hasGlbAssetForEra(eraId)) {
      void preloadCarGlb(eraId);
      void this.loadGlbPlayerCar(eraId);
    }
  }

  public async selectCircuit(circuit: CircuitMeta, forceReload = false): Promise<void> {
    this.loadingCircuitId = circuit.id;
    this.trackLoadError = null;
    this.callbacks.onTrackLoadState?.(true, null);
    if (forceReload) {
      clearTrackCache(circuit.id);
    }

    let track: TrackData;
    try {
      track = await loadValidatedTrack(circuit);
    } catch (err) {
      if (this.disposed || this.loadingCircuitId !== circuit.id) return;
      const msg = err instanceof Error ? err.message : 'Unable to load circuit geometry.';
      this.trackLoadError = msg;
      this.callbacks.onTrackLoadState?.(false, msg);
      this.emitTelemetry(true);
      return;
    }
    if (this.disposed || this.loadingCircuitId !== circuit.id) return;

    if (this.trackHandle) {
      this.scene.remove(this.trackHandle.group);
      this.trackHandle.dispose();
      this.trackHandle = null;
    }

    this.currentTrack = track;
    this.spatialIndex = new TrackSpatialIndex(track);
    const wp = resolveWeatherProfile(this.raceConfig.weather);
    this.trackHandle = buildTrackScene(track, this.textures, this.trackAssetPool);
    this.skyRig.applyPreset('Day', this.renderer, this.raceConfig.weather, this.getCurrentBiome());
    this.trackHandle.setNightModeFactor(this.skyRig.nightFactor);
    this.trackHandle.setWetMode(wp.isWet);
    this.trackHandle.setSurfaceEvolution?.(
      wp.wetness,
      wp.isWet ? 0.14 : 1.0,
      wp.rainIntensity,
      wp.puddleCoverage,
      wp.rippleSpeed
    );
    this.trackHandle.setTrackDebugVisible(Boolean(this.settings.showTrackDebugOverlay));
    this.particles.setOcclusionVolumes(this.trackHandle.rainOcclusionVolumes ?? []);
    this.syncTrackAtmosphere();
    this.scene.add(this.trackHandle.group);

    this.qualifiedGridSlot = 0;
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
    return this.replayRecorder;
  }

  public getCurrentCircuitId(): string | null {
    return this.currentTrack?.circuit.id ?? null;
  }

  public async retryCurrentCircuit(): Promise<void> {
    const id = this.loadingCircuitId ?? this.currentTrack?.circuit.id ?? 'it-1922';
    const target = CIRCUITS.find((c) => c.id === id) ?? CIRCUITS[0];
    await this.selectCircuit(target, true);
  }

  private setupSession(inMenuAttract: boolean, inHomeShowroom = false): void {
    if (!this.currentTrack || !this.spatialIndex) return;

    const sessionSeed = this.raceConfig.seed ?? 2026;
    this.clock.reset(0);
    this.raceControl.reset(inMenuAttract || inHomeShowroom ? 'timetrial' : this.raceConfig.mode, sessionSeed);
    this.replayRecorder.reset(this.currentTrack.circuit.id, sessionSeed);

    this.physics.carEra = this.raceConfig.carEra;
    this.physics.carVariantId = this.raceConfig.carVariantId;
    this.physics.attachTrack(
      this.currentTrack,
      inMenuAttract,
      this.raceConfig.mode,
      this.raceConfig.totalLaps,
      this.raceConfig.tireCompound,
      this.spatialIndex
    );
    this.trackEvolution.reset(this.raceConfig.weather);
    this.playerCar.setTireCompound(this.raceConfig.tireCompound);

    const showRivals = !inHomeShowroom && (this.raceConfig.mode === 'grandprix' || inMenuAttract);
    this.rivalField.setVisible(showRivals);
    if (showRivals) {
      const slot = inMenuAttract ? 0 : this.qualifiedGridSlot;
      this.rivalField.setupGrid(
        this.currentTrack,
        this.raceConfig.difficulty,
        this.raceConfig.totalLaps,
        slot,
        this.spatialIndex
      );
      if (!inMenuAttract) {
        this.physics.resetToGrid(slot * 7.5);
      }
    }

    this.resultsTriggered = false;
    this.sessionWearRecorded = false;
    this.paused = false;
    this.lastHandledLapTrigger = 0;
    this.prevPlayerPos = this.qualifiedGridSlot + 1;
    this.overtakesCount = 0;

    if (!inMenuAttract && !inHomeShowroom && this.raceConfig.mode === 'grandprix') {
      this.trackHandle?.setStartLights(1);
      this.audio.playStartLightBeep(false);
      this.lapEventKind = null;
      this.lapEventTitle = null;
      this.lapEventSub = null;
    } else {
      this.trackHandle?.setStartLights(0);
      if (!inMenuAttract && !inHomeShowroom) {
        this.triggerLapEvent(
          'start',
          this.raceConfig.mode === 'free' ? 'FREE MODE START' : 'SESSION START',
          `${this.currentTrack.circuit.name} · Green Flag`
        );
      } else {
        this.lapEventKind = null;
        this.lapEventTitle = null;
        this.lapEventSub = null;
      }
    }

    this.cameraRig.reset();
    this.skidmarks.clear();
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
      this.inputController.clearInputs();
    } else {
      this.lastTime = performance.now();
    }
    this.callbacks.onSettingsSync({ paused });
    this.emitTelemetry(true);
  }

  public togglePause(): void {
    this.setPaused(!this.paused);
  }

  private recordGarageWearFromSession(): void {
    if (this.sessionWearRecorded) return;
    if (this.phase !== 'racing' || this.physics.totalDistanceMeters < 150) return;
    this.sessionWearRecorded = true;
    recordSessionWear(this.raceConfig.carEra, {
      damagePct: this.physics.vehicle?.damage.totalDamagePct ?? 0,
      remainingTireWearPct: this.physics.tireWear,
      peakBrakeTempC: this.physics.peakBrakeTempC,
      distanceKm: this.physics.totalDistanceMeters / 1000,
    });
  }

  public openHome(): void {
    this.recordGarageWearFromSession();
    this.phase = 'home';
    this.paused = false;
    this.inputController.clearInputs();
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

  public startRace(): void {
    this.audio.unlock();
    this.phase = 'racing';
    this.paused = false;
    this.setupSession(false, false);
    this.callbacks.onSettingsSync({ phase: 'racing', paused: false });
    this.emitTelemetry(true);
    this.ensureTickRunning();
  }

  public openMenu(): void {
    this.recordGarageWearFromSession();
    this.phase = 'menu';
    this.paused = false;
    this.inputController.clearInputs();
    this.setupSession(true, false);
    this.callbacks.onSettingsSync({ phase: 'menu', paused: false });
    this.emitTelemetry(true);
    this.wakeMenuBackdrop();
  }

  public setSteeringSensitivity(val: SteeringSensitivity): void {
    this.physics.steeringSensitivity = val;
    this.callbacks.onSettingsSync({ steeringSensitivity: val });
  }

  private getCurrentBiome(): VenueBiome | undefined {
    return this.currentTrack ? getCircuitVenueProfile(this.currentTrack.circuit).biome : undefined;
  }

  private syncTrackAtmosphere(): void {
    this.trackHandle?.setAtmosphere(
      this.skyRig.horizonColor,
      this.skyRig.sunDirection,
      this.skyRig.sunColor,
      this.skyRig.nightFactor,
      this.skyRig.cloudCover
    );
  }

  public setCameraMode(mode: CameraMode): void {
    this.cameraMode = mode;
    this.cameraRig.reset();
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

  public triggerPitStop(): void {
    if (this.physics.triggerPitStop(this.raceConfig.tireCompound)) {
      this.audio.playPitWheelGun();
    }
  }

  public resetCar(): void {
    this.recordGarageWearFromSession();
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
    this.inputController.setTouchInput(patch);
  }

  public setAnalogInput(patch: {
    active?: boolean;
    steer?: number;
    throttle?: number;
    brake?: number;
    ersBoost?: boolean;
    drsToggle?: boolean;
  }): void {
    this.inputController.setAnalogInput(patch);
  }

  private handleContextLost = (e: Event) => {
    e.preventDefault();
    this.callbacks.onContextLost(true);
  };

  private handleContextRestored = () => {
    this.callbacks.onContextLost(false);
  };

  private handleVisibilityChange = () => {
    this.tabHidden = typeof document !== 'undefined' ? document.hidden : false;
    if (this.tabHidden) {
      this.inputController.clearInputs();
      this.tickActive = false;
      cancelAnimationFrame(this.frameId);
      clearTimeout(this.frameId);
    } else {
      this.lastTime = performance.now();
      this.ensureTickRunning();
    }
  };

  private handleResize = () => {
    if (this.disposed) return;
    this.device = refreshDeviceProfile();
    this.inputController.setIsMobileOrTablet(this.device.isMobileOrTablet);
    if (!this.isSoftwareGl) {
      const pr = getRecommendedPixelRatio(this.settings.graphicsQuality, this.isSoftwareGl, this.device);
      this.renderer.setPixelRatio(pr);
      this.composer?.setPixelRatio(pr);
    }
    const w = this.container.clientWidth || window.innerWidth;
    const h = Math.max(1, this.container.clientHeight || window.innerHeight);
    if (w === this.viewportWidth && h === this.viewportHeight) return;
    this.viewportWidth = w;
    this.viewportHeight = h;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    this.composer?.setSize(w, h);
    this.bloomPass?.setSize(w, h);
    this.lastVpW = w;
    this.lastVpH = h;
    if (this.phase === 'menu') this.wakeMenuBackdrop();
  };

  private updateCamera(dt: number, timeSec = 0): void {
    this.cameraRig.update({
      camera: this.camera,
      dt,
      phase: this.phase,
      cameraMode: this.cameraMode,
      homeOrbitAngle: this.homeOrbitAngle,
      pos: this.physics.position,
      forward: this.physics.forward,
      quat: this.physics.quaternion,
      speedMs: this.physics.speedMs,
      steerAngle: this.physics.steerAngle,
      tuning: this.settings.cameraTuning,
      track: this.currentTrack,
      onCurb: this.physics.onCurb,
      compactTouchHud: this.device.isTouchDevice && this.device.isCompactViewport,
      throttle: this.physics.throttleAmount,
      brake: this.physics.brakeAmount,
      timeSec,
      terrainHeightSampler: this.trackHandle?.sampleTerrainHeight,
      bodyStyle: getCarEraSpec(this.raceConfig.carEra).bodyStyle,
    });
  }

  private getCurrentStandings(): DriverStanding[] {
    return this.rivalField.getStandings(
      'You',
      this.selectedLivery.primary,
      Math.max(1, this.physics.lapNumber),
      this.physics.progressT,
      this.physics.totalDistanceMeters,
      this.physics.raceFinished,
      this.physics.raceFinishTimeMs,
      this.physics.pitting,
      this.raceControl.state.penaltySeconds
    );
  }

  private refreshLiveTelemetrySnapshot(): void {
    const standings =
      this.raceConfig.mode === 'grandprix' || this.phase === 'menu'
        ? this.getCurrentStandings()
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

  private emitCachedTelemetry(): void {
    this.cachedSectors[0].timeMs = this.physics.sectors[0].timeMs;
    this.cachedSectors[0].delta = this.physics.sectors[0].delta;
    this.cachedSectors[1].timeMs = this.physics.sectors[1].timeMs;
    this.cachedSectors[1].delta = this.physics.sectors[1].delta;
    this.cachedSectors[2].timeMs = this.physics.sectors[2].timeMs;
    this.cachedSectors[2].delta = this.physics.sectors[2].delta;

    const rules = getEraRuleset(this.raceConfig.carEra);
    const rc = this.raceControl.state;
    const v = this.physics.vehicle;
    const bestLapMs = this.physics.lapRecord.bestLapMs;
    const lapDeltaMs = this.physics.computeLiveDeltaMs();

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
      bestLapMs,
      lapDeltaMs,
      lapInvalid: this.physics.lapInvalid,
      sectors: [
        { ...this.cachedSectors[0] },
        { ...this.cachedSectors[1] },
        { ...this.cachedSectors[2] },
      ],
      progressT: this.physics.progressT,
      ghostProgressT: null,
      currentElevationM: this.physics.currentElevationM,
      currentGradePct: this.physics.currentGradePct,
      offTrack: this.physics.offTrack,
      paused: this.paused,
      ghostEnabled: false,
      muted: this.audio.isMuted(),
      hudHidden: this.hudHidden,
      raceMode: this.raceConfig.mode,
      carEra: this.raceConfig.carEra,
      startLightsCount: rc.raceStarted ? -1 : rc.startLightsCount,
      raceStarted: rc.raceStarted,
      reactionTimeMs: rc.reactionTimeMs,
      jumpStart: rc.jumpStart,
      playerPosition: this.cachedPlayerPosition,
      totalCars: this.raceConfig.mode === 'grandprix' ? 11 : 1,
      standings: this.cachedStandings,
      ersEnergy: this.physics.ersEnergy,
      ersActive: this.physics.ersActive,
      ersAllowed: rules.hasHybridErs || rules.hasKersOnly,
      ersLabel: rules.ersHudLabel,
      drsAvailable: this.physics.drsAvailable,
      drsOpen: this.physics.drsOpen,
      drsAllowed: rules.hasDrsZones,
      tireCompound: this.physics.tireCompound,
      tireWear: this.physics.tireWear,
      pitting: this.physics.pitting,
      pitLimiterActive: false,
      pitSpeedKmh: rc.pitSpeedLimitKmh,
      pitTimerSec: this.physics.pitTimerSec,
      pitStopCount: this.physics.pitStopCount,
      overtakesCount: this.overtakesCount,
      canPitHere: this.physics.canPitHere,
      steerVisualDeg: THREE.MathUtils.radToDeg(this.physics.steerAngle),
      gamepadConnected: this.inputController.isGamepadConnected(),
      flagState: rc.flagState,
      blueFlagWarning: rc.blueFlagWarning,
      trackLimitWarnings: rc.trackLimitWarnings,
      penaltySeconds: rc.penaltySeconds,
      damagePct: v?.damage.totalDamagePct ?? 0,
      punctureRisk: Boolean(v?.damage.punctureActive),
      performanceMode: this.clock.isPerformanceMode(),
      trackStatus: this.trackLoadError ? 'unavailable' : (this.currentTrack?.sourceStatus ?? 'ready'),
      trackStatusDetail: this.trackLoadError ?? this.currentTrack?.statusDetail,
      criticalAlert: this.buildCriticalAlert(),
      lapEventSeq: this.lapEventSeq,
      lapEventKind: this.lapEventKind,
      lapEventTitle: this.lapEventTitle,
      lapEventSub: this.lapEventSub,
      liveTelemetry: this.cachedLiveTelemetry,
    });
  }

  private emitTelemetry(_forceSync = false): void {
    this.refreshLiveTelemetrySnapshot();
    this.emitCachedTelemetry();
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
    const dt = Math.min(rawDt, 0.25);

    const isPausedRace = this.phase === 'racing' && this.paused;

    if (this.currentTrack && !isPausedRace) {
      // Sample player inputs ONCE per render frame, held across all fixed 1/120s steps
      const sampledInput = this.inputController.sample();
      const track = this.currentTrack;

      if (this.phase === 'home') {
        if (this.homeOrbitPauseTimer > 0) {
          this.homeOrbitPauseTimer = Math.max(0, this.homeOrbitPauseTimer - dt);
        } else {
          this.homeOrbitAngle += dt * 0.22;
        }
      } else {
        this.stepOptionsScratch.deadzone = this.settings.steeringDeadzone;
        this.stepOptionsScratch.linearity = this.settings.steeringLinearity;
        this.stepOptionsScratch.autoThrottle = this.settings.autoThrottle;
        this.stepOptionsScratch.stabilityAssist = this.settings.stabilityAssist;
        this.stepOptionsScratch.brakingAssist = this.settings.brakingAssist;
        this.stepOptionsScratch.weather = this.raceConfig.weather;
        this.stepOptionsScratch.carSetup = this.settings.carSetup;

        const simStats = this.clock.advance(dt, (fixedDt, stepIndex, simTimeMs) => {
          const canMove = this.phase === 'menu' || (this.phase === 'racing' && this.raceControl.state.raceStarted);
          const rivalVehicles = this.rivalField.getVehicles();
          const allCars: VehicleAuthoritativeState[] = [this.physics.vehicle, ...rivalVehicles].filter(Boolean);

          this.collisionEventsScratch.length = 0;
          if (this.raceConfig.mode === 'grandprix' && this.rivalField.group.visible && canMove) {
            resolveVehicleCollisions(allCars, this.collisionEventsScratch);
          }

          const rcStep = this.raceControl.step({
            dt: fixedDt,
            simTimeMs,
            player: this.physics.vehicle,
            allCars,
            playerThrottle: sampledInput.throttle,
            track,
            collisions: this.collisionEventsScratch,
            mode: this.phase === 'menu' ? 'timetrial' : this.raceConfig.mode,
          });

          if (rcStep.startLightTick !== null) {
            this.trackHandle?.setStartLights(rcStep.startLightTick);
            this.audio.playStartLightBeep(rcStep.startLightTick === 0);
            if (rcStep.startLightTick === 0) {
              this.triggerLapEvent(
                'start',
                'LIGHTS OUT · RACE START',
                `${track.circuit.name} · ${this.raceConfig.totalLaps} Laps`
              );
            }
            this.emitTelemetry(true);
          }

          if (rcStep.pitBoxComplete) {
            this.audio.playPitWheelGun();
          }

          const playerS = this.physics.vehicle.s;
          this.rivalField.computePlayerTrafficWake(
            playerS,
            this.physics.vehicle.lateralOffsetM,
            this.physics.vehicle.forwardSpeedMs,
            this.trafficWake
          );

          const drsCheck = this.raceControl.isCarDrsEligible(
            this.physics.vehicle,
            allCars,
            track,
            this.phase === 'menu' ? 'timetrial' : this.raceConfig.mode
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

          if (this.rivalField.group.visible) {
            this.rivalField.stepFixed({
              dt: fixedDt,
              simTimeMs,
              stepIndex,
              canMove,
              weather: this.raceConfig.weather,
              playerVehicle: this.physics.vehicle,
              raceControl: this.raceControl,
              mode: this.phase === 'menu' ? 'timetrial' : this.raceConfig.mode,
              flagState: this.raceControl.state.flagState,
              trackEvolution: this.trackEvolution,
            });
          }

          // Effects/Shake on barrier & multi-car collision events
          if (this.collisionEventsScratch.length > 0) {
            for (let c = 0; c < this.collisionEventsScratch.length; c++) {
              const ev = this.collisionEventsScratch[c];
              if (ev.carId === 'player' || ev.otherId === 'player') {
                const hitNorm = Math.min(1, ev.impactSpeedMs / 26);
                this.cameraRig.addShake(Math.min(0.42, ev.impactSpeedMs * 0.015));
                this.audio.playImpact(hitNorm);
                this.inputController.triggerRumble(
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

          if (this.phase === 'racing') {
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
          }
        });

        // Interpolate visual transforms smoothly at display cadence
        this.physics.syncVisualPose(simStats.alpha);
        const rainBlink = isWetWeather(this.raceConfig.weather) && Math.floor(now / 220) % 2 === 0;
        this.rivalField.syncVisuals(simStats.alpha, this.skyRig.nightFactor, rainBlink);

        if (this.phase === 'racing' && this.physics.completedLapTrigger > this.lastHandledLapTrigger) {
          this.lastHandledLapTrigger = this.physics.completedLapTrigger;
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

      if (this.physics.barrierImpactStrength > 0.1) {
        this.cameraRig.addShake(this.physics.barrierImpactStrength * 0.45);
        this.audio.playImpact(this.physics.barrierImpactStrength);
        this.inputController.triggerRumble(
          Math.min(1, this.physics.barrierImpactStrength),
          Math.min(1, this.physics.barrierImpactStrength * 0.85),
          140
        );
      }

      const timeSec = now * 0.001;
      const raceSignals = resolveRaceSignals({
        flagState: this.raceControl.state.flagState,
        weather: this.raceConfig.weather,
        drsActive: this.physics.drsOpen,
        timeSec,
      });

      const nf = this.skyRig.nightFactor;
      const sunC = this.skyRig.sunColor;
      const horC = this.skyRig.horizonColor;
      const sprayDim = 1 - nf * 0.48;
      _sprayTintScratch.r = (sunC.r * 0.45 + horC.r * 0.55) * sprayDim;
      _sprayTintScratch.g = (sunC.g * 0.45 + horC.g * 0.55) * sprayDim;
      _sprayTintScratch.b = (sunC.b * 0.45 + horC.b * 0.55) * sprayDim;

      emitRaceEffects({
        particles: this.particles,
        pos: this.physics.position,
        forward: this.physics.forward,
        speedMs: this.physics.speedMs,
        slipAmount: this.physics.slipAmount,
        onCurb: this.physics.onCurb,
        impactStrength: this.physics.barrierImpactStrength,
        weather: this.raceConfig.weather,
        surface: this.physics.vehicle?.surface,
        rideHeightMm: this.physics.vehicle?.rideHeightMm,
        floorStallActive: this.physics.floorStallActive,
        skyTint: _sprayTintScratch,
      });

      if (this.phase === 'racing') {
        this.skidmarks.recordVehicleStep({
          pos: this.physics.position,
          forward: this.physics.forward,
          quat: this.physics.quaternion,
          speedMs: this.physics.speedMs,
          wheels: this.physics.vehicle?.wheels,
          slipAmount: this.physics.slipAmount,
          braking: this.physics.brakingVisual,
        });
        if (this.raceConfig.mode === 'grandprix' && this.rivalField.group.visible) {
          const rivalCars = this.rivalField.getVehicles();
          const wpRival = resolveWeatherProfile(this.raceConfig.weather);
          const camPos = this.camera.position;
          for (let i = 0; i < rivalCars.length; i++) {
            const rival = rivalCars[i];
            if (Math.abs(rival.forwardSpeedMs) > 6) {
              _rivalPosScratch.set(rival.x, rival.y, rival.z);
              _rivalFwdScratch.set(Math.sin(rival.heading), 0, Math.cos(rival.heading));
              _rivalQuatScratch.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, rival.heading);
              this.skidmarks.recordVehicleStep({
                pos: _rivalPosScratch,
                forward: _rivalFwdScratch,
                quat: _rivalQuatScratch,
                speedMs: rival.forwardSpeedMs,
                wheels: rival.wheels,
                slipAmount: 0,
                braking: rival.wheels[0].slipRatio < -0.16,
              });
              if (wpRival.sprayStrength > 0.05) {
                const dx = rival.x - camPos.x;
                const dz = rival.z - camPos.z;
                if (dx * dx + dz * dz < 78 * 78) {
                  emitRivalWetSpray({
                    particles: this.particles,
                    pos: _rivalPosScratch,
                    forward: _rivalFwdScratch,
                    speedMs: rival.forwardSpeedMs,
                    sprayStrength: wpRival.sprayStrength,
                    skyTint: _sprayTintScratch,
                  });
                }
              }
            }
          }
        }
      }

      const rainBlink = raceSignals.rainLightBlink;
      this.playerCar.group.position.copy(this.physics.position);
      this.playerCar.group.quaternion.copy(this.physics.quaternion);
      const pWheels = this.physics.vehicle?.wheels;
      if (pWheels) {
        _playerWheelLoads[0] = pWheels[0].normalLoadN;
        _playerWheelLoads[1] = pWheels[1].normalLoadN;
        _playerWheelLoads[2] = pWheels[2].normalLoadN;
        _playerWheelLoads[3] = pWheels[3].normalLoadN;
        _playerBrakeTemps[0] = pWheels[0].brakeTempC;
        _playerBrakeTemps[1] = pWheels[1].brakeTempC;
        _playerBrakeTemps[2] = pWheels[2].brakeTempC;
        _playerBrakeTemps[3] = pWheels[3].brakeTempC;
        _playerWheelBumps[0] = pWheels[0].bumpOffsetM ?? 0;
        _playerWheelBumps[1] = pWheels[1].bumpOffsetM ?? 0;
        _playerWheelBumps[2] = pWheels[2].bumpOffsetM ?? 0;
        _playerWheelBumps[3] = pWheels[3].bumpOffsetM ?? 0;
        _playerWheelSlips[0] = THREE.MathUtils.clamp(pWheels[0].slipAngleRad / 0.22, -1, 1);
        _playerWheelSlips[1] = THREE.MathUtils.clamp(pWheels[1].slipAngleRad / 0.22, -1, 1);
        _playerWheelSlips[2] = THREE.MathUtils.clamp(pWheels[2].slipAngleRad / 0.22, -1, 1);
        _playerWheelSlips[3] = THREE.MathUtils.clamp(pWheels[3].slipAngleRad / 0.22, -1, 1);
      }
      const rideHeightDeltaM = this.physics.vehicle
        ? THREE.MathUtils.clamp(((this.physics.vehicle.rideHeightMm ?? 24) - 24) * 0.001, -0.018, 0.014)
        : 0;
      this.playerCar.updateVisuals(
        this.physics.wheelSpinAngle,
        this.physics.steerAngle,
        this.physics.brakingVisual,
        this.skyRig.nightFactor,
        this.physics.bodyPitch,
        this.physics.bodyRoll,
        this.physics.drsOpen,
        rainBlink,
        pWheels ? _playerBrakeTemps : this.physics.peakBrakeTempC,
        pWheels ? _playerWheelLoads : undefined,
        pWheels ? _playerWheelBumps : undefined,
        rideHeightDeltaM,
        pWheels ? _playerWheelSlips : undefined
      );
      if (this.cameraMode === 'Cockpit' || this.cameraMode === 'T-Cam' || this.phase === 'home') {
        this.playerCar.updateCockpitDisplay(
          Math.abs(this.physics.speedMs) * 3.6,
          this.physics.gear,
          this.physics.rpmRatio,
          this.physics.ersEnergy,
          this.physics.drsOpen,
          this.physics.drsAvailable
        );
      }

      _skyLightScratch.sunColor.copy(this.skyRig.sunColor);
      _skyLightScratch.horizonColor.copy(this.skyRig.horizonColor);
      _skyLightScratch.nightFactor = this.skyRig.nightFactor;
      this.particles.update(
        Math.min(dt, 0.05),
        this.physics.position,
        this.raceConfig.weather,
        this.physics.forward,
        this.physics.speedMs,
        _skyLightScratch
      );
      this.skyRig.updateAnchor(this.physics.position, this.physics.forward);
      const wpFrame = resolveWeatherProfile(this.raceConfig.weather);
      const evoWetness = 1 - this.physics.surfaceDrynessPct / 100;
      const surfaceWet = wpFrame.isWet
        ? Math.max(wpFrame.wetness * 0.65, evoWetness)
        : wpFrame.wetness;
      this.trackHandle?.setSurfaceEvolution?.(
        surfaceWet,
        this.physics.surfaceDrynessPct / 100,
        wpFrame.rainIntensity,
        wpFrame.puddleCoverage,
        wpFrame.rippleSpeed
      );
      this.trackHandle?.setRaceSignals?.(
        this.raceControl.state.flagState,
        this.raceConfig.weather,
        this.physics.drsOpen,
        timeSec
      );
      this.trackHandle?.updateTime?.(timeSec, this.camera.position);
      this.updateCamera(Math.min(dt, 0.05), timeSec);

      const speedKmh = Math.abs(this.physics.speedMs) * 3.6;
      const audioLive = this.phase === 'racing' && !this.paused;
      if (audioLive && this.raceControl.state.raceStarted) {
        if (this.physics.gear !== this.prevAudioGear && speedKmh > 12) {
          this.audio.playGearShift(this.physics.gear > this.prevAudioGear);
        }
        const isDownshiftPop =
          this.physics.gear < this.prevAudioGear && this.physics.rpmRatio > 0.55 && speedKmh > 65;
        const isOverrunPop =
          this.prevAudioThrottle > 0.55 &&
          this.physics.throttleAmount < 0.14 &&
          this.physics.rpmRatio > 0.58 &&
          speedKmh > 95;
        if ((isDownshiftPop || isOverrunPop) && now - this.lastBackfireMs > 145) {
          this.lastBackfireMs = now;
          this.audio.playExhaustBackfire(isDownshiftPop ? 0.85 : 0.65);
          emitExhaustBackfire({
            particles: this.particles,
            pos: this.physics.position,
            forward: this.physics.forward,
            speedMs: this.physics.speedMs,
          });
        }
        if (this.physics.drsOpen !== this.prevAudioDrsOpen) {
          this.audio.playDrsToggle(this.physics.drsOpen);
        }
        if (this.physics.onCurb && speedKmh > 45) {
          this.inputController.triggerRumble(0.18, 0.34, 85);
        } else if (this.physics.slipAmount > 0.52 && speedKmh > 55) {
          this.inputController.triggerRumble(0.08, Math.min(0.55, this.physics.slipAmount * 0.6), 85);
        }
      }
      this.prevAudioGear = this.physics.gear;
      this.prevAudioDrsOpen = this.physics.drsOpen;
      this.prevAudioThrottle = this.physics.throttleAmount;

      this.nearbyAudioSlice.length = 0;
      if (audioLive && this.raceConfig.mode === 'grandprix' && this.rivalField.group.visible) {
        const rivalCars = this.rivalField.getVehicles();
        const camP = this.camera.position;
        let used = 0;
        for (let i = 0; i < rivalCars.length; i++) {
          const rival = rivalCars[i];
          const dx = rival.x - camP.x;
          const dy = rival.y - camP.y;
          const dz = rival.z - camP.z;
          const dSq = dx * dx + dy * dy + dz * dz;
          if (dSq > 85 * 85 || dSq < 0.5) continue;
          const invD = 1 / Math.sqrt(dSq);
          const rVx = Math.sin(rival.heading) * rival.forwardSpeedMs;
          const rVz = Math.cos(rival.heading) * rival.forwardSpeedMs;
          const pVx = this.physics.forward.x * this.physics.speedMs;
          const pVz = this.physics.forward.z * this.physics.speedMs;
          const closingRateMs = ((pVx - rVx) * dx + (pVz - rVz) * dz) * invD;
          if (used < 3) {
            const slot = this.nearbyAudioCars[used++];
            slot.distSq = dSq;
            slot.dx = dx;
            slot.dy = dy;
            slot.dz = dz;
            slot.speedMs = Math.abs(rival.forwardSpeedMs);
            slot.rpmRatio = rival.rpmRatio;
            slot.closingRateMs = closingRateMs;
          } else {
            let maxIdx = 0;
            if (this.nearbyAudioCars[1].distSq > this.nearbyAudioCars[maxIdx].distSq) maxIdx = 1;
            if (this.nearbyAudioCars[2].distSq > this.nearbyAudioCars[maxIdx].distSq) maxIdx = 2;
            if (dSq < this.nearbyAudioCars[maxIdx].distSq) {
              const slot = this.nearbyAudioCars[maxIdx];
              slot.distSq = dSq;
              slot.dx = dx;
              slot.dy = dy;
              slot.dz = dz;
              slot.speedMs = Math.abs(rival.forwardSpeedMs);
              slot.rpmRatio = rival.rpmRatio;
              slot.closingRateMs = closingRateMs;
            }
          }
        }
        for (let k = 0; k < used; k++) {
          this.nearbyAudioSlice.push(this.nearbyAudioCars[k]);
        }
      }

      this.audio.update(
        this.physics.rpmRatio,
        this.physics.throttleAmount,
        speedKmh,
        this.physics.slipAmount,
        this.physics.onCurb,
        this.physics.ersActive,
        audioLive,
        {
          weather: this.raceConfig.weather,
          surface: this.physics.vehicle?.surface,
          inPitLane: Boolean(this.physics.vehicle?.inPitLane || this.physics.pitting),
          preStart: this.phase === 'racing' && !this.raceControl.state.raceStarted,
          drsOpen: this.physics.drsOpen,
          slipstreamGainKmh: this.physics.slipstreamGainKmh,
          cameraMode: this.cameraMode,
          nearbyCars: this.nearbyAudioSlice,
          camForwardX: this.physics.forward.x,
          camForwardZ: this.physics.forward.z,
          menuAmbient: this.phase === 'home' || this.phase === 'menu',
        }
      );

      if (this.phase === 'racing' && this.raceConfig.mode === 'grandprix') {
        const curPos = this.rivalField.getPlayerPosition(
          this.physics.totalDistanceMeters,
          this.physics.raceFinished,
          this.physics.raceFinishTimeMs
        );
        if (curPos < this.prevPlayerPos && this.raceControl.state.raceStarted) {
          this.overtakesCount += this.prevPlayerPos - curPos;
        }
        this.prevPlayerPos = curPos;
      }

      if (this.phase === 'racing' && this.physics.raceFinished && !this.resultsTriggered) {
        this.resultsTriggered = true;
        this.recordGarageWearFromSession();
        const theoreticalBestMs = computeTheoreticalBestMs(this.physics.lapRecord.bestSectorsMs);
        const rcState = this.raceControl.state;
        const vState = this.physics.vehicle;
        const finalStandings = this.getCurrentStandings();
        this.callbacks.onRaceFinished({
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

      const emitInterval = this.device.isMobileOrTablet ? 0.1 : 0.066;
      this.hudEmitAccum += Math.min(dt, 0.05);
      if (this.phase !== 'home' && this.hudEmitAccum >= emitInterval) {
        this.hudEmitAccum = 0;
        this.emitTelemetry(false);
      }
    } else if (isPausedRace) {
      this.audio.update(0.2, 0, 0, 0, false, false, false, { menuAmbient: false });
    }

    // Live Planar Reflection Pass for wet asphalt & standing puddles (skipped on mobile/software GL/Performance)
    const wpRender = resolveWeatherProfile(this.raceConfig.weather);
    if (
      this.trackHandle &&
      wpRender.wetness > 0.04 &&
      this.planarReflection.isEnabled(this.settings.graphicsQuality)
    ) {
      const refl = this.planarReflection.updateAndRender({
        renderer: this.renderer,
        scene: this.scene,
        mainCamera: this.camera,
        planeY: this.physics.position.y,
        quality: this.settings.graphicsQuality,
        wetness: wpRender.wetness,
        viewportW: this.viewportWidth,
        viewportH: this.viewportHeight,
        trackHandle: this.trackHandle,
      });
      this.trackHandle.setReflectionTexture?.(refl.texture, refl.vpMatrix, refl.strength);
      this.lastReflStrength = refl.strength;
    } else if (this.lastReflStrength > 0) {
      this.trackHandle?.setReflectionTexture?.(null, undefined, 0);
      this.lastReflStrength = 0;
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

    const useComposer =
      Boolean(this.composer) &&
      !this.isSoftwareGl &&
      this.settings.graphicsQuality !== 'Performance' &&
      !this.device.isMobilePhone &&
      !this.settings.reducedMotion;
    if (useComposer && this.composer) {
      if (this.bloomPass) {
        this.bloomPass.strength =
          0.16 + this.skyRig.nightFactor * 0.20 + wpRender.wetness * 0.08;
      }
      if (this.lensPass) {
        this.lensPass.uniforms.uSpeedNorm.value = THREE.MathUtils.clamp(
          (Math.abs(this.physics.speedMs) * 3.6 - 140) / 200,
          0,
          1
        );
        this.lensPass.uniforms.uWetness.value = wpRender.wetness;
        this.lensPass.uniforms.uNight.value = this.skyRig.nightFactor;
      }
      this.composer.render();
      this.renderer.setRenderTarget(null);
    } else {
      this.renderer.render(this.scene, this.camera);
    }

    // Optional Live Virtual Rear-View Mirror (Desktop-only PiP viewport so phones/tablets avoid 2x scene render)
    if (
      this.phase === 'racing' &&
      !this.hudHidden &&
      !this.device.isMobileOrTablet &&
      w >= 900 &&
      h >= 560 &&
      this.settings.cameraTuning.rearMirror &&
      !this.isSoftwareGl
    ) {
      const mw = Math.min(260, Math.round(w * 0.28));
      const mh = 68;
      const safeTopPx = Math.round((this.settings.hudLayout.tvSafeMarginPct / 100) * h);
      const mx = Math.round((w - mw) * 0.5);
      const my = h - mh - (12 + safeTopPx);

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

  // Multi-car collision impulses are resolved deterministically inside fixed steps via CollisionWorld.

  public dispose(): void {
    this.disposed = true;
    this.tickActive = false;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);

    window.removeEventListener('resize', this.handleResize);
    window.removeEventListener('orientationchange', this.handleResize);
    window.visualViewport?.removeEventListener('resize', this.handleResize);
    document.removeEventListener('visibilitychange', this.handleVisibilityChange);

    const canvas = this.renderer.domElement;
    canvas.removeEventListener('webglcontextlost', this.handleContextLost);
    canvas.removeEventListener('webglcontextrestored', this.handleContextRestored);

    this.inputController.dispose();
    this.skidmarks.dispose();
    this.trackHandle?.dispose();
    this.trackAssetPool.dispose();
    this.planarReflection.dispose();
    this.bloomPass?.dispose();
    this.lensPass?.dispose();
    this.outputPass?.dispose();
    this.composer?.dispose();
    this.playerCar.dispose();
    this.rivalField.dispose();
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
