import * as THREE from 'three';
import {
  AiControllerMemory,
  computeAiDriverCommand,
  createAiControllerMemory,
} from '../ai/DriverController';
import { VehicleAuthoritativeState } from '../domain/vehicleState';
import { DEFAULT_AI_TUNING, DEFAULT_CAR_SETUP } from '../services/settingsStorage';
import { RaceControl } from '../simulation/RaceControl';
import {
  createVehicleState,
  getInterpolatedPose,
  stepVehicleDynamics,
} from '../simulation/VehicleModel';
import { getCarEraSpec } from '../data/cars';
import { TrackSpatialIndex } from '../track/TrackSpatialIndex';
import {
  AiDebugCarOverlay,
  AiDifficulty,
  AiTuningCapabilities,
  CarEraId,
  DriverStanding,
  GameMode,
  LiveryOption,
  RaceFlagState,
  TrackData,
  WeatherMode,
} from '../types/racing';
import { TrafficWakeContext } from './carPhysics';
import { createF1Car, F1CarRig } from './f1CarBuilder';
import { ProceduralTexturePack } from './proceduralTextures';
import { TrackEvolutionField } from './ai/trackEvolution';

interface AiDriverSpec {
  id: string;
  name: string;
  livery: LiveryOption;
  skillBias: number;
  laneBias: number;
}

const AI_ROSTER: AiDriverSpec[] = [
  { id: 'alder', name: 'Alder', livery: { id: 'ai-emerald', name: 'Emerald Gold', primary: '#047857', secondary: '#0f172a', accent: '#f5d076' }, skillBias: 1.02, laneBias: -2.4 },
  { id: 'brandt', name: 'Brandt', livery: { id: 'ai-copper', name: 'Obsidian Copper', primary: '#18181b', secondary: '#c2410c', accent: '#fb923c' }, skillBias: 1.008, laneBias: 2.4 },
  { id: 'castell', name: 'Castell', livery: { id: 'ai-glacier', name: 'Glacier Cobalt', primary: '#f1f5f9', secondary: '#1d4ed8', accent: '#38bdf8' }, skillBias: 0.995, laneBias: -2.4 },
  { id: 'dumont', name: 'Dumont', livery: { id: 'ai-indigo', name: 'Indigo Magenta', primary: '#312e81', secondary: '#090d16', accent: '#f43f5e' }, skillBias: 0.985, laneBias: 2.4 },
  { id: 'ekholm', name: 'Ekholm', livery: { id: 'ai-corsa', name: 'Titanium Corsa', primary: '#64748b', secondary: '#b91c1c', accent: '#fef08a' }, skillBias: 0.975, laneBias: -2.4 },
  { id: 'ferro', name: 'Ferro', livery: { id: 'ai-papaya', name: 'Papaya Teal', primary: '#ea580c', secondary: '#115e59', accent: '#2dd4bf' }, skillBias: 0.962, laneBias: 2.4 },
  { id: 'garnier', name: 'Garnier', livery: { id: 'ai-bronze', name: 'Bronze Volt', primary: '#45322e', secondary: '#14171c', accent: '#a3e635' }, skillBias: 0.952, laneBias: -2.4 },
  { id: 'halvor', name: 'Halvor', livery: { id: 'ai-plum', name: 'Velvet Cyan', primary: '#701a75', secondary: '#0f172a', accent: '#22d3ee' }, skillBias: 0.942, laneBias: 2.4 },
  { id: 'ishii', name: 'Ishii', livery: { id: 'ai-coral', name: 'Carbon Coral', primary: '#1e293b', secondary: '#e11d48', accent: '#fda4af' }, skillBias: 0.932, laneBias: -2.4 },
  { id: 'juarez', name: 'Juarez', livery: { id: 'ai-slate', name: 'Arctic Amber', primary: '#334155', secondary: '#f8fafc', accent: '#f59e0b' }, skillBias: 0.92, laneBias: 2.4 },
];

interface AiAgentRuntime {
  spec: AiDriverSpec;
  rig: F1CarRig;
  vehicle: VehicleAuthoritativeState;
  memory: AiControllerMemory;
  wheelSpin: number;
  steerVisual: number;
  position: THREE.Vector3;
  quaternion: THREE.Quaternion;
  forward: THREE.Vector3;
}

const _wheelLoadsScratch: [number, number, number, number] = [1850, 1850, 2150, 2150];
const _wheelTempsScratch: [number, number, number, number] = [260, 260, 250, 250];
const _wheelBumpsScratch: [number, number, number, number] = [0, 0, 0, 0];

