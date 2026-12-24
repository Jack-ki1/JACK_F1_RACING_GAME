import * as THREE from 'three';
import {
  computeRivalDriverCommand,
  createRivalControllerMemory,
  RivalControllerMemory,
} from '../rivals/RivalDriverController';
import {
  buildSeededRivalProfile,
  chooseSeededStartCompound,
  RivalDriverTraits,
} from '../rivals/PitStrategyPlanner';
import { cloneVehicleState, VehicleAuthoritativeState } from '../domain/vehicleState';
import { DEFAULT_CAR_SETUP } from '../persistence/settingsStore';
import { RaceControl } from '../simulation/RaceControl';
import { TrackEvolutionField } from '../simulation/TrackEvolution';
import {
  createVehicleState,
  getInterpolatedPose,
  stepVehicleDynamics,
} from '../simulation/VehicleModel';
import { getCarEraSpec } from '../data/cars';
import { resolvePitCorridorEnvelope } from '../simulation/WheelContact';
import { interpolateTrackSample } from '../track/TrackAssetSchema';
import { getCircuitVenueProfile } from './terrainBuilder';
import { TrackSpatialIndex } from '../track/TrackSpatialIndex';
import {
  CarEraId,
  DriverStanding,
  GameMode,
  LiveryOption,
  RaceFlagState,
  RivalDifficulty,
  TrackData,
  WeatherMode,
} from '../types/racing';
import { TrafficWakeContext } from './carPhysics';
import { F1CarRig } from './f1CarBuilder';
import { createGlbF1CarRig, hasGlbAssetForEra, preloadCarGlb } from './glbCarRig';
import { ProceduralTexturePack } from './proceduralTextures';
import { createVehicleRig } from './supercarBuilder';

interface RivalDriverSpec {
  id: string;
  name: string;
  livery: LiveryOption;
  skillBias: number;
  laneBias: number;
}

const RIVAL_ROSTER: RivalDriverSpec[] = [
  { id: 'alder', name: 'Alder', livery: { id: 'rival-emerald', name: 'Emerald Gold', primary: '#047857', secondary: '#0f172a', accent: '#f5d076' }, skillBias: 1.02, laneBias: -2.4 },
  { id: 'brandt', name: 'Brandt', livery: { id: 'rival-copper', name: 'Obsidian Copper', primary: '#18181b', secondary: '#c2410c', accent: '#fb923c' }, skillBias: 1.008, laneBias: 2.4 },
  { id: 'castell', name: 'Castell', livery: { id: 'rival-glacier', name: 'Glacier Cobalt', primary: '#f1f5f9', secondary: '#1d4ed8', accent: '#38bdf8' }, skillBias: 0.995, laneBias: -2.4 },
  { id: 'dumont', name: 'Dumont', livery: { id: 'rival-indigo', name: 'Indigo Magenta', primary: '#312e81', secondary: '#090d16', accent: '#f43f5e' }, skillBias: 0.985, laneBias: 2.4 },
  { id: 'ekholm', name: 'Ekholm', livery: { id: 'rival-corsa', name: 'Titanium Corsa', primary: '#64748b', secondary: '#b91c1c', accent: '#fef08a' }, skillBias: 0.975, laneBias: -2.4 },
  { id: 'ferro', name: 'Ferro', livery: { id: 'rival-papaya', name: 'Papaya Teal', primary: '#ea580c', secondary: '#115e59', accent: '#2dd4bf' }, skillBias: 0.962, laneBias: 2.4 },
  { id: 'garnier', name: 'Garnier', livery: { id: 'rival-bronze', name: 'Bronze Volt', primary: '#45322e', secondary: '#14171c', accent: '#a3e635' }, skillBias: 0.952, laneBias: -2.4 },
  { id: 'halvor', name: 'Halvor', livery: { id: 'rival-plum', name: 'Velvet Cyan', primary: '#701a75', secondary: '#0f172a', accent: '#22d3ee' }, skillBias: 0.942, laneBias: 2.4 },
  { id: 'ishii', name: 'Ishii', livery: { id: 'rival-coral', name: 'Carbon Coral', primary: '#1e293b', secondary: '#e11d48', accent: '#fda4af' }, skillBias: 0.932, laneBias: -2.4 },
  { id: 'juarez', name: 'Juarez', livery: { id: 'rival-slate', name: 'Arctic Amber', primary: '#334155', secondary: '#f8fafc', accent: '#f59e0b' }, skillBias: 0.92, laneBias: 2.4 },
];

