import * as THREE from 'three';
import {
  AiDifficulty,
  AiTuningCapabilities,
  CarEraId,
  DriverStanding,
  LiveryOption,
  TrackData,
  WeatherMode,
} from '../types/racing';
import { TrafficWakeContext } from './carPhysics';
import { createF1Car, F1CarRig } from './f1CarBuilder';
import { ProceduralTexturePack } from './proceduralTextures';
import {
  evaluateNeuralDriverPolicy,
  NeuralDriverState,
  NeuralPolicyAction,
} from './ai/neuralDriverPolicy';
import { TrackEvolutionField } from './ai/trackEvolution';
import { TRACK_HALF_WIDTH } from './trackMeshBuilder';

interface AiDriverSpec {
  id: string;
  name: string;
  livery: LiveryOption;
  skillBias: number; // pace multiplier
  laneBias: number; // preferred lateral offset (m)
}

const AI_ROSTER: AiDriverSpec[] = [
  { id: 'alder', name: 'Alder', livery: { id: 'ai-emerald', name: 'Emerald Gold', primary: '#047857', secondary: '#0f172a', accent: '#f5d076' }, skillBias: 1.03, laneBias: -2.4 },
  { id: 'brandt', name: 'Brandt', livery: { id: 'ai-copper', name: 'Obsidian Copper', primary: '#18181b', secondary: '#c2410c', accent: '#fb923c' }, skillBias: 1.015, laneBias: 2.4 },
  { id: 'castell', name: 'Castell', livery: { id: 'ai-glacier', name: 'Glacier Cobalt', primary: '#f1f5f9', secondary: '#1d4ed8', accent: '#38bdf8' }, skillBias: 1.00, laneBias: -2.4 },
  { id: 'dumont', name: 'Dumont', livery: { id: 'ai-indigo', name: 'Indigo Magenta', primary: '#312e81', secondary: '#090d16', accent: '#f43f5e' }, skillBias: 0.99, laneBias: 2.4 },
  { id: 'ekholm', name: 'Ekholm', livery: { id: 'ai-corsa', name: 'Titanium Corsa', primary: '#64748b', secondary: '#b91c1c', accent: '#fef08a' }, skillBias: 0.98, laneBias: -2.4 },
  { id: 'ferro', name: 'Ferro', livery: { id: 'ai-papaya', name: 'Papaya Teal', primary: '#ea580c', secondary: '#115e59', accent: '#2dd4bf' }, skillBias: 0.965, laneBias: 2.4 },
  { id: 'garnier', name: 'Garnier', livery: { id: 'ai-bronze', name: 'Bronze Volt', primary: '#45322e', secondary: '#14171c', accent: '#a3e635' }, skillBias: 0.955, laneBias: -2.4 },
  { id: 'halvor', name: 'Halvor', livery: { id: 'ai-plum', name: 'Velvet Cyan', primary: '#701a75', secondary: '#0f172a', accent: '#22d3ee' }, skillBias: 0.945, laneBias: 2.4 },
  { id: 'ishii', name: 'Ishii', livery: { id: 'ai-coral', name: 'Carbon Coral', primary: '#1e293b', secondary: '#e11d48', accent: '#fda4af' }, skillBias: 0.935, laneBias: -2.4 },
  { id: 'juarez', name: 'Juarez', livery: { id: 'ai-slate', name: 'Arctic Amber', primary: '#334155', secondary: '#f8fafc', accent: '#f59e0b' }, skillBias: 0.92, laneBias: 2.4 },
];

interface AiAgentState {
  spec: AiDriverSpec;
  rig: F1CarRig;
  position: THREE.Vector3;
  quaternion: THREE.Quaternion;
  forward: THREE.Vector3;
  s: number;
  lateral: number;
  targetLateral: number;
  speedMs: number;
  tireWear: number;
  ersEnergy: number;
  pitting: boolean;
  pitTimerSec: number;
  pittedOnce: boolean;
  wheelSpin: number;
  steerVisual: number;
  lap: number;
  totalDistance: number;
  finished: boolean;
  finishTimeMs: number | null;
}

