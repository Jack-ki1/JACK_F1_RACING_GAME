import { AiTuningCapabilities } from '../../types/racing';

/**
 * Deterministic Heuristic Driver Policy
 * Transparent multi-horizon curvature lookahead, out-in-out apex synthesis,
 * braking envelope estimation, and radar-guided collision avoidance.
 */

export interface DriverObservationState {
  speedNorm: number; // speedMs / 95
  lateralNorm: number; // lateralOffset / 7.0 (-1..+1)
  headingErrRad: number; // angle difference to track tangent (-pi..pi)
  curv15: number;
  curv35: number;
  curv65: number;
  curv110: number;
  curv160: number;
  grade: number;
  tireWearNorm: number; // 0..1
  ersNorm: number; // 0..1
  frontGapNorm: number; // min(1, gapM / 50)
  frontRelLatNorm: number;
  frontClosingNorm: number;
  rearGapNorm: number;
  leftClearNorm: number;
  rightClearNorm: number;
  drsAvailable: number;
}

export interface HeuristicPolicyAction {
  targetLateralM: number;
  steerCmd: number;
  throttle: number;
  brake: number;
  ersDeploy: boolean;
}

const DEFAULT_TUNING: AiTuningCapabilities = {
  aggression: 1.0,
  brakingPrecision: 1.0,
  apexAdherence: 1.0,
  tireConservation: 1.0,
  ersStrategy: 1.0,
  neuralPaceScale: 1.0,
};

export function evaluateHeuristicDriverPolicy(
  s: DriverObservationState,
  outTarget: HeuristicPolicyAction,
  tuning: AiTuningCapabilities = DEFAULT_TUNING
): HeuristicPolicyAction {
  const cornerCurv = Math.abs(s.curv35) > Math.abs(s.curv65) ? s.curv35 : s.curv65;
  const entryCurv = s.curv110;

  let idealLat = 0;
  if (Math.abs(cornerCurv) > 0.003) {
    idealLat = -Math.sign(cornerCurv) * Math.min(4.35, Math.abs(cornerCurv) * 280 * tuning.apexAdherence);
  } else if (Math.abs(entryCurv) > 0.004) {
    idealLat = Math.sign(entryCurv) * Math.min(4.0, Math.abs(entryCurv) * 240 * tuning.apexAdherence);
  }

  let racecraftShift = 0;
  const attackGapThreshold = Math.min(0.7, 0.42 * tuning.aggression);
  if (s.frontGapNorm < attackGapThreshold && s.frontClosingNorm > -0.15) {
    const preferRight = s.frontRelLatNorm <= 0 && s.rightClearNorm > 0.35;
    const preferLeft = s.frontRelLatNorm > 0 && s.leftClearNorm > 0.35;
    const passSwing = 2.8 + 0.5 * tuning.aggression;
    if (preferRight) {
      racecraftShift = passSwing;
    } else if (preferLeft) {
      racecraftShift = -passSwing;
    } else {
      racecraftShift = s.rightClearNorm >= s.leftClearNorm ? passSwing * 0.9 : -passSwing * 0.9;
    }
  } else if (s.rearGapNorm < 0.38 * tuning.aggression && Math.abs(entryCurv) > 0.003) {
    racecraftShift = -Math.sign(entryCurv) * 2.4 * Math.min(1.25, tuning.aggression);
  }

  let targetLat = idealLat * 0.85 + racecraftShift;
  if (s.leftClearNorm < 0.25 && targetLat < s.lateralNorm * 7.0) {
    targetLat = s.lateralNorm * 7.0 + 1.2;
  }
  if (s.rightClearNorm < 0.25 && targetLat > s.lateralNorm * 7.0) {
    targetLat = s.lateralNorm * 7.0 - 1.2;
  }
  targetLat = Math.max(-5.1, Math.min(5.1, targetLat));

  const peakLookCurv = Math.max(
    Math.abs(s.curv15),
    Math.abs(s.curv35),
    Math.abs(s.curv65),
    Math.abs(s.curv110) * 0.92,
    Math.abs(s.curv160) * 0.78
  );
  const wearScale = 0.9 + 0.1 * s.tireWearNorm;
  const conserveTrim =
    tuning.tireConservation > 1.0
      ? 1.0 - (tuning.tireConservation - 1.0) * (1.0 - s.tireWearNorm * 0.65) * 0.14
      : 1.0 + (1.0 - tuning.tireConservation) * 0.04;
  const cornerGripScale = (0.94 + 0.08 * tuning.brakingPrecision) * tuning.neuralPaceScale * conserveTrim;
  const maxCornerSpeedNorm =
    peakLookCurv > 0.0024
      ? Math.min(1.02, (Math.sqrt(26.5 / peakLookCurv) / 95) * wearScale * cornerGripScale)
      : 1.0 * tuning.neuralPaceScale;

  const speedMargin = maxCornerSpeedNorm - s.speedNorm;
  let throttle = 1.0;
  let brake = 0.0;
  if (speedMargin < -0.04) {
    throttle = 0.0;
    brake = Math.max(0.2, Math.min(1.0, (-speedMargin - 0.04) * (4.8 + 0.6 * tuning.brakingPrecision)));
  } else if (speedMargin < 0.03) {
    throttle = 0.45;
  }

  if (s.frontGapNorm < 0.14 && Math.abs(s.frontRelLatNorm) < 0.28) {
    throttle = Math.min(throttle, 0.35);
    brake = Math.max(brake, 0.35);
  }

  const steerCmd = Math.max(-1, Math.min(1, s.headingErrRad * 2.75));
  const ersMinReserve = Math.max(0.06, 0.28 - tuning.ersStrategy * 0.14);
  const ersDeploy =
    throttle > 0.85 &&
    s.ersNorm > ersMinReserve &&
    Math.abs(s.curv35) < 0.0022 &&
    (s.frontGapNorm < 0.45 * tuning.ersStrategy ||
      s.drsAvailable > 0.5 ||
      tuning.ersStrategy > 1.15);

  outTarget.targetLateralM = targetLat;
  outTarget.steerCmd = steerCmd;
  outTarget.throttle = throttle;
  outTarget.brake = brake;
  outTarget.ersDeploy = ersDeploy;
  return outTarget;
}
