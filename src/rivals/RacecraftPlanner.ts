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

const CANDIDATE_SHIFTS = [-4.4, -2.2, 0, 2.2, 4.4] as const;

/**
 * Evaluates spatial racecraft using deterministic multi-candidate lane sampling:
 * overlap car-width clearance, time-to-collision horizon, slipstream tow utility,
 * defensive inside line, yellow/SC/blue flag compliance, and pit strategy.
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
  strategyShouldPit?: boolean;
}): RacecraftDecision {
  const {
    ego,
    neighbors,
    trackLength,
    flagState,
    totalLaps,
    aggression,
    riskTolerance,
    isRecovering,
    strategyShouldPit,
  } = params;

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

    if (Math.abs(ds) < 6.4) {
      if (dLat < -0.55 && dLat > -5.2) sideBySideLeft = true;
      if (dLat > 0.55 && dLat < 5.2) sideBySideRight = true;
    }

    if (ds > 0 && ds < nearestAheadDist) {
      nearestAheadDist = ds;
      nearestAhead = other;
    } else if (ds < 0 && -ds < nearestBehindDist) {
      nearestBehindDist = -ds;
      nearestBehind = other;
    }
  }

  // Pit stop decision from PitStrategyPlanner or fallback wear/puncture heuristic
  const shouldPit =
    !ego.pitting &&
    ego.lapNumber < totalLaps &&
    (strategyShouldPit !== undefined
      ? strategyShouldPit
      : ego.damage.punctureActive || (ego.tireWear < 0.28 && ego.pitStopCount === 0));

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

  // Blue flag: if lapped car behind is faster and within 22m
  const yieldBlueFlag =
    nearestBehind !== null &&
    nearestBehindDist < 22 &&
    nearestBehind.totalDistance > ego.totalDistance + trackLength * 0.75;

  if (yieldBlueFlag) {
    const moveSide = ego.lateralOffsetM >= 0 ? 2.8 : -2.8;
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

  const legalBound = TRACK_HALF_WIDTH_M - 1.15;
  const attackRangeM = 28 * Math.max(0.55, aggression * (0.7 + 0.55 * riskTolerance));
  const closingAhead = nearestAhead ? ego.forwardSpeedMs - nearestAhead.forwardSpeedMs : 0;
  const minClosingToAttack = aggression > 0.72 ? -3.6 : aggression < 0.4 ? 1.8 : -2.2;
  const wantAttack =
    nearestAhead !== null &&
    nearestAheadDist < attackRangeM &&
    (closingAhead > minClosingToAttack || ego.drsOpen);
  const wantDefend =
    !wantAttack && nearestBehind !== null && nearestBehindDist < 16 && riskTolerance > 0.45;

  let bestShift = 0;
  let bestCost = Infinity;
  let bestLaneSpeedCap = 1.0;

  for (let c = 0; c < CANDIDATE_SHIFTS.length; c++) {
    const shift = CANDIDATE_SHIFTS[c];
    if (Math.abs(shift) > legalBound) continue;

    let cost = Math.abs(shift) * 0.42 + Math.abs(shift - ego.lateralOffsetM) * 0.14;
    let laneCap = 1.0;

    if (Math.abs(shift) > legalBound - 0.6) {
      cost += 2.2;
    }

    for (let i = 0; i < neighbors.length; i++) {
      const other = neighbors[i];
      if (other.id === ego.id || other.pitting || other.finished) continue;
      if (Math.abs(ego.y - other.y) > 2.4) continue;

      let ds = other.s - ego.s;
      if (ds < -trackLength * 0.5) ds += trackLength;
      if (ds > trackLength * 0.5) ds -= trackLength;
      if (ds < -14 || ds > 38) continue;

      const dLat = Math.abs(shift - other.lateralOffsetM);

      if (Math.abs(ds) < 6.4) {
        if (dLat < 2.25) {
          cost += 120 * (1 - dLat / 2.25);
          laneCap = Math.min(laneCap, 0.92);
        }
      } else if (ds > 0) {
        const closing = ego.forwardSpeedMs - other.forwardSpeedMs;
        const ttc = closing > 0.5 ? ds / closing : 99;
        const latProximity = Math.max(0, 1 - dLat / 2.65);

        if (ds < 7.2 && dLat < 2.15) {
          cost += 85 * latProximity;
          laneCap = Math.min(laneCap, 0.76);
        } else if (ds < 26 && latProximity > 0) {
          if (ttc < 1.6 || wantAttack) {
            cost += (36 / Math.max(6, ds)) * latProximity * (ttc < 1.4 ? 12 : 4.5);
            if (ds < 12 && dLat < 1.8) {
              laneCap = Math.min(laneCap, 0.9);
            }
          } else if (ds >= 10 && ds <= 24) {
            cost -= 1.4 * latProximity;
          }
        }
      }
    }

    if (wantDefend && nearestBehind) {
      const defTarget = nearestBehind.lateralOffsetM >= 0 ? 1.8 : -1.8;
      cost += Math.abs(shift - defTarget) * 0.55;
    }

    if (cost < bestCost) {
      bestCost = cost;
      bestShift = shift;
      bestLaneSpeedCap = laneCap;
    }
  }

  if (sideBySideLeft && !sideBySideRight && bestShift < 1.2) {
    return {
      lateralShiftM: 2.0,
      speedCapMult: Math.min(bestLaneSpeedCap, 0.98),
      riskState: 'defend',
      reason: 'Leaving car width on left',
      shouldPit: false,
      yieldBlueFlag: false,
    };
  }
  if (sideBySideRight && !sideBySideLeft && bestShift > -1.2) {
    return {
      lateralShiftM: -2.0,
      speedCapMult: Math.min(bestLaneSpeedCap, 0.98),
      riskState: 'defend',
      reason: 'Leaving car width on right',
      shouldPit: false,
      yieldBlueFlag: false,
    };
  }

  if (bestLaneSpeedCap < 0.85 && nearestAhead) {
    return {
      lateralShiftM: bestShift,
      speedCapMult: bestLaneSpeedCap,
      riskState: 'caution',
      reason: `Checking behind ${nearestAhead.name}`,
      shouldPit: false,
      yieldBlueFlag: false,
    };
  }

  if (wantAttack && nearestAhead) {
    return {
      lateralShiftM: bestShift,
      speedCapMult: Math.min(1.03, Math.max(0.96, bestLaneSpeedCap * 1.03)),
      riskState: 'attack',
      reason: `Attacking ${nearestAhead.name}`,
      shouldPit: false,
      yieldBlueFlag: false,
    };
  }

  if (wantDefend && nearestBehind) {
    return {
      lateralShiftM: bestShift,
      speedCapMult: 1.0,
      riskState: 'defend',
      reason: `Defending inside against ${nearestBehind.name}`,
      shouldPit: false,
      yieldBlueFlag: false,
    };
  }

  return {
    lateralShiftM: bestShift,
    speedCapMult: bestLaneSpeedCap,
    riskState: 'clear',
    reason: 'Clean track',
    shouldPit: false,
    yieldBlueFlag: false,
  };
}
