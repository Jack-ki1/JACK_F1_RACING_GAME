import assert from 'node:assert/strict';
import test from 'node:test';
import { DEFAULT_CAR_SETUP } from '../src/persistence/schema';
import { evaluateAero } from '../src/simulation/AeroModel';
import { FIXED_DT } from '../src/simulation/SimulationClock';
import {
  computeLoadSensitiveFactor,
  evaluateTirePatch,
  pacejkaLatNorm,
  pacejkaLongNorm,
  stepRelaxedSlip,
} from '../src/simulation/TireModel';
import { createVehicleState, stepVehicleDynamics } from '../src/simulation/VehicleModel';
import { buildCircularTrackData } from './helpers';

test('Pacejka lateral slip sweep peaks near 7–10 deg and decays progressively past peak', () => {
  const slip2 = pacejkaLatNorm((2 * Math.PI) / 180);
  const slip8 = pacejkaLatNorm((8 * Math.PI) / 180);
  const slip18 = pacejkaLatNorm((18 * Math.PI) / 180);

  assert.ok(slip8 > slip2 * 1.4, `Expected 8 deg slip (${slip8}) >> 2 deg (${slip2})`);
  assert.ok(slip8 >= slip18, `Expected peak around 8 deg (${slip8}) >= post-peak 18 deg (${slip18})`);
  assert.ok(slip18 > 0.72, `Expected progressive post-peak retention without snap drop (${slip18})`);
});

test('Pacejka longitudinal slip sweep saturates smoothly and combined ellipse bounds total traction', () => {
  const fx04 = pacejkaLongNorm(0.04);
  const fx12 = pacejkaLongNorm(0.12);
  const fx35 = pacejkaLongNorm(0.35);

  assert.ok(fx12 > fx04 * 1.2);
  assert.ok(fx12 >= fx35);

  const pureLat = evaluateTirePatch(
    'Soft', '2026', 'Dry', 'asphalt', 96, 0.9, 3200, 0.14, 0.0, 65, 0.4, false, FIXED_DT
  );
  const combined = evaluateTirePatch(
    'Soft', '2026', 'Dry', 'asphalt', 96, 0.9, 3200, 0.14, 0.18, 65, 0.4, false, FIXED_DT
  );
  assert.ok(combined.combinedFyN < pureLat.combinedFyN, 'Combined slip must trade lateral capacity for longitudinal force');
  assert.ok(combined.combinedFxN > 1500);
});

test('Sublinear normal-load sensitivity lowers effective mu at higher vertical wheel load', () => {
  const light = evaluateTirePatch(
    'Soft', '2026', 'Dry', 'asphalt', 96, 0.9, 2000, 0.1, 0.05, 60, 0.4, false, FIXED_DT
  );
  const heavy = evaluateTirePatch(
    'Soft', '2026', 'Dry', 'asphalt', 96, 0.9, 6000, 0.1, 0.05, 60, 0.4, false, FIXED_DT
  );

  assert.ok(computeLoadSensitiveFactor(6000) < computeLoadSensitiveFactor(2000));
  assert.ok(heavy.gripMult < light.gripMult);
  assert.ok(heavy.combinedFyN > light.combinedFyN * 2.0, 'Total force still increases with load, just sublinearly');
  assert.ok(heavy.combinedFyN < light.combinedFyN * 3.0);
});

test('Carcass relaxation length smooths step slip inputs over initial 120 Hz substeps', () => {
  let relaxed = 0;
  const target = 0.14;
  const history: number[] = [];
  for (let i = 0; i < 6; i++) {
    relaxed = stepRelaxedSlip(relaxed, target, 40, FIXED_DT, 0.24);
    history.push(relaxed);
  }
  assert.ok(history[0] < target * 0.85, `First substep should lag target (${history[0]})`);
  assert.ok(history[0] < history[2] && history[2] < history[5], 'Relaxation must grow monotonically');
  assert.ok(history[5] > target * 0.9, 'Should converge cleanly after ~50ms');
});