interface RivalRuntime {
  spec: RivalDriverSpec;
  traits: RivalDriverTraits;
  rig: F1CarRig;
  vehicle: VehicleAuthoritativeState;
  memory: RivalControllerMemory;
  wheelSpin: number;
  steerVisual: number;
  position: THREE.Vector3;
  quaternion: THREE.Quaternion;
  forward: THREE.Vector3;
}

const _wheelLoadsScratch: [number, number, number, number] = [1850, 1850, 2150, 2150];
const _wheelTempsScratch: [number, number, number, number] = [260, 260, 250, 250];
const _wheelBumpsScratch: [number, number, number, number] = [0, 0, 0, 0];

const _lookMat = new THREE.Matrix4();
const _vNormal = new THREE.Vector3();
const _vFwd = new THREE.Vector3();
const _alignedFwd = new THREE.Vector3();
const _poseScratch = { x: 0, y: 0, z: 0, heading: 0 };

/**
 * Coordinates the 10 rival race cars. Every rival car drives the exact same shared
 * reduced-order VehicleModel solver through RivalDriverController commands only.
 */
export class RivalFieldManager {
  public group = new THREE.Group();
  private rivals: RivalRuntime[] = [];
  private track: TrackData | null = null;
  private spatialIndex: TrackSpatialIndex | null = null;
  private currentEra: CarEraId = '2026';
  private difficulty: RivalDifficulty = 'Pro';
  private totalLaps = 5;
  private sessionSeed = 2026;
  private eraLoadSeq = 0;
  private glbUpgradedEra: CarEraId | null = null;
  private glbUpgradePendingEra: CarEraId | null = null;
  private readonly deferGlbUpgrade: boolean;
  private disposed = false;
  private readonly allCarsScratch: VehicleAuthoritativeState[] = [];
  private safetyCarRig: F1CarRig;
  private safetyCarLightGeo: THREE.BoxGeometry;
  private safetyCarAmberMat: THREE.MeshBasicMaterial;
  private safetyCarGreenMat: THREE.MeshBasicMaterial;
  private safetyCarLightLeft: THREE.Mesh;
  private safetyCarLightRight: THREE.Mesh;
  private safetyCarActive = false;
  private safetyCarS = 0;
  private safetyCarSpeedMs = 40;
  private safetyCarWheelSpin = 0;
  private safetyCarStrobeSec = 0;

  constructor(
    textures: ProceduralTexturePack,
    initialEra: CarEraId = '2026',
    maxAnisotropy = 8,
    deferGlbUpgrade = false
  ) {
    this.currentEra = initialEra;
    this.deferGlbUpgrade = deferGlbUpgrade;
    this.safetyCarRig = createVehicleRig(
      'valkyrie',
      { id: 'official-sc', name: 'Safety Car', primary: '#cbd5e1', secondary: '#0f172a', accent: '#a3e635' },
      textures,
      false,
      'SC',
      true,
      99
    );
    this.safetyCarLightGeo = new THREE.BoxGeometry(0.32, 0.09, 0.22);
    this.safetyCarAmberMat = new THREE.MeshBasicMaterial({ color: 0xf59e0b });
    this.safetyCarGreenMat = new THREE.MeshBasicMaterial({ color: 0x22c55e });
    this.safetyCarLightLeft = new THREE.Mesh(this.safetyCarLightGeo, this.safetyCarAmberMat);
    this.safetyCarLightLeft.position.set(-0.18, 1.12, -0.05);
    this.safetyCarLightRight = new THREE.Mesh(this.safetyCarLightGeo, this.safetyCarGreenMat);
    this.safetyCarLightRight.position.set(0.18, 1.12, -0.05);
    this.safetyCarRig.group.add(this.safetyCarLightLeft, this.safetyCarLightRight);
    this.safetyCarRig.group.visible = false;
    this.group.add(this.safetyCarRig.group);

    RIVAL_ROSTER.forEach((spec, idx) => {
      const rig = createVehicleRig(
        initialEra,
        spec.livery,
        textures,
        false,
        String((idx + 2) * 3),
        true,
        idx
      );
      this.group.add(rig.group);
      this.rivals.push({
        spec,
        traits: buildSeededRivalProfile(spec.id, idx, 2026),
        rig,
        vehicle: null as unknown as VehicleAuthoritativeState,
        memory: null as unknown as RivalControllerMemory,
        wheelSpin: 0,
        steerVisual: 0,
        position: new THREE.Vector3(),
        quaternion: new THREE.Quaternion(),
        forward: new THREE.Vector3(0, 0, 1),
      });
    });
    if (!deferGlbUpgrade) {
      void this.upgradeRivalsToGlb(initialEra, textures, maxAnisotropy);
    }
  }

