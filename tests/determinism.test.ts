import assert from 'node:assert/strict';
import test from 'node:test';
import { DEFAULT_CAR_SETUP } from '../src/persistence/schema';
import { SimulationClock } from '../src/simulation/SimulationClock';
import { createVehicleState, stepVehicleDynamics } from '../src/simulation/VehicleModel';
import { buildCircularTrackData } from './helpers';

function runAtFramerate(frameHz: number, totalSec: number) {
  const { track, spatialIndex } = buildCircularTrackData(420, 360);
  const clock = new SimulationClock();
  const car = createVehicleState({
    id: 'player',
    name: 'Test Driver',
    color: '#ef4444',
    isPlayer: true,
    eraId: '2026',
    compound: 'Soft',
    track,
    startS: 0,
    startLateralOffsetM: 0,
  });

  const ctx = {
    track,
    spatialIndex,
    weather: 'Dry' as const,
    setup: { ...DEFAULT_CAR_SETUP },
    stabilityAssist: 'Low' as const,
    trackRubberLevel: 0.2,
    flagState: 'GREEN' as const,
    raceStarted: true,
    leadGapM: Infinity,
    leadLateralDeltaM: 0,
    inDrsZone: false,
    drsEligible: false,
    pitSpeedLimitMs: 80 / 3.6,
  };

  const cmd = {
    steer: 0.08,
    throttle: 0.9,
    brake: 0,
    handbrake: false,
    ersDeploy: true,
    drsRequest: false,
    pitRequest: false,
  };

  const dtFrame = 1 / frameHz;
  const totalFrames = Math.round(totalSec * frameHz);
  for (let f = 0; f < totalFrames; f++) {
    clock.advance(dtFrame, (fixedDt) => {
      stepVehicleDynamics(car, cmd, ctx, fixedDt);
    });
  }

  return {
    steps: clock.getStepCount(),
    s: car.s,
    totalDistance: car.totalDistance,
    speed: car.forwardSpeedMs,
    tireWear: car.tireWear,
    tireTempC: car.tireTempC,
  };
}

test('determinism: 30 Hz, 60 Hz, and 120 Hz render rates produce identical fixed-step vehicle state', () => {
  const res120 = runAtFramerate(120, 4.0);
  const res60 = runAtFramerate(60, 4.0);
  const res30 = runAtFramerate(30, 4.0);

  assert.equal(res120.steps, 480);
  assert.equal(res60.steps, 480);
  assert.equal(res30.steps, 480);

  assert.ok(Math.abs(res120.totalDistance - res60.totalDistance) < 1e-6);
  assert.ok(Math.abs(res120.totalDistance - res30.totalDistance) < 1e-6);
  assert.ok(Math.abs(res120.speed - res60.speed) < 1e-6);
  assert.ok(Math.abs(res120.speed - res30.speed) < 1e-6);
  assert.ok(Math.abs(res120.tireWear - res30.tireWear) < 1e-9);
  assert.ok(Math.abs(res120.tireTempC - res30.tireTempC) < 1e-9);
});

test('SimulationClock flags Performance Mode on sustained slow frames instead of dropping determinism', () => {
  const clock = new SimulationClock();
  assert.equal(clock.isPerformanceMode(), false);

  for (let i = 0; i < 20; i++) {
    clock.advance(0.08, () => {});
  }
  assert.equal(clock.isPerformanceMode(), true);
});
