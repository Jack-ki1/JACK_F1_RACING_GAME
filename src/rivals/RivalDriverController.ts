import { DriverControlCommand, VehicleAuthoritativeState } from '../domain/vehicleState';
import { getEraRuleset } from '../domain/rulesets';
import { resolveWeatherProfile } from '../domain/weather';
import { hashDeterministicFloat } from '../simulation/Rng';
import { resolvePitCorridorEnvelope } from '../simulation/WheelContact';
import { interpolateTrackSample, TRACK_HALF_WIDTH_M } from '../track/TrackAssetSchema';
import {
  RaceFlagState,
  RivalDifficulty,
  TrackData,
  WeatherMode,
} from '../types/racing';
import { getDifficultyProfile } from './DifficultyProfiles';
import { evaluatePitStrategy, RivalDriverTraits } from './PitStrategyPlanner';
import { planRacingLine } from './RacingLinePlanner';
import { evaluateRacecraft } from './RacecraftPlanner';

const _p = { x: 0, y: 0, z: 0 };
const _t = { x: 0, y: 0, z: 1 };
const _r = { x: 1, y: 0, z: 0 };

function normalizeAngle(rad: number): number {
  let a = rad;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

export interface RivalControllerMemory {
  mistakeTimerSec: number;
  mistakeCooldownSec: number;
  lastDecisionStep: number;
  cachedCmd: DriverControlCommand;
}

export function createRivalControllerMemory(): RivalControllerMemory {
  return {
    mistakeTimerSec: 0,
    mistakeCooldownSec: 6,
    lastDecisionStep: -100,
    cachedCmd: {
      steer: 0,
      throttle: 0,
      brake: 0,
      handbrake: false,
      ersDeploy: false,
      drsRequest: false,
      pitRequest: false,
    },
  };
}

/**
 * Produces strictly control inputs (steer, throttle, brake, ERS, DRS, pit) for the shared
 * VehicleModel solver. Never moves cars or edits spline progress directly.
 */
export function computeRivalDriverCommand(params: {
  ego: VehicleAuthoritativeState;
  allCars: readonly VehicleAuthoritativeState[];
  memory: RivalControllerMemory;
  track: TrackData;
  difficulty: RivalDifficulty;
  weather: WeatherMode;
  flagState: RaceFlagState;
  raceStarted: boolean;
  totalLaps: number;
  stepIndex: number;
  agentPaceOffset: number; // small per-driver skill variance 0.92..1.02
  dt: number;
  traits?: RivalDriverTraits;
  seed?: number;
}): DriverControlCommand {
  const {
    ego,
    allCars,
    memory,
    track,
    difficulty,
    weather,
    flagState,
    raceStarted,
    totalLaps,
    stepIndex,
    agentPaceOffset,
    dt,
    traits,
    seed = 2026,
  } = params;

  if (!raceStarted) {
    memory.cachedCmd.steer = 0;
    memory.cachedCmd.throttle = 0;
    memory.cachedCmd.brake = 0.2;
    memory.cachedCmd.ersDeploy = false;
    memory.cachedCmd.drsRequest = false;
    memory.cachedCmd.pitRequest = false;
    return memory.cachedCmd;
  }

  const profile = getDifficultyProfile(difficulty);
  const aggression = traits?.aggression ?? 0.65;
  const wetSkill = traits?.wetSkill ?? 0.6;
  const consistency = traits?.consistency ?? 0.7;
  const teamDelta = traits?.teamPaceDelta ?? 0;

  // Estimate closest pressure car within ~1 second longitudinal gap
  let closestGapSec = Infinity;
  const refSpeed = Math.max(20, Math.abs(ego.forwardSpeedMs));
  for (let i = 0; i < allCars.length; i++) {
    const other = allCars[i];
    if (other.id === ego.id || other.pitting || other.finished) continue;
    let ds = Math.abs(other.s - ego.s);
    if (ds > track.totalLength * 0.5) ds = track.totalLength - ds;
    const gapS = ds / refSpeed;
    if (gapS < closestGapSec) closestGapSec = gapS;
  }
  const underPressure = closestGapSec < 1.0 ? 1.85 : 1.0;

  if (stepIndex - memory.lastDecisionStep < Math.max(1, Math.floor(profile.reactionDelaySteps * 0.5))) {
    return memory.cachedCmd;
  }
  memory.lastDecisionStep = stepIndex;

  // Seeded deterministic mistake probability scaled by consistency + battle pressure
  if (memory.mistakeTimerSec > 0) {
    memory.mistakeTimerSec = Math.max(0, memory.mistakeTimerSec - dt);
  } else if (memory.mistakeCooldownSec > 0) {
    memory.mistakeCooldownSec = Math.max(0, memory.mistakeCooldownSec - dt);
  } else {
    const roll = hashDeterministicFloat(seed + stepIndex * 31 + ego.name.length * 17);
    const mistakeProb =
      profile.mistakeProbabilityPerSec * 0.15 * (1.45 - consistency * 0.85) * underPressure;
    if (roll < mistakeProb) {
      memory.mistakeTimerSec = 0.45;
      memory.mistakeCooldownSec = 14;
    }
  }

  const baseWetGrip =
    weather === 'HeavyRain'
      ? 0.78
      : weather === 'Wet' || weather === 'Rain'
        ? 0.85
        : weather === 'Drizzle' || weather === 'PostRain'
          ? 0.91
          : weather === 'Overcast'
            ? 0.96
            : 1.0;
  const wetGripFactor =
    baseWetGrip < 1.0 ? Math.min(1.0, baseWetGrip + (wetSkill - 0.5) * 0.05) : 1.0;
  const paceScale = profile.targetPaceScale * agentPaceOffset * (1 + teamDelta);

  const line = planRacingLine({
    track,
    s: ego.s,
    lateralOffsetM: ego.lateralOffsetM,
    forwardSpeedMs: ego.forwardSpeedMs,
    tireWear: ego.tireWear,
    wetGripFactor,
    paceScale,
    brakingSafetyMargin: profile.brakingSafetyMargin,
    apexAdherence: 1.0,
    eraId: ego.eraId,
  });

  const wp = resolveWeatherProfile(weather);
  const pitDecision = traits
    ? evaluatePitStrategy({
        currentLap: ego.lapNumber,
        totalLaps,
        tireWear: ego.tireWear,
        currentCompound: ego.tireCompound,
        pitStopCount: ego.pitStopCount,
        weather,
        trackTempC: wp.ambientTempC + (wp.isWet ? 1 : 9),
        damagePuncture: ego.damage.punctureActive,
        gapAheadSec: closestGapSec,
        traits,
        seed,
        hasMandatoryStop: getEraRuleset(ego.eraId).hasDrsZones,
      })
    : undefined;

  const racecraft = evaluateRacecraft({
    ego,
    neighbors: allCars,
    trackLength: track.totalLength,
    flagState,
    totalLaps,
    aggression: 0.65 + aggression * 0.65,
    riskTolerance: Math.max(0.2, Math.min(1.0, profile.riskTolerance * (0.75 + aggression * 0.4))),
    isRecovering: line.isRecovering,
    strategyShouldPit: pitDecision?.shouldPitNow,
  });

  const pitEnv =
    racecraft.shouldPit && track.design
      ? resolvePitCorridorEnvelope(track.design, ego.s, track.totalLength, ego.lateralOffsetM)
      : null;

  let finalTargetLat: number;
  if (pitEnv && pitEnv.inPitWindow) {
    finalTargetLat = pitEnv.pitCenterLatM;
  } else {
    const legalLimit = TRACK_HALF_WIDTH_M - 0.9;
    finalTargetLat = Math.max(
      -legalLimit,
      Math.min(legalLimit, line.targetLateralM + racecraft.lateralShiftM)
    );
  }

  // Lookahead aim point at +16m..+36m ahead scaled by speed
  const lookAheadM = 16 + Math.min(20, Math.abs(ego.forwardSpeedMs) * 0.24);
  interpolateTrackSample(track, ego.s + lookAheadM, _p, _t, _r);
  const aimX = _p.x + _r.x * finalTargetLat;
  const aimZ = _p.z + _r.z * finalTargetLat;

  const desiredHeading = Math.atan2(aimX - ego.x, aimZ - ego.z);
  const headingErr = normalizeAngle(desiredHeading - ego.heading);
  const targetSteer = Math.max(-1, Math.min(1, headingErr * 2.55));
  const decisionSpanSec = Math.max(dt, dt * Math.max(1, Math.floor(profile.reactionDelaySteps * 0.5)));
  const steerBlend = Math.min(1, decisionSpanSec * 14);
  const steer = memory.cachedCmd.steer + (targetSteer - memory.cachedCmd.steer) * steerBlend;

  // Under Safety Car, tighten trailing pack gradually while capping front speed to ~40 m/s
  let flagPaceCapMs = Infinity;
  if (flagState === 'SC') {
    let leaderDist = ego.totalDistance;
    for (let i = 0; i < allCars.length; i++) {
      if (!allCars[i].pitting && allCars[i].totalDistance > leaderDist) {
        leaderDist = allCars[i].totalDistance;
      }
    }
    const gapToLeaderM = Math.max(0, leaderDist - ego.totalDistance);
    flagPaceCapMs = gapToLeaderM > 140 ? 54 : 39.5;
  }

  const rawTargetSpeedMs =
    line.targetSpeedMs * racecraft.speedCapMult * (memory.mistakeTimerSec > 0 ? 1.09 : 1.0);
  const targetSpeedMs = Math.min(rawTargetSpeedMs, flagPaceCapMs);
  const speedErr = targetSpeedMs - ego.forwardSpeedMs;

  const throttleCap = Math.max(0.75, Math.min(1.0, 0.74 + paceScale * 0.255));
  let throttle = throttleCap;
  let brake = 0.0;
  if (speedErr < -2.4) {
    throttle = 0.0;
    brake = Math.min(1.0, (-speedErr - 2.0) / 14.0);
  } else if (speedErr < 1.8) {
    throttle = Math.max(0.25, Math.min(throttleCap * 0.85, 0.45 + speedErr * 0.14));
  }

  const rules = getEraRuleset(ego.eraId);
  const ersDeploy =
    (rules.hasHybridErs || rules.hasKersOnly) &&
    throttle > 0.85 &&
    ego.ersEnergy > 18 &&
    Math.abs(line.apexCurvature) < 0.0022 &&
    racecraft.riskState === 'attack';

  const drsRequest = rules.hasDrsZones && ego.drsAvailable && throttle > 0.7 && brake < 0.05;

  memory.cachedCmd.steer = steer;
  memory.cachedCmd.throttle = throttle;
  memory.cachedCmd.brake = brake;
  memory.cachedCmd.handbrake = false;
  memory.cachedCmd.ersDeploy = ersDeploy;
  memory.cachedCmd.drsRequest = drsRequest;
  memory.cachedCmd.pitRequest = racecraft.shouldPit;

  return memory.cachedCmd;
}