test('Venturi ground-effect floor stall builds progressively with hysteresis at extreme low ride height + high speed', () => {
  const lowSetup = { ...DEFAULT_CAR_SETUP, rideHeightMm: 18 };
  const safeSetup = { ...DEFAULT_CAR_SETUP, rideHeightMm: 28 };

  const healthy = evaluateAero({
    eraId: '2026',
    setup: safeSetup,
    forwardSpeedMs: 85,
    lateralSpeedMs: 0,
    curvAbs: 0.001,
    grade: 0,
    drsOpen: false,
    leadGapM: Infinity,
    leadLateralDeltaM: 0,
    frontWingDamageLoss: 0,
    floorDamageLoss: 0,
    prevFloorStallFactor: 0,
  });

  const stalledStep1 = evaluateAero({
    eraId: '2026',
    setup: lowSetup,
    forwardSpeedMs: 92,
    lateralSpeedMs: 0,
    curvAbs: 0.001,
    grade: 0.03,
    drsOpen: false,
    leadGapM: Infinity,
    leadLateralDeltaM: 0,
    frontWingDamageLoss: 0,
    floorDamageLoss: 0,
    prevFloorStallFactor: 0,
  });
  const stalledStep2 = evaluateAero({
    eraId: '2026',
    setup: lowSetup,
    forwardSpeedMs: 92,
    lateralSpeedMs: 0,
    curvAbs: 0.001,
    grade: 0.03,
    drsOpen: false,
    leadGapM: Infinity,
    leadLateralDeltaM: 0,
    frontWingDamageLoss: 0,
    floorDamageLoss: 0,
    prevFloorStallFactor: stalledStep1.floorStallFactor,
  });

  assert.equal(healthy.groundEffectStalled, false);
  assert.equal(healthy.floorStallFactor, 0);
  assert.ok(stalledStep2.floorStallFactor > stalledStep1.floorStallFactor);
  assert.ok(stalledStep2.groundEffectStalled);
  assert.ok(stalledStep1.aeroBalancePct > 25 && stalledStep1.aeroBalancePct < 60);
});

test('300 km/h full braking stop completes within authentic F1 stopping window (~90–145 m) and heats brakes', () => {
  const { track, spatialIndex } = buildCircularTrackData(1200, 720);
  const car = createVehicleState({
    id: 'brake-test',
    name: 'Brake Test',
    color: '#ef4444',
    isPlayer: true,
    eraId: '2026',
    compound: 'Soft',
    track,
    startS: 0,
    startLateralOffsetM: 0,
  });

  car.forwardSpeedMs = 300 / 3.6; // 83.33 m/s
  car.vx = Math.sin(car.heading) * car.forwardSpeedMs;
  car.vz = Math.cos(car.heading) * car.forwardSpeedMs;
  car.gear = 8;

  const ctx = {
    track,
    spatialIndex,
    weather: 'Dry' as const,
    setup: { ...DEFAULT_CAR_SETUP },
    stabilityAssist: 'Low' as const,
    trackRubberLevel: 0.4,
    flagState: 'GREEN' as const,
    raceStarted: true,
    leadGapM: Infinity,
    leadLateralDeltaM: 0,
    inDrsZone: false,
    drsEligible: false,
    pitSpeedLimitMs: 80 / 3.6,
  };

  let distM = 0;
  let peakBrakeTemp = car.peakBrakeTempC;
  for (let i = 0; i < 600; i++) {
    const vPrev = car.forwardSpeedMs;
    stepVehicleDynamics(
      car,
      {
        steer: 0,
        throttle: 0,
        brake: 1.0,
        handbrake: false,
        ersDeploy: false,
        drsRequest: false,
        pitRequest: false,
      },
      ctx,
      FIXED_DT
    );
    distM += ((vPrev + Math.max(0, car.forwardSpeedMs)) * 0.5) * FIXED_DT;
    if (car.peakBrakeTempC > peakBrakeTemp) peakBrakeTemp = car.peakBrakeTempC;
    if (car.forwardSpeedMs <= 0.5) break;
  }

  assert.ok(car.forwardSpeedMs <= 0.5, `Expected car to come to a stop, speed=${car.forwardSpeedMs}`);
  assert.ok(distM >= 85 && distM <= 145, `Expected F1 300 km/h stop distance in [85m, 145m], got ${distM.toFixed(1)}m`);
  assert.ok(peakBrakeTemp > 380, `Expected brakes to heat during 300 km/h stop, got ${peakBrakeTemp}C`);
});