const _up = new THREE.Vector3(0, 1, 0);
const _lookMat = new THREE.Matrix4();
const _vRight = new THREE.Vector3();
const _vNormal = new THREE.Vector3();
const _vFwd = new THREE.Vector3();
const _alignedFwd = new THREE.Vector3();
const _poseScratch = { x: 0, y: 0, z: 0, heading: 0 };

/**
 * Coordinates the 10 AI rivals. Every AI car drives the exact same shared
 * reduced-order VehicleModel solver through DriverController commands only.
 */
export class AiFieldManager {
  public group = new THREE.Group();
  private agents: AiAgentRuntime[] = [];
  private track: TrackData | null = null;
  private spatialIndex: TrackSpatialIndex | null = null;
  private currentEra: CarEraId = '2026';
  private difficulty: AiDifficulty = 'Pro';
  private totalLaps = 5;

  constructor(textures: ProceduralTexturePack, initialEra: CarEraId = '2026') {
    this.currentEra = initialEra;
    AI_ROSTER.forEach((spec, idx) => {
      const rig = createF1Car(
        spec.livery,
        textures,
        false,
        initialEra,
        String((idx + 2) * 3),
        true,
        idx
      );
      this.group.add(rig.group);
      this.agents.push({
        spec,
        rig,
        vehicle: null as unknown as VehicleAuthoritativeState,
        memory: null as unknown as AiControllerMemory,
        wheelSpin: 0,
        steerVisual: 0,
        position: new THREE.Vector3(),
        quaternion: new THREE.Quaternion(),
        forward: new THREE.Vector3(0, 0, 1),
      });
    });
  }

  public getVehicles(): VehicleAuthoritativeState[] {
    return this.agents.map((a) => a.vehicle).filter(Boolean);
  }

  public getDebugOverlays(): AiDebugCarOverlay[] {
    return this.agents.map((a) => a.memory?.debug).filter(Boolean);
  }

  public setEra(eraId: CarEraId, textures: ProceduralTexturePack): void {
    if (eraId === this.currentEra) return;
    this.currentEra = eraId;
    this.agents.forEach((a, idx) => {
      this.group.remove(a.rig.group);
      a.rig.dispose();
      const rig = createF1Car(
        a.spec.livery,
        textures,
        false,
        eraId,
        String((idx + 2) * 3),
        true,
        idx
      );
      a.rig = rig;
      this.group.add(rig.group);
      if (a.vehicle) {
        a.vehicle.eraId = eraId;
      }
      if (this.track && a.vehicle) {
        this.syncAgentVisual(a, this.track, 1, 0, false);
      }
    });
  }

  public setVisible(visible: boolean): void {
    this.group.visible = visible;
  }

  public setupGrid(
    track: TrackData,
    difficulty: AiDifficulty,
    totalLaps: number,
    playerGridSlot: number,
    spatialIndex?: TrackSpatialIndex
  ): void {
    this.track = track;
    this.spatialIndex = spatialIndex ?? new TrackSpatialIndex(track);
    this.difficulty = difficulty;
    this.totalLaps = totalLaps;

    let slot = 0;
    for (let i = 0; i < this.agents.length; i++) {
      if (slot === playerGridSlot) slot++;
      const a = this.agents[i];
      const backMeters = 6.5 + slot * 7.5;
      const lat = slot % 2 === 0 ? -2.4 : 2.4;
      const startS = (track.totalLength - backMeters + track.totalLength) % track.totalLength;

      a.vehicle = createVehicleState({
        id: a.spec.id,
        name: a.spec.name,
        color: a.spec.livery.primary,
        isPlayer: false,
        eraId: this.currentEra,
        compound: slot % 2 === 0 ? 'Medium' : 'Soft',
        track,
        startS,
        startLateralOffsetM: lat,
      });
      a.vehicle.totalDistance = -backMeters;
      a.memory = createAiControllerMemory(a.vehicle);
      a.wheelSpin = 0;
      a.steerVisual = 0;
      this.syncAgentVisual(a, track, 1, 0, false);
      slot++;
    }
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

    for (let i = 0; i < this.agents.length; i++) {
      const v = this.agents[i].vehicle;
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
   * Advances all AI agents one deterministic FIXED_DT simulation step through VehicleModel.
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
    aiTuning?: AiTuningCapabilities;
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
      aiTuning = DEFAULT_AI_TUNING,
    } = params;

    const track = this.track;
    const allCars: VehicleAuthoritativeState[] = [
      playerVehicle,
      ...this.agents.map((ag) => ag.vehicle),
    ];

    for (let i = 0; i < this.agents.length; i++) {
      const a = this.agents[i];
      const v = a.vehicle;
      if (!v) continue;

      const prevT = v.progressT;

      const cmd = computeAiDriverCommand({
        ego: v,
        allCars,
        memory: a.memory,
        track,
        difficulty: this.difficulty,
        weather,
        tuning: aiTuning,
        flagState,
        raceStarted: canMove,
        totalLaps: this.totalLaps,
        stepIndex,
        agentPaceOffset: a.spec.skillBias,
        dt,
      });

      // Trigger AI pit stop into box when crossing near pit entry & planning to pit
      if (cmd.pitRequest && !v.pitting && v.s > track.totalLength * 0.94) {
        v.inPitLane = true;
        if (v.s > track.totalLength * 0.975) {
          v.pitting = true;
          v.pitTimerSec = 2.4;
        }
      }

      // Compute nearest car ahead for aerodynamic wake/slipstream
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
        },
        dt
      );

