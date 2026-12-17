import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { DEFAULT_SETTINGS } from '../src/persistence/schema';
import { exportLapTraceCsv } from '../src/persistence/exportImport';
import { CameraRig, computeCockpitGForceOffset } from '../src/rendering/CameraRig';
import { CameraMode } from '../src/types/racing';
import { buildCircularTrackData } from './helpers';

test('computeCockpitGForceOffset produces physical braking lunge, launch pullback, apex lead, and speed buffeting', () => {
  const braking = computeCockpitGForceOffset({
    speedMs: 75,
    throttle: 0,
    brake: 1,
    steerAngle: 0.14,
    timeSec: 1.2,
  });
  const accelerating = computeCockpitGForceOffset({
    speedMs: 42,
    throttle: 1,
    brake: 0,
    steerAngle: 0,
    timeSec: 0.4,
  });

  assert.ok(braking.surgeZ > 0.04, `expected positive forward head lunge on braking, got ${braking.surgeZ}`);
  assert.ok(accelerating.surgeZ < -0.02, `expected negative rearward head press on throttle, got ${accelerating.surgeZ}`);
  assert.ok(braking.lateralX > 0 && braking.apexLookX > 0);
  assert.equal(accelerating.buffetY, 0);
  assert.ok(braking.buffetY !== 0);
});

test('CameraRig places LibreCorsa nearChase (Chase), T-Cam (Nose), farChase (Deep), and Overhead above a +Z car', () => {
  const { track } = buildCircularTrackData(320, 360);
  const rig = new CameraRig();
  const camera = new THREE.PerspectiveCamera(60, 16 / 9, 0.15, 5000);
  const pos = new THREE.Vector3(0, 0.2, 0);
  const forward = new THREE.Vector3(0, 0, 1);
  const quat = new THREE.Quaternion();

  const place = (mode: CameraMode) => {
    rig.reset();
    rig.update({
      camera,
      dt: 1 / 60,
      phase: 'racing',
      cameraMode: mode,
      homeOrbitAngle: 0,
      pos,
      forward,
      quat,
      speedMs: 55,
      steerAngle: 0,
      tuning: DEFAULT_SETTINGS.cameraTuning,
      track,
      bodyStyle: 'f1',
      timeSec: 1.0,
    });
    return {
      dx: camera.position.x - pos.x,
      dy: camera.position.y - pos.y,
      dz: camera.position.z - pos.z,
      upZ: camera.up.z,
      fov: camera.fov,
    };
  };

  const chase = place('Chase');
  const nose = place('Nose');
  const deep = place('Deep');
  const overhead = place('Overhead');

  assert.ok(chase.dz <= -4.5 && chase.dz >= -6.5, `Chase should match LibreCorsa nearChase behind the car, dz=${chase.dz.toFixed(2)}`);
  assert.ok(nose.dz < -0.15 && nose.dz > -1.0 && nose.dy > 0.9 && nose.dy < 1.5, `Nose should match LibreCorsa T-Cam, dz=${nose.dz.toFixed(2)}, dy=${nose.dy.toFixed(2)}`);
  assert.ok(deep.dz < chase.dz - 1.5, `Deep should match LibreCorsa farChase behind nearChase, deep=${deep.dz.toFixed(2)} chase=${chase.dz.toFixed(2)}`);
  assert.ok(chase.fov <= 65 && nose.fov <= 65, 'LibreCorsa Chase/T-Cam should avoid extreme fisheye FOV');
  assert.ok(overhead.dy > 5, `Overhead should sit above the car, dy=${overhead.dy.toFixed(2)}`);
  assert.ok(Math.hypot(overhead.dx, overhead.dz) < 1.2, 'Overhead stays over the car, not off to the side');
  assert.ok(overhead.upZ > 0.9, 'Overhead uses the car forward as screen-up so the nose points up');
});

test('exportLapTraceCsv produces valid MoTeC-style CSV headers and formatted telemetry rows', () => {
  const csv = exportLapTraceCsv('monza,gp', '2026', [
    {
      tNorm: 0.125,
      elapsedMs: 12345,
      speedKmh: 312.4,
      throttle: 0.985,
      brake: 0,
      gear: 8,
      ersActive: true,
      drsOpen: true,
    },
    {
      tNorm: 0.25,
      elapsedMs: 22100,
      speedKmh: 94.2,
      throttle: 0,
      brake: 0.92,
      gear: 2,
      ersActive: false,
      drsOpen: false,
    },
  ]);

  const lines = csv.split('\n');
  assert.equal(lines.length, 3);
  assert.equal(
    lines[0],
    'circuit_id,era_id,lap_progress_norm,elapsed_s,speed_kmh,throttle_pct,brake_pct,gear,ers_active,drs_open'
  );
  assert.equal(lines[1], 'monza_gp,2026,0.1250,12.345,312,98.5,0.0,8,1,1');
  assert.equal(lines[2], 'monza_gp,2026,0.2500,22.100,94,0.0,92.0,2,0,0');
});
