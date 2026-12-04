import assert from 'node:assert/strict';
import test from 'node:test';
import {
  advanceLapTiming,
  computeTheoreticalBestMs,
  createInitialTimingState,
} from '../src/domain/timing';

test('timing transitions out-lap cleanly and scores S1, S2, S3 + personal best', () => {
  const state = createInitialTimingState(null, [null, null, null], true);
  assert.equal(state.isOutLap, true);

  // Cross start line out of out-lap at 20_000 ms
  const outRes = advanceLapTiming(state, 20_000, 0.96, 0.02, 55, true);
  assert.equal(outRes.lapCompleted, false);
  assert.equal(state.isOutLap, false);
  assert.equal(state.lapNumber, 1);

  // Pass S1 at +24_000 ms
  const s1Res = advanceLapTiming(state, 44_000, 0.31, 0.35, 65, true);
  assert.equal(s1Res.sectorCompleted, 1);
  assert.equal(state.sectors[0].timeMs, 24_000);
  assert.equal(state.sectors[0].delta, 'purple');

  // Pass S2 at +26_000 ms (50_000 ms total)
  const s2Res = advanceLapTiming(state, 70_000, 0.65, 0.69, 68, true);
  assert.equal(s2Res.sectorCompleted, 2);
  assert.equal(state.sectors[1].timeMs, 26_000);
  assert.equal(state.sectors[1].delta, 'purple');

  // Complete flying lap 1 at 95_000 ms (lap = 75_000 ms -> S3 = 25_000 ms)
  const lapRes = advanceLapTiming(state, 95_000, 0.97, 0.01, 72, true);
  assert.equal(lapRes.lapCompleted, true);
  assert.equal(lapRes.newPersonalBest, true);
  assert.equal(lapRes.completedLapMs, 75_000);
  assert.equal(state.bestLapMs, 75_000);
  assert.deepEqual(state.bestSectorsMs, [24_000, 26_000, 25_000]);
  assert.equal(state.theoreticalBestMs, 75_000);
});

test('timing ignores personal best update on invalidated lap and computes theoretical best', () => {
  const state = createInitialTimingState(80_000, [26_000, 27_000, 27_000], false);
  state.lapInvalid = true;
  advanceLapTiming(state, 25_000, 0.3, 0.35, 60, true);
  advanceLapTiming(state, 51_000, 0.64, 0.68, 60, true);
  const res = advanceLapTiming(state, 74_000, 0.96, 0.02, 60, true);

  assert.equal(res.lapCompleted, true);
  assert.equal(res.newPersonalBest, false);
  assert.equal(state.bestLapMs, 80_000);
  assert.equal(computeTheoreticalBestMs([24_000, 25_500, 26_500]), 76_000);
});
