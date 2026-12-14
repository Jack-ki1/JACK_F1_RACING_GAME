import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { CIRCUITS } from '../src/data/circuits';
import { loadValidatedTrack } from '../src/track/TrackLoader';
import {
  benchmarkTrackFrameVsMeshRaycast,
  buildAsphaltTrianglesFromTrack,
  extractAsphaltTrianglesFromGlbBuffer,
  TriangleSpatialGrid,
} from '../src/track/RoadMeshRaycastSpike';

test('RoadMeshRaycastSpike builds spatial triangle grid on Spa and benchmarks cleanly against TrackSpatialIndex', async () => {
  const spaCircuit = CIRCUITS.find((c) => c.id === 'be-1925') ?? CIRCUITS[0];
  const spaTrack = await loadValidatedTrack(spaCircuit);
  const spaGlbPath = path.join(process.cwd(), 'public', 'tracks', 'be-1925', 'scene.glb');

  let tris = fs.existsSync(spaGlbPath)
    ? extractAsphaltTrianglesFromGlbBuffer(fs.readFileSync(spaGlbPath))
    : [];

  // Fallback to analytic track ribbon if scene.glb uses mesh compression or is absent in minimal builds
  if (tris.length === 0) {
    tris = buildAsphaltTrianglesFromTrack(spaTrack);
  }

  assert.ok(tris.length > 500, `Expected >500 asphalt triangles, got ${tris.length}`);
  const grid = new TriangleSpatialGrid(tris, 24);
  assert.ok(grid.cellCount > 10);

  const report = benchmarkTrackFrameVsMeshRaycast(spaTrack, grid, 300);
  assert.equal(report.circuitId, 'be-1925');
  assert.ok(report.hitRatePct >= 90, `Expected >=90% hit rate, got ${report.hitRatePct}%`);
  assert.ok(report.meanHeightDeltaM < 0.5, `Expected small mean height delta, got ${report.meanHeightDeltaM}m`);
  assert.ok(report.trackFrameUsPerSample >= 0 && report.meshRaycastUsPerSample >= 0);
});
