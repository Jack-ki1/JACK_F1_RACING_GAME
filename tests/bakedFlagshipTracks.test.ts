import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { CIRCUITS } from '../src/data/circuits';
import {
  auditBakedRoadHeights,
  FLAGSHIP_CIRCUIT_IDS,
  FlagshipTrackJson,
} from '../src/track/BakedTrackFormat';
import { loadValidatedTrack } from '../src/track/TrackLoader';

const REQUIRED_GROUPS = [
  'ASPHALT',
  'KERBS',
  'BARRIERS',
  'RUNOFF',
  'TERRAIN',
  'PIT',
  'STANDS',
  'PROPS',
] as const;

for (const circuitId of FLAGSHIP_CIRCUIT_IDS) {
  test(`P1-8 baked flagship track ${circuitId}: hash parity, scene groups, size <= 8 MB, and 200-pt height audit`, async () => {
    const circuit = CIRCUITS.find((c) => c.id === circuitId);
    assert.ok(circuit, `Circuit ${circuitId} should exist in catalog`);

    const dir = path.join(process.cwd(), 'public', 'tracks', circuitId);
    const jsonPath = path.join(dir, 'track.json');
    const glbPath = path.join(dir, 'scene.glb');
    assert.ok(fs.existsSync(jsonPath), `Missing ${jsonPath}`);
    assert.ok(fs.existsSync(glbPath), `Missing ${glbPath}`);

    const glbBytes = fs.statSync(glbPath).size;
    assert.ok(
      glbBytes <= 8 * 1024 * 1024,
      `${circuitId}/scene.glb size ${(glbBytes / (1024 * 1024)).toFixed(2)} MB exceeds 8 MB`
    );

    const bakedJson = JSON.parse(fs.readFileSync(jsonPath, 'utf8')) as FlagshipTrackJson;
    const loadedTrack = await loadValidatedTrack(circuit);
    assert.equal(loadedTrack.elevationSource, 'baked');
    assert.equal(bakedJson.designHash, loadedTrack.design?.designHash);
    const criticScore = loadedTrack.design?.criticReport?.score ?? 0;
    assert.ok(
      criticScore >= 70,
      `Expected TrackValidator critic score >= 70 for ${circuitId}, got ${criticScore}`
    );

    const rawBuf = fs.readFileSync(glbPath);
    const ab = rawBuf.buffer.slice(rawBuf.byteOffset, rawBuf.byteOffset + rawBuf.byteLength);
    const loader = new GLTFLoader();
    const gltf = await loader.parseAsync(ab, '');

    for (const groupName of REQUIRED_GROUPS) {
      const grp = gltf.scene.getObjectByName(groupName);
      assert.ok(grp, `${circuitId}/scene.glb missing required group "${groupName}"`);
    }

    const asphaltGroup = gltf.scene.getObjectByName('ASPHALT');
    assert.ok(asphaltGroup, 'ASPHALT group missing');
    const audit = auditBakedRoadHeights(asphaltGroup, bakedJson.roadHeightSamples200, 0.05);
    assert.equal(audit.missingHits, 0, `Expected 0 missing ray hits on ${circuitId}`);
    assert.ok(
      audit.maxErrorM <= 0.05,
      `Road height maxErrorM=${audit.maxErrorM}m exceeds 0.05m tolerance for ${circuitId}`
    );
  });
}
