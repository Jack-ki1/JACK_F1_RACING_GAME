import * as THREE from 'three';
import { getCarEraSpec, getCarVariantSpec } from '../data/cars';
import { loadLapRecord, saveLapRecord } from '../services/lapStorage';
import {
  AssistLevel,
  CarEraId,
  GameMode,
  GhostFrame,
  LapRecord,
  SectorDeltaColor,
  SectorState,
  SteeringSensitivity,
  TireCompound,
  TrackData,
  TrackSample,
  WeatherMode,
} from '../types/racing';
import { RUNOFF_HALF_WIDTH, TRACK_HALF_WIDTH } from './trackMeshBuilder';

export interface CarInputState {
  throttle: number; // 0..1
  brake: number; // 0..1
  steer: number; // -1 (right) .. +1 (left)
  handbrake: boolean;
  ersBoost: boolean;
  drsToggle: boolean;
}

export interface PhysicsTuning {
  deadzone: number;
  linearity: number;
  autoThrottle: boolean;
  stabilityAssist: AssistLevel;
  brakingAssist: boolean;
  weather: WeatherMode;
}

const GEAR_MAX_KMH = [0, 96, 140, 182, 222, 260, 294, 322, 346];

const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);
const _lookMat = new THREE.Matrix4();
const _targetQuat = new THREE.Quaternion();

export class F1PhysicsController {
  public position = new THREE.Vector3();
  public quaternion = new THREE.Quaternion();
  public forward = new THREE.Vector3(0, 0, 1);
  public velocity = new THREE.Vector3();

  public speedMs = 0;
  public gear = 0;
  public rpmRatio = 0.2;
  public steerAngle = 0;
  public wheelSpinAngle = 0;
  public bodyPitch = 0;
  public bodyRoll = 0;
  public slipAmount = 0;
  public offTrack = false;
  public onCurb = false;
  public throttleAmount = 0;
  public brakingVisual = false;
  public barrierImpactStrength = 0;

  // F1 Systems: ERS, DRS, Tires, Pit Stop
  public ersEnergy = 100;
  public ersActive = false;
  public drsAvailable = false;
  public drsOpen = false;
  public tireCompound: TireCompound = 'Soft';
  public tireWear = 100;
  public pitting = false;
  public pitTimerSec = 0;
  public canPitHere = false;

  // Track & timing state
  public nearestIdx = 0;
  public progressT = 0;
  public totalDistanceMeters = 0;
  public currentElevationM = 0;
  public currentGradePct = 0;

  public raceMode: GameMode = 'grandprix';
  public carEra: CarEraId = '2026';
  public carVariantId?: string;
  public totalLaps = 5;
  public isOutLap = true;
  public lapNumber = 0;
  public currentLapMs = 0;
  public lastLapMs: number | null = null;
  public lapInvalid = false;
  public raceFinished = false;
  public raceFinishTimeMs: number | null = null;
  public totalRaceMs = 0;

  public lapRecord: LapRecord = {
    bestLapMs: null,
    bestSectorsMs: [null, null, null],
    ghostFrames: null,
  };
  public sectors: [SectorState, SectorState, SectorState] = [
    { timeMs: null, delta: 'neutral' },
    { timeMs: null, delta: 'neutral' },
    { timeMs: null, delta: 'neutral' },
  ];

  // Modes & tuning
  public steeringSensitivity: SteeringSensitivity = 3;
  public autopilot = true;
  public ghostEnabled = true;

  // Ghost state
  public ghostPosition = new THREE.Vector3();
  public ghostQuaternion = new THREE.Quaternion();
  public ghostWheelSpin = 0;
  public ghostSteerAngle = 0;
  public ghostProgressT: number | null = null;
  public ghostVisible = false;

  private track: TrackData | null = null;
  private heading = 0;
  private lateralVel = 0;
  private lastT = 0;
  private sectorStartMs = 0;
  private sectorRecorded = [false, false, false];
  private usedAutopilotThisLap = false;
  private drsManualOpen = false;
  private lastDrsToggle = false;
  private offTrackTimer = 0;

  private currentGhostRecording: GhostFrame[] = [];
  private ghostRecordTimer = 0;

