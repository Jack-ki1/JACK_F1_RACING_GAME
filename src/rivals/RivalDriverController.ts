import { DriverControlCommand, VehicleAuthoritativeState } from '../domain/vehicleState';
import { getEraRuleset } from '../domain/rulesets';
import { interpolateTrackSample, TRACK_HALF_WIDTH_M } from '../track/TrackAssetSchema';
import {
  RaceFlagState,
  RivalDifficulty,
  TrackData,
  WeatherMode,
} from '../types/racing';
import { getDifficultyProfile } from './DifficultyProfiles';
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

function deterministicUnitNoise(step: number, salt: number): number {
  const x = Math.sin((step + 1) * 12.9898 + salt * 78.233) * 43758.5453;
  return x - Math.floor(x);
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

  if (stepIndex - memory.lastDecisionStep < Math.max(1, Math.floor(profile.reactionDelaySteps * 0.5))) {
    return memory.cachedCmd;
  }
  memory.lastDecisionStep = stepIndex;

  // Deterministic rare human-like mistake window (tiny late brake / wide run)
  if (memory.mistakeTimerSec > 0) {
    memory.mistakeTimerSec = Math.max(0, memory.mistakeTimerSec - dt);
  } else if (memory.mistakeCooldownSec > 0) {
    memory.mistakeCooldownSec = Math.max(0, memory.mistakeCooldownSec - dt);
  } else {
    const roll = deterministicUnitNoise(stepIndex, ego.name.length * 17);
    if (roll < profile.mistakeProbabilityPerSec * 0.15) {
      memory.mistakeTimerSec = 0.45;
      memory.mistakeCooldownSec = 14;
    }
  }

  const wetGripFactor =
    weather === 'HeavyRain'
      ? 0.78
      : weather === 'Wet' || weather === 'Rain'
        ? 0.85
        : weather === 'Drizzle' || weather === 'PostRain'
          ? 0.91
          : weather === 'Overcast'
            ? 0.96
            : 1.0;
  const paceScale = profile.targetPaceScale * agentPaceOffset;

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
  });

  const racecraft = evaluateRacecraft({
    ego,
    neighbors: allCars,
    trackLength: track.totalLength,
    flagState,
    totalLaps,
    aggression: 1.0,
    riskTolerance: profile.riskTolerance,
    isRecovering: line.isRecovering,
  });

  const legalLimit = TRACK_HALF_WIDTH_M - 0.9;
  const finalTargetLat = Math.max(
    -legalLimit,
    Math.min(legalLimit, line.targetLateralM + racecraft.lateralShiftM)
  );

  // Lookahead aim point at +16m..+36m ahead scaled by speed
  const lookAheadM = 16 + Math.min(20, Math.abs(ego.forwardSpeedMs) * 0.24);
  interpolateTrackSample(track, ego.s + lookAheadM, _p, _t, _r);
  const aimX = _p.x + _r.x * finalTargetLat;
  const aimZ = _p.z + _r.z * finalTargetLat;

  const desiredHeading = Math.atan2(aimX - ego.x, aimZ - ego.z);
  const headingErr = normalizeAngle(desiredHeading - ego.heading);
  const steer = Math.max(-1, Math.min(1, headingErr * 2.55));

  const targetSpeedMs =
    line.targetSpeedMs * racecraft.speedCapMult * (memory.mistakeTimerSec > 0 ? 1.09 : 1.0);
  const speedErr = targetSpeedMs - ego.forwardSpeedMs;

  let throttle = 1.0;
  let brake = 0.0;
  if (speedErr < -2.4) {
    throttle = 0.0;
    brake = Math.min(1.0, (-speedErr - 2.0) / 14.0);
  } else if (speedErr < 1.8) {
    throttle = Math.max(0.25, Math.min(0.85, 0.45 + speedErr * 0.14));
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
