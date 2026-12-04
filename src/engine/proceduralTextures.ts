import * as THREE from 'three';
import { getDeviceProfile, getRecommendedAnisotropy } from './deviceProfile';

export interface ProceduralTexturePack {
  asphaltMap: THREE.CanvasTexture;
  asphaltNormalMap: THREE.CanvasTexture;
  asphaltRoughnessMap: THREE.CanvasTexture;
  curbMap: THREE.CanvasTexture;
  barrierMap: THREE.CanvasTexture;
  tecproMap: THREE.CanvasTexture;
  catchFenceMap: THREE.CanvasTexture;
  chevronMap: THREE.CanvasTexture;
  paintedRunoffMap: THREE.CanvasTexture;
  grassMap: THREE.CanvasTexture;
  sandMap: THREE.CanvasTexture;
  gravelMap: THREE.CanvasTexture;
  vergeMap: THREE.CanvasTexture;
  rockCliffMap: THREE.CanvasTexture;
  dirtWearMap: THREE.CanvasTexture;
  carbonMap: THREE.CanvasTexture;
  wheelSpokeMap: THREE.CanvasTexture;
  wheelCoverMap: THREE.CanvasTexture;
  brakeDiscMap: THREE.CanvasTexture;
  startFinishMap: THREE.CanvasTexture;
  bannerMap: THREE.CanvasTexture;
  pitBuildingMap: THREE.CanvasTexture;
  cityFacadeMap: THREE.CanvasTexture;
  tireSidewallMap: THREE.CanvasTexture;
  tireGroovedMap: THREE.CanvasTexture;
  board200Map: THREE.CanvasTexture;
  board150Map: THREE.CanvasTexture;
  board100Map: THREE.CanvasTexture;
  board50Map: THREE.CanvasTexture;
  drsBoardMap: THREE.CanvasTexture;
  marshalSignMap: THREE.CanvasTexture;
  contactShadowMap: THREE.CanvasTexture;
  particleMap: THREE.CanvasTexture;
  dispose: () => void;
}

// Pre-computed LUTs for mobile-fast texture synthesis
const LUT_SIZE = 4096;
const LUT_MASK = LUT_SIZE - 1;
const NOISE_FLOAT_LUT = new Float32Array(LUT_SIZE);
const NOISE_BYTE_LUT = new Uint8Array(LUT_SIZE);
{
  let s = 1337;
  for (let i = 0; i < LUT_SIZE; i++) {
    s = (s * 16807) % 2147483647;
    const f = (s - 1) / 2147483646;
    NOISE_FLOAT_LUT[i] = f;
    NOISE_BYTE_LUT[i] = (f * 255) | 0;
  }
}

// 2D Sobel Normal LUT (65x65 quantized slope -> packed RGB normal bytes, zero Math.hypot in pixel loops)
const SOBEL_BINS = 65;
const SOBEL_HALF = 32;
const SOBEL_NORMAL_LUT = new Uint8Array(SOBEL_BINS * SOBEL_BINS * 3);
for (let iy = 0; iy < SOBEL_BINS; iy++) {
  const dy = ((iy - SOBEL_HALF) / SOBEL_HALF) * 1.45;
  for (let ix = 0; ix < SOBEL_BINS; ix++) {
    const dx = ((ix - SOBEL_HALF) / SOBEL_HALF) * 1.45;
    const invLen = 1 / Math.hypot(dx, dy, 1);
    const off = (iy * SOBEL_BINS + ix) * 3;
    SOBEL_NORMAL_LUT[off] = ((dx * invLen * 0.5 + 0.5) * 255) | 0;
    SOBEL_NORMAL_LUT[off + 1] = ((dy * invLen * 0.5 + 0.5) * 255) | 0;
    SOBEL_NORMAL_LUT[off + 2] = ((invLen * 0.5 + 0.5) * 255) | 0;
  }
}

// 256-entry Radial Falloff Alpha LUTs for Contact Shadow & Particle Sprites
const SHADOW_RADIAL_LUT = new Uint8Array(256);
const PARTICLE_RADIAL_LUT = new Uint8Array(256);
for (let i = 0; i < 256; i++) {
  const r = Math.sqrt(i / 255);
  const shA = r < 0.13 ? 0.78 : r < 0.55 ? 0.78 - ((r - 0.13) / 0.42) * 0.36 : Math.max(0, 0.42 * (1 - (r - 0.55) / 0.45));
  SHADOW_RADIAL_LUT[i] = (shA * 255) | 0;
  const ptA = r < 0.06 ? 1.0 : r < 0.45 ? 1.0 - ((r - 0.06) / 0.39) * 0.45 : Math.max(0, 0.55 * (1 - (r - 0.45) / 0.55));
  PARTICLE_RADIAL_LUT[i] = (ptA * 255) | 0;
}

// 64-entry Pre-blended Asphalt / Sand / Gravel Tone LUTs
const ASPHALT_STONE_LUT = new Uint8Array(64 * 3);
const SAND_TONE_LUT = new Uint8Array(64 * 3);
const GRAVEL_TONE_LUT = new Uint8Array(64 * 3);
for (let i = 0; i < 64; i++) {
  const shade = 34 + ((i * 48) >> 6);
  const warm = i > 45 ? 4 : 0;
  ASPHALT_STONE_LUT[i * 3] = shade + warm;
  ASPHALT_STONE_LUT[i * 3 + 1] = shade + 1;
  ASPHALT_STONE_LUT[i * 3 + 2] = shade + 3 - warm;

  const sv = 165 + ((i * 68) >> 6);
  SAND_TONE_LUT[i * 3] = sv;
  SAND_TONE_LUT[i * 3 + 1] = sv - 16;
  SAND_TONE_LUT[i * 3 + 2] = sv - 42;

  const gv = 115 + ((i * 98) >> 6);
  GRAVEL_TONE_LUT[i * 3] = gv;
  GRAVEL_TONE_LUT[i * 3 + 1] = gv - 7;
  GRAVEL_TONE_LUT[i * 3 + 2] = gv - 19;
}

/** Fast LUT-backed integer alpha-blended pixel splat on ImageData */
function splatPixelLut(
  data: Uint8ClampedArray,
  w: number,
  h: number,
  x: number,
  y: number,
  r: number,
  g: number,
  b: number,
  a256: number
): void {
  const px = x | 0;
  const py = y | 0;
  if (px < 0 || py < 0 || px >= w || py >= h) return;
  const idx = (py * w + px) * 4;
  const inv256 = 256 - a256;
  data[idx] = (data[idx] * inv256 + r * a256) >> 8;
  data[idx + 1] = (data[idx + 1] * inv256 + g * a256) >> 8;
  data[idx + 2] = (data[idx + 2] * inv256 + b * a256) >> 8;
}

