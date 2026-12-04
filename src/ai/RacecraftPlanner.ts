import { VehicleAuthoritativeState } from '../domain/vehicleState';
import { TRACK_HALF_WIDTH_M } from '../track/TrackAssetSchema';
import { RaceFlagState } from '../types/racing';

export interface RacecraftDecision {
  lateralShiftM: number;
  speedCapMult: number;
  riskState: 'clear' | 'attack' | 'defend' | 'caution' | 'recover';
  reason: string;
  shouldPit: boolean;
  yieldBlueFlag: boolean;
}

/**
 * Evaluates spatial racecraft: overlap ownership, defensive line, switchbacks,
 * side-by-side car-width clearance, yellow/SC/blue flag compliance, and pit strategy.
 */
export function evaluateRacecraft(params: {
  ego: VehicleAuthoritativeState;
  neighbors: readonly VehicleAuthoritativeState[];
  trackLength: number;
  flagState: RaceFlagState;
  totalLaps: number;
  aggression: number;
  riskTolerance: number;
  isRecovering: boolean;
}): RacecraftDecision {
  const { ego, neighbors, trackLength, flagState, totalLaps, aggression, riskTolerance, isRecovering } =
    params;

  if (isRecovering) {
    return {
      lateralShiftM: 0,
      speedCapMult: 0.72,
      riskState: 'recover',
      reason: 'Recovering back onto asphalt',
      shouldPit: false,
      yieldBlueFlag: false,
    };
  }

  let nearestAhead: VehicleAuthoritativeState | null = null;
  let nearestAheadDist = Infinity;
  let nearestBehind: VehicleAuthoritativeState | null = null;
  let nearestBehindDist = Infinity;
  let sideBySideLeft = false;
  let sideBySideRight = false;

  for (let i = 0; i < neighbors.length; i++) {
    const other = neighbors[i];
    if (other.id === ego.id || other.pitting || other.finished) continue;
    if (Math.abs(ego.y - other.y) > 2.4) continue;

    let ds = other.s - ego.s;
    if (ds < -trackLength * 0.5) ds += trackLength;
    if (ds > trackLength * 0.5) ds -= trackLength;

    const dLat = other.lateralOffsetM - ego.lateralOffsetM;

    if (Math.abs(ds) < 6.2) {
      if (dLat < -0.6 && dLat > -4.8) sideBySideLeft = true;
      if (dLat > 0.6 && dLat < 4.8) sideBySideRight = true;
    }

    if (ds > 0 && ds < nearestAheadDist) {
      nearestAheadDist = ds;
      nearestAhead = other;
    } else if (ds < 0 && -ds < nearestBehindDist) {
      nearestBehindDist = -ds;
      nearestBehind = other;
    }
  }

  // Pit stop decision if severe tire wear (< 28%) or puncture and at least 1 lap remains
  const shouldPit =
    !ego.pitting &&
    ego.lapNumber < totalLaps &&
    (ego.damage.punctureActive || (ego.tireWear < 0.28 && ego.pitStopCount === 0));

  if (shouldPit) {
    return {
      lateralShiftM: -TRACK_HALF_WIDTH_M * 0.45,
      speedCapMult: 0.94,
      riskState: 'caution',
      reason: ego.damage.punctureActive ? 'Pitting for puncture repair' : 'Pitting for fresh tires',
      shouldPit: true,
      yieldBlueFlag: false,
    };
  }

  // Blue flag: if lapped car behind is faster and within 18m
  const yieldBlueFlag =
    nearestBehind !== null &&
    nearestBehindDist < 22 &&
    nearestBehind.totalDistance > ego.totalDistance + trackLength * 0.75;

  if (yieldBlueFlag) {
    const moveSide = ego.lateralOffsetM >= 0 ? 2.6 : -2.6;
    return {
      lateralShiftM: moveSide,
      speedCapMult: 0.78,
      riskState: 'caution',
      reason: 'Blue flag: yielding to lead lap car',
      shouldPit: false,
      yieldBlueFlag: true,
    };
  }

  if (flagState === 'YELLOW' || flagState === 'VSC' || flagState === 'SC') {
    return {
      lateralShiftM: 0,
      speedCapMult: flagState === 'SC' ? 0.52 : flagState === 'VSC' ? 0.62 : 0.85,
      riskState: 'caution',
      reason: `${flagState} flag active — holding spacing`,
      shouldPit: false,
      yieldBlueFlag: false,
    };
  }

  // Respect side-by-side car width clearance cleanly
  if (sideBySideLeft && !sideBySideRight) {
    return {
      lateralShiftM: 1.85,
      speedCapMult: 0.98,
      riskState: 'defend',
      reason: 'Leaving car width on left',
      shouldPit: false,
      yieldBlueFlag: false,
    };
  }
  if (sideBySideRight && !sideBySideLeft) {
    return {
      lateralShiftM: -1.85,
      speedCapMult: 0.98,
      riskState: 'defend',
      reason: 'Leaving car width on right',
      shouldPit: false,
      yieldBlueFlag: false,
    };
  }

  // Attack car ahead when closing within attack range
  const attackRangeM = 28 * Math.max(0.7, aggression * (0.65 + 0.45 * riskTolerance));
  if (nearestAhead && nearestAheadDist < attackRangeM) {
    const closing = ego.forwardSpeedMs - nearestAhead.forwardSpeedMs;
    const aligned = Math.abs(nearestAhead.lateralOffsetM - ego.lateralOffsetM) < 2.2;
    if (nearestAheadDist < 6.8 && aligned) {
      return {
        lateralShiftM: nearestAhead.lateralOffsetM >= 0 ? -2.9 : 2.9,
        speedCapMult: 0.76,
        riskState: 'caution',
        reason: `Braking/evading closely behind ${nearestAhead.name}`,
        shouldPit: false,
        yieldBlueFlag: false,
      };
    }
    if (closing > -2.5 || ego.drsOpen) {
      const passRight = nearestAhead.lateralOffsetM <= 0.4;
      return {
        lateralShiftM: passRight ? 3.1 : -3.1,
        speedCapMult: 1.03,
        riskState: 'attack',
        reason: `Overtaking ${nearestAhead.name} (${passRight ? 'right' : 'left'})`,
        shouldPit: false,
        yieldBlueFlag: false,
      };
    }
  }

  // Defend inside line if rival closely attacking from behind
  if (nearestBehind && nearestBehindDist < 16 && riskTolerance > 0.45) {
    return {
      lateralShiftM: nearestBehind.lateralOffsetM >= 0 ? 1.5 : -1.5,
      speedCapMult: 1.0,
      riskState: 'defend',
      reason: `Defending inside against ${nearestBehind.name}`,
      shouldPit: false,
      yieldBlueFlag: false,
    };
  }

  return {
    lateralShiftM: 0,
    speedCapMult: 1.0,
    riskState: 'clear',
    reason: 'Clean track — optimizing apex',
    shouldPit: false,
    yieldBlueFlag: false,
  };
}
