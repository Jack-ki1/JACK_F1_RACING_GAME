import assert from 'node:assert/strict';
import test from 'node:test';
import { CollisionEvent, resolveVehicleCollisions } from '../src/simulation/CollisionWorld';
import { createVehicleState } from '../src/simulation/VehicleModel';
import { buildCircularTrackData } from './helpers';

test('P2-2 side-by-side at 70 m/s touching wheels stays bounded, deterministic, and classifies wheel_side', () => {
  const { track } = buildCircularTrackData(400, 360);

  const runScenario = () => {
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
      startLateralOffsetM: 0,
    });

    // Align both facing +Z at 70 m/s, approaching laterally by 6 m/s (wheel edge overlap ~1.72m apart)
    const rx = Math.cos(a.heading);
    const rz = -Math.sin(a.heading);
    const fx = Math.sin(a.heading);
    const fz = Math.cos(a.heading);

    b.x = a.x + rx * 1.65;
    b.z = a.z + rz * 1.65;
    a.vx = fx * 70 + rx * 3.0;
    a.vz = fz * 70 + rz * 3.0;
    b.vx = fx * 70 - rx * 3.0;
    b.vz = fz * 70 - rz * 3.0;
    a.forwardSpeedMs = 70;
    b.forwardSpeedMs = 70;

    const axBefore = a.x;
    const azBefore = a.z;
    const events: CollisionEvent[] = [];
    resolveVehicleCollisions([a, b], events, track.totalLength);
    return { a, b, axBefore, azBefore, events };
  };

  const r1 = runScenario();
  const r2 = runScenario();

  // No teleport and bounded velocity delta
  const dispA = Math.hypot(r1.a.x - r1.axBefore, r1.a.z - r1.azBefore);
  assert.ok(dispA < 0.8, `Expected small separation displacement, got ${dispA}`);
  assert.ok(Math.abs(r1.a.forwardSpeedMs - 70) < 10, 'Forward speed should remain stable');
  assert.equal(r1.events.length, 1);
  assert.equal(r1.events[0].contactKind, 'wheel_side');

  // Strict determinism across identical inputs
  assert.equal(r1.a.x, r2.a.x);
  assert.equal(r1.a.vx, r2.a.vx);
  assert.equal(r1.b.yawRateRadS, r2.b.yawRateRadS);
  assert.equal(r1.events[0].impactSpeedMs, r2.events[0].impactSpeedMs);
});

test('P2-2 rear-end impact classifies body contact, transfers momentum, and leaves 2.3m side-by-side clear', () => {
  const { track } = buildCircularTrackData(400, 360);
  const lead = createVehicleState({
    id: 'lead',
    name: 'Lead',
    color: '#ef4444',
    isPlayer: true,
    eraId: '2026',
    compound: 'Soft',
    track,
    startS: 120,
    startLateralOffsetM: 0,
  });
  const trail = createVehicleState({
    id: 'trail',
    name: 'Trail',
    color: '#22c55e',
    isPlayer: false,
    eraId: '2026',
    compound: 'Soft',
    track,
    startS: 116,
    startLateralOffsetM: 0,
  });

  // Adjacent cars 2.3m apart laterally -> zero phantom collisions
  const rx = Math.cos(lead.heading);
  const rz = -Math.sin(lead.heading);
  const fx = Math.sin(lead.heading);
  const fz = Math.cos(lead.heading);

  trail.x = lead.x + rx * 2.3;
  trail.z = lead.z + rz * 2.3;
  const clearEvents: CollisionEvent[] = [];
  resolveVehicleCollisions([lead, trail], clearEvents, track.totalLength);
  assert.equal(clearEvents.length, 0, 'Side-by-side cars with 2.3m gap should not trigger contact');

  // Rear-end nose-to-tail overlap (4.4m behind center, 5.2m length -> 0.8m overlap)
  trail.x = lead.x - fx * 4.4;
  trail.z = lead.z - fz * 4.4;
  lead.vx = fx * 40;
  lead.vz = fz * 40;
  trail.vx = fx * 58;
  trail.vz = fz * 58;
  const rearEvents: CollisionEvent[] = [];
  resolveVehicleCollisions([lead, trail], rearEvents, track.totalLength);

  assert.equal(rearEvents.length, 1);
  assert.equal(rearEvents[0].contactKind, 'body');
  assert.equal(rearEvents[0].severity, 'severe');
  assert.ok(lead.forwardSpeedMs > 40, 'Lead car accelerates forward from rear impact');
  assert.ok(trail.forwardSpeedMs < 58, 'Trailing car decelerates from rear impact');
  assert.ok(trail.damage.frontWingLoss > 0, 'Rear-end clips front wing');
});
