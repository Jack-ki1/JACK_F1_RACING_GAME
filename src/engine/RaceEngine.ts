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
  SteeringSensitivity,
  TimePreset,
  TrackData,
} from '../types/racing';
import { AiFieldManager } from './aiField';
import { ProceduralAudioEngine } from './audioEngine';
import { CarInputState, F1PhysicsController } from './carPhysics';
import { createF1Car, F1CarRig } from './f1CarBuilder';
import { createGlbF1CarRig, preloadCarGlb } from './glbCarRig';
import { RaceParticleSystem } from './particleSystem';
import { createProceduralTextures, ProceduralTexturePack } from './proceduralTextures';
import { createSkyAndLighting, SkyLightingRig } from './skyAndLighting';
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
  onRaceFinished: (standings: DriverStanding[], lapTimeMs: number | null) => void;
  onSettingsSync: (patch: {
    cameraMode?: CameraMode;
    timePreset?: TimePreset;
    steeringSensitivity?: SteeringSensitivity;
    phase?: GamePhase;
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

  private trackHandle: TrackSceneHandle | null = null;
  private currentTrack: TrackData | null = null;
  private loadingCircuitId: string | null = null;
  private playerCarLoadSeq = 0;

  private phase: GamePhase = 'home';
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

  // Grand Prix 5-Light Start Sequence
  private startLightsCount = -1; // 0..5 during countdown, -1 = GO
  private countdownTimer = 0;
  private raceStarted = true;
  private resultsTriggered = false;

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
  private lastTime = performance.now();
  private hudEmitAccum = 0;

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
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.1;
    const isCoarsePointer =
      typeof window !== 'undefined' &&
      (Boolean(window.matchMedia?.('(any-pointer: coarse)').matches) ||
        navigator.maxTouchPoints > 0);
    this.renderer.setPixelRatio(
      this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, isCoarsePointer ? 1.65 : 2)
    );
    this.renderer.setSize(
      container.clientWidth || window.innerWidth,
      container.clientHeight || window.innerHeight
    );
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const canvas = this.renderer.domElement;
    canvas.style.display = 'block';
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    container.appendChild(canvas);

    canvas.addEventListener('webglcontextlost', this.handleContextLost);
    canvas.addEventListener('webglcontextrestored', this.handleContextRestored);

    this.scene = new THREE.Scene();

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();

    const aspect =
      (container.clientWidth || window.innerWidth) /
      Math.max(1, container.clientHeight || window.innerHeight);
    this.camera = new THREE.PerspectiveCamera(62, aspect, 0.15, 7500);
    this.mirrorCamera = new THREE.PerspectiveCamera(58, 3.2, 0.2, 1200);

    this.textures = createProceduralTextures(this.renderer.capabilities.getMaxAnisotropy());
    this.skyRig = createSkyAndLighting(this.scene, this.isSoftwareGl);
    this.skyRig.applyPreset(this.timePreset, this.renderer, this.raceConfig.weather);

    this.playerCar = createF1Car(this.selectedLivery, this.textures, false, this.raceConfig.carEra, '16');
    this.ghostCar = createF1Car(this.selectedLivery, this.textures, true, this.raceConfig.carEra, '16', true);
    this.ghostCar.group.visible = false;

    this.aiField = new AiFieldManager(this.textures);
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

    const monza = CIRCUITS.find((c) => c.id === 'it-1922') ?? CIRCUITS[0];
    void this.selectCircuit(monza);
    void preloadCarGlb();
    if (this.raceConfig.carEra === '2026') {
      void this.loadGlbPlayerCar('2026');
    }

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    this.lastTime = performance.now();
    this.tick();
  }

  public applySettings(next: GameSettings): void {
    this.settings = next;
    this.audio.setVolumes(next.masterVolume, next.engineVolume, next.sfxVolume);

    if (!this.isSoftwareGl) {
      const isCoarse =
        Boolean(window.matchMedia?.('(any-pointer: coarse)').matches) ||
        navigator.maxTouchPoints > 0;
      const targetPr =
        next.graphicsQuality === 'Performance'
          ? 1
          : next.graphicsQuality === 'High'
            ? Math.min(window.devicePixelRatio, 2)
            : Math.min(window.devicePixelRatio, isCoarse ? 1.65 : 1.75);
      this.renderer.setPixelRatio(targetPr);
      this.renderer.shadowMap.enabled = next.graphicsQuality !== 'Performance';
    }
    this.skyRig.setShadowQuality(next.graphicsQuality);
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
    }
    this.playerCar.setTireCompound(cfg.tireCompound);
    this.audio.setVoice(getCarEraSpec(cfg.carEra).audioVoice);

    if (weatherChanged) {
      this.skyRig.applyPreset(this.timePreset, this.renderer, cfg.weather);
      this.trackHandle?.setWetMode(cfg.weather === 'Wet');
    }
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
    this.trackHandle = buildTrackScene(track, this.textures);
    this.trackHandle.setNightModeFactor(this.skyRig.nightFactor);
    this.trackHandle.setWetMode(this.raceConfig.weather === 'Wet');
    this.scene.add(this.trackHandle.group);

    this.qualifiedGridSlot = 0;
    this.setupSession(this.phase === 'menu', this.phase === 'home');
    this.callbacks.onTrackLoaded(track);
    this.emitTelemetry();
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

    if (!inMenuAttract && !inHomeShowroom && this.raceConfig.mode === 'grandprix') {
      // 5-Red-Light Countdown
      this.startLightsCount = 1;
      this.countdownTimer = 0;
      this.raceStarted = false;
      this.trackHandle?.setStartLights(1);
      this.audio.playStartLightBeep(false);
    } else {
      this.startLightsCount = -1;
      this.raceStarted = true;
      this.trackHandle?.setStartLights(0);
    }

    this.cameraInitialized = false;
  }

  public openHome(): void {
    this.phase = 'home';
    this.clearInputs();
    this.setupSession(false, true);
    this.callbacks.onSettingsSync({ phase: 'home', autopilot: false });
    this.emitTelemetry();
  }

  public nudgeHomeOrbit(deltaRad: number): void {
    if (this.phase !== 'home') return;
    this.homeOrbitAngle += deltaRad;
    this.homeOrbitPauseTimer = 2.6;
  }

  public startRace(): void {
    this.audio.unlock();
    this.phase = 'racing';
    this.setupSession(false, false);
    this.callbacks.onSettingsSync({ phase: 'racing', autopilot: false });
    this.emitTelemetry();
  }

  public openMenu(): void {
    this.phase = 'menu';
    this.clearInputs();
    this.setupSession(true, false);
    this.callbacks.onSettingsSync({ phase: 'menu', autopilot: true });
    this.emitTelemetry();
  }

  public setSteeringSensitivity(val: SteeringSensitivity): void {
    this.physics.steeringSensitivity = val;
    this.callbacks.onSettingsSync({ steeringSensitivity: val });
  }

  public setTimePreset(preset: TimePreset): void {
    this.timePreset = preset;
    this.skyRig.applyPreset(preset, this.renderer, this.raceConfig.weather);
    this.trackHandle?.setNightModeFactor(this.skyRig.nightFactor);
    this.callbacks.onSettingsSync({ timePreset: preset });
  }

  public setCameraMode(mode: CameraMode): void {
    this.cameraMode = mode;
    this.cameraInitialized = false;
    this.callbacks.onSettingsSync({ cameraMode: mode });
  }

  public setLivery(livery: LiveryOption): void {
    this.selectedLivery = livery;
    this.playerCar.setLivery(livery);
  }

  public toggleMute(): void {
    this.audio.unlock();
    const muted = this.audio.toggleMute();
    this.callbacks.onSettingsSync({ muted });
    this.emitTelemetry();
  }

  public toggleAutopilot(): void {
    this.audio.unlock();
    this.physics.autopilot = !this.physics.autopilot;
    this.callbacks.onSettingsSync({ autopilot: this.physics.autopilot });
    this.emitTelemetry();
  }

  public toggleGhost(): void {
    this.physics.ghostEnabled = !this.physics.ghostEnabled;
    this.callbacks.onSettingsSync({ ghostEnabled: this.physics.ghostEnabled });
    this.emitTelemetry();
  }

  public triggerPitStop(): void {
    if (this.physics.triggerPitStop(this.raceConfig.tireCompound)) {
      this.audio.playPitWheelGun();
    }
  }

  public resetCar(): void {
    this.setupSession(false);
    this.emitTelemetry();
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

  private handleResize = () => {
    if (this.disposed) return;
    const w = this.container.clientWidth || window.innerWidth;
    const h = Math.max(1, this.container.clientHeight || window.innerHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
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
      this.openMenu();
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
      this.emitTelemetry();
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

    // Gamepad API polling (Xbox / PlayStation / USB Wheel / TV Gamepad)
    const pads = navigator.getGamepads?.();
    if (pads) {
      for (const pad of pads) {
        if (!pad || !pad.connected) continue;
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
      this.camera.fov = 44 + portraitBoost * 0.72;
      this.camera.updateProjectionMatrix();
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

    this.camera.fov = THREE.MathUtils.clamp(
      THREE.MathUtils.damp(this.camera.fov, targetFov, 8, dt),
      40,
      110
    );
    this.camera.updateProjectionMatrix();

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

  private emitTelemetry(): void {
    const standings =
      this.raceConfig.mode === 'grandprix' || this.phase === 'menu'
        ? this.getCurrentStandings()
        : [];
    const playerStanding = standings.find((s) => s.isPlayer);

    this.callbacks.onTelemetry({
      speedKmh: Math.round(Math.abs(this.physics.speedMs) * 3.6),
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
        { ...this.physics.sectors[0] },
        { ...this.physics.sectors[1] },
        { ...this.physics.sectors[2] },
      ],
      progressT: this.physics.progressT,
      ghostProgressT: this.physics.ghostProgressT,
      currentElevationM: this.physics.currentElevationM,
      currentGradePct: this.physics.currentGradePct,
      offTrack: this.physics.offTrack,
      autopilot: this.physics.autopilot,
      ghostEnabled: this.physics.ghostEnabled,
      muted: this.audio.isMuted(),
      hudHidden: this.hudHidden,
      raceMode: this.raceConfig.mode,
      carEra: this.raceConfig.carEra,
      startLightsCount: this.startLightsCount,
      raceStarted: this.raceStarted,
      playerPosition: playerStanding?.position ?? 1,
      totalCars: this.raceConfig.mode === 'grandprix' ? 11 : 1,
      standings,
      ersEnergy: this.physics.ersEnergy,
      ersActive: this.physics.ersActive,
      drsAvailable: this.physics.drsAvailable,
      drsOpen: this.physics.drsOpen,
      tireCompound: this.physics.tireCompound,
      tireWear: this.physics.tireWear,
      pitting: this.physics.pitting,
      pitTimerSec: this.physics.pitTimerSec,
      canPitHere: this.physics.canPitHere,
      steerVisualDeg: THREE.MathUtils.radToDeg(this.physics.steerAngle),
      gamepadConnected: this.gamepadConnected,
    });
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
    if (this.disposed) return;

    const now = performance.now();
    const rawDt = Math.max(0.001, (now - this.lastTime) / 1000);
    this.lastTime = now;
    const dt = Math.min(rawDt, 0.05);

    if (this.currentTrack) {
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
          }
          this.emitTelemetry();
        }
      }

      const input = this.gatherInputState();
      const canMove = this.phase === 'menu' || (this.phase === 'racing' && this.raceStarted);

      if (this.phase !== 'home') {
        this.physics.step(
          dt,
          input,
          {
            deadzone: this.settings.steeringDeadzone,
            linearity: this.settings.steeringLinearity,
            autoThrottle: this.settings.autoThrottle,
            stabilityAssist: this.settings.stabilityAssist,
            brakingAssist: this.settings.brakingAssist,
            weather: this.raceConfig.weather,
          },
          canMove
        );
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

      // Step AI Field
      const playerS = this.physics.progressT * this.currentTrack.totalLength;
      this.aiField.step(
        dt,
        canMove,
        this.raceConfig.weather,
        this.skyRig.nightFactor,
        this.physics.position,
        playerS,
        (dx, dz, strength) => {
          this.physics.nudgePosition(dx, dz);
          this.cameraShake = Math.max(this.cameraShake, strength * 0.25);
          this.audio.playImpact(strength * 0.6);
        }
      );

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
        this.phase === 'racing'
      );

      // Check race completion
      if (this.phase === 'racing' && this.physics.raceFinished && !this.resultsTriggered) {
        this.resultsTriggered = true;
        if (this.raceConfig.mode === 'qualifying') {
          // Determine grid slot from qualifying lap time vs benchmark
          const lapS = (this.physics.lastLapMs ?? 90000) / 1000;
          const refS = this.currentTrack.circuit.lengthKm / 0.062; // ~223 km/h avg benchmark
          const ratio = lapS / refS;
          this.qualifiedGridSlot = THREE.MathUtils.clamp(Math.round((ratio - 0.92) * 35), 0, 10);
          this.callbacks.onRaceFinished(
            [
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
            ],
            this.physics.lastLapMs
          );
        } else {
          this.callbacks.onRaceFinished(this.getCurrentStandings(), this.physics.lastLapMs);
        }
      }

      this.hudEmitAccum += dt;
      if (this.phase !== 'home' && this.hudEmitAccum >= 0.066) {
        this.hudEmitAccum = 0;
        this.emitTelemetry();
      }
    }

    // Main Viewport Render
    const w = this.container.clientWidth || window.innerWidth;
    const h = Math.max(1, this.container.clientHeight || window.innerHeight);
    this.renderer.setScissorTest(false);
    this.renderer.setViewport(0, 0, w, h);
    this.renderer.render(this.scene, this.camera);

    // Optional Live Virtual Rear-View Mirror (PiP viewport at top-center, desktop/tablet only)
    if (
      this.phase === 'racing' &&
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
      this.mirrorCamera.aspect = mw / Math.max(1, mh);
      this.mirrorCamera.updateProjectionMatrix();
      this.mirrorCamera.lookAt(_camDesiredLook);

      this.renderer.setScissorTest(true);
      this.renderer.setScissor(mx, my, mw, mh);
      this.renderer.setViewport(mx, my, mw, mh);
      this.renderer.clearDepth();
      this.renderer.render(this.scene, this.mirrorCamera);
      this.renderer.setScissorTest(false);
    }

    if (this.isSoftwareGl) {
      this.afterDraw(this.tick);
    } else {
      this.frameId = requestAnimationFrame(this.tick);
    }
  };

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);

    window.removeEventListener('resize', this.handleResize);
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('blur', this.handleWindowBlur);
    window.removeEventListener('deviceorientation', this.handleDeviceOrientation);
    window.removeEventListener('gamepadconnected', this.handleGamepadChange);
    window.removeEventListener('gamepaddisconnected', this.handleGamepadChange);

    const canvas = this.renderer.domElement;
    canvas.removeEventListener('webglcontextlost', this.handleContextLost);
    canvas.removeEventListener('webglcontextrestored', this.handleContextRestored);

    this.trackHandle?.dispose();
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
