import * as THREE from 'three';
import { AiDifficulty, DriverStanding, LiveryOption, TrackData, WeatherMode } from '../types/racing';
import { createF1Car, F1CarRig } from './f1CarBuilder';
import { ProceduralTexturePack } from './proceduralTextures';

interface AiDriverSpec {
  id: string;
  name: string;
  livery: LiveryOption;
  skillBias: number; // pace multiplier
  laneBias: number; // preferred lateral offset (m)
}

const AI_ROSTER: AiDriverSpec[] = [
  { id: 'alder', name: 'Alder', livery: { id: 'ai-blue', name: 'Blue', primary: '#2563eb', secondary: '#14161a', accent: '#facc15' }, skillBias: 1.03, laneBias: -2.4 },
  { id: 'brandt', name: 'Brandt', livery: { id: 'ai-orange', name: 'Orange', primary: '#f97316', secondary: '#14161a', accent: '#38bdf8' }, skillBias: 1.015, laneBias: 2.4 },
  { id: 'castell', name: 'Castell', livery: { id: 'ai-teal', name: 'Teal', primary: '#0d9488', secondary: '#14161a', accent: '#e2e8f0' }, skillBias: 1.00, laneBias: -2.4 },
  { id: 'dumont', name: 'Dumont', livery: { id: 'ai-purple', name: 'Purple', primary: '#7c3aed', secondary: '#14161a', accent: '#f472b6' }, skillBias: 0.99, laneBias: 2.4 },
  { id: 'ekholm', name: 'Ekholm', livery: { id: 'ai-yellow', name: 'Yellow', primary: '#eab308', secondary: '#14161a', accent: '#18181b' }, skillBias: 0.98, laneBias: -2.4 },
  { id: 'ferro', name: 'Ferro', livery: { id: 'ai-white', name: 'White', primary: '#f8fafc', secondary: '#1e293b', accent: '#dc2626' }, skillBias: 0.965, laneBias: 2.4 },
  { id: 'garnier', name: 'Garnier', livery: { id: 'ai-carbon', name: 'Carbon', primary: '#1f2329', secondary: '#343a44', accent: '#10b981' }, skillBias: 0.955, laneBias: -2.4 },
  { id: 'halvor', name: 'Halvor', livery: { id: 'ai-pink', name: 'Pink', primary: '#ec4899', secondary: '#181a1f', accent: '#38bdf8' }, skillBias: 0.945, laneBias: 2.4 },
  { id: 'ishii', name: 'Ishii', livery: { id: 'ai-cyan', name: 'Cyan', primary: '#06b6d4', secondary: '#181a1f', accent: '#ffffff' }, skillBias: 0.935, laneBias: -2.4 },
  { id: 'juarez', name: 'Juarez', livery: { id: 'ai-lime', name: 'Lime', primary: '#65a30d', secondary: '#181a1f', accent: '#facc15' }, skillBias: 0.92, laneBias: 2.4 },
];

interface AiAgentState {
  spec: AiDriverSpec;
  rig: F1CarRig;
  position: THREE.Vector3;
  quaternion: THREE.Quaternion;
  forward: THREE.Vector3;
  s: number; // arc distance along track [0, totalLength)
  lateral: number; // current lateral offset
  targetLateral: number;
  speedMs: number;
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
const _vFwd = new THREE.Vector3();

export class AiFieldManager {
  public group = new THREE.Group();
  private agents: AiAgentState[] = [];
  private track: TrackData | null = null;
  private difficulty: AiDifficulty = 'Pro';
  private totalLaps = 5;
  private raceElapsedMs = 0;