// Fast deterministic toroidal value noise & Voronoi cellular helpers (zero allocations in hot loops)
function toroidalHash(ix: number, iy: number, period: number, seed: number): number {
  const px = ((ix % period) + period) % period;
  const py = ((iy % period) + period) % period;
  let h = (Math.imul(px, 374761393) + Math.imul(py, 668265263) + Math.imul(seed, 1442695041)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

function toroidalFbm(u: number, v: number, basePeriod: number, octaves: number, seed: number): number {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let period = basePeriod;
  for (let o = 0; o < octaves; o++) {
    const x = u * period;
    const y = v * period;
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    const fx = x - ix;
    const fy = y - iy;
    const ux = fx * fx * (3 - 2 * fx);
    const uy = fy * fy * (3 - 2 * fy);
    const a = toroidalHash(ix, iy, period, seed + o * 31);
    const b = toroidalHash(ix + 1, iy, period, seed + o * 31);
    const c = toroidalHash(ix, iy + 1, period, seed + o * 31);
    const d = toroidalHash(ix + 1, iy + 1, period, seed + o * 31);
    const val = a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
    sum += val * amp;
    norm += amp;
    amp *= 0.5;
    period *= 2;
  }
  return sum / norm;
}

function toroidalVoronoiEdge(u: number, v: number, cells: number, seed: number): { edge: number; cellId: number } {
  const gx = u * cells;
  const gy = v * cells;
  const ix = Math.floor(gx);
  const iy = Math.floor(gy);
  let d1 = 8;
  let d2 = 8;
  let bestId = 0;
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      const cx = ix + dx;
      const cy = iy + dy;
      const jx = toroidalHash(cx, cy, cells, seed);
      const jy = toroidalHash(cx, cy, cells, seed + 97);
      const px = cx + 0.15 + jx * 0.7 - gx;
      const py = cy + 0.15 + jy * 0.7 - gy;
      const dist = Math.hypot(px, py);
      if (dist < d1) {
        d2 = d1;
        d1 = dist;
        bestId = jx;
      } else if (dist < d2) {
        d2 = dist;
      }
    }
  }
  return { edge: Math.min(1, (d2 - d1) * 1.45), cellId: bestId };
}

