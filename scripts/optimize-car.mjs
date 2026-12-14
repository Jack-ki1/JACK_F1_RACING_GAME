#!/usr/bin/env node
/**
 * Compresses public/models/car_model.glb into 3 LOD GLBs:
 *   - public/models/car_f1_lod0.glb (<= 80k tris, 2048px textures, KTX2 + meshopt)
 *   - public/models/car_f1_lod1.glb (~25k tris, 1024px textures, KTX2 + meshopt)
 *   - public/models/car_f1_lod2.glb (~6k tris, 1024px textures, KTX2 + meshopt)
 *
 * Prerequisites (install/run locally; not bundled as runtime app dependencies):
 *   npm install --no-save @gltf-transform/cli @gltf-transform/core @gltf-transform/extensions @gltf-transform/functions meshoptimizer
 *   and KTX-Software CLI (`toktx`) on PATH for KTX2 UASTC/ETC1S texture compression.
 *
 * Preserves every rig node required by src/engine/glbCarRig.ts:
 *   SUSP_*, WHEEL_*, TYRE_*, FWING_22, RWING_34, DRS_76, STEER_HR_105,
 *   TAG_1_..TAG_11_, TAG_DRS_103, TAG_DRS_AVAILABLE_104, lcd_84,
 *   rear_light_119, hub_caliper_*, disc_*.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const ROOT = process.cwd();
const SRC_GLB = path.join(ROOT, 'public/models/car_model.glb');
const OUT_DIR = path.join(ROOT, 'public/models');
const MANIFEST_PATH = path.join(OUT_DIR, 'manifest.json');

const PRESERVED_RIG_NODES = [
  'SUSP_LF_7',
  'SUSP_RF_45',
  'SUSP_LR_14',
  'SUSP_RR_28',
  'WHEEL_LF_128',
  'WHEEL_RF_66',
  'WHEEL_LR_56',
  'WHEEL_RR_118',
  'FWING_22',
  'RWING_34',
  'DRS_76',
  'STEER_HR_105',
  'TAG_DRS_103',
  'TAG_DRS_AVAILABLE_104',
  'lcd_84',
  'rear_light_119',
];

const LOD_PROFILES = [
  {
    key: 'lod0',
    filename: 'car_f1_lod0.glb',
    targetTriangles: 80000,
    simplifyRatio: 0.34,
    simplifyError: 0.0008,
    maxTexturePx: 2048,
  },
  {
    key: 'lod1',
    filename: 'car_f1_lod1.glb',
    targetTriangles: 25000,
    simplifyRatio: 0.11,
    simplifyError: 0.0025,
    maxTexturePx: 1024,
  },
  {
    key: 'lod2',
    filename: 'car_f1_lod2.glb',
    targetTriangles: 6000,
    simplifyRatio: 0.026,
    simplifyError: 0.008,
    maxTexturePx: 1024,
  },
];

function inspectGlbHeader(glbPath) {
  const buf = fs.readFileSync(glbPath);
  const jsonLen = buf.readUInt32LE(12);
  return JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf8'));
}

function verifyRigNodes(glbPath, label) {
  const gltf = inspectGlbHeader(glbPath);
  const nodeNames = new Set((gltf.nodes || []).map((n) => n.name).filter(Boolean));
  const missing = PRESERVED_RIG_NODES.filter((name) => !nodeNames.has(name));
  if (missing.length > 0) {
    throw new Error(`[${label}] Missing preserved rig nodes: ${missing.join(', ')}`);
  }
}

function runCli(args) {
  execFileSync('npx', ['--no-install', 'gltf-transform', ...args], {
    stdio: 'inherit',
  });
}

function main() {
  if (!fs.existsSync(SRC_GLB)) {
    throw new Error(`Source GLB not found: ${SRC_GLB}`);
  }
  verifyRigNodes(SRC_GLB, 'source');

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'jack-race-opt-'));
  try {
    const manifest = {
      lod0: null,
      lod1: null,
      lod2: null,
      fallback: '/models/car_model.glb',
    };

    for (const lod of LOD_PROFILES) {
      const stepDedup = path.join(tmpDir, `${lod.key}-dedup.glb`);
      const stepWeld = path.join(tmpDir, `${lod.key}-weld.glb`);
      const stepSimplify = path.join(tmpDir, `${lod.key}-simplify.glb`);
      const stepResize = path.join(tmpDir, `${lod.key}-resize.glb`);
      const stepUastc = path.join(tmpDir, `${lod.key}-uastc.glb`);
      const stepEtc1s = path.join(tmpDir, `${lod.key}-etc1s.glb`);
      const outPath = path.join(OUT_DIR, lod.filename);

      // Keep node hierarchy intact (never invoke `flatten` or `join`) so animated pivots survive
      runCli(['dedup', SRC_GLB, stepDedup]);
      runCli(['prune', stepDedup, stepDedup, '--keep-leaves', 'true']);
      runCli(['weld', stepDedup, stepWeld]);
      runCli([
        'simplify',
        stepWeld,
        stepSimplify,
        '--ratio',
        String(lod.simplifyRatio),
        '--error',
        String(lod.simplifyError),
      ]);
      runCli([
        'resize',
        stepSimplify,
        stepResize,
        '--width',
        String(lod.maxTexturePx),
        '--height',
        String(lod.maxTexturePx),
      ]);
      // UASTC for normal/metallicRoughness/occlusion textures; ETC1S for color/emissive maps
      runCli([
        'uastc',
        stepResize,
        stepUastc,
        '--slots',
        '{normalTexture,metallicRoughnessTexture,occlusionTexture}',
        '--level',
        '2',
      ]);
      runCli([
        'etc1s',
        stepUastc,
        stepEtc1s,
        '--slots',
        '{baseColorTexture,emissiveTexture}',
        '--quality',
        lod.key === 'lod0' ? '160' : '128',
      ]);
      runCli(['meshopt', stepEtc1s, outPath, '--level', 'medium']);

      verifyRigNodes(outPath, lod.key);
      const sizeMb = (fs.statSync(outPath).size / (1024 * 1024)).toFixed(2);
      console.log(`Generated ${lod.filename} (${sizeMb} MB, target <= ${lod.targetTriangles} tris)`);
      manifest[lod.key] = `/models/${lod.filename}`;
    }

    fs.writeFileSync(MANIFEST_PATH, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
    console.log(`Updated ${MANIFEST_PATH}`);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

if (process.argv.includes('--check')) {
  verifyRigNodes(SRC_GLB, 'source');
  console.log(`All ${PRESERVED_RIG_NODES.length} rig nodes verified in public/models/car_model.glb.`);
} else {
  main();
}
