import { TrackData, TrackSample } from '../../types/racing';

/**
 * Pillar 5: Player Skill Modeling, Telemetry Anomaly Coach & Adaptive Shared-Control Co-Pilot
 * Evaluates braking precision, racing-line deviation, throttle smoothness & slip anomalies
 * in real time, dynamically blending corrective inputs only when spin/off-track risk spikes.
 */

export interface DriverCoachSnapshot {
  skillScore: number; // 0..100
  coachTip: string;
  copilotInterventionPct: number; // 0..100
}

export interface SharedControlInput {
  playerThrottle: number;
  playerBrake: number;
  playerSteer: number;
  aiThrottle: number;
  aiBrake: number;
  aiSteer: number;
  speedMs: number;
  slipAmount: number;
  offTrack: boolean;
  latOffsetM: number;
  headingErrRad: number;
}

export interface SharedControlOutput {
  throttle: number;
  brake: number;
  steer: number;
  interventionPct: number;
}

export class DriverCoachSystem {
  private brakingScore = 72;
  private lineScore = 72;
  private throttleScore = 75;
  private consistencyScore = 74;
  private tipCooldown = 0;
  private lastTip = 'Build rhythm through smooth apex braking.';

  public reset(): void {
    this.brakingScore = 72;
    this.lineScore = 72;
    this.throttleScore = 75;
    this.consistencyScore = 74;
    this.tipCooldown = 0;
    this.lastTip = 'Hit clean apexes and unwind steering smoothly.';
  }

  public analyzeTelemetry(
    track: TrackData,
    sampleIdx: number,
    sample: TrackSample,
    speedMs: number,
    latOffsetM: number,
    throttle: number,
    brake: number,
    slipAmount: number,
    offTrack: boolean,
    dt: number
  ): DriverCoachSnapshot {
    this.tipCooldown = Math.max(0, this.tipCooldown - dt);
    if (speedMs < 14) {
      return this.getSnapshot(0);
    }

    const n = track.samples.length;
    const absCurv = Math.abs(sample.curvature);

    // Look ahead ~75m for braking-zone anomaly check
    const segLen = track.totalLength / n;
    const lookIdx = (sampleIdx + Math.round(75 / segLen)) % n;
    const aheadCurv = Math.abs(track.samples[lookIdx].curvature);
    const safeCornerMs = absCurv > 0.0025 ? Math.min(92, Math.sqrt(26.5 / absCurv)) : 95;

    // 1. Optimal lateral apex target check
    const idealLat =
      absCurv > 0.003 ? -Math.sign(sample.curvature) * Math.min(4.2, absCurv * 260) : 0;
    const lineErr = Math.abs(latOffsetM - idealLat);
    const instantLineScore = Math.max(25, Math.min(100, 100 - lineErr * 12 - (offTrack ? 28 : 0)));
    this.lineScore = this.lineScore * (1 - dt * 0.45) + instantLineScore * (dt * 0.45);

    // 2. Braking anomaly check
    const overspeed = speedMs - safeCornerMs;
    const brakingTarget = aheadCurv > 0.0055 && speedMs > 58;
    let instantBrakeScore = 82;
    if (overspeed > 9 && brake < 0.2) {
      instantBrakeScore = 40;
      if (this.tipCooldown <= 0) {
        this.lastTip = `Late braking anomaly (+${Math.round(overspeed * 3.6)} km/h overspeed) — brake earlier.`;
        this.tipCooldown = 3.5;
      }
    } else if (brakingTarget && brake > 0.85 && slipAmount > 0.32) {
      instantBrakeScore = 52;
      if (this.tipCooldown <= 0) {
        this.lastTip = 'Front lockup risk — bleed brake pressure smoothly into turn-in.';
        this.tipCooldown = 3.5;
      }
    } else if (absCurv > 0.004 && lineErr < 1.3 && Math.abs(overspeed) < 5) {
      instantBrakeScore = 96;
      if (this.tipCooldown <= 0) {
        this.lastTip = `Clean apex hit! Carry ${Math.round(speedMs * 3.6)} km/h onto exit.`;
        this.tipCooldown = 4.2;
      }
    }
    this.brakingScore = this.brakingScore * (1 - dt * 0.5) + instantBrakeScore * (dt * 0.5);

    // 3. Throttle traction & slip anomaly check
    const instantThrottle =
      throttle > 0.8 && slipAmount > 0.4
        ? 45
        : offTrack
          ? 50
          : 92;
    if (throttle > 0.82 && slipAmount > 0.45 && this.tipCooldown <= 0) {
      this.lastTip = 'Wheelspin on exit — unwind wheel before 100% throttle.';
      this.tipCooldown = 3.5;
    } else if (lineErr > 2.7 && absCurv > 0.0038 && this.tipCooldown <= 0) {
      const side = latOffsetM > idealLat ? 'inside' : 'tighter';
      this.lastTip = `Apex missed by ${lineErr.toFixed(1)}m — hug ${side} curb for faster exit.`;
      this.tipCooldown = 3.8;
    }
    this.throttleScore = this.throttleScore * (1 - dt * 0.5) + instantThrottle * (dt * 0.5);

    // 4. Consistency score
    const instantConsist = offTrack ? 35 : slipAmount > 0.35 ? 60 : 94;
    this.consistencyScore = this.consistencyScore * (1 - dt * 0.3) + instantConsist * (dt * 0.3);

    return this.getSnapshot(0);
  }