  constructor(textures: ProceduralTexturePack) {
    const aiEras = ['2026', '2022', '2026', '2017', '2022', '2026', '2017', '2022', '2009', '2026'] as const;
    AI_ROSTER.forEach((spec, idx) => {
      const rig = createF1Car(spec.livery, textures, false, aiEras[idx], String((idx + 2) * 3), true);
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
        wheelSpin: 0,
        steerVisual: 0,
        lap: 1,
        totalDistance: 0,
        finished: false,
        finishTimeMs: null,
      });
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

    // Assign P1..P11 staggered 2-by-2 slots (skipping playerGridSlot 0..10)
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

  public step(
    dt: number,
    canMove: boolean,
    weather: WeatherMode,
    nightFactor: number,
    playerPos: THREE.Vector3,
    playerS: number,
    onPlayerBump: (dx: number, dz: number, strength: number) => void
  ): void {
    if (!this.track || !this.group.visible) return;
    const track = this.track;
    const samples = track.samples;
    const n = samples.length;
    const diffMult =
      this.difficulty === 'Ace' ? 1.03 : this.difficulty === 'Pro' ? 0.93 : 0.81;
    const weatherMult = weather === 'Wet' ? 0.87 : weather === 'Overcast' ? 0.97 : 1.0;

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

      // 1. Sample track ahead for corner braking
      const idx = Math.floor((a.s / track.totalLength) * n) % n;
      let maxCurv = 0;
      for (let k = 2; k <= 26; k += 2) {
        const c = Math.abs(samples[(idx + k) % n].curvature);
        if (c > maxCurv) maxCurv = c;
      }

      const paceFactor = a.spec.skillBias * diffMult * weatherMult;
      const cornerCap =
        maxCurv > 0.0024 ? Math.min(93, Math.sqrt(26.2 / maxCurv)) * paceFactor : 94 * paceFactor;

      // 2. Overtaking & spacing check against cars directly ahead
      let blockedAhead = false;
      for (let j = 0; j < this.agents.length; j++) {
        if (i === j) continue;
        const other = this.agents[j];
        let ds = other.s - a.s;
        if (ds < 0) ds += track.totalLength;
        if (ds > 0 && ds < 14 && Math.abs(other.lateral - a.lateral) < 2.2) {
          blockedAhead = true;
          a.targetLateral = other.lateral > 0 ? -2.8 : 2.8;
          break;
        }
      }

      // Return gently toward racing center/bias when clear
      if (!blockedAhead) {
        a.targetLateral = THREE.MathUtils.damp(a.targetLateral, a.spec.laneBias * 0.45, 0.8, dt);
      }

      const targetSpeed = blockedAhead ? Math.min(cornerCap, 62) : cornerCap;
      const accelRate = targetSpeed > a.speedMs ? 17.5 * paceFactor : 29.0;
      a.speedMs = THREE.MathUtils.damp(a.speedMs, targetSpeed, accelRate * 0.14, dt);

      // Advance along spline
      const prevS = a.s;
      const stepDist = a.speedMs * dt;
      a.s = (a.s + stepDist) % track.totalLength;
      a.totalDistance += stepDist;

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

      a.lateral = THREE.MathUtils.damp(a.lateral, a.targetLateral, 2.8, dt);
      a.wheelSpin += (a.speedMs / 0.35) * dt;
      a.steerVisual = THREE.MathUtils.clamp(-samples[idx].curvature * 14, -0.25, 0.25);

      const drsOpen = maxCurv < 0.0022 && a.speedMs > 55 && weather === 'Dry';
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

      // 3. Soft collision with player car (same vertical deck only)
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
          // Nudge AI lateral slightly away
          const ds = playerS - a.s;
          if (Math.abs(ds) < 6) {
            a.lateral += (a.lateral > 0 ? 0.2 : -0.2);
          }
        }
      }
    }
  }

  private syncAgentTransform(a: AiAgentState, track: TrackData): void {
    const samples = track.samples;
    const n = samples.length;
    const fIdx = (a.s / track.totalLength) * n;
    const i0 = Math.floor(fIdx) % n;
    const i1 = (i0 + 1) % n;
    const alpha = fIdx - Math.floor(fIdx);

    const s0 = samples[i0];
    const s1 = samples[i1];

    a.position.lerpVectors(s0.position, s1.position, alpha);
    _vRight.lerpVectors(s0.right, s1.right, alpha).normalize();
    a.position.addScaledVector(_vRight, a.lateral);
    a.position.y += 0.02;

    a.forward.lerpVectors(s0.tangent, s1.tangent, alpha).normalize();
    _vFwd.crossVectors(s0.normal, a.forward).normalize();
    const alignedFwd = _vRight.crossVectors(_vFwd, s0.normal).normalize();
    _lookMat.makeBasis(_vFwd, s0.normal, alignedFwd);
    a.quaternion.setFromRotationMatrix(_lookMat);

    a.rig.group.position.copy(a.position);
    a.rig.group.quaternion.copy(a.quaternion);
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
        pitting: false,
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
