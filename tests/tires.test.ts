import assert from 'node:assert/strict';
import test from 'node:test';
import { evaluateTirePatch } from '../src/simulation/TireModel';

test('tires lose grip outside optimal thermal window and drop non-linearly below 32% wear cliff', () => {
  const optimal = evaluateTirePatch(
    'Soft', '2026', 'Dry', 'asphalt', 97, 0.8, 3500, 0.08, 0.05, 55, 0.5, false, 1 / 120
  );
  const cold = evaluateTirePatch(
    'Soft', '2026', 'Dry', 'asphalt', 32, 0.8, 3500, 0.08, 0.05, 55, 0.5, false, 1 / 120
  );
  const wornCliff = evaluateTirePatch(
    'Soft', '2026', 'Dry', 'asphalt', 97, 0.14, 3500, 0.08, 0.05, 55, 0.5, false, 1 / 120
  );

  assert.ok(optimal.gripMult > cold.gripMult);
  assert.ok(optimal.gripMult > wornCliff.gripMult * 1.15);
});

test('Hard compound wears slower than Soft, and wet puddles sharply reduce lateral grip', () => {
  const softRes = evaluateTirePatch(
    'Soft', '2026', 'Dry', 'rubber', 94, 0.9, 3200, 0.1, 0.08, 60, 0.9, false, 1 / 120
  );
  const hardRes = evaluateTirePatch(
    'Hard', '2026', 'Dry', 'rubber', 90, 0.9, 3200, 0.1, 0.08, 60, 0.9, false, 1 / 120
  );
  const wetPuddle = evaluateTirePatch(
    'Hard', '2026', 'Wet', 'puddle', 55, 0.9, 3200, 0.1, 0.08, 60, 0.1, false, 1 / 120
  );

  assert.ok(hardRes.wearDelta < softRes.wearDelta);
  assert.ok(softRes.gripMult > hardRes.gripMult);
  assert.ok(wetPuddle.gripMult < hardRes.gripMult * 0.65);
});
