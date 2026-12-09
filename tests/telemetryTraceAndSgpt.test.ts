import assert from 'node:assert/strict';
import test from 'node:test';
import { evaluateRacecraft } from '../src/rivals/RacecraftPlanner';
import { interpolateTraceElapsedMs, resampleLapTrace } from '../src/domain/lapTelemetryTrace';
import { createInitialDamage, createInitialWheels, VehicleAuthoritativeState } from '../src/domain/vehicleState';
import { LapTracePoint } from '../src/types/racing';

function makeVehicle(overrides: Partial<VehicleAuthoritativeState>): VehicleAuthoritativeState {
  return {
    id: 'car-1',
    name: 'Car 1',
    color: '#ff0000',
    isPlayer: false,
    eraId: '2026',
    x: 0,
    y: 0,
    z: 0,
    prevX: 0,
    prevY: 0,
    prevZ: 0,
    heading: 0,
    prevHeading: 0,
    pitch: 0,
    roll: 0,
    vx: 0,
    vz: 0,
    forwardSpeedMs: 70,
    lateralSpeedMs: 0,
    yawRateRadS: 0,
    s: 100,
    progressT: 0.1,
    lateralOffsetM: 0,
    lapNumber: 1,
    totalDistance: 100,
    gear: 7,
    rpmRatio: 0.85,
    clutchEngagement: 1,
    ersEnergy: 80,
    ersActive: false,
    drsAvailable: false,
    drsOpen: false,
    tireCompound: 'Medium',
    tireWear: 0.95,
    tireTempC: 88,
    wheels: createInitialWheels(),
    surface: 'asphalt',
    onCurb: false,
    offTrack: false,
    dirtyAirLossPct: 0,
    slipstreamGainKmh: 0,
    rideHeightMm: 22,
    aeroBalancePct: 48,
    floorStallFactor: 0,
    peakBrakeTempC: 340,
    normLoadVariance: 0.04,
    damage: createInitialDamage(),
    pitting: false,
    inPitLane: false,
    pitTimerSec: 0,
    pitStopCount: 0,
    pitLimiterActive: false,
    finished: false,
    finishTimeMs: null,
    lastCollisionCooldown: 0,
    ...overrides,
  };
}

test('resampleLapTrace normalizes telemetry onto uniform distance bins and preserves timing monotonicity', () => {
  const raw: LapTracePoint[] = [
    { tNorm: 0.02, elapsedMs: 1200, speedKmh: 280, throttle: 1, brake: 0, gear: 7, drsOpen: true },
    { tNorm: 0.25, elapsedMs: 18500, speedKmh: 318, throttle: 1, brake: 0, gear: 8, drsOpen: true },
    { tNorm: 0.45, elapsedMs: 39000, speedKmh: 98, throttle: 0, brake: 0.95, gear: 3, drsOpen: false },
    { tNorm: 0.72, elapsedMs: 61500, speedKmh: 245, throttle: 0.9, brake: 0, gear: 6, drsOpen: false },
    { tNorm: 0.98, elapsedMs: 84200, speedKmh: 302, throttle: 1, brake: 0, gear: 8, drsOpen: true },
  ];

  const resampled = resampleLapTrace(raw, 60);
  assert.equal(resampled.length, 60);
  assert.equal(resampled[0].tNorm, 0);
  assert.equal(resampled[resampled.length - 1].tNorm, 1);

  for (let i = 1; i < resampled.length; i++) {
    assert.ok(resampled[i].tNorm > resampled[i - 1].tNorm, 'tNorm must be strictly increasing');
    assert.ok(
      resampled[i].elapsedMs >= resampled[i - 1].elapsedMs,
      'elapsedMs must be non-decreasing'
    );
  }

  // Distance-aligned interpolation check
  assert.equal(interpolateTraceElapsedMs(null, 0.5), null);
  const midMs = interpolateTraceElapsedMs(raw, 0.35);
  assert.ok(midMs !== null && midMs > 28000 && midMs < 30000, `unexpected midMs=${midMs}`);
  const endMs = interpolateTraceElapsedMs(raw, 1.0);
  assert.equal(endMs, 84200);
});

test('RacecraftPlanner picks an open passing lane around a slower blocking car ahead', () => {
  const ego = makeVehicle({
    id: 'rival-ego',
    name: 'Ego',
    s: 200,
    lateralOffsetM: 0,
    forwardSpeedMs: 78,
    drsOpen: true,
  });
  const slowLead = makeVehicle({
    id: 'lead',
    name: 'Blocking Rival',
    s: 209,
    lateralOffsetM: 0,
    forwardSpeedMs: 56,
  });

  const decision = evaluateRacecraft({
    ego,
    neighbors: [ego, slowLead],
    trackLength: 5000,
    flagState: 'GREEN',
    totalLaps: 5,
    aggression: 0.85,
    riskTolerance: 0.75,
    isRecovering: false,
  });

  assert.equal(decision.riskState, 'attack');
  assert.ok(
    Math.abs(decision.lateralShiftM) >= 2.1,
    `expected RacecraftPlanner to shift off centerline around lead car, got ${decision.lateralShiftM}`
  );
});

test('RacecraftPlanner respects overlapping side-by-side car width and Safety Car pacing', () => {
  const ego = makeVehicle({
    id: 'rival-1',
    s: 450,
    lateralOffsetM: 0.3,
    forwardSpeedMs: 68,
  });
  const leftOverlap = makeVehicle({
    id: 'rival-2',
    s: 451.5,
    lateralOffsetM: -1.8,
    forwardSpeedMs: 68,
  });

  const sideDecision = evaluateRacecraft({
    ego,
    neighbors: [ego, leftOverlap],
    trackLength: 5000,
    flagState: 'GREEN',
    totalLaps: 5,
    aggression: 0.6,
    riskTolerance: 0.5,
    isRecovering: false,
  });

  assert.ok(
    sideDecision.lateralShiftM >= 1.2,
    `expected clearance on right when car overlaps on left, got ${sideDecision.lateralShiftM}`
  );

  const scDecision = evaluateRacecraft({
    ego,
    neighbors: [ego, leftOverlap],
    trackLength: 5000,
    flagState: 'SC',
    totalLaps: 5,
    aggression: 0.9,
    riskTolerance: 0.9,
    isRecovering: false,
  });
  assert.equal(scDecision.riskState, 'caution');
  assert.ok(scDecision.speedCapMult <= 0.55);
});
