import assert from 'node:assert/strict';
import test from 'node:test';
import { PerfStatsSampler } from '../src/engine/perfStats';
import { runWebGpuSpike } from '../src/rendering/webgpuSpike';

test('PerfStatsSampler computes rolling fps, average frame ms, p95 frame ms, and renderer info without errors', () => {
  const sampler = new PerfStatsSampler();

  // Record 19 frames at 16ms (~60fps) and 1 spike frame at 40ms -> p95 should land on the 40ms spike
  for (let i = 0; i < 19; i++) {
    sampler.recordFrame(16, 2);
  }
  sampler.recordFrame(40, 5);

  const out = sampler.snapshot(true, 142, 95400, 38, 24);
  assert.ok(Math.abs(out.avgFrameMs - 17.2) < 0.05);
  assert.equal(out.p95FrameMs, 40);
  assert.equal(out.fps, Math.round(1000 / 17.2));
  assert.equal(out.simStepsPerFrame, 5);
  assert.equal(out.performanceMode, true);
  assert.equal(out.drawCalls, 142);
  assert.equal(out.triangles, 95400);
  assert.equal(out.geometries, 38);
  assert.equal(out.textures, 24);
});

test('runWebGpuSpike returns structured report with honest [Unknown] markers in headless Node', async () => {
  const report = await runWebGpuSpike();
  assert.equal(report.webgpuSupported, false);
  assert.equal(report.webgl2Supported, false);
  assert.equal(report.limitsMaxTexture2D, '[Unknown]');
  assert.equal(report.webgpuMiniPassMs, '[Unknown]');
  assert.equal(report.webgl2MiniPassMs, '[Unknown]');
  assert.ok(report.parityGaps.length >= 2);
  assert.ok(report.recommendation.includes('WebGLRenderer'));
});