  public attachTrack(
    track: TrackData,
    startInAutopilot: boolean,
    mode: GameMode,
    totalLaps: number,
    tireCompound: TireCompound
  ): void {
    this.track = track;
    this.raceMode = mode;
    this.totalLaps = totalLaps;
    this.tireCompound = tireCompound;
    this.lapRecord = loadLapRecord(track.circuit.id);
    this.autopilot = startInAutopilot;
    this.resetToGrid(0);
  }

  public resetToGrid(gridOffsetMeters = 0): void {
    if (!this.track) return;
    const samples = this.track.samples;
    const n = samples.length;

    const backMeters = 6.5 + gridOffsetMeters;
    const startIdx =
      (n - Math.max(1, Math.round((backMeters / this.track.totalLength) * n))) % n;
    const s = samples[startIdx];

    this.nearestIdx = startIdx;
    this.position.copy(s.position);
    this.position.y += 0.02;

    this.heading = Math.atan2(s.tangent.x, s.tangent.z);
    this.forward.set(Math.sin(this.heading), 0, Math.cos(this.heading)).normalize();
    this.quaternion.setFromAxisAngle(_up, this.heading);

    this.velocity.set(0, 0, 0);
    this.speedMs = this.autopilot ? 38 : 0;
    if (this.autopilot) {
      this.velocity.copy(this.forward).multiplyScalar(this.speedMs);
    }

    this.lateralVel = 0;
    this.gear = this.autopilot ? 3 : 0;
    this.rpmRatio = 0.22;
    this.steerAngle = 0;
    this.bodyPitch = 0;
    this.bodyRoll = 0;
    this.slipAmount = 0;
    this.offTrack = false;
    this.onCurb = false;
    this.barrierImpactStrength = 0;

    const eraSpec = getCarEraSpec(this.carEra);
    this.ersEnergy = eraSpec.physics.ersCapacity;
    this.ersActive = false;
    this.drsAvailable = false;
    this.drsOpen = false;
    this.drsManualOpen = false;
    this.tireWear = 100;
    this.pitting = false;
    this.pitTimerSec = 0;

    // In Grand Prix standing start, Lap 1 starts immediately on lights out!
    const standingStart = this.raceMode === 'grandprix' && !this.autopilot;
    this.isOutLap = !standingStart;
    this.lapNumber = standingStart ? 1 : 0;
    this.currentLapMs = 0;
    this.totalRaceMs = 0;
    this.raceFinished = false;
    this.raceFinishTimeMs = null;
    this.lapInvalid = false;
    this.offTrackTimer = 0;
    this.sectorStartMs = 0;
    this.sectorRecorded = [false, false, false];
    this.sectors = [
      { timeMs: null, delta: 'neutral' },
      { timeMs: null, delta: 'neutral' },
      { timeMs: null, delta: 'neutral' },
    ];
    this.lastT = s.t;
    this.progressT = s.t;
    this.totalDistanceMeters = -backMeters;
    this.currentElevationM = s.rawElevation;
    this.currentGradePct = s.grade * 100;
    this.usedAutopilotThisLap = this.autopilot;
    this.currentGhostRecording = [];
    this.ghostRecordTimer = 0;
    this.ghostVisible = false;
  }

  public triggerPitStop(compound?: TireCompound): boolean {
    if (!this.canPitHere || this.pitting) return false;
    this.pitting = true;
    this.pitTimerSec = 2.4;
    if (compound) {
      this.tireCompound = compound;
    }
    return true;
  }

  public nudgePosition(dx: number, dz: number): void {
    this.position.x += dx;
    this.position.z += dz;
  }

  public step(rawDt: number, input: CarInputState, tuning: PhysicsTuning, canMove: boolean): void {
    if (!this.track) return;
    const dt = Math.min(rawDt, 0.05);
    this.barrierImpactStrength = 0;

    if (input.drsToggle && !this.lastDrsToggle) {
      this.drsManualOpen = !this.drsManualOpen;
    }
    this.lastDrsToggle = input.drsToggle;

    const subSteps = 2;
    const h = dt / subSteps;
    for (let i = 0; i < subSteps; i++) {
      this.stepSingle(h, input, tuning, canMove);
    }
  }

