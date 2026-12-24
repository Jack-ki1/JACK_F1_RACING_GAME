import * as THREE from 'three';
import { getCarEraSpec } from '../../data/cars';
import { resolveRaceSignals } from '../../domain/raceSignals';
import { isWetWeather, resolveWeatherProfile } from '../../domain/weather';
import { emitRaceEffects, emitRivalWetSpray } from '../../rendering/Effects';
import { clearTrackCache, loadValidatedTrack } from '../../track/TrackLoader';
import { TrackSpatialIndex } from '../../track/TrackSpatialIndex';
import {
  CameraMode,
  CarEraId,
  CircuitMeta,
  GamePhase,
  GameSettings,
  LiveryOption,
  RaceConfig,
  RaceFlagState,
  TimePreset,
  TireCompound,
  TrackData,
} from '../../types/racing';
import { F1CarRig } from '../f1CarBuilder';
import { createGlbF1CarRig, hasGlbAssetForEra, preloadCarGlb } from '../glbCarRig';
import { RaceParticleSystem } from '../particleSystem';
import { createProceduralTextures, ProceduralTexturePack } from '../proceduralTextures';
import { RivalFieldManager } from '../rivalField';
import { SkidmarkTrailSystem } from '../SkidmarkTrailSystem';
import { createSkyAndLighting, SkyLightingRig } from '../skyAndLighting';
import { createVehicleRig } from '../supercarBuilder';
import { getCircuitVenueProfile, VenueBiome } from '../terrainBuilder';
import { TrackAssetPool } from '../trackAssetPool';
import { buildTrackSceneAsync, TrackSceneHandle } from '../trackMeshBuilder';
import { F1PhysicsController } from '../carPhysics';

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

export class SceneService {
  public readonly textures: ProceduralTexturePack;
  public readonly skyRig: SkyLightingRig;
  public playerCar: F1CarRig;
  public ghostCar: F1CarRig | null = null;
  public readonly rivalField: RivalFieldManager;
  public readonly particles: RaceParticleSystem;
  public readonly skidmarks: SkidmarkTrailSystem;
  public readonly trackAssetPool = new TrackAssetPool();

  public trackHandle: TrackSceneHandle | null = null;
  public currentTrack: TrackData | null = null;
  public spatialIndex: TrackSpatialIndex | null = null;
  public loadingCircuitId: string | null = null;
  public trackLoadError: string | null = null;

  private readonly scene: THREE.Scene;
  private readonly renderer: THREE.WebGLRenderer;
  private playerCarLoadSeq = 0;

  constructor(
    scene: THREE.Scene,
    renderer: THREE.WebGLRenderer,
    initialEra: CarEraId,
    initialLivery: LiveryOption,
    isSoftwareGl = false
  ) {
    this.scene = scene;
    this.renderer = renderer;

    this.textures = createProceduralTextures(renderer.capabilities.getMaxAnisotropy());
    this.skyRig = createSkyAndLighting(scene, isSoftwareGl);
    this.playerCar = createVehicleRig(initialEra, initialLivery, this.textures, false, '16');
    if (hasGlbAssetForEra(initialEra)) {
      this.playerCar.group.visible = false;
      void preloadCarGlb(initialEra);
    }
    this.ghostCar = createVehicleRig(initialEra, initialLivery, this.textures, true, '00');
    this.ghostCar.group.visible = false;
    this.rivalField = new RivalFieldManager(
      this.textures,
      initialEra,
      renderer.capabilities.getMaxAnisotropy(),
      true
    );
    this.particles = new RaceParticleSystem(this.textures);
    this.skidmarks = new SkidmarkTrailSystem();

    scene.add(
      this.playerCar.group,
      this.ghostCar.group,
      this.rivalField.group,
      this.particles.group,
      this.skidmarks.group
    );
  }

  public initSkyRig(
    isSoftwareGl: boolean,
    weather: RaceConfig['weather'],
    timePreset: TimePreset = 'Day'
  ): void {
    void isSoftwareGl;
    this.skyRig.applyPreset(timePreset, this.renderer, weather);
  }

  public getCurrentBiome(): VenueBiome | undefined {
    return this.currentTrack ? getCircuitVenueProfile(this.currentTrack.circuit).biome : undefined;
  }

  public syncTrackAtmosphere(): void {
    this.trackHandle?.setNightModeFactor(this.skyRig.nightFactor);
    this.trackHandle?.setAtmosphere(
      this.skyRig.horizonColor,
      this.skyRig.sunDirection,
      this.skyRig.sunColor,
      this.skyRig.nightFactor,
      this.skyRig.cloudCover
    );
  }