  public ensureGlbRivalsLoaded(textures: ProceduralTexturePack, maxAnisotropy = 8): void {
    if (this.disposed) return;
    if (this.glbUpgradedEra === this.currentEra || this.glbUpgradePendingEra === this.currentEra) return;
    void this.upgradeRivalsToGlb(this.currentEra, textures, maxAnisotropy);
  }

  private async upgradeRivalsToGlb(
    eraId: CarEraId,
    textures: ProceduralTexturePack,
    maxAnisotropy: number
  ): Promise<void> {
    if (!hasGlbAssetForEra(eraId)) return;
    const seq = ++this.eraLoadSeq;
    this.glbUpgradePendingEra = eraId;
    try {
      await preloadCarGlb(eraId, eraId === '2026' ? 'lod1' : 'lod0');
      if (this.disposed || seq !== this.eraLoadSeq || this.currentEra !== eraId) return;

      const BATCH_SIZE = 6;
      for (let start = 0; start < this.rivals.length; start += BATCH_SIZE) {
        const end = Math.min(this.rivals.length, start + BATCH_SIZE);
        const batchIndices: number[] = [];
        for (let i = start; i < end; i++) batchIndices.push(i);

        const batchRigs = await Promise.all(
          batchIndices.map((idx) =>
            createGlbF1CarRig(
              this.rivals[idx].spec.livery,
              textures,
              eraId,
              maxAnisotropy,
              true,
              String((idx + 2) * 3)
            )
          )
        );
        if (this.disposed || seq !== this.eraLoadSeq || this.currentEra !== eraId) {
          batchRigs.forEach((rig) => rig.dispose());
          return;
        }
        batchIndices.forEach((idx, bi) => {
          const r = this.rivals[idx];
          const nextRig = batchRigs[bi];
          nextRig.group.position.copy(r.rig.group.position);
          nextRig.group.quaternion.copy(r.rig.group.quaternion);
          this.group.remove(r.rig.group);
          r.rig.dispose();
          r.rig = nextRig;
          this.group.add(nextRig.group);
          if (this.track && r.vehicle) {
            this.syncRivalVisual(r, this.track, 1, 0, false);
          }
        });
      }
      if (!this.disposed && seq === this.eraLoadSeq && this.currentEra === eraId) {
        this.glbUpgradedEra = eraId;
      }
    } catch {
      // Keep procedural rig if GLB fails
    } finally {
      if (this.glbUpgradePendingEra === eraId) {
        this.glbUpgradePendingEra = null;
      }
    }
  }

  public getVehicles(): VehicleAuthoritativeState[] {
    return this.rivals.map((r) => r.vehicle).filter(Boolean);
  }

  public setEra(eraId: CarEraId, textures: ProceduralTexturePack, maxAnisotropy = 8): void {
    if (eraId === this.currentEra) return;
    this.currentEra = eraId;
    this.glbUpgradedEra = null;
    this.glbUpgradePendingEra = null;
    this.rivals.forEach((r, idx) => {
      this.group.remove(r.rig.group);
      r.rig.dispose();
      const rig = createVehicleRig(
        eraId,
        r.spec.livery,
        textures,
        false,
        String((idx + 2) * 3),
        true,
        idx
      );
      r.rig = rig;
      this.group.add(rig.group);
      if (r.vehicle) {
        r.vehicle.eraId = eraId;
      }
      if (this.track && r.vehicle) {
        this.syncRivalVisual(r, this.track, 1, 0, false);
      }
    });
    if (!this.deferGlbUpgrade || this.group.visible) {
      void this.upgradeRivalsToGlb(eraId, textures, maxAnisotropy);
    }
  }

