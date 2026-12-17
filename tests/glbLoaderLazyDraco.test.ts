import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { glbBufferUsesDraco } from '../src/engine/glbCarRig';
import { CAR_LOD_THRESHOLDS } from '../src/rendering/CarAssetContract';

function buildMinimalGlb(jsonPayload: object): ArrayBuffer {
  const jsonText = JSON.stringify(jsonPayload);
  const jsonRaw = Buffer.from(jsonText, 'utf8');
  const paddedLen = (jsonRaw.length + 3) & ~3;
  const totalLen = 12 + 8 + paddedLen;
  const out = Buffer.alloc(totalLen, 0x20);
  out.writeUInt32LE(0x46546c67, 0); // 'glTF'
  out.writeUInt32LE(2, 4);
  out.writeUInt32LE(totalLen, 8);
  out.writeUInt32LE(paddedLen, 12);
  out.writeUInt32LE(0x4e4f534a, 16); // 'JSON'
  jsonRaw.copy(out, 20);
  return out.buffer.slice(out.byteOffset, out.byteOffset + out.byteLength);
}

test('glbBufferUsesDraco returns false on bundled car_own_ip_lod0.glb and true only when KHR_draco_mesh_compression is present', () => {
  const modelPath = path.join(process.cwd(), 'public/models/car_own_ip_lod0.glb');
  const raw = fs.readFileSync(modelPath);
  const ab = raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength);
  assert.equal(glbBufferUsesDraco(ab), false);

  const meshoptOnly = buildMinimalGlb({
    asset: { version: '2.0' },
    extensionsUsed: ['EXT_meshopt_compression', 'KHR_texture_basisu'],
  });
  assert.equal(glbBufferUsesDraco(meshoptOnly), false);

  const dracoUsed = buildMinimalGlb({
    asset: { version: '2.0' },
    extensionsUsed: ['KHR_draco_mesh_compression'],
  });
  assert.equal(glbBufferUsesDraco(dracoUsed), true);

  assert.equal(glbBufferUsesDraco(new ArrayBuffer(8)), false);
});

test('CAR_LOD_THRESHOLDS aligns ~40m rival LOD handover and ~95m far culling distance', () => {
  assert.equal(CAR_LOD_THRESHOLDS.nearMaxM, 40);
  assert.equal(CAR_LOD_THRESHOLDS.midMaxM, 95);
});
