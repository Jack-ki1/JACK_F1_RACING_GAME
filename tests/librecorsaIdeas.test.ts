import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { DEFAULT_SETTINGS } from '../src/persistence/schema';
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

test('CameraRig places Chase, T-Cam (Nose), close rear Deep, and In-Vehicle cockpit above a +Z car', () => {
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
  const inVehicle = place('In-Vehicle');

  assert.ok(chase.dz <= -4.5 && chase.dz >= -6.5, `Chase should match LibreCorsa nearChase behind the car, dz=${chase.dz.toFixed(2)}`);
  assert.ok(nose.dz < -0.15 && nose.dz > -1.0 && nose.dy > 0.9 && nose.dy < 1.5, `Nose should match LibreCorsa T-Cam, dz=${nose.dz.toFixed(2)}, dy=${nose.dy.toFixed(2)}`);
  assert.ok(
    Math.abs(deep.dz) < Math.abs(chase.dz) && Math.abs(deep.dz) >= 3.0 && Math.abs(deep.dz) <= 4.0,
    `Deep should sit closer than Chase yet clear of the rear wing, deep=${deep.dz.toFixed(2)} chase=${chase.dz.toFixed(2)}`
  );
  assert.ok(chase.fov <= 65 && nose.fov <= 65, 'LibreCorsa Chase/T-Cam should avoid extreme fisheye FOV');
  assert.ok(
    inVehicle.dy > 0.55 && inVehicle.dy < 1.1 && Math.abs(inVehicle.dz) < 0.7,
    `In-Vehicle should sit at driver eye height inside cockpit, dy=${inVehicle.dy.toFixed(2)}, dz=${inVehicle.dz.toFixed(2)}`
  );
  assert.ok(Math.abs(inVehicle.upZ) < 0.1, 'In-Vehicle camera stays horizon-up looking out the windscreen');
});