  private stepSingle(
    dt: number,
    input: CarInputState,
    tuning: PhysicsTuning,
    canMove: boolean
  ): void {
    const track = this.track!;
    const samples = track.samples;
    const n = samples.length;

    const sample = this.findNearestSample(samples);
    this.progressT = sample.t;
    this.currentElevationM = sample.rawElevation;
    this.currentGradePct = sample.grade * 100;

    // Pit zone check: within 65m of start/finish pit straight & slow enough
    const distFromSf = Math.min(sample.t, 1 - sample.t) * track.totalLength;
    this.canPitHere = distFromSf < 80 && Math.abs(this.speedMs) * 3.6 < 140;

    if (this.pitting) {
      this.speedMs = THREE.MathUtils.damp(this.speedMs, 0, 12, dt);
      this.pitTimerSec -= dt;
      this.rpmRatio = THREE.MathUtils.damp(this.rpmRatio, 0.25, 10, dt);
      if (this.pitTimerSec <= 0) {
        this.pitting = false;
        this.pitTimerSec = 0;
        this.tireWear = 100;
        const maxErs = getCarEraSpec(this.carEra).physics.ersCapacity;
        this.ersEnergy = Math.min(maxErs, this.ersEnergy + maxErs * 0.35);
      }
      return;
    }

    // Before race lights go out: rev engine on grid without moving
    if (!canMove) {
      this.speedMs = 0;
      const revTarget = 0.22 + input.throttle * 0.68;
      this.rpmRatio = THREE.MathUtils.damp(this.rpmRatio, revTarget, 12, dt);
      this.gear = 1;
      return;
    }

    // 1. Controls (Autopilot vs Player)
    let throttle = 0;
    let brake = 0;
    let handbrake = false;
    let steerInput = 0;
    let wantErs = false;

    if (this.autopilot) {
      this.usedAutopilotThisLap = true;
      const ai = this.computeAutopilot(samples);
      throttle = ai.throttle;
      brake = ai.brake;
      steerInput = ai.steer;
      wantErs = ai.throttle > 0.9 && this.ersEnergy > 25 && Math.abs(sample.curvature) < 0.002;
    } else {
      throttle = tuning.autoThrottle && input.brake < 0.15 ? 1 : input.throttle;
      brake = input.brake;
      handbrake = input.handbrake;
      wantErs = input.ersBoost;

      // Deadzone & linearity shaping
      const rawS = input.steer;
      const absS = Math.abs(rawS);
      if (absS > tuning.deadzone) {
        const norm = (absS - tuning.deadzone) / Math.max(0.01, 1 - tuning.deadzone);
        steerInput = Math.sign(rawS) * Math.pow(norm, tuning.linearity);
      }

      // Optional corner braking assist
      if (tuning.brakingAssist) {
        const ai = this.computeAutopilot(samples);
        if (ai.brake > 0.35 && this.speedMs > 28) {
          throttle = Math.min(throttle, ai.throttle);
          brake = Math.max(brake, ai.brake * 0.85);
        }
      }
    }

    this.throttleAmount = throttle;
    this.brakingVisual = brake > 0.1 || handbrake;

    // 2. DRS Straight Detection & Aero Drag
    this.drsAvailable =
      Math.abs(sample.curvature) < 0.0026 && Math.abs(this.speedMs) * 3.6 > 155 && !this.offTrack;
    if (this.drsAvailable && (this.drsManualOpen || this.autopilot)) {
      this.drsOpen = true;
    } else {
      this.drsOpen = false;
      if (!this.drsAvailable) this.drsManualOpen = false;
    }

    // 3. ERS Energy Harvest & Boost
    const eraSpec = getCarEraSpec(this.carEra);
    const variantSpec = getCarVariantSpec(this.carEra, this.carVariantId);
    const maxErs = eraSpec.physics.ersCapacity;
    if (wantErs && this.ersEnergy > 1 && throttle > 0.25) {
      this.ersActive = true;
      this.ersEnergy = Math.max(0, this.ersEnergy - 15 * dt);
    } else {
      this.ersActive = false;
      // MGU-K harvest under braking + slight MGU-H regen on throttle
      const regen = brake > 0.1 && this.speedMs > 15 ? 11.5 * brake : throttle > 0.6 ? 1.8 : 0.4;
      this.ersEnergy = Math.min(maxErs, this.ersEnergy + regen * dt);
    }

    // 4. Tire Compound & Weather Grip Calculation
    const compoundGrip =
      this.tireCompound === 'Soft' ? 1.07 : this.tireCompound === 'Medium' ? 1.0 : 0.94;
    const wearPenalty = THREE.MathUtils.lerp(0.84, 1.0, this.tireWear / 100);
    const weatherGrip =
      tuning.weather === 'Wet' ? 0.78 : tuning.weather === 'Overcast' ? 0.96 : 1.0;

    // Degrade tires gradually based on cornering load & speed
    const wearRate =
      this.tireCompound === 'Soft' ? 0.48 : this.tireCompound === 'Medium' ? 0.28 : 0.16;
    const cornerLoad = 1 + Math.abs(this.lateralVel) * 0.15;
    if (!this.autopilot && this.speedMs > 10) {
      this.tireWear = Math.max(12, this.tireWear - wearRate * cornerLoad * dt * 0.25);
    }

    // 5. Steering Sensitivity & Speed Lock
    const sensScale = (0.65 + (this.steeringSensitivity - 1) * 0.2) * eraSpec.physics.steerGain;
    const speedKmh = Math.abs(this.speedMs) * 3.6;
    const speedFactor = THREE.MathUtils.clamp(speedKmh / 315, 0, 1);
    const maxSteer = THREE.MathUtils.lerp(0.36, 0.088, Math.pow(speedFactor, 0.72));
    const steerRate = 6.8 * sensScale;
    this.steerAngle = THREE.MathUtils.damp(this.steerAngle, steerInput * maxSteer, steerRate, dt);

    // 6. Longitudinal Acceleration, Braking & Aero Drag
    const surfaceGrip = (this.offTrack ? 0.56 : 1.0) * compoundGrip * wearPenalty * weatherGrip;
    const drsBonusMs = this.drsOpen ? (eraSpec.hasActiveFrontWing ? 20 : 16) / 3.6 : 0;
    const ersBonusMs = this.ersActive ? 14 / 3.6 : 0;
    const variantTopKmh = eraSpec.physics.maxSpeedKmh + (variantSpec?.speedBonusKmh ?? 0);
    const maxSpeedMs =
      (this.offTrack ? 155 / 3.6 : variantTopKmh / 3.6 + drsBonusMs + ersBonusMs) *
      (tuning.weather === 'Wet' ? 0.93 : 1.0);

    const slopeAccel = -sample.grade * 9.81;
    let longAccel = slopeAccel;

    if (throttle > 0) {
      const torqueCurve = 1.0 - Math.pow(Math.min(1, this.speedMs / maxSpeedMs), 1.35) * 0.56;
      const ersMult = this.ersActive ? 1.24 : 1.0;
      longAccel +=
        throttle *
        19.2 *
        eraSpec.physics.accelScale *
        torqueCurve *
        ersMult *
        (this.offTrack ? 0.68 : 1.0);
    }

    if (brake > 0) {
      if (this.speedMs > 1.5) {
        longAccel -= brake * 35.0 * surfaceGrip;
      } else {
        longAccel -= brake * 9.5;
      }
    }

    if (handbrake && this.speedMs > 4) {
      longAccel -= 16.0;
    }

    const dragCoeff = this.drsOpen ? eraSpec.physics.dragCoeff * 0.8 : eraSpec.physics.dragCoeff;
    const drag = dragCoeff * this.speedMs * Math.abs(this.speedMs) + 0.18 * this.speedMs;
    longAccel -= drag;

    this.speedMs += longAccel * dt;
    this.speedMs = THREE.MathUtils.clamp(this.speedMs, -22 / 3.6, maxSpeedMs);
    if (Math.abs(this.speedMs) < 0.08 && throttle === 0 && brake === 0) {
      this.speedMs = 0;
    }

    // 7. Lateral Grip, Downforce & Stability Assist
    const downforceGrip =
      (1.0 + speedFactor * 2.25) *
      eraSpec.physics.downforceScale *
      (variantSpec?.downforceBias ?? 1.0);
    const yawGain = (this.speedMs >= 0 ? 1 : -1) * Math.min(1, Math.abs(this.speedMs) / 6.5);
    const wheelbase = eraSpec.wheelbase;
    const angularVel =
      (Math.abs(this.speedMs) / wheelbase) *
      Math.tan(this.steerAngle) *
      yawGain *
      (handbrake ? 1.38 : 1.0) *
      (this.offTrack ? 0.72 : 1.0);

    const stabilityDamp =
      tuning.stabilityAssist === 'High' ? 14 : tuning.stabilityAssist === 'Low' ? 9 : 5.8;
    const corneringForce = angularVel * this.speedMs;
    const maxLateralGrip = (handbrake ? 14 : 25) * downforceGrip * surfaceGrip;
    const excessLat = Math.max(0, Math.abs(corneringForce) - maxLateralGrip * 0.45);
    this.lateralVel += (corneringForce * 0.15 - this.lateralVel * (handbrake ? 3.5 : stabilityDamp)) * dt;
    this.heading += angularVel * dt;

    this.forward.set(Math.sin(this.heading), 0, Math.cos(this.heading)).normalize();
    _v1.set(Math.cos(this.heading), 0, -Math.sin(this.heading));

    this.velocity
      .copy(this.forward)
      .multiplyScalar(this.speedMs)
      .addScaledVector(_v1, -this.lateralVel * (tuning.stabilityAssist === 'High' ? 0.12 : 0.24));

    this.position.addScaledVector(this.velocity, dt);

    // 8. Track Surface Height, Curbs & Armco Barriers
    const updatedSample = this.findNearestSample(samples);
    const nextSample = samples[(this.nearestIdx + 1) % n];
    _v1.subVectors(this.position, updatedSample.position);
    const segLen = track.totalLength / n;
    const alongFrac = THREE.MathUtils.clamp(_v1.dot(updatedSample.tangent) / segLen, 0, 1);
    const smoothY = THREE.MathUtils.lerp(updatedSample.position.y, nextSample.position.y, alongFrac);
    this.position.y = smoothY + 0.02;

    const latOffset = _v1.dot(updatedSample.right);
    const absLat = Math.abs(latOffset);
    this.onCurb = absLat >= TRACK_HALF_WIDTH - 0.3 && absLat <= TRACK_HALF_WIDTH + 0.95;
    this.offTrack = absLat > TRACK_HALF_WIDTH + 0.5;

    if (this.offTrack && absLat > TRACK_HALF_WIDTH + 1.8) {
      this.offTrackTimer += dt;
      if (this.offTrackTimer > 0.45 && !this.isOutLap && !this.autopilot) {
        this.lapInvalid = true;
      }
    } else {
      this.offTrackTimer = 0;
    }

    const maxLat = RUNOFF_HALF_WIDTH - 1.15;
    if (absLat > maxLat) {
      const sign = Math.sign(latOffset);
      const excess = absLat - maxLat;
      this.position.addScaledVector(updatedSample.right, -sign * excess);
      if (Math.abs(this.speedMs) > 12) {
        this.barrierImpactStrength = Math.max(
          this.barrierImpactStrength,
          Math.min(1, Math.abs(this.speedMs) / 70)
        );
      }
      this.speedMs *= 0.92;
      const trackHeading = Math.atan2(updatedSample.tangent.x, updatedSample.tangent.z);
      let diff = trackHeading - this.heading;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      this.heading += diff * 0.22;
    }

    _v2.copy(updatedSample.normal).normalize();
    _v1.crossVectors(_v2, this.forward).normalize();
    const alignedForward = new THREE.Vector3().crossVectors(_v1, _v2).normalize();
    _lookMat.makeBasis(_v1, _v2, alignedForward);
    _targetQuat.setFromRotationMatrix(_lookMat);
    this.quaternion.slerp(_targetQuat, 1 - Math.exp(-16 * dt));

    // 9. 8-Gear Transmission & RPM
    const absKmh = Math.abs(this.speedMs) * 3.6;
    if (absKmh < 1.5 && throttle === 0) {
      this.gear = 0;
      this.rpmRatio = THREE.MathUtils.damp(this.rpmRatio, 0.22, 8, dt);
    } else {
      if (this.gear === 0) this.gear = 1;
      while (this.gear < 8 && absKmh > GEAR_MAX_KMH[this.gear] * 0.94) {
        this.gear++;
      }
      while (this.gear > 1 && absKmh < GEAR_MAX_KMH[this.gear - 1] * 0.72) {
        this.gear--;
      }
      const gMin = this.gear === 1 ? 0 : GEAR_MAX_KMH[this.gear - 1] * 0.62;
      const gMax = GEAR_MAX_KMH[this.gear];
      const targetRpm = THREE.MathUtils.clamp((absKmh - gMin) / Math.max(20, gMax - gMin), 0.25, 0.98);
      this.rpmRatio = THREE.MathUtils.damp(this.rpmRatio, targetRpm, 14, dt);
    }

    // 10. Visual suspension & slip
    this.wheelSpinAngle += (this.speedMs / 0.35) * dt;
    const targetPitch = THREE.MathUtils.clamp(-longAccel * 0.0014, -0.04, 0.04);
    const targetRoll = THREE.MathUtils.clamp(corneringForce * 0.0022, -0.055, 0.055);
    this.bodyPitch = THREE.MathUtils.damp(this.bodyPitch, targetPitch, 12, dt);
    this.bodyRoll = THREE.MathUtils.damp(this.bodyRoll, targetRoll, 12, dt);

    const brakeLockSlip = brake > 0.5 && absKmh > 70 ? 0.35 : 0;
    const latSlip = Math.min(
      1,
      (excessLat / 18 + Math.abs(this.lateralVel) * 0.12) * (absKmh > 35 ? 1 : 0)
    );
    this.slipAmount = THREE.MathUtils.damp(
      this.slipAmount,
      Math.max(latSlip, brakeLockSlip, this.offTrack && absKmh > 40 ? 0.3 : 0),
      10,
      dt
    );

    // 11. Lap, Sector & Race Distance Tracking
    this.updateTimingAndGhost(dt, updatedSample.t);
  }