  public applyWeather(weather: RaceConfig['weather'], timePreset: TimePreset = 'Day'): void {
    const wp = resolveWeatherProfile(weather);
    this.skyRig.applyPreset(timePreset, this.renderer, weather, this.getCurrentBiome());
    this.trackHandle?.setWetMode(wp.isWet);
    const initialDryness = wp.id === 'PostRain' ? 0.78 : wp.isWet ? 0.14 : 1.0;
    this.trackHandle?.setSurfaceEvolution?.(
      wp.wetness,
      initialDryness,
      wp.rainIntensity,
      wp.puddleCoverage,
      wp.rippleSpeed
    );
    this.syncTrackAtmosphere();
  }

  public async loadGlbPlayerCar(
    eraId: CarEraId,
    selectedLivery: LiveryOption,
    tireCompound: TireCompound,
    isDisposed: () => boolean,
    onMenuWake: () => void,
    carNumber = '26'
  ): Promise<void> {
    if (!hasGlbAssetForEra(eraId)) return;
    const seq = ++this.playerCarLoadSeq;
    try {
      const glbRig = await createGlbF1CarRig(
        selectedLivery,
        this.textures,
        eraId,
        this.renderer.capabilities.getMaxAnisotropy(),
        false,
        carNumber
      );
      if (isDisposed() || seq !== this.playerCarLoadSeq) {
        glbRig.dispose();
        return;
      }
      glbRig.setTireCompound(tireCompound);
      glbRig.group.position.copy(this.playerCar.group.position);
      glbRig.group.quaternion.copy(this.playerCar.group.quaternion);
      this.scene.remove(this.playerCar.group);
      this.playerCar.dispose();
      this.playerCar = glbRig;
      this.scene.add(this.playerCar.group);
      onMenuWake();
    } catch (err) {
      console.warn(`Shipped GLB failed for ${eraId}; showing the placeholder chassis.`, err);
      if (!isDisposed() && seq === this.playerCarLoadSeq) {
        this.playerCar.group.visible = true;
      }
    }
  }

  public rebuildPlayerCar(
    eraId: CarEraId,
    variantId: string | undefined,
    selectedLivery: LiveryOption,
    tireCompound: TireCompound,
    isDisposed: () => boolean,
    onMenuWake: () => void
  ): void {
    ++this.playerCarLoadSeq;
    const eraSpec = getCarEraSpec(eraId);
    const variant = eraSpec.variants.find((v) => v.id === variantId) ?? eraSpec.variants[0];
    const num = variant?.number ?? '16';

    this.scene.remove(this.playerCar.group);
    this.playerCar.dispose();
    if (this.ghostCar) {
      this.scene.remove(this.ghostCar.group);
      this.ghostCar.dispose();
    }

    this.playerCar = createVehicleRig(eraId, selectedLivery, this.textures, false, num);
    this.playerCar.group.visible = !hasGlbAssetForEra(eraId);
    this.playerCar.setTireCompound(tireCompound);
    this.ghostCar = createVehicleRig(eraId, selectedLivery, this.textures, true, '00');
    this.ghostCar.group.visible = false;
    this.scene.add(this.playerCar.group, this.ghostCar.group);

    if (hasGlbAssetForEra(eraId)) {
      void preloadCarGlb(eraId);
      void this.loadGlbPlayerCar(eraId, selectedLivery, tireCompound, isDisposed, onMenuWake, num);
    }
  }

