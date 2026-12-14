import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createSeededRng,
  createStreamedRng,
  hashDeterministicFloat,
  mulberry32,
} from '../src/simulation/Rng';

test('mulberry32 and createSeededRng emit identical deterministic sequences per seed', () => {
  const a = mulberry32(424242);
  const b = mulberry32(424242);
  const seqA = Array.from({ length: 16 }, () => a());
  const seqB = Array.from({ length: 16 }, () => b());
  assert.deepEqual(seqA, seqB);
  assert.ok(seqA.every((v) => v >= 0 && v < 1));

  const r1 = createSeededRng(1337);
  const r2 = createSeededRng(1337);
  const r3 = createSeededRng(1338);
  assert.deepEqual(
    Array.from({ length: 10 }, () => r1.int(0, 100)),
    Array.from({ length: 10 }, () => r2.int(0, 100))
  );
  assert.notDeepEqual(
    Array.from({ length: 10 }, () => r1.int(0, 100)),
    Array.from({ length: 10 }, () => r3.int(0, 100))
  );
});

test('createStreamedRng isolates named streams and remains deterministic', () => {
  const s1 = createStreamedRng(990011);
  const s2 = createStreamedRng(990011);

  const rivals1 = Array.from({ length: 8 }, () => s1.rivals.next());
  // Advance weather in s1 only; s1.rivals shouldn't depend on s1.weather
  s1.weather.range(10, 20);
  s1.director.chance(0.5);

  const rivals2 = Array.from({ length: 8 }, () => s2.rivals.next());
  assert.deepEqual(rivals1, rivals2);
  assert.notEqual(s2.weather.next(), s2.rivals.next());
  assert.equal(hashDeterministicFloat(17.5), hashDeterministicFloat(17.5));
});