  private findNearestSample(samples: TrackSample[]): TrackSample {
    const n = samples.length;
    let bestIdx = this.nearestIdx;
    let bestDistSq = Infinity;

    for (let offset = -40; offset <= 40; offset++) {
      const idx = (this.nearestIdx + offset + n) % n;
      const p = samples[idx].position;
      const dx = p.x - this.position.x;
      const dy = p.y - this.position.y;
      const dz = p.z - this.position.z;
      const d2 = dx * dx + dz * dz + dy * dy * 4;
      if (d2 < bestDistSq) {
        bestDistSq = d2;
        bestIdx = idx;
      }
    }

    if (bestDistSq > 900) {
      for (let idx = 0; idx < n; idx++) {
        const p = samples[idx].position;
        const dx = p.x - this.position.x;
        const dy = p.y - this.position.y;
        const dz = p.z - this.position.z;
        const d2 = dx * dx + dz * dz + dy * dy * 16;
        if (d2 < bestDistSq) {
          bestDistSq = d2;
          bestIdx = idx;
        }
      }
    }

    this.nearestIdx = bestIdx;
    return samples[bestIdx];
  }

  private computeAutopilot(samples: TrackSample[]): { throttle: number; brake: number; steer: number } {
    const n = samples.length;
    const segLen = this.track!.totalLength / n;
    const lookMeters = 18 + this.speedMs * 0.34;
    const lookSteps = Math.max(3, Math.round(lookMeters / segLen));
    const targetSample = samples[(this.nearestIdx + lookSteps) % n];

    _v1.subVectors(targetSample.position, this.position);
    _v1.y = 0;
    const desiredHeading = Math.atan2(_v1.x, _v1.z);
    let angleErr = desiredHeading - this.heading;
    while (angleErr > Math.PI) angleErr -= Math.PI * 2;
    while (angleErr < -Math.PI) angleErr += Math.PI * 2;

    const steer = THREE.MathUtils.clamp(angleErr * 2.8, -1, 1);

    let maxCurv = 0;
    const scanStart = Math.round(8 / segLen);
    const scanEnd = Math.round((25 + this.speedMs * 1.45) / segLen);
    for (let k = scanStart; k <= scanEnd; k += 2) {
      const c = Math.abs(samples[(this.nearestIdx + k) % n].curvature);
      if (c > maxCurv) maxCurv = c;
    }

    const safeSpeedMs = maxCurv > 0.0025 ? Math.min(94, Math.sqrt(26.5 / maxCurv)) : 95;
    const diff = safeSpeedMs - this.speedMs;

    let throttle = 1;
    let brake = 0;
    if (diff < -4.5) {
      throttle = 0;
      brake = THREE.MathUtils.clamp((-diff - 4.5) / 14, 0.25, 1);
    } else if (diff < 1.5) {
      throttle = 0.45;
    }

    return { throttle, brake, steer };
  }

