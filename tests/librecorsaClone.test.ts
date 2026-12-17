import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { CIRCUITS } from '../src/data/circuits';
import { CAR_ERAS } from '../src/data/cars';
import { getEraRuleset } from '../src/domain/rulesets';
import { hasGlbAssetForEra } from '../src/engine/glbCarRig';
import { computeSteeringFeedbackTorqueNm } from '../src/input/webHidFfb';
import {
  parseCarSetupJson,
  serializeCarSetupJson,
} from '../src/persistence/carSetupPresets';
import { DEFAULT_CAR_SETUP } from '../src/persistence/settingsStore';
import { evaluateAero } from '../src/simulation/AeroModel';
import { computeAquaplaningNorm, evaluateTirePatch } from '../src/simulation/TireModel';
import { createVehicleState, stepVehicleDynamics } from '../src/simulation/VehicleModel';
import { loadValidatedTrack } from '../src/track/TrackLoader';
import { TrackSpatialIndex } from '../src/track/TrackSpatialIndex';

const LIBRE_CAR_ERAS = [
  { era: 'f1-2007' as const, file: 'lc_f1_2007.glb' },
  { era: 'lmdh' as const, file: 'lc_lmdh.glb' },
  { era: 'gt3-evo' as const, file: 'lc_gt3_evo.glb' },
  { era: 'fwd-touring' as const, file: 'lc_fwd_cup.glb' },
];

const LIBRE_CIRCUITS = [
  'lc-rise',
  'us-watkins',
  'de-norisring',
  'us-roadamerica',
  'es-valencia',
  'fr-lemans82',
  'gb-goodwood',
];

test('LibreCorsa car classes exist with real GLB assets and rulesets', () => {
  for (const item of LIBRE_CAR_ERAS) {
    const spec = CAR_ERAS.find((c) => c.id === item.era);
    assert.ok(spec, `Missing car era ${item.era}`);
    assert.equal(hasGlbAssetForEra(item.era), true, `Missing GLB mapping for ${item.era}`);
    const glbPath = path.join(process.cwd(), 'public', 'models', item.file);
    assert.ok(fs.existsSync(glbPath), `Missing GLB file ${glbPath}`);
    assert.ok(fs.statSync(glbPath).size > 100_000, `Unexpected tiny GLB ${item.file}`);
    const rules = getEraRuleset(item.era);
    assert.ok(rules.maxSpeedKmh > 190);
  }
  assert.equal(getEraRuleset('fwd-touring').driveLayout, 'FWD');
});

test('LibreCorsa circuits exist on disk and pass TrackValidator checks', async () => {
  for (const cid of LIBRE_CIRCUITS) {
    const meta = CIRCUITS.find((c) => c.id === cid);
    assert.ok(meta, `Missing circuit metadata for ${cid}`);
    const jsonPath = path.join(process.cwd(), 'public', 'tracks', `${cid}.json`);
    assert.ok(fs.existsSync(jsonPath), `Missing baked JSON ${jsonPath}`);
    const track = await loadValidatedTrack(meta);
    assert.equal(track.validation?.valid, true, `Track ${cid} failed validation`);
    assert.ok(track.samples.length > 200);
  }
});

test('computeSteeringFeedbackTorqueNm produces opposing self-aligning torque, gain scaling, invert, and soft lock', () => {
  const base = computeSteeringFeedbackTorqueNm({
    frontLeftSlipRad: 0.08,
    frontRightSlipRad: 0.08,
    frontLeftLoadN: 2200,
    frontRightLoadN: 2400,
    speedMs: 55,
    steerAngleRad: 0.12,
    maxSteerRad: 0.5,
    ffbGain: 1.0,
  });
  assert.ok(base.torqueNm < -1, `Expected negative aligning torque opposing +slip, got ${base.torqueNm}`);

  const inverted = computeSteeringFeedbackTorqueNm({
    frontLeftSlipRad: 0.08,
    frontRightSlipRad: 0.08,
    frontLeftLoadN: 2200,
    frontRightLoadN: 2400,
    speedMs: 55,
    steerAngleRad: 0.12,
    maxSteerRad: 0.5,
    ffbGain: 1.0,
    ffbInvert: true,
  });
  assert.equal(inverted.torqueNm, -base.torqueNm);

  const lock = computeSteeringFeedbackTorqueNm({
    frontLeftSlipRad: 0,
    frontRightSlipRad: 0,
    frontLeftLoadN: 1800,
    frontRightLoadN: 1800,
    speedMs: 30,
    steerAngleRad: 0.495,
    maxSteerRad: 0.5,
    ffbGain: 1.0,
  });
  assert.ok(lock.torqueNm < -2, `Expected strong soft-lock pushback at rack limit, got ${lock.torqueNm}`);
});

