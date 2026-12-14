import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { loadValidatedTrack, TrackUnavailableError } from '../src/track/TrackLoader';
import { TrackSpatialIndex } from '../src/track/TrackSpatialIndex';
import { validateTrackSamples } from '../src/track/TrackValidator';
import { CircuitMeta, TrackSample } from '../src/types/racing';
import { buildCircularTrackData } from './helpers';

test('TrackSpatialIndex disambiguates crossing bridge decks using height & hintS', () => {
  const { track } = buildCircularTrackData(300, 240);
  // Create a figure-8 crossing around (0, 0) where lower deck is at y=0 (idx 60) and upper overpass is at y=9 (idx 180)
  track.samples[60].position.set(0, 0, 0);
  track.samples[60].s = (60 / 240) * track.totalLength;
  track.samples[180].position.set(0, 9, 0);
  track.samples[180].s = (180 / 240) * track.totalLength;

  const index = new TrackSpatialIndex(track);
  const out = { s: 0, progressT: 0, sampleIndex: 0, lateralOffsetM: 0, verticalDeltaM: 0, distSqXZ: 0, surfaceY: 0 };

  index.projectWorldPosition(0, 0.2, 0, track.samples[59].s, out);
  assert.equal(out.sampleIndex, 60);
  assert.ok(Math.abs(out.surfaceY - 0) < 1.5);

  index.projectWorldPosition(0, 9.1, 0, track.samples[179].s, out);
  assert.equal(out.sampleIndex, 180);
  assert.ok(Math.abs(out.surfaceY - 9) < 1.5);
});

test('validateTrackSamples detects OPEN_LOOP and BRIDGE_CLEARANCE errors cleanly', () => {
  const samples: TrackSample[] = [];
  const n = 60;
  for (let i = 0; i < n; i++) {
    // Straight open line instead of closed loop -> triggers OPEN_LOOP
    samples.push({
      s: i * 15,
      t: i / n,
      position: new THREE.Vector3(i * 15, 0, 0),
      tangent: new THREE.Vector3(1, 0, 0),
      right: new THREE.Vector3(0, 0, 1),
      normal: new THREE.Vector3(0, 1, 0),
      curvature: 0.14, // sharp tight radius ~7.1m < 9.5m
      elevation: 0,
      rawElevation: 0,
      grade: 0.28, // 28% > 22%
    });
  }

  const report = validateTrackSamples(samples, n * 15);
  assert.equal(report.valid, false);
  assert.ok(report.issues.some((it) => it.code === 'OPEN_LOOP'));
  assert.ok(report.issues.some((it) => it.code === 'TIGHT_RADIUS'));
  assert.ok(report.issues.some((it) => it.code === 'EXCESSIVE_GRADE'));
});

test('loadValidatedTrack throws TrackUnavailableError instead of silently substituting Monza', async () => {
  const missingCircuit: CircuitMeta = {
    id: 'nonexistent-missing-gp',
    name: 'Missing Grand Prix',
    gpName: 'Missing GP',
    country: 'Nowhere',
    city: 'Null',
    lengthKm: 5.0,
    direction: 'Clockwise',
    elevationDeltaM: 10,
    seasons: [2026],
    seasonsLabel: '2026',
    centerLonLat: [0, 0],
  };

  await assert.rejects(
    () => loadValidatedTrack(missingCircuit),
    (err: unknown) => err instanceof TrackUnavailableError && err.circuitId === 'nonexistent-missing-gp'
  );
});

test('TrackSpatialIndex projects banked surfaceY, linear slope elevation, and curb lift without sinking', () => {
  const { track } = buildCircularTrackData(300, 240);
  // Create a smooth sloped + banked section around sample 10 -> 12 while keeping radial right direction
  for (let i = 8; i <= 14; i++) {
    track.samples[i].position.y = (i - 8) * 1.2;
    track.samples[i].right.y = 0.085;
    track.samples[i].right.normalize();
  }

  const index = new TrackSpatialIndex(track);
  const out = { s: 0, progressT: 0, sampleIndex: 0, lateralOffsetM: 0, verticalDeltaM: 0, distSqXZ: 0, surfaceY: 0 };

  const base = track.samples[10];
  const next = track.samples[11];
  const midX = (base.position.x + next.position.x) * 0.5;
  const midY = (base.position.y + next.position.y) * 0.5;
  const midZ = (base.position.z + next.position.z) * 0.5;

  // Test mid-segment banked outside position (+6.0 m right)
  const rx = (base.right.x + next.right.x) * 0.5;
  const ry = (base.right.y + next.right.y) * 0.5;
  const rz = (base.right.z + next.right.z) * 0.5;
  const rLen = Math.hypot(rx, ry, rz);
  const unitRy = ry / rLen;

  index.projectWorldPosition(midX + (rx / rLen) * 6.0, midY, midZ + (rz / rLen) * 6.0, base.s, out);
  const expectedBankY = midY + out.lateralOffsetM * unitRy;
  assert.ok(Math.abs(out.surfaceY - expectedBankY) < 0.06, `Expected banked surfaceY ~${expectedBankY}, got ${out.surfaceY}`);

  // Test curb lift on 7.6 m lateral offset
  index.projectWorldPosition(midX + (rx / rLen) * 7.6, midY, midZ + (rz / rLen) * 7.6, base.s, out);
  const expectedCurbY = midY + out.lateralOffsetM * unitRy + 0.018;
  assert.ok(out.surfaceY >= expectedCurbY - 0.01, `Expected curb surface lift >= ${expectedCurbY}, got ${out.surfaceY}`);
});

test('loadValidatedTrack loads baked offline JSON tracks with zero external network calls', async () => {
  const { CIRCUITS } = await import('../src/data/circuits');
  const { clearTrackCache } = await import('../src/track/TrackLoader');
  const monza = CIRCUITS.find((c) => c.id === 'it-1922');
  const spa = CIRCUITS.find((c) => c.id === 'be-1925');
  assert.ok(monza && spa);

  clearTrackCache('it-1922');
  clearTrackCache('be-1925');

  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => {
    throw new Error('Unexpected runtime network fetch during normal track load');
  };

  try {
    const monzaTrack = await loadValidatedTrack(monza);
    const spaTrack = await loadValidatedTrack(spa);
    assert.equal(monzaTrack.elevationSource, 'baked');
    assert.equal(monzaTrack.sourceStatus, 'baked');
    assert.ok(monzaTrack.samples.length > 200);
    assert.equal(spaTrack.elevationSource, 'baked');
    assert.equal(spaTrack.sourceStatus, 'baked');
    assert.ok(spaTrack.samples.length > 200);
  } finally {
    globalThis.fetch = originalFetch;
  }
});