  private updateTimingAndGhost(dt: number, t: number): void {
    const dtMs = dt * 1000;
    if (!this.raceFinished) {
      this.totalRaceMs += dtMs;
    }
    if (!this.isOutLap && !this.raceFinished) {
      this.currentLapMs += dtMs;
    }

    const completedLaps = this.isOutLap ? 0 : Math.max(0, this.lapNumber - 1);
    this.totalDistanceMeters =
      (completedLaps + (this.isOutLap ? (t > 0.85 ? t - 1 : t) : t)) * this.track!.totalLength;

    // Sector 1
    if (!this.isOutLap && !this.sectorRecorded[0] && this.lastT < 0.3333 && t >= 0.3333) {
      const s1 = this.currentLapMs - this.sectorStartMs;
      this.sectorStartMs = this.currentLapMs;
      this.sectorRecorded[0] = true;
      this.sectors[0] = this.evaluateSector(0, s1);
    }

    // Sector 2
    if (!this.isOutLap && !this.sectorRecorded[1] && this.lastT < 0.6667 && t >= 0.6667) {
      const s2 = this.currentLapMs - this.sectorStartMs;
      this.sectorStartMs = this.currentLapMs;
      this.sectorRecorded[1] = true;
      this.sectors[1] = this.evaluateSector(1, s2);
    }

    // Start/Finish crossing
    if (this.lastT > 0.85 && t < 0.15) {
      if (this.isOutLap) {
        this.isOutLap = false;
        this.lapNumber = 1;
        this.currentLapMs = 0;
        this.lapInvalid = false;
        this.sectorStartMs = 0;
        this.sectorRecorded = [false, false, false];
        this.usedAutopilotThisLap = this.autopilot;
        this.currentGhostRecording = [];
        this.ghostRecordTimer = 0;
      } else if (this.currentLapMs > 12000) {
        const s3 = this.currentLapMs - this.sectorStartMs;
        this.sectors[2] = this.evaluateSector(2, s3);

        const finishedLapMs = this.currentLapMs;
        this.lastLapMs = finishedLapMs;

        if (!this.usedAutopilotThisLap && !this.lapInvalid && this.track) {
          let recordDirty = false;
          const nextBestSectors: [number | null, number | null, number | null] = [
            ...this.lapRecord.bestSectorsMs,
          ] as [number | null, number | null, number | null];

          for (let i = 0; i < 3; i++) {
            const st = this.sectors[i].timeMs;
            if (st !== null && (nextBestSectors[i] === null || st < nextBestSectors[i]!)) {
              nextBestSectors[i] = st;
              recordDirty = true;
            }
          }

          if (this.lapRecord.bestLapMs === null || finishedLapMs < this.lapRecord.bestLapMs) {
            this.lapRecord = {
              bestLapMs: finishedLapMs,
              bestSectorsMs: nextBestSectors,
              ghostFrames: [...this.currentGhostRecording],
            };
            recordDirty = true;
          } else if (recordDirty) {
            this.lapRecord = {
              ...this.lapRecord,
              bestSectorsMs: nextBestSectors,
            };
          }

          if (recordDirty) {
            saveLapRecord(this.track.circuit.id, this.lapRecord);
          }
        }

        // Check if Grand Prix / Qualifying finished
        if (this.raceMode === 'grandprix' && this.lapNumber >= this.totalLaps && !this.raceFinished) {
          this.raceFinished = true;
          this.raceFinishTimeMs = this.totalRaceMs;
        } else if (this.raceMode === 'qualifying' && this.lapNumber >= 1 && !this.raceFinished) {
          this.raceFinished = true;
          this.raceFinishTimeMs = finishedLapMs;
        } else {
          this.lapNumber++;
          this.currentLapMs = 0;
          this.lapInvalid = false;
          this.sectorStartMs = 0;
          this.sectorRecorded = [false, false, false];
          this.usedAutopilotThisLap = this.autopilot;
          this.currentGhostRecording = [];
          this.ghostRecordTimer = 0;
        }
      }
    }

    this.lastT = t;

    if (!this.isOutLap && !this.usedAutopilotThisLap && !this.raceFinished) {
      this.ghostRecordTimer += dt;
      if (this.ghostRecordTimer >= 0.04) {
        this.ghostRecordTimer -= 0.04;
        this.currentGhostRecording.push({
          t: this.currentLapMs / 1000,
          x: this.position.x,
          y: this.position.y,
          z: this.position.z,
          qx: this.quaternion.x,
          qy: this.quaternion.y,
          qz: this.quaternion.z,
          qw: this.quaternion.w,
          wheelSpin: this.wheelSpinAngle,
          steerAngle: this.steerAngle,
        });
      }
    }

    this.updateGhostPlayback();
  }

