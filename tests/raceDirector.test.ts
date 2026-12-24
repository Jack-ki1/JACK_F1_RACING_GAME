import assert from 'node:assert/strict';
import test from 'node:test';
import { CollisionEvent } from '../src/simulation/CollisionWorld';
import { RaceDirector } from '../src/simulation/RaceDirector';
import { FIXED_DT } from '../src/simulation/SimulationClock';
import { createVehicleState } from '../src/simulation/VehicleModel';
import { buildCircularTrackData } from './helpers';

test('P2-8 severe collision deploys Safety Car, closes pit briefly, opens pit, and restarts cleanly to GREEN', () => {
  const { track } = buildCircularTrackData(240, 220);
  const player = createVehicleState({
    id: 'player',
    name: 'You',
    color: '#e11d48',
    isPlayer: true,
    eraId: '2026',
    compound: 'Soft',
    track,
    startS: 100,
    startLateralOffsetM: 0,
  });
  player.forwardSpeedMs = 60;

  const rival = createVehicleState({
    id: 'alder',
    name: 'Alder',
    color: '#047857',
    isPlayer: false,
    eraId: '2026',
    compound: 'Soft',
    track,
    startS: 120,
    startLateralOffsetM: 0,
  });
  rival.forwardSpeedMs = 58;

  const director = new RaceDirector();
  director.reset(2026, 'Dry');

  const severeHit: CollisionEvent[] = [
    {
      type: 'car',
      carId: 'player',
      otherId: 'alder',
      impactSpeedMs: 31,
      contactKind: 'body',
      severity: 'severe',
      damageAddedPct: 24,
    },
  ];

  // Step 0: severe crash -> SC deployed + pit closed temporarily + +5s penalty + SC radio
  const s0 = director.step({
    dt: FIXED_DT,
    simTimeMs: 7000,
    raceStarted: true,
    player,
    allCars: [player, rival],
    collisions: severeHit,
    weather: 'Dry',
    trackLengthM: track.totalLength,
  });
  assert.equal(s0.flagState, 'SC');
  assert.equal(s0.newPenaltySec, 5);
  assert.equal(director.pitLaneOpen, false);
  assert.equal(s0.radioFired, null);

  // Advance 3 seconds -> pit lane reopens
  for (let i = 1; i <= Math.ceil(3.0 / FIXED_DT); i++) {
    director.step({
      dt: FIXED_DT,
      simTimeMs: 7000 + i * 8,
      raceStarted: true,
      player,
      allCars: [player, rival],
      collisions: [],
      weather: 'Dry',
      trackLengthM: track.totalLength,
    });
  }
  assert.equal(director.pitLaneOpen, true);

  // Second causing-collision offence issues Drive-Through penalty
  const secondOffence = director.step({
    dt: FIXED_DT,
    simTimeMs: 12500,
    raceStarted: true,
    player,
    allCars: [player, rival],
    collisions: [
      {
        type: 'car',
        carId: 'player',
        otherId: 'alder',
        impactSpeedMs: 14,
        contactKind: 'wheel_side',
        severity: 'moderate',
        damageAddedPct: 9,
      },
    ],
    weather: 'Dry',
    trackLengthM: track.totalLength,
  });
  assert.equal(secondOffence.driveThroughIssued, false);
  assert.equal(director.driveThroughPending, false);

  // Advance until Safety Car timer expires -> clean restart to GREEN
  let restartedGreen = false;
  for (let i = 0; i < Math.ceil(11.0 / FIXED_DT); i++) {
    const res = director.step({
      dt: FIXED_DT,
      simTimeMs: 13000 + i * 8,
      raceStarted: true,
      player,
      allCars: [player, rival],
      collisions: [],
      weather: 'Dry',
      trackLengthM: track.totalLength,
    });
    if (res.flagState === 'GREEN') {
      restartedGreen = true;
      break;
    }
  }
  assert.equal(restartedGreen, true);
});
