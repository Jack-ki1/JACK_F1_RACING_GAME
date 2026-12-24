import * as THREE from 'three';
import { getDeviceProfile, getRecommendedAnisotropy } from './deviceProfile';

export interface ProceduralTexturePack {
  asphaltMap: THREE.Texture;
  asphaltNormalMap: THREE.Texture;
  asphaltRoughnessMap: THREE.Texture;
  asphaltAoMap: THREE.Texture;
  curbMap: THREE.CanvasTexture;
  curbNormalMap: THREE.CanvasTexture;
  curbRoughnessMap: THREE.CanvasTexture;
  concreteMap: THREE.Texture;
  concreteNormalMap: THREE.Texture;
  concreteRoughnessMap: THREE.Texture;
  barrierMap: THREE.CanvasTexture;
  barrierNormalMap: THREE.CanvasTexture;
  tecproMap: THREE.CanvasTexture;
  tecproNormalMap: THREE.CanvasTexture;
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
  carbonNormalMap: THREE.Texture;
  carbonRoughnessMap: THREE.Texture;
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

  // 1. Asphalt Albedo Map (isotropic crushed basalt/granite aggregate; zero baked stripes so rotated anti-tiling never smears)
  const aSize = compact ? 256 : 512;
  const [asphaltCanvas, actx] = makeCanvas(aSize, aSize);
  const aImg = actx.createImageData(aSize, aSize);
  const aData = aImg.data;
  for (let y = 0; y < aSize; y++) {
    const v = y / aSize;
    for (let x = 0; x < aSize; x++) {
      const u = x / aSize;
      const macro = toroidalFbm(u, v, 4, 3, 19);
      const midFbm = toroidalFbm(u, v, 10, 2, 53);
      const microFbm = toroidalFbm(u, v, 24, 2, 73);
      const grain = toroidalHash((x * 17 + y * 11) | 0, (y * 23 - x * 7) | 0, 512, 41);
      // Pure neutral bitumen + stone base (racing line, braking marks, and edge marbles are applied dynamically in shader)
      const base = 46 + (macro - 0.5) * 10 + (midFbm - 0.5) * 9 + (microFbm - 0.5) * 12 + (grain - 0.5) * 20;
      const mineralShift = (toroidalHash(x, y, aSize, 191) - 0.5) * 5;
      const idx = (y * aSize + x) * 4;
      aData[idx] = Math.max(22, Math.min(108, base + 1 + mineralShift)) | 0;
      aData[idx + 1] = Math.max(23, Math.min(110, base + 2 + mineralShift * 0.4)) | 0;
      aData[idx + 2] = Math.max(25, Math.min(114, base + 4 - mineralShift * 0.6)) | 0;
      aData[idx + 3] = 255;
    }
  }
  const stoneCount = compact ? 16000 : 62000;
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
    splatPixelLut(aData, aSize, aSize, x, y, r, g, b, 84);
    // Occasional pale quartz / granite aggregate chip for crisp grazing-angle read
    if ((i & 31) === 0) {
      splatPixelLut(aData, aSize, aSize, x + 0.5, y, 108, 110, 112, 62);
    }
  }
  actx.putImageData(aImg, 0, 0);
  const asphaltMap = register(new THREE.CanvasTexture(asphaltCanvas), true, 1, 1);

  // 1b. Asphalt Fine Aggregate Heightfield -> Normal Map & Crevice AO Map
  const nSize = compact ? 256 : 512;
  const nHeight = new Float32Array(nSize * nSize);
  for (let y = 0; y < nSize; y++) {
    const v = y / nSize;
    for (let x = 0; x < nSize; x++) {
      const u = x / nSize;
      const vorLarge = toroidalVoronoiEdge(u, v, compact ? 36 : 54, 77);
      const vorFine = toroidalVoronoiEdge(u, v, compact ? 76 : 112, 149);
      const microA = NOISE_FLOAT_LUT[((y * 53 + x * 19) ^ (x * 11)) & LUT_MASK];
      const microB = NOISE_FLOAT_LUT[((y * 17 - x * 41) ^ (y * 29)) & LUT_MASK];
      const h =
        vorLarge.edge * 0.34 +
        (vorLarge.cellId - 0.5) * 0.16 +
        vorFine.edge * 0.28 +
        (vorFine.cellId - 0.5) * 0.10 +
        microA * 0.18 +
        microB * 0.10;
      nHeight[y * nSize + x] = h;
    }
  }
  const asphaltNormalMap = bakeSobelNormal(nHeight, nSize, nSize, 28);

  // 1c. Asphalt Crevice Ambient Occlusion Map (bright exposed stone crowns, darker binder voids)
  const asphaltAoMap = bakePixelMap(nSize, nSize, false, 1, 1, (x, y, _u, _v, idx, data) => {
    const h = nHeight[y * nSize + x];
    // Compress AO cleanly to [148..255] so cavities add depth without muddying shadows
    writeGray(data, idx, 152 + h * 112, 146, 255);
  });

  // 1d. Asphalt Isotropic Micro-Roughness Map (polished stone crowns vs. matte bitumen pores; no baked lanes)
  const rSize = compact ? 256 : 512;
  const asphaltRoughnessMap = bakePixelMap(rSize, rSize, false, 1, 1, (x, y, u, v, idx, data) => {
    const nx = ((x * nSize) / rSize) | 0;
    const ny = ((y * nSize) / rSize) | 0;
    const h = nHeight[ny * nSize + nx];
    const macroR = toroidalFbm(u, v, 8, 2, 131);
    const gr = NOISE_FLOAT_LUT[(y * 41 + x * 17) & LUT_MASK];
    // Exposed stone crests are slightly smoother (182..208) than porous binder cavities (224..246)
    const roughByte = 240 - h * 54 + (macroR - 0.5) * 18 + (gr - 0.5) * 14;
    writeGray(data, idx, roughByte, 168, 248);
  });

  // 2. Sculpted FIA Red & Crisp Ivory Sawtooth Concrete Curbs + Deep Drain Shadows
  const [curbCanvas, cctx] = makeCanvas(128, 256);
  cctx.fillStyle = '#d91e1e';
  cctx.fillRect(0, 0, 128, 128);
  cctx.fillStyle = '#f8fafc';
  cctx.fillRect(0, 128, 128, 128);
  // Crisp sawtooth block expansion joints, chamfer specular catch & recessed shadow teeth
  for (let y = 0; y < 256; y += 32) {
    cctx.fillStyle = 'rgba(6, 8, 12, 0.56)';
    cctx.fillRect(0, y + 24, 128, 8);
    cctx.fillStyle = 'rgba(255, 255, 255, 0.34)';
    cctx.fillRect(0, y, 128, 5);
  }
  fillGrad(cctx, 0, 0, 128, 0, 0, 0, 128, 256, [
    [0, 'rgba(8, 10, 14, 0.44)'],
    [0.14, 'rgba(0, 0, 0, 0.0)'],
    [0.82, 'rgba(0, 0, 0, 0.0)'],
    [1, 'rgba(10, 12, 16, 0.52)'],
  ]);

  const cImg = cctx.getImageData(0, 0, 128, 256);
  const cData = cImg.data;
  // Heavy rubber tire apex scrub streaks + subtle edge wear
  for (let i = 0; i < 2200; i++) {
    const sx = (NOISE_FLOAT_LUT[(i * 43) & LUT_MASK] * 110) | 0;
    const sy = (NOISE_FLOAT_LUT[(i * 89) & LUT_MASK] * 254) | 0;
    const alpha = i % 3 === 0 ? 86 : 42;
    for (let dx = 0; dx < 14; dx++) {
      splatPixelLut(cData, 128, 256, sx + dx, sy, 12, 14, 18, alpha);
    }
  }
  for (let i = 0; i < 650; i++) {
    const fx = (NOISE_FLOAT_LUT[(i * 193 + 11) & LUT_MASK] * 34) | 0;
    const fy = (NOISE_FLOAT_LUT[(i * 107 + 3) & LUT_MASK] * 254) | 0;
    splatPixelLut(cData, 128, 256, fx, fy, 118, 122, 128, 58);
  }
  for (let i = 0; i < 950; i++) {
    const px = (NOISE_FLOAT_LUT[(i * 131 + 5) & LUT_MASK] * 127) | 0;
    const py = (NOISE_FLOAT_LUT[(i * 67 + 19) & LUT_MASK] * 255) | 0;
    const tone = (i & 1) === 0 ? 226 : 28;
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
  const bw = compact ? 256 : 512;
  const bh = compact ? 128 : 256;
  const bs = bw / 256;
  const [barrierCanvas, bctx] = makeCanvas(bw, bh);
  const armcoBg = bctx.createLinearGradient(0, 0, 0, bh);
  armcoBg.addColorStop(0, '#5a6472');
  armcoBg.addColorStop(0.55, '#47505d');
  armcoBg.addColorStop(0.84, '#37404c');
  armcoBg.addColorStop(1, '#78828e');
  bctx.fillStyle = armcoBg;
  bctx.fillRect(0, 0, bw, bh);
  // Subtle galvanized zinc spangle noise so close-up steel rails do not read as flat plastic gradients
  for (let i = 0; i < (compact ? 900 : 2800); i++) {
    const px = NOISE_FLOAT_LUT[(i * 73) & LUT_MASK] * bw;
    const py = NOISE_FLOAT_LUT[(i * 149) & LUT_MASK] * bh;
    bctx.fillStyle = (i & 1) === 0 ? 'rgba(226, 232, 240, 0.055)' : 'rgba(15, 23, 42, 0.06)';
    bctx.fillRect(px, py, (2 + (i % 4)) * bs, (1 + (i % 2)) * bs);
  }
  // Two crisp horizontal galvanized corrugated W-beam steel guardrails
  for (const ryRaw of [14, 60]) {
    const ry = ryRaw * bs;
    const rh = 36 * bs;
    const beamG = bctx.createLinearGradient(0, ry, 0, ry + rh);
    beamG.addColorStop(0, '#dbe3ed');
    beamG.addColorStop(0.20, '#94a3b8');
    beamG.addColorStop(0.46, '#3f4d61');
    beamG.addColorStop(0.56, '#64748b');
    beamG.addColorStop(0.76, '#c2ccd8');
    beamG.addColorStop(1, '#58677a');
    bctx.fillStyle = beamG;
    bctx.fillRect(0, ry, bw, rh);
    bctx.fillStyle = 'rgba(255, 255, 255, 0.34)';
    bctx.fillRect(0, ry + 3 * bs, bw, 2.5 * bs);
    bctx.fillRect(0, ry + 26 * bs, bw, 2 * bs);
    bctx.fillStyle = 'rgba(15, 23, 42, 0.48)';
    bctx.fillRect(0, ry + 16 * bs, bw, 3.5 * bs);
  }
  // Bold high-visibility FIA red-and-white safety top band + clean dark motorsport trim line
  bctx.fillStyle = '#0f172a';
  bctx.fillRect(0, 0, bw, 20 * bs);
  bctx.fillStyle = '#dc2626';
  bctx.fillRect(0, 2 * bs, 128 * bs, 13 * bs);
  bctx.fillStyle = '#f8fafc';
  bctx.fillRect(128 * bs, 2 * bs, 128 * bs, 13 * bs);
  // Crisp reflective mid-strip for instant boundary readability
  bctx.fillStyle = '#f8fafc';
  bctx.fillRect(0, 50 * bs, bw, 8 * bs);
  bctx.fillStyle = '#dc2626';
  for (let cx = 0; cx < bw; cx += 64 * bs) {
    bctx.fillRect(cx, 50 * bs, 32 * bs, 8 * bs);
  }
  // Concrete base kerb plinth, grime line & recessed splice plates with hex bolts
  bctx.fillStyle = '#64748b';
  bctx.fillRect(0, 102 * bs, bw, 26 * bs);
  bctx.fillStyle = 'rgba(15, 23, 42, 0.42)';
  bctx.fillRect(0, 99 * bs, bw, 5 * bs);
  const grimeG = bctx.createLinearGradient(0, 114 * bs, 0, bh);
  grimeG.addColorStop(0, 'rgba(15, 23, 42, 0)');
  grimeG.addColorStop(1, 'rgba(15, 23, 42, 0.36)');
  bctx.fillStyle = grimeG;
  bctx.fillRect(0, 114 * bs, bw, 14 * bs);
  for (let bxRaw = 14; bxRaw < 256; bxRaw += 64) {
    const bx = bxRaw * bs;
    bctx.fillStyle = 'rgba(15, 23, 42, 0.56)';
    bctx.fillRect(bx, 18 * bs, 6 * bs, 84 * bs);
    bctx.fillStyle = 'rgba(255, 255, 255, 0.16)';
    bctx.fillRect(bx + 6 * bs, 18 * bs, 1.5 * bs, 84 * bs);
    for (const byRaw of [22, 41, 66, 87]) {
      bctx.fillStyle = '#0f172a';
      bctx.fillRect(bx + 0.8 * bs, byRaw * bs, 4.2 * bs, 4.2 * bs);
      bctx.fillStyle = '#e2e8f0';
      bctx.fillRect(bx + 1.4 * bs, (byRaw + 0.6) * bs, 2.8 * bs, 2.8 * bs);
    }
  }
  // Directional weathered tire-rub scuff streaks along steel rail ribs
  bctx.fillStyle = 'rgba(12, 15, 20, 0.24)';
  bctx.fillRect(32 * bs, 28 * bs, 56 * bs, 7 * bs);
  bctx.fillRect(150 * bs, 72 * bs, 72 * bs, 8 * bs);
  bctx.fillStyle = 'rgba(12, 15, 20, 0.12)';
  bctx.fillRect(92 * bs, 26 * bs, 38 * bs, 4 * bs);
  bctx.fillRect(14 * bs, 76 * bs, 44 * bs, 5 * bs);
  const barrierMap = register(new THREE.CanvasTexture(barrierCanvas), true, 1, 1);

  const bH = new Float32Array(bw * bh);
  for (let y = 0; y < bh; y++) {
    const yNorm = y / bs;
    let rib = 0;
    for (const ryRaw of [14, 60]) {
      if (yNorm >= ryRaw && yNorm < ryRaw + 36) {
        const t = (yNorm - ryRaw) / 36;
        rib = Math.sin(t * Math.PI * 2) * 0.48 + Math.sin(t * Math.PI) * 0.72;
      }
    }
    const baseGroove = yNorm >= 99 && yNorm <= 103 ? -0.28 : 0;
    for (let x = 0; x < bw; x++) {
      const xMod = (x / bs) % 64;
      const seam = xMod >= 14 && xMod <= 19.5 ? -0.42 : 0;
      const boltBump =
        xMod >= 15 &&
        xMod <= 18.5 &&
        ((yNorm >= 22 && yNorm <= 26) ||
          (yNorm >= 41 && yNorm <= 45) ||
          (yNorm >= 66 && yNorm <= 70) ||
          (yNorm >= 87 && yNorm <= 91))
          ? 0.45
          : 0;
      const grain = NOISE_FLOAT_LUT[(y * 23 + x * 41) & LUT_MASK] * 0.06;
      bH[y * bw + x] = rib + baseGroove + seam + boltBump + grain;
    }
  }
  const barrierNormalMap = bakeSobelNormal(bH, bw, bh, compact ? 28 : 34);

  // 3b. High-Visibility Red & White Interlocking TecPro Corner Impact Barrier with Molded Seams + Normal Map
  const [tecCanvas, tpctx] = makeCanvas(bw, bh);
  tpctx.fillStyle = '#d62424';
  tpctx.fillRect(0, 0, bw * 0.5, bh);
  tpctx.fillStyle = '#f1f5f9';
  tpctx.fillRect(bw * 0.5, 0, bw * 0.5, bh);
  // Subtle blow-molded HDPE micro-grain so cushions read as polymer blocks, not flat boxes
  for (let i = 0; i < (compact ? 650 : 2100); i++) {
    const px = NOISE_FLOAT_LUT[(i * 97) & LUT_MASK] * bw;
    const py = NOISE_FLOAT_LUT[(i * 193) & LUT_MASK] * bh;
    tpctx.fillStyle = (i & 1) === 0 ? 'rgba(255,255,255,0.045)' : 'rgba(15,23,42,0.05)';
    tpctx.fillRect(px, py, 2 * bs, 2 * bs);
  }
  // Vertical structural rib highlights & recesses on each interlocking module
  for (let modX = 0; modX < 2; modX++) {
    const ox = modX * 128 * bs;
    for (let rx = 20; rx <= 104; rx += 28) {
      tpctx.fillStyle = 'rgba(15, 23, 42, 0.22)';
      tpctx.fillRect(ox + rx * bs, 18 * bs, 5 * bs, 92 * bs);
      tpctx.fillStyle = 'rgba(255, 255, 255, 0.22)';
      tpctx.fillRect(ox + (rx + 5) * bs, 18 * bs, 2.5 * bs, 92 * bs);
    }
    // Recessed horizontal nylon strap channel + heavy-duty buckle plate
    tpctx.fillStyle = '#1e293b';
    tpctx.fillRect(ox, 54 * bs, 128 * bs, 12 * bs);
    tpctx.fillStyle = '#475569';
    tpctx.fillRect(ox + 4 * bs, 56 * bs, 120 * bs, 8 * bs);
    tpctx.fillStyle = '#94a3b8';
    tpctx.fillRect(ox + 56 * bs, 55 * bs, 16 * bs, 10 * bs);
    tpctx.fillStyle = '#0f172a';
    tpctx.fillRect(ox + 60 * bs, 57 * bs, 8 * bs, 6 * bs);
  }
  // Crisp yellow-amber & white top impact coping cap for high-speed corner cueing
  tpctx.fillStyle = '#0f172a';
  tpctx.fillRect(0, 0, bw, 16 * bs);
  tpctx.fillStyle = '#facc15';
  tpctx.fillRect(0, 2 * bs, 128 * bs, 10 * bs);
  tpctx.fillStyle = '#ffffff';
  tpctx.fillRect(128 * bs, 2 * bs, 128 * bs, 10 * bs);
  // Interlocking block hinge seams & anchored plinth base
  tpctx.fillStyle = 'rgba(0,0,0,0.48)';
  tpctx.fillRect(122 * bs, 14 * bs, 11 * bs, 114 * bs);
  tpctx.fillRect(247 * bs, 14 * bs, 9 * bs, 114 * bs);
  tpctx.fillRect(0, 110 * bs, bw, 18 * bs);
  tpctx.fillStyle = '#334155';
  for (const bxRaw of [14, 110, 142, 238]) {
    tpctx.fillRect(bxRaw * bs, 114 * bs, 6 * bs, 10 * bs);
  }
  // Molded top shoulder highlight & realistic tire scuff marks
  tpctx.fillStyle = 'rgba(255,255,255,0.28)';
  tpctx.fillRect(0, 16 * bs, bw, 4 * bs);
  tpctx.fillStyle = 'rgba(20, 22, 26, 0.22)';
  tpctx.fillRect(22 * bs, 74 * bs, 68 * bs, 14 * bs);
  tpctx.fillRect(152 * bs, 70 * bs, 62 * bs, 13 * bs);
  tpctx.fillStyle = 'rgba(20, 22, 26, 0.12)';
  tpctx.fillRect(34 * bs, 30 * bs, 44 * bs, 10 * bs);
  const tecproMap = register(new THREE.CanvasTexture(tecCanvas), true, 1, 1);

  const tpH = new Float32Array(bw * bh);
  for (let y = 0; y < bh; y++) {
    const yNorm = y / bs;
    const strap = yNorm >= 54 && yNorm <= 66 ? -0.35 : 0;
    const baseStep = yNorm >= 110 ? -0.45 : yNorm <= 16 ? 0.28 : 0;
    for (let x = 0; x < bw; x++) {
      const xMod = (x / bs) % 128;
      const hinge = xMod >= 121 || xMod <= 4 ? -0.68 : 0;
      let rib = 0;
      for (const rx of [20, 48, 76, 104]) {
        if (xMod >= rx && xMod <= rx + 5) rib = -0.32;
        else if (xMod > rx + 5 && xMod <= rx + 9) rib = 0.20;
      }
      const grain = NOISE_FLOAT_LUT[(y * 19 + x * 37) & LUT_MASK] * 0.06;
      tpH[y * bw + x] = strap + baseStep + hinge + rib + grain;
    }
  }
  const tecproNormalMap = bakeSobelNormal(tpH, bw, bh, compact ? 26 : 34);

  // 3c. High-Visibility FIA Woven Steel Debris Catch-Fence Mesh & Tension Cables
  const fcSize = compact ? 256 : 512;
  const fcStep = compact ? 18 : 26;
  const [fenceCanvas, fctx] = makeCanvas(fcSize, fcSize);
  fctx.clearRect(0, 0, fcSize, fcSize);
  fctx.strokeStyle = 'rgba(22, 29, 40, 0.96)';
  fctx.lineWidth = compact ? 3.6 : 5.2;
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
  fctx.strokeStyle = 'rgba(210, 222, 236, 0.62)';
  fctx.lineWidth = compact ? 1.5 : 2.1;
  for (let i = -fcSize; i < fcSize * 2; i += fcStep * 2) {
    fctx.beginPath();
    fctx.moveTo(i + 1.8, 0);
    fctx.lineTo(i + fcSize + 1.8, fcSize);
    fctx.stroke();
  }
  // Bold tensioned horizontal steel safety cables + galvanized catch-fence top border
  for (const frac of [0.06, 0.24, 0.44, 0.64, 0.84, 0.96]) {
    const cy = Math.round(frac * fcSize);
    const thick = frac < 0.1 || frac > 0.9 ? (compact ? 9 : 14) : compact ? 6 : 9;
    fctx.fillStyle = '#141b26';
    fctx.fillRect(0, cy - (thick >> 1), fcSize, thick);
    fctx.fillStyle = 'rgba(226, 232, 240, 0.78)';
    fctx.fillRect(0, cy - (thick >> 1), fcSize, compact ? 2 : 2.8);
  }
  const catchFenceMap = register(new THREE.CanvasTexture(fenceCanvas), true, 1, 1);

  // 3d. High-Contrast Retroreflective FIA Corner Chevron Marker Board (512x256 desktop)
  const cwCh = compact ? 256 : 512;
  const chCh = compact ? 128 : 256;
  const csCh = cwCh / 256;
  const [chevCanvas, chctx] = makeCanvas(cwCh, chCh);
  chctx.fillStyle = '#090e18';
  chctx.fillRect(0, 0, cwCh, chCh);
  // Subtle micro-prismatic retroreflective diamond grid across backing
  chctx.strokeStyle = 'rgba(148, 163, 184, 0.08)';
  chctx.lineWidth = Math.max(1, 0.8 * csCh);
  const chStep = 16 * csCh;
  for (let i = -chCh; i < cwCh + chCh; i += chStep) {
    chctx.beginPath();
    chctx.moveTo(i, 0);
    chctx.lineTo(i + chCh, chCh);
    chctx.stroke();
    chctx.beginPath();
    chctx.moveTo(i + chCh, 0);
    chctx.lineTo(i, chCh);
    chctx.stroke();
  }
  chctx.fillStyle = '#f8fafc';
  chctx.fillRect(0, 0, cwCh, 7 * csCh);
  chctx.fillRect(0, 121 * csCh, cwCh, 7 * csCh);
  chctx.fillStyle = '#ef4444';
  for (let cx = 14; cx < 244; cx += 62) {
    const x0 = cx * csCh;
    chctx.beginPath();
    chctx.moveTo(x0, 15 * csCh);
    chctx.lineTo((cx + 32) * csCh, 64 * csCh);
    chctx.lineTo(x0, 113 * csCh);
    chctx.lineTo((cx + 26) * csCh, 113 * csCh);
    chctx.lineTo((cx + 58) * csCh, 64 * csCh);
    chctx.lineTo((cx + 26) * csCh, 15 * csCh);
    chctx.closePath();
    chctx.fill();
    // Crisp high-contrast inner white chevron rim highlight
    chctx.strokeStyle = 'rgba(255, 255, 255, 0.35)';
    chctx.lineWidth = 1.6 * csCh;
    chctx.stroke();
  }
  // Corner mounting rivet heads
  chctx.fillStyle = '#cbd5e1';
  for (const [rx, ry] of [
    [8, 12],
    [248, 12],
    [8, 116],
    [248, 116],
  ]) {
    chctx.beginPath();
    chctx.arc(rx * csCh, ry * csCh, 2.4 * csCh, 0, Math.PI * 2);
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

  // 4c. Verge Shoulder Blend (asphalt edge -> dusty dirt -> natural turf)
  const vergeMap = bakePixelMap(grSize, grSize, true, 1, 1, (_x, _y, u, v, idx, data) => {
    const n1 = toroidalFbm(u, v, 8, 3, 509);
    const n2 = toroidalFbm(u, v, 16, 2, 613);
    const edgeNoise = (n1 - 0.5) * 0.14;
    const toDirt = Math.max(0, Math.min(1, (u + edgeNoise - 0.1) / 0.18));
    const toTurf = Math.max(0, Math.min(1, (u + edgeNoise - 0.38) / 0.36));
    const asphaltTone = 46 + n2 * 16;
    const dirtR = 132 + n1 * 28 + (n2 - 0.5) * 18;
    const dirtG = 114 + n1 * 24 + (n2 - 0.5) * 16;
    const dirtB = 84 + n1 * 18 + (n2 - 0.5) * 14;
    const turfBase = 122 + n1 * 38 + (n2 - 0.5) * 18;
    const r1 = asphaltTone * (1 - toDirt) + dirtR * toDirt;
    const g1 = (asphaltTone + 2) * (1 - toDirt) + dirtG * toDirt;
    const b1 = (asphaltTone + 5) * (1 - toDirt) + dirtB * toDirt;
    const r = r1 * (1 - toTurf) + turfBase * 0.88 * toTurf;
    const g = g1 * (1 - toTurf) + turfBase * 1.0 * toTurf;
    const b = b1 * (1 - toTurf) + turfBase * 0.72 * toTurf;
    writeRgb(data, idx, r, g, b, 24, 226);
  });

  // 4c-rock. Toroidal Geological Stratified Cliff Face with Voronoi Angular Rock Fractures & Mineral Veining
  const rkSize = compact ? 128 : 256;
  const rockCliffMap = bakePixelMap(rkSize, rkSize, true, 1, 1, (_x, _y, u, v, idx, data) => {
    const warp = toroidalFbm(u, v, 5, 3, 701);
    const strata = Math.sin((v * 9 + warp * 1.45) * Math.PI * 2) * 0.5 + 0.5;
    const strataFine = Math.sin((v * 23 + u * 2 + warp * 2.1) * Math.PI * 2) * 0.5 + 0.5;
    const vor = toroidalVoronoiEdge(u, v, compact ? 8 : 12, 809);
    const fissure = Math.max(0, 1 - vor.edge * 4.2);
    const grain = toroidalFbm(u, v, 20, 2, 907);
    const warmVein = (vor.cellId - 0.5) * 14;
    const tone =
      (96 + strata * 36 + strataFine * 20 + (vor.cellId - 0.5) * 30 + (grain - 0.5) * 30) * (1 - fissure * 0.62);
    writeRgb(data, idx, tone + 6 + warmVein * 0.4, tone + 1, tone - 6 - warmVein * 0.3, 18, 235);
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
  // 4d-pbr. Matching 2x2 Diagonal Twill Carbon Weave Normal & Satin Roughness Maps
  const cbHeight = new Float32Array(carbSize * carbSize);
  const cbPhaseScale = Math.PI * 2;
  const cbPeriod = Math.max(2, step * 2);
  for (let y = 0; y < carbSize; y++) {
    for (let x = 0; x < carbSize; x++) {
      const tx = Math.floor(x / step);
      const ty = Math.floor(y / step);
      const diag = (tx + ty) % 2 === 0;
      const fx = (x % step) / step;
      const fy = (y % step) / step;
      // Smooth raised tow ridges crossing diagonally with recessed weave valleys.
      const ridgeA = Math.sin(fy * Math.PI) * (0.72 + 0.28 * Math.sin((x / cbPeriod) * cbPhaseScale));
      const ridgeB = Math.sin(fx * Math.PI) * (0.72 + 0.28 * Math.sin((y / cbPeriod) * cbPhaseScale));
      const seam = Math.min(Math.sin(fx * Math.PI), Math.sin(fy * Math.PI));
      const h = (diag ? ridgeA : ridgeB) * (0.45 + 0.55 * Math.pow(Math.max(0, seam), 0.35));
      cbHeight[y * carbSize + x] = h;
    }
  }
  const carbonNormalMap = bakeSobelNormal(cbHeight, carbSize, carbSize, 26);
  carbonNormalMap.repeat.set(8, 8);
  const carbonRoughnessMap = bakePixelMap(carbSize, carbSize, false, 8, 8, (x, y, _u, _v, idx, data) => {
    const h = cbHeight[y * carbSize + x];
    const tx = Math.floor(x / step);
    const ty = Math.floor(y / step);
    const diag = (tx + ty) % 2 === 0;
    // Anisotropic twill sheen: warp & weft crests reflect differently under sunlight.
    const sheenBias = diag ? -16 : 14;
    writeGray(data, idx, 108 - h * 34 + sheenBias, 58, 152);
  });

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

  // 4f. 18-inch Sculpted Carbon/Alloy Aero Wheel Cover Texture (2026 Era)
  const [coverCanvas, cvctx] = makeCanvas(rimSize, rimSize);
  const covGrad = cvctx.createRadialGradient(rc, rc, rc * 0.06, rc, rc, rc);
  covGrad.addColorStop(0, '#0f131b');
  covGrad.addColorStop(0.24, '#1b202b');
  covGrad.addColorStop(0.42, '#141821');
  covGrad.addColorStop(0.84, '#0c1017');
  covGrad.addColorStop(0.95, '#2b3342');
  covGrad.addColorStop(1, '#1a202c');
  cvctx.fillStyle = covGrad;
  cvctx.fillRect(0, 0, rimSize, rimSize);

  cvctx.save();
  cvctx.translate(rc, rc);
  // Subtle dark directional weave sheen lines
  for (let s = 0; s < 36; s++) {
    cvctx.rotate((Math.PI * 2) / 36);
    cvctx.strokeStyle = s % 2 === 0 ? 'rgba(255,255,255,0.03)' : 'rgba(0,0,0,0.22)';
    cvctx.lineWidth = rc * 0.012;
    cvctx.beginPath();
    cvctx.moveTo(0, rc * 0.25);
    cvctx.lineTo(rc * 0.09, rc * 0.90);
    cvctx.stroke();
  }
  // 18 sculpted radial turbine cooling extraction vanes with bright leading edge & dark vent slot
  for (let v = 0; v < 18; v++) {
    cvctx.rotate((Math.PI * 2) / 18);
    // Dark recessed vent slot
    cvctx.fillStyle = 'rgba(4, 6, 10, 0.72)';
    cvctx.beginPath();
    cvctx.moveTo(-rc * 0.015, rc * 0.28);
    cvctx.lineTo(rc * 0.095, rc * 0.85);
    cvctx.lineTo(rc * 0.042, rc * 0.86);
    cvctx.lineTo(-rc * 0.052, rc * 0.30);
    cvctx.closePath();
    cvctx.fill();
    // Machined/carbon bevel highlight on vane ridge
    cvctx.fillStyle = v % 3 === 0 ? 'rgba(203, 213, 225, 0.30)' : 'rgba(148, 163, 184, 0.14)';
    cvctx.beginPath();
    cvctx.moveTo(-rc * 0.055, rc * 0.28);
    cvctx.lineTo(rc * 0.032, rc * 0.87);
    cvctx.lineTo(rc * 0.010, rc * 0.875);
    cvctx.lineTo(-rc * 0.072, rc * 0.29);
    cvctx.closePath();
    cvctx.fill();
  }
  // 6 structural twin-spoke reliefs visible through outer cover
  for (let k = 0; k < 6; k++) {
    cvctx.rotate((Math.PI * 2) / 6);
    cvctx.fillStyle = 'rgba(226, 232, 240, 0.12)';
    cvctx.beginPath();
    cvctx.arc(0, rc * 0.32, rc * 0.022, 0, Math.PI * 2);
    cvctx.fill();
  }
  cvctx.restore();

  // Concentric machined bead rim flanges & recessed inner ring
  for (const ringR of [0.95, 0.90, 0.85, 0.58, 0.28]) {
    cvctx.strokeStyle =
      ringR === 0.95
        ? 'rgba(226, 232, 240, 0.48)'
        : ringR === 0.90
          ? 'rgba(148, 163, 184, 0.28)'
          : 'rgba(148, 163, 184, 0.20)';
    cvctx.lineWidth = ringR === 0.95 ? rc * 0.028 : rc * 0.013;
    cvctx.beginPath();
    cvctx.arc(rc, rc, rc * ringR, 0, Math.PI * 2);
    cvctx.stroke();
  }
  // Dark neutral inner centerlock socket recess (actual 3D nut provides red/blue side anodization)
  cvctx.fillStyle = '#090c12';
  cvctx.beginPath();
  cvctx.arc(rc, rc, rc * 0.21, 0, Math.PI * 2);
  cvctx.fill();
  cvctx.strokeStyle = 'rgba(148, 163, 184, 0.35)';
  cvctx.lineWidth = rc * 0.018;
  cvctx.beginPath();
  cvctx.arc(rc, rc, rc * 0.21, 0, Math.PI * 2);
  cvctx.stroke();

  const wheelCoverMap = clampTex(coverCanvas);

  // 4g. 2026 Cross-Drilled Ventilated Carbon-Ceramic Brake Rotor Texture
  const discSize = 256;
  const dc = discSize / 2;
  const [discCanvas, dsc] = makeCanvas(discSize, discSize);
  const discGrad = dsc.createRadialGradient(dc, dc, dc * 0.16, dc, dc, dc);
  discGrad.addColorStop(0, '#141923');
  discGrad.addColorStop(0.36, '#232b38');
  discGrad.addColorStop(0.42, '#474f5c');
  discGrad.addColorStop(0.46, '#5c6472');
  discGrad.addColorStop(0.92, '#3d434f');
  discGrad.addColorStop(1, '#1c2028');
  dsc.fillStyle = discGrad;
  dsc.fillRect(0, 0, discSize, discSize);

  // Brushed concentric pad-sweep scoring on carbon friction track
  for (let rr = 0.48; rr < 0.94; rr += 0.035) {
    dsc.strokeStyle = rr % 0.07 < 0.035 ? 'rgba(255,255,255,0.055)' : 'rgba(0,0,0,0.16)';
    dsc.lineWidth = 1.6;
    dsc.beginPath();
    dsc.arc(dc, dc, dc * rr, 0, Math.PI * 2);
    dsc.stroke();
  }

  dsc.save();
  dsc.translate(dc, dc);
  // 10 floating titanium bell hat bobbins
  for (let b = 0; b < 10; b++) {
    dsc.rotate((Math.PI * 2) / 10);
    dsc.fillStyle = '#0c0f15';
    dsc.beginPath();
    dsc.arc(dc * 0.41, 0, 3.8, 0, Math.PI * 2);
    dsc.fill();
    dsc.fillStyle = '#94a3b8';
    dsc.beginPath();
    dsc.arc(dc * 0.41, 0, 1.8, 0, Math.PI * 2);
    dsc.fill();
  }
  dsc.restore();

  dsc.save();
  dsc.translate(dc, dc);
  // Finer 2026-spec 28-radial x 4-ring cross-drilled 2.5mm cooling perforations + micro slots
  for (let a = 0; a < 28; a++) {
    dsc.rotate((Math.PI * 2) / 28);
    if (a % 4 === 0) {
      dsc.strokeStyle = 'rgba(10, 12, 16, 0.78)';
      dsc.lineWidth = 1.5;
      dsc.beginPath();
      dsc.moveTo(dc * 0.50, -3);
      dsc.lineTo(dc * 0.90, 9);
      dsc.stroke();
    }
    for (let ring = 0; ring < 4; ring++) {
      dsc.fillStyle = '#07080b';
      dsc.beginPath();
      dsc.arc(dc * (0.52 + ring * 0.115), ring * 3.8, 1.85, 0, Math.PI * 2);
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

  // 6 & 6a-atlas. Vibrant Motorsport Trackside Sponsor Hoardings & 8-Panel High-DPI Sponsor Atlas
  const spScale = compact ? 1 : 2;
  const spPW = 256 * spScale;
  const spPH = 128 * spScale;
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
    const s = spScale;
    ctx.fillStyle = bg;
    ctx.fillRect(ox, oy, spPW, spPH);
    // Subtle matte vinyl sheen gradient & anti-glare horizontal weave
    const sheen = ctx.createLinearGradient(ox, oy, ox, oy + spPH);
    sheen.addColorStop(0, 'rgba(255,255,255,0.08)');
    sheen.addColorStop(0.5, 'rgba(255,255,255,0.0)');
    sheen.addColorStop(1, 'rgba(0,0,0,0.16)');
    ctx.fillStyle = sheen;
    ctx.fillRect(ox, oy, spPW, spPH);
    ctx.fillStyle = 'rgba(255,255,255,0.025)';
    for (let gy = 16 * s; gy < spPH - 16 * s; gy += 8 * s) {
      ctx.fillRect(ox, oy + gy, spPW, Math.max(1, s));
    }
    ctx.fillStyle = accent;
    ctx.fillRect(ox, oy, spPW, 12 * s);
    ctx.fillRect(ox, oy + spPH - 12 * s, spPW, 12 * s);
    // Crisp geometric motorsport emblem slash on left
    ctx.fillStyle = accent;
    ctx.beginPath();
    ctx.moveTo(ox + 10 * s, oy + 18 * s);
    ctx.lineTo(ox + 34 * s, oy + 18 * s);
    ctx.lineTo(ox + 20 * s, oy + 110 * s);
    ctx.lineTo(ox + 6 * s, oy + 110 * s);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = trim;
    ctx.beginPath();
    ctx.moveTo(ox + 38 * s, oy + 18 * s);
    ctx.lineTo(ox + 48 * s, oy + 18 * s);
    ctx.lineTo(ox + 34 * s, oy + 110 * s);
    ctx.lineTo(ox + 24 * s, oy + 110 * s);
    ctx.closePath();
    ctx.fill();
    // Subtle dark drop-shadow behind brand wordmark for high-speed legibility
    ctx.font = `900 ${fontSize * s}px "Plus Jakarta Sans", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = 'rgba(0, 0, 0, 0.28)';
    ctx.fillText(label, ox + 149 * s, oy + 67 * s);
    ctx.fillStyle = textHex;
    ctx.fillText(label, ox + 148 * s, oy + 65 * s);
    // Anodized dark frame seam + corner mounting rivets
    ctx.fillStyle = '#05080f';
    ctx.fillRect(ox, oy, 4 * s, spPH);
    ctx.fillRect(ox + spPW - 4 * s, oy, 4 * s, spPH);
    ctx.fillStyle = 'rgba(226, 232, 240, 0.55)';
    for (const [rx, ry] of [
      [8, 6],
      [248, 6],
      [8, 122],
      [248, 122],
    ]) {
      ctx.beginPath();
      ctx.arc(ox + rx * s, oy + ry * s, 1.8 * s, 0, Math.PI * 2);
      ctx.fill();
    }
  };

  const [banCanvas, bnctx] = makeCanvas(spPW * 2, spPH);
  drawSponsorPanel(bnctx, 0, 0, 'VELOCE AERO', '#065f46', '#34d399', '#f8fafc', 26);
  drawSponsorPanel(bnctx, spPW, 0, 'JR-26 WORKS', '#b91c1c', '#f8fafc', '#fbbf24', 26);
  const bannerMap = register(new THREE.CanvasTexture(banCanvas), true, 1, 1);
  const bannerMapTiled = register(new THREE.CanvasTexture(banCanvas), true, 6, 1);

  const [spCanvas, spctx] = makeCanvas(spPW * 2, spPH * 4);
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
    drawSponsorPanel(spctx, (i & 1) * spPW, (i >> 1) * spPH, label, bg, accent, trim, 23, txt ?? '#ffffff');
  }
  const sponsorAtlasMap = register(new THREE.CanvasTexture(spCanvas), true, 1, 1);

  // 6a-foliage. Furrowed Tree Bark Albedo + Normal Map, Botanical Leaf Spray Card & Fibrous Palm Frond
  const bkSize = compact ? 128 : 256;
  const { albedo: barkMap, normal: barkNormalMap } = bakePbrMaps(
    bkSize,
    bkSize,
    1,
    2,
    30,
    false,
    (x, y, u, v, idx, pix, col, heights) => {
      const ridge = toroidalFbm(u * 3.0, v * 0.45, 10, 3, 911);
      const fissure = Math.sin((u * 16 + ridge * 2.9) * Math.PI * 2) * 0.5 + 0.5;
      const microSplit = Math.sin((u * 38 - ridge * 1.8) * Math.PI * 2) * 0.14;
      const ring = Math.sin(v * Math.PI * 28 + ridge * 1.4) * 0.1;
      const h = Math.max(0, Math.min(1, ridge * 0.5 + fissure * 0.44 + microSplit + ring));
      heights[pix] = h;
      const base = 46 + h * 72 + (NOISE_FLOAT_LUT[(y * 31 + x * 17) & LUT_MASK] - 0.5) * 20;
      const lichen = Math.max(0, toroidalFbm(u * 4.5, v * 2.2, 6, 2, 1307) - 0.62) * 42;
      writeRgb(col, idx, base + 15 - lichen * 0.25, base - 1 + lichen * 0.55, base - 15 - lichen * 0.15, 14, 170);
    }
  );

  // Botanical Leaf Spray Alpha Card (branching twigs + pointed ovate serrated leaves, zero polka-dot ellipses)
  const lfSize = compact ? 128 : 256;
  const [lfCanvas, lfctx] = makeCanvas(lfSize, lfSize);
  lfctx.clearRect(0, 0, lfSize, lfSize);
  const cxLf = lfSize * 0.5;
  const cyLf = lfSize * 0.5;
  // Subtle branching twig skeleton inside cluster
  lfctx.strokeStyle = 'rgba(62, 46, 28, 0.72)';
  lfctx.lineCap = 'round';
  const branchCount = 7;
  for (let b = 0; b < branchCount; b++) {
    const ba = (b / branchCount) * Math.PI * 2 + (NOISE_FLOAT_LUT[(b * 37) & LUT_MASK] - 0.5) * 0.45;
    const br = lfSize * (0.28 + NOISE_FLOAT_LUT[(b * 61) & LUT_MASK] * 0.12);
    lfctx.lineWidth = Math.max(1.2, lfSize * 0.011);
    lfctx.beginPath();
    lfctx.moveTo(cxLf, cyLf);
    lfctx.quadraticCurveTo(
      cxLf + Math.cos(ba + 0.18) * br * 0.52,
      cyLf + Math.sin(ba + 0.18) * br * 0.52,
      cxLf + Math.cos(ba) * br,
      cyLf + Math.sin(ba) * br
    );
    lfctx.stroke();
  }
  const drawPointedLeaf = (ctx: CanvasRenderingContext2D, lx: number, ly: number, len: number, wid: number, rot: number, r: number, g: number, b: number) => {
    ctx.save();
    ctx.translate(lx, ly);
    ctx.rotate(rot);
    ctx.fillStyle = `rgb(${r}, ${g}, ${b})`;
    ctx.beginPath();
    ctx.moveTo(-len * 0.55, 0);
    ctx.quadraticCurveTo(-len * 0.08, -wid * 0.92, len * 0.58, 0);
    ctx.quadraticCurveTo(-len * 0.08, wid * 0.92, -len * 0.55, 0);
    ctx.closePath();
    ctx.fill();
    // Delicate midrib + slight bright blade edge
    ctx.strokeStyle = `rgba(${Math.min(255, r + 26)}, ${Math.min(255, g + 30)}, ${Math.min(255, b + 16)}, 0.48)`;
    ctx.lineWidth = Math.max(0.7, len * 0.045);
    ctx.beginPath();
    ctx.moveTo(-len * 0.44, 0);
    ctx.lineTo(len * 0.42, 0);
    ctx.stroke();
    ctx.restore();
  };
  const leafCount = compact ? 115 : 210;
  for (let i = 0; i < leafCount; i++) {
    const ang = NOISE_FLOAT_LUT[(i * 79) & LUT_MASK] * Math.PI * 2;
    const radRaw = Math.sqrt(NOISE_FLOAT_LUT[(i * 151 + 9) & LUT_MASK]);
    const lobeMod = 0.8 + 0.24 * Math.sin(ang * 5.0 + 0.6) + 0.12 * Math.cos(ang * 3.0);
    const rad = radRaw * lfSize * 0.40 * lobeMod;
    const lx = cxLf + Math.cos(ang) * rad;
    const ly = cyLf + Math.sin(ang) * rad;
    const len = lfSize * (0.115 + NOISE_FLOAT_LUT[(i * 211) & LUT_MASK] * 0.085) * (1.06 - radRaw * 0.24);
    const wid = len * (0.34 + NOISE_FLOAT_LUT[(i * 193) & LUT_MASK] * 0.14);
    const rot = ang + (NOISE_FLOAT_LUT[(i * 313) & LUT_MASK] - 0.5) * 1.15;
    const baseShade = 104 + Math.round(NOISE_FLOAT_LUT[(i * 401) & LUT_MASK] * 102);
    const innerAo = 0.66 + 0.34 * radRaw;
    const tipWarm = radRaw > 0.68 ? 14 : 0;
    const s = Math.round(baseShade * innerAo);
    drawPointedLeaf(
      lfctx,
      lx,
      ly,
      len,
      wid,
      rot,
      Math.min(255, Math.round(s * 0.72) + tipWarm),
      Math.min(255, s + Math.round(tipWarm * 0.5)),
      Math.min(255, Math.round(s * 0.48))
    );
  }
  const leafCardMap = clampTex(lfCanvas);

  // Pinnate Fibrous Palm Frond Alpha Card (tapered arched leaflets + glossy sunlit rachis)
  const pfW = compact ? 256 : 512;
  const pfH = compact ? 128 : 256;
  const [pfCanvas, pfctx] = makeCanvas(pfW, pfH);
  pfctx.clearRect(0, 0, pfW, pfH);
  const pfGrad = pfctx.createLinearGradient(0, 0, pfW, 0);
  pfGrad.addColorStop(0, '#5a6e24');
  pfGrad.addColorStop(0.55, '#7c9a32');
  pfGrad.addColorStop(1, '#9ab244');
  pfctx.strokeStyle = pfGrad;
  pfctx.lineWidth = Math.max(3, pfH * 0.032);
  pfctx.lineCap = 'round';
  pfctx.beginPath();
  pfctx.moveTo(4, pfH * 0.5);
  pfctx.lineTo(pfW - 8, pfH * 0.5);
  pfctx.stroke();
  const leafletPairs = compact ? 28 : 38;
  for (let i = 0; i < leafletPairs; i++) {
    const t = i / (leafletPairs - 1);
    const bx = pfW * 0.04 + t * (pfW * 0.90);
    const env = Math.sin(Math.pow(t, 0.74) * Math.PI);
    const span = (0.14 + 0.86 * env) * (pfH * 0.46);
    const tipSweep = pfW * (0.065 + t * 0.055);
    const widthB = pfW * 0.011;
    for (const side of [-1, 1]) {
      const nVar = NOISE_FLOAT_LUT[(i * 43 + (side > 0 ? 17 : 5)) & LUT_MASK];
      const dryTip = nVar > 0.82 && t > 0.6;
      const gCol = Math.round(108 + nVar * 44 - t * 8);
      const rCol = Math.round(dryTip ? gCol * 0.96 : gCol * 0.64 + nVar * 16);
      const bCol = Math.round(dryTip ? gCol * 0.36 : gCol * 0.31);
      pfctx.fillStyle = `rgb(${rCol}, ${gCol}, ${bCol})`;
      pfctx.beginPath();
      pfctx.moveTo(bx - widthB, pfH * 0.5);
      pfctx.quadraticCurveTo(
        bx + tipSweep * 0.48,
        pfH * 0.5 + side * span * 0.74,
        bx + tipSweep,
        pfH * 0.5 + side * span
      );
      pfctx.quadraticCurveTo(
        bx + tipSweep * 0.34,
        pfH * 0.5 + side * span * 0.44,
        bx + widthB * 1.1,
        pfH * 0.5
      );
      pfctx.closePath();
      pfctx.fill();
      // Subtle center crease highlight
      pfctx.strokeStyle = `rgba(182, 208, 108, 0.32)`;
      pfctx.lineWidth = Math.max(0.8, pfH * 0.004);
      pfctx.beginPath();
      pfctx.moveTo(bx, pfH * 0.5);
      pfctx.quadraticCurveTo(bx + tipSweep * 0.42, pfH * 0.5 + side * span * 0.58, bx + tipSweep * 0.86, pfH * 0.5 + side * span * 0.86);
      pfctx.stroke();
    }
  }
  const palmFrondMap = clampTex(pfCanvas);

  // 6a-vert. Crisp Vertical Hanging Pole Banners (Vibrant Cobalt Blue & Motorsport Orange)
  const makeVerticalPoleBanner = (bgHex: string, accentHex: string, codeLabel: string) => {
    const s = compact ? 1 : 2;
    const [vc, vctx] = makeCanvas(128 * s, 256 * s);
    vctx.fillStyle = bgHex;
    vctx.fillRect(0, 0, 128 * s, 256 * s);
    const vShade = vctx.createLinearGradient(0, 0, 128 * s, 0);
    vShade.addColorStop(0, 'rgba(0,0,0,0.18)');
    vShade.addColorStop(0.5, 'rgba(255,255,255,0.08)');
    vShade.addColorStop(1, 'rgba(0,0,0,0.18)');
    vctx.fillStyle = vShade;
    vctx.fillRect(0, 0, 128 * s, 256 * s);
    // Crisp top/bottom brushed silver metal hem clamps
    vctx.fillStyle = '#cbd5e1';
    vctx.fillRect(0, 0, 128 * s, 12 * s);
    vctx.fillRect(0, 244 * s, 128 * s, 12 * s);
    vctx.fillStyle = '#475569';
    vctx.fillRect(0, 10 * s, 128 * s, 2 * s);
    vctx.fillRect(0, 244 * s, 128 * s, 2 * s);
    // Clean white & accent side pinstripe
    vctx.fillStyle = accentHex;
    vctx.fillRect(10 * s, 18 * s, 108 * s, 14 * s);
    vctx.fillRect(10 * s, 224 * s, 108 * s, 14 * s);
    vctx.strokeStyle = 'rgba(255,255,255,0.86)';
    vctx.lineWidth = 4 * s;
    vctx.strokeRect(10 * s, 18 * s, 108 * s, 220 * s);
    // Center speed chevron badge
    vctx.fillStyle = 'rgba(15, 23, 42, 0.34)';
    vctx.fillRect(18 * s, 66 * s, 92 * s, 124 * s);
    drawText(vctx, codeLabel, 64 * s, 128 * s, '#ffffff', `800 ${28 * s}px "Plus Jakarta Sans", sans-serif`);
    return clampTex(vc);
  };
  const bannerVerticalBlueMap = makeVerticalPoleBanner('#1d4ed8', '#38bdf8', 'KINETIC');
  const bannerVerticalOrangeMap = makeVerticalPoleBanner('#ea580c', '#fde047', 'JR26');

  // 6b. Start/Finish Broadcast Timing Bridge Signboard (2048x256 desktop)
  const gScale = compact ? 1 : 2;
  const [gsCanvas, gsctx] = makeCanvas(1024 * gScale, 128 * gScale);
  gsctx.fillStyle = '#080e1a';
  gsctx.fillRect(0, 0, 1024 * gScale, 128 * gScale);
  // Subtle micro-LED cabinet seam grid on timing bridge fascia
  gsctx.strokeStyle = 'rgba(56, 189, 248, 0.06)';
  gsctx.lineWidth = Math.max(1, gScale * 0.8);
  for (let gx = 0; gx < 1024 * gScale; gx += 64 * gScale) {
    gsctx.beginPath();
    gsctx.moveTo(gx, 0);
    gsctx.lineTo(gx, 128 * gScale);
    gsctx.stroke();
  }
  gsctx.fillStyle = '#ef4444';
  gsctx.fillRect(0, 0, 1024 * gScale, 10 * gScale);
  gsctx.fillStyle = '#38bdf8';
  gsctx.fillRect(0, 118 * gScale, 1024 * gScale, 10 * gScale);
  gsctx.fillStyle = '#111c2f';
  gsctx.fillRect(108 * gScale, 18 * gScale, 808 * gScale, 92 * gScale);
  gsctx.strokeStyle = 'rgba(255,255,255,0.16)';
  gsctx.lineWidth = 2 * gScale;
  gsctx.strokeRect(108 * gScale, 18 * gScale, 808 * gScale, 92 * gScale);
  for (let r = 0; r < 4; r++) {
    for (let c = 0; c < 4; c++) {
      gsctx.fillStyle = (r + c) % 2 === 0 ? '#f8fafc' : '#1e293b';
      gsctx.fillRect((20 + c * 18) * gScale, (22 + r * 21) * gScale, 18 * gScale, 21 * gScale);
      gsctx.fillRect((932 + c * 18) * gScale, (22 + r * 21) * gScale, 18 * gScale, 21 * gScale);
    }
  }
  gsctx.save();
  gsctx.translate(512 * gScale, 65 * gScale);
  gsctx.scale(0.68, 1.0);
  drawText(gsctx, 'GRAND PRIX TIMING', 0, 0, '#ffffff', `900 ${46 * gScale}px "Plus Jakarta Sans", sans-serif`);
  gsctx.restore();
  const gantrySignMap = clampTex(gsCanvas);

  // 7. Architectural FIA Grade 1 Pit Complex Facade (1024x512 brushed composite cladding + Paddock Club glazing + deep garage bays)
  const pbW = compact ? 512 : 1024;
  const pbH = compact ? 256 : 512;
  const ps = pbW / 512;
  const [pitCanvas, pctx] = makeCanvas(pbW, pbH);
  fillGrad(pctx, 0, 0, 0, pbH, 0, 0, pbW, pbH, [
    [0, '#dce3ec'],
    [0.14, '#cbd5e1'],
    [0.15, '#131d2b'],
    [0.44, '#0d1522'],
    [0.45, '#1d2838'],
    [1, '#111824'],
  ]);
  // Brushed aluminum composite upper fascia panel with recessed seam lines
  fillGrad(pctx, 0, 0, 0, 32 * ps, 0, 0, pbW, 32 * ps, [[0, '#f4f7fb'], [0.6, '#d9e2ec'], [1, '#94a3b8']]);
  pctx.fillStyle = 'rgba(30, 41, 59, 0.28)';
  for (let x = 0; x < pbW; x += 64 * ps) {
    pctx.fillRect(x, 0, Math.max(1, ps), 32 * ps);
  }
  // Double-height Paddock Club hospitality curtain-wall glazing with warm interior depth & ceiling strips
  pctx.fillStyle = '#070c14';
  pctx.fillRect(8 * ps, 34 * ps, 496 * ps, 70 * ps);
  for (let x = 14 * ps; x < 498 * ps; x += 48 * ps) {
    const bw = 42 * ps;
    const bh = 62 * ps;
    const gy = 38 * ps;
    fillGrad(pctx, x, gy, x, gy + bh, x, gy, bw, bh, [
      [0, 'rgba(72, 114, 158, 0.88)'],
      [0.32, 'rgba(28, 48, 76, 0.92)'],
      [0.64, 'rgba(12, 20, 34, 0.94)'],
      [0.86, 'rgba(248, 198, 118, 0.34)'],
      [1, 'rgba(255, 224, 166, 0.42)'],
    ]);
    // Interior recessed acoustic ceiling light strip
    pctx.fillStyle = 'rgba(255, 244, 214, 0.56)';
    pctx.fillRect(x + 5 * ps, gy + 5 * ps, bw - 10 * ps, 2.5 * ps);
    // Subtle hospitality interior counter / silhouettes
    pctx.fillStyle = 'rgba(8, 12, 20, 0.55)';
    pctx.fillRect(x + 3 * ps, gy + bh - 12 * ps, bw - 6 * ps, 12 * ps);
    // Diagonal sky reflection sheen across glass pane
    pctx.fillStyle = 'rgba(226, 238, 255, 0.12)';
    pctx.beginPath();
    pctx.moveTo(x + 2 * ps, gy);
    pctx.lineTo(x + 15 * ps, gy);
    pctx.lineTo(x + 5 * ps, gy + bh);
    pctx.lineTo(x + 2 * ps, gy + bh);
    pctx.closePath();
    pctx.fill();
    // Vertical architectural aluminum mullion
    pctx.fillStyle = 'rgba(10, 16, 26, 0.88)';
    pctx.fillRect(x + bw * 0.5 - ps, gy, 2 * ps, bh);
    pctx.fillStyle = 'rgba(226, 232, 240, 0.35)';
    pctx.fillRect(x, gy, bw, Math.max(1, 1.5 * ps));
  }
  // Mezzanine safety band & motorsport stripe
  pctx.fillStyle = '#0f172a';
  pctx.fillRect(0, 104 * ps, pbW, 13 * ps);
  pctx.fillStyle = '#dc2626';
  pctx.fillRect(0, 106 * ps, pbW, 5 * ps);
  pctx.fillStyle = '#38bdf8';
  pctx.fillRect(0, 112 * ps, pbW, 3 * ps);
  // Concrete expansion seams on lower garage piers
  const bayNums = ['12', '14', '16'];
  const bayAccents = ['#dc2626', '#0284c7', '#10b981'];
  const bayPositions = [18, 182, 346];
  for (let bi = 0; bi < bayPositions.length; bi++) {
    const gx = bayPositions[bi] * ps;
    const gw = 148 * ps;
    const gy = 132 * ps;
    const gh = 124 * ps;
    // Header aluminum beam & team-colored lintel stripe
    pctx.fillStyle = '#e5ebf2';
    pctx.fillRect(gx - 5 * ps, 117 * ps, gw + 10 * ps, 15 * ps);
    pctx.fillStyle = bayAccents[bi];
    pctx.fillRect(gx - 5 * ps, 128 * ps, gw + 10 * ps, 4 * ps);
    // Deep recessed garage interior cavity
    fillGrad(pctx, gx, gy, gx, gy + gh, gx, gy, gw, gh, [
      [0, '#070b12'],
      [0.45, '#0c1320'],
      [1, '#192230'],
    ]);
    // Overhead LED workshop gantry light bars
    pctx.fillStyle = '#f8fafc';
    pctx.fillRect(gx + 14 * ps, gy + 5 * ps, gw - 28 * ps, 4 * ps);
    pctx.fillStyle = 'rgba(255, 255, 255, 0.22)';
    pctx.fillRect(gx + 10 * ps, gy + 9 * ps, gw - 20 * ps, 10 * ps);
    // Telemetry back wall & tire rack silhouette inside garage
    pctx.fillStyle = '#1b2636';
    pctx.fillRect(gx + 12 * ps, gy + 24 * ps, gw - 24 * ps, 22 * ps);
    pctx.fillStyle = 'rgba(56, 189, 248, 0.68)';
    pctx.fillRect(gx + 18 * ps, gy + 28 * ps, 46 * ps, 6 * ps);
    pctx.fillStyle = 'rgba(248, 250, 252, 0.34)';
    pctx.fillRect(gx + 72 * ps, gy + 28 * ps, 28 * ps, 6 * ps);
    // Subtle vertical rolling shutter track frames on both bay jambs
    pctx.fillStyle = '#334155';
    pctx.fillRect(gx, gy, 5 * ps, gh);
    pctx.fillRect(gx + gw - 5 * ps, gy, 5 * ps, gh);
    // Crisp dark bay floor dado reflection
    fillGrad(pctx, gx, gy + gh - 20 * ps, gx, gy + gh, gx, gy + gh - 20 * ps, gw, 20 * ps, [
      [0, 'rgba(30, 41, 59, 0.0)'],
      [1, 'rgba(148, 163, 184, 0.22)'],
    ]);
    // Bay number plaque
    pctx.fillStyle = '#0a0f18';
    pctx.fillRect(gx + 54 * ps, 117 * ps, 40 * ps, 15 * ps);
    drawText(pctx, bayNums[bi], gx + 74 * ps, 124.5 * ps, '#ffffff', `800 ${Math.round(12.5 * ps)}px "JetBrains Mono", monospace`);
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

  // 8. IP-Safe 2026 Racing Tire Sidewall Texture with Radial Molding, Chequered-Flag Motif & Lettering
  const [tireCanvas, tctx] = makeCanvas(512, 512);
  tctx.fillStyle = '#14161a';
  tctx.fillRect(0, 0, 512, 512);
  // Subtle sidewall radial satin gradient + circumferential molding ribs
  const sideGrad = tctx.createRadialGradient(256, 256, 128, 256, 256, 252);
  sideGrad.addColorStop(0, '#0d0f12');
  sideGrad.addColorStop(0.35, '#191c22');
  sideGrad.addColorStop(0.75, '#15181e');
  sideGrad.addColorStop(1, '#0f1115');
  tctx.fillStyle = sideGrad;
  tctx.beginPath();
  tctx.arc(256, 256, 254, 0, Math.PI * 2);
  tctx.fill();

  tctx.strokeStyle = 'rgba(255,255,255,0.065)';
  tctx.lineWidth = 2;
  for (const r of [162, 174, 224, 238]) {
    tctx.beginPath();
    tctx.arc(256, 256, r, 0, Math.PI * 2);
    tctx.stroke();
  }
  // Opposing compound-colored sidewall arcs + 2026 chequered-flag curved ticks
  tctx.strokeStyle = '#ffffff';
  tctx.lineWidth = 11;
  tctx.beginPath();
  tctx.arc(256, 256, 200, -0.52, 0.52);
  tctx.stroke();
  tctx.beginPath();
  tctx.arc(256, 256, 200, Math.PI - 0.52, Math.PI + 0.52);
  tctx.stroke();

  const drawChequeredArcTicks = (baseAngle: number) => {
    tctx.save();
    tctx.translate(256, 256);
    for (let i = 0; i < 6; i++) {
      const a = baseAngle + (i - 2.5) * 0.085;
      for (let row = 0; row < 2; row++) {
        if ((i + row) % 2 !== 0) continue;
        tctx.save();
        tctx.rotate(a);
        tctx.fillStyle = '#ffffff';
        tctx.fillRect(-5, -(194 + row * 8), 10, 6);
        tctx.restore();
      }
    }
    tctx.restore();
  };
  drawChequeredArcTicks(Math.PI * 0.5 - 0.72);
  drawChequeredArcTicks(Math.PI * 0.5 + 0.72);
  drawChequeredArcTicks(-Math.PI * 0.5 - 0.72);
  drawChequeredArcTicks(-Math.PI * 0.5 + 0.72);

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
  drawArcWord('PRISMA', 0, 0.13, 200);
  drawArcWord('P-SPEC', Math.PI, 0.13, 200);
  const tireSidewallMap = clampTex(tireCanvas);

  // 8b. Classic 4-Groove Tire Tread Texture (2000-2005 Era)
  const [grooveCanvas, grv] = makeCanvas(256, 256);
  grv.fillStyle = '#18191c';
  grv.fillRect(0, 0, 256, 256);
  grv.fillStyle = '#090a0c';
  for (const gx of [46, 98, 150, 202]) grv.fillRect(gx, 0, 10, 256);
  const tireGroovedMap = register(new THREE.CanvasTexture(grooveCanvas), true, 1, 2);

  // 8c. High-Resolution FIA Braking Distance Marker Boards (200m, 150m, 100m, 50m), DRS & Marshal Sign
  const bdSize = compact ? 256 : 512;
  const bdS = bdSize / 128;
  const drawCornerBolts = (ctx: CanvasRenderingContext2D) => {
    ctx.fillStyle = '#94a3b8';
    for (const [rx, ry] of [
      [13, 13],
      [115, 13],
      [13, 115],
      [115, 115],
    ]) {
      ctx.beginPath();
      ctx.arc(rx * bdS, ry * bdS, 2.2 * bdS, 0, Math.PI * 2);
      ctx.fill();
    }
  };
  const makeBoard = (label: string, bars = 0) => {
    const [c, ctx] = makeCanvas(bdSize, bdSize);
    ctx.fillStyle = '#0c1322';
    ctx.fillRect(0, 0, bdSize, bdSize);
    const bg = ctx.createLinearGradient(0, 0, 0, bdSize);
    bg.addColorStop(0, 'rgba(255,255,255,0.06)');
    bg.addColorStop(1, 'rgba(0,0,0,0.20)');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, bdSize, bdSize);
    ctx.strokeStyle = '#f8fafc';
    ctx.lineWidth = 6 * bdS;
    ctx.strokeRect(4 * bdS, 4 * bdS, 120 * bdS, 120 * bdS);
    ctx.fillStyle = '#dc2626';
    ctx.fillRect(9 * bdS, 9 * bdS, 110 * bdS, 16 * bdS);
    drawText(ctx, 'METRES', 64 * bdS, 17 * bdS, '#f8fafc', `800 ${7.5 * bdS}px "Plus Jakarta Sans", sans-serif`);
    drawText(ctx, label, 64 * bdS, 64 * bdS, '#f8fafc', `800 ${46 * bdS}px "JetBrains Mono", monospace`);
    // 4-slot countdown bar track so remaining distance reads instantly at 320 km/h
    for (let b = 0; b < 4; b++) {
      ctx.fillStyle = b < bars ? '#facc15' : 'rgba(148, 163, 184, 0.22)';
      ctx.fillRect((16 + b * 25) * bdS, 100 * bdS, 19 * bdS, 11 * bdS);
    }
    drawCornerBolts(ctx);
    return clampTex(c);
  };
  const board200Map = makeBoard('200', 4);
  const board150Map = makeBoard('150', 3);
  const board100Map = makeBoard('100', 2);
  const board50Map = makeBoard('50', 1);

  const [drsCanvas, dctx] = makeCanvas(bdSize, bdSize);
  dctx.fillStyle = '#064e3b';
  dctx.fillRect(0, 0, bdSize, bdSize);
  const drsG = dctx.createLinearGradient(0, 0, 0, bdSize);
  drsG.addColorStop(0, 'rgba(52, 211, 153, 0.16)');
  drsG.addColorStop(1, 'rgba(0, 0, 0, 0.24)');
  dctx.fillStyle = drsG;
  dctx.fillRect(0, 0, bdSize, bdSize);
  dctx.strokeStyle = '#34d399';
  dctx.lineWidth = 6 * bdS;
  dctx.strokeRect(4 * bdS, 4 * bdS, 120 * bdS, 120 * bdS);
  dctx.fillStyle = '#10b981';
  dctx.fillRect(9 * bdS, 9 * bdS, 110 * bdS, 14 * bdS);
  drawText(dctx, 'ZONE', 64 * bdS, 16 * bdS, '#052e16', `900 ${8.5 * bdS}px "Plus Jakarta Sans", sans-serif`);
  drawText(dctx, 'DRS', 64 * bdS, 62 * bdS, '#ecfdf5', `900 ${40 * bdS}px "JetBrains Mono", monospace`);
  // Active-aero wing open indicator chevron graphic
  dctx.strokeStyle = '#6ee7b7';
  dctx.lineWidth = 3.5 * bdS;
  dctx.beginPath();
  dctx.moveTo(32 * bdS, 98 * bdS);
  dctx.lineTo(96 * bdS, 86 * bdS);
  dctx.moveTo(32 * bdS, 108 * bdS);
  dctx.lineTo(96 * bdS, 108 * bdS);
  dctx.stroke();
  drawCornerBolts(dctx);
  const drsBoardMap = clampTex(drsCanvas);

  const [marshalCanvas, mctx] = makeCanvas(bdSize, bdSize);
  mctx.fillStyle = '#090d14';
  mctx.fillRect(0, 0, bdSize, bdSize);
  mctx.strokeStyle = '#f97316';
  mctx.lineWidth = 6 * bdS;
  mctx.strokeRect(5 * bdS, 5 * bdS, 118 * bdS, 118 * bdS);
  mctx.fillStyle = '#10b981';
  mctx.fillRect(18 * bdS, 18 * bdS, 92 * bdS, 54 * bdS);
  // Subtle LED matrix diode dots inside marshal light panel
  mctx.fillStyle = 'rgba(236, 253, 245, 0.25)';
  for (let ly = 24; ly <= 66; ly += 8) {
    for (let lx = 24; lx <= 104; lx += 8) {
      mctx.fillRect(lx * bdS, ly * bdS, 3 * bdS, 3 * bdS);
    }
  }
  drawText(mctx, 'CLEAR', 64 * bdS, 45 * bdS, '#ecfdf5', `800 ${17 * bdS}px "JetBrains Mono", monospace`);
  drawText(mctx, 'FIA POST', 64 * bdS, 96 * bdS, '#f8fafc', `800 ${18 * bdS}px "JetBrains Mono", monospace`);
  drawCornerBolts(mctx);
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

  // Dedicated organic grass roughness fallback (so grass does not reuse coarse gravel roughness)
  const grassRoughnessMap = bakePixelMap(grSize, grSize, false, 140, 140, (x, y, u, v, idx, data) => {
    const tussock = toroidalFbm(u, v, 8, 3, 643);
    const blade = toroidalFbm(u * 2.0, v * 0.5, 20, 2, 719);
    const micro = NOISE_FLOAT_LUT[(y * 37 + x * 23) & LUT_MASK];
    writeGray(data, idx, 224 + (tussock - 0.5) * 28 + (blade - 0.5) * 20 + (micro - 0.5) * 14, 188, 250);
  });

  // Real-world surface scans replace the synthetic albedo/normal/roughness sets,
  // while those generated maps remain available as a resilient offline fallback.
  const scannedAsphaltMap = loadSurfaceTexture('/textures/track-pbr/asphalt_diff.jpg', asphaltMap, true);
  const scannedAsphaltNormalMap = loadSurfaceTexture('/textures/track-pbr/asphalt_nor.jpg', asphaltNormalMap, false, !profile.isMobilePhone);
  const scannedAsphaltRoughnessMap = loadSurfaceTexture('/textures/track-pbr/asphalt_rough.jpg', asphaltRoughnessMap, false, !profile.isMobilePhone);
  const scannedGrassMap = loadSurfaceTexture('/textures/track-pbr/grass_diff.jpg', grassMap, true);
  const grassNormalFallback = terrainNormalMap.clone();
  grassNormalFallback.repeat.copy(grassMap.repeat);
  grassNormalFallback.wrapS = grassMap.wrapS;
  grassNormalFallback.wrapT = grassMap.wrapT;
  grassNormalFallback.needsUpdate = true;
  const scannedGrassNormalMap = loadSurfaceTexture('/textures/track-pbr/grass_nor.jpg', grassNormalFallback, false, !profile.isMobilePhone);
  const scannedGrassRoughnessMap = loadSurfaceTexture('/textures/track-pbr/grass_rough.jpg', grassRoughnessMap, false, !profile.isMobilePhone);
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
    asphaltAoMap,
    curbMap,
    curbNormalMap,
    curbRoughnessMap,
    concreteMap: scannedConcreteMap,
    concreteNormalMap: scannedConcreteNormalMap,
    concreteRoughnessMap: scannedConcreteRoughnessMap,
    barrierMap,
    barrierNormalMap,
    tecproMap,
    tecproNormalMap,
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
    carbonNormalMap,
    carbonRoughnessMap,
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
