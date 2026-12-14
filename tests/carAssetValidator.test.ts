import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { getCarRigConfig, validateCarAsset } from '../src/rendering/CarAssetValidator';

function buildCompleteSceneFromRig(rig = getCarRigConfig('jr26')): THREE.Group {
  const root = new THREE.Group();
  const geo = new THREE.BoxGeometry(0.1, 0.1, 0.1);
  const materials = rig.requiredMaterials.map((name) => {
    const m = new THREE.MeshStandardMaterial();
    m.name = name;
    return m;
  });

  for (let i = 0; i < rig.requiredNodes.length; i++) {
    const mesh = new THREE.Mesh(geo, materials[i % materials.length]);
    mesh.name = rig.requiredNodes[i];
    root.add(mesh);
  }
  const extraMatMesh = new THREE.Mesh(geo, materials);
  extraMatMesh.name = 'ALL_MATS_HOLDER';
  root.add(extraMatMesh);
  return root;
}

test('validateCarAsset passes on complete JR-26 rig scene and reports exact missing items on broken config', () => {
  const rig = getCarRigConfig('jr26');
  const complete = buildCompleteSceneFromRig(rig);
  const ok = validateCarAsset(complete, rig);

  assert.equal(ok.valid, true);
  assert.deepEqual(ok.missingNodes, []);
  assert.deepEqual(ok.missingMaterials, []);
  assert.ok(ok.triangleCount > 0);

  const brokenRig = {
    ...rig,
    requiredNodes: [...rig.requiredNodes, 'MISSING_DRS_HINGE', 'MISSING_HALO_NODE'],
    requiredMaterials: [...rig.requiredMaterials, 'MISSING_PAINT_MAT'],
  };
  const broken = validateCarAsset(complete, brokenRig);
  assert.equal(broken.valid, false);
  assert.deepEqual(broken.missingNodes, ['MISSING_DRS_HINGE', 'MISSING_HALO_NODE']);
  assert.deepEqual(broken.missingMaterials, ['MISSING_PAINT_MAT']);
});

test('P3-1 generated own-IP GLBs pass Contract-v1 validateCarAsset and LOD triangle/size budgets', async () => {
  const rig = getCarRigConfig('own_ip');
  const loader = new GLTFLoader();
  const specs = [
    { file: 'car_own_ip_lod0.glb', maxTris: 80000, maxBytes: 4 * 1024 * 1024 },
    { file: 'car_own_ip_lod1.glb', maxTris: 25000, maxBytes: 2 * 1024 * 1024 },
    { file: 'car_own_ip_lod2.glb', maxTris: 6000, maxBytes: 1 * 1024 * 1024 },
  ];

  for (const spec of specs) {
    const glbPath = path.join(process.cwd(), 'public', 'models', spec.file);
    assert.ok(fs.existsSync(glbPath), `Missing ${spec.file}`);
    const bytes = fs.statSync(glbPath).size;
    assert.ok(bytes <= spec.maxBytes, `${spec.file} exceeds byte budget`);

    const raw = fs.readFileSync(glbPath);
    const ab = raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength);
    const gltf = await loader.parseAsync(ab, '');
    const res = validateCarAsset(gltf.scene, rig);
    assert.equal(res.valid, true, `Missing nodes=${res.missingNodes.join(',')} mats=${res.missingMaterials.join(',')}`);
    assert.ok(res.triangleCount <= spec.maxTris, `${spec.file} tris=${res.triangleCount} > ${spec.maxTris}`);
  }
});
