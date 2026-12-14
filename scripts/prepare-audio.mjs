import fs from 'node:fs';
import path from 'node:path';

const AUDIO_DIR = path.join(process.cwd(), 'public', 'audio');

function run() {
  if (!fs.existsSync(AUDIO_DIR)) {
    fs.mkdirSync(AUDIO_DIR, { recursive: true });
  }
  const files = fs
    .readdirSync(AUDIO_DIR)
    .filter((f) => /\.(opus|ogg|webm|wav|mp3)$/i.test(f))
    .sort();
  let totalBytes = 0;
  for (const file of files) {
    totalBytes += fs.statSync(path.join(AUDIO_DIR, file)).size;
  }
  console.log(
    `[assets:audio] ${files.length} audio assets in public/audio (${(totalBytes / (1024 * 1024)).toFixed(2)} MB / 6.00 MB max).`
  );
  if (files.length === 0) {
    console.log(
      '[assets:audio] Drop seamless CC0 Opus/OGG loops here (engine_idle, engine_low, engine_mid, engine_high, tire_scrub, wind_rush) or rely on ProceduralAudioEngine synthesis.'
    );
  }
}

run();
