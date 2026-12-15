import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const TRACKS_DIR = path.join(ROOT, 'public', 'tracks');
const MODELS_DIR = path.join(ROOT, 'public', 'models');
const AUDIO_DIR = path.join(ROOT, 'public', 'audio');
const BASIS_DIR = path.join(ROOT, 'public', 'basis');
const TRACK_PBR_DIR = path.join(ROOT, 'public', 'textures', 'track-pbr');

const BUDGET_HERO_CAR_BYTES = 4 * 1024 * 1024;
const BUDGET_FLAGSHIP_TRACK_BYTES = 8 * 1024 * 1024;
const BUDGET_AUDIO_TOTAL_BYTES = 6 * 1024 * 1024;
const BUDGET_TRACK_PBR_TOTAL_BYTES = 14 * 1024 * 1024;

function run() {
  let failed = false;

  // 1. Basis KTX2 transcoder
  const basisJs = path.join(BASIS_DIR, 'basis_transcoder.js');
  const basisWasm = path.join(BASIS_DIR, 'basis_transcoder.wasm');
  if (!fs.existsSync(basisJs) || !fs.existsSync(basisWasm)) {
    console.error('[assets:check] Missing Basis transcoder files in public/basis/');
    failed = true;
  } else {
    console.log('[assets:check] Basis transcoder: OK');
  }

  // 2. Baked GP tracks
  if (!fs.existsSync(TRACKS_DIR)) {
    console.error('[assets:check] Missing public/tracks/ directory');
    failed = true;
  } else {
    const jsonTracks = fs
      .readdirSync(TRACKS_DIR)
      .filter((f) => f.endsWith('.json'));
    if (jsonTracks.length < 25) {
      console.error(`[assets:check] Expected >= 25 baked tracks in public/tracks/, found ${jsonTracks.length}`);
      failed = true;
    } else {
      console.log(`[assets:check] Baked GP track centerlines: ${jsonTracks.length} JSON files`);
    }

    const subdirs = fs
      .readdirSync(TRACKS_DIR, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => d.name);

    for (const dir of subdirs) {
      const glbPath = path.join(TRACKS_DIR, dir, 'scene.glb');
      if (fs.existsSync(glbPath)) {
        const bytes = fs.statSync(glbPath).size;
        const mb = (bytes / (1024 * 1024)).toFixed(2);
        if (bytes > BUDGET_FLAGSHIP_TRACK_BYTES) {
          console.error(`[assets:check] Flagship track scene ${dir}/scene.glb exceeds 8 MB (${mb} MB)`);
          failed = true;
        } else {
          console.log(`[assets:check] Flagship track scene ${dir}/scene.glb: ${mb} MB (<= 8 MB)`);
        }
      }
    }
  }

  // 3. Track PBR surface pack (local/offline-safe textures, loaded on race entry)
  const requiredTrackPbr = [
    'asphalt_diff.jpg', 'asphalt_nor.jpg', 'asphalt_rough.jpg',
    'grass_diff.jpg', 'grass_nor.jpg', 'grass_rough.jpg',
    'gravel_diff.jpg', 'gravel_nor.jpg', 'gravel_rough.jpg',
    'concrete_diff.jpg', 'concrete_nor.jpg', 'concrete_rough.jpg',
  ];
  let trackPbrTotal = 0;
  let trackPbrComplete = true;
  for (const file of requiredTrackPbr) {
    const filePath = path.join(TRACK_PBR_DIR, file);
    if (!fs.existsSync(filePath)) {
      console.error(`[assets:check] Missing track PBR texture: public/textures/track-pbr/${file}`);
      failed = true;
      trackPbrComplete = false;
      continue;
    }
    const bytes = fs.statSync(filePath).size;
    const header = Buffer.alloc(2);
    const fd = fs.openSync(filePath, 'r');
    fs.readSync(fd, header, 0, 2, 0);
    fs.closeSync(fd);
    if (bytes < 8 * 1024 || header[0] !== 0xff || header[1] !== 0xd8) {
      console.error(`[assets:check] Invalid or unexpectedly small JPEG: ${file}`);
      failed = true;
      trackPbrComplete = false;
      continue;
    }
    trackPbrTotal += bytes;
  }
  const trackPbrMb = (trackPbrTotal / (1024 * 1024)).toFixed(2);
  if (trackPbrComplete && trackPbrTotal > BUDGET_TRACK_PBR_TOTAL_BYTES) {
    console.error(`[assets:check] Track PBR pack exceeds 14 MB budget: ${trackPbrMb} MB`);
    failed = true;
  } else if (trackPbrComplete) {
    console.log(`[assets:check] Track PBR surfaces: ${requiredTrackPbr.length} JPEG maps, ${trackPbrMb} MB (<= 14 MB)`);
  }

  // 4. Car models & manifest
  const manifestPath = path.join(MODELS_DIR, 'manifest.json');
  if (!fs.existsSync(manifestPath)) {
    console.error('[assets:check] Missing public/models/manifest.json');
    failed = true;
  } else {
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    if (manifest.lod0) {
      const lod0Path = path.join(ROOT, 'public', manifest.lod0.replace(/^\//, ''));
      if (!fs.existsSync(lod0Path)) {
        console.error(`[assets:check] manifest.lod0 points to missing file: ${manifest.lod0}`);
        failed = true;
      } else {
        const bytes = fs.statSync(lod0Path).size;
        const mb = (bytes / (1024 * 1024)).toFixed(2);
        if (bytes > BUDGET_HERO_CAR_BYTES) {
          console.error(`[assets:check] Car LOD0 exceeds 4 MB budget: ${mb} MB`);
          failed = true;
        } else {
          console.log(`[assets:check] Car LOD0: ${mb} MB (<= 4 MB)`);
        }
      }
    } else {
      const fallbackPath = path.join(MODELS_DIR, 'car_model.glb');
      const mb = fs.existsSync(fallbackPath)
        ? (fs.statSync(fallbackPath).size / (1024 * 1024)).toFixed(2)
        : 'missing';
      console.log(
        `[assets:check] Car manifest uses fallback car_model.glb (${mb} MB); run "npm run assets:car" with @gltf-transform/cli to emit compressed <= 4 MB LOD0/1/2`
      );
    }
  }

  // 5. Optional audio pack budget check
  if (fs.existsSync(AUDIO_DIR)) {
    const audioFiles = fs
      .readdirSync(AUDIO_DIR)
      .filter((f) => /\.(opus|ogg|webm|mp3|wav)$/i.test(f));
    let audioTotal = 0;
    for (const f of audioFiles) {
      audioTotal += fs.statSync(path.join(AUDIO_DIR, f)).size;
    }
    const mb = (audioTotal / (1024 * 1024)).toFixed(2);
    if (audioTotal > BUDGET_AUDIO_TOTAL_BYTES) {
      console.error(`[assets:check] public/audio exceeds 6 MB budget: ${mb} MB`);
      failed = true;
    } else {
      console.log(`[assets:check] Audio samples (${audioFiles.length} files): ${mb} MB (<= 6 MB)`);
    }
  } else {
    console.log('[assets:check] public/audio not populated (procedural oscillator fallback active)');
  }

  if (failed) process.exit(1);
  console.log('[assets:check] All asset pipeline checks passed.');
}

run();
