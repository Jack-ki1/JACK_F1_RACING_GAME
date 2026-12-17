import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

// Current baseline measured on main (gzipped KiB, level 9):
// - Initial JS chunks referenced in dist/index.html: ~544.3 KB (budget <= 553.3 KB; +5% over 527 KB baseline)
// - Total dist/assets/*.js (including 7-car GLB rigging, lazy Paddock/Garage/HUD modules, TrackWorker, and Vite-emitted Draco/Basis decoder assets): ~814.6 KB
// Long-term target in Part A §6 remains <= 450 KB initial JS.
const BASELINE_INITIAL_GZIP_BYTES = 527 * 1024;
const ALLOWED_INITIAL_GZIP_BYTES = Math.round(BASELINE_INITIAL_GZIP_BYTES * 1.05);

const BASELINE_TOTAL_GZIP_BYTES = 815 * 1024;
const ALLOWED_TOTAL_GZIP_BYTES = Math.round(BASELINE_TOTAL_GZIP_BYTES * 1.05);

function getInitialAssetNames(distDir) {
  const htmlPath = path.join(distDir, 'index.html');
  if (!fs.existsSync(htmlPath)) return new Set();
  const html = fs.readFileSync(htmlPath, 'utf8');
  const names = new Set();
  const re = /\/assets\/([A-Za-z0-9._-]+\.js)/g;
  let match;
  while ((match = re.exec(html)) !== null) {
    names.add(match[1]);
  }
  return names;
}

function run() {
  const distDir = path.join(process.cwd(), 'dist');
  const assetsDir = path.join(distDir, 'assets');
  if (!fs.existsSync(assetsDir)) {
    console.error('dist/assets directory not found. Run "npm run build" first.');
    process.exit(1);
  }

  const files = fs
    .readdirSync(assetsDir)
    .filter((file) => file.endsWith('.js'))
    .sort();

  if (files.length === 0) {
    console.error('No JS bundles found in dist/assets.');
    process.exit(1);
  }

  const initialSet = getInitialAssetNames(distDir);
  let initialGzip = 0;
  let totalRaw = 0;
  let totalGzip = 0;

  for (const file of files) {
    const fullPath = path.join(assetsDir, file);
    const buf = fs.readFileSync(fullPath);
    const gzipLen = zlib.gzipSync(buf, { level: 9 }).byteLength;
    totalRaw += buf.byteLength;
    totalGzip += gzipLen;
    if (initialSet.has(file)) {
      initialGzip += gzipLen;
    }
    const tag = initialSet.has(file) ? '[initial]' : '[async]  ';
    console.log(
      `  ${tag} ${file}: ${(buf.byteLength / 1024).toFixed(1)} KB raw · ${(gzipLen / 1024).toFixed(1)} KB gzip`
    );
  }

  console.log(
    `\nInitial JS: ${(initialGzip / 1024).toFixed(1)} KB gzip (budget <= ${(ALLOWED_INITIAL_GZIP_BYTES / 1024).toFixed(1)} KB gzip; +5% over ${Math.round(BASELINE_INITIAL_GZIP_BYTES / 1024)} KB baseline)`
  );
  console.log(
    `All dist/assets/*.js: ${(totalRaw / 1024).toFixed(1)} KB raw · ${(totalGzip / 1024).toFixed(1)} KB gzip (budget <= ${(ALLOWED_TOTAL_GZIP_BYTES / 1024).toFixed(1)} KB gzip; +5% over ${Math.round(BASELINE_TOTAL_GZIP_BYTES / 1024)} KB baseline)`
  );

  if (initialGzip > ALLOWED_INITIAL_GZIP_BYTES) {
    console.error(
      `Initial JS budget exceeded: ${(initialGzip / 1024).toFixed(1)} KB > ${(ALLOWED_INITIAL_GZIP_BYTES / 1024).toFixed(1)} KB`
    );
    process.exit(1);
  }

  if (totalGzip > ALLOWED_TOTAL_GZIP_BYTES) {
    console.error(
      `Total JS budget exceeded: ${(totalGzip / 1024).toFixed(1)} KB > ${(ALLOWED_TOTAL_GZIP_BYTES / 1024).toFixed(1)} KB`
    );
    process.exit(1);
  }
}

run();
