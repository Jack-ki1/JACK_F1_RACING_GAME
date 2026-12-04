import { interpolateTrackSample, TRACK_HALF_WIDTH_M } from '../track/TrackAssetSchema';
import { TrackData } from '../types/racing';

export interface RacingLinePlan {
  targetLateralM: number;
  targetSpeedMs: number;
  brakePointS: number;
  brakePointX: number;
  brakePointZ: number;
  isRecovering: boolean;
  apexCurvature: number;
}

const _p = { x: 0, y: 0, z: 0 };
const _t = { x: 0, y: 0, z: 1 };
const _r = { x: 1, y: 0, z: 0 };

/**
 * Multi-horizon racing-line planner computing braking points, apex lateral offsets,
 * exit widening, legal track-limit bounds, and off-track recovery paths.
 */
export function planRacingLine(params: {
  track: TrackData;
  s: number;
  lateralOffsetM: number;
  forwardSpeedMs: number;
  tireWear: number;
  wetGripFactor: number;
  paceScale: number;
  brakingSafetyMargin: number;
  apexAdherence: number;
}): RacingLinePlan {
  const {
    track,
    s,
    lateralOffsetM,
    tireWear,
    wetGripFactor,
    paceScale,
    brakingSafetyMargin,
    apexAdherence,
  } = params;

  const isRecovering = Math.abs(lateralOffsetM) > TRACK_HALF_WIDTH_M - 0.5;
  if (isRecovering) {
    const safeS = (s + 45) % track.totalLength;
    interpolateTrackSample(track, safeS, _p, _t, _r);
    return {
      targetLateralM: Math.sign(lateralOffsetM) * (TRACK_HALF_WIDTH_M - 2.6),
      targetSpeedMs: 42,
      brakePointS: safeS,
      brakePointX: _p.x,
      brakePointZ: _p.z,
      isRecovering: true,
      apexCurvature: 0,
    };
  }

  // Sample upcoming curvature profile at +22m, +52m, +95m, +145m
  const c22 = interpolateTrackSample(track, s + 22, _p, _t, _r);
  const c52 = interpolateTrackSample(track, s + 52, _p, _t, _r);
  const c95 = interpolateTrackSample(track, s + 95, _p, _t, _r);
  const c145 = interpolateTrackSample(track, s + 145, _p, _t, _r);

  // Determine peak corner ahead for braking target
  let maxCurv = Math.abs(c22);
  let brakeOffsetM = 22;
  if (Math.abs(c52) > maxCurv) {
    maxCurv = Math.abs(c52);
    brakeOffsetM = 52;
  }
  if (Math.abs(c95) * 0.9 > maxCurv) {
    maxCurv = Math.abs(c95) * 0.9;
    brakeOffsetM = 95;
  }
  if (Math.abs(c145) * 0.78 > maxCurv) {
    maxCurv = Math.abs(c145) * 0.78;
    brakeOffsetM = 145;
  }

  const brakePointS = (s + brakeOffsetM) % track.totalLength;
  interpolateTrackSample(track, brakePointS, _p, _t, _r);

  // Out-in-out apex lateral planning inside legal track bounds
  const apexCurv = Math.abs(c22) > Math.abs(c52) ? c22 : c52;
  let idealLat = 0;
  if (Math.abs(apexCurv) > 0.0028) {
    idealLat = -Math.sign(apexCurv) * Math.min(4.8, Math.abs(apexCurv) * 290 * apexAdherence);
  } else if (Math.abs(c95) > 0.0035) {
    // Swing outside prior to corner turn-in
    idealLat = Math.sign(c95) * Math.min(4.4, Math.abs(c95) * 250 * apexAdherence);
  }

  // Clamp strictly inside track white lines with safe margin
  const legalLimit = TRACK_HALF_WIDTH_M - 1.3;
  idealLat = Math.max(-legalLimit, Math.min(legalLimit, idealLat));

  const gripEnvelope = 27.5 * wetGripFactor * (0.88 + 0.12 * tireWear) * paceScale / Math.max(0.85, brakingSafetyMargin);
  const targetSpeedMs =
    maxCurv > 0.0022 ? Math.min(96 * paceScale, Math.sqrt(gripEnvelope / maxCurv)) : 98 * paceScale;

  return {
    targetLateralM: idealLat,
    targetSpeedMs,
    brakePointS,
    brakePointX: _p.x,
    brakePointZ: _p.z,
    isRecovering: false,
    apexCurvature: apexCurv,
  };
}