const _up = new THREE.Vector3(0, 1, 0);
const _lookMat = new THREE.Matrix4();
const _vRight = new THREE.Vector3();
const _vNormal = new THREE.Vector3();
const _vFwd = new THREE.Vector3();
const _alignedFwd = new THREE.Vector3();

// Pre-allocated AI policy scratch structs
const _aiState: NeuralDriverState = {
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
const _aiAction: NeuralPolicyAction = {
  targetLateralM: 0,
  steerCmd: 0,
  throttle: 0,
  brake: 0,
  ersDeploy: false,
};

export class AiFieldManager {
  public group = new THREE.Group();
  private agents: AiAgentState[] = [];
  private track: TrackData | null = null;
  private currentEra: CarEraId = '2026';
  private difficulty: AiDifficulty = 'Pro';
  private totalLaps = 5;
  private raceElapsedMs = 0;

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
        position: new THREE.Vector3(),
        quaternion: new THREE.Quaternion(),
        forward: new THREE.Vector3(0, 0, 1),
        s: 0,
        lateral: spec.laneBias,
        targetLateral: spec.laneBias,
        speedMs: 0,
        tireWear: 100,
        ersEnergy: 100,
        pitting: false,
        pitTimerSec: 0,
        pittedOnce: false,
        wheelSpin: 0,
        steerVisual: 0,
        lap: 1,
        totalDistance: 0,
        finished: false,
        finishTimeMs: null,
      });
    });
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
      if (this.track) {
        this.syncAgentTransform(a, this.track);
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
    playerGridSlot: number
  ): void {
    this.track = track;
    this.difficulty = difficulty;
    this.totalLaps = totalLaps;
    this.raceElapsedMs = 0;

    let slot = 0;
    for (let i = 0; i < this.agents.length; i++) {
      if (slot === playerGridSlot) slot++;
      const a = this.agents[i];
      const backMeters = 6.5 + slot * 7.5;
      const lat = slot % 2 === 0 ? -2.4 : 2.4;
      a.s = (track.totalLength - backMeters + track.totalLength) % track.totalLength;
      a.lateral = lat;
      a.targetLateral = lat;
      a.speedMs = 0;
      a.tireWear = 100;
      a.ersEnergy = 100;
      a.pitting = false;
      a.pitTimerSec = 0;
      a.pittedOnce = false;
      a.wheelSpin = 0;
      a.steerVisual = 0;
      a.lap = 1;
      a.totalDistance = -backMeters;
      a.finished = false;
      a.finishTimeMs = null;
      this.syncAgentTransform(a, track);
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
      const a = this.agents[i];
      let ds = a.s - playerS;
      if (ds > len * 0.5) ds -= len;
      if (ds < -len * 0.5) ds += len;

      if (ds > 0 && ds < out.frontGapM) {
        out.frontGapM = ds;
        out.frontRelLatM = a.lateral - playerLat;
        out.frontClosingMs = playerSpeedMs - a.speedMs;
      }
      if (ds < 0 && -ds < out.rearGapM) {
        out.rearGapM = -ds;
      }
      if (Math.abs(ds) < 6.5) {
        const dLat = a.lateral - playerLat;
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

  public step(
    dt: number,
    canMove: boolean,
    weather: WeatherMode,
    nightFactor: number,
    playerPos: THREE.Vector3,
    playerS: number,
    playerLat: number,
    playerSpeedMs: number,
    onPlayerBump: (dx: number, dz: number, strength: number) => void,
    trackEvolution?: TrackEvolutionField,
    aiTuning?: AiTuningCapabilities
  ): void {
    if (!this.track || !this.group.visible) return;
    const track = this.track;
    const samples = track.samples;
    const n = samples.length;
    const segLen = track.totalLength / n;
    const diffMult =
      this.difficulty === 'Ace' ? 1.035 : this.difficulty === 'Pro' ? 0.94 : 0.82;
    const weatherMult = weather === 'Wet' ? 0.86 : weather === 'Overcast' ? 0.97 : 1.0;

    if (canMove) {
      this.raceElapsedMs += dt * 1000;
    }

    const rainBlink = weather === 'Wet' && Math.floor(performance.now() / 220) % 2 === 0;

    for (let i = 0; i < this.agents.length; i++) {
      const a = this.agents[i];

      if (!canMove) {
        a.rig.updateVisuals(0, 0, true, nightFactor, 0, 0, false, rainBlink);
        continue;
      }

      // Autonomous Pit Stop handling if tire wear hits cliff window
      if (a.pitting) {
        a.speedMs = THREE.MathUtils.damp(a.speedMs, 0, 12, dt);
        a.pitTimerSec -= dt;
        if (a.pitTimerSec <= 0) {
          a.pitting = false;
          a.tireWear = 100;
          a.ersEnergy = 100;
        }
        this.syncAgentTransform(a, track);
        a.rig.updateVisuals(a.wheelSpin, 0, true, nightFactor, 0, 0, false, rainBlink);
        continue;
      }

      if (!Number.isFinite(a.s)) a.s = 0;
      a.s = ((a.s % track.totalLength) + track.totalLength) % track.totalLength;
      if (!Number.isFinite(a.speedMs)) a.speedMs = 0;
      if (!Number.isFinite(a.lateral)) a.lateral = 0;

      const idx = Math.min(n - 1, Math.max(0, Math.floor((a.s / track.totalLength) * n) % n));
      const idx15 = (idx + Math.max(1, Math.round(15 / segLen))) % n;
      const idx35 = (idx + Math.max(2, Math.round(35 / segLen))) % n;
      const idx65 = (idx + Math.max(3, Math.round(65 / segLen))) % n;
      const idx110 = (idx + Math.max(4, Math.round(110 / segLen))) % n;
      const idx160 = (idx + Math.max(6, Math.round(160 / segLen))) % n;

      // Multi-agent spatial scan (other AI + player, zero closure allocation)
      let frontGap = Infinity;
      let frontRelLat = 0;
      let frontClosing = 0;
      let rearGap = Infinity;
      let leftClear = 1.0;
      let rightClear = 1.0;
      const halfTrackLen = track.totalLength * 0.5;

      for (let j = 0; j <= this.agents.length; j++) {
        if (i === j) continue;
        const otherS = j < this.agents.length ? this.agents[j].s : playerS;
        const otherLat = j < this.agents.length ? this.agents[j].lateral : playerLat;
        const otherSpeed = j < this.agents.length ? this.agents[j].speedMs : playerSpeedMs;
        let ds = otherS - a.s;
        if (ds > halfTrackLen) ds -= track.totalLength;
        if (ds < -halfTrackLen) ds += track.totalLength;
        if (ds > 0 && ds < frontGap) {
          frontGap = ds;
          frontRelLat = otherLat - a.lateral;
          frontClosing = a.speedMs - otherSpeed;
        }
        if (ds < 0 && -ds < rearGap) {
          rearGap = -ds;
        }
        if (ds > -6.5 && ds < 6.5) {
          const dLat = otherLat - a.lateral;
          if (dLat < -0.5 && dLat > -4.8) {
            leftClear = Math.min(leftClear, Math.max(0, (-dLat - 2.0) / 2.8));
          }
          if (dLat > 0.5 && dLat < 4.8) {
            rightClear = Math.min(rightClear, Math.max(0, (dLat - 2.0) / 2.8));
          }
        }
      }

      const drsOpen =
        Math.abs(samples[idx].curvature) < 0.0022 &&
        a.speedMs > 54 &&
        weather === 'Dry' &&
        (frontGap < 28 || a.lap > 1);

      _aiState.speedNorm = Math.min(1.1, a.speedMs / 95);
      _aiState.lateralNorm = THREE.MathUtils.clamp(a.lateral / TRACK_HALF_WIDTH, -1, 1);
      _aiState.headingErrRad = 0;
      _aiState.curv15 = samples[idx15].curvature;
      _aiState.curv35 = samples[idx35].curvature;
      _aiState.curv65 = samples[idx65].curvature;
      _aiState.curv110 = samples[idx110].curvature;
      _aiState.curv160 = samples[idx160].curvature;
      _aiState.grade = samples[idx].grade;
      _aiState.tireWearNorm = a.tireWear / 100;
      _aiState.ersNorm = a.ersEnergy / 100;
      _aiState.frontGapNorm = Math.min(1, frontGap / 50);
      _aiState.frontRelLatNorm = THREE.MathUtils.clamp(frontRelLat / TRACK_HALF_WIDTH, -1, 1);
      _aiState.frontClosingNorm = THREE.MathUtils.clamp(frontClosing / 30, -1, 1);
      _aiState.rearGapNorm = Math.min(1, rearGap / 40);
      _aiState.leftClearNorm = leftClear;
      _aiState.rightClearNorm = rightClear;
      _aiState.drsAvailable = drsOpen ? 1 : 0;

      evaluateNeuralDriverPolicy(_aiState, _aiAction, aiTuning);

      // Slipstream tow aerodynamic bonus when drafting closely on straight
      const towBoostMs =
        Number.isFinite(frontGap) && frontGap > 2 && frontGap < 26
          ? Math.max(0, 1 - Math.abs(frontRelLat) / 3.0) * (1 - frontGap / 26) * 4.2
          : 0;

      // ERS deploy vs MGU-K harvest
      if (_aiAction.ersDeploy && a.ersEnergy > 2) {
        a.ersEnergy = Math.max(0, a.ersEnergy - 14 * dt);
      } else {
        a.ersEnergy = Math.min(100, a.ersEnergy + (_aiAction.brake > 0.1 ? 10 : 1.5) * dt);
      }
      const ersMult = _aiAction.ersDeploy ? 1.055 : 1.0;

      const paceFactor = a.spec.skillBias * diffMult * weatherMult;
      const wearGrip = THREE.MathUtils.lerp(0.84, 1.0, a.tireWear / 100);
      const desiredSpeed =
        (_aiAction.brake > 0.15
          ? Math.max(18, a.speedMs * (1 - _aiAction.brake * 0.42))
          : (65 + _aiAction.throttle * 29) * paceFactor * wearGrip * ersMult) + towBoostMs;

      // Also honor physical corner curvature safety cap so agents never overshoot walls
      const peakCurv = Math.max(
        Math.abs(samples[idx15].curvature),
        Math.abs(samples[idx35].curvature),
        Math.abs(samples[idx65].curvature)
      );
      const cornerCap =
        peakCurv > 0.0024 ? Math.min(93, Math.sqrt(26.4 / peakCurv)) * paceFactor * wearGrip : 96 * paceFactor;
      const targetSpeed = Math.min(desiredSpeed, cornerCap + towBoostMs);

      const accelRate = targetSpeed > a.speedMs ? 18.0 * paceFactor : 30.0;
      a.speedMs = THREE.MathUtils.damp(a.speedMs, targetSpeed, accelRate * 0.15, dt);

      // Gradual tire wear + opportunistic pit stop on long races
      a.tireWear = Math.max(18, a.tireWear - (0.06 + peakCurv * 8) * dt);
      if (
        this.totalLaps >= 5 &&
        !a.pittedOnce &&
        a.tireWear < 45 &&
        a.s < 35 &&
        a.lap < this.totalLaps
      ) {
        a.pitting = true;
        a.pitTimerSec = 2.3;
        a.pittedOnce = true;
      }

      a.targetLateral = _aiAction.targetLateralM;
      a.lateral = THREE.MathUtils.damp(a.lateral, a.targetLateral, 3.2, dt);

      const prevS = a.s;
      const stepDist = Number.isFinite(a.speedMs) ? Math.max(0, a.speedMs) * dt : 0;
      a.s = (((a.s + stepDist) % track.totalLength) + track.totalLength) % track.totalLength;
      a.totalDistance += stepDist;

      // Feed dynamic track evolution (all 10 AI cars rubber-in & dry the racing groove)
      if (trackEvolution) {
        trackEvolution.recordCarPass(a.s / track.totalLength, a.lateral, a.speedMs, 0.08, dt);
      }

      if (prevS > track.totalLength * 0.85 && a.s < track.totalLength * 0.15) {
        if (!a.finished) {
          if (a.lap >= this.totalLaps) {
            a.finished = true;
            a.finishTimeMs = this.raceElapsedMs;
          } else {
            a.lap++;
          }
        }
      }

      a.wheelSpin += (a.speedMs / 0.35) * dt;
      a.steerVisual = THREE.MathUtils.clamp(-samples[idx].curvature * 14, -0.25, 0.25);

      this.syncAgentTransform(a, track);
      a.rig.updateVisuals(
        a.wheelSpin,
        a.steerVisual,
        targetSpeed < a.speedMs - 3,
        nightFactor,
        0,
        THREE.MathUtils.clamp(samples[idx].curvature * a.speedMs * 0.012, -0.05, 0.05),
        drsOpen,
        rainBlink
      );

      // Soft collision with player car (same vertical deck only)
      const dy = playerPos.y - a.position.y;
      if (Math.abs(dy) < 3.5) {
        const dx = playerPos.x - a.position.x;
        const dz = playerPos.z - a.position.z;
        const distSq = dx * dx + dz * dz;
        const minDist = 2.6;
        if (distSq > 0.001 && distSq < minDist * minDist) {
          const dist = Math.sqrt(distSq);
          const push = (minDist - dist) * 0.55;
          const nx = dx / dist;
          const nz = dz / dist;
          onPlayerBump(nx * push, nz * push, 0.45);
          a.speedMs *= 0.94;
          const ds = playerS - a.s;
          if (Math.abs(ds) < 6) {
            a.lateral += a.lateral > 0 ? 0.25 : -0.25;
          }
        }
      }
    }
  }

  private syncAgentTransform(a: AiAgentState, track: TrackData): void {
    const samples = track.samples;
    const n = samples.length;
    if (n === 0 || track.totalLength <= 0) return;

    const safeS = Number.isFinite(a.s)
      ? ((a.s % track.totalLength) + track.totalLength) % track.totalLength
      : 0;
    const fIdx = (safeS / track.totalLength) * n;
    const i0 = Math.min(n - 1, Math.max(0, Math.floor(fIdx) % n));
    const i1 = (i0 + 1) % n;
    const alpha = THREE.MathUtils.clamp(fIdx - Math.floor(fIdx), 0, 1);

    const s0 = samples[i0];
    const s1 = samples[i1];
    if (!s0 || !s1) return;

    a.position.lerpVectors(s0.position, s1.position, alpha);
    _vRight.lerpVectors(s0.right, s1.right, alpha).normalize();
    _vNormal.lerpVectors(s0.normal, s1.normal, alpha).normalize();
    a.position.addScaledVector(_vRight, a.lateral);
    a.position.addScaledVector(_vNormal, 0.02);

    a.forward.lerpVectors(s0.tangent, s1.tangent, alpha).normalize();
    _vFwd.crossVectors(_vNormal, a.forward).normalize();
    _alignedFwd.crossVectors(_vFwd, _vNormal).normalize();
    _lookMat.makeBasis(_vFwd, _vNormal, _alignedFwd);
    a.quaternion.setFromRotationMatrix(_lookMat);

    a.rig.group.position.copy(a.position);
    a.rig.group.quaternion.copy(a.quaternion);
  }

  public getPlayerPosition(
    playerTotalDistance: number,
    playerFinished: boolean,
    playerFinishTimeMs: number | null
  ): number {
    let pos = 1;
    for (let i = 0; i < this.agents.length; i++) {
      const a = this.agents[i];
      if (playerFinished && a.finished) {
        if ((a.finishTimeMs ?? 0) < (playerFinishTimeMs ?? 0)) pos++;
      } else if (a.finished !== playerFinished) {
        if (a.finished) pos++;
      } else if (a.totalDistance > playerTotalDistance) {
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
    playerPitting: boolean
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
      },
      ...this.agents.map((a) => ({
        id: a.spec.id,
        name: a.spec.name,
        color: a.spec.livery.primary,
        isPlayer: false,
        lap: a.lap,
        progressT: this.track ? a.s / this.track.totalLength : 0,
        totalDistance: a.totalDistance,
        finished: a.finished,
        finishTimeMs: a.finishTimeMs,
        pitting: a.pitting,
      })),
    ];

    entries.sort((a, b) => {
      if (a.finished && b.finished) {
        return (a.finishTimeMs ?? 0) - (b.finishTimeMs ?? 0);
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