  public setVisible(visible: boolean): void {
    this.group.visible = visible;
  }

  public setupGrid(
    track: TrackData,
    difficulty: RivalDifficulty,
    totalLaps: number,
    playerGridSlot: number,
    spatialIndex?: TrackSpatialIndex,
    sessionSeed = 2026,
    weather: WeatherMode = 'Dry',
    gridOrderIds?: readonly string[]
  ): void {
    this.track = track;
    this.spatialIndex = spatialIndex ?? new TrackSpatialIndex(track);
    this.difficulty = difficulty;
    this.totalLaps = totalLaps;
    this.sessionSeed = sessionSeed;

    const orderedRivals = gridOrderIds && gridOrderIds.length > 0
      ? [...this.rivals].sort((a, b) => {
          const ia = gridOrderIds.indexOf(a.spec.id);
          const ib = gridOrderIds.indexOf(b.spec.id);
          return (ia === -1 ? 999 : ia) - (ib === -1 ? 999 : ib);
        })
      : this.rivals;

    let slot = 0;
    for (let i = 0; i < orderedRivals.length; i++) {
      if (slot === playerGridSlot) slot++;
      const r = orderedRivals[i];
      const rosterIdx = this.rivals.indexOf(r);
      r.traits = buildSeededRivalProfile(r.spec.id, rosterIdx >= 0 ? rosterIdx : i, sessionSeed);
      const backMeters = 6.5 + slot * 7.5;
      const lat = slot % 2 === 0 ? -2.4 : 2.4;
      const startS = (track.totalLength - backMeters + track.totalLength) % track.totalLength;
      const startCompound = chooseSeededStartCompound(
        rosterIdx >= 0 ? rosterIdx : i,
        totalLaps,
        weather,
        30,
        sessionSeed
      );

      r.vehicle = createVehicleState({
        id: r.spec.id,
        name: r.spec.name,
        color: r.spec.livery.primary,
        isPlayer: false,
        eraId: this.currentEra,
        compound: startCompound,
        track,
        startS,
        startLateralOffsetM: lat,
      });
      r.vehicle.totalDistance = -backMeters;
      r.memory = createRivalControllerMemory();
      r.wheelSpin = 0;
      r.steerVisual = 0;
      this.syncRivalVisual(r, track, 1, 0, false);
      slot++;
    }
    this.safetyCarActive = false;
    this.safetyCarRig.group.visible = false;
    this.safetyCarS = 28 % track.totalLength;
  }

  public getFlashbackSnapshot() {
    return {
      rivals: this.rivals.map((r) => ({
        vehicle: r.vehicle ? cloneVehicleState(r.vehicle) : null,
        memory: r.memory
          ? {
              mistakeTimerSec: r.memory.mistakeTimerSec,
              mistakeCooldownSec: r.memory.mistakeCooldownSec,
              lastDecisionStep: r.memory.lastDecisionStep,
              cachedCmd: { ...r.memory.cachedCmd },
            }
          : null,
        wheelSpin: r.wheelSpin,
        steerVisual: r.steerVisual,
      })),
      safetyCarActive: this.safetyCarActive,
      safetyCarS: this.safetyCarS,
      safetyCarSpeedMs: this.safetyCarSpeedMs,
      safetyCarWheelSpin: this.safetyCarWheelSpin,
      safetyCarStrobeSec: this.safetyCarStrobeSec,
    };
  }

