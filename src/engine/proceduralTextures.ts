import * as THREE from 'three';
import { getDeviceProfile, getRecommendedAnisotropy } from './deviceProfile';

export interface ProceduralTexturePack {
  asphaltMap: THREE.Texture;
  asphaltNormalMap: THREE.Texture;
  asphaltRoughnessMap: THREE.Texture;
  curbMap: THREE.CanvasTexture;
  curbNormalMap: THREE.CanvasTexture;
  curbRoughnessMap: THREE.CanvasTexture;
  concreteMap: THREE.Texture;
  concreteNormalMap: THREE.Texture;
  concreteRoughnessMap: THREE.Texture;
  barrierMap: THREE.CanvasTexture;
  barrierNormalMap: THREE.CanvasTexture;
  tecproMap: THREE.CanvasTexture;
  catchFenceMap: THREE.CanvasTexture;
  chevronMap: THREE.CanvasTexture;
  paintedRunoffMap: THREE.CanvasTexture;
  grassMap: THREE.Texture;
  grassNormalMap: THREE.Texture;
  grassRoughnessMap: THREE.Texture;
  sandMap: THREE.CanvasTexture;
  sandNormalMap: THREE.CanvasTexture;
  gravelMap: THREE.Texture;
  gravelNormalMap: THREE.Texture;
  gravelRoughnessMap: THREE.Texture;
  vergeMap: THREE.CanvasTexture;
  rockCliffMap: THREE.CanvasTexture;
  dirtWearMap: THREE.CanvasTexture;
  soilDirtMap: THREE.CanvasTexture;
  terrainNormalMap: THREE.CanvasTexture;
  barkMap: THREE.CanvasTexture;
  barkNormalMap: THREE.CanvasTexture;
  leafCardMap: THREE.CanvasTexture;
  palmFrondMap: THREE.CanvasTexture;
  carbonMap: THREE.CanvasTexture;
  wheelSpokeMap: THREE.CanvasTexture;
  wheelCoverMap: THREE.CanvasTexture;
  brakeDiscMap: THREE.CanvasTexture;
  startFinishMap: THREE.CanvasTexture;
  bannerMap: THREE.CanvasTexture;
  bannerMapTiled: THREE.CanvasTexture;
  sponsorAtlasMap: THREE.CanvasTexture;
  bannerVerticalBlueMap: THREE.CanvasTexture;
  bannerVerticalOrangeMap: THREE.CanvasTexture;
  gantrySignMap: THREE.CanvasTexture;
  pitBuildingMap: THREE.CanvasTexture;
  cityFacadeMap: THREE.CanvasTexture;
  historicFacadeMap: THREE.CanvasTexture;
  neonSignAtlasMap: THREE.CanvasTexture;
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
  /** Starts downloading the local PBR scans when a race scene is requested. */
  loadTrackSurfaceMaps: () => void;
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

  // Photo-scanned CC0 PBR surfaces from Poly Haven / ambientCG. Keep the procedural
  // bake in place until a circuit is actually requested so the home/garage experience
  // does not pay the download cost. The scan replaces the fallback asynchronously.
  const surfaceTextureStarters: Array<() => void> = [];
  let texturePackDisposed = false;
  const loadSurfaceTexture = (
    url: string,
    fallback: THREE.Texture,
    isColor: boolean,
    loadOnPhone = true
  ): THREE.Texture => {
    const tex = new THREE.Texture(fallback.image);
    tex.name = `track-pbr:${url.split('/').pop() ?? 'surface'}`;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.copy(fallback.repeat);
    tex.anisotropy = aniso;
    tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    tex.magFilter = THREE.LinearFilter;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.generateMipmaps = true;
    tex.needsUpdate = true;

    if (loadOnPhone || !profile.isMobilePhone) {
      const image = new Image();
      image.decoding = 'async';
      image.onload = () => {
        if (texturePackDisposed) return;
        tex.image = image;
        tex.needsUpdate = true;
      };
      image.onerror = () => {
        // Keep the deterministic procedural canvas fallback as a first-class offline fallback.
      };
      let started = false;
      surfaceTextureStarters.push(() => {
        if (started || texturePackDisposed) return;
        started = true;
        image.src = url;
      });
    }
    textures.push(tex);
    return tex;
  };

  const makeCanvas = (w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] => {
    const cv = document.createElement('canvas');
    cv.width = w;
    cv.height = h;
    return [cv, cv.getContext('2d')!];
  };
  const clampTex = (cv: HTMLCanvasElement, isColor = true, rx = 1, ry = 1) => {
    const t = register(new THREE.CanvasTexture(cv), isColor, rx, ry);
    t.wrapS = THREE.ClampToEdgeWrapping;
    t.wrapT = THREE.ClampToEdgeWrapping;
    return t;
  };

  // LUT-driven deterministic noise reader (O(1), zero runtime modulo arithmetic)
  let lutCursor = 0;
  const lutNext = () => {
    lutCursor = (lutCursor + 17) & LUT_MASK;
    return NOISE_FLOAT_LUT[lutCursor];
  };