export function createProceduralTextures(maxAnisotropy: number): ProceduralTexturePack {
  const profile = getDeviceProfile();
  const compact = profile.isMobileOrTablet;
  const textures: THREE.Texture[] = [];
  const aniso = getRecommendedAnisotropy(maxAnisotropy, profile);

  const register = (tex: THREE.CanvasTexture, isColor: boolean, repeatX = 1, repeatY = 1) => {
    if (isColor) {
      tex.colorSpace = THREE.SRGBColorSpace;
    }
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeatX, repeatY);
    tex.anisotropy = aniso;
    tex.needsUpdate = true;
    textures.push(tex);
    return tex;
  };

  // LUT-driven deterministic noise reader (O(1), zero runtime modulo arithmetic)
  let lutCursor = 0;
  const lutNext = () => {
    lutCursor = (lutCursor + 17) & LUT_MASK;
    return NOISE_FLOAT_LUT[lutCursor];
  };

  // 1. Asphalt Albedo Map (crisp multi-mineral tarmac aggregate + dark rubbered racing groove + FIA lines)
  const aSize = compact ? 256 : 512;
  const aScale = aSize / 512;
  const asphaltCanvas = document.createElement('canvas');
  asphaltCanvas.width = aSize;
  asphaltCanvas.height = aSize;
  const actx = asphaltCanvas.getContext('2d')!;
  const aImg = actx.createImageData(aSize, aSize);
  const aData = aImg.data;
  for (let y = 0; y < aSize; y++) {
    const v = y / aSize;
    for (let x = 0; x < aSize; x++) {
      const u = x / aSize;
      const macro = toroidalFbm(u, v, 6, 3, 19);
      const grain = toroidalHash((x * 13 + y * 7) | 0, (y * 19 - x * 5) | 0, 512, 41);
      const groove = Math.exp(-Math.pow((u - 0.5) / 0.24, 2));
      const shoulderDark = Math.exp(-Math.pow((u - 0.08) / 0.08, 2)) + Math.exp(-Math.pow((u - 0.92) / 0.08, 2));
      const base = 46 + macro * 18 + (grain - 0.5) * 26 - groove * 13 - shoulderDark * 6;
      const idx = (y * aSize + x) * 4;
      aData[idx] = Math.max(16, Math.min(92, base + 1)) | 0;
      aData[idx + 1] = Math.max(17, Math.min(94, base + 2)) | 0;
      aData[idx + 2] = Math.max(20, Math.min(100, base + 6)) | 0;
      aData[idx + 3] = 255;
    }
  }
  const stoneCount = compact ? 7500 : 28000;
  for (let i = 0; i < stoneCount; i++) {
    const c1 = (i * 73) & LUT_MASK;
    const c2 = (i * 197 + 31) & LUT_MASK;
    const c3 = (i * 409 + 7) & LUT_MASK;
    const x = NOISE_FLOAT_LUT[c1] * aSize;
    const y = NOISE_FLOAT_LUT[c2] * aSize;
    const toneIdx = (NOISE_BYTE_LUT[c3] >> 2) * 3;
    const r = ASPHALT_STONE_LUT[toneIdx];
    const g = ASPHALT_STONE_LUT[toneIdx + 1];
    const b = ASPHALT_STONE_LUT[toneIdx + 2];
    splatPixelLut(aData, aSize, aSize, x, y, r, g, b, 68);
  }
  const marbleCount = compact ? 220 : 800;
  for (let i = 0; i < marbleCount; i++) {
    const f1 = NOISE_FLOAT_LUT[(i * 97) & LUT_MASK];
    const f2 = NOISE_FLOAT_LUT[(i * 251 + 13) & LUT_MASK];
    const edge = ((i & 1) === 0 ? 20 + f1 * 58 : 434 + f1 * 58) * aScale;
    const my = f2 * aSize;
    for (let dy = 0; dy < 4; dy++) {
      splatPixelLut(aData, aSize, aSize, edge, my + dy, 10, 11, 14, 82);
    }
  }
  actx.putImageData(aImg, 0, 0);

  // Crisp FIA-style white track-limit lines
  actx.fillStyle = '#f1f5f9';
  const linePad = Math.max(4, Math.round(7 * aScale));
  const lineW = Math.max(5, Math.round(10 * aScale));
  actx.fillRect(linePad, 0, lineW, aSize);
  actx.fillRect(aSize - linePad - lineW, 0, lineW, aSize);
  const asphaltMap = register(new THREE.CanvasTexture(asphaltCanvas), true, 1, 1);

  // 1b. Asphalt Normal Map via multi-scale aggregate relief + Sobel Normal LUT
  const nSize = compact ? 128 : 256;
  const normCanvas = document.createElement('canvas');
  normCanvas.width = nSize;
  normCanvas.height = nSize;
  const nctx = normCanvas.getContext('2d')!;
  const nImg = nctx.createImageData(nSize, nSize);
  const nMask = nSize - 1;
  const nHeight = new Float32Array(nSize * nSize);
  for (let y = 0; y < nSize; y++) {
    const v = y / nSize;
    for (let x = 0; x < nSize; x++) {
      const u = x / nSize;
      const macro = toroidalFbm(u, v, 8, 2, 77);
      const micro = NOISE_FLOAT_LUT[((y * 37 + x * 13) ^ (x * 7)) & LUT_MASK];
      nHeight[y * nSize + x] = macro * 0.45 + micro * 0.55;
    }
  }
  for (let y = 0; y < nSize; y++) {
    const yU = (y - 1) & nMask;
    const yD = (y + 1) & nMask;
    for (let x = 0; x < nSize; x++) {
      const hL = nHeight[y * nSize + ((x - 1) & nMask)];
      const hR = nHeight[y * nSize + ((x + 1) & nMask)];
      const hU = nHeight[yU * nSize + x];
      const hD = nHeight[yD * nSize + x];
      const ix = Math.max(0, Math.min(SOBEL_BINS - 1, Math.round((hL - hR) * 42) + SOBEL_HALF));
      const iy = Math.max(0, Math.min(SOBEL_BINS - 1, Math.round((hU - hD) * 42) + SOBEL_HALF));
      const lutOff = (iy * SOBEL_BINS + ix) * 3;
      const idx = (y * nSize + x) * 4;
      nImg.data[idx] = SOBEL_NORMAL_LUT[lutOff];
      nImg.data[idx + 1] = SOBEL_NORMAL_LUT[lutOff + 1];
      nImg.data[idx + 2] = SOBEL_NORMAL_LUT[lutOff + 2];
      nImg.data[idx + 3] = 255;
    }
  }
  nctx.putImageData(nImg, 0, 0);
  const asphaltNormalMap = register(new THREE.CanvasTexture(normCanvas), false, 1, 1);

  // 1c. Asphalt Roughness Map (polished rubbered groove vs matte stone shoulder)
  const rSize = compact ? 128 : 256;
  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = rSize;
  roughCanvas.height = rSize;
  const rctx = roughCanvas.getContext('2d')!;
  const rImg = rctx.createImageData(rSize, rSize);
  const rData = rImg.data;
  for (let y = 0; y < rSize; y++) {
    const v = y / rSize;
    for (let x = 0; x < rSize; x++) {
      const u = x / rSize;
      const groove = Math.exp(-Math.pow((u - 0.5) / 0.23, 2));
      const n = toroidalFbm(u, v, 8, 2, 131);
      const gr = NOISE_FLOAT_LUT[(y * 41 + x * 17) & LUT_MASK];
      const rv = Math.max(96, Math.min(240, 212 - groove * 76 + (n - 0.5) * 32 + (gr - 0.5) * 28)) | 0;
      const idx = (y * rSize + x) * 4;
      rData[idx] = rv;
      rData[idx + 1] = rv;
      rData[idx + 2] = rv;
      rData[idx + 3] = 255;
    }
  }
  rctx.putImageData(rImg, 0, 0);
  const asphaltRoughnessMap = register(new THREE.CanvasTexture(roughCanvas), false, 1, 1);

  // 2. Red & White Painted Sawtooth Apex Curbs with rubber skid streaks
  const curbCanvas = document.createElement('canvas');
  curbCanvas.width = 128;
  curbCanvas.height = 256;
  const cctx = curbCanvas.getContext('2d')!;
  cctx.fillStyle = '#d92121';
  cctx.fillRect(0, 0, 128, 128);
  cctx.fillStyle = '#f1f5f9';
  cctx.fillRect(0, 128, 128, 128);
  for (let y = 0; y < 256; y += 32) {
    cctx.fillStyle = 'rgba(0,0,0,0.22)';
    cctx.fillRect(0, y + 26, 128, 6);
    cctx.fillStyle = 'rgba(255,255,255,0.14)';
    cctx.fillRect(0, y, 128, 3);
  }
  const cImg = cctx.getImageData(0, 0, 128, 256);
  const cData = cImg.data;
  for (let i = 0; i < 650; i++) {
    const sx = (NOISE_FLOAT_LUT[(i * 43) & LUT_MASK] * 116) | 0;
    const sy = (NOISE_FLOAT_LUT[(i * 89) & LUT_MASK] * 254) | 0;
    for (let dx = 0; dx < 8; dx++) {
      splatPixelLut(cData, 128, 256, sx + dx, sy, 18, 20, 23, 46);
    }
  }
  cctx.putImageData(cImg, 0, 0);
  const curbMap = register(new THREE.CanvasTexture(curbCanvas), true, 1, 1);

  // 3. Galvanized Steel Triple-Beam Armco + Motorsport Accent
  const barrierCanvas = document.createElement('canvas');
  barrierCanvas.width = 256;
  barrierCanvas.height = 128;
  const bctx = barrierCanvas.getContext('2d')!;
  bctx.fillStyle = '#9aa3ad';
  bctx.fillRect(0, 0, 256, 128);
  for (const ry of [12, 52, 92]) {
    bctx.fillStyle = '#cbd5e1';
    bctx.fillRect(0, ry, 256, 18);
    bctx.fillStyle = '#475569';
    bctx.fillRect(0, ry + 18, 256, 6);
  }
  bctx.fillStyle = '#dc2626';
  bctx.fillRect(0, 0, 128, 16);
  bctx.fillStyle = '#f8fafc';
  bctx.fillRect(128, 0, 128, 16);
  bctx.fillStyle = 'rgba(15, 23, 42, 0.35)';
  for (let bx = 16; bx < 256; bx += 64) {
    bctx.fillRect(bx, 18, 4, 96);
  }
  const barrierMap = register(new THREE.CanvasTexture(barrierCanvas), true, 1, 1);

  // 3b. Red & White Tecpro Corner Impact Barrier
  const tecCanvas = document.createElement('canvas');
  tecCanvas.width = 256;
  tecCanvas.height = 128;
  const tpctx = tecCanvas.getContext('2d')!;
  tpctx.fillStyle = '#dc2626';
  tpctx.fillRect(0, 0, 128, 128);
  tpctx.fillStyle = '#f8fafc';
  tpctx.fillRect(128, 0, 128, 128);
  tpctx.fillStyle = 'rgba(0,0,0,0.22)';
  tpctx.fillRect(124, 0, 8, 128);
  tpctx.fillRect(248, 0, 8, 128);
  tpctx.fillStyle = 'rgba(255,255,255,0.12)';
  tpctx.fillRect(0, 6, 256, 8);
  const tecproMap = register(new THREE.CanvasTexture(tecCanvas), true, 1, 1);

  // 3c. Transparent Alpha-Tested Circuit Catch-Fence Mesh
  const fenceCanvas = document.createElement('canvas');
  fenceCanvas.width = 128;
  fenceCanvas.height = 128;
  const fctx = fenceCanvas.getContext('2d')!;
  fctx.clearRect(0, 0, 128, 128);
  fctx.strokeStyle = 'rgba(148, 163, 184, 0.85)';
  fctx.lineWidth = 2;
  for (let i = -128; i < 256; i += 16) {
    fctx.beginPath();
    fctx.moveTo(i, 0);
    fctx.lineTo(i + 128, 128);
    fctx.stroke();
    fctx.beginPath();
    fctx.moveTo(i + 128, 0);
    fctx.lineTo(i, 128);
    fctx.stroke();
  }
  fctx.fillStyle = '#64748b';
  fctx.fillRect(0, 24, 128, 3);
  fctx.fillRect(0, 64, 128, 3);
  fctx.fillRect(0, 104, 128, 3);
  const catchFenceMap = register(new THREE.CanvasTexture(fenceCanvas), true, 1, 1);

  // 3d. Sharp Corner Chevron Marker Sign
  const chevCanvas = document.createElement('canvas');
  chevCanvas.width = 256;
  chevCanvas.height = 128;
  const chctx = chevCanvas.getContext('2d')!;
  chctx.fillStyle = '#0f172a';
  chctx.fillRect(0, 0, 256, 128);
  chctx.fillStyle = '#ef4444';
  for (let cx = 16; cx < 240; cx += 64) {
    chctx.beginPath();
    chctx.moveTo(cx, 16);
    chctx.lineTo(cx + 30, 64);
    chctx.lineTo(cx, 112);
    chctx.lineTo(cx + 24, 112);
    chctx.lineTo(cx + 54, 64);
    chctx.lineTo(cx + 24, 16);
    chctx.closePath();
    chctx.fill();
  }
  const chevronMap = register(new THREE.CanvasTexture(chevCanvas), true, 1, 1);

  // 3e. Dark Asphalt Corner Runoff Apron with Rubber Wear & FIA High-Grip Friction Stripes
  const roSize = compact ? 128 : 256;
  const roScale = roSize / 256;
  const runoffCanvas = document.createElement('canvas');
  runoffCanvas.width = roSize;
  runoffCanvas.height = roSize;
  const roctx = runoffCanvas.getContext('2d')!;
  roctx.fillStyle = '#20242b';
  roctx.fillRect(0, 0, roSize, roSize);
  // Subtle dark asphalt aggregate gradient
  const roGrad = roctx.createLinearGradient(0, 0, roSize, 0);
  roGrad.addColorStop(0, 'rgba(12, 14, 18, 0.36)');
  roGrad.addColorStop(0.5, 'rgba(34, 38, 46, 0.08)');
  roGrad.addColorStop(1, 'rgba(14, 16, 20, 0.3)');
  roctx.fillStyle = roGrad;
  roctx.fillRect(0, 0, roSize, roSize);

  const roStep = Math.round(44 * roScale);
  for (let i = -roSize; i < roSize * 2; i += roStep) {
    roctx.fillStyle = (Math.floor(i / roStep) & 1) === 0 ? 'rgba(29, 78, 216, 0.72)' : 'rgba(185, 28, 28, 0.74)';
    roctx.beginPath();
    roctx.moveTo(roSize * 0.22, i);
    roctx.lineTo(roSize, i + 110 * roScale);
    roctx.lineTo(roSize, i + 132 * roScale);
    roctx.lineTo(roSize * 0.22, i + 22 * roScale);
    roctx.closePath();
    roctx.fill();
  }
  // Curved rubber skid arcs across runoff
  roctx.strokeStyle = 'rgba(10, 11, 14, 0.36)';
  roctx.lineWidth = Math.max(2, Math.round(4 * roScale));
  for (let rIdx = 0; rIdx < 3; rIdx++) {
    roctx.beginPath();
    roctx.moveTo(4 * roScale, (28 + rIdx * 76) * roScale);
    roctx.quadraticCurveTo(roSize * 0.55, (64 + rIdx * 70) * roScale, roSize * 0.88, (112 + rIdx * 62) * roScale);
    roctx.stroke();
  }
  const roImg = roctx.getImageData(0, 0, roSize, roSize);
  const roData = roImg.data;
  const roCount = compact ? 1400 : 4800;
  for (let i = 0; i < roCount; i++) {
    const shade = (i & 1) === 0 ? 18 : 225;
    splatPixelLut(
      roData,
      roSize,
      roSize,
      NOISE_FLOAT_LUT[(i * 71) & LUT_MASK] * roSize,
      NOISE_FLOAT_LUT[(i * 157) & LUT_MASK] * roSize,
      shade,
      shade,
      shade,
      20
    );
  }
  roctx.putImageData(roImg, 0, 0);
  const paintedRunoffMap = register(new THREE.CanvasTexture(runoffCanvas), true, 1, 1);

  // 4. Seamless Multi-Octave Organic Meadow & Soil Turf Texture (zero flat circle stamps)
  const gSize = compact ? 256 : 512;
  const grassCanvas = document.createElement('canvas');
  grassCanvas.width = gSize;
  grassCanvas.height = gSize;
  const gctx = grassCanvas.getContext('2d')!;
  const gImg = gctx.createImageData(gSize, gSize);
  const gData = gImg.data;
  for (let y = 0; y < gSize; y++) {
    const v = y / gSize;
    for (let x = 0; x < gSize; x++) {
      const u = x / gSize;
      const patch = toroidalFbm(u, v, 5, 3, 17);
      const blade = toroidalFbm(u * 2.0, v * 0.5, 16, 2, 53);
      const soil = toroidalFbm(u + 0.37, v + 0.19, 10, 2, 91);
      const micro = NOISE_FLOAT_LUT[((y * 43 + x * 19) ^ (x * 11)) & LUT_MASK];
      const dryBlend = Math.max(0, Math.min(1, (soil - 0.52) * 2.2));
      const lushBlend = Math.max(0, Math.min(1, (patch - 0.35) * 1.4));
      let r = 178 + blade * 42 + (micro - 0.5) * 24 - lushBlend * 32;
      let g = 196 + blade * 40 + (micro - 0.5) * 22 - lushBlend * 12;
      let b = 152 + blade * 28 + (micro - 0.5) * 18 - lushBlend * 28;
      // Blend subtle natural warm dry grass / earth spots
      r = r * (1 - dryBlend * 0.35) + 196 * (dryBlend * 0.35);
      g = g * (1 - dryBlend * 0.35) + 178 * (dryBlend * 0.35);
      b = b * (1 - dryBlend * 0.35) + 132 * (dryBlend * 0.35);
      const idx = (y * gSize + x) * 4;
      gData[idx] = Math.max(40, Math.min(248, r)) | 0;
      gData[idx + 1] = Math.max(45, Math.min(250, g)) | 0;
      gData[idx + 2] = Math.max(32, Math.min(232, b)) | 0;
      gData[idx + 3] = 255;
    }
  }
  gctx.putImageData(gImg, 0, 0);
  const grassMap = register(new THREE.CanvasTexture(grassCanvas), true, 140, 140);

  // 4a-desert. Wind-Rippled Desert Sand & Mineral Quartz Texture (toroidal phase ripples)
  const sandCanvas = document.createElement('canvas');
  sandCanvas.width = gSize;
  sandCanvas.height = gSize;
  const sctx = sandCanvas.getContext('2d')!;
  const sImg = sctx.createImageData(gSize, gSize);
  const sData = sImg.data;
  for (let y = 0; y < gSize; y++) {
    const v = y / gSize;
    for (let x = 0; x < gSize; x++) {
      const u = x / gSize;
      const warp = toroidalFbm(u, v, 4, 3, 211);
      const ripple = Math.sin((v * 14 + u * 2 + warp * 2.8) * Math.PI * 2) * 0.5 + 0.5;
      const mineral = toroidalFbm(u, v, 14, 2, 307);
      const grain = NOISE_FLOAT_LUT[((y * 29 + x * 47) ^ (y * 13)) & LUT_MASK];
      const base = 186 + ripple * 24 + (mineral - 0.5) * 26 + (grain - 0.5) * 18;
      const idx = (y * gSize + x) * 4;
      sData[idx] = Math.max(95, Math.min(248, base + 22)) | 0;
      sData[idx + 1] = Math.max(85, Math.min(238, base + 4)) | 0;
      sData[idx + 2] = Math.max(60, Math.min(212, base - 24)) | 0;
      sData[idx + 3] = 255;
    }
  }
  sctx.putImageData(sImg, 0, 0);
  const sandMap = register(new THREE.CanvasTexture(sandCanvas), true, 140, 140);

  // 4b. Coarse Crushed-Stone Gravel Trap Texture with Voronoi Pebbles & Raked Furrows
  const grSize = compact ? 128 : 256;
  const gravCanvas = document.createElement('canvas');
  gravCanvas.width = grSize;
  gravCanvas.height = grSize;
  const grctx = gravCanvas.getContext('2d')!;
  const grImg = grctx.createImageData(grSize, grSize);
  const grData = grImg.data;
  for (let y = 0; y < grSize; y++) {
    const v = y / grSize;
    for (let x = 0; x < grSize; x++) {
      const u = x / grSize;
      const vor = toroidalVoronoiEdge(u, v, compact ? 18 : 28, 401);
      const rake = Math.sin((v * 18 + Math.sin(u * Math.PI * 2) * 0.25) * Math.PI * 2) * 0.5 + 0.5;
      const pebbleShade = 128 + vor.cellId * 56 + (vor.edge > 0.22 ? 12 : -28) + (rake - 0.5) * 24;
      const idx = (y * grSize + x) * 4;
      grData[idx] = Math.max(48, Math.min(235, pebbleShade + 12)) | 0;
      grData[idx + 1] = Math.max(44, Math.min(226, pebbleShade + 4)) | 0;
      grData[idx + 2] = Math.max(38, Math.min(210, pebbleShade - 10)) | 0;
      grData[idx + 3] = 255;
    }
  }
  grctx.putImageData(grImg, 0, 0);
  const gravelMap = register(new THREE.CanvasTexture(gravCanvas), true, 1, 1);

  // 4c. Natural Asphalt Runoff Shoulder + Feathered Crushed Aggregate + Organic Turf Verge
  const vergeCanvas = document.createElement('canvas');
  vergeCanvas.width = grSize;
  vergeCanvas.height = grSize;
  const vctx = vergeCanvas.getContext('2d')!;
  const vImg = vctx.createImageData(grSize, grSize);
  const vData = vImg.data;
  for (let y = 0; y < grSize; y++) {
    const v = y / grSize;
    for (let x = 0; x < grSize; x++) {
      const u = x / grSize;
      const n1 = toroidalFbm(u, v, 8, 3, 509);
      const n2 = toroidalFbm(u, v, 16, 2, 613);
      const edgeNoise = (n1 - 0.5) * 0.14;
      // 0..0.34 weathered asphalt shoulder, 0.34..0.55 dirt/crushed stone curb, 0.55..1.0 organic turf
      const toDirt = Math.max(0, Math.min(1, (u + edgeNoise - 0.26) / 0.14));
      const toTurf = Math.max(0, Math.min(1, (u + edgeNoise - 0.48) / 0.24));
      const asphaltTone = 38 + n2 * 18;
      const dirtR = 88 + n2 * 32;
      const dirtG = 78 + n2 * 28;
      const dirtB = 64 + n2 * 22;
      const turfR = 76 + n1 * 34;
      const turfG = 98 + n1 * 38;
      const turfB = 58 + n1 * 24;
      let r = asphaltTone * (1 - toDirt) + dirtR * toDirt;
      let g = (asphaltTone + 2) * (1 - toDirt) + dirtG * toDirt;
      let b = (asphaltTone + 6) * (1 - toDirt) + dirtB * toDirt;
      r = r * (1 - toTurf) + turfR * toTurf;
      g = g * (1 - toTurf) + turfG * toTurf;
      b = b * (1 - toTurf) + turfB * toTurf;
      const idx = (y * grSize + x) * 4;
      vData[idx] = Math.max(20, Math.min(220, r)) | 0;
      vData[idx + 1] = Math.max(22, Math.min(220, g)) | 0;
      vData[idx + 2] = Math.max(20, Math.min(200, b)) | 0;
      vData[idx + 3] = 255;
    }
  }
  vctx.putImageData(vImg, 0, 0);
  const vergeMap = register(new THREE.CanvasTexture(vergeCanvas), true, 1, 1);

  // 4c-rock. Toroidal Geological Stratified Cliff Face with Voronoi Angular Rock Fractures
  const rkSize = compact ? 128 : 256;
  const rockCanvas = document.createElement('canvas');
  rockCanvas.width = rkSize;
  rockCanvas.height = rkSize;
  const rkctx = rockCanvas.getContext('2d')!;
  const rkImg = rkctx.createImageData(rkSize, rkSize);
  const rkData = rkImg.data;
  for (let y = 0; y < rkSize; y++) {
    const v = y / rkSize;
    for (let x = 0; x < rkSize; x++) {
      const u = x / rkSize;
      const warp = toroidalFbm(u, v, 5, 3, 701);
      const strata = Math.sin((v * 9 + warp * 1.45) * Math.PI * 2) * 0.5 + 0.5;
      const strataFine = Math.sin((v * 23 + u * 2 + warp * 2.1) * Math.PI * 2) * 0.5 + 0.5;
      const vor = toroidalVoronoiEdge(u, v, compact ? 8 : 12, 809);
      const fissure = Math.max(0, 1 - vor.edge * 4.2); // crisp angular crack AO
      const grain = toroidalFbm(u, v, 20, 2, 907);
      const tone =
        (98 + strata * 34 + strataFine * 18 + (vor.cellId - 0.5) * 28 + (grain - 0.5) * 28) *
        (1 - fissure * 0.58);
      const idx = (y * rkSize + x) * 4;
      rkData[idx] = Math.max(22, Math.min(232, tone + 5)) | 0;
      rkData[idx + 1] = Math.max(22, Math.min(228, tone + 1)) | 0;
      rkData[idx + 2] = Math.max(20, Math.min(224, tone - 5)) | 0;
      rkData[idx + 3] = 255;
    }
  }
  rkctx.putImageData(rkImg, 0, 0);
  const rockCliffMap = register(new THREE.CanvasTexture(rockCanvas), true, 1, 1);

  // 4c-dirt. Organic Trampled Earth, Gravel Scree & Rubber Dust Texture
  const dtCanvas = document.createElement('canvas');
  dtCanvas.width = rkSize;
  dtCanvas.height = rkSize;
  const dtctx = dtCanvas.getContext('2d')!;
  const dtImg = dtctx.createImageData(rkSize, rkSize);
  const dtData = dtImg.data;
  for (let y = 0; y < rkSize; y++) {
    const v = y / rkSize;
    for (let x = 0; x < rkSize; x++) {
      const u = x / rkSize;
      const n1 = toroidalFbm(u, v, 6, 3, 1013);
      const n2 = toroidalFbm(u, v, 16, 2, 1109);
      const vor = toroidalVoronoiEdge(u, v, compact ? 14 : 20, 1217);
      const shade = 78 + n1 * 38 + (n2 - 0.5) * 26 + (vor.cellId - 0.5) * 16;
      const idx = (y * rkSize + x) * 4;
      dtData[idx] = Math.max(30, Math.min(200, shade + 12)) | 0;
      dtData[idx + 1] = Math.max(28, Math.min(190, shade + 2)) | 0;
      dtData[idx + 2] = Math.max(24, Math.min(165, shade - 12)) | 0;
      dtData[idx + 3] = 255;
    }
  }
  dtctx.putImageData(dtImg, 0, 0);
  const dirtWearMap = register(new THREE.CanvasTexture(dtCanvas), true, 1, 1);

  // 4d. Crisp 2x2 Diagonal Twill Woven Carbon Fiber Texture
  const carbSize = compact ? 128 : 256;
  const carbCanvas = document.createElement('canvas');
  carbCanvas.width = carbSize;
  carbCanvas.height = carbSize;
  const cbctx = carbCanvas.getContext('2d')!;
  cbctx.fillStyle = '#121418';
  cbctx.fillRect(0, 0, carbSize, carbSize);
  const step = compact ? 8 : 12;
  for (let y = 0; y < carbSize; y += step) {
    for (let x = 0; x < carbSize; x += step) {
      const diag = ((x / step + y / step) | 0) % 2 === 0;
      const g1 = cbctx.createLinearGradient(x, y, x + step, y + step * 0.5);
      g1.addColorStop(0, diag ? '#2b303a' : '#15181e');
      g1.addColorStop(1, diag ? '#171a20' : '#232730');
      cbctx.fillStyle = g1;
      cbctx.fillRect(x, y, step - 1, Math.floor(step * 0.45));
      cbctx.fillStyle = diag ? '#101216' : '#2e3440';
      cbctx.fillRect(x + 1, y + Math.floor(step * 0.5), step - 1, Math.floor(step * 0.45));
    }
  }
  const carbonMap = register(new THREE.CanvasTexture(carbCanvas), true, 8, 8);

  // 4e. High-Detail Radial 10-Y-Spoke Forged Wheel Rim & Centerlock Texture
  const rimSize = compact ? 256 : 512;
  const rc = rimSize / 2;
  const rimCanvas = document.createElement('canvas');
  rimCanvas.width = rimSize;
  rimCanvas.height = rimSize;
  const rmctx = rimCanvas.getContext('2d')!;
  const rimBgGrad = rmctx.createRadialGradient(rc, rc, rc * 0.14, rc, rc, rc);
  rimBgGrad.addColorStop(0, '#0b0d12');
  rimBgGrad.addColorStop(0.75, '#141821');
  rimBgGrad.addColorStop(1, '#1f2532');
  rmctx.fillStyle = rimBgGrad;
  rmctx.fillRect(0, 0, rimSize, rimSize);

  rmctx.save();
  rmctx.translate(rc, rc);
  for (let s = 0; s < 5; s++) {
    rmctx.rotate((Math.PI * 2) / 5);
    for (const branch of [-1, 1]) {
      rmctx.save();
      rmctx.rotate(branch * 0.24);
      const spGrad = rmctx.createLinearGradient(-rc * 0.04, 0, rc * 0.04, 0);
      spGrad.addColorStop(0, '#334155');
      spGrad.addColorStop(0.5, '#cbd5e1');
      spGrad.addColorStop(1, '#475569');
      rmctx.fillStyle = spGrad;
      rmctx.beginPath();
      rmctx.moveTo(-rc * 0.036, rc * 0.22);
      rmctx.lineTo(-rc * 0.022, rc * 0.91);
      rmctx.lineTo(rc * 0.022, rc * 0.91);
      rmctx.lineTo(rc * 0.036, rc * 0.22);
      rmctx.closePath();
      rmctx.fill();
      rmctx.restore();
    }
  }
  rmctx.restore();

  // Chamfered outer bead lip, inner machined bore ring & anodized centerlock nut
  rmctx.strokeStyle = '#94a3b8';
  rmctx.lineWidth = rc * 0.08;
  rmctx.beginPath();
  rmctx.arc(rc, rc, rc * 0.94, 0, Math.PI * 2);
  rmctx.stroke();
  rmctx.strokeStyle = '#334155';
  rmctx.lineWidth = rc * 0.03;
  rmctx.beginPath();
  rmctx.arc(rc, rc, rc * 0.87, 0, Math.PI * 2);
  rmctx.stroke();

  rmctx.fillStyle = '#1e293b';
  rmctx.beginPath();
  rmctx.arc(rc, rc, rc * 0.24, 0, Math.PI * 2);
  rmctx.fill();
  rmctx.fillStyle = '#dc2626';
  rmctx.beginPath();
  rmctx.arc(rc, rc, rc * 0.16, 0, Math.PI * 2);
  rmctx.fill();
  rmctx.fillStyle = '#f8fafc';
  rmctx.beginPath();
  rmctx.arc(rc, rc, rc * 0.07, 0, Math.PI * 2);
  rmctx.fill();

  const wheelSpokeMap = register(new THREE.CanvasTexture(rimCanvas), true, 1, 1);
  wheelSpokeMap.wrapS = THREE.ClampToEdgeWrapping;
  wheelSpokeMap.wrapT = THREE.ClampToEdgeWrapping;

  // 4f. 18-inch Sculpted Carbon/Alloy Aero Wheel Cover Texture (2022+ Era)
  const coverCanvas = document.createElement('canvas');
  coverCanvas.width = rimSize;
  coverCanvas.height = rimSize;
  const cvctx = coverCanvas.getContext('2d')!;
  const covGrad = cvctx.createRadialGradient(rc, rc, rc * 0.08, rc, rc, rc);
  covGrad.addColorStop(0, '#1e2430');
  covGrad.addColorStop(0.35, '#171b24');
  covGrad.addColorStop(0.84, '#0f131a');
  covGrad.addColorStop(1, '#262c38');
  cvctx.fillStyle = covGrad;
  cvctx.fillRect(0, 0, rimSize, rimSize);

  cvctx.save();
  cvctx.translate(rc, rc);
  // Radial aerodynamic extraction vanes + subtle satin turbine ribs
  for (let v = 0; v < 18; v++) {
    cvctx.rotate((Math.PI * 2) / 18);
    cvctx.fillStyle = v % 3 === 0 ? 'rgba(148, 163, 184, 0.22)' : 'rgba(255, 255, 255, 0.07)';
    cvctx.beginPath();
    cvctx.moveTo(-rc * 0.025, rc * 0.26);
    cvctx.lineTo(rc * 0.045, rc * 0.88);
    cvctx.lineTo(rc * 0.018, rc * 0.89);
    cvctx.lineTo(-rc * 0.04, rc * 0.27);
    cvctx.closePath();
    cvctx.fill();
  }
  cvctx.restore();

  for (const ringR of [0.92, 0.86, 0.56, 0.26]) {
    cvctx.strokeStyle = ringR === 0.92 ? 'rgba(226, 232, 240, 0.35)' : 'rgba(148, 163, 184, 0.24)';
    cvctx.lineWidth = ringR === 0.92 ? rc * 0.035 : rc * 0.014;
    cvctx.beginPath();
    cvctx.arc(rc, rc, rc * ringR, 0, Math.PI * 2);
    cvctx.stroke();
  }
  cvctx.fillStyle = '#0f172a';
  cvctx.beginPath();
  cvctx.arc(rc, rc, rc * 0.19, 0, Math.PI * 2);
  cvctx.fill();
  cvctx.strokeStyle = '#ef4444';
  cvctx.lineWidth = rc * 0.026;
  cvctx.beginPath();
  cvctx.arc(rc, rc, rc * 0.15, 0, Math.PI * 2);
  cvctx.stroke();

  const wheelCoverMap = register(new THREE.CanvasTexture(coverCanvas), true, 1, 1);
  wheelCoverMap.wrapS = THREE.ClampToEdgeWrapping;
  wheelCoverMap.wrapT = THREE.ClampToEdgeWrapping;

  // 4g. Cross-Drilled Ventilated Carbon-Ceramic Brake Rotor Texture
  const discSize = 256;
  const dc = discSize / 2;
  const discCanvas = document.createElement('canvas');
  discCanvas.width = discSize;
  discCanvas.height = discSize;
  const dsc = discCanvas.getContext('2d')!;
  const discGrad = dsc.createRadialGradient(dc, dc, dc * 0.25, dc, dc, dc);
  discGrad.addColorStop(0, '#1e293b');
  discGrad.addColorStop(0.42, '#334155');
  discGrad.addColorStop(0.45, '#525866');
  discGrad.addColorStop(0.95, '#3b404a');
  discGrad.addColorStop(1, '#1e222a');
  dsc.fillStyle = discGrad;
  dsc.fillRect(0, 0, discSize, discSize);

  dsc.save();
  dsc.translate(dc, dc);
  for (let a = 0; a < 24; a++) {
    dsc.rotate((Math.PI * 2) / 24);
    for (let ring = 0; ring < 3; ring++) {
      dsc.fillStyle = '#090a0d';
      dsc.beginPath();
      dsc.arc(dc * (0.54 + ring * 0.14), ring * 5, 2.4, 0, Math.PI * 2);
      dsc.fill();
    }
  }
  dsc.restore();
  const brakeDiscMap = register(new THREE.CanvasTexture(discCanvas), true, 1, 1);
  brakeDiscMap.wrapS = THREE.ClampToEdgeWrapping;
  brakeDiscMap.wrapT = THREE.ClampToEdgeWrapping;

  // 5. Checkered Start/Finish Strip
  const sfCanvas = document.createElement('canvas');
  sfCanvas.width = 512;
  sfCanvas.height = 128;
  const sfctx = sfCanvas.getContext('2d')!;
  const cols = 16;
  const rows = 4;
  const cw = 512 / cols;
  const ch = 128 / rows;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      sfctx.fillStyle = (r + c) % 2 === 0 ? '#f8fafc' : '#141619';
      sfctx.fillRect(c * cw, r * ch, cw, ch);
    }
  }
  const startFinishMap = register(new THREE.CanvasTexture(sfCanvas), true, 1, 1);
  startFinishMap.wrapS = THREE.ClampToEdgeWrapping;
  startFinishMap.wrapT = THREE.ClampToEdgeWrapping;

  // 6. Trackside Hoarding Banner ("jack race")
  const banCanvas = document.createElement('canvas');
  banCanvas.width = 512;
  banCanvas.height = 128;
  const bnctx = banCanvas.getContext('2d')!;
  bnctx.fillStyle = '#0f172a';
  bnctx.fillRect(0, 0, 512, 128);
  bnctx.fillStyle = '#dc2626';
  bnctx.fillRect(0, 0, 512, 12);
  bnctx.fillRect(0, 116, 512, 12);
  bnctx.fillStyle = 'rgba(248,250,252,0.94)';
  bnctx.font = '700 44px "Plus Jakarta Sans", sans-serif';
  bnctx.textAlign = 'center';
  bnctx.textBaseline = 'middle';
  bnctx.fillText('JACK RACE', 128, 66);
  bnctx.fillText('JACK RACE', 384, 66);
  const bannerMap = register(new THREE.CanvasTexture(banCanvas), true, 2, 1);

  // 7. Architectural Modern Pit Complex Facade (Paddock Club glass terrace + garage bays + LED trim)
  const pitCanvas = document.createElement('canvas');
  pitCanvas.width = 512;
  pitCanvas.height = 256;
  const pctx = pitCanvas.getContext('2d')!;
  pctx.fillStyle = '#182232';
  pctx.fillRect(0, 0, 512, 256);
  // Brushed aluminum architectural overhang
  const parapetGrad = pctx.createLinearGradient(0, 0, 0, 26);
  parapetGrad.addColorStop(0, '#e2e8f0');
  parapetGrad.addColorStop(1, '#94a3b8');
  pctx.fillStyle = parapetGrad;
  pctx.fillRect(0, 0, 512, 26);
  // Paddock Club glass balcony windows + warm interior glow + structural mullions
  pctx.fillStyle = '#09101d';
  pctx.fillRect(10, 34, 492, 66);
  for (let x = 18; x < 494; x += 48) {
    const gWin = pctx.createLinearGradient(x, 38, x, 96);
    gWin.addColorStop(0, 'rgba(186, 230, 253, 0.72)');
    gWin.addColorStop(0.55, 'rgba(56, 189, 248, 0.34)');
    gWin.addColorStop(1, 'rgba(253, 224, 150, 0.25)');
    pctx.fillStyle = gWin;
    pctx.fillRect(x, 38, 40, 56);
    pctx.fillStyle = 'rgba(255,255,255,0.22)';
    pctx.fillRect(x, 38, 40, 4);
  }
  // Brushed crimson & cyan motorsport fascia trim
  pctx.fillStyle = '#dc2626';
  pctx.fillRect(0, 104, 512, 6);
  pctx.fillStyle = '#38bdf8';
  pctx.fillRect(0, 110, 512, 3);
  // Recessed dark pit garage bays + overhead telemetry LED strips
  for (const gx of [20, 184, 348]) {
    pctx.fillStyle = '#070a10';
    pctx.fillRect(gx, 122, 144, 134);
    pctx.fillStyle = '#f8fafc';
    pctx.fillRect(gx + 14, 130, 116, 4);
    pctx.fillStyle = '#1e293b';
    pctx.fillRect(gx + 8, 142, 128, 14);
    pctx.fillStyle = 'rgba(56, 189, 248, 0.45)';
    pctx.fillRect(gx + 12, 146, 44, 5);
  }
  const pitBuildingMap = register(new THREE.CanvasTexture(pitCanvas), true, 3, 1);

  // 7b. Modern GTA-Style Glass Curtain-Wall High-Rise Skyscraper Facade
  const cityCanvas = document.createElement('canvas');
  cityCanvas.width = 256;
  cityCanvas.height = 512;
  const cictx = cityCanvas.getContext('2d')!;
  const towerBaseGrad = cictx.createLinearGradient(0, 0, 0, 512);
  towerBaseGrad.addColorStop(0, '#0f172a');
  towerBaseGrad.addColorStop(0.5, '#172336');
  towerBaseGrad.addColorStop(1, '#1e293b');
  cictx.fillStyle = towerBaseGrad;
  cictx.fillRect(0, 0, 256, 512);

  // Architectural crown cornice band
  cictx.fillStyle = '#38bdf8';
  cictx.fillRect(0, 0, 256, 4);

  for (let y = 10; y < 502; y += 18) {
    // Structural floor slab shadow strip
    cictx.fillStyle = '#090e1a';
    cictx.fillRect(0, y + 13, 256, 5);
    const floorLitBias = lutNext() * 0.25;
    for (let x = 8; x < 248; x += 22) {
      const rVal = lutNext() + floorLitBias;
      const lit = rVal > 0.44;
      if (lit) {
        const warm = lutNext() > 0.52;
        cictx.fillStyle = warm
          ? 'rgba(254, 215, 140, 0.72)'
          : 'rgba(147, 213, 250, 0.74)';
      } else {
        cictx.fillStyle = 'rgba(30, 48, 72, 0.65)';
      }
      cictx.fillRect(x, y, 16, 12);
      // Glazing sky highlight top edge
      cictx.fillStyle = 'rgba(255,255,255,0.14)';
      cictx.fillRect(x, y, 16, 2);
    }
  }
  const cityFacadeMap = register(new THREE.CanvasTexture(cityCanvas), true, 1, 1);

  // 8. IP-Safe Racing Tire Sidewall Texture
  const tireCanvas = document.createElement('canvas');
  tireCanvas.width = 512;
  tireCanvas.height = 512;
  const tctx = tireCanvas.getContext('2d')!;
  tctx.fillStyle = '#141518';
  tctx.fillRect(0, 0, 512, 512);
  tctx.strokeStyle = 'rgba(255,255,255,0.07)';
  tctx.lineWidth = 3;
  tctx.beginPath();
  tctx.arc(256, 256, 214, 0, Math.PI * 2);
  tctx.stroke();
  tctx.beginPath();
  tctx.arc(256, 256, 152, 0, Math.PI * 2);
  tctx.stroke();
  tctx.strokeStyle = '#ffffff';
  tctx.lineWidth = 20;
  tctx.beginPath();
  tctx.arc(256, 256, 184, 0, Math.PI * 2);
  tctx.stroke();
  const tireSidewallMap = register(new THREE.CanvasTexture(tireCanvas), true, 1, 1);
  tireSidewallMap.wrapS = THREE.ClampToEdgeWrapping;
  tireSidewallMap.wrapT = THREE.ClampToEdgeWrapping;

  // 8b. Classic 4-Groove Tire Tread Texture (2000-2005 Era)
  const grooveCanvas = document.createElement('canvas');
  grooveCanvas.width = 256;
  grooveCanvas.height = 256;
  const grv = grooveCanvas.getContext('2d')!;
  grv.fillStyle = '#18191c';
  grv.fillRect(0, 0, 256, 256);
  grv.fillStyle = '#090a0c';
  for (const gx of [46, 98, 150, 202]) {
    grv.fillRect(gx, 0, 10, 256);
  }
  const tireGroovedMap = register(new THREE.CanvasTexture(grooveCanvas), true, 1, 2);

  // 8c. Braking Distance Marker Boards (200m, 150m, 100m, 50m) + FIA Marshal Flag Sign
  const makeBoard = (label: string, bars = 0) => {
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 128;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(0, 0, 128, 128);
    ctx.strokeStyle = '#f8fafc';
    ctx.lineWidth = 7;
    ctx.strokeRect(5, 5, 118, 118);
    // FIA red accent header bar
    ctx.fillStyle = '#dc2626';
    ctx.fillRect(10, 10, 108, 14);
    ctx.fillStyle = '#f8fafc';
    ctx.font = '800 50px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, 64, 68);
    // Distance hash bars at bottom
    if (bars > 0) {
      ctx.fillStyle = '#facc15';
      for (let b = 0; b < bars; b++) {
        ctx.fillRect(16 + b * 25, 104, 18, 10);
      }
    }
    const tex = register(new THREE.CanvasTexture(c), true, 1, 1);
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    return tex;
  };
  const board200Map = makeBoard('200', 4);
  const board150Map = makeBoard('150', 3);
  const board100Map = makeBoard('100', 2);
  const board50Map = makeBoard('50', 1);

  const drsCanvas = document.createElement('canvas');
  drsCanvas.width = 128;
  drsCanvas.height = 128;
  const dctx = drsCanvas.getContext('2d')!;
  dctx.fillStyle = '#064e3b';
  dctx.fillRect(0, 0, 128, 128);
  dctx.strokeStyle = '#34d399';
  dctx.lineWidth = 6;
  dctx.strokeRect(5, 5, 118, 118);
  dctx.fillStyle = '#ecfdf5';
  dctx.font = '700 40px "JetBrains Mono", monospace';
  dctx.textAlign = 'center';
  dctx.textBaseline = 'middle';
  dctx.fillText('DRS', 64, 66);
  const drsBoardMap = register(new THREE.CanvasTexture(drsCanvas), true, 1, 1);
  drsBoardMap.wrapS = THREE.ClampToEdgeWrapping;
  drsBoardMap.wrapT = THREE.ClampToEdgeWrapping;

  const marshalCanvas = document.createElement('canvas');
  marshalCanvas.width = 128;
  marshalCanvas.height = 128;
  const mctx = marshalCanvas.getContext('2d')!;
  mctx.fillStyle = '#090d14';
  mctx.fillRect(0, 0, 128, 128);
  mctx.strokeStyle = '#f97316';
  mctx.lineWidth = 6;
  mctx.strokeRect(6, 6, 116, 116);
  mctx.fillStyle = '#10b981';
  mctx.fillRect(20, 22, 88, 52);
  mctx.fillStyle = '#f8fafc';
  mctx.font = '700 22px "JetBrains Mono", monospace';
  mctx.textAlign = 'center';
  mctx.textBaseline = 'middle';
  mctx.fillText('FIA POST', 64, 100);
  const marshalSignMap = register(new THREE.CanvasTexture(marshalCanvas), true, 1, 1);
  marshalSignMap.wrapS = THREE.ClampToEdgeWrapping;
  marshalSignMap.wrapT = THREE.ClampToEdgeWrapping;

  // 9. Soft Radial Contact Shadow via Pre-computed Radial Falloff LUT (zero Canvas2D radial gradient shader)
  const shCanvas = document.createElement('canvas');
  shCanvas.width = 128;
  shCanvas.height = 128;
  const shctx = shCanvas.getContext('2d')!;
  const shImg = shctx.createImageData(128, 128);
  const shData = shImg.data;
  const shInvR2 = 255 / (62 * 62);
  for (let y = 0; y < 128; y++) {
    const dy = y - 64;
    const row = y * 128;
    for (let x = 0; x < 128; x++) {
      const dx = x - 64;
      const r2Idx = Math.min(255, ((dx * dx + dy * dy) * shInvR2) | 0);
      const idx = (row + x) * 4;
      shData[idx] = 0;
      shData[idx + 1] = 0;
      shData[idx + 2] = 0;
      shData[idx + 3] = SHADOW_RADIAL_LUT[r2Idx];
    }
  }
  shctx.putImageData(shImg, 0, 0);
  const contactShadowMap = register(new THREE.CanvasTexture(shCanvas), true, 1, 1);
  contactShadowMap.wrapS = THREE.ClampToEdgeWrapping;
  contactShadowMap.wrapT = THREE.ClampToEdgeWrapping;

  // 10. Soft Particle Sprite via Pre-computed Particle Falloff LUT
  const ptCanvas = document.createElement('canvas');
  ptCanvas.width = 64;
  ptCanvas.height = 64;
  const ptctx = ptCanvas.getContext('2d')!;
  const ptImg = ptctx.createImageData(64, 64);
  const ptData = ptImg.data;
  const ptInvR2 = 255 / (30 * 30);
  for (let y = 0; y < 64; y++) {
    const dy = y - 32;
    const row = y * 64;
    for (let x = 0; x < 64; x++) {
      const dx = x - 32;
      const r2Idx = Math.min(255, ((dx * dx + dy * dy) * ptInvR2) | 0);
      const idx = (row + x) * 4;
      ptData[idx] = 255;
      ptData[idx + 1] = 255;
      ptData[idx + 2] = 255;
      ptData[idx + 3] = PARTICLE_RADIAL_LUT[r2Idx];
    }
  }
  ptctx.putImageData(ptImg, 0, 0);
  const particleMap = register(new THREE.CanvasTexture(ptCanvas), true, 1, 1);
  particleMap.wrapS = THREE.ClampToEdgeWrapping;
  particleMap.wrapT = THREE.ClampToEdgeWrapping;

  return {
    asphaltMap,
    asphaltNormalMap,
    asphaltRoughnessMap,
    curbMap,
    barrierMap,
    tecproMap,
    catchFenceMap,
    chevronMap,
    paintedRunoffMap,
    grassMap,
    sandMap,
    gravelMap,
    vergeMap,
    rockCliffMap,
    dirtWearMap,
    carbonMap,
    wheelSpokeMap,
    wheelCoverMap,
    brakeDiscMap,
    startFinishMap,
    bannerMap,
    pitBuildingMap,
    cityFacadeMap,
    tireSidewallMap,
    tireGroovedMap,
    board200Map,
    board150Map,
    board100Map,
    board50Map,
    drsBoardMap,
    marshalSignMap,
    contactShadowMap,
    particleMap,
    dispose: () => {
      textures.forEach((t) => t.dispose());
    },
  };
}