  public restoreFlashbackSnapshot(
    snap: ReturnType<RivalFieldManager['getFlashbackSnapshot']>
  ): void {
    for (let i = 0; i < this.rivals.length; i++) {
      const src = snap.rivals[i];
      if (!src) continue;
      if (src.vehicle) this.rivals[i].vehicle = cloneVehicleState(src.vehicle);
      if (src.memory) {
        this.rivals[i].memory = {
          mistakeTimerSec: src.memory.mistakeTimerSec,
          mistakeCooldownSec: src.memory.mistakeCooldownSec,
          lastDecisionStep: src.memory.lastDecisionStep,
          cachedCmd: { ...src.memory.cachedCmd },
        };
      }
      this.rivals[i].wheelSpin = src.wheelSpin;
      this.rivals[i].steerVisual = src.steerVisual;
    }
    this.safetyCarActive = snap.safetyCarActive;
    this.safetyCarS = snap.safetyCarS;
    this.safetyCarSpeedMs = snap.safetyCarSpeedMs;
    this.safetyCarWheelSpin = snap.safetyCarWheelSpin;
    this.safetyCarStrobeSec = snap.safetyCarStrobeSec;
    this.safetyCarRig.group.visible = snap.safetyCarActive;
  }

  public computePlayerTrafficWake(
    playerS: number,
    playerLat: number,
    playerSpeedMs: number,
    out: TrafficWakeContext
  ): TrafficWakeContext {
    out.frontGapM = Infinity;
    out.frontRelLatM = 0;
    out.frontClosingMs = 0;
    out.rearGapM = Infinity;
    out.leftClearNorm = 1;
    out.rightClearNorm = 1;

    if (!this.track || !this.group.visible) return out;
    const len = this.track.totalLength;

    for (let i = 0; i < this.rivals.length; i++) {
      const v = this.rivals[i].vehicle;
      if (!v) continue;
      let ds = v.s - playerS;
      if (ds > len * 0.5) ds -= len;
      if (ds < -len * 0.5) ds += len;

      if (ds > 0 && ds < out.frontGapM) {
        out.frontGapM = ds;
        out.frontRelLatM = v.lateralOffsetM - playerLat;
        out.frontClosingMs = playerSpeedMs - v.forwardSpeedMs;
      }
      if (ds < 0 && -ds < out.rearGapM) {
        out.rearGapM = -ds;
      }
      if (Math.abs(ds) < 6.5) {
        const dLat = v.lateralOffsetM - playerLat;
        if (dLat < -0.5 && dLat > -4.8) {
          out.leftClearNorm = Math.min(out.leftClearNorm, Math.max(0, (-dLat - 2.0) / 2.8));
        }
        if (dLat > 0.5 && dLat < 4.8) {
          out.rightClearNorm = Math.min(out.rightClearNorm, Math.max(0, (dLat - 2.0) / 2.8));
        }
      }
    }
    return out;
  }

