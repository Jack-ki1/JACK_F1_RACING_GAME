import * as THREE from 'three';
import { getDeviceProfile, getRecommendedAnisotropy } from './deviceProfile';

export interface ProceduralTexturePack {
  asphaltMap: THREE.CanvasTexture;
  asphaltNormalMap: THREE.CanvasTexture;
  asphaltRoughnessMap: THREE.CanvasTexture;
  curbMap: THREE.CanvasTexture;
  curbNormalMap: THREE.CanvasTexture;
  curbRoughnessMap: THREE.CanvasTexture;
  concreteMap: THREE.CanvasTexture;
  concreteNormalMap: THREE.CanvasTexture;
  concreteRoughnessMap: THREE.CanvasTexture;
  barrierMap: THREE.CanvasTexture;
  barrierNormalMap: THREE.CanvasTexture;
  tecproMap: THREE.CanvasTexture;
  catchFenceMap: THREE.CanvasTexture;
  chevronMap: THREE.CanvasTexture;
  paintedRunoffMap: THREE.CanvasTexture;
  grassMap: THREE.CanvasTexture;
  sandMap: THREE.CanvasTexture;
  gravelMap: THREE.CanvasTexture;
  gravelNormalMap: THREE.CanvasTexture;
  gravelRoughnessMap: THREE.CanvasTexture;
  vergeMap: THREE.CanvasTexture;
  rockCliffMap: THREE.CanvasTexture;
  dirtWearMap: THREE.CanvasTexture;
  soilDirtMap: THREE.CanvasTexture;
  terrainNormalMap: THREE.CanvasTexture;
  carbonMap: THREE.CanvasTexture;
  wheelSpokeMap: THREE.CanvasTexture;
  wheelCoverMap: THREE.CanvasTexture;
  brakeDiscMap: THREE.CanvasTexture;
  startFinishMap: THREE.CanvasTexture;
  bannerMap: THREE.CanvasTexture;
  bannerMapTiled: THREE.CanvasTexture;
  bannerVerticalBlueMap: THREE.CanvasTexture;
  bannerVerticalOrangeMap: THREE.CanvasTexture;
  gantrySignMap: THREE.CanvasTexture;
  pitBuildingMap: THREE.CanvasTexture;
  cityFacadeMap: THREE.CanvasTexture;
  historicFacadeMap: THREE.CanvasTexture;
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