  const bakeSobelNormal = (heights: Float32Array, w: number, h: number, gain: number, rx = 1, ry = 1) => {
    const [cv, ctx] = makeCanvas(w, h);
    const img = ctx.createImageData(w, h);
    const wMask = w - 1;
    const hMask = h - 1;
    for (let y = 0; y < h; y++) {
      const yU = (y - 1) & hMask;
      const yD = (y + 1) & hMask;
      for (let x = 0; x < w; x++) {
        const hL = heights[y * w + ((x - 1) & wMask)];
        const hR = heights[y * w + ((x + 1) & wMask)];
        const hU = heights[yU * w + x];
        const hD = heights[yD * w + x];
        const ix = Math.max(0, Math.min(SOBEL_BINS - 1, Math.round((hL - hR) * gain) + SOBEL_HALF));
        const iy = Math.max(0, Math.min(SOBEL_BINS - 1, Math.round((hU - hD) * gain) + SOBEL_HALF));
        const lutOff = (iy * SOBEL_BINS + ix) * 3;
        const idx = (y * w + x) * 4;
        img.data[idx] = SOBEL_NORMAL_LUT[lutOff];
        img.data[idx + 1] = SOBEL_NORMAL_LUT[lutOff + 1];
        img.data[idx + 2] = SOBEL_NORMAL_LUT[lutOff + 2];
        img.data[idx + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    return register(new THREE.CanvasTexture(cv), false, rx, ry);
  };

  const writeRgb = (data: Uint8ClampedArray, idx: number, r: number, g: number, b: number, lo = 0, hi = 255) => {
    data[idx] = Math.max(lo, Math.min(hi, r)) | 0;
    data[idx + 1] = Math.max(lo, Math.min(hi, g)) | 0;
    data[idx + 2] = Math.max(lo, Math.min(hi, b)) | 0;
    data[idx + 3] = 255;
  };
  const writeGray = (data: Uint8ClampedArray, idx: number, v: number, lo = 0, hi = 255) => {
    const c = Math.max(lo, Math.min(hi, v)) | 0;
    data[idx] = c;
    data[idx + 1] = c;
    data[idx + 2] = c;
    data[idx + 3] = 255;
  };
  const fillGrad = (
    ctx: CanvasRenderingContext2D,
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    rx: number,
    ry: number,
    rw: number,
    rh: number,
    stops: ReadonlyArray<[number, string]>
  ) => {
    const g = ctx.createLinearGradient(x0, y0, x1, y1);
    for (const [o, col] of stops) g.addColorStop(o, col);
    ctx.fillStyle = g;
    ctx.fillRect(rx, ry, rw, rh);
  };
  const drawText = (
    ctx: CanvasRenderingContext2D,
    text: string,
    x: number,
    y: number,
    color: string,
    font: string
  ) => {
    ctx.fillStyle = color;
    ctx.font = font;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, x, y);
  };

  const bakePixelMap = (
    w: number,
    h: number,
    isColor: boolean,
    rx: number,
    ry: number,
    fill: (x: number, y: number, u: number, v: number, idx: number, data: Uint8ClampedArray) => void
  ) => {
    const [cv, ctx] = makeCanvas(w, h);
    const img = ctx.createImageData(w, h);
    const data = img.data;
    for (let y = 0; y < h; y++) {
      const v = y / h;
      for (let x = 0; x < w; x++) {
        fill(x, y, x / w, v, (y * w + x) * 4, data);
      }
    }
    ctx.putImageData(img, 0, 0);
    return register(new THREE.CanvasTexture(cv), isColor, rx, ry);
  };

  const bakePbrMaps = (
    w: number,
    h: number,
    rx: number,
    ry: number,
    normalGain: number,
    withRoughness: boolean,
    fill: (
      x: number,
      y: number,
      u: number,
      v: number,
      idx: number,
      pix: number,
      col: Uint8ClampedArray,
      heights: Float32Array,
      rough: Uint8ClampedArray | null
    ) => void
  ) => {
    const [cv, ctx] = makeCanvas(w, h);
    const img = ctx.createImageData(w, h);
    const heights = new Float32Array(w * h);
    let rcv: HTMLCanvasElement | null = null;
    let rctx: CanvasRenderingContext2D | null = null;
    let rimg: ImageData | null = null;
    if (withRoughness) {
      [rcv, rctx] = makeCanvas(w, h);
      rimg = rctx.createImageData(w, h);
    }
    for (let y = 0; y < h; y++) {
      const v = y / h;
      const row = y * w;
      for (let x = 0; x < w; x++) {
        const pix = row + x;
        fill(x, y, x / w, v, pix * 4, pix, img.data, heights, rimg ? rimg.data : null);
      }
    }
    ctx.putImageData(img, 0, 0);
    const albedo = register(new THREE.CanvasTexture(cv), true, rx, ry);
    const normal = bakeSobelNormal(heights, w, h, normalGain, rx, ry);
    let roughness: THREE.CanvasTexture | undefined;
    if (rcv && rctx && rimg) {
      rctx.putImageData(rimg, 0, 0);
      roughness = register(new THREE.CanvasTexture(rcv), false, rx, ry);
    }
    return { albedo, normal, roughness };
  };

  // 1. Asphalt Albedo Map (rich mineral basalt/granite tarmac; crisp FIA edge lines rendered via SDF in asphalt shader)
  const aSize = compact ? 256 : 512;
  const aScale = aSize / 512;
  const [asphaltCanvas, actx] = makeCanvas(aSize, aSize);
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
      const base = 40 + (macro - 0.5) * 9 + (microFbm - 0.5) * 13 + (grain - 0.5) * 22 - groove * 9 - shoulderDark * 7;
      const idx = (y * aSize + x) * 4;
      aData[idx] = Math.max(18, Math.min(96, base + 1)) | 0;
      aData[idx + 1] = Math.max(19, Math.min(98, base + 2)) | 0;
      aData[idx + 2] = Math.max(22, Math.min(102, base + 3)) | 0;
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
  const asphaltNormalMap = bakeSobelNormal(nHeight, nSize, nSize, 25);

  // 1c. Asphalt Fine Aggregate Roughness Map (micro-stone contrast + polished twin racing tracks)
  const rSize = compact ? 256 : 512;
  const asphaltRoughnessMap = bakePixelMap(rSize, rSize, false, 1, 1, (x, y, u, v, idx, data) => {
    const gL = Math.exp(-Math.pow((u - 0.37) / 0.13, 2));
    const gR = Math.exp(-Math.pow((u - 0.63) / 0.13, 2));
    const groove = (gL + gR) * 0.75 + Math.exp(-Math.pow((u - 0.5) / 0.24, 2)) * 0.25;
    const fineNoise = toroidalFbm(u, v, 24, 2, 131);
    const gr = NOISE_FLOAT_LUT[(y * 41 + x * 17) & LUT_MASK];
    writeGray(data, idx, 220 - groove * 38 + (fineNoise - 0.5) * 24 + (gr - 0.5) * 24, 140, 244);
  });

  // 2. Weathered FIA Red & Off-White Painted Sawtooth Concrete Curbs + Rubber Scuffs
  const [curbCanvas, cctx] = makeCanvas(128, 256);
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
  fillGrad(cctx, 0, 0, 128, 0, 0, 0, 128, 256, [
    [0, 'rgba(14, 16, 20, 0.34)'],
    [0.14, 'rgba(0, 0, 0, 0.0)'],
    [0.86, 'rgba(0, 0, 0, 0.0)'],
    [1, 'rgba(20, 18, 14, 0.42)'],
  ]);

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
  const curbH = new Float32Array(128 * 256);
  const curbRoughnessMap = bakePixelMap(128, 256, false, 1, 1, (x, y, _u, _v, idx, data) => {
    const sawPhase = (y % 32) / 32;
    const sawH = sawPhase < 0.78 ? sawPhase / 0.78 : (1 - sawPhase) / 0.22;
    const gr = NOISE_FLOAT_LUT[(y * 37 + x * 19) & LUT_MASK];
    curbH[y * 128 + x] = 0.5 + (gr - 0.5) * 0.30 + sawH * 0.62;
    const scuff = Math.sin(y * 0.14 + x * 0.05) * 0.5 + 0.5;
    writeGray(data, idx, 182 - scuff * 34 + (gr - 0.5) * 28, 105, 238);
  });
  const curbNormalMap = bakeSobelNormal(curbH, 128, 256, 26);

  // 2c. Brushed Civil Concrete Slab Albedo, Normal & Roughness (pit apron, kerb backing slabs, drainage channels)
  const ccSize = compact ? 128 : 256;
  const {
    albedo: concreteMap,
    normal: concreteNormalMap,
    roughness: concreteRoughnessMapReq,
  } = bakePbrMaps(ccSize, ccSize, 1, 1, 22, true, (x, y, u, v, idx, pix, col, heights, rough) => {
    const n1 = toroidalFbm(u, v, 6, 3, 251);
    const brush = toroidalFbm(u * 3.0, v * 0.5, 18, 2, 311);
    const gr = NOISE_FLOAT_LUT[(y * 29 + x * 47) & LUT_MASK];
    const joint = x % (ccSize >> 1) < 2 || y % (ccSize >> 1) < 2 ? 1 : 0;
    const val = 132 + (n1 - 0.5) * 28 + (brush - 0.5) * 18 + (gr - 0.5) * 16 - joint * 36;
    writeRgb(col, idx, val + 2, val, val - 4, 40, 220);
    heights[pix] = brush * 0.45 + gr * 0.35 - joint * 0.55;
    writeGray(rough!, idx, 218 + (n1 - 0.5) * 28 + joint * 20, 175, 248);
  });
  const concreteRoughnessMap = concreteRoughnessMapReq!;

  // 3. Galvanized Steel Triple-Wave W-Beam Motorsport Armco + Concrete Jersey Plinth + FIA Top Trim
  const [barrierCanvas, bctx] = makeCanvas(256, 128);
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
  const barrierNormalMap = bakeSobelNormal(bH, 256, 128, 28);

  // 3b. Red & White Interlocking TecPro Corner Impact Barrier with Molded Seams & Scuffs
  const [tecCanvas, tpctx] = makeCanvas(256, 128);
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

  // 3c. High-Resolution FIA Woven Dark-Steel Catch-Fence Mesh & Tension Cables
  const fcSize = compact ? 256 : 512;
  const fcStep = compact ? 13 : 18;
  const [fenceCanvas, fctx] = makeCanvas(fcSize, fcSize);
  fctx.clearRect(0, 0, fcSize, fcSize);
  fctx.strokeStyle = 'rgba(24, 30, 40, 0.88)';
  fctx.lineWidth = compact ? 1.9 : 2.3;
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
  fctx.strokeStyle = 'rgba(176, 190, 208, 0.32)';
  fctx.lineWidth = 1;
  for (let i = -fcSize; i < fcSize * 2; i += fcStep * 2) {
    fctx.beginPath();
    fctx.moveTo(i + 1, 0);
    fctx.lineTo(i + fcSize + 1, fcSize);
    fctx.stroke();
  }
  // Tensioned horizontal dark-galvanized steel safety cables
  for (const frac of [0.11, 0.30, 0.50, 0.70, 0.89]) {
    const cy = Math.round(frac * fcSize);
    fctx.fillStyle = '#1e2632';
    fctx.fillRect(0, cy, fcSize, compact ? 3 : 4);
    fctx.fillStyle = 'rgba(203, 213, 225, 0.45)';
    fctx.fillRect(0, cy, fcSize, 1);
  }
  const catchFenceMap = register(new THREE.CanvasTexture(fenceCanvas), true, 1, 1);

  // 3d. Sharp Corner Chevron Marker Sign
  const [chevCanvas, chctx] = makeCanvas(256, 128);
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

  // 3e. Neutral High-Grip FIA Asphalt Aggregate Base for Multi-Band Painted Runoff Shader
  const roSize = compact ? 128 : 256;
  const roScale = roSize / 256;
  const [runoffCanvas, roctx] = makeCanvas(roSize, roSize);
  roctx.fillStyle = '#d6dae0';
  roctx.fillRect(0, 0, roSize, roSize);
  const roGrad = roctx.createLinearGradient(0, 0, roSize, 0);
  roGrad.addColorStop(0, 'rgba(18, 22, 28, 0.16)');
  roGrad.addColorStop(0.5, 'rgba(255, 255, 255, 0.04)');
  roGrad.addColorStop(1, 'rgba(18, 22, 28, 0.18)');
  roctx.fillStyle = roGrad;
  roctx.fillRect(0, 0, roSize, roSize);

  // Subtle curved rubber recovery skid marks + surface aggregate speckle
  roctx.strokeStyle = 'rgba(28, 32, 38, 0.22)';
  roctx.lineWidth = Math.max(2, Math.round(4 * roScale));
  for (let rIdx = 0; rIdx < 3; rIdx++) {
    roctx.beginPath();
    roctx.moveTo(4 * roScale, (28 + rIdx * 76) * roScale);
    roctx.quadraticCurveTo(roSize * 0.55, (64 + rIdx * 70) * roScale, roSize * 0.88, (112 + rIdx * 62) * roScale);
    roctx.stroke();
  }
  const roImg = roctx.getImageData(0, 0, roSize, roSize);
  const roData = roImg.data;
  const roCount = compact ? 2400 : 7800;
  for (let i = 0; i < roCount; i++) {
    const shade = (i & 1) === 0 ? 155 : 244;
    splatPixelLut(
      roData,
      roSize,
      roSize,
      NOISE_FLOAT_LUT[(i * 71) & LUT_MASK] * roSize,
      NOISE_FLOAT_LUT[(i * 157) & LUT_MASK] * roSize,
      shade,
      shade,
      shade,
      36
    );
  }
  roctx.putImageData(roImg, 0, 0);
  const paintedRunoffMap = register(new THREE.CanvasTexture(runoffCanvas), true, 1, 1);

  // 4. Seamless Multi-Octave Organic Meadow & Soil Turf Texture (zero flat circle stamps)
  const gSize = compact ? 256 : 512;
  const grassMap = bakePixelMap(gSize, gSize, true, 140, 140, (x, y, u, v, idx, data) => {
    const patch = toroidalFbm(u, v, 5, 3, 17);
    const blade = toroidalFbm(u * 2.0, v * 0.5, 16, 2, 53);
    const soil = toroidalFbm(u + 0.37, v + 0.19, 10, 2, 91);
    const micro = NOISE_FLOAT_LUT[((y * 43 + x * 19) ^ (x * 11)) & LUT_MASK];
    const dryBlend = Math.max(0, Math.min(1, (soil - 0.52) * 2.2));
    const lushBlend = Math.max(0, Math.min(1, (patch - 0.35) * 1.4));
    let r = 178 + blade * 42 + (micro - 0.5) * 24 - lushBlend * 32;
    let g = 196 + blade * 40 + (micro - 0.5) * 22 - lushBlend * 12;
    let b = 152 + blade * 28 + (micro - 0.5) * 18 - lushBlend * 28;
    r = r * (1 - dryBlend * 0.35) + 196 * (dryBlend * 0.35);
    g = g * (1 - dryBlend * 0.35) + 178 * (dryBlend * 0.35);
    b = b * (1 - dryBlend * 0.35) + 132 * (dryBlend * 0.35);
    writeRgb(data, idx, Math.max(40, Math.min(248, r)), Math.max(45, Math.min(250, g)), Math.max(32, Math.min(232, b)));
  });

  // 4a-desert. Wind-Rippled Desert Sand & Mineral Quartz Texture (toroidal phase ripples)
  const { albedo: sandMap, normal: sandNormalMap } = bakePbrMaps(
    gSize,
    gSize,
    140,
    140,
    26,
    false,
    (x, y, u, v, idx, pix, col, heights) => {
      const warp = toroidalFbm(u, v, 4, 3, 211);
      const ripple = Math.sin((v * 14 + u * 2 + warp * 2.8) * Math.PI * 2) * 0.5 + 0.5;
      const microRipple = Math.sin((v * 34 + u * 5 + warp * 3.4) * Math.PI * 2) * 0.5 + 0.5;
      const mineral = toroidalFbm(u, v, 14, 2, 307);
      const grain = NOISE_FLOAT_LUT[((y * 29 + x * 47) ^ (y * 13)) & LUT_MASK];
      const base = 186 + ripple * 24 + (mineral - 0.5) * 26 + (grain - 0.5) * 18;
      writeRgb(col, idx, base + 22, base + 4, base - 24, 60, 248);
      heights[pix] = ripple * 0.62 + microRipple * 0.22 + (mineral - 0.5) * 0.22 + (grain - 0.5) * 0.14;
    }
  );

  // 4b. Coarse Crushed-Stone Gravel Trap Texture + Normal & Roughness Maps
  const grSize = compact ? 128 : 256;
  const {
    albedo: gravelMap,
    normal: gravelNormalMap,
    roughness: gravelRoughnessMapReq,
  } = bakePbrMaps(grSize, grSize, 1, 1, 30, true, (_x, _y, u, v, idx, pix, col, heights, rough) => {
    const vor = toroidalVoronoiEdge(u, v, compact ? 20 : 32, 401);
    const rake = Math.sin((v * 16 + Math.sin(u * Math.PI * 2) * 0.25) * Math.PI * 2) * 0.5 + 0.5;
    const pebbleShade = 128 + vor.cellId * 52 + (vor.edge > 0.22 ? 12 : -30) + (rake - 0.5) * 26;
    writeRgb(col, idx, pebbleShade + 12, pebbleShade + 4, pebbleShade - 10, 38, 235);
    heights[pix] = vor.edge * 0.65 + rake * 0.35 + (vor.cellId - 0.5) * 0.25;
    writeGray(rough!, idx, 232 - vor.edge * 18 + (vor.cellId - 0.5) * 20, 195, 252);
  });
  const gravelRoughnessMap = gravelRoughnessMapReq!;

  // 4c. Natural Asphalt Runoff Shoulder + Feathered Crushed Aggregate + Organic Turf Verge
  const vergeMap = bakePixelMap(grSize, grSize, true, 1, 1, (_x, _y, u, v, idx, data) => {
    const n1 = toroidalFbm(u, v, 8, 3, 509);
    const n2 = toroidalFbm(u, v, 16, 2, 613);
    const edgeNoise = (n1 - 0.5) * 0.14;
    const toDirt = Math.max(0, Math.min(1, (u + edgeNoise - 0.26) / 0.14));
    const toTurf = Math.max(0, Math.min(1, (u + edgeNoise - 0.48) / 0.24));
    const asphaltTone = 38 + n2 * 18;
    const r = (asphaltTone * (1 - toDirt) + (88 + n2 * 32) * toDirt) * (1 - toTurf) + (76 + n1 * 34) * toTurf;
    const g = ((asphaltTone + 2) * (1 - toDirt) + (78 + n2 * 28) * toDirt) * (1 - toTurf) + (98 + n1 * 38) * toTurf;
    const b = ((asphaltTone + 6) * (1 - toDirt) + (64 + n2 * 22) * toDirt) * (1 - toTurf) + (58 + n1 * 24) * toTurf;
    writeRgb(data, idx, r, g, b, 20, 220);
  });

  // 4c-rock. Toroidal Geological Stratified Cliff Face with Voronoi Angular Rock Fractures
  const rkSize = compact ? 128 : 256;
  const rockCliffMap = bakePixelMap(rkSize, rkSize, true, 1, 1, (_x, _y, u, v, idx, data) => {
    const warp = toroidalFbm(u, v, 5, 3, 701);
    const strata = Math.sin((v * 9 + warp * 1.45) * Math.PI * 2) * 0.5 + 0.5;
    const strataFine = Math.sin((v * 23 + u * 2 + warp * 2.1) * Math.PI * 2) * 0.5 + 0.5;
    const vor = toroidalVoronoiEdge(u, v, compact ? 8 : 12, 809);
    const fissure = Math.max(0, 1 - vor.edge * 4.2);
    const grain = toroidalFbm(u, v, 20, 2, 907);
    const tone =
      (98 + strata * 34 + strataFine * 18 + (vor.cellId - 0.5) * 28 + (grain - 0.5) * 28) * (1 - fissure * 0.58);
    writeRgb(data, idx, tone + 5, tone + 1, tone - 5, 20, 232);
  });

  // 4c-dirt. Organic Trampled Earth, Gravel Scree & Rubber Dust Texture
  const dirtWearMap = bakePixelMap(rkSize, rkSize, true, 1, 1, (_x, _y, u, v, idx, data) => {
    const n1 = toroidalFbm(u, v, 6, 3, 1013);
    const n2 = toroidalFbm(u, v, 16, 2, 1109);
    const vor = toroidalVoronoiEdge(u, v, compact ? 14 : 20, 1217);
    const shade = 78 + n1 * 38 + (n2 - 0.5) * 26 + (vor.cellId - 0.5) * 16;
    writeRgb(data, idx, shade + 12, shade + 2, shade - 12, 24, 200);
  });

  // 4c-soil. Organic Trackside Soil, Clay Loam & Damp Earth Verge Transition Texture
  const soilDirtMap = bakePixelMap(rkSize, rkSize, true, 1, 1, (x, y, u, v, idx, data) => {
    const loam = toroidalFbm(u, v, 5, 3, 1307);
    const clod = toroidalFbm(u, v, 14, 2, 1429);
    const pebble = NOISE_FLOAT_LUT[(y * 53 + x * 37) & LUT_MASK];
    const base = 72 + loam * 36 + (clod - 0.5) * 28 + (pebble - 0.5) * 18;
    writeRgb(data, idx, base + 18, base + 4, base - 16, 18, 185);
  });

  // 4c-terrain-normal. Multi-scale Natural Ground Micro-Relief Normal Map (grass/soil/sand/rock grazing-angle detail)
  const tnH = new Float32Array(rkSize * rkSize);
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
  const terrainNormalMap = bakeSobelNormal(tnH, rkSize, rkSize, 24);

  // 4d. Crisp 2x2 Diagonal Twill Woven Carbon Fiber Texture
  const carbSize = compact ? 128 : 256;
  const [carbCanvas, cbctx] = makeCanvas(carbSize, carbSize);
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
  const [rimCanvas, rmctx] = makeCanvas(rimSize, rimSize);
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

  const wheelSpokeMap = clampTex(rimCanvas);

  // 4f. 18-inch Sculpted Carbon/Alloy Aero Wheel Cover Texture (2022+ Era)
  const [coverCanvas, cvctx] = makeCanvas(rimSize, rimSize);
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

  const wheelCoverMap = clampTex(coverCanvas);

  // 4g. Cross-Drilled Ventilated Carbon-Ceramic Brake Rotor Texture
  const discSize = 256;
  const dc = discSize / 2;
  const [discCanvas, dsc] = makeCanvas(discSize, discSize);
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
  const brakeDiscMap = clampTex(discCanvas);

  // 5. Checkered Start/Finish Strip
  const [sfCanvas, sfctx] = makeCanvas(512, 128);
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
  const startFinishMap = clampTex(sfCanvas);

  // 6 & 6a-atlas. Vibrant Motorsport Trackside Sponsor Hoardings & 8-Panel Sponsor Atlas
  const drawSponsorPanel = (
    ctx: CanvasRenderingContext2D,
    ox: number,
    oy: number,
    label: string,
    bg: string,
    accent: string,
    trim: string,
    fontSize: number,
    textHex = '#ffffff'
  ) => {
    ctx.fillStyle = bg;
    ctx.fillRect(ox, oy, 256, 128);
    ctx.fillStyle = accent;
    ctx.fillRect(ox, oy, 256, 12);
    ctx.fillRect(ox, oy + 116, 256, 12);
    // Clean geometric motorsport emblem slash on left
    ctx.fillStyle = accent;
    ctx.beginPath();
    ctx.moveTo(ox + 10, oy + 18);
    ctx.lineTo(ox + 34, oy + 18);
    ctx.lineTo(ox + 20, oy + 110);
    ctx.lineTo(ox + 6, oy + 110);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = trim;
    ctx.beginPath();
    ctx.moveTo(ox + 38, oy + 18);
    ctx.lineTo(ox + 48, oy + 18);
    ctx.lineTo(ox + 34, oy + 110);
    ctx.lineTo(ox + 24, oy + 110);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = textHex;
    ctx.font = `900 ${fontSize}px "Plus Jakarta Sans", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, ox + 148, oy + 65);
    ctx.fillStyle = '#05080f';
    ctx.fillRect(ox, oy, 4, 128);
    ctx.fillRect(ox + 252, oy, 4, 128);
  };

  const [banCanvas, bnctx] = makeCanvas(512, 128);
  drawSponsorPanel(bnctx, 0, 0, 'VELOCE AERO', '#065f46', '#34d399', '#f8fafc', 26);
  drawSponsorPanel(bnctx, 256, 0, 'JR-26 WORKS', '#b91c1c', '#f8fafc', '#fbbf24', 26);
  const bannerMap = register(new THREE.CanvasTexture(banCanvas), true, 1, 1);
  const bannerMapTiled = register(new THREE.CanvasTexture(banCanvas), true, 6, 1);

  const [spCanvas, spctx] = makeCanvas(512, 512);
  const sponsorSpecs: Array<[string, string, string, string, string?]> = [
    ['VELOCE AERO', '#047857', '#10b981', '#ffffff'],
    ['CHRONO TIME', '#0f172a', '#ef4444', '#f8fafc'],
    ['APEX OIL', '#1d4ed8', '#facc15', '#ffffff'],
    ['KINETIC EV', '#0e7490', '#38bdf8', '#ffffff'],
    ['PRISMA TIRES', '#dc2626', '#ffffff', '#0f172a'],
    ['SOLARIS', '#111827', '#f59e0b', '#fef3c7'],
    ['JR-26 WORKS', '#b91c1c', '#0f172a', '#ffffff'],
    ['GP HERITAGE', '#e2e8f0', '#dc2626', '#0f172a', '#0f172a'],
  ];
  for (let i = 0; i < 8; i++) {
    const [label, bg, accent, trim, txt] = sponsorSpecs[i];
    drawSponsorPanel(spctx, (i & 1) * 256, (i >> 1) * 128, label, bg, accent, trim, 23, txt ?? '#ffffff');
  }
  const sponsorAtlasMap = register(new THREE.CanvasTexture(spCanvas), true, 1, 1);

  // 6a-foliage. Furrowed Tree Bark Albedo + Normal Map, Alpha-Tested Leaf Cluster Card & Serrated Palm Frond
  const bkSize = compact ? 128 : 256;
  const { albedo: barkMap, normal: barkNormalMap } = bakePbrMaps(
    bkSize,
    bkSize,
    1,
    2,
    28,
    false,
    (x, y, u, v, idx, pix, col, heights) => {
      const ridge = toroidalFbm(u * 3.0, v * 0.45, 10, 3, 911);
      const fissure = Math.sin((u * 14 + ridge * 2.6) * Math.PI * 2) * 0.5 + 0.5;
      const ring = Math.sin(v * Math.PI * 28 + ridge * 1.4) * 0.12;
      const h = ridge * 0.55 + fissure * 0.45 + ring;
      heights[pix] = h;
      const base = 52 + h * 64 + (NOISE_FLOAT_LUT[(y * 31 + x * 17) & LUT_MASK] - 0.5) * 18;
      writeRgb(col, idx, base + 14, base - 2, base - 14, 16, 165);
    }
  );

  // Leaf Cluster Alpha Card (organic dense natural botanical leaves for broadleaf & conifer crowns)
  const lfSize = compact ? 128 : 256;
  const [lfCanvas, lfctx] = makeCanvas(lfSize, lfSize);
  lfctx.clearRect(0, 0, lfSize, lfSize);
  const leafCount = compact ? 95 : 165;
  for (let i = 0; i < leafCount; i++) {
    const ang = NOISE_FLOAT_LUT[(i * 79) & LUT_MASK] * Math.PI * 2;
    const rad = Math.sqrt(NOISE_FLOAT_LUT[(i * 151 + 9) & LUT_MASK]) * (lfSize * 0.40);
    const lx = lfSize * 0.5 + Math.cos(ang) * rad;
    const ly = lfSize * 0.5 + Math.sin(ang) * rad;
    const rx = (lfSize * 0.088) * (0.75 + NOISE_FLOAT_LUT[(i * 211) & LUT_MASK] * 0.65);
    const ry = rx * 0.58;
    const rot = NOISE_FLOAT_LUT[(i * 313) & LUT_MASK] * Math.PI;
    const shade = 112 + Math.round(NOISE_FLOAT_LUT[(i * 401) & LUT_MASK] * 92);
    const innerBias = 0.72 + 0.28 * (rad / (lfSize * 0.40));
    const s = Math.round(shade * innerBias);
    lfctx.save();
    lfctx.translate(lx, ly);
    lfctx.rotate(rot);
    lfctx.fillStyle = `rgb(${Math.round(s * 0.74)}, ${s}, ${Math.round(s * 0.52)})`;
    lfctx.beginPath();
    lfctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
    lfctx.fill();
    lfctx.strokeStyle = 'rgba(14, 24, 12, 0.42)';
    lfctx.lineWidth = 1;
    lfctx.beginPath();
    lfctx.moveTo(-rx * 0.75, 0);
    lfctx.lineTo(rx * 0.75, 0);
    lfctx.stroke();
    lfctx.restore();
  }
  const leafCardMap = clampTex(lfCanvas);

  // Pinnate Serrated Palm Frond Alpha Card
  const pfW = 256;
  const pfH = 128;
  const [pfCanvas, pfctx] = makeCanvas(pfW, pfH);
  pfctx.clearRect(0, 0, pfW, pfH);
  // Central stem (rachis)
  pfctx.strokeStyle = '#65a30d';
  pfctx.lineWidth = 4;
  pfctx.beginPath();
  pfctx.moveTo(4, pfH * 0.5);
  pfctx.lineTo(pfW - 8, pfH * 0.5);
  pfctx.stroke();
  for (let i = 0; i < 24; i++) {
    const t = i / 23;
    const bx = 14 + t * (pfW - 30);
    const span = Math.sin(Math.pow(t, 0.72) * Math.PI) * (pfH * 0.45);
    for (const side of [-1, 1]) {
      pfctx.fillStyle = i % 2 === 0 ? '#4d7c0f' : '#65a30d';
      pfctx.beginPath();
      pfctx.moveTo(bx - 3, pfH * 0.5);
      pfctx.quadraticCurveTo(bx + 12, pfH * 0.5 + side * span * 0.65, bx + 22, pfH * 0.5 + side * span);
      pfctx.quadraticCurveTo(bx + 8, pfH * 0.5 + side * span * 0.45, bx + 4, pfH * 0.5);
      pfctx.closePath();
      pfctx.fill();
    }
  }
  const palmFrondMap = clampTex(pfCanvas);

  // 6a-vert. Crisp Vertical Hanging Pole Banners (Vibrant Cobalt Blue & Motorsport Orange)
  const makeVerticalPoleBanner = (bgHex: string, accentHex: string, codeLabel: string) => {
    const [vc, vctx] = makeCanvas(128, 256);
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
    drawText(vctx, codeLabel, 64, 128, '#ffffff', '800 30px "Plus Jakarta Sans", sans-serif');
    return clampTex(vc);
  };
  const bannerVerticalBlueMap = makeVerticalPoleBanner('#1d4ed8', '#38bdf8', 'KINETIC');
  const bannerVerticalOrangeMap = makeVerticalPoleBanner('#ea580c', '#fde047', 'JR26');

  // 6b. Start/Finish Overhead Timing Bridge Signboard (1024x128 pre-balanced proportions for 16m wide beam)
  const [gsCanvas, gsctx] = makeCanvas(1024, 128);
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
  drawText(gsctx, 'GRAND PRIX TIMING', 0, 0, '#f8fafc', '800 42px "Plus Jakarta Sans", sans-serif');
  gsctx.restore();
  const gantrySignMap = clampTex(gsCanvas);

  // 7. Architectural Modern Pit Complex Facade (Paddock Club glass terrace + garage bays + LED trim)
  const [pitCanvas, pctx] = makeCanvas(512, 256);
  pctx.fillStyle = '#182232';
  pctx.fillRect(0, 0, 512, 256);
  fillGrad(pctx, 0, 0, 0, 26, 0, 0, 512, 26, [[0, '#e2e8f0'], [1, '#94a3b8']]);
  pctx.fillStyle = '#070b14';
  pctx.fillRect(10, 34, 492, 66);
  for (let x = 18; x < 494; x += 48) {
    fillGrad(pctx, x, 38, x, 96, x, 38, 40, 56, [
      [0, 'rgba(30, 48, 72, 0.92)'],
      [0.62, 'rgba(15, 23, 42, 0.95)'],
      [1, 'rgba(248, 210, 138, 0.24)'],
    ]);
    pctx.fillStyle = 'rgba(203, 213, 225, 0.24)';
    pctx.fillRect(x, 38, 40, 2);
    pctx.fillStyle = 'rgba(2, 6, 14, 0.72)';
    pctx.fillRect(x + 19, 38, 2, 56);
  }
  pctx.fillStyle = '#dc2626';
  pctx.fillRect(0, 104, 512, 6);
  pctx.fillStyle = '#38bdf8';
  pctx.fillRect(0, 110, 512, 3);
  const bayNums = ['14', '15', '16'];
  const bayPositions = [20, 184, 348];
  for (let bi = 0; bi < bayPositions.length; bi++) {
    const gx = bayPositions[bi];
    pctx.fillStyle = '#e2e8f0';
    pctx.fillRect(gx - 4, 114, 152, 16);
    pctx.fillStyle = '#070a10';
    pctx.fillRect(gx, 130, 144, 126);
    pctx.fillStyle = '#f8fafc';
    pctx.fillRect(gx + 16, 136, 112, 4);
    pctx.fillStyle = '#1e293b';
    pctx.fillRect(gx + 10, 148, 124, 18);
    pctx.fillStyle = 'rgba(56, 189, 248, 0.45)';
    pctx.fillRect(gx + 16, 152, 44, 5);
    pctx.fillStyle = '#0f172a';
    pctx.fillRect(gx + 54, 114, 36, 16);
    drawText(pctx, bayNums[bi], gx + 72, 122, '#ffffff', '800 13px "JetBrains Mono", monospace');
  }
  const pitBuildingMap = register(new THREE.CanvasTexture(pitCanvas), true, 3, 1);

  // 7b. Modern Metropolitan Curtain-Wall High-Rise Facade with Illuminated Storefront Arcades
  const cfW = compact ? 256 : 512;
  const cfH = compact ? 512 : 1024;
  const cs = cfW / 256;
  const [cityCanvas, cictx] = makeCanvas(cfW, cfH);
  fillGrad(cictx, 0, 0, 0, cfH, 0, 0, cfW, cfH, [[0, '#0b1220'], [0.55, '#131d2f'], [0.84, '#1b2638'], [1, '#0f172a']]);
  cictx.fillStyle = '#38bdf8';
  cictx.fillRect(0, 0, cfW, Math.round(5 * cs));

  // Upper residential/office curtain wall grid with architectural concrete mullions & interior light glow
  for (let y = 12 * cs; y < 414 * cs; y += 18 * cs) {
    cictx.fillStyle = '#090e18';
    cictx.fillRect(0, y + 13 * cs, cfW, 5 * cs);
    const floorLitBias = lutNext() * 0.28;
    for (let x = 8 * cs; x < 248 * cs; x += 22 * cs) {
      const rWin = lutNext() + floorLitBias;
      cictx.fillStyle =
        rWin > 0.62
          ? 'rgba(254, 224, 152, 0.84)'
          : rWin > 0.44
            ? 'rgba(125, 211, 252, 0.78)'
            : rWin > 0.34
              ? 'rgba(244, 114, 182, 0.42)'
              : 'rgba(22, 36, 56, 0.82)';
      cictx.fillRect(x, y, 16 * cs, 12 * cs);
      cictx.fillStyle = 'rgba(255,255,255,0.16)';
      cictx.fillRect(x, y, 16 * cs, 2 * cs);
    }
  }
  // Illuminated Ground-Floor Storefronts & Shop Awning Signs (Bottom 18%)
  const storeY = Math.round(420 * cs);
  cictx.fillStyle = '#0b101b';
  cictx.fillRect(0, storeY, cfW, cfH - storeY);
  const storeBands = [
    { x: 6, w: 76, bg: '#dc2626', fg: '#ffffff', label: '北斗工業' },
    { x: 88, w: 78, bg: '#0284c7', fg: '#e0f2fe', label: 'VAULT 24H' },
    { x: 172, w: 78, bg: '#0f766e', fg: '#ffffff', label: '港カフェ' },
  ];
  for (const st of storeBands) {
    cictx.fillStyle = st.bg;
    cictx.fillRect(st.x * cs, storeY + 4 * cs, st.w * cs, 20 * cs);
    drawText(cictx, st.label, (st.x + st.w * 0.5) * cs, storeY + 14 * cs, st.fg, `900 ${Math.round(10 * cs)}px "Inter", sans-serif`);
    cictx.fillStyle = 'rgba(254, 243, 199, 0.86)';
    cictx.fillRect((st.x + 4) * cs, storeY + 28 * cs, (st.w - 8) * cs, 54 * cs);
    cictx.fillStyle = 'rgba(15, 23, 42, 0.48)';
    for (let sx = st.x + 18; sx < st.x + st.w - 10; sx += 18) {
      cictx.fillRect(sx * cs, storeY + 28 * cs, 2 * cs, 54 * cs);
    }
  }
  const cityFacadeMap = register(new THREE.CanvasTexture(cityCanvas), true, 1, 1);

  // 7b-neon. 2x4 Vertical & Horizontal Urban Neon Signage Atlas for Street Circuits
  const nW = compact ? 256 : 512;
  const nH = compact ? 512 : 1024;
  const ns = nW / 512;
  const [neonCanvas, nctx] = makeCanvas(nW, nH);
  nctx.fillStyle = '#070b14';
  nctx.fillRect(0, 0, nW, nH);
  const neonEntries = [
    { bg: '#0e7490', border: '#22d3ee', fg: '#ecfeff', title: '東京湾岸', sub: 'MINATO BAY' },
    { bg: '#991b1b', border: '#fb7185', fg: '#fff1f2', title: '夜間高速', sub: 'NEON SPRINT' },
    { bg: '#b45309', border: '#facc15', fg: '#fefce8', title: '居酒屋 24H', sub: 'OPEN LATE' },
    { bg: '#831843', border: '#f472b6', fg: '#fdf2f8', title: 'さくら屋', sub: 'SAKURA CLUB' },
    { bg: '#1e3a8a', border: '#60a5fa', fg: '#eff6ff', title: 'APEX', sub: 'MOTOR WORKS' },
    { bg: '#065f46', border: '#34d399', fg: '#ecfdf5', title: 'GT LAB', sub: 'TUNING 24H' },
    { bg: '#581c87', border: '#c084fc', fg: '#faf5ff', title: '接続', sub: 'CYBER ARCADE' },
    { bg: '#7c2d12', border: '#fb923c', fg: '#fff7ed', title: 'PIT STOP', sub: 'ESPRESSO BAR' },
  ];
  const nCellW = nW / 2;
  const nCellH = nH / 4;
  neonEntries.forEach((ne, idx) => {
    const col = idx & 1;
    const row = idx >> 1;
    const x0 = col * nCellW;
    const y0 = row * nCellH;
    const pad = Math.round(10 * ns);
    nctx.fillStyle = ne.bg;
    nctx.fillRect(x0 + pad, y0 + pad, nCellW - pad * 2, nCellH - pad * 2);
    nctx.strokeStyle = ne.border;
    nctx.lineWidth = Math.max(2, Math.round(6 * ns));
    nctx.strokeRect(x0 + pad, y0 + pad, nCellW - pad * 2, nCellH - pad * 2);
    drawText(nctx, ne.title, x0 + nCellW * 0.5, y0 + nCellH * 0.40, ne.fg, `900 ${Math.round(36 * ns)}px "Inter", sans-serif`);
    drawText(nctx, ne.sub, x0 + nCellW * 0.5, y0 + nCellH * 0.68, ne.border, `800 ${Math.round(20 * ns)}px "JetBrains Mono", monospace`);
  });
  const neonSignAtlasMap = register(new THREE.CanvasTexture(neonCanvas), true, 1, 1);

  // 7c. Riviera Historic Limestone & Shuttered Apartment Facade (Monaco / Baku)
  const [histCanvas, hctx] = makeCanvas(256, 512);
  fillGrad(hctx, 0, 0, 0, 512, 0, 0, 256, 512, [[0, '#f3ecdf'], [0.75, '#e7dcc9'], [1, '#d3c5ad']]);
  hctx.fillStyle = 'rgba(130, 112, 88, 0.14)';
  for (let y = 0; y < 512; y += 16) hctx.fillRect(0, y, 256, 2);
  hctx.fillStyle = '#c4b196';
  hctx.fillRect(0, 0, 256, 12);
  for (let y = 26; y < 445; y += 54) {
    hctx.fillStyle = '#cab99e';
    hctx.fillRect(0, y + 40, 256, 5);
    hctx.fillStyle = 'rgba(72, 58, 44, 0.18)';
    hctx.fillRect(0, y + 45, 256, 3);
    for (let x = 16; x < 240; x += 48) {
      hctx.fillStyle = '#3f5246';
      hctx.fillRect(x - 6, y, 6, 36);
      hctx.fillRect(x + 24, y, 6, 36);
      hctx.fillStyle = '#243242';
      hctx.fillRect(x, y + 2, 24, 34);
      hctx.fillStyle = 'rgba(186, 218, 242, 0.36)';
      hctx.fillRect(x + 2, y + 4, 9, 28);
      hctx.fillRect(x + 13, y + 4, 9, 28);
      hctx.fillStyle = '#f5efe6';
      hctx.fillRect(x - 4, y - 4, 32, 4);
      hctx.fillStyle = '#1f2937';
      hctx.fillRect(x - 6, y + 27, 36, 3);
      for (let bx = x - 4; bx <= x + 28; bx += 6) hctx.fillRect(bx, y + 27, 2, 12);
    }
  }
  hctx.fillStyle = '#bcae97';
  hctx.fillRect(0, 448, 256, 64);
  for (let x = 18; x < 240; x += 60) {
    hctx.fillStyle = '#232933';
    hctx.fillRect(x, 462, 42, 50);
    hctx.fillStyle = 'rgba(253, 224, 150, 0.25)';
    hctx.fillRect(x + 4, 466, 34, 36);
  }
  const historicFacadeMap = register(new THREE.CanvasTexture(histCanvas), true, 1, 1);

  // 8. IP-Safe Racing Tire Sidewall Texture with Radial Molding & Compound Lettering
  const [tireCanvas, tctx] = makeCanvas(512, 512);
  tctx.fillStyle = '#131417';
  tctx.fillRect(0, 0, 512, 512);
  // Subtle rubber sidewall circumferential ribs & bead shoulder ring
  tctx.strokeStyle = 'rgba(255,255,255,0.06)';
  tctx.lineWidth = 2;
  for (const r of [146, 158, 210, 224]) {
    tctx.beginPath();
    tctx.arc(256, 256, r, 0, Math.PI * 2);
    tctx.stroke();
  }
  // Opposing compound-colored sidewall arcs leaving clean space for PRISMA / P-SPEC marks
  tctx.strokeStyle = '#ffffff';
  tctx.lineWidth = 14;
  tctx.beginPath();
  tctx.arc(256, 256, 184, -0.58, 0.58);
  tctx.stroke();
  tctx.beginPath();
  tctx.arc(256, 256, 184, Math.PI - 0.58, Math.PI + 0.58);
  tctx.stroke();

  const drawArcWord = (word: string, startRad: number, stepRad: number, radiusPx: number) => {
    tctx.save();
    tctx.translate(256, 256);
    tctx.fillStyle = '#ffffff';
    tctx.font = '800 22px "Plus Jakarta Sans", sans-serif';
    tctx.textAlign = 'center';
    tctx.textBaseline = 'middle';
    const mid = (word.length - 1) * 0.5;
    for (let ci = 0; ci < word.length; ci++) {
      const a = startRad + (ci - mid) * stepRad;
      tctx.save();
      tctx.rotate(a);
      tctx.translate(0, -radiusPx);
      tctx.fillText(word[ci], 0, 0);
      tctx.restore();
    }
    tctx.restore();
  };
  drawArcWord('PRISMA', 0, 0.13, 184);
  drawArcWord('P-SPEC', Math.PI, 0.13, 184);
  const tireSidewallMap = clampTex(tireCanvas);

  // 8b. Classic 4-Groove Tire Tread Texture (2000-2005 Era)
  const [grooveCanvas, grv] = makeCanvas(256, 256);
  grv.fillStyle = '#18191c';
  grv.fillRect(0, 0, 256, 256);
  grv.fillStyle = '#090a0c';
  for (const gx of [46, 98, 150, 202]) grv.fillRect(gx, 0, 10, 256);
  const tireGroovedMap = register(new THREE.CanvasTexture(grooveCanvas), true, 1, 2);

  // 8c. Braking Distance Marker Boards (200m, 150m, 100m, 50m) + FIA Marshal Flag Sign
  const makeBoard = (label: string, bars = 0) => {
    const [c, ctx] = makeCanvas(128, 128);
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(0, 0, 128, 128);
    ctx.strokeStyle = '#f8fafc';
    ctx.lineWidth = 7;
    ctx.strokeRect(5, 5, 118, 118);
    ctx.fillStyle = '#dc2626';
    ctx.fillRect(10, 10, 108, 14);
    drawText(ctx, label, 64, 68, '#f8fafc', '800 50px "JetBrains Mono", monospace');
    if (bars > 0) {
      ctx.fillStyle = '#facc15';
      for (let b = 0; b < bars; b++) ctx.fillRect(16 + b * 25, 104, 18, 10);
    }
    return clampTex(c);
  };
  const board200Map = makeBoard('200', 4);
  const board150Map = makeBoard('150', 3);
  const board100Map = makeBoard('100', 2);
  const board50Map = makeBoard('50', 1);

  const [drsCanvas, dctx] = makeCanvas(128, 128);
  dctx.fillStyle = '#064e3b';
  dctx.fillRect(0, 0, 128, 128);
  dctx.strokeStyle = '#34d399';
  dctx.lineWidth = 6;
  dctx.strokeRect(5, 5, 118, 118);
  drawText(dctx, 'DRS', 64, 66, '#ecfdf5', '700 40px "JetBrains Mono", monospace');
  const drsBoardMap = clampTex(drsCanvas);

  const [marshalCanvas, mctx] = makeCanvas(128, 128);
  mctx.fillStyle = '#090d14';
  mctx.fillRect(0, 0, 128, 128);
  mctx.strokeStyle = '#f97316';
  mctx.lineWidth = 6;
  mctx.strokeRect(6, 6, 116, 116);
  mctx.fillStyle = '#10b981';
  mctx.fillRect(20, 22, 88, 52);
  drawText(mctx, 'FIA POST', 64, 100, '#f8fafc', '700 22px "JetBrains Mono", monospace');
  const marshalSignMap = clampTex(marshalCanvas);

  // 9 & 10. Soft Radial Contact Shadow & Particle Sprite via Pre-computed Falloff LUTs
  const makeRadialSprite = (size: number, radiusPx: number, lut: Uint8Array, rgb: number) => {
    const [cv, ctx] = makeCanvas(size, size);
    const img = ctx.createImageData(size, size);
    const data = img.data;
    const half = size >> 1;
    const invR2 = 255 / (radiusPx * radiusPx);
    for (let y = 0; y < size; y++) {
      const dy = y - half;
      const row = y * size;
      for (let x = 0; x < size; x++) {
        const dx = x - half;
        const r2Idx = Math.min(255, ((dx * dx + dy * dy) * invR2) | 0);
        const idx = (row + x) * 4;
        data[idx] = rgb;
        data[idx + 1] = rgb;
        data[idx + 2] = rgb;
        data[idx + 3] = lut[r2Idx];
      }
    }
    ctx.putImageData(img, 0, 0);
    return clampTex(cv);
  };
  const contactShadowMap = makeRadialSprite(128, 62, SHADOW_RADIAL_LUT, 0);
  const particleMap = makeRadialSprite(64, 30, PARTICLE_RADIAL_LUT, 255);

  // Real-world surface scans replace the synthetic albedo/normal/roughness sets,
  // while those generated maps remain available as a resilient offline fallback.
  const scannedAsphaltMap = loadSurfaceTexture('/textures/track-pbr/asphalt_diff.jpg', asphaltMap, true);
  const scannedAsphaltNormalMap = loadSurfaceTexture('/textures/track-pbr/asphalt_nor.jpg', asphaltNormalMap, false, !profile.isMobilePhone);
  const scannedAsphaltRoughnessMap = loadSurfaceTexture('/textures/track-pbr/asphalt_rough.jpg', asphaltRoughnessMap, false, !profile.isMobilePhone);
  const scannedGrassMap = loadSurfaceTexture('/textures/track-pbr/grass_diff.jpg', grassMap, true);
  const scannedGrassNormalMap = loadSurfaceTexture('/textures/track-pbr/grass_nor.jpg', terrainNormalMap, false, !profile.isMobilePhone);
  const scannedGrassRoughnessMap = loadSurfaceTexture('/textures/track-pbr/grass_rough.jpg', gravelRoughnessMap, false, !profile.isMobilePhone);
  const scannedGravelMap = loadSurfaceTexture('/textures/track-pbr/gravel_diff.jpg', gravelMap, true);
  const scannedGravelNormalMap = loadSurfaceTexture('/textures/track-pbr/gravel_nor.jpg', gravelNormalMap, false, !profile.isMobilePhone);
  const scannedGravelRoughnessMap = loadSurfaceTexture('/textures/track-pbr/gravel_rough.jpg', gravelRoughnessMap, false, !profile.isMobilePhone);
  const scannedConcreteMap = loadSurfaceTexture('/textures/track-pbr/concrete_diff.jpg', concreteMap, true);
  const scannedConcreteNormalMap = loadSurfaceTexture('/textures/track-pbr/concrete_nor.jpg', concreteNormalMap, false, !profile.isMobilePhone);
  const scannedConcreteRoughnessMap = loadSurfaceTexture('/textures/track-pbr/concrete_rough.jpg', concreteRoughnessMap, false, !profile.isMobilePhone);

  return {
    asphaltMap: scannedAsphaltMap,
    asphaltNormalMap: scannedAsphaltNormalMap,
    asphaltRoughnessMap: scannedAsphaltRoughnessMap,
    curbMap,
    curbNormalMap,
    curbRoughnessMap,
    concreteMap: scannedConcreteMap,
    concreteNormalMap: scannedConcreteNormalMap,
    concreteRoughnessMap: scannedConcreteRoughnessMap,
    barrierMap,
    barrierNormalMap,
    tecproMap,
    catchFenceMap,
    chevronMap,
    paintedRunoffMap,
    grassMap: scannedGrassMap,
    grassNormalMap: scannedGrassNormalMap,
    grassRoughnessMap: scannedGrassRoughnessMap,
    sandMap,
    sandNormalMap,
    gravelMap: scannedGravelMap,
    gravelNormalMap: scannedGravelNormalMap,
    gravelRoughnessMap: scannedGravelRoughnessMap,
    vergeMap,
    rockCliffMap,
    dirtWearMap,
    soilDirtMap,
    terrainNormalMap,
    barkMap,
    barkNormalMap,
    leafCardMap,
    palmFrondMap,
    carbonMap,
    wheelSpokeMap,
    wheelCoverMap,
    brakeDiscMap,
    startFinishMap,
    bannerMap,
    bannerMapTiled,
    sponsorAtlasMap,
    bannerVerticalBlueMap,
    bannerVerticalOrangeMap,
    gantrySignMap,
    pitBuildingMap,
    cityFacadeMap,
    historicFacadeMap,
    neonSignAtlasMap,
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
    loadTrackSurfaceMaps: () => {
      if (texturePackDisposed) return;
      surfaceTextureStarters.forEach((start) => start());
    },
    dispose: () => {
      texturePackDisposed = true;
      textures.forEach((t) => t.dispose());
    },
  };
}