  /**
   * Advances all rival cars one deterministic FIXED_DT simulation step through VehicleModel.
   */
  public stepFixed(params: {
    dt: number;
    simTimeMs: number;
    stepIndex: number;
    canMove: boolean;
    weather: WeatherMode;
    playerVehicle: VehicleAuthoritativeState;
    raceControl: RaceControl;
    mode: GameMode;
    flagState: RaceFlagState;
    trackEvolution?: TrackEvolutionField;
  }): void {
    if (!this.track || !this.spatialIndex || !this.group.visible) return;

    const {
      dt,
      simTimeMs,
      stepIndex,
      canMove,
      weather,
      playerVehicle,
      raceControl,
      mode,
      flagState,
      trackEvolution,
    } = params;

    const track = this.track;
    const allCars = this.allCarsScratch;
    allCars.length = 0;
    allCars.push(playerVehicle);
    for (let i = 0; i < this.rivals.length; i++) {
      if (this.rivals[i].vehicle) allCars.push(this.rivals[i].vehicle);
    }

    for (let i = 0; i < this.rivals.length; i++) {
      const r = this.rivals[i];
      const v = r.vehicle;
      if (!v) continue;

      const prevT = v.progressT;

      const cmd = computeRivalDriverCommand({
        ego: v,
        allCars,
        memory: r.memory,
        track,
        difficulty: this.difficulty,
        weather,
        flagState,
        raceStarted: canMove,
        totalLaps: this.totalLaps,
        stepIndex,
        agentPaceOffset: r.spec.skillBias,
        dt,
        traits: r.traits,
        seed: this.sessionSeed,
      });

      if (cmd.pitRequest && !v.pitting) {
        const pitEnv = track.design
          ? resolvePitCorridorEnvelope(track.design, v.s, track.totalLength, v.lateralOffsetM)
          : null;
        if (pitEnv) {
          if (pitEnv.isInsidePitCorridor) {
            v.inPitLane = true;
          }
          if (pitEnv.isAtPitBox) {
            v.inPitLane = true;
            v.pitting = true;
            v.pitTimerSec = 2.4;
          }
        } else if (v.s > track.totalLength * 0.94) {
          v.inPitLane = true;
          if (v.s > track.totalLength * 0.975) {
            v.pitting = true;
            v.pitTimerSec = 2.4;
          }
        }
      }

      let leadGapM = Infinity;
      let leadLatDelta = 0;
      for (let j = 0; j < allCars.length; j++) {
        const other = allCars[j];
        if (other.id === v.id || other.pitting) continue;
        let ds = other.s - v.s;
        if (ds < -track.totalLength * 0.5) ds += track.totalLength;
        if (ds > track.totalLength * 0.5) ds -= track.totalLength;
        if (ds > 1 && ds < leadGapM) {
          leadGapM = ds;
          leadLatDelta = other.lateralOffsetM - v.lateralOffsetM;
        }
      }

      const drsCheck = raceControl.isCarDrsEligible(v, allCars, track, mode);

      stepVehicleDynamics(
        v,
        cmd,
        {
          track,
          spatialIndex: this.spatialIndex,
          weather,
          setup: DEFAULT_CAR_SETUP,
          stabilityAssist: 'Low',
          trackRubberLevel: trackEvolution ? trackEvolution.getGlobalRubberPct() / 100 : 0.1,
          flagState,
          raceStarted: canMove,
          leadGapM,
          leadLateralDeltaM: leadLatDelta,
          inDrsZone: drsCheck.inZone,
          drsEligible: drsCheck.eligible,
          pitSpeedLimitMs: (raceControl.state.pitSpeedLimitKmh ?? 80) / 3.6,
          biome: getCircuitVenueProfile(track.circuit).biome,
        },
        dt
      );

      if (trackEvolution && canMove) {
        trackEvolution.recordCarPass(v.progressT, v.lateralOffsetM, Math.abs(v.forwardSpeedMs), 0.08, dt);
      }

      if (canMove && prevT > 0.72 && v.progressT < 0.28 && v.forwardSpeedMs >= -1) {
        if (!v.finished) {
          if (v.lapNumber >= this.totalLaps) {
            v.finished = true;
            v.finishTimeMs = simTimeMs;
          } else {
            v.lapNumber += 1;
          }
        }
      }

      const wheelRad = Math.max(0.28, getCarEraSpec(this.currentEra).wheelRadiusRear);
      r.wheelSpin += (v.forwardSpeedMs / wheelRad) * dt;
      const targetSteerVis = THREE.MathUtils.clamp(cmd.steer * 0.3, -0.32, 0.32);
      r.steerVisual = THREE.MathUtils.lerp(r.steerVisual, targetSteerVis, 1 - Math.exp(-14 * dt));
    }

    // Physical Safety Car pacing ahead of race leader under SC neutralization
    if (flagState === 'SC' && canMove) {
      let leader = playerVehicle;
      for (let i = 0; i < allCars.length; i++) {
        if (!allCars[i].pitting && allCars[i].totalDistance > leader.totalDistance) {
          leader = allCars[i];
        }
      }
      if (!this.safetyCarActive) {
        this.safetyCarActive = true;
        this.safetyCarS = (leader.s + 26) % track.totalLength;
        this.safetyCarSpeedMs = 40;
      }
      let leadGap = this.safetyCarS - leader.s;
      if (leadGap < -track.totalLength * 0.5) leadGap += track.totalLength;
      if (leadGap > track.totalLength * 0.5) leadGap -= track.totalLength;
      const desiredLead = 26;
      const targetScSpeed = THREE.MathUtils.clamp(40 + (desiredLead - leadGap) * 0.45, 34, 46);
      this.safetyCarSpeedMs += (targetScSpeed - this.safetyCarSpeedMs) * Math.min(1, dt * 3);
      this.safetyCarS = (this.safetyCarS + this.safetyCarSpeedMs * dt) % track.totalLength;
      this.safetyCarWheelSpin += (this.safetyCarSpeedMs / 0.34) * dt;
      this.safetyCarStrobeSec += dt;
    } else {
      this.safetyCarActive = false;
    }
  }

