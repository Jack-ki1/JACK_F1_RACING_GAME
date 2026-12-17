import assert from 'node:assert/strict';
import test from 'node:test';
import { getEraRuleset } from '../src/domain/rulesets';
import { DEFAULT_CAR_SETUP } from '../src/persistence/schema';
import { stepPowertrain } from '../src/simulation/Powertrain';
import { createVehicleState, stepVehicleDynamics } from '../src/simulation/VehicleModel';
import { buildCircularTrackData } from './helpers';

test('vehicle rulesets enforce F1 2026 active aero, Porsche NA/DRS, Valkyrie KERS, and Ferrari/McLaren specs', () => {
  const r2026 = getEraRuleset('2026');
  assert.equal(r2026.hasActiveFrontWing, true);
  assert.equal(r2026.hasDrsZones, true);
  assert.equal(r2026.hasHybridErs, true);
  assert.ok(r2026.ersMaxPowerKw >= 300);

  const rFerrari = getEraRuleset('ferrari');
  assert.equal(rFerrari.hasHybridErs, true);
  assert.equal(rFerrari.hasDrsZones, true);
  assert.equal(rFerrari.ersHudLabel, 'ERS');

  const rPorsche = getEraRuleset('porsche');
  assert.equal(rPorsche.hasHybridErs, false);
  assert.equal(rPorsche.hasKersOnly, false);
  assert.equal(rPorsche.hasDrsZones, true);
  assert.equal(rPorsche.ersMaxCapacity, 0);

  const rMcLaren = getEraRuleset('mclaren');
  assert.equal(rMcLaren.hasHybridErs, false);
  assert.equal(rMcLaren.hasDrsZones, true);
  assert.equal(rMcLaren.ersMaxCapacity, 0);

  const rValkyrie = getEraRuleset('valkyrie');
  assert.equal(rValkyrie.hasHybridErs, false);
  assert.equal(rValkyrie.hasKersOnly, true);
  assert.equal(rValkyrie.hasDrsZones, true);
  assert.equal(rValkyrie.ersHudLabel, 'KERS');
});

test('Powertrain & VehicleModel enforce vehicle ERS, KERS, and DRS gating at runtime', () => {
  const ptPorsche = stepPowertrain({
    eraId: 'porsche',
    speedMs: 65,
    throttle: 1,
    brake: 0,
    ersRequest: true,
    ersMode: 'Attack',
    gearRatioPreset: 'Balanced',
    currentGear: 6,
    currentErsEnergy: 100,
    speedCapMs: 82,
    dt: 1 / 120,
  });
  assert.equal(ptPorsche.ersActive, false);
  assert.equal(ptPorsche.nextErsEnergy, 0);

  const { track, spatialIndex } = buildCircularTrackData(400, 360);
  const valkyrieCar = createVehicleState({
    id: 'vlk',
    name: 'Aston Martin Valkyrie',
    color: '#000',
    isPlayer: true,
    eraId: 'valkyrie',
    compound: 'Soft',
    track,
    startS: track.totalLength * 0.1,
    startLateralOffsetM: 0,
  });

  const f1Car = createVehicleState({
    id: 'jr26',
    name: 'F1 2026 Car',
    color: '#000',
    isPlayer: true,
    eraId: '2026',
    compound: 'Soft',
    track,
    startS: track.totalLength * 0.1,
    startLateralOffsetM: 0,
  });

  const ferrariCar = createVehicleState({
    id: 'sf90xx',
    name: 'Ferrari SF90 XX',
    color: '#000',
    isPlayer: true,
    eraId: 'ferrari',
    compound: 'Soft',
    track,
    startS: track.totalLength * 0.1,
    startLateralOffsetM: 0,
  });

  const ctx = {
    track,
    spatialIndex,
    weather: 'Dry' as const,
    setup: { ...DEFAULT_CAR_SETUP },
    stabilityAssist: 'Low' as const,
    trackRubberLevel: 0.4,
    flagState: 'GREEN' as const,
    raceStarted: true,
    leadGapM: 22,
    leadLateralDeltaM: 0.4,
    inDrsZone: true,
    drsEligible: true,
    pitSpeedLimitMs: 80 / 3.6,
  };

  stepVehicleDynamics(
    valkyrieCar,
    { steer: 0, throttle: 1, brake: 0, handbrake: false, ersDeploy: true, drsRequest: true, pitRequest: false },
    ctx,
    1 / 120
  );
  assert.equal(valkyrieCar.drsAvailable, true);
  assert.equal(valkyrieCar.drsOpen, true);
  assert.equal(valkyrieCar.ersActive, true);

  stepVehicleDynamics(
    ferrariCar,
    { steer: 0, throttle: 1, brake: 0, handbrake: false, ersDeploy: true, drsRequest: true, pitRequest: false },
    ctx,
    1 / 120
  );
  assert.equal(ferrariCar.drsAvailable, true);
  assert.equal(ferrariCar.drsOpen, true);
  assert.equal(ferrariCar.ersActive, true);

  stepVehicleDynamics(
    f1Car,
    { steer: 0, throttle: 1, brake: 0, handbrake: false, ersDeploy: true, drsRequest: true, pitRequest: false },
    ctx,
    1 / 120
  );
  assert.equal(f1Car.drsAvailable, true);
  assert.equal(f1Car.drsOpen, true);

  // Braking must close DRS automatically
  stepVehicleDynamics(
    f1Car,
    { steer: 0, throttle: 0, brake: 0.8, handbrake: false, ersDeploy: false, drsRequest: true, pitRequest: false },
    ctx,
    1 / 120
  );
  assert.equal(f1Car.drsOpen, false);
});

test('Brake long-press at low/zero speed engages Reverse (-1) and drives backward until throttle is applied', () => {
  const { track, spatialIndex } = buildCircularTrackData(400, 360);
  const car = createVehicleState({
    id: 'rev-test',
    name: 'Reverse Test',
    color: '#e10600',
    isPlayer: true,
    eraId: 'mclaren',
    compound: 'Soft',
    track,
    startS: track.totalLength * 0.25,
    startLateralOffsetM: 0,
  });

  const ctx = {
    track,
    spatialIndex,
    weather: 'Dry' as const,
    setup: { ...DEFAULT_CAR_SETUP },
    stabilityAssist: 'Low' as const,
    trackRubberLevel: 0.4,
    flagState: 'GREEN' as const,
    raceStarted: true,
    leadGapM: 100,
    leadLateralDeltaM: 10,
    inDrsZone: false,
    drsEligible: false,
    pitSpeedLimitMs: 80 / 3.6,
  };

  // Hold brake for 0.6s from standstill -> should enter Reverse (-1) and move backward
  for (let i = 0; i < 72; i++) {
    stepVehicleDynamics(
      car,
      { steer: 0, throttle: 0, brake: 1, handbrake: false, ersDeploy: false, drsRequest: false, pitRequest: false },
      ctx,
      1 / 120
    );
  }
  assert.equal(car.gear, -1, `expected gear -1 after holding brake, got ${car.gear}`);
  assert.ok(car.forwardSpeedMs < -1.0, `expected negative forwardSpeedMs in reverse, got ${car.forwardSpeedMs}`);

  // Applying throttle exits reverse back to forward gear 1
  stepVehicleDynamics(
    car,
    { steer: 0, throttle: 1, brake: 0, handbrake: false, ersDeploy: false, drsRequest: false, pitRequest: false },
    ctx,
    1 / 120
  );
  assert.equal(car.gear, 1, `expected gear 1 after pressing throttle, got ${car.gear}`);
});

