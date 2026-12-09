import assert from 'node:assert/strict';
import test from 'node:test';
import { DEFAULT_CAR_SETUP } from '../src/persistence/schema';
import { getDifficultyProfile } from '../src/rivals/DifficultyProfiles';
import {
  computeRivalDriverCommand,
  createRivalControllerMemory,
} from '../src/rivals/RivalDriverController';
import { createVehicleState, stepVehicleDynamics } from '../src/simulation/VehicleModel';
import { RivalDifficulty } from '../src/types/racing';
import { buildCircularTrackData } from './helpers';

function simulateRivalDifficulty(difficulty: RivalDifficulty, steps = 900) {
  const { track, spatialIndex } = buildCircularTrackData(420, 360);
  const rival = createVehicleState({
    id: `rival-${difficulty}`,
    name: difficulty,
    color: '#3b82f6',
    isPlayer: false,
    eraId: '2026',
    compound: 'Soft',
    track,
    startS: 0,
    startLateralOffsetM: 0,
  });
  const mem = createRivalControllerMemory();

  const ctx = {
    track,
    spatialIndex,
    weather: 'Dry' as const,
    setup: { ...DEFAULT_CAR_SETUP },
    stabilityAssist: 'Low' as const,
    trackRubberLevel: 0.3,
    flagState: 'GREEN' as const,
    raceStarted: true,
    leadGapM: Infinity,
    leadLateralDeltaM: 0,
    inDrsZone: false,
    drsEligible: false,
    pitSpeedLimitMs: 80 / 3.6,
  };

  const dt = 1 / 120;
  for (let i = 1; i <= steps; i++) {
    const cmd = computeRivalDriverCommand({
      ego: rival,
      allCars: [rival],
      memory: mem,
      track,
      difficulty,
      weather: 'Dry',
      flagState: 'GREEN',
      raceStarted: true,
      totalLaps: 3,
      stepIndex: i,
      agentPaceOffset: 1.0,
      dt,
    });
    stepVehicleDynamics(rival, cmd, ctx, dt);
  }

  return rival;
}

test('DifficultyProfiles scale pace and mistake risk monotonically from Rookie to Ace', () => {
  const rookie = getDifficultyProfile('Rookie');
  const pro = getDifficultyProfile('Pro');
  const ace = getDifficultyProfile('Ace');

  assert.ok(rookie.targetPaceScale < pro.targetPaceScale);
  assert.ok(pro.targetPaceScale < ace.targetPaceScale);
  assert.ok(rookie.mistakeProbabilityPerSec > ace.mistakeProbabilityPerSec);
  assert.ok(rookie.reactionDelaySteps >= ace.reactionDelaySteps);
});

test('RivalDriverController drives shared VehicleModel deterministically without leaving circuit', () => {
  const aceCar = simulateRivalDifficulty('Ace', 960);
  const rookieCar = simulateRivalDifficulty('Rookie', 960);

  assert.ok(aceCar.totalDistance > 250);
  assert.ok(rookieCar.totalDistance > 200);
  assert.ok(aceCar.totalDistance > rookieCar.totalDistance);
  assert.ok(Math.abs(aceCar.lateralOffsetM) < 7.5);
  assert.ok(Math.abs(rookieCar.lateralOffsetM) < 7.5);
});