  public async loadCircuitScene(params: {
    circuit: CircuitMeta;
    forceReload: boolean;
    raceConfig: RaceConfig;
    settings: GameSettings;
    isDisposed: () => boolean;
    onLoadState?: (loading: boolean, error: string | null) => void;
  }): Promise<TrackData | null> {
    const { circuit, forceReload, raceConfig, settings, isDisposed, onLoadState } = params;
    this.loadingCircuitId = circuit.id;
    this.trackLoadError = null;
    onLoadState?.(true, null);
    if (forceReload) {
      clearTrackCache(circuit.id);
    }

    let track: TrackData;
    try {
      track = await loadValidatedTrack(circuit);
    } catch (err) {
      if (isDisposed() || this.loadingCircuitId !== circuit.id) return null;
      const msg = err instanceof Error ? err.message : 'Unable to load circuit geometry.';
      this.trackLoadError = msg;
      onLoadState?.(false, msg);
      return null;
    }
    if (isDisposed() || this.loadingCircuitId !== circuit.id) return null;

    if (this.trackHandle) {
      this.scene.remove(this.trackHandle.group);
      this.trackHandle.dispose();
      this.trackHandle = null;
    }

    this.currentTrack = track;
    this.spatialIndex = new TrackSpatialIndex(track);
    // PBR scans are local/offline-safe, but defer their requests until the first
    // circuit load so the home and garage experience stays lightweight.
    this.textures.loadTrackSurfaceMaps();
    const wp = resolveWeatherProfile(raceConfig.weather);
    const builtHandle = await buildTrackSceneAsync(track, this.textures, this.trackAssetPool);
    if (isDisposed() || this.loadingCircuitId !== circuit.id) {
      builtHandle.dispose();
      return null;
    }
    this.trackHandle = builtHandle;
    this.skyRig.applyPreset(
      raceConfig.timePreset ?? 'Day',
      this.renderer,
      raceConfig.weather,
      this.getCurrentBiome()
    );
    this.trackHandle.setNightModeFactor(this.skyRig.nightFactor);
    this.trackHandle.setWetMode(wp.isWet);
    this.trackHandle.setSurfaceEvolution?.(
      wp.wetness,
      wp.id === 'PostRain' ? 0.78 : wp.isWet ? 0.14 : 1.0,
      wp.rainIntensity,
      wp.puddleCoverage,
      wp.rippleSpeed
    );
    this.trackHandle.setTrackDebugVisible(Boolean(settings.showTrackDebugOverlay));
    this.particles.setOcclusionVolumes(this.trackHandle.rainOcclusionVolumes ?? []);
    this.syncTrackAtmosphere();
    this.scene.add(this.trackHandle.group);
    return track;
  }

