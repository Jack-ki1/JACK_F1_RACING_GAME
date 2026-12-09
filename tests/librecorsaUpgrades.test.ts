import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { TrackEvolutionField } from '../src/simulation/TrackEvolution';
import {
  applyGpuTireDeformation,
  computeTireContactPatchParams,
} from '../src/rendering/CarAssetContract';

test('computeTireContactPatchParams produces bounded physical contact-patch compression, sidewall bulge, and lateral shear', () => {
  const airborne = computeTireContactPatchParams(0, 0);
  assert.equal(airborne.verticalCompressM, 0);
  assert.equal(airborne.sidewallBulgeM, 0);
  assert.equal(airborne.lateralShiftM, 0);

  const staticLoad = computeTireContactPatchParams(1950, 0);
  assert.ok(staticLoad.verticalCompressM > 0.004 && staticLoad.verticalCompressM < 0.015);
  assert.ok(staticLoad.sidewallBulgeM > 0 && staticLoad.sidewallBulgeM < staticLoad.verticalCompressM);
  assert.equal(staticLoad.lateralShiftM, 0);

  const heavyLoad = computeTireContactPatchParams(5200, 0.85);
  assert.ok(heavyLoad.verticalCompressM > staticLoad.verticalCompressM);
  assert.ok(heavyLoad.verticalCompressM <= 0.022);
  assert.ok(heavyLoad.sidewallBulgeM <= 0.016);
  assert.ok(heavyLoad.lateralShiftM > 0 && heavyLoad.lateralShiftM <= 0.014);

  const oppositeSlip = computeTireContactPatchParams(3200, -0.75);
  assert.ok(oppositeSlip.lateralShiftM < 0 && oppositeSlip.lateralShiftM >= -0.014);
});

test('applyGpuTireDeformation binds GPU tire shader hook and preserves rigid rim separation', () => {
  const tireMat = new THREE.MeshStandardMaterial({ color: 0x16171a, roughness: 0.84 });
  const uniforms = applyGpuTireDeformation(tireMat, {
    tireRadiusM: 0.36,
    rimRadiusM: 0.228,
  });

  assert.equal(tireMat.customProgramCacheKey(), 'gpu-tire-deform-v1');
  assert.equal(typeof tireMat.onBeforeCompile, 'function');
  assert.equal(uniforms.uTireRadius.value, 0.36);
  assert.equal(uniforms.uRimRadius.value, 0.228);
  tireMat.dispose();
});

test('TrackEvolutionField dries the racing groove over repeated Wet passes and yields higher on-line grip', () => {
  const evo = new TrackEvolutionField();
  evo.reset('Wet');

  const query = { gripMultiplier: 1, rubberPct: 0, grooveBonusPct: 0, drynessPct: 0 };
  const initialGroove = evo.sampleSurface(0.25, 0.5, { ...query });
  assert.equal(initialGroove.drynessPct, 0);

  // Simulate 20 cars circulating over 18 laps across the racing line
  for (let pass = 0; pass < 320; pass++) {
    for (let bin = 0; bin < 256; bin++) {
      evo.recordCarPass((bin + 0.5) / 256, 0.6, 82, 0.14, 0.2);
    }
  }

  const driedGroove = evo.sampleSurface(0.25, 0.5, { ...query });
  const wetOffline = evo.sampleSurface(0.25, 5.8, { ...query });

  assert.ok(driedGroove.drynessPct > 25, `expected racing groove to dry, got ${driedGroove.drynessPct}%`);
  assert.ok(
    driedGroove.gripMultiplier > wetOffline.gripMultiplier,
    `expected dried groove grip (${driedGroove.gripMultiplier}) > wet off-line (${wetOffline.gripMultiplier})`
  );
});