test('evaluateAero lowers drag and downforce in 2026 Active X mode compared to Z mode', () => {
  const zAero = evaluateAero({
    eraId: '2026',
    setup: DEFAULT_CAR_SETUP,
    forwardSpeedMs: 85,
    lateralSpeedMs: 0,
    curvAbs: 0.001,
    grade: 0,
    drsOpen: false,
    leadGapM: Infinity,
    leadLateralDeltaM: 0,
    frontWingDamageLoss: 0,
    floorDamageLoss: 0,
    activeAeroMode: 'Z',
  });
  const xAero = evaluateAero({
    eraId: '2026',
    setup: DEFAULT_CAR_SETUP,
    forwardSpeedMs: 85,
    lateralSpeedMs: 0,
    curvAbs: 0.001,
    grade: 0,
    drsOpen: false,
    leadGapM: Infinity,
    leadLateralDeltaM: 0,
    frontWingDamageLoss: 0,
    floorDamageLoss: 0,
    activeAeroMode: 'X',
  });
  assert.ok(xAero.totalDragForceN < zAero.totalDragForceN);
  assert.ok(xAero.rearDownforceN < zAero.rearDownforceN);
});

test('evaluateTirePatch models 3-band thermal split and wet puddle aquaplaning grip drop', () => {
  const aqua = computeAquaplaningNorm('HeavyRain', 'puddle', 'Hard', 78);
  assert.ok(aqua > 0.15, `Expected high aquaplaning at 280 km/h on puddle, got ${aqua}`);

  const dryCorner = evaluateTirePatch(
    'Soft',
    'gt3-evo',
    'Dry',
    'asphalt',
    82,
    0.9,
    4200,
    0.11,
    0.04,
    58,
    0.3,
    false,
    0.05,
    { innerTempC: 82, midTempC: 82, outerTempC: 82, isRightWheel: false }
  );
  assert.notEqual(
    Math.round(dryCorner.nextOuterTempC * 100),
    Math.round(dryCorner.nextInnerTempC * 100),
    'Cornering load should differentiate inner and outer shoulder temps'
  );

  const puddleStep = evaluateTirePatch(
    'Hard',
    'gt3-evo',
    'HeavyRain',
    'puddle',
    75,
    0.9,
    3800,
    0.08,
    0.02,
    78,
    0.0,
    false,
    1 / 120
  );
  assert.ok(puddleStep.aquaplaningNorm > 0.15);
  assert.ok(puddleStep.gripMult < dryCorner.gripMult * 0.55);
});

test('stepVehicleDynamics routes drive slip to front axle on FWD Touring Cup', async () => {
  const meta = CIRCUITS.find((c) => c.id === 'gb-goodwood')!;
  const track = await loadValidatedTrack(meta);
  const spatialIndex = new TrackSpatialIndex(track);
  const car = createVehicleState({
    id: 'p1',
    name: 'FWD Cup',
    color: '#ffffff',
    isPlayer: true,
    eraId: 'fwd-touring',
    compound: 'Soft',
    track,
    startS: 0,
    startLateralOffsetM: 0,
  });

  stepVehicleDynamics(
    car,
    { throttle: 1, brake: 0, steer: 0, ersDeploy: false, drsRequest: false, handbrake: false, pitRequest: false },
    {
      track,
      spatialIndex,
      weather: 'Dry',
      setup: DEFAULT_CAR_SETUP,
      stabilityAssist: 'Off',
      trackRubberLevel: 0.2,
      flagState: 'GREEN',
      raceStarted: true,
      leadGapM: Infinity,
      leadLateralDeltaM: 0,
      inDrsZone: false,
      drsEligible: false,
      pitSpeedLimitMs: 22.2,
    },
    1 / 120
  );

  assert.ok(car.wheels[0].slipRatio > 0.02, 'FWD front wheel should carry drive slip');
  assert.ok(Math.abs(car.wheels[2].slipRatio) < 0.005, 'FWD rear wheel should carry near-zero drive slip');
});

test('serializeCarSetupJson and parseCarSetupJson round-trip cleanly and clamp out-of-range fields', () => {
  const custom = {
    ...DEFAULT_CAR_SETUP,
    frontWing: 37,
    rearWing: 19,
    rideHeightMm: 22,
    brakeBiasPct: 57.5,
    gearRatio: 'Tall' as const,
  };
  const json = serializeCarSetupJson(custom);
  const parsed = parseCarSetupJson(json);
  assert.equal(parsed.ok, true);
  if (parsed.ok) {
    assert.deepEqual(parsed.setup, custom);
  }

  const clamped = parseCarSetupJson(
    JSON.stringify({ frontWing: 999, rearWing: -5, rideHeightMm: 9, brakeBiasPct: 90 })
  );
  assert.equal(clamped.ok, true);
  if (clamped.ok) {
    assert.equal(clamped.setup.frontWing, 50);
    assert.equal(clamped.setup.rearWing, 1);
    assert.equal(clamped.setup.rideHeightMm, 18);
    assert.equal(clamped.setup.brakeBiasPct, 62);
  }
});