  private evaluateSector(idx: 0 | 1 | 2, sectorMs: number): SectorState {
    const prevBest = this.lapRecord.bestSectorsMs[idx];
    let delta: SectorDeltaColor = 'green';
    if (prevBest === null || sectorMs <= prevBest) {
      delta = 'purple';
    } else if (sectorMs <= prevBest * 1.03) {
      delta = 'green';
    } else {
      delta = 'yellow';
    }
    return { timeMs: sectorMs, delta };
  }

  private updateGhostPlayback(): void {
    const frames = this.lapRecord.ghostFrames;
    if (!this.ghostEnabled || this.isOutLap || !frames || frames.length < 2) {
      this.ghostVisible = false;
      this.ghostProgressT = null;
      return;
    }

    const elapsedSec = this.currentLapMs / 1000;
    if (elapsedSec > frames[frames.length - 1].t) {
      this.ghostVisible = false;
      this.ghostProgressT = null;
      return;
    }

    this.ghostVisible = true;
    let lo = 0;
    let hi = frames.length - 1;
    while (lo + 1 < hi) {
      const mid = (lo + hi) >> 1;
      if (frames[mid].t <= elapsedSec) lo = mid;
      else hi = mid;
    }

    const a = frames[lo];
    const b = frames[hi];
    const span = Math.max(0.0001, b.t - a.t);
    const alpha = THREE.MathUtils.clamp((elapsedSec - a.t) / span, 0, 1);

    this.ghostPosition.set(
      THREE.MathUtils.lerp(a.x, b.x, alpha),
      THREE.MathUtils.lerp(a.y, b.y, alpha),
      THREE.MathUtils.lerp(a.z, b.z, alpha)
    );
    _targetQuat.set(a.qx, a.qy, a.qz, a.qw);
    this.ghostQuaternion.set(b.qx, b.qy, b.qz, b.qw);
    _targetQuat.slerp(this.ghostQuaternion, alpha);
    this.ghostQuaternion.copy(_targetQuat);
    this.ghostWheelSpin = THREE.MathUtils.lerp(a.wheelSpin, b.wheelSpin, alpha);
    this.ghostSteerAngle = THREE.MathUtils.lerp(a.steerAngle, b.steerAngle, alpha);

    if (this.lapRecord.bestLapMs) {
      this.ghostProgressT = THREE.MathUtils.clamp(this.currentLapMs / this.lapRecord.bestLapMs, 0, 1);
    }
  }
}