      if (trackEvolution && canMove) {
        trackEvolution.recordCarPass(v.progressT, v.lateralOffsetM, Math.abs(v.forwardSpeedMs), 0.08, dt);
      }

      // Crossing start/finish lap counting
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
      a.wheelSpin += (v.forwardSpeedMs / wheelRad) * dt;
      a.steerVisual = THREE.MathUtils.clamp(cmd.steer * 0.3, -0.32, 0.32);
    }
  }

  public syncVisuals(alpha: number, nightFactor: number, rainBlink: boolean): void {
    if (!this.track || !this.group.visible) return;
    for (let i = 0; i < this.agents.length; i++) {
      this.syncAgentVisual(this.agents[i], this.track, alpha, nightFactor, rainBlink);
    }
  }

  private syncAgentVisual(
    a: AiAgentRuntime,
    track: TrackData,
    alpha: number,
    nightFactor: number,
    rainBlink: boolean
  ): void {
    const v = a.vehicle;
    if (!v) return;
    getInterpolatedPose(v, alpha, _poseScratch);

    const n = track.samples.length;
    const fIdx = (((v.s % track.totalLength) + track.totalLength) % track.totalLength) / track.totalLength * n;
    const i0 = Math.floor(fIdx) % n;
    const i1 = (i0 + 1) % n;
    const segT = fIdx - Math.floor(fIdx);
    const s0 = track.samples[i0];
    const s1 = track.samples[i1];

    a.position.set(_poseScratch.x, _poseScratch.y + 0.028, _poseScratch.z);
    a.forward.set(Math.sin(_poseScratch.heading), 0, Math.cos(_poseScratch.heading)).normalize();
    _vNormal.copy(s0.normal).lerp(s1.normal, segT).normalize();
    _vFwd.crossVectors(_vNormal, a.forward).normalize();
    _alignedFwd.crossVectors(_vFwd, _vNormal).normalize();
    _lookMat.makeBasis(_vFwd, _vNormal, _alignedFwd);
    a.quaternion.setFromRotationMatrix(_lookMat);

    a.rig.group.position.copy(a.position);
    a.rig.group.quaternion.copy(a.quaternion);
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
    a.rig.updateVisuals(
      a.wheelSpin,
      a.steerVisual,
      a.memory?.cachedCmd.brake > 0.15,
      nightFactor,
      v.pitch,
      v.roll,
      v.drsOpen,
      rainBlink,
      _wheelTempsScratch,
      _wheelLoadsScratch,
      _wheelBumpsScratch,
      rideDeltaM
    );
    void _up;
    void _vRight;
  }

  public getPlayerPosition(
    playerTotalDistance: number,
    playerFinished: boolean,
    playerFinishTimeMs: number | null
  ): number {
    let pos = 1;
    for (let i = 0; i < this.agents.length; i++) {
      const v = this.agents[i].vehicle;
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
      ...this.agents
        .filter((a) => Boolean(a.vehicle))
        .map((a) => ({
          id: a.spec.id,
          name: a.spec.name,
          color: a.spec.livery.primary,
          isPlayer: false,
          lap: a.vehicle.lapNumber,
          progressT: a.vehicle.progressT,
          totalDistance: a.vehicle.totalDistance,
          finished: a.vehicle.finished,
          finishTimeMs: a.vehicle.finishTimeMs,
          pitting: a.vehicle.pitting,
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
    for (const a of this.agents) {
      a.rig.dispose();
    }
  }
}