  public syncVisuals(alpha: number, nightFactor: number, rainBlink: boolean, dt = 1 / 60): void {
    if (!this.track || !this.group.visible) return;
    for (let i = 0; i < this.rivals.length; i++) {
      this.syncRivalVisual(this.rivals[i], this.track, alpha, nightFactor, rainBlink, dt);
    }
    this.syncSafetyCarVisual(this.track, nightFactor, rainBlink);
  }

  private syncSafetyCarVisual(track: TrackData, nightFactor: number, rainBlink: boolean): void {
    this.safetyCarRig.group.visible = this.safetyCarActive;
    if (!this.safetyCarActive) return;

    const scPos = { x: 0, y: 0, z: 0 };
    const scTan = { x: 0, y: 0, z: 1 };
    const scRight = { x: 1, y: 0, z: 0 };
    interpolateTrackSample(track, this.safetyCarS, scPos, scTan, scRight);
    const up = _vNormal.crossVectors(
      _vFwd.set(scTan.x, scTan.y, scTan.z),
      _alignedFwd.set(scRight.x, scRight.y, scRight.z)
    ).normalize();
    _vFwd.set(scTan.x, scTan.y, scTan.z).normalize();
    _alignedFwd.crossVectors(up, _vFwd).normalize();
    _lookMat.makeBasis(_alignedFwd, up, _vFwd);

    this.safetyCarRig.group.position.set(scPos.x, scPos.y, scPos.z);
    this.safetyCarRig.group.quaternion.setFromRotationMatrix(_lookMat);

    const flashLeft = Math.floor(this.safetyCarStrobeSec * 6.5) % 2 === 0;
    this.safetyCarAmberMat.color.setHex(flashLeft ? 0xf59e0b : 0x451a03);
    this.safetyCarGreenMat.color.setHex(flashLeft ? 0x052e16 : 0x22c55e);

    this.safetyCarRig.updateVisuals(
      this.safetyCarWheelSpin,
      0,
      false,
      nightFactor,
      0,
      0,
      false,
      rainBlink
    );
  }

  private syncRivalVisual(
    r: RivalRuntime,
    track: TrackData,
    alpha: number,
    nightFactor: number,
    rainBlink: boolean,
    dt = 1 / 60
  ): void {
    const v = r.vehicle;
    if (!v) return;
    getInterpolatedPose(v, alpha, _poseScratch);

    const n = track.samples.length;
    const fIdx = (((v.s % track.totalLength) + track.totalLength) % track.totalLength) / track.totalLength * n;
    const i0 = Math.floor(fIdx) % n;
    const i1 = (i0 + 1) % n;
    const segT = fIdx - Math.floor(fIdx);
    const s0 = track.samples[i0];
    const s1 = track.samples[i1];

    r.position.set(_poseScratch.x, _poseScratch.y, _poseScratch.z);
    r.forward.set(Math.sin(_poseScratch.heading), 0, Math.cos(_poseScratch.heading)).normalize();
    _vNormal.copy(s0.normal).lerp(s1.normal, segT).normalize();
    _vFwd.crossVectors(_vNormal, r.forward).normalize();
    _alignedFwd.crossVectors(_vFwd, _vNormal).normalize();
    _lookMat.makeBasis(_vFwd, _vNormal, _alignedFwd);
    r.quaternion.setFromRotationMatrix(_lookMat);

    r.rig.group.position.copy(r.position);
    r.rig.group.quaternion.copy(r.quaternion);
    _wheelLoadsScratch[0] = v.wheels[0].normalLoadN;
    _wheelLoadsScratch[1] = v.wheels[1].normalLoadN;
    _wheelLoadsScratch[2] = v.wheels[2].normalLoadN;
    _wheelLoadsScratch[3] = v.wheels[3].normalLoadN;
    _wheelTempsScratch[0] = v.wheels[0].brakeTempC;
    _wheelTempsScratch[1] = v.wheels[1].brakeTempC;
    _wheelTempsScratch[2] = v.wheels[2].brakeTempC;
    _wheelTempsScratch[3] = v.wheels[3].brakeTempC;
    _wheelBumpsScratch[0] = v.wheels[0].bumpOffsetM ?? 0;
    _wheelBumpsScratch[1] = v.wheels[1].bumpOffsetM ?? 0;
    _wheelBumpsScratch[2] = v.wheels[2].bumpOffsetM ?? 0;
    _wheelBumpsScratch[3] = v.wheels[3].bumpOffsetM ?? 0;
    const rideDeltaM = ((v.rideHeightMm ?? 28) - 28) * 0.001;
    const rivalLatSlip = THREE.MathUtils.clamp((v.wheels[2].slipAngleRad + v.wheels[3].slipAngleRad) * 0.5 / 0.22, -1, 1);
    const rivalAeroOpen = v.drsOpen || (this.currentEra === '2026' && v.activeAeroMode === 'X');
    r.rig.updateVisuals(
      r.wheelSpin,
      r.steerVisual,
      r.memory?.cachedCmd.brake > 0.15,
      nightFactor,
      v.pitch,
      v.roll,
      rivalAeroOpen,
      rainBlink,
      _wheelTempsScratch,
      _wheelLoadsScratch,
      _wheelBumpsScratch,
      rideDeltaM,
      rivalLatSlip,
      dt
    );
  }

