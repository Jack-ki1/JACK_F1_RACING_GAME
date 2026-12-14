import assert from 'node:assert/strict';
import test from 'node:test';
import {
  getHudSnapshot,
  HUD_MIN_PUBLISH_INTERVAL_MS,
  INITIAL_HUD_TELEMETRY,
  publishHudTelemetry,
  resetHudTelemetry,
  subscribeHudStore,
} from '../src/ui/hudStore';

test('P2-5 hudStore enforces <= 30 Hz render throttle while preserving immediate boundary events', () => {
  resetHudTelemetry();
  let notifications = 0;
  const unsub = subscribeHudStore(() => {
    notifications++;
  });

  // Simulate 120 Hz step stream over 1 second (1000 ms) at 8 ms cadence
  let accepted = 0;
  for (let ms = 1000; ms < 2000; ms += 8) {
    const ok = publishHudTelemetry(
      { ...INITIAL_HUD_TELEMETRY, speedKmh: Math.round((ms - 1000) / 4) },
      false,
      ms
    );
    if (ok) accepted++;
  }

  assert.ok(
    accepted <= 30 && accepted >= 25,
    `Expected <= 30 Hz publish rate over 1s window, got ${accepted} (${HUD_MIN_PUBLISH_INTERVAL_MS}ms interval)`
  );
  assert.equal(notifications, accepted);
  assert.ok(getHudSnapshot().speedKmh > 0);

  // Forced immediate update always bypasses interval throttle
  const forced = publishHudTelemetry(
    { ...INITIAL_HUD_TELEMETRY, speedKmh: 333, raceStarted: false },
    true,
    2001
  );
  assert.equal(forced, true);
  assert.equal(getHudSnapshot().speedKmh, 333);

  unsub();
  resetHudTelemetry();
});
