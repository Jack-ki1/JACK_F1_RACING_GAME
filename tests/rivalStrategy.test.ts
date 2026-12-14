import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildSeededRivalProfile,
  chooseSeededStartCompound,
  evaluatePitStrategy,
} from '../src/rivals/PitStrategyPlanner';
import { evaluateRacecraft } from '../src/rivals/RacecraftPlanner';
import { createVehicleState } from '../src/simulation/VehicleModel';
import { buildCircularTrackData } from './helpers';

test('P2-7 seeded traits, team pace deltas (±1.5%), and strategies are reproducible and seed-responsive', () => {
  const p1a = buildSeededRivalProfile('alder', 0, 2026);
  const p1b = buildSeededRivalProfile('alder', 0, 2026);
  const p2 = buildSeededRivalProfile('alder', 0, 9001);

  assert.deepEqual(p1a, p1b);
  assert.ok(Math.abs(p1a.teamPaceDelta) <= 0.0150001);
  assert.notEqual(p1a.aggression, p2.aggression);

  // Two drivers in the same team share the same seeded team pace delta
  const teammate = buildSeededRivalProfile('brandt', 1, 2026);
  assert.equal(p1a.teamId, teammate.teamId);
  assert.equal(p1a.teamPaceDelta, teammate.teamPaceDelta);

  const stratA1 = chooseSeededStartCompound(0, 10, 'Dry', 32, 2026);
  const stratA2 = chooseSeededStartCompound(0, 10, 'Dry', 32, 2026);
  assert.equal(stratA1, stratA2);

  // Wear cliff triggers pit call cleanly
  const pitCall = evaluatePitStrategy({
    currentLap: 4,
    totalLaps: 10,
    tireWear: 0.24,
    currentCompound: 'Soft',
    pitStopCount: 0,
    weather: 'Dry',
    trackTempC: 30,
    damagePuncture: false,
    gapAheadSec: 2.4,
    traits: p1a,
    seed: 2026,
    hasMandatoryStop: true,
  });
  assert.equal(pitCall.shouldPitNow, true);
  assert.equal(pitCall.reason, 'wear_cliff');
});

test('P2-7 high-aggression rival commits to attack where low-aggression rival holds off', () => {
  const { track } = buildCircularTrackData(400, 360);
  const ego = createVehicleState({
    id: 'ego',
    name: 'Ego',
    color: '#ef4444',
    isPlayer: false,
    eraId: '2026',
    compound: 'Soft',
    track,
    startS: 100,
    startLateralOffsetM: 0,
  });
  const target = createVehicleState({
    id: 'ahead',
    name: 'Ahead',
    color: '#3b82f6',
    isPlayer: false,
    eraId: '2026',
    compound: 'Soft',
    track,
    startS: 122, // 22m ahead
    startLateralOffsetM: 0,
  });

  // Slightly negative closing speed (-1.0 m/s): high aggression still attacks inside 28m!
  ego.forwardSpeedMs = 64;
  target.forwardSpeedMs = 65;

  const lowAgg = evaluateRacecraft({
    ego,
    neighbors: [ego, target],
    trackLength: track.totalLength,
    flagState: 'GREEN',
    totalLaps: 5,
    aggression: 0.35,
    riskTolerance: 0.35,
    isRecovering: false,
  });

  const highAgg = evaluateRacecraft({
    ego,
    neighbors: [ego, target],
    trackLength: track.totalLength,
    flagState: 'GREEN',
    totalLaps: 5,
    aggression: 0.95,
    riskTolerance: 0.85,
    isRecovering: false,
  });

  assert.equal(lowAgg.riskState, 'clear');
  assert.equal(highAgg.riskState, 'attack');
});