  public getPlayerPosition(
    playerTotalDistance: number,
    playerFinished: boolean,
    playerFinishTimeMs: number | null
  ): number {
    let pos = 1;
    for (let i = 0; i < this.rivals.length; i++) {
      const v = this.rivals[i].vehicle;
      if (!v) continue;
      if (playerFinished && v.finished) {
        if ((v.finishTimeMs ?? 0) < (playerFinishTimeMs ?? 0)) pos++;
      } else if (v.finished !== playerFinished) {
        if (v.finished) pos++;
      } else if (v.totalDistance > playerTotalDistance) {
        pos++;
      }
    }
    return pos;
  }

  public getStandings(
    playerName: string,
    playerColor: string,
    playerLap: number,
    playerProgressT: number,
    playerTotalDistance: number,
    playerFinished: boolean,
    playerFinishTimeMs: number | null,
    playerPitting: boolean,
    playerPenaltySeconds = 0
  ): DriverStanding[] {
    const entries: Omit<DriverStanding, 'position' | 'gapSeconds'>[] = [
      {
        id: 'player',
        name: playerName,
        color: playerColor,
        isPlayer: true,
        lap: playerLap,
        progressT: playerProgressT,
        totalDistance: playerTotalDistance,
        finished: playerFinished,
        finishTimeMs: playerFinishTimeMs,
        pitting: playerPitting,
        penaltySeconds: playerPenaltySeconds,
      },
      ...this.rivals
        .filter((r) => Boolean(r.vehicle))
        .map((r) => ({
          id: r.spec.id,
          name: r.spec.name,
          color: r.spec.livery.primary,
          isPlayer: false,
          lap: r.vehicle.lapNumber,
          progressT: r.vehicle.progressT,
          totalDistance: r.vehicle.totalDistance,
          finished: r.vehicle.finished,
          finishTimeMs: r.vehicle.finishTimeMs,
          pitting: r.vehicle.pitting,
          penaltySeconds: 0,
        })),
    ];

    entries.sort((a, b) => {
      if (a.finished && b.finished) {
        const at = (a.finishTimeMs ?? 0) + (a.penaltySeconds ?? 0) * 1000;
        const bt = (b.finishTimeMs ?? 0) + (b.penaltySeconds ?? 0) * 1000;
        return at - bt;
      }
      if (a.finished !== b.finished) return a.finished ? -1 : 1;
      return b.totalDistance - a.totalDistance;
    });

    const leaderDist = entries[0]?.totalDistance ?? 0;
    return entries.map((e, idx) => ({
      ...e,
      position: idx + 1,
      gapSeconds: Math.max(0, (leaderDist - e.totalDistance) / 58),
    }));
  }

  public dispose(): void {
    this.disposed = true;
    ++this.eraLoadSeq;
    this.safetyCarRig.dispose();
    this.safetyCarLightGeo.dispose();
    this.safetyCarAmberMat.dispose();
    this.safetyCarGreenMat.dispose();
    for (const r of this.rivals) {
      r.rig.dispose();
    }
  }
}
