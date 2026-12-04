import assert from 'node:assert/strict';
import test from 'node:test';
import { DEFAULT_CAR_SETUP, DEFAULT_RACE_CONFIG } from '../src/persistence/schema';
import { CollisionEvent, resolveBarrierCollision, resolveVehicleCollisions } from '../src/simulation/CollisionWorld';
import { RaceControl } from '../src/simulation/RaceControl';
import { createVehicleState, stepVehicleDynamics } from '../src/simulation/VehicleModel';
import { buildCircularTrackData } from './helpers';

test('CollisionWorld resolves barrier & multi-car impacts and tracks damage', () => {
  const { track } = buildCircularTrackData(400, 360);
  const a = createVehicleState({
    id: 'car-a',
    name: 'Car A',
    color: '#ef4444',
    isPlayer: true,
    eraId: '2026',
    compound: 'Soft',
    track,
    startS: 100,
    startLateralOffsetM: 0,
  });
  const b = createVehicleState({
    id: 'car-b',
    name: 'Car B',
    color: '#3b82f6',
    isPlayer: false,
    eraId: '2026',
    compound: 'Soft',
    track,
    startS: 100,
    startLateralOffsetM: 0.5,
  });

  // Position overlap with relative closing speed -> pairwise impulse separation
  b.x = a.x + 0.8;
  b.z = a.z;
  a.vx = 18;
  b.vx = -6;
  const events: CollisionEvent[] = [];
  resolveVehicleCollisions([a, b], events);

  assert.equal(events.length, 1);
  assert.ok(events[0].damageAddedPct > 0);
  assert.ok(a.vx < 18 && b.vx > -6);

  // High-speed wall impact past barrier boundary adds damage & clamps lateral offset
  a.lateralOffsetM = 16.0;
  a.vx = 30;
  a.vz = 0;
  a.lastCollisionCooldown = 0;
  const wallEv = resolveBarrierCollision(a, 1, 0, 0, 0);
  assert.ok(wallEv !== null);
  assert.equal(wallEv?.type, 'wall');
  assert.ok(a.lateralOffsetM <= 13.5);
  assert.ok(a.damage.totalDamagePct > 0);
});

test('RaceControl detects jump-starts, 3+ track limits warnings (+5s), and SC speed caps', () => {
  const { track, spatialIndex } = buildCircularTrackData(400, 360);
  const player = createVehicleState({
    id: 'player',
    name: 'Player',
    color: '#ef4444',
    isPlayer: true,
    eraId: '2026',
    compound: 'Soft',
    track,
    startS: 0,
    startLateralOffsetM: 0,
  });

  const rc = new RaceControl({ ...DEFAULT_RACE_CONFIG, mode: 'grandprix', seed: 42 });
  assert.equal(rc.state.raceStarted, false);

  // Move player early while lights are red -> jump-start +5s penalty
  player.forwardSpeedMs = 4.0;
  const jumpStep = rc.step({
    dt: 0.1,
    simTimeMs: 100,
    player,
    allCars: [player],
    playerThrottle: 1.0,
    track,
    collisions: [],
    mode: 'grandprix',
  });
  assert.equal(jumpStep.jumpStartTriggered, true);
  assert.equal(rc.state.penaltySeconds, 5);

  // Advance through 5-light sequence until lights out
  let simMs = 200;
  while (!rc.state.raceStarted && simMs < 10_000) {
    simMs += 100;
    rc.step({
      dt: 0.1,
      simTimeMs: simMs,
      player,
      allCars: [player],
      playerThrottle: 0,
      track,
      collisions: [],
      mode: 'grandprix',
    });
  }
  assert.equal(rc.state.raceStarted, true);

  // Trigger 4 off-track excursions -> 4th adds +5s penalty (total 10s)
  player.forwardSpeedMs = 45;
  for (let w = 0; w < 4; w++) {
    player.lateralOffsetM = 10.5;
    rc.step({
      dt: 1 / 120,
      simTimeMs: simMs + w * 200,
      player,
      allCars: [player],
      playerThrottle: 1,
      track,
      collisions: [],
      mode: 'grandprix',
    });
    player.lateralOffsetM = 0;
    rc.step({
      dt: 1 / 120,
      simTimeMs: simMs + w * 200 + 50,
      player,
      allCars: [player],
      playerThrottle: 1,
      track,
      collisions: [],
      mode: 'grandprix',
    });
  }
  assert.equal(rc.state.trackLimitWarnings, 4);
  assert.equal(rc.state.penaltySeconds, 10);

  // Safety Car flag caps speed in shared VehicleModel
  player.forwardSpeedMs = 60;
  player.vx = Math.sin(player.heading) * 60;
  player.vz = Math.cos(player.heading) * 60;
  stepVehicleDynamics(
    player,
    { steer: 0, throttle: 1, brake: 0, handbrake: false, ersDeploy: false, drsRequest: false, pitRequest: false },
    {
      track,
      spatialIndex,
      weather: 'Dry',
      setup: { ...DEFAULT_CAR_SETUP },
      stabilityAssist: 'Low',
      trackRubberLevel: 0.2,
      flagState: 'SC',
      raceStarted: true,
      leadGapM: Infinity,
      leadLateralDeltaM: 0,
      inDrsZone: false,
      drsEligible: false,
      pitSpeedLimitMs: 80 / 3.6,
    },
    1 / 120
  );
  assert.ok(player.forwardSpeedMs <= 42.1);
});
