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

  // 1. Asphalt Albedo Map (multi-tone granite aggregate + rubber racing line + white track limits)
  const aSize = compact ? 256 : 512;
  const aScale = aSize / 512;
  const asphaltCanvas = document.createElement('canvas');
  asphaltCanvas.width = aSize;
  asphaltCanvas.height = aSize;
  const actx = asphaltCanvas.getContext('2d')!;
  actx.fillStyle = '#2d3035';
  actx.fillRect(0, 0, aSize, aSize);

  const lineGrad = actx.createLinearGradient(0, 0, aSize, 0);
  lineGrad.addColorStop(0, 'rgba(18, 20, 24, 0.25)');
  lineGrad.addColorStop(0.18, 'rgba(26, 29, 34, 0.03)');
  lineGrad.addColorStop(0.5, 'rgba(12, 13, 16, 0.36)');
  lineGrad.addColorStop(0.82, 'rgba(26, 29, 34, 0.03)');
  lineGrad.addColorStop(1, 'rgba(18, 20, 24, 0.25)');
  actx.fillStyle = lineGrad;
  actx.fillRect(0, 0, aSize, aSize);

  const aImg = actx.getImageData(0, 0, aSize, aSize);
  const aData = aImg.data;
  const stoneCount = compact ? 9500 : 34000;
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
    splatPixelLut(aData, aSize, aSize, x, y, r, g, b, 72);
    if (!compact && (i & 3) === 0) {
      splatPixelLut(aData, aSize, aSize, x + 1, y, r, g, b, 61);
    }
  }
  const marbleCount = compact ? 220 : 700;
  for (let i = 0; i < marbleCount; i++) {
    const f1 = NOISE_FLOAT_LUT[(i * 97) & LUT_MASK];
    const f2 = NOISE_FLOAT_LUT[(i * 251 + 13) & LUT_MASK];
    const edge = ((i & 1) === 0 ? 22 + f1 * 52 : 438 + f1 * 52) * aScale;
    const my = f2 * aSize;
    for (let dy = 0; dy < 3; dy++) {
      splatPixelLut(aData, aSize, aSize, edge, my + dy, 10, 11, 13, 77);
    }
  }
  actx.putImageData(aImg, 0, 0);

  // Crisp FIA-style white track-limit lines
  actx.fillStyle = '#f8fafc';
  const linePad = Math.max(4, Math.round(8 * aScale));
  const lineW = Math.max(5, Math.round(11 * aScale));
  actx.fillRect(linePad, 0, lineW, aSize);
  actx.fillRect(aSize - linePad - lineW, 0, lineW, aSize);
  const asphaltMap = register(new THREE.CanvasTexture(asphaltCanvas), true, 1, 1);

  // 1b. Asphalt Normal Map via pre-computed 2D Sobel Normal LUT (zero per-pixel square roots)
  const nSize = compact ? 128 : 256;
  const normCanvas = document.createElement('canvas');
  normCanvas.width = nSize;
  normCanvas.height = nSize;
  const nctx = normCanvas.getContext('2d')!;
  const nImg = nctx.createImageData(nSize, nSize);
  const nMask = nSize - 1;
  for (let y = 0; y < nSize; y++) {
    const yU = ((y - 1) & nMask) * 31;
    const yD = ((y + 1) & nMask) * 31;
    const yRow = y * 31;
    const dstRow = y * nSize;
    for (let x = 0; x < nSize; x++) {
      const hL = NOISE_BYTE_LUT[(yRow + ((x - 1) & nMask) * 7) & LUT_MASK];
      const hR = NOISE_BYTE_LUT[(yRow + ((x + 1) & nMask) * 7) & LUT_MASK];
      const hU = NOISE_BYTE_LUT[(yU + x * 7) & LUT_MASK];
      const hD = NOISE_BYTE_LUT[(yD + x * 7) & LUT_MASK];
      const ix = ((hL - hR) >> 3) + SOBEL_HALF;
      const iy = ((hU - hD) >> 3) + SOBEL_HALF;
      const lutOff = (iy * SOBEL_BINS + ix) * 3;
      const idx = (dstRow + x) * 4;
      nImg.data[idx] = SOBEL_NORMAL_LUT[lutOff];
      nImg.data[idx + 1] = SOBEL_NORMAL_LUT[lutOff + 1];
      nImg.data[idx + 2] = SOBEL_NORMAL_LUT[lutOff + 2];
      nImg.data[idx + 3] = 255;
    }
  }
  nctx.putImageData(nImg, 0, 0);
  const asphaltNormalMap = register(new THREE.CanvasTexture(normCanvas), false, 1, 1);

  // 1c. Asphalt Roughness Map (LUT-driven linear)
  const rSize = compact ? 128 : 256;
  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = rSize;
  roughCanvas.height = rSize;
  const rctx = roughCanvas.getContext('2d')!;
  rctx.fillStyle = '#c4c4c4';
  rctx.fillRect(0, 0, rSize, rSize);
  const rGrad = rctx.createLinearGradient(0, 0, rSize, 0);
  rGrad.addColorStop(0, 'rgba(220,220,220,0.2)');
  rGrad.addColorStop(0.5, 'rgba(135,135,135,0.45)');
  rGrad.addColorStop(1, 'rgba(220,220,220,0.2)');
  rctx.fillStyle = rGrad;
  rctx.fillRect(0, 0, rSize, rSize);
  const rImg = rctx.getImageData(0, 0, rSize, rSize);
  const rData = rImg.data;
  const rCount = compact ? 1800 : 6500;
  for (let i = 0; i < rCount; i++) {
    const v = 148 + ((NOISE_BYTE_LUT[(i * 59) & LUT_MASK] * 82) >> 8);
    const rx = (NOISE_FLOAT_LUT[(i * 113) & LUT_MASK] * rSize) | 0;
    const ry = (NOISE_FLOAT_LUT[(i * 229) & LUT_MASK] * rSize) | 0;
    splatPixelLut(rData, rSize, rSize, rx, ry, v, v, v, 218);
    splatPixelLut(rData, rSize, rSize, rx + 1, ry, v, v, v, 179);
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

  // 4. Natural Organic Circuit Grass & Turf Texture (multi-tone patchy meadow)
  const gSize = compact ? 256 : 512;
  const gScale = gSize / 512;
  const grassCanvas = document.createElement('canvas');
  grassCanvas.width = gSize;
  grassCanvas.height = gSize;
  const gctx = grassCanvas.getContext('2d')!;
  gctx.fillStyle = '#9aa984';
  gctx.fillRect(0, 0, gSize, gSize);
  const patchCount = compact ? 120 : 280;
  for (let i = 0; i < patchCount; i++) {
    const px = lutNext() * gSize;
    const py = lutNext() * gSize;
    const rad = (10 + lutNext() * 38) * gScale;
    const mode = i % 3;
    gctx.fillStyle =
      mode === 0
        ? 'rgba(214, 224, 186, 0.16)'
        : mode === 1
          ? 'rgba(78, 96, 62, 0.16)'
          : 'rgba(132, 118, 86, 0.12)';
    gctx.beginPath();
    gctx.arc(px, py, rad, 0, Math.PI * 2);
    gctx.fill();
  }
  const gImg = gctx.getImageData(0, 0, gSize, gSize);
  const gData = gImg.data;
  const grassSpecks = compact ? 5500 : 19000;
  for (let i = 0; i < grassSpecks; i++) {
    const gx = NOISE_FLOAT_LUT[(i * 61) & LUT_MASK] * gSize;
    const gy = NOISE_FLOAT_LUT[(i * 181 + 11) & LUT_MASK] * gSize;
    if ((i & 3) === 0) {
      splatPixelLut(gData, gSize, gSize, gx, gy, 62, 78, 52, 60);
    } else if ((i & 3) === 1) {
      splatPixelLut(gData, gSize, gSize, gx, gy, 148, 134, 96, 42);
    } else {
      splatPixelLut(gData, gSize, gSize, gx, gy, 224, 232, 208, 44);
    }
  }
  gctx.putImageData(gImg, 0, 0);
  const grassMap = register(new THREE.CanvasTexture(grassCanvas), true, 140, 140);

  // 4a-desert. Wind-rippled desert sand & limestone grain texture (SAND_TONE_LUT)
  const sandCanvas = document.createElement('canvas');
  sandCanvas.width = gSize;
  sandCanvas.height = gSize;
  const sctx = sandCanvas.getContext('2d')!;
  sctx.fillStyle = '#d4c19c';
  sctx.fillRect(0, 0, gSize, gSize);
  for (let y = 0; y < gSize; y += Math.max(8, Math.round(16 * gScale))) {
    sctx.fillStyle = 'rgba(165, 138, 96, 0.14)';
    sctx.fillRect(0, y, gSize, Math.max(3, Math.round(6 * gScale)));
  }
  const sImg = sctx.getImageData(0, 0, gSize, gSize);
  const sData = sImg.data;
  const sandSpecks = compact ? 4500 : 15000;
  for (let i = 0; i < sandSpecks; i++) {
    const toneIdx = (NOISE_BYTE_LUT[(i * 331) & LUT_MASK] >> 2) * 3;
    splatPixelLut(
      sData,
      gSize,
      gSize,
      NOISE_FLOAT_LUT[(i * 83) & LUT_MASK] * gSize,
      NOISE_FLOAT_LUT[(i * 211) & LUT_MASK] * gSize,
      SAND_TONE_LUT[toneIdx],
      SAND_TONE_LUT[toneIdx + 1],
      SAND_TONE_LUT[toneIdx + 2],
      64
    );
  }
  sctx.putImageData(sImg, 0, 0);
  const sandMap = register(new THREE.CanvasTexture(sandCanvas), true, 140, 140);

  // 4b. Coarse Gravel Trap Texture with Deep Raked Ridges & Tire Grooves
  const grSize = compact ? 128 : 256;
  const grScale = grSize / 256;
  const gravCanvas = document.createElement('canvas');
  gravCanvas.width = grSize;
  gravCanvas.height = grSize;
  const grctx = gravCanvas.getContext('2d')!;
  grctx.fillStyle = '#b4a58f';
  grctx.fillRect(0, 0, grSize, grSize);
  // Raked gravel trap furrow ridges (highlight + shadow ribs)
  const rakeStep = Math.max(6, Math.round(12 * grScale));
  for (let y = 0; y < grSize; y += rakeStep) {
    grctx.fillStyle = 'rgba(64, 54, 42, 0.22)';
    grctx.fillRect(0, y, grSize, Math.max(2, Math.round(4 * grScale)));
    grctx.fillStyle = 'rgba(235, 224, 205, 0.16)';
    grctx.fillRect(0, y + Math.max(2, Math.round(4 * grScale)), grSize, Math.max(1, Math.round(2 * grScale)));
  }
  // Raked tire drag grooves curving into the gravel bed
  grctx.strokeStyle = 'rgba(46, 39, 31, 0.42)';
  grctx.lineWidth = Math.max(2, Math.round(5 * grScale));
  for (const offset of [0, 14 * grScale, 82 * grScale, 96 * grScale]) {
    grctx.beginPath();
    grctx.moveTo(0, (34 + offset) * grScale * (256 / grSize));
    grctx.bezierCurveTo(
      grSize * 0.35,
      (52 + offset) * grScale * (256 / grSize),
      grSize * 0.65,
      (78 + offset) * grScale * (256 / grSize),
      grSize,
      (94 + offset) * grScale * (256 / grSize)
    );
    grctx.stroke();
  }
  const grImg = grctx.getImageData(0, 0, grSize, grSize);
  const grData = grImg.data;
  const grCount = compact ? 3200 : 12000;
  for (let i = 0; i < grCount; i++) {
    const toneIdx = (NOISE_BYTE_LUT[(i * 277) & LUT_MASK] >> 2) * 3;
    const gx = NOISE_FLOAT_LUT[(i * 53) & LUT_MASK] * grSize;
    const gy = NOISE_FLOAT_LUT[(i * 149) & LUT_MASK] * grSize;
    splatPixelLut(
      grData,
      grSize,
      grSize,
      gx,
      gy,
      GRAVEL_TONE_LUT[toneIdx],
      GRAVEL_TONE_LUT[toneIdx + 1],
      GRAVEL_TONE_LUT[toneIdx + 2],
      225
    );
    if (!compact && (i & 3) === 0) {
      splatPixelLut(
        grData,
        grSize,
        grSize,
        gx + 1,
        gy + 1,
        GRAVEL_TONE_LUT[toneIdx] * 0.85,
        GRAVEL_TONE_LUT[toneIdx + 1] * 0.85,
        GRAVEL_TONE_LUT[toneIdx + 2] * 0.85,
        180
      );
    }
  }
  grctx.putImageData(grImg, 0, 0);
  const gravelMap = register(new THREE.CanvasTexture(gravCanvas), true, 1, 1);

  // 4c. Dark Asphalt Runoff + Weathered Dirt/Rubber Kerb Edge + Natural Verge Transition
  const vergeCanvas = document.createElement('canvas');
  vergeCanvas.width = grSize;
  vergeCanvas.height = grSize;
  const vctx = vergeCanvas.getContext('2d')!;
  const vScale = grSize / 256;
  // Outer turf edge (patchy olive-green & earth)
  vctx.fillStyle = '#4e633b';
  vctx.fillRect(0, 0, grSize, grSize);
  // Dirt/rubber wear border strip
  const dirtStart = Math.round(92 * vScale);
  const dirtW = Math.round(48 * vScale);
  const dirtGrad = vctx.createLinearGradient(dirtStart, 0, dirtStart + dirtW, 0);
  dirtGrad.addColorStop(0, '#3a342c');
  dirtGrad.addColorStop(0.5, '#594e3f');
  dirtGrad.addColorStop(1, 'rgba(78, 99, 59, 0.0)');
  vctx.fillStyle = dirtGrad;
  vctx.fillRect(dirtStart, 0, dirtW, grSize);
  // Dark weathered asphalt runoff shoulder
  const asphaltStripW = Math.round(94 * vScale);
  vctx.fillStyle = '#252930';
  vctx.fillRect(0, 0, asphaltStripW, grSize);
  // Rubber wear & scuffing near track edge
  vctx.fillStyle = 'rgba(12, 14, 17, 0.35)';
  vctx.fillRect(0, 0, Math.round(24 * vScale), grSize);
  // Subtle drainage/expansion seams on tarmac shoulder
  vctx.fillStyle = 'rgba(255, 255, 255, 0.08)';
  vctx.fillRect(asphaltStripW - Math.round(6 * vScale), 0, Math.max(2, Math.round(4 * vScale)), grSize);
  for (let y = 0; y < grSize; y += Math.round(32 * vScale)) {
    vctx.fillStyle = 'rgba(18, 20, 24, 0.25)';
    vctx.fillRect(0, y, asphaltStripW, Math.max(1, Math.round(2 * vScale)));
  }
  const vImg = vctx.getImageData(0, 0, grSize, grSize);
  const vData = vImg.data;
  const vCount = compact ? 1500 : 5000;
  for (let i = 0; i < vCount; i++) {
    const shade = (i & 1) === 0 ? 30 : 210;
    splatPixelLut(
      vData,
      grSize,
      grSize,
      NOISE_FLOAT_LUT[(i * 67) & LUT_MASK] * grSize,
      NOISE_FLOAT_LUT[(i * 179) & LUT_MASK] * grSize,
      shade,
      shade,
      shade,
      20
    );
  }
  vctx.putImageData(vImg, 0, 0);
  const vergeMap = register(new THREE.CanvasTexture(vergeCanvas), true, 1, 1);

  // 4c-rock. Geological Stratified Cliff Face Texture (for steep terrain slopes & cuttings)
  const rkSize = compact ? 128 : 256;
  const rkScale = rkSize / 256;
  const rockCanvas = document.createElement('canvas');
  rockCanvas.width = rkSize;
  rockCanvas.height = rkSize;
  const rkctx = rockCanvas.getContext('2d')!;
  rkctx.fillStyle = '#6c6862';
  rkctx.fillRect(0, 0, rkSize, rkSize);
  // Sedimentary horizontal/tilted strata bands
  for (let y = 0; y < rkSize; y += Math.max(4, Math.round(9 * rkScale))) {
    const tone = 82 + ((NOISE_BYTE_LUT[(y * 43) & LUT_MASK] * 48) >> 8);
    rkctx.fillStyle = `rgba(${tone + 6}, ${tone}, ${tone - 8}, 0.45)`;
    rkctx.fillRect(0, y, rkSize, Math.max(3, Math.round((4 + (y % 5)) * rkScale)));
  }
  // Vertical geological fractures & crevice shadows
  rkctx.strokeStyle = 'rgba(26, 24, 22, 0.46)';
  rkctx.lineWidth = Math.max(1, Math.round(2 * rkScale));
  for (let f = 0; f < 16; f++) {
    let fx = NOISE_FLOAT_LUT[(f * 97) & LUT_MASK] * rkSize;
    rkctx.beginPath();
    rkctx.moveTo(fx, 0);
    for (let seg = 1; seg <= 6; seg++) {
      fx += (NOISE_FLOAT_LUT[(f * 31 + seg * 19) & LUT_MASK] - 0.5) * 18 * rkScale;
      rkctx.lineTo(fx, (seg / 6) * rkSize);
    }
    rkctx.stroke();
  }
  const rkImg = rkctx.getImageData(0, 0, rkSize, rkSize);
  const rkData = rkImg.data;
  const rkSpecks = compact ? 2200 : 7500;
  for (let i = 0; i < rkSpecks; i++) {
    const shade = 52 + ((NOISE_BYTE_LUT[(i * 193) & LUT_MASK] * 110) >> 8);
    splatPixelLut(
      rkData,
      rkSize,
      rkSize,
      NOISE_FLOAT_LUT[(i * 79) & LUT_MASK] * rkSize,
      NOISE_FLOAT_LUT[(i * 223) & LUT_MASK] * rkSize,
      shade + 4,
      shade,
      shade - 6,
      115
    );
  }
  rkctx.putImageData(rkImg, 0, 0);
  const rockCliffMap = register(new THREE.CanvasTexture(rockCanvas), true, 1, 1);

  // 4c-dirt. Patchy Dirt, Trampled Earth & Rubber Wear Texture (kerb & runoff transition)
  const dtCanvas = document.createElement('canvas');
  dtCanvas.width = rkSize;
  dtCanvas.height = rkSize;
  const dtctx = dtCanvas.getContext('2d')!;
  dtctx.fillStyle = '#5f5343';
  dtctx.fillRect(0, 0, rkSize, rkSize);
  for (let i = 0; i < (compact ? 45 : 110); i++) {
    const px = lutNext() * rkSize;
    const py = lutNext() * rkSize;
    const rad = (8 + lutNext() * 24) * rkScale;
    dtctx.fillStyle =
      i % 3 === 0
        ? 'rgba(42, 38, 34, 0.25)'
        : i % 3 === 1
          ? 'rgba(116, 102, 78, 0.22)'
          : 'rgba(72, 86, 54, 0.2)';
    dtctx.beginPath();
    dtctx.arc(px, py, rad, 0, Math.PI * 2);
    dtctx.fill();
  }
  const dtImg = dtctx.getImageData(0, 0, rkSize, rkSize);
  const dtData = dtImg.data;
  const dtSpecks = compact ? 1800 : 6200;
  for (let i = 0; i < dtSpecks; i++) {
    const toneIdx = (NOISE_BYTE_LUT[(i * 167) & LUT_MASK] >> 2) * 3;
    splatPixelLut(
      dtData,
      rkSize,
      rkSize,
      NOISE_FLOAT_LUT[(i * 41) & LUT_MASK] * rkSize,
      NOISE_FLOAT_LUT[(i * 137) & LUT_MASK] * rkSize,
      GRAVEL_TONE_LUT[toneIdx] * 0.72,
      GRAVEL_TONE_LUT[toneIdx + 1] * 0.68,
      GRAVEL_TONE_LUT[toneIdx + 2] * 0.62,
      96
    );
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
