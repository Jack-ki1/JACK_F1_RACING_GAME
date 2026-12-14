import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { CIRCUITS } from '../src/data/circuits';
import {
  buildDailyChallengeConfig,
  isValidDailyKey,
  parseDailyQueryParam,
} from '../src/domain/dailyChallenge';
import { F1PhysicsController } from '../src/engine/carPhysics';
import { TrackSample, TrackData } from '../src/types/racing';

function makeSyntheticCircleTrack(radius = 220, count = 120): TrackData {
  const pts: THREE.Vector3[] = [];
  const samples: TrackSample[] = [];
  const totalLength = 2 * Math.PI * radius;

  for (let i = 0; i < count; i++) {
    const t = i / count;
    const angle = t * Math.PI * 2;
    const x = Math.cos(angle) * radius;
    const z = Math.sin(angle) * radius;
    pts.push(new THREE.Vector3(x, 0, z));
  }
  const curve = new THREE.CatmullRomCurve3(pts, true);

  for (let i = 0; i < count; i++) {
    const t = i / count;
    const angle = t * Math.PI * 2;
    const tangent = new THREE.Vector3(-Math.sin(angle), 0, Math.cos(angle)).normalize();
    const normal = new THREE.Vector3(0, 1, 0);
    const right = new THREE.Vector3().crossVectors(tangent, normal).normalize();
    samples.push({
      s: t * totalLength,
      t,
      position: new THREE.Vector3(Math.cos(angle) * radius, 0, Math.sin(angle) * radius),
      tangent,
      right,
      normal,
      curvature: 1 / radius,
      elevation: 0,
      rawElevation: 0,
      grade: 0,
    });
  }

  return {
    circuit: CIRCUITS[0],
    curve,
    samples,
    totalLength,
    minElevationM: 0,
    maxElevationM: 0,
    elevationDeltaM: 0,
    bounds: {
      minX: -radius,
      maxX: radius,
      minZ: -radius,
      maxZ: radius,
      centerX: 0,
      centerZ: 0,
      radius,
    },
    elevationSource: 'procedural',
  };
}

test('Daily Challenge builds deterministic identical config for any UTC date key', () => {
  const a = buildDailyChallengeConfig('2026-12-11');
  const b = buildDailyChallengeConfig('2026-12-11');
  assert.equal(a.seed, b.seed);
  assert.equal(a.circuit.id, b.circuit.id);
  assert.deepEqual(a.raceConfig, b.raceConfig);
  assert.equal(a.shareUrlPath, '/?daily=2026-12-11');

  assert.equal(isValidDailyKey('2026-12-11'), true);
  assert.equal(isValidDailyKey('bad-date'), false);
  assert.equal(parseDailyQueryParam('?daily=2026-12-11'), '2026-12-11');
  assert.equal(parseDailyQueryParam('?daily=invalid'), null);
});

test('F1PhysicsController updates ghost car pose/progress when lapRecord has ghostFrames and hides when disabled', () => {
  const track = makeSyntheticCircleTrack();
  const physics = new F1PhysicsController();
  physics.attachTrack(track, false, 'timetrial', 1, 'Soft');

  physics.lapRecord = {
    bestLapMs: 42000,
    bestSectorsMs: [14000, 14000, 14000],
    ghostFrames: [
      { t: 0, x: 220, y: 0, z: 0, qx: 0, qy: 0, qz: 0, qw: 1, wheelSpin: 0, steerAngle: 0 },
      { t: 1.0, x: 0, y: 0, z: 220, qx: 0, qy: 0.707, qz: 0, qw: 0.707, wheelSpin: 4, steerAngle: 0.1 },
    ],
  };

  physics.isOutLap = false;
  physics.currentLapMs = 500;
  physics.ghostEnabled = true;
  physics.updateGhostPlayback();

  assert.equal(physics.ghostVisible, true);
  assert.ok(physics.ghostProgressT !== null);
  assert.ok(physics.ghostPosition.x > 50 && physics.ghostPosition.z > 50);

  physics.ghostEnabled = false;
  physics.updateGhostPlayback();
  assert.equal(physics.ghostVisible, false);
  assert.equal(physics.ghostProgressT, null);
});