  public getSkillScore(): number {
    return Math.round(
      this.brakingScore * 0.3 +
        this.lineScore * 0.3 +
        this.throttleScore * 0.22 +
        this.consistencyScore * 0.18
    );
  }

  public getSnapshot(interventionPct: number): DriverCoachSnapshot {
    return {
      skillScore: this.getSkillScore(),
      coachTip: this.lastTip,
      copilotInterventionPct: Math.round(interventionPct),
    };
  }

  public computeSharedControlBlend(
    inp: SharedControlInput,
    out: SharedControlOutput
  ): SharedControlOutput {
    const skill = this.getSkillScore();
    // Higher skill -> lower baseline assist ceiling (Rookies get up to 52%, Aces < 12%)
    const skillAllowance = Math.max(0.1, Math.min(0.54, 0.58 - (skill / 100) * 0.48));

    // Risk triggers: snap oversteer slip, wide off-track excursions, or excessive yaw angle
    const slipRisk = Math.max(0, (inp.slipAmount - 0.24) / 0.55);
    const edgeRisk = Math.max(0, (Math.abs(inp.latOffsetM) - 5.9) / 2.2);
    const yawRisk = Math.max(0, (Math.abs(inp.headingErrRad) - 0.32) / 0.7);
    const danger = Math.min(1, Math.max(slipRisk, edgeRisk, yawRisk, inp.offTrack ? 0.65 : 0));

    const blend = Math.min(0.6, danger * skillAllowance);

    if (blend < 0.02 || inp.speedMs < 12) {
      out.throttle = inp.playerThrottle;
      out.brake = inp.playerBrake;
      out.steer = inp.playerSteer;
      out.interventionPct = 0;
      return out;
    }

    out.steer = inp.playerSteer * (1 - blend) + inp.aiSteer * blend;
    // Gently feather excessive spin-inducing throttle or apply safety braking only if danger high
    out.throttle =
      slipRisk > 0.35
        ? inp.playerThrottle * (1 - blend * 0.6) + Math.min(inp.playerThrottle, inp.aiThrottle) * (blend * 0.6)
        : inp.playerThrottle;
    out.brake =
      edgeRisk > 0.55 && inp.speedMs > 50
        ? Math.max(inp.playerBrake, inp.aiBrake * blend)
        : inp.playerBrake;
    out.interventionPct = Math.round(blend * 100);
    return out;
  }
}