  // 1. Asphalt Albedo Map (rich mineral basalt/granite tarmac; crisp FIA edge lines rendered via SDF in asphalt shader)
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
      const macro = toroidalFbm(u, v, 4, 2, 19);
      const microFbm = toroidalFbm(u, v, 18, 2, 73);
      const grain = toroidalHash((x * 17 + y * 11) | 0, (y * 23 - x * 7) | 0, 512, 41);
      // Twin-track tire wear darkening + outer edge marbles zone
      const trackL = Math.exp(-Math.pow((u - 0.37) / 0.14, 2));
      const trackR = Math.exp(-Math.pow((u - 0.63) / 0.14, 2));
      const groove = (trackL + trackR) * 0.72 + Math.exp(-Math.pow((u - 0.5) / 0.24, 2)) * 0.28;
      const shoulderDark = Math.exp(-Math.pow((u - 0.08) / 0.075, 2)) + Math.exp(-Math.pow((u - 0.92) / 0.075, 2));
      const base = 53 + (macro - 0.5) * 10 + (microFbm - 0.5) * 14 + (grain - 0.5) * 26 - groove * 10 - shoulderDark * 8;
      const idx = (y * aSize + x) * 4;
      aData[idx] = Math.max(22, Math.min(108, base + 1)) | 0;
      aData[idx + 1] = Math.max(23, Math.min(110, base + 2)) | 0;
      aData[idx + 2] = Math.max(26, Math.min(115, base + 4)) | 0;
      aData[idx + 3] = 255;
    }
  }
  const stoneCount = compact ? 14000 : 52000;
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
    splatPixelLut(aData, aSize, aSize, x, y, r, g, b, 78);
  }
  const marbleCount = compact ? 320 : 1120;
  for (let i = 0; i < marbleCount; i++) {
    const f1 = NOISE_FLOAT_LUT[(i * 97) & LUT_MASK];
    const f2 = NOISE_FLOAT_LUT[(i * 251 + 13) & LUT_MASK];
    const edge = ((i & 1) === 0 ? 16 + f1 * 62 : 434 + f1 * 62) * aScale;
    const my = f2 * aSize;
    for (let dy = 0; dy < 3; dy++) {
      splatPixelLut(aData, aSize, aSize, edge, my + dy, 9, 10, 13, 92);
    }
  }
  actx.putImageData(aImg, 0, 0);
  const asphaltMap = register(new THREE.CanvasTexture(asphaltCanvas), true, 1, 1);

  // 1b. Asphalt Fine Aggregate Normal Map (crisp high-frequency crushed basalt micro-relief)
  const nSize = compact ? 256 : 512;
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
      const vor = toroidalVoronoiEdge(u, v, compact ? 48 : 72, 77);
      const microA = NOISE_FLOAT_LUT[((y * 53 + x * 19) ^ (x * 11)) & LUT_MASK];
      const microB = NOISE_FLOAT_LUT[((y * 17 - x * 41) ^ (y * 29)) & LUT_MASK];
      nHeight[y * nSize + x] = vor.edge * 0.45 + (vor.cellId - 0.5) * 0.24 + microA * 0.21 + microB * 0.10;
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
      const ix = Math.max(0, Math.min(SOBEL_BINS - 1, Math.round((hL - hR) * 25) + SOBEL_HALF));
      const iy = Math.max(0, Math.min(SOBEL_BINS - 1, Math.round((hU - hD) * 25) + SOBEL_HALF));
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

  // 1c. Asphalt Fine Aggregate Roughness Map (micro-stone contrast + polished twin racing tracks)
  const rSize = compact ? 256 : 512;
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
      const gL = Math.exp(-Math.pow((u - 0.37) / 0.13, 2));
      const gR = Math.exp(-Math.pow((u - 0.63) / 0.13, 2));
      const groove = (gL + gR) * 0.75 + Math.exp(-Math.pow((u - 0.5) / 0.24, 2)) * 0.25;
      const fineNoise = toroidalFbm(u, v, 24, 2, 131);
      const gr = NOISE_FLOAT_LUT[(y * 41 + x * 17) & LUT_MASK];
      const rv = Math.max(140, Math.min(244, 220 - groove * 38 + (fineNoise - 0.5) * 24 + (gr - 0.5) * 24)) | 0;
      const idx = (y * rSize + x) * 4;
      rData[idx] = rv;
      rData[idx + 1] = rv;
      rData[idx + 2] = rv;
      rData[idx + 3] = 255;
    }
  }
  rctx.putImageData(rImg, 0, 0);
  const asphaltRoughnessMap = register(new THREE.CanvasTexture(roughCanvas), false, 1, 1);

  // 2. Weathered FIA Red & Off-White Painted Sawtooth Concrete Curbs + Rubber Scuffs
  const curbCanvas = document.createElement('canvas');
  curbCanvas.width = 128;
  curbCanvas.height = 256;
  const cctx = curbCanvas.getContext('2d')!;
  cctx.fillStyle = '#c42121';
  cctx.fillRect(0, 0, 128, 128);
  cctx.fillStyle = '#e6e9ef';
  cctx.fillRect(0, 128, 128, 128);
  // Concrete block expansion grooves, sawtooth lip highlight & shadowed drainage recess
  for (let y = 0; y < 256; y += 32) {
    cctx.fillStyle = 'rgba(8, 10, 14, 0.42)';
    cctx.fillRect(0, y + 25, 128, 7);
    cctx.fillStyle = 'rgba(255, 255, 255, 0.22)';
    cctx.fillRect(0, y, 128, 4);
  }
  // Darkened kerb outer drainage lip & weathered road grime along edges
  const curbEdgeGrad = cctx.createLinearGradient(0, 0, 128, 0);
  curbEdgeGrad.addColorStop(0, 'rgba(14, 16, 20, 0.34)');
  curbEdgeGrad.addColorStop(0.14, 'rgba(0, 0, 0, 0.0)');
  curbEdgeGrad.addColorStop(0.86, 'rgba(0, 0, 0, 0.0)');
  curbEdgeGrad.addColorStop(1, 'rgba(20, 18, 14, 0.42)');
  cctx.fillStyle = curbEdgeGrad;
  cctx.fillRect(0, 0, 128, 256);

  const cImg = cctx.getImageData(0, 0, 128, 256);
  const cData = cImg.data;
  // Concrete aggregate speckle + dark rubber apex scuff marks
  for (let i = 0; i < 1600; i++) {
    const sx = (NOISE_FLOAT_LUT[(i * 43) & LUT_MASK] * 114) | 0;
    const sy = (NOISE_FLOAT_LUT[(i * 89) & LUT_MASK] * 254) | 0;
    const alpha = i % 3 === 0 ? 72 : 38;
    for (let dx = 0; dx < 12; dx++) {
      splatPixelLut(cData, 128, 256, sx + dx, sy, 14, 16, 20, alpha);
    }
  }
  for (let i = 0; i < 950; i++) {
    const px = (NOISE_FLOAT_LUT[(i * 131 + 5) & LUT_MASK] * 127) | 0;
    const py = (NOISE_FLOAT_LUT[(i * 67 + 19) & LUT_MASK] * 255) | 0;
    const tone = (i & 1) === 0 ? 220 : 32;
    splatPixelLut(cData, 128, 256, px, py, tone, tone, tone, 26);
  }
  cctx.putImageData(cImg, 0, 0);
  const curbMap = register(new THREE.CanvasTexture(curbCanvas), true, 1, 1);

  // 2b. Curb Sawtooth Normal & Roughness Maps
  const cnCanvas = document.createElement('canvas');
  cnCanvas.width = 128;
  cnCanvas.height = 256;
  const cnctx = cnCanvas.getContext('2d')!;
  const cnImg = cnctx.createImageData(128, 256);
  const crCanvas = document.createElement('canvas');
  crCanvas.width = 128;
  crCanvas.height = 256;
  const crctx = crCanvas.getContext('2d')!;
  const crImg = crctx.createImageData(128, 256);
  const curbH = new Float32Array(128 * 256);
  for (let y = 0; y < 256; y++) {
    const sawPhase = (y % 32) / 32;
    const sawH = sawPhase < 0.78 ? sawPhase / 0.78 : (1 - sawPhase) / 0.22;
    for (let x = 0; x < 128; x++) {
      const gr = NOISE_FLOAT_LUT[(y * 37 + x * 19) & LUT_MASK];
      const concrete = 0.5 + (gr - 0.5) * 0.30 + sawH * 0.62;
      curbH[y * 128 + x] = concrete;
      const scuff = Math.sin(y * 0.14 + x * 0.05) * 0.5 + 0.5;
      const rv = Math.max(105, Math.min(238, 182 - scuff * 34 + (gr - 0.5) * 28)) | 0;
      const idx = (y * 128 + x) * 4;
      crImg.data[idx] = rv;
      crImg.data[idx + 1] = rv;
      crImg.data[idx + 2] = rv;
      crImg.data[idx + 3] = 255;
    }
  }
  for (let y = 0; y < 256; y++) {
    const yU = (y - 1) & 255;
    const yD = (y + 1) & 255;
    for (let x = 0; x < 128; x++) {
      const hL = curbH[y * 128 + ((x - 1) & 127)];
      const hR = curbH[y * 128 + ((x + 1) & 127)];
      const hU = curbH[yU * 128 + x];
      const hD = curbH[yD * 128 + x];
      const ix = Math.max(0, Math.min(SOBEL_BINS - 1, Math.round((hL - hR) * 26) + SOBEL_HALF));
      const iy = Math.max(0, Math.min(SOBEL_BINS - 1, Math.round((hU - hD) * 26) + SOBEL_HALF));
      const lutOff = (iy * SOBEL_BINS + ix) * 3;
      const idx = (y * 128 + x) * 4;
      cnImg.data[idx] = SOBEL_NORMAL_LUT[lutOff];
      cnImg.data[idx + 1] = SOBEL_NORMAL_LUT[lutOff + 1];
      cnImg.data[idx + 2] = SOBEL_NORMAL_LUT[lutOff + 2];
      cnImg.data[idx + 3] = 255;
    }
  }
  cnctx.putImageData(cnImg, 0, 0);
  crctx.putImageData(crImg, 0, 0);
  const curbNormalMap = register(new THREE.CanvasTexture(cnCanvas), false, 1, 1);
  const curbRoughnessMap = register(new THREE.CanvasTexture(crCanvas), false, 1, 1);

  // 2c. Brushed Civil Concrete Slab Albedo, Normal & Roughness (pit apron, kerb backing slabs, drainage channels)
  const ccSize = compact ? 128 : 256;
  const concCanvas = document.createElement('canvas');
  concCanvas.width = ccSize;
  concCanvas.height = ccSize;
  const ccCtx = concCanvas.getContext('2d')!;
  const ccImg = ccCtx.createImageData(ccSize, ccSize);
  const ccNormCanvas = document.createElement('canvas');
  ccNormCanvas.width = ccSize;
  ccNormCanvas.height = ccSize;
  const ccnCtx = ccNormCanvas.getContext('2d')!;
  const ccnImg = ccnCtx.createImageData(ccSize, ccSize);
  const ccRoughCanvas = document.createElement('canvas');
  ccRoughCanvas.width = ccSize;
  ccRoughCanvas.height = ccSize;
  const ccrCtx = ccRoughCanvas.getContext('2d')!;
  const ccrImg = ccrCtx.createImageData(ccSize, ccSize);
  const ccH = new Float32Array(ccSize * ccSize);
  const ccMask = ccSize - 1;

  for (let y = 0; y < ccSize; y++) {
    const v = y / ccSize;
    for (let x = 0; x < ccSize; x++) {
      const u = x / ccSize;
      const n1 = toroidalFbm(u, v, 6, 3, 251);
      const brush = toroidalFbm(u * 3.0, v * 0.5, 18, 2, 311);
      const gr = NOISE_FLOAT_LUT[(y * 29 + x * 47) & LUT_MASK];
      const joint = (x % (ccSize >> 1) < 2 || y % (ccSize >> 1) < 2) ? 1 : 0;
      const val = 132 + (n1 - 0.5) * 28 + (brush - 0.5) * 18 + (gr - 0.5) * 16 - joint * 36;
      const idx = (y * ccSize + x) * 4;
      ccImg.data[idx] = Math.max(40, Math.min(220, val + 2)) | 0;
      ccImg.data[idx + 1] = Math.max(40, Math.min(218, val)) | 0;
      ccImg.data[idx + 2] = Math.max(38, Math.min(214, val - 4)) | 0;
      ccImg.data[idx + 3] = 255;

      ccH[y * ccSize + x] = brush * 0.45 + gr * 0.35 - joint * 0.55;
      const rv = Math.max(175, Math.min(248, 218 + (n1 - 0.5) * 28 + joint * 20)) | 0;
      ccrImg.data[idx] = rv;
      ccrImg.data[idx + 1] = rv;
      ccrImg.data[idx + 2] = rv;
      ccrImg.data[idx + 3] = 255;
    }
  }
  for (let y = 0; y < ccSize; y++) {
    const yU = (y - 1) & ccMask;
    const yD = (y + 1) & ccMask;
    for (let x = 0; x < ccSize; x++) {
      const hL = ccH[y * ccSize + ((x - 1) & ccMask)];
      const hR = ccH[y * ccSize + ((x + 1) & ccMask)];
      const hU = ccH[yU * ccSize + x];
      const hD = ccH[yD * ccSize + x];
      const ix = Math.max(0, Math.min(SOBEL_BINS - 1, Math.round((hL - hR) * 22) + SOBEL_HALF));
      const iy = Math.max(0, Math.min(SOBEL_BINS - 1, Math.round((hU - hD) * 22) + SOBEL_HALF));
      const lutOff = (iy * SOBEL_BINS + ix) * 3;
      const idx = (y * ccSize + x) * 4;
      ccnImg.data[idx] = SOBEL_NORMAL_LUT[lutOff];
      ccnImg.data[idx + 1] = SOBEL_NORMAL_LUT[lutOff + 1];
      ccnImg.data[idx + 2] = SOBEL_NORMAL_LUT[lutOff + 2];
      ccnImg.data[idx + 3] = 255;
    }
  }
  ccCtx.putImageData(ccImg, 0, 0);
  ccnCtx.putImageData(ccnImg, 0, 0);
  ccrCtx.putImageData(ccrImg, 0, 0);
  const concreteMap = register(new THREE.CanvasTexture(concCanvas), true, 1, 1);
  const concreteNormalMap = register(new THREE.CanvasTexture(ccNormCanvas), false, 1, 1);
  const concreteRoughnessMap = register(new THREE.CanvasTexture(ccRoughCanvas), false, 1, 1);

  // 3. Galvanized Steel Triple-Wave W-Beam Motorsport Armco + Concrete Jersey Plinth + FIA Top Trim
  const barrierCanvas = document.createElement('canvas');
  barrierCanvas.width = 256;
  barrierCanvas.height = 128;
  const bctx = barrierCanvas.getContext('2d')!;
  const armcoBg = bctx.createLinearGradient(0, 0, 0, 128);
  armcoBg.addColorStop(0, '#5a6472');
  armcoBg.addColorStop(0.55, '#47505d');
  armcoBg.addColorStop(0.84, '#37404c');
  armcoBg.addColorStop(1, '#78828e');
  bctx.fillStyle = armcoBg;
  bctx.fillRect(0, 0, 256, 128);
  // Two crisp horizontal galvanized corrugated W-beam steel guardrails
  for (const ry of [14, 60]) {
    const beamG = bctx.createLinearGradient(0, ry, 0, ry + 36);
    beamG.addColorStop(0, '#cbd5e1');
    beamG.addColorStop(0.24, '#94a3b8');
    beamG.addColorStop(0.48, '#475569');
    beamG.addColorStop(0.74, '#b8c3d0');
    beamG.addColorStop(1, '#64748b');
    bctx.fillStyle = beamG;
    bctx.fillRect(0, ry, 256, 36);
    bctx.fillStyle = 'rgba(255, 255, 255, 0.28)';
    bctx.fillRect(0, ry + 3, 256, 3);
    bctx.fillStyle = 'rgba(15, 23, 42, 0.42)';
    bctx.fillRect(0, ry + 16, 256, 4);
  }
  // Subtle FIA red-and-white top safety cap rail (clean motorsport visual rhythm without solid red wall clutter)
  bctx.fillStyle = '#c81e1e';
  bctx.fillRect(0, 2, 128, 8);
  bctx.fillStyle = '#e2e8f0';
  bctx.fillRect(128, 2, 128, 8);
  // Concrete base kerb plinth & recessed splice plates with hex bolts
  bctx.fillStyle = '#8b95a3';
  bctx.fillRect(0, 106, 256, 22);
  bctx.fillStyle = 'rgba(15, 23, 42, 0.32)';
  bctx.fillRect(0, 104, 256, 4);
  for (let bx = 14; bx < 256; bx += 64) {
    bctx.fillStyle = 'rgba(15, 23, 42, 0.48)';
    bctx.fillRect(bx, 12, 6, 94);
    bctx.fillStyle = '#e2e8f0';
    bctx.fillRect(bx + 1, 20, 3, 3);
    bctx.fillRect(bx + 1, 41, 3, 3);
    bctx.fillRect(bx + 1, 66, 3, 3);
    bctx.fillRect(bx + 1, 87, 3, 3);
  }
  // Subtle weathered tire scuff streaks along steel rail ribs
  bctx.fillStyle = 'rgba(12, 15, 20, 0.22)';
  bctx.fillRect(36, 28, 48, 8);
  bctx.fillRect(156, 72, 66, 9);
  const barrierMap = register(new THREE.CanvasTexture(barrierCanvas), true, 1, 1);

  const bnCanvas = document.createElement('canvas');
  bnCanvas.width = 256;
  bnCanvas.height = 128;
  const bNormCtx = bnCanvas.getContext('2d')!;
  const bnImg = bNormCtx.createImageData(256, 128);
  const bH = new Float32Array(256 * 128);
  for (let y = 0; y < 128; y++) {
    let rib = 0;
    for (const ry of [14, 60]) {
      if (y >= ry && y < ry + 36) {
        const t = (y - ry) / 36;
        rib = Math.sin(t * Math.PI * 2) * 0.45 + Math.sin(t * Math.PI) * 0.65;
      }
    }
    for (let x = 0; x < 256; x++) {
      const seam = (x % 64) >= 14 && (x % 64) <= 19 ? -0.35 : 0;
      const grain = NOISE_FLOAT_LUT[(y * 23 + x * 41) & LUT_MASK] * 0.08;
      bH[y * 256 + x] = rib + seam + grain;
    }
  }
  for (let y = 0; y < 128; y++) {
    const yU = (y - 1) & 127;
    const yD = (y + 1) & 127;
    for (let x = 0; x < 256; x++) {
      const hL = bH[y * 256 + ((x - 1) & 255)];
      const hR = bH[y * 256 + ((x + 1) & 255)];
      const hU = bH[yU * 256 + x];
      const hD = bH[yD * 256 + x];
      const ix = Math.max(0, Math.min(SOBEL_BINS - 1, Math.round((hL - hR) * 28) + SOBEL_HALF));
      const iy = Math.max(0, Math.min(SOBEL_BINS - 1, Math.round((hU - hD) * 28) + SOBEL_HALF));
      const lutOff = (iy * SOBEL_BINS + ix) * 3;
      const idx = (y * 256 + x) * 4;
      bnImg.data[idx] = SOBEL_NORMAL_LUT[lutOff];
      bnImg.data[idx + 1] = SOBEL_NORMAL_LUT[lutOff + 1];
      bnImg.data[idx + 2] = SOBEL_NORMAL_LUT[lutOff + 2];
      bnImg.data[idx + 3] = 255;
    }
  }
  bNormCtx.putImageData(bnImg, 0, 0);
  const barrierNormalMap = register(new THREE.CanvasTexture(bnCanvas), false, 1, 1);

  // 3b. Red & White Interlocking TecPro Corner Impact Barrier with Molded Seams & Scuffs
  const tecCanvas = document.createElement('canvas');
  tecCanvas.width = 256;
  tecCanvas.height = 128;
  const tpctx = tecCanvas.getContext('2d')!;
  tpctx.fillStyle = '#cf2020';
  tpctx.fillRect(0, 0, 128, 128);
  tpctx.fillStyle = '#e8edf3';
  tpctx.fillRect(128, 0, 128, 128);
  tpctx.fillStyle = 'rgba(0,0,0,0.34)';
  tpctx.fillRect(122, 0, 10, 128);
  tpctx.fillRect(246, 0, 10, 128);
  tpctx.fillRect(0, 56, 256, 6);
  tpctx.fillRect(0, 114, 256, 14);
  tpctx.fillStyle = 'rgba(255,255,255,0.22)';
  tpctx.fillRect(0, 4, 256, 7);
  tpctx.fillStyle = 'rgba(20, 22, 26, 0.20)';
  tpctx.fillRect(26, 72, 64, 18);
  tpctx.fillRect(156, 66, 56, 18);
  const tecproMap = register(new THREE.CanvasTexture(tecCanvas), true, 1, 1);

  // 3c. High-Resolution FIA Woven Steel Catch-Fence Mesh & Tension Cables
  const fcSize = compact ? 256 : 512;
  const fcStep = compact ? 14 : 20;
  const fenceCanvas = document.createElement('canvas');
  fenceCanvas.width = fcSize;
  fenceCanvas.height = fcSize;
  const fctx = fenceCanvas.getContext('2d')!;
  fctx.clearRect(0, 0, fcSize, fcSize);
  fctx.strokeStyle = 'rgba(204, 214, 228, 0.86)';
  fctx.lineWidth = compact ? 1.8 : 2.1;
  for (let i = -fcSize; i < fcSize * 2; i += fcStep) {
    fctx.beginPath();
    fctx.moveTo(i, 0);
    fctx.lineTo(i + fcSize, fcSize);
    fctx.stroke();
    fctx.beginPath();
    fctx.moveTo(i + fcSize, 0);
    fctx.lineTo(i, fcSize);
    fctx.stroke();
  }
  // Tensioned horizontal galvanized steel safety cables
  for (const frac of [0.11, 0.30, 0.50, 0.70, 0.89]) {
    const cy = Math.round(frac * fcSize);
    fctx.fillStyle = '#475569';
    fctx.fillRect(0, cy, fcSize, compact ? 3 : 4);
    fctx.fillStyle = 'rgba(241, 245, 249, 0.72)';
    fctx.fillRect(0, cy, fcSize, 1);
  }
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

  // 3e. Dark Anti-Skid Charcoal Asphalt Runoff Apron with Restrained FIA Friction Chevrons & Rubber Skid Marks
  const roSize = compact ? 128 : 256;
  const roScale = roSize / 256;
  const runoffCanvas = document.createElement('canvas');
  runoffCanvas.width = roSize;
  runoffCanvas.height = roSize;
  const roctx = runoffCanvas.getContext('2d')!;
  roctx.fillStyle = '#1e222a';
  roctx.fillRect(0, 0, roSize, roSize);
  const roGrad = roctx.createLinearGradient(0, 0, roSize, 0);
  roGrad.addColorStop(0, 'rgba(10, 12, 16, 0.42)');
  roGrad.addColorStop(0.5, 'rgba(30, 34, 42, 0.12)');
  roGrad.addColorStop(1, 'rgba(12, 14, 18, 0.36)');
  roctx.fillStyle = roGrad;
  roctx.fillRect(0, 0, roSize, roSize);

  // Restrained FIA slate-blue & motorsport crimson outer deceleration chevrons (not rainbow stripes!)
  const roStep = Math.round(52 * roScale);
  for (let i = -roSize; i < roSize * 2; i += roStep) {
    const bandIdx = Math.floor(i / roStep);
    roctx.fillStyle =
      (bandIdx & 1) === 0
        ? 'rgba(37, 99, 235, 0.44)'
        : 'rgba(185, 28, 28, 0.44)';
    roctx.beginPath();
    roctx.moveTo(roSize * 0.28, i);
    roctx.lineTo(roSize * 0.94, i + 96 * roScale);
    roctx.lineTo(roSize * 0.94, i + 114 * roScale);
    roctx.lineTo(roSize * 0.28, i + 18 * roScale);
    roctx.closePath();
    roctx.fill();
  }
  // Inner drainage channel slot + curved rubber recovery skid marks
  roctx.fillStyle = 'rgba(10, 12, 16, 0.62)';
  roctx.fillRect(Math.round(8 * roScale), 0, Math.max(2, Math.round(5 * roScale)), roSize);
  roctx.strokeStyle = 'rgba(9, 10, 14, 0.42)';
  roctx.lineWidth = Math.max(2, Math.round(4 * roScale));
  for (let rIdx = 0; rIdx < 3; rIdx++) {
    roctx.beginPath();
    roctx.moveTo(4 * roScale, (28 + rIdx * 76) * roScale);
    roctx.quadraticCurveTo(roSize * 0.55, (64 + rIdx * 70) * roScale, roSize * 0.88, (112 + rIdx * 62) * roScale);
    roctx.stroke();
  }
  const roImg = roctx.getImageData(0, 0, roSize, roSize);
  const roData = roImg.data;
  const roCount = compact ? 1800 : 6200;
  for (let i = 0; i < roCount; i++) {
    const shade = (i & 1) === 0 ? 16 : 210;
    splatPixelLut(
      roData,
      roSize,
      roSize,
      NOISE_FLOAT_LUT[(i * 71) & LUT_MASK] * roSize,
      NOISE_FLOAT_LUT[(i * 157) & LUT_MASK] * roSize,
      shade,
      shade,
      shade,
      24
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

  // 4b. Coarse Crushed-Stone Gravel Trap Texture + Normal & Roughness Maps
  const grSize = compact ? 128 : 256;
  const gravCanvas = document.createElement('canvas');
  gravCanvas.width = grSize;
  gravCanvas.height = grSize;
  const grctx = gravCanvas.getContext('2d')!;
  const grImg = grctx.createImageData(grSize, grSize);
  const grData = grImg.data;
  const gravNormCanvas = document.createElement('canvas');
  gravNormCanvas.width = grSize;
  gravNormCanvas.height = grSize;
  const grnCtx = gravNormCanvas.getContext('2d')!;
  const grnImg = grnCtx.createImageData(grSize, grSize);
  const gravRoughCanvas = document.createElement('canvas');
  gravRoughCanvas.width = grSize;
  gravRoughCanvas.height = grSize;
  const grrCtx = gravRoughCanvas.getContext('2d')!;
  const grrImg = grrCtx.createImageData(grSize, grSize);
  const grH = new Float32Array(grSize * grSize);
  const grMask = grSize - 1;

  for (let y = 0; y < grSize; y++) {
    const v = y / grSize;
    for (let x = 0; x < grSize; x++) {
      const u = x / grSize;
      const vor = toroidalVoronoiEdge(u, v, compact ? 20 : 32, 401);
      const rake = Math.sin((v * 16 + Math.sin(u * Math.PI * 2) * 0.25) * Math.PI * 2) * 0.5 + 0.5;
      const pebbleShade = 128 + vor.cellId * 52 + (vor.edge > 0.22 ? 12 : -30) + (rake - 0.5) * 26;
      const idx = (y * grSize + x) * 4;
      grData[idx] = Math.max(48, Math.min(235, pebbleShade + 12)) | 0;
      grData[idx + 1] = Math.max(44, Math.min(226, pebbleShade + 4)) | 0;
      grData[idx + 2] = Math.max(38, Math.min(210, pebbleShade - 10)) | 0;
      grData[idx + 3] = 255;

      grH[y * grSize + x] = vor.edge * 0.65 + rake * 0.35 + (vor.cellId - 0.5) * 0.25;
      const rv = Math.max(195, Math.min(252, 232 - vor.edge * 18 + (vor.cellId - 0.5) * 20)) | 0;
      grrImg.data[idx] = rv;
      grrImg.data[idx + 1] = rv;
      grrImg.data[idx + 2] = rv;
      grrImg.data[idx + 3] = 255;
    }
  }
  for (let y = 0; y < grSize; y++) {
    const yU = (y - 1) & grMask;
    const yD = (y + 1) & grMask;
    for (let x = 0; x < grSize; x++) {
      const hL = grH[y * grSize + ((x - 1) & grMask)];
      const hR = grH[y * grSize + ((x + 1) & grMask)];
      const hU = grH[yU * grSize + x];
      const hD = grH[yD * grSize + x];
      const ix = Math.max(0, Math.min(SOBEL_BINS - 1, Math.round((hL - hR) * 30) + SOBEL_HALF));
      const iy = Math.max(0, Math.min(SOBEL_BINS - 1, Math.round((hU - hD) * 30) + SOBEL_HALF));
      const lutOff = (iy * SOBEL_BINS + ix) * 3;
      const idx = (y * grSize + x) * 4;
      grnImg.data[idx] = SOBEL_NORMAL_LUT[lutOff];
      grnImg.data[idx + 1] = SOBEL_NORMAL_LUT[lutOff + 1];
      grnImg.data[idx + 2] = SOBEL_NORMAL_LUT[lutOff + 2];
      grnImg.data[idx + 3] = 255;
    }
  }
  grctx.putImageData(grImg, 0, 0);
  grnCtx.putImageData(grnImg, 0, 0);
  grrCtx.putImageData(grrImg, 0, 0);
  const gravelMap = register(new THREE.CanvasTexture(gravCanvas), true, 1, 1);
  const gravelNormalMap = register(new THREE.CanvasTexture(gravNormCanvas), false, 1, 1);
  const gravelRoughnessMap = register(new THREE.CanvasTexture(gravRoughCanvas), false, 1, 1);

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

  // 4c-soil. Organic Trackside Soil, Clay Loam & Damp Earth Verge Transition Texture
  const soilCanvas = document.createElement('canvas');
  soilCanvas.width = rkSize;
  soilCanvas.height = rkSize;
  const slCtx = soilCanvas.getContext('2d')!;
  const slImg = slCtx.createImageData(rkSize, rkSize);
  const slData = slImg.data;
  for (let y = 0; y < rkSize; y++) {
    const v = y / rkSize;
    for (let x = 0; x < rkSize; x++) {
      const u = x / rkSize;
      const loam = toroidalFbm(u, v, 5, 3, 1307);
      const clod = toroidalFbm(u, v, 14, 2, 1429);
      const pebble = NOISE_FLOAT_LUT[(y * 53 + x * 37) & LUT_MASK];
      const base = 72 + loam * 36 + (clod - 0.5) * 28 + (pebble - 0.5) * 18;
      const idx = (y * rkSize + x) * 4;
      slData[idx] = Math.max(28, Math.min(185, base + 18)) | 0;
      slData[idx + 1] = Math.max(24, Math.min(162, base + 4)) | 0;
      slData[idx + 2] = Math.max(18, Math.min(132, base - 16)) | 0;
      slData[idx + 3] = 255;
    }
  }
  slCtx.putImageData(slImg, 0, 0);
  const soilDirtMap = register(new THREE.CanvasTexture(soilCanvas), true, 1, 1);

  // 4c-terrain-normal. Multi-scale Natural Ground Micro-Relief Normal Map (grass/soil/sand/rock grazing-angle detail)
  const tnCanvas = document.createElement('canvas');
  tnCanvas.width = rkSize;
  tnCanvas.height = rkSize;
  const tnCtx = tnCanvas.getContext('2d')!;
  const tnImg = tnCtx.createImageData(rkSize, rkSize);
  const tnH = new Float32Array(rkSize * rkSize);
  const rkMask = rkSize - 1;
  for (let y = 0; y < rkSize; y++) {
    const v = y / rkSize;
    for (let x = 0; x < rkSize; x++) {
      const u = x / rkSize;
      const tussock = toroidalFbm(u, v, 10, 3, 1423);
      const ripple = toroidalFbm(u * 2.0, v * 0.5, 18, 2, 1511);
      const grain = NOISE_FLOAT_LUT[(y * 31 + x * 43) & LUT_MASK];
      tnH[y * rkSize + x] = tussock * 0.52 + ripple * 0.28 + grain * 0.2;
    }
  }
  for (let y = 0; y < rkSize; y++) {
    const yU = (y - 1) & rkMask;
    const yD = (y + 1) & rkMask;
    for (let x = 0; x < rkSize; x++) {
      const hL = tnH[y * rkSize + ((x - 1) & rkMask)];
      const hR = tnH[y * rkSize + ((x + 1) & rkMask)];
      const hU = tnH[yU * rkSize + x];
      const hD = tnH[yD * rkSize + x];
      const ix = Math.max(0, Math.min(SOBEL_BINS - 1, Math.round((hL - hR) * 24) + SOBEL_HALF));
      const iy = Math.max(0, Math.min(SOBEL_BINS - 1, Math.round((hU - hD) * 24) + SOBEL_HALF));
      const lutOff = (iy * SOBEL_BINS + ix) * 3;
      const idx = (y * rkSize + x) * 4;
      tnImg.data[idx] = SOBEL_NORMAL_LUT[lutOff];
      tnImg.data[idx + 1] = SOBEL_NORMAL_LUT[lutOff + 1];
      tnImg.data[idx + 2] = SOBEL_NORMAL_LUT[lutOff + 2];
      tnImg.data[idx + 3] = 255;
    }
  }
  tnCtx.putImageData(tnImg, 0, 0);
  const terrainNormalMap = register(new THREE.CanvasTexture(tnCanvas), false, 1, 1);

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

  // 6. Crisp Motorsport Trackside Hoarding Banner (generous margins, clean geometric panels — never clips text!)
  const banCanvas = document.createElement('canvas');
  banCanvas.width = 512;
  banCanvas.height = 128;
  const bnctx = banCanvas.getContext('2d')!;
  bnctx.fillStyle = '#0c1322';
  bnctx.fillRect(0, 0, 512, 128);
  // Brushed architectural top/bottom safety trim
  bnctx.fillStyle = '#dc2626';
  bnctx.fillRect(0, 0, 512, 10);
  bnctx.fillRect(0, 118, 512, 10);
  // Vertical panel seam dividers so repeated barriers never clip text
  for (const px of [0, 256]) {
    bnctx.fillStyle = '#182438';
    bnctx.fillRect(px + 10, 18, 236, 92);
    // Clean diagonal speed chevron motif on left of panel
    bnctx.fillStyle = '#dc2626';
    bnctx.beginPath();
    bnctx.moveTo(px + 16, 18);
    bnctx.lineTo(px + 42, 18);
    bnctx.lineTo(px + 28, 110);
    bnctx.lineTo(px + 10, 110);
    bnctx.closePath();
    bnctx.fill();
    bnctx.fillStyle = '#38bdf8';
    bnctx.beginPath();
    bnctx.moveTo(px + 46, 18);
    bnctx.lineTo(px + 54, 18);
    bnctx.lineTo(px + 40, 110);
    bnctx.lineTo(px + 32, 110);
    bnctx.closePath();
    bnctx.fill();
    bnctx.fillStyle = 'rgba(241, 245, 249, 0.92)';
    bnctx.font = '700 28px "Plus Jakarta Sans", sans-serif';
    bnctx.textAlign = 'center';
    bnctx.textBaseline = 'middle';
    bnctx.fillText('APEX GP', px + 148, 65);
  }
  bnctx.fillStyle = '#070b14';
  bnctx.fillRect(253, 0, 6, 128);
  const bannerMap = register(new THREE.CanvasTexture(banCanvas), true, 1, 1);
  const bannerMapTiled = register(new THREE.CanvasTexture(banCanvas), true, 6, 1);

  // 6a-vert. Crisp Vertical Hanging Pole Banners (Vibrant Cobalt Blue & Motorsport Orange)
  const makeVerticalPoleBanner = (bgHex: string, accentHex: string, codeLabel: string) => {
    const vc = document.createElement('canvas');
    vc.width = 128;
    vc.height = 256;
    const vctx = vc.getContext('2d')!;
    vctx.fillStyle = bgHex;
    vctx.fillRect(0, 0, 128, 256);
    // Crisp top/bottom brushed silver metal hem clamps
    vctx.fillStyle = '#cbd5e1';
    vctx.fillRect(0, 0, 128, 12);
    vctx.fillRect(0, 244, 128, 12);
    // Clean white & accent side pinstripe
    vctx.fillStyle = accentHex;
    vctx.fillRect(10, 18, 108, 14);
    vctx.fillRect(10, 224, 108, 14);
    vctx.strokeStyle = 'rgba(255,255,255,0.82)';
    vctx.lineWidth = 4;
    vctx.strokeRect(10, 18, 108, 220);
    // Center speed chevron badge
    vctx.fillStyle = 'rgba(15, 23, 42, 0.28)';
    vctx.fillRect(18, 66, 92, 124);
    vctx.fillStyle = '#ffffff';
    vctx.font = '800 32px "Plus Jakarta Sans", sans-serif';
    vctx.textAlign = 'center';
    vctx.textBaseline = 'middle';
    vctx.fillText(codeLabel, 64, 128);
    const vtex = register(new THREE.CanvasTexture(vc), true, 1, 1);
    vtex.wrapS = THREE.ClampToEdgeWrapping;
    vtex.wrapT = THREE.ClampToEdgeWrapping;
    return vtex;
  };
  const bannerVerticalBlueMap = makeVerticalPoleBanner('#1d4ed8', '#38bdf8', 'APEX');
  const bannerVerticalOrangeMap = makeVerticalPoleBanner('#ea580c', '#fde047', 'GP');

  // 6b. Start/Finish Overhead Timing Bridge Signboard (1024x128 pre-balanced proportions for 16m wide beam)
  const gsCanvas = document.createElement('canvas');
  gsCanvas.width = 1024;
  gsCanvas.height = 128;
  const gsctx = gsCanvas.getContext('2d')!;
  gsctx.fillStyle = '#0b1120';
  gsctx.fillRect(0, 0, 1024, 128);
  gsctx.fillStyle = '#dc2626';
  gsctx.fillRect(0, 0, 1024, 8);
  gsctx.fillStyle = '#38bdf8';
  gsctx.fillRect(0, 120, 1024, 8);
  // Crisp carbon architectural panel dividers & diagonal speed chevrons on wings
  gsctx.fillStyle = '#141d2e';
  gsctx.fillRect(110, 18, 804, 92);
  for (let r = 0; r < 4; r++) {
    for (let c = 0; c < 4; c++) {
      gsctx.fillStyle = (r + c) % 2 === 0 ? '#e2e8f0' : '#1e293b';
      gsctx.fillRect(20 + c * 16, 24 + r * 20, 16, 20);
      gsctx.fillRect(940 + c * 16, 24 + r * 20, 16, 20);
    }
  }
  gsctx.save();
  gsctx.translate(512, 66);
  gsctx.scale(0.56, 1.0);
  gsctx.fillStyle = '#f8fafc';
  gsctx.font = '800 42px "Plus Jakarta Sans", sans-serif';
  gsctx.textAlign = 'center';
  gsctx.textBaseline = 'middle';
  gsctx.fillText('GRAND PRIX TIMING', 0, 0);
  gsctx.restore();
  const gantrySignMap = register(new THREE.CanvasTexture(gsCanvas), true, 1, 1);
  gantrySignMap.wrapS = THREE.ClampToEdgeWrapping;
  gantrySignMap.wrapT = THREE.ClampToEdgeWrapping;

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
  // Recessed open numbered pit garage bays (14, 15, 16) + bright interior ceiling lights
  const bayNums = ['14', '15', '16'];
  const bayPositions = [20, 184, 348];
  for (let bi = 0; bi < bayPositions.length; bi++) {
    const gx = bayPositions[bi];
    pctx.fillStyle = '#e2e8f0';
    pctx.fillRect(gx - 4, 114, 152, 16);
    pctx.fillStyle = '#070a10';
    pctx.fillRect(gx, 130, 144, 126);
    // Overhead interior pit garage lighting strip + clean bay equipment silhouette
    pctx.fillStyle = '#f8fafc';
    pctx.fillRect(gx + 16, 136, 112, 4);
    pctx.fillStyle = '#1e293b';
    pctx.fillRect(gx + 10, 148, 124, 18);
    pctx.fillStyle = 'rgba(56, 189, 248, 0.45)';
    pctx.fillRect(gx + 16, 152, 44, 5);
    // Crisp garage bay number placard centered above the doorway
    pctx.fillStyle = '#0f172a';
    pctx.fillRect(gx + 54, 114, 36, 16);
    pctx.fillStyle = '#ffffff';
    pctx.font = '800 13px "JetBrains Mono", monospace';
    pctx.textAlign = 'center';
    pctx.textBaseline = 'middle';
    pctx.fillText(bayNums[bi], gx + 72, 122);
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

  // 7c. Riviera Historic Limestone & Shuttered Apartment Facade (Monaco / Baku)
  const histCanvas = document.createElement('canvas');
  histCanvas.width = 256;
  histCanvas.height = 512;
  const hctx = histCanvas.getContext('2d')!;
  const stoneGrad = hctx.createLinearGradient(0, 0, 0, 512);
  stoneGrad.addColorStop(0, '#f3ecdf');
  stoneGrad.addColorStop(0.75, '#e7dcc9');
  stoneGrad.addColorStop(1, '#d3c5ad');
  hctx.fillStyle = stoneGrad;
  hctx.fillRect(0, 0, 256, 512);
  // Subtle stucco & ashlar stone courses
  hctx.fillStyle = 'rgba(130, 112, 88, 0.14)';
  for (let y = 0; y < 512; y += 16) {
    hctx.fillRect(0, y, 256, 2);
  }
  // Ornate cornice trim at top & balcony string courses per floor
  hctx.fillStyle = '#c4b196';
  hctx.fillRect(0, 0, 256, 12);
  for (let y = 26; y < 445; y += 54) {
    hctx.fillStyle = '#cab99e';
    hctx.fillRect(0, y + 40, 256, 5);
    hctx.fillStyle = 'rgba(72, 58, 44, 0.18)';
    hctx.fillRect(0, y + 45, 256, 3);
    for (let x = 16; x < 240; x += 48) {
      // Recessed timber louvers + glass French doors + wrought-iron balcony railing
      hctx.fillStyle = '#3f5246';
      hctx.fillRect(x - 6, y, 6, 36);
      hctx.fillRect(x + 24, y, 6, 36);
      hctx.fillStyle = '#243242';
      hctx.fillRect(x, y + 2, 24, 34);
      hctx.fillStyle = 'rgba(186, 218, 242, 0.36)';
      hctx.fillRect(x + 2, y + 4, 9, 28);
      hctx.fillRect(x + 13, y + 4, 9, 28);
      // Limestone window lintel & iron balcony rail
      hctx.fillStyle = '#f5efe6';
      hctx.fillRect(x - 4, y - 4, 32, 4);
      hctx.fillStyle = '#1f2937';
      hctx.fillRect(x - 6, y + 27, 36, 3);
      for (let bx = x - 4; bx <= x + 28; bx += 6) {
        hctx.fillRect(bx, y + 27, 2, 12);
      }
    }
  }
  // Ground floor stone arcade shopfronts
  hctx.fillStyle = '#bcae97';
  hctx.fillRect(0, 448, 256, 64);
  for (let x = 18; x < 240; x += 60) {
    hctx.fillStyle = '#232933';
    hctx.fillRect(x, 462, 42, 50);
    hctx.fillStyle = 'rgba(253, 224, 150, 0.25)';
    hctx.fillRect(x + 4, 466, 34, 36);
  }
  const historicFacadeMap = register(new THREE.CanvasTexture(histCanvas), true, 1, 1);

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
    curbNormalMap,
    curbRoughnessMap,
    concreteMap,
    concreteNormalMap,
    concreteRoughnessMap,
    barrierMap,
    barrierNormalMap,
    tecproMap,
    catchFenceMap,
    chevronMap,
    paintedRunoffMap,
    grassMap,
    sandMap,
    gravelMap,
    gravelNormalMap,
    gravelRoughnessMap,
    vergeMap,
    rockCliffMap,
    dirtWearMap,
    soilDirtMap,
    terrainNormalMap,
    carbonMap,
    wheelSpokeMap,
    wheelCoverMap,
    brakeDiscMap,
    startFinishMap,
    bannerMap,
    bannerMapTiled,
    bannerVerticalBlueMap,
    bannerVerticalOrangeMap,
    gantrySignMap,
    pitBuildingMap,
    cityFacadeMap,
    historicFacadeMap,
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
