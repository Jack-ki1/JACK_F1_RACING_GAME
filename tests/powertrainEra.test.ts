import assert from 'node:assert/strict';
import test from 'node:test';
import { getEraRuleset } from '../src/domain/rulesets';
import { DEFAULT_CAR_SETUP } from '../src/persistence/schema';
import { stepPowertrain } from '../src/simulation/Powertrain';
import { createVehicleState, stepVehicleDynamics } from '../src/simulation/VehicleModel';
import { buildCircularTrackData } from './helpers';

test('era rulesets enforce 2004 no-hybrid/no-DRS, 2009 KERS-only/no-DRS, and 2026 active aero Game Spec', () => {
  const r2004 = getEraRuleset('2004');
  assert.equal(r2004.hasHybridErs, false);
  assert.equal(r2004.hasKersOnly, false);
  assert.equal(r2004.hasDrsZones, false);
  assert.equal(r2004.hasGroovedTires, true);
  assert.equal(r2004.ersMaxCapacity, 0);

  const r2009 = getEraRuleset('2009');
  assert.equal(r2009.hasHybridErs, false);
  assert.equal(r2009.hasKersOnly, true);
  assert.equal(r2009.hasDrsZones, false);
  assert.equal(r2009.ersHudLabel, 'KERS');

  const r2026 = getEraRuleset('2026');
  assert.equal(r2026.hasActiveFrontWing, true);
  assert.equal(r2026.hasDrsZones, true);
  assert.equal(r2026.isGameFiction, true);
  assert.ok(r2026.ersMaxPowerKw >= 300);
});

test('Powertrain & VehicleModel enforce era ERS and DRS gating at runtime', () => {
  const pt2004 = stepPowertrain({
    eraId: '2004',
    speedMs: 65,
    throttle: 1,
    brake: 0,
    ersRequest: true,
    ersMode: 'Attack',
    gearRatioPreset: 'Balanced',
    currentGear: 6,
    currentErsEnergy: 100,
    speedCapMs: 95,
    dt: 1 / 120,
  });
  assert.equal(pt2004.ersActive, false);
  assert.equal(pt2004.nextErsEnergy, 0);

  const { track, spatialIndex } = buildCircularTrackData(400, 360);
  const car2009 = createVehicleState({
    id: 'v09',
    name: '2009 Car',
    color: '#000',
    isPlayer: true,
    eraId: '2009',
    compound: 'Soft',
    track,
    startS: track.totalLength * 0.1,
    startLateralOffsetM: 0,
  });

  const car2022 = createVehicleState({
    id: 'v22',
    name: '2022 Car',
    color: '#000',
    isPlayer: true,
    eraId: '2022',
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
    car2009,
    { steer: 0, throttle: 1, brake: 0, handbrake: false, ersDeploy: true, drsRequest: true, pitRequest: false },
    ctx,
    1 / 120
  );
  assert.equal(car2009.drsAvailable, false);
  assert.equal(car2009.drsOpen, false);
  assert.equal(car2009.ersActive, true);

  stepVehicleDynamics(
    car2022,
    { steer: 0, throttle: 1, brake: 0, handbrake: false, ersDeploy: true, drsRequest: true, pitRequest: false },
    ctx,
    1 / 120
  );
  assert.equal(car2022.drsAvailable, true);
  assert.equal(car2022.drsOpen, true);

  // Braking must close DRS automatically
  stepVehicleDynamics(
    car2022,
    { steer: 0, throttle: 0, brake: 0.8, handbrake: false, ersDeploy: false, drsRequest: true, pitRequest: false },
    ctx,
    1 / 120
  );
  assert.equal(car2022.drsOpen, false);
});