  public syncFrameVisuals(params: {
    nowMs: number;
    dt: number;
    timeSec: number;
    alpha: number;
    phase: GamePhase;
    cameraMode: CameraMode;
    flagState: RaceFlagState;
    raceConfig: RaceConfig;
    effectiveWeather?: RaceConfig['weather'];
    physics: F1PhysicsController;
    camPos: THREE.Vector3;
  }): void {
    const {
      nowMs,
      dt,
      timeSec,
      alpha,
      phase,
      cameraMode,
      flagState,
      raceConfig,
      effectiveWeather,
      physics,
      camPos,
    } = params;
    const weather = effectiveWeather ?? raceConfig.weather;

    const safeDt = Math.min(dt, 0.05);
    const rainBlink = isWetWeather(weather) && Math.floor(nowMs / 220) % 2 === 0;
    this.rivalField.syncVisuals(alpha, this.skyRig.nightFactor, rainBlink, safeDt);

    const raceSignals = resolveRaceSignals({
      flagState,
      weather,
      drsActive: physics.drsOpen,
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
      pos: physics.position,
      forward: physics.forward,
      speedMs: physics.speedMs,
      slipAmount: physics.slipAmount,
      onCurb: physics.onCurb,
      impactStrength: physics.barrierImpactStrength,
      weather,
      surface: physics.vehicle?.surface,
      rideHeightMm: physics.vehicle?.rideHeightMm,
      floorStallActive: physics.floorStallActive,
      skyTint: _sprayTintScratch,
    });

    if (phase === 'racing') {
      this.skidmarks.recordVehicleStep({
        pos: physics.position,
        forward: physics.forward,
        quat: physics.quaternion,
        speedMs: physics.speedMs,
        wheels: physics.vehicle?.wheels,
        slipAmount: physics.slipAmount,
        braking: physics.brakingVisual,
      });
      if (raceConfig.mode === 'grandprix' && this.rivalField.group.visible) {
        const rivalCars = this.rivalField.getVehicles();
        const wpRival = resolveWeatherProfile(weather);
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
              const dSq = dx * dx + dz * dz;
              if (dSq < 78 * 78) {
                emitRivalWetSpray({
                  particles: this.particles,
                  pos: _rivalPosScratch,
                  forward: _rivalFwdScratch,
                  speedMs: rival.forwardSpeedMs,
                  sprayStrength: wpRival.sprayStrength,
                  skyTint: _sprayTintScratch,
                  nearCamera: dSq < 52 * 52,
                });
              }
            }
          }
        }
      }
    }

    this.playerCar.group.position.copy(physics.position);
    this.playerCar.group.quaternion.copy(physics.quaternion);
    const pWheels = physics.vehicle?.wheels;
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
    const rideHeightDeltaM = physics.vehicle
      ? THREE.MathUtils.clamp(((physics.vehicle.rideHeightMm ?? 24) - 24) * 0.001, -0.018, 0.014)
      : 0;
    const zxFlapOpen =
      physics.drsOpen ||
      (physics.carEra === '2026' && physics.activeAeroMode === 'X');
    this.playerCar.setCockpitViewActive?.(cameraMode === 'In-Vehicle' && phase === 'racing');
    this.playerCar.updateVisuals(
      physics.wheelSpinAngle,
      physics.steerAngle,
      physics.brakingVisual,
      this.skyRig.nightFactor,
      physics.bodyPitch,
      physics.bodyRoll,
      zxFlapOpen,
      raceSignals.rainLightBlink,
      pWheels ? _playerBrakeTemps : physics.peakBrakeTempC,
      pWheels ? _playerWheelLoads : undefined,
      pWheels ? _playerWheelBumps : undefined,
      rideHeightDeltaM,
      pWheels ? _playerWheelSlips : undefined,
      safeDt
    );
    if (cameraMode === 'Nose' || cameraMode === 'In-Vehicle' || phase === 'home') {
      this.playerCar.updateCockpitDisplay(
        Math.abs(physics.speedMs) * 3.6,
        physics.gear,
        physics.rpmRatio,
        physics.ersEnergy,
        physics.drsOpen,
        physics.drsAvailable
      );
    }

    if (this.ghostCar) {
      const ghostDx = physics.ghostPosition.x - physics.position.x;
      const ghostDz = physics.ghostPosition.z - physics.position.z;
      const ghostOnTopOfCar = ghostDx * ghostDx + ghostDz * ghostDz < 4;
      const showGhost = phase === 'racing' && physics.ghostVisible && !ghostOnTopOfCar;
      this.ghostCar.group.visible = showGhost;
      if (showGhost) {
        this.ghostCar.group.position.copy(physics.ghostPosition);
        this.ghostCar.group.quaternion.copy(physics.ghostQuaternion);
        this.ghostCar.updateVisuals(
          physics.ghostWheelSpin,
          physics.ghostSteerAngle,
          false,
          this.skyRig.nightFactor,
          0,
          0,
          false,
          false
        );
      }
    }

    if (
      phase === 'racing' &&
      raceConfig.mode === 'grandprix' &&
      raceConfig.totalLaps >= 5 &&
      (raceConfig.timePreset === 'Sunset' ||
        raceConfig.timePreset === 'Dusk' ||
        raceConfig.timePreset === 'GoldenRain')
    ) {
      const progress = THREE.MathUtils.clamp(
        ((physics.lapNumber - 1) + physics.progressT) / Math.max(1, raceConfig.totalLaps),
        0,
        1
      );
      const prevNight = this.skyRig.nightFactor;
      this.skyRig.applyProgressiveDuskToNight(
        raceConfig.timePreset,
        progress,
        this.renderer,
        weather,
        this.getCurrentBiome()
      );
      if (Math.abs(this.skyRig.nightFactor - prevNight) > 0.005) {
        this.syncTrackAtmosphere();
      }
    }

    _skyLightScratch.sunColor.copy(this.skyRig.sunColor);
    _skyLightScratch.horizonColor.copy(this.skyRig.horizonColor);
    _skyLightScratch.nightFactor = this.skyRig.nightFactor;
    this.particles.update(
      Math.min(dt, 0.05),
      physics.position,
      weather,
      physics.forward,
      physics.speedMs,
      _skyLightScratch
    );
    this.skyRig.updateAnchor(physics.position, physics.forward);

    const wpFrame = resolveWeatherProfile(weather);
    const baseDryness = physics.surfaceDrynessPct / 100;
    const drynessNorm = wpFrame.id === 'PostRain' ? Math.max(0.74, baseDryness) : baseDryness;
    const evoWetness = 1 - drynessNorm;
    const surfaceWet = wpFrame.isWet ? Math.max(wpFrame.wetness * 0.72, evoWetness) : wpFrame.wetness;
    const liveRubberBoost = THREE.MathUtils.clamp((physics.trackRubberPct - 8) / 92, 0, 1);
    this.trackHandle?.setSurfaceEvolution?.(
      surfaceWet,
      drynessNorm,
      wpFrame.rainIntensity,
      wpFrame.puddleCoverage,
      wpFrame.rippleSpeed,
      liveRubberBoost
    );
    this.trackHandle?.setRaceSignals?.(flagState, weather, physics.drsOpen, timeSec);
    this.trackHandle?.updateTime?.(timeSec, camPos);
  }

  public dispose(): void {
    this.skidmarks.dispose();
    this.trackHandle?.dispose();
    this.trackAssetPool.dispose();
    this.playerCar.dispose();
    this.ghostCar?.dispose();
    this.rivalField.dispose();
    this.particles.dispose();
    this.skyRig.dispose();
    this.textures.dispose();
  }
}
