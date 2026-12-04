import assert from 'node:assert/strict';
import test from 'node:test';
import { getDifficultyProfile } from '../src/ai/DifficultyProfiles';
import { computeAiDriverCommand, createAiControllerMemory } from '../src/ai/DriverController';
import { DEFAULT_AI_TUNING, DEFAULT_CAR_SETUP } from '../src/persistence/schema';
import { createVehicleState, stepVehicleDynamics } from '../src/simulation/VehicleModel';
import { AiDifficulty } from '../src/types/racing';
import { buildCircularTrackData } from './helpers';

function simulateAiDifficulty(difficulty: AiDifficulty, steps = 900) {
  const { track, spatialIndex } = buildCircularTrackData(420, 360);
  const ai = createVehicleState({
    id: `ai-${difficulty}`,
    name: difficulty,
    color: '#3b82f6',
    isPlayer: false,
    eraId: '2026',
    compound: 'Soft',
    track,
    startS: 0,
    startLateralOffsetM: 0,
  });
  const mem = createAiControllerMemory(ai);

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
    const cmd = computeAiDriverCommand({
      ego: ai,
      allCars: [ai],
      memory: mem,
      track,
      difficulty,
      weather: 'Dry',
      tuning: { ...DEFAULT_AI_TUNING },
      flagState: 'GREEN',
      raceStarted: true,
      totalLaps: 3,
      stepIndex: i,
      agentPaceOffset: 1.0,
      dt,
    });
    stepVehicleDynamics(ai, cmd, ctx, dt);
  }

  return ai;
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

test('AI DriverController drives shared VehicleModel deterministically without leaving circuit', () => {
  const aceCar = simulateAiDifficulty('Ace', 960);
  const rookieCar = simulateAiDifficulty('Rookie', 960);

  assert.ok(aceCar.totalDistance > 250);
  assert.ok(rookieCar.totalDistance > 200);
  assert.ok(aceCar.totalDistance > rookieCar.totalDistance);
  assert.ok(Math.abs(aceCar.lateralOffsetM) < 7.5);
  assert.ok(Math.abs(rookieCar.lateralOffsetM) < 7.5);
});
