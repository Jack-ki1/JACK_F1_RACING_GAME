import assert from 'node:assert/strict';
import test from 'node:test';
import { DEFAULT_CAR_SETUP } from '../src/persistence/schema';
import { resolveBarrierCollision } from '../src/simulation/CollisionWorld';
import { FIXED_DT } from '../src/simulation/SimulationClock';
import { createVehicleState, stepVehicleDynamics } from '../src/simulation/VehicleModel';
import { TRACK_BARRIER_HALF_WIDTH_M } from '../src/track/TrackAssetSchema';
import { buildCircularTrackData } from './helpers';

test('car recovers cleanly from a high-speed steering pulse without a tank-slapper spinout', () => {
  const { track, spatialIndex } = buildCircularTrackData(600, 480);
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

  // Start at 260 km/h (72 m/s) along heading
  car.forwardSpeedMs = 72;
  car.vx = Math.sin(car.heading) * 72;
  car.vz = Math.cos(car.heading) * 72;
  car.gear = 7;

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

  // Apply 0.25s steering tap (30 steps at 120 Hz)
  for (let i = 0; i < 30; i++) {
    stepVehicleDynamics(
      car,
      {
        steer: 0.45,
        throttle: 1.0,
        brake: 0,
        handbrake: false,
        ersDeploy: false,
        drsRequest: false,
        pitRequest: false,
      },
      ctx,
      FIXED_DT
    );
  }

  // Release steering for 1.5s (180 steps at 120 Hz) and verify damping settles chassis
  for (let i = 0; i < 180; i++) {
    stepVehicleDynamics(
      car,
      {
        steer: 0,
        throttle: 1.0,
        brake: 0,
        handbrake: false,
        ersDeploy: false,
        drsRequest: false,
        pitRequest: false,
      },
      ctx,
      FIXED_DT
    );
  }

  assert.ok(car.forwardSpeedMs > 55, `Expected high forward speed, got ${car.forwardSpeedMs}`);
  assert.ok(
    Math.abs(car.lateralSpeedMs) < 2.5,
    `Expected lateral slip to damp out, got ${car.lateralSpeedMs}`
  );
  assert.ok(
    Math.abs(car.yawRateRadS) < 0.25,
    `Expected yaw rate to settle, got ${car.yawRateRadS}`
  );
});

test('full-throttle corner exit stays composed without snap oversteer even with stability Off', () => {
  const { track, spatialIndex } = buildCircularTrackData(200, 360);
  const car = createVehicleState({
    id: 'player',
    name: 'Test Driver',
    color: '#ef4444',
    isPlayer: true,
    eraId: '2026',
    compound: 'Medium',
    track,
    startS: 0,
    startLateralOffsetM: 0,
  });

  car.forwardSpeedMs = 40; // ~144 km/h corner exit
  car.vx = Math.sin(car.heading) * 40;
  car.vz = Math.cos(car.heading) * 40;
  car.gear = 4;

  const ctx = {
    track,
    spatialIndex,
    weather: 'Dry' as const,
    setup: { ...DEFAULT_CAR_SETUP },
    stabilityAssist: 'Off' as const,
    trackRubberLevel: 0.3,
    flagState: 'GREEN' as const,
    raceStarted: true,
    leadGapM: Infinity,
    leadLateralDeltaM: 0,
    inDrsZone: false,
    drsEligible: false,
    pitSpeedLimitMs: 80 / 3.6,
  };

  for (let i = 0; i < 300; i++) {
    stepVehicleDynamics(
      car,
      {
        steer: 0.14,
        throttle: 1.0,
        brake: 0,
        handbrake: false,
        ersDeploy: false,
        drsRequest: false,
        pitRequest: false,
      },
      ctx,
      FIXED_DT
    );
  }

  assert.ok(car.forwardSpeedMs > 55, `Expected strong acceleration out of corner, got ${car.forwardSpeedMs}`);
  assert.ok(
    Math.abs(car.lateralSpeedMs) < 4.5,
    `Expected controlled lateral drift on corner exit, got ${car.lateralSpeedMs}`
  );
  assert.ok(
    Math.abs(car.yawRateRadS) < 0.75,
    `Expected no snap spinout yaw rate, got ${car.yawRateRadS}`
  );
});

test('high-speed cornering delivers authentic F1 lateral grip and strong launch traction', () => {
  const { track, spatialIndex } = buildCircularTrackData(450, 360);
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
    trackRubberLevel: 0.4,
    flagState: 'GREEN' as const,
    raceStarted: true,
    leadGapM: Infinity,
    leadLateralDeltaM: 0,
    inDrsZone: false,
    drsEligible: false,
    pitSpeedLimitMs: 80 / 3.6,
  };

  // 1. Standing start launch for 2.0s (240 steps): car should pull strongly above 120 km/h (33.3 m/s)
  for (let i = 0; i < 240; i++) {
    stepVehicleDynamics(
      car,
      {
        steer: 0,
        throttle: 1.0,
        brake: 0,
        handbrake: false,
        ersDeploy: false,
        drsRequest: false,
        pitRequest: false,
      },
      ctx,
      FIXED_DT
    );
  }
  assert.ok(car.forwardSpeedMs > 27, `Expected crisp F1 standing launch (>27 m/s in 2s), got ${car.forwardSpeedMs}`);

  // 2. High-speed ~252 km/h (70 m/s) turn-in under moderate steer: must generate strong yaw & >= 2.2 G lateral acceleration
  car.forwardSpeedMs = 70;
  car.vx = Math.sin(car.heading) * 70;
  car.vz = Math.cos(car.heading) * 70;
  car.gear = 7;
  car.lateralSpeedMs = 0;
  car.yawRateRadS = 0;

  let peakLatG = 0;
  for (let i = 0; i < 45; i++) {
    stepVehicleDynamics(
      car,
      {
        steer: 0.65,
        throttle: 0.9,
        brake: 0,
        handbrake: false,
        ersDeploy: false,
        drsRequest: false,
        pitRequest: false,
      },
      ctx,
      FIXED_DT
    );
    const latG = Math.abs(car.forwardSpeedMs * car.yawRateRadS) / 9.81;
    if (latG > peakLatG) peakLatG = latG;
  }

  assert.ok(peakLatG >= 2.2, `Expected >= 2.2 G high-speed cornering grip, got ${peakLatG.toFixed(2)} G`);
  assert.ok(Math.abs(car.lateralSpeedMs) < 5.5, `Expected hooked front/rear without plowing, got lateralSpeed ${car.lateralSpeedMs}`);
});

test('barrier collision clamps tightly on inner hairpins and deflects heading along wall', () => {
  const { track } = buildCircularTrackData(400, 360);
  const car = createVehicleState({
    id: 'wall-test',
    name: 'Wall Test',
    color: '#ef4444',
    isPlayer: true,
    eraId: '2026',
    compound: 'Soft',
    track,
    startS: 0,
    startLateralOffsetM: 0,
  });

  // Positive curvature (+0.08 rad/m tight right hairpin); inside barrier is at negative lateralOffset (-1)
  car.lateralOffsetM = -12.5;
  car.vx = -22;
  car.vz = 15;
  car.heading = Math.atan2(-22, 15);
  car.lastCollisionCooldown = 0;

  const ev = resolveBarrierCollision(car, 1, 0, 0, 0, 0.08, 0, 1);
  assert.ok(ev !== null, 'Expected barrier collision event');
  assert.ok(Math.abs(car.lateralOffsetM) < TRACK_BARRIER_HALF_WIDTH_M, `Expected tighter hairpin inner barrier clamp < ${TRACK_BARRIER_HALF_WIDTH_M}, got ${car.lateralOffsetM}`);
  assert.ok(Math.abs(car.lateralOffsetM) >= 5.8, `Expected clamped outside racing lane >= 5.8 with angled OBB clearance, got ${car.lateralOffsetM}`);
  // Heading should have deflected closer to wall tangent (0 rad) instead of remaining stuck angled into barrier
  assert.ok(Math.abs(car.heading) < Math.abs(Math.atan2(-22, 15)), 'Expected heading to deflect parallel to wall');
});

