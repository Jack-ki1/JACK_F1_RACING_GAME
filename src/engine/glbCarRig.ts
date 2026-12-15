import * as THREE from 'three';
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import type { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { GLTF, GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { getCarEraSpec } from '../data/cars';
import { getCarSpec } from '../domain/carCatalog';
import {
  applyGpuTireDeformation,
  CAR_ASSET_CONTRACT,
  CAR_LOD_THRESHOLDS,
  computeBrakeGlowIntensity,
  computeTireContactPatchParams,
  TireDeformUniforms,
} from '../rendering/CarAssetContract';
import { getCarRigConfig } from '../rendering/CarAssetValidator';
import { CarEraId, LiveryOption, TireCompound } from '../types/racing';
import { getDeviceProfile, getRecommendedAnisotropy } from './deviceProfile';
import { F1CarRig } from './f1CarBuilder';
import { ProceduralTexturePack } from './proceduralTextures';

export type CarGlbLodLevel = 'lod0' | 'lod1' | 'lod2';

interface CarLodManifest {
  lod0?: string | null;
  lod1?: string | null;
  lod2?: string | null;
  fallback?: string | null;
}

const CAR_GLB_URLS: Partial<Record<CarEraId, string>> = {
  '2026': '/models/car_model.glb',
  ferrari: '/models/ferrari_f40.glb',
  porsche: '/models/porsche_911.glb',
  mclaren: '/models/lamborghini_countach.glb',
  fiat: '/models/fiat_punto.glb',
  bmw: '/models/bmw_m3_e30.glb',
};

export function hasGlbAssetForEra(eraId: CarEraId): boolean {
  return Boolean(CAR_GLB_URLS[eraId]);
}

const cachedGlbPromises = new Map<string, Promise<GLTF>>();
const tintedPaintCache = new Map<string, THREE.CanvasTexture>();
const tintedSidewallCache = new Map<TireCompound, THREE.CanvasTexture>();
const customDecalCache = new Map<string, THREE.CanvasTexture>();
const customNumberCache = new Map<string, THREE.CanvasTexture>();

let sharedKtx2Loader: KTX2Loader | null = null;
let sharedDracoLoader: DRACOLoader | null = null;
let cachedManifestPromise: Promise<CarLodManifest | null> | null = null;

/**
 * Registers WebGLRenderer capability support for KTX2 Basis UASTC/ETC1S texture transcoding.
 */
export function registerGlbRenderer(renderer: THREE.WebGLRenderer): void {
  try {
    if (!sharedKtx2Loader) {
      sharedKtx2Loader = new KTX2Loader();
      sharedKtx2Loader.setTranscoderPath('/basis/');
    }
    sharedKtx2Loader.detectSupport(renderer);
  } catch {
    // Graceful fallback if WebGL context does not expose compressed texture extensions
  }
}

async function getLazyDracoLoader(): Promise<DRACOLoader> {
  if (!sharedDracoLoader) {
    const { DRACOLoader: DracoCtor } = await import('three/addons/loaders/DRACOLoader.js');
    sharedDracoLoader = new DracoCtor();
    sharedDracoLoader.setDecoderPath('/draco/gltf/');
  }
  return sharedDracoLoader;
}

/**
 * Inspects a binary GLB buffer's JSON chunk without network decoding to determine
 * whether KHR_draco_mesh_compression is actually used before instantiating DRACOLoader.
 */
export function glbBufferUsesDraco(buffer: ArrayBuffer): boolean {
  if (buffer.byteLength < 20) return false;
  const view = new DataView(buffer);
  // GLB magic 'glTF' (0x46546c67) and JSON chunk type 'JSON' (0x4e4f534a)
  if (view.getUint32(0, true) !== 0x46546c67) return false;
  const jsonChunkLen = view.getUint32(12, true);
  const jsonChunkType = view.getUint32(16, true);
  if (jsonChunkType !== 0x4e4f534a || 20 + jsonChunkLen > buffer.byteLength) return false;
  try {
    const jsonBytes = new Uint8Array(buffer, 20, jsonChunkLen);
    const jsonStr = new TextDecoder().decode(jsonBytes);
    const parsed = JSON.parse(jsonStr) as {
      extensionsUsed?: string[];
      extensionsRequired?: string[];
    };
    const hasExtension = (list?: string[]) =>
      Array.isArray(list) && list.includes('KHR_draco_mesh_compression');
    return hasExtension(parsed.extensionsUsed) || hasExtension(parsed.extensionsRequired);
  } catch {
    return false;
  }
}

async function fetchLodManifest(): Promise<CarLodManifest | null> {
  if (cachedManifestPromise) return cachedManifestPromise;
  cachedManifestPromise = (async () => {
    if (typeof fetch !== 'function') return null;
    try {
      const res = await fetch('/models/manifest.json', { cache: 'force-cache' });
      if (!res.ok) return null;
      return (await res.json()) as CarLodManifest;
    } catch {
      return null;
    }
  })();
  return cachedManifestPromise;
}

function wantsOwnIpCar(): boolean {
  return (
    typeof window !== 'undefined' &&
    new URLSearchParams(window.location.search).get('ownCar') === '1'
  );
}

async function resolveGlbCandidateUrls(eraId: CarEraId, lodLevel: CarGlbLodLevel): Promise<string[]> {
  const shippedUrl = CAR_GLB_URLS[eraId];
  if (!shippedUrl) return [];
  // The player chassis is the shipped mesh. The generated own-IP shells are a
  // debug override only (`?ownCar=1`) and are never a silent fallback.
  if (eraId === '2026' && wantsOwnIpCar()) {
    return [`/models/car_own_ip_${lodLevel}.glb`];
  }
  return [shippedUrl];
}

const cachedGlbByUrl = new Map<string, Promise<GLTF>>();

async function loadGlbFromUrl(url: string): Promise<GLTF> {
  const cached = cachedGlbByUrl.get(url);
  if (cached) return cached;
  const pending = loadGlbFromUrlUncached(url);
  cachedGlbByUrl.set(url, pending);
  try {
    return await pending;
  } catch (err) {
    cachedGlbByUrl.delete(url);
    throw err;
  }
}

async function loadGlbFromUrlUncached(url: string): Promise<GLTF> {
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} loading GLB "${url}"`);
  }
  const buffer = await res.arrayBuffer();
  const loader = new GLTFLoader();

  if (glbBufferUsesDraco(buffer)) {
    loader.setDRACOLoader(await getLazyDracoLoader());
  }
  if (sharedKtx2Loader) {
    loader.setKTX2Loader(sharedKtx2Loader);
  }
  try {
    loader.setMeshoptDecoder(MeshoptDecoder);
  } catch {
    // Optional meshopt decoder setup fallback
  }

  return loader.parseAsync(buffer, '/models/');
}

export function preloadCarGlb(eraId: CarEraId = '2026', lodLevel: CarGlbLodLevel = 'lod0'): Promise<GLTF> {
  const fallbackUrl = CAR_GLB_URLS[eraId];
  if (!fallbackUrl) {
    return Promise.reject(new Error(`No GLB asset bundled for era "${eraId}"`));
  }

  const cacheKey = `${eraId}:${lodLevel}`;
  const existing = cachedGlbPromises.get(cacheKey);
  if (existing) return existing;

  const promise = (async () => {
    const candidates = await resolveGlbCandidateUrls(eraId, lodLevel);
    let lastErr: unknown = new Error(`No candidate URL for "${cacheKey}"`);
    for (const url of candidates) {
      try {
        return await loadGlbFromUrl(url);
      } catch (err) {
        lastErr = err;
      }
    }
    throw lastErr;
  })();

  cachedGlbPromises.set(cacheKey, promise);
  return promise;
}

function getImageSourceFromTexture(tex: THREE.Texture | null | undefined): CanvasImageSource | null {
  if (!tex || !tex.image) return null;
  const img = tex.image as { width?: number; height?: number };
  if (!img.width || !img.height) return null;
  return tex.image as CanvasImageSource;
}

function getOrCreateTintedPaintTexture(
  eraId: CarEraId,
  originalTex: THREE.Texture | null,
  livery: LiveryOption
): THREE.Texture | null {
  if (!originalTex) return null;

  const cacheKey = `${eraId}:${livery.id}:${livery.primary}:${livery.secondary}:${livery.accent}`;
  const existing = tintedPaintCache.get(cacheKey);
  if (existing) return existing;

  const srcImg = getImageSourceFromTexture(originalTex);
  if (!srcImg) return originalTex;

  const profile = getDeviceProfile();
  const size = profile.isMobileOrTablet ? 256 : 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return originalTex;

  ctx.drawImage(srcImg, 0, 0, size, size);
  const imgData = ctx.getImageData(0, 0, size, size);
  const d = imgData.data;

  const primaryCol = new THREE.Color(livery.primary);
  const secondaryCol = new THREE.Color(livery.secondary);
  const accentCol = new THREE.Color(livery.accent);

  // If primary and secondary are both near-black (e.g. Studio Carbon Gold), lift the geometric
  // secondary panels to a metallic gunmetal-graphite so aero cuts read unmistakably.
  const priLum = primaryCol.r * 0.299 + primaryCol.g * 0.587 + primaryCol.b * 0.114;
  const secLum = secondaryCol.r * 0.299 + secondaryCol.g * 0.587 + secondaryCol.b * 0.114;
  const panelCol = secondaryCol.clone();
  if (eraId === '2026' && priLum < 0.08 && secLum < 0.08) {
    panelCol.setHex(0x343c4a).lerp(accentCol, 0.14);
  } else if (eraId === '2026' && Math.abs(priLum - secLum) < 0.08) {
    panelCol.lerp(new THREE.Color(priLum < 0.25 ? 0x64748b : 0x1e293b), 0.45);
  }

  const lumBuf = new Uint8Array(size * size);
  for (let p = 0, i = 0; i < d.length; i += 4, p++) {
    lumBuf[p] = (77 * d[i] + 150 * d[i + 1] + 29 * d[i + 2]) >> 8;
  }

  const pr = primaryCol.r * 255;
  const pg = primaryCol.g * 255;
  const pb = primaryCol.b * 255;
  const sr = panelCol.r * 255;
  const sg = panelCol.g * 255;
  const sb = panelCol.b * 255;
  const ar = accentCol.r * 255;
  const ag = accentCol.g * 255;
  const ab = accentCol.b * 255;

  for (let y = 0; y < size; y++) {
    const yUp = Math.max(0, y - 1);
    const yDn = Math.min(size - 1, y + 1);
    for (let x = 0; x < size; x++) {
      const p = y * size + x;
      const lum = lumBuf[p];
      const idx = p * 4;

      if (eraId === '2026') {
        const xL = Math.max(0, x - 1);
        const xR = Math.min(size - 1, x + 1);
        const l0 = lum >= 34 ? 1 : 0;
        const lL = lumBuf[y * size + xL] >= 34 ? 1 : 0;
        const lR = lumBuf[y * size + xR] >= 34 ? 1 : 0;
        const lU = lumBuf[yUp * size + x] >= 34 ? 1 : 0;
        const lD = lumBuf[yDn * size + x] >= 34 ? 1 : 0;
        const isBorder = l0 !== lL || l0 !== lR || l0 !== lU || l0 !== lD;

        const creaseMask = lum < 12 ? lum / 12 : 1.0;
        if (isBorder) {
          d[idx] = Math.min(255, (ar * 0.96 * creaseMask + 0.5) | 0);
          d[idx + 1] = Math.min(255, (ag * 0.96 * creaseMask + 0.5) | 0);
          d[idx + 2] = Math.min(255, (ab * 0.96 * creaseMask + 0.5) | 0);
        } else if (lum >= 34) {
          const panelShade = Math.min(1.16, 0.88 + (lum / 255) * 0.72) * creaseMask;
          d[idx] = Math.min(255, (sr * panelShade + 0.5) | 0);
          d[idx + 1] = Math.min(255, (sg * panelShade + 0.5) | 0);
          d[idx + 2] = Math.min(255, (sb * panelShade + 0.5) | 0);
        } else {
          const baseShade = Math.min(1.1, 0.85 + (lum / 255) * 0.95) * creaseMask;
          d[idx] = Math.min(255, (pr * baseShade + 0.5) | 0);
          d[idx + 1] = Math.min(255, (pg * baseShade + 0.5) | 0);
          d[idx + 2] = Math.min(255, (pb * baseShade + 0.5) | 0);
        }
      } else {
        const lumF = lum / 255;
        const shadeFactor = Math.min(1.12, 0.42 + lumF * 1.32);
        const creaseMask = lumF < 0.045 ? lumF / 0.045 : 1.0;
        const mul = shadeFactor * creaseMask;
        d[idx] = Math.min(255, (pr * mul + 0.5) | 0);
        d[idx + 1] = Math.min(255, (pg * mul + 0.5) | 0);
        d[idx + 2] = Math.min(255, (pb * mul + 0.5) | 0);
      }
    }
  }

  ctx.putImageData(imgData, 0, 0);
  const outTex = new THREE.CanvasTexture(canvas);
  outTex.colorSpace = THREE.SRGBColorSpace;
  outTex.flipY = originalTex.flipY;
  outTex.wrapS = originalTex.wrapS;
  outTex.wrapT = originalTex.wrapT;
  outTex.anisotropy = getRecommendedAnisotropy(originalTex.anisotropy || 8, profile);
  outTex.needsUpdate = true;

  tintedPaintCache.set(cacheKey, outTex);
  return outTex;
}

function getOrCreateCustomDecalTexture(
  originalTex: THREE.Texture | null,
  livery: LiveryOption
): THREE.Texture | null {
  if (!originalTex) return null;
  const priCol = new THREE.Color(livery.primary);
  const isLightBody = priCol.r * 0.299 + priCol.g * 0.587 + priCol.b * 0.114 > 0.52;
  const cacheKey = `${livery.id}:${isLightBody ? 'L' : 'D'}:${livery.accent}`;
  const existing = customDecalCache.get(cacheKey);
  if (existing) return existing;

  const size = getDeviceProfile().isMobileOrTablet ? 512 : 1024;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.clearRect(0, 0, size, size);
  const inkMain = isLightBody ? '#0f172a' : '#f8fafc';
  const inkAccent = livery.accent;

  const drawSlotText = (
    cxNorm: number,
    cyNorm: number,
    wNorm: number,
    hNorm: number,
    label: string,
    color: string,
    rotateRad = 0,
    subBg?: string
  ) => {
    const cx = cxNorm * size;
    const cy = cyNorm * size;
    const bw = wNorm * size;
    const bh = hNorm * size;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(rotateRad);
    if (subBg) {
      ctx.fillStyle = subBg;
      ctx.fillRect(-bw * 0.48, -bh * 0.42, bw * 0.96, bh * 0.84);
    }
    ctx.fillStyle = color;
    ctx.font = `900 ${Math.max(12, Math.round(bh * 0.62))}px "Plus Jakarta Sans", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, 0, 0, bw * 0.92);
    ctx.restore();
  };

  // Sidepod main longitudinal sponsor island (vertical strip x 0.03..0.18, y 0.34..0.88 — top points +X)
  drawSlotText(0.105, 0.61, 0.50, 0.11, 'VELOCE AERO', inkMain, Math.PI * 0.5);
  // Lower aero beam / floor edge sponsor (upside-down UV island x 0.25..0.75, y 0.64..0.72)
  drawSlotText(0.50, 0.68, 0.44, 0.075, 'KINETIC EV', inkMain, Math.PI);
  // Rear wing / engine cowl hero wordmark (upside-down UV island x 0.30..0.80, y 0.80..0.93)
  drawSlotText(0.55, 0.865, 0.44, 0.10, 'JR-26 WORKS', inkAccent, Math.PI);
  // Mid aero winglet island (upside-down x 0.27..0.68, y 0.50..0.58)
  drawSlotText(0.47, 0.54, 0.36, 0.068, 'APEX OIL', inkMain, Math.PI);
  // Nose upper badges
  drawSlotText(0.37, 0.19, 0.16, 0.048, 'PRISMA', inkMain, 0);
  drawSlotText(0.70, 0.42, 0.13, 0.04, 'PRISMA', inkAccent, Math.PI);
  drawSlotText(0.41, 0.39, 0.22, 0.055, 'CHRONO', inkMain, 0);
  drawSlotText(0.92, 0.10, 0.15, 0.055, 'SOLARIS', inkMain, -Math.PI * 0.5);
  drawSlotText(0.96, 0.46, 0.28, 0.045, 'TELEMETRY', inkMain, -Math.PI * 0.5);
  drawSlotText(0.435, 0.30, 0.065, 0.045, 'JR26', '#f8fafc', Math.PI, '#dc2626');
  // Cockpit Halo high-voltage safety triangle
  ctx.save();
  ctx.translate(0.815 * size, 0.075 * size);
  ctx.fillStyle = '#facc15';
  ctx.beginPath();
  ctx.moveTo(0, -0.022 * size);
  ctx.lineTo(0.02 * size, 0.016 * size);
  ctx.lineTo(-0.02 * size, 0.016 * size);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  const outTex = new THREE.CanvasTexture(canvas);
  outTex.colorSpace = THREE.SRGBColorSpace;
  outTex.flipY = originalTex.flipY;
  outTex.wrapS = originalTex.wrapS;
  outTex.wrapT = originalTex.wrapT;
  outTex.anisotropy = getRecommendedAnisotropy(originalTex.anisotropy || 8);
  outTex.needsUpdate = true;

  customDecalCache.set(cacheKey, outTex);
  return outTex;
}

function getOrCreateCustomNumberTexture(
  originalTex: THREE.Texture | null,
  carNumber: string,
  livery: LiveryOption
): THREE.Texture | null {
  if (!originalTex) return null;
  const priCol = new THREE.Color(livery.primary);
  const isLightBody = priCol.r * 0.299 + priCol.g * 0.587 + priCol.b * 0.114 > 0.52;
  const cacheKey = `${carNumber}:${livery.id}:${isLightBody ? 'L' : 'D'}:${livery.accent}`;
  const existing = customNumberCache.get(cacheKey);
  if (existing) return existing;

  const size = getDeviceProfile().isMobileOrTablet ? 256 : 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.clearRect(0, 0, size, size);
  const fg = isLightBody ? '#0f172a' : '#f8fafc';

  // Top-left team badge (x 0.04..0.45, y 0.08..0.21)
  ctx.fillStyle = '#0b1120';
  ctx.fillRect(size * 0.05, size * 0.09, size * 0.39, size * 0.11);
  ctx.strokeStyle = livery.accent;
  ctx.lineWidth = Math.max(2, size * 0.01);
  ctx.strokeRect(size * 0.05, size * 0.09, size * 0.39, size * 0.11);
  ctx.fillStyle = '#f8fafc';
  ctx.font = `900 ${Math.round(size * 0.065)}px "Plus Jakarta Sans", sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(`JR-26  #${carNumber}`, size * 0.245, size * 0.145);

  // Top-right driver series tag (x 0.54..0.95, y 0.10..0.19)
  ctx.fillStyle = livery.accent;
  ctx.fillRect(size * 0.55, size * 0.11, size * 0.09, size * 0.07);
  ctx.fillStyle = fg;
  ctx.font = `800 ${Math.round(size * 0.056)}px "Plus Jakarta Sans", sans-serif`;
  ctx.textAlign = 'left';
  ctx.fillText('VELOCE', size * 0.67, size * 0.146);

  // Main nose & sharkfin racing number (center x 0.20..0.80, y 0.26..0.95)
  ctx.save();
  ctx.translate(size * 0.5, size * 0.61);
  ctx.transform(1, 0, -0.22, 1, 0, 0);
  ctx.font = `900 ${Math.round(size * 0.54)}px "JetBrains Mono", "Plus Jakarta Sans", sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineWidth = Math.max(4, size * 0.025);
  ctx.strokeStyle = isLightBody ? '#ffffff' : '#0b0e14';
  ctx.strokeText(carNumber, 0, 0);
  ctx.fillStyle = fg;
  ctx.fillText(carNumber, 0, 0);
  ctx.restore();

  const outTex = new THREE.CanvasTexture(canvas);
  outTex.colorSpace = THREE.SRGBColorSpace;
  outTex.flipY = originalTex.flipY;
  outTex.wrapS = originalTex.wrapS;
  outTex.wrapT = originalTex.wrapT;
  outTex.anisotropy = getRecommendedAnisotropy(originalTex.anisotropy || 8);
  outTex.needsUpdate = true;

  customNumberCache.set(cacheKey, outTex);
  return outTex;
}

function getOrCreateCompoundSidewallTexture(
  originalTex: THREE.Texture | null,
  compound: TireCompound
): THREE.Texture | null {
  if (!originalTex) return null;
  const existing = tintedSidewallCache.get(compound);
  if (existing) return existing;

  const srcImg = getImageSourceFromTexture(originalTex);
  if (!srcImg) return originalTex;

  const profile = getDeviceProfile();
  const size = profile.isMobileOrTablet ? 512 : 1024;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return originalTex;

  ctx.drawImage(srcImg, 0, 0, size, size);
  const imgData = ctx.getImageData(0, 0, size, size);
  const d = imgData.data;

  const col = new THREE.Color(
    compound === 'Soft' ? '#ef4444' : compound === 'Medium' ? '#facc15' : '#f8fafc'
  );
  const hex = compound === 'Soft' ? '#ef4444' : compound === 'Medium' ? '#facc15' : '#f8fafc';
  const cr = Math.round(col.r * 255);
  const cg = Math.round(col.g * 255);
  const cb = Math.round(col.b * 255);

  const isRingRow = new Uint8Array(size);
  for (let y = 0; y < size; y++) {
    let warmCount = 0;
    const rowOff = y * size * 4;
    for (let x = 0; x < size; x++) {
      const idx = rowOff + x * 4;
      const r = d[idx];
      const g = d[idx + 1];
      const b = d[idx + 2];
      if (r > 120 && g > 95 && b < 95 && r - b > 35) {
        warmCount++;
      }
    }
    if (warmCount >= size * 0.12) {
      isRingRow[y] = 1;
    }
  }

  for (let y = 0; y < size; y++) {
    const rowOff = y * size * 4;
    const solidRing = isRingRow[y] === 1;
    for (let x = 0; x < size; x++) {
      const idx = rowOff + x * 4;
      if (solidRing) {
        d[idx] = cr;
        d[idx + 1] = cg;
        d[idx + 2] = cb;
      } else {
        const r = d[idx];
        const g = d[idx + 1];
        const b = d[idx + 2];
        const maxC = Math.max(r, g, b);
        if (maxC > 68) {
          d[idx] = 20;
          d[idx + 1] = 21;
          d[idx + 2] = 25;
        }
      }
    }
  }

  ctx.putImageData(imgData, 0, 0);

  // Paint crisp IP-safe motorsport sidewall lettering in the exact horizontal UV bands
  const drawSidewallBandText = (yCenterNorm: number, inverted: boolean) => {
    const cy = yCenterNorm * size;
    ctx.save();
    ctx.translate(size * 0.5, cy);
    if (inverted) ctx.rotate(Math.PI);
    ctx.fillStyle = hex;
    ctx.font = `900 ${Math.round(size * 0.028)}px "Plus Jakarta Sans", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('PRISMA', -size * 0.17, 0);
    ctx.fillText('P-SPEC', size * 0.27, 0);
    ctx.restore();
  };
  drawSidewallBandText(0.036, false);
  drawSidewallBandText(0.402, true);
  drawSidewallBandText(0.496, false);

  const outTex = new THREE.CanvasTexture(canvas);
  outTex.colorSpace = THREE.SRGBColorSpace;
  outTex.flipY = originalTex.flipY;
  outTex.wrapS = originalTex.wrapS;
  outTex.wrapT = originalTex.wrapT;
  outTex.anisotropy = originalTex.anisotropy;
  outTex.needsUpdate = true;

  tintedSidewallCache.set(compound, outTex);
  return outTex;
}

const DEFAULT_F1_RIG = getCarRigConfig(getCarSpec('2026').rigConfigId);
const HIDDEN_MARKING_MATERIAL_NAMES = new Set(
  DEFAULT_F1_RIG.hiddenMarkingMaterials ?? ['APXGP_decals', 'APXGP_number', 'APXGP_sw_decals']
);

function isPaintMaterialName(eraId: CarEraId, matName: string): boolean {
  const n = matName.toLowerCase();
  if (eraId === '2026') return matName === DEFAULT_F1_RIG.materials.paint;
  if (eraId === 'ferrari') return matName === 'F40_Skin' || matName === 'material' || matName === 'Body_Color';
  if (eraId === 'porsche') return n === 'paint' || n === 'coat' || n === 'paint-0';
  if (eraId === 'mclaren') return matName === 'Material.002' || matName === 'Vehicle_Exterior_mm_ext';
  if (eraId === 'fiat') return matName === 'gt_body';
  if (eraId === 'bmw') return false;
  if (eraId === 'valkyrie') return matName === 'EXT_CARPAINT';
  return n.includes('paint') || n === 'body_color';
}

function isGlassMaterialName(matName: string): boolean {
  const n = matName.toLowerCase();
  return n.includes('glass') || n.includes('window') || n.includes('windshield');
}

function isBrakeLightMaterialName(eraId: CarEraId, matName: string): boolean {
  const n = matName.toLowerCase();
  if (eraId === '2026') return matName === DEFAULT_F1_RIG.materials.rearLight;
  if (eraId === 'ferrari') return matName === 'super_brakelight' || matName === 'Taillight_Glass' || matName === 'Turn_Signal_LED';
  if (eraId === 'porsche') return n === 'lights';
  if (eraId === 'mclaren') return matName === 'Vehicle_Exterior_mm_lights';
  if (eraId === 'valkyrie') return matName === 'EXT_GLASS_LIGHTS_RED' || matName === 'EXT_PANEL_LED';
  return n.includes('taillight') || n.includes('rear_light') || n.includes('lights_red');
}

function isDiscMaterialName(eraId: CarEraId, matName: string): boolean {
  const n = matName.toLowerCase();
  if (eraId === '2026') return matName === DEFAULT_F1_RIG.materials.brakeDisc;
  if (eraId === 'mclaren') return matName === 'Vehicle_Exterior_mm_rotor';
  if (eraId === 'valkyrie') return matName === 'BRAKE_DISC';
  return n.includes('disc') || n.includes('rotor') || n === 'brakes';
}

function isMarkingMesh(eraId: CarEraId, mesh: THREE.Mesh): boolean {
  const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
  if (eraId === '2026') {
    // Allow APXGP_decals and APXGP_number through so we render original IP-safe sponsor & number textures;
    // hide only APXGP_sw_decals tiny steering sticker or unmapped markings.
    if (mats.some((m) => m.name === 'APXGP_sw_decals')) {
      return true;
    }
    if (mats.some((m) => m.name === 'APXGP_decals' || m.name === 'APXGP_number')) {
      return false;
    }
    if (mats.some((m) => HIDDEN_MARKING_MATERIAL_NAMES.has(m.name))) {
      return true;
    }
    const lower = mesh.name.toLowerCase();
    return lower.includes('sw_name');
  }

  const lower = mesh.name.toLowerCase();
  if (eraId === 'valkyrie') {
    // Hide spinning motion-blur rim duplicates so crisp static rims render & rotate cleanly
    if (lower.includes('blur') || mats.some((m) => m.name === 'EXT_BLUR' || m.name.startsWith('TRANSPARENT'))) {
      return true;
    }
  }
  return false;
}

function cloneGlbSceneGraph(
  source: THREE.Object3D,
  eraId: CarEraId,
  materialClones: Map<THREE.Material, THREE.Material>,
  maxAniso: number
): THREE.Object3D {
  const clone = source.clone(false);
  clone.name = source.name;

  if ((source as THREE.Mesh).isMesh) {
    const srcMesh = source as THREE.Mesh;
    const dstMesh = clone as THREE.Mesh;
    dstMesh.geometry = srcMesh.geometry;

    const isDesktop = !getDeviceProfile().isMobileOrTablet;
    const cloneMat = (mat: THREE.Material): THREE.Material => {
      let cloned = materialClones.get(mat);
      if (!cloned) {
        if (
          isPaintMaterialName(eraId, mat.name) &&
          isDesktop &&
          (mat as THREE.MeshStandardMaterial).isMeshStandardMaterial
        ) {
          const srcStd = mat as THREE.MeshStandardMaterial;
          const physOpts: THREE.MeshPhysicalMaterialParameters = {
            name: srcStd.name,
            color: srcStd.color.clone(),
            roughness: eraId === '2026' ? 0.15 : 0.18,
            metalness: eraId === '2026' ? 0.36 : 0.42,
            clearcoat: 1.0,
            clearcoatRoughness: 0.06,
            envMapIntensity: 1.38,
          };
          if (srcStd.map) physOpts.map = srcStd.map;
          if (srcStd.normalMap) physOpts.normalMap = srcStd.normalMap;
          if (srcStd.normalScale) physOpts.normalScale = srcStd.normalScale.clone();
          if (srcStd.roughnessMap) physOpts.roughnessMap = srcStd.roughnessMap;
          if (srcStd.metalnessMap) physOpts.metalnessMap = srcStd.metalnessMap;
          if (srcStd.aoMap) physOpts.aoMap = srcStd.aoMap;
          cloned = new THREE.MeshPhysicalMaterial(physOpts);
        } else {
          cloned = mat.clone();
        }
        const std = cloned as THREE.MeshStandardMaterial;
        const aniso = getRecommendedAnisotropy(maxAniso);
        if (std.map) std.map.anisotropy = aniso;
        if (std.normalMap) std.normalMap.anisotropy = aniso;
        if (std.roughnessMap) std.roughnessMap.anisotropy = aniso;
        materialClones.set(mat, cloned);
      }
      return cloned;
    };

    if (Array.isArray(srcMesh.material)) {
      dstMesh.material = srcMesh.material.map(cloneMat);
    } else if (srcMesh.material) {
      dstMesh.material = cloneMat(srcMesh.material);
    }
  }

  for (const child of source.children) {
    clone.add(cloneGlbSceneGraph(child, eraId, materialClones, maxAniso));
  }
  return clone;
}

function findNode(root: THREE.Object3D, name: string): THREE.Object3D | null {
  if (root.name === name) return root;
  for (const c of root.children) {
    const found = findNode(c, name);
    if (found) return found;
  }
  return null;
}

/**
 * Splits a combined axle mesh (such as Porsche 911 Cylinder.000 / Cylinder.001) whose triangles span
 * both left (x > 0) and right (x < 0) sides into two independent side-aligned meshes in `carRoot` space.
 */
function splitAxleNodeLeftRight(
  axleNode: THREE.Object3D,
  carRoot: THREE.Object3D,
  localGeometries: THREE.BufferGeometry[]
): { leftGroup: THREE.Group; rightGroup: THREE.Group } {
  carRoot.updateMatrixWorld(true);
  const invRoot = new THREE.Matrix4().copy(carRoot.matrixWorld).invert();
  const toRoot = new THREE.Matrix4();
  const vPos = new THREE.Vector3();

  const leftGroup = new THREE.Group();
  leftGroup.name = `${axleNode.name}_L`;
  const rightGroup = new THREE.Group();
  rightGroup.name = `${axleNode.name}_R`;

  const sourceMeshes: THREE.Mesh[] = [];
  axleNode.traverse((c) => {
    if ((c as THREE.Mesh).isMesh && c.visible) sourceMeshes.push(c as THREE.Mesh);
  });

  for (const srcMesh of sourceMeshes) {
    const baseGeom = srcMesh.geometry.index ? srcMesh.geometry.toNonIndexed() : srcMesh.geometry;
    const posAttr = baseGeom.attributes.position;
    if (!posAttr || posAttr.count < 3) continue;

    toRoot.multiplyMatrices(invRoot, srcMesh.matrixWorld);
    const triCount = Math.floor(posAttr.count / 3);
    const leftVerts: number[] = [];
    const rightVerts: number[] = [];

    for (let t = 0; t < triCount; t++) {
      const i0 = t * 3;
      let cx = 0;
      for (let k = 0; k < 3; k++) {
        vPos.fromBufferAttribute(posAttr, i0 + k).applyMatrix4(toRoot);
        cx += vPos.x;
      }
      cx /= 3;
      if (cx >= 0) {
        leftVerts.push(i0, i0 + 1, i0 + 2);
      } else {
        rightVerts.push(i0, i0 + 1, i0 + 2);
      }
    }

    const buildHalfGeom = (indices: number[]): THREE.BufferGeometry | null => {
      if (indices.length === 0) return null;
      const g = new THREE.BufferGeometry();
      for (const attrName of Object.keys(baseGeom.attributes)) {
        const srcAttr = baseGeom.attributes[attrName] as THREE.BufferAttribute;
        const itemSize = srcAttr.itemSize;
        const arr = new Float32Array(indices.length * itemSize);
        for (let i = 0; i < indices.length; i++) {
          const vi = indices[i];
          for (let c = 0; c < itemSize; c++) {
            arr[i * itemSize + c] = srcAttr.array[vi * itemSize + c];
          }
        }
        const newAttr = new THREE.BufferAttribute(arr, itemSize, srcAttr.normalized);
        g.setAttribute(attrName, newAttr);
      }
      // Bake transform into carRoot space so localGroup can sit directly at world origin before attach
      g.applyMatrix4(toRoot);
      g.computeBoundingBox();
      g.computeBoundingSphere();
      localGeometries.push(g);
      return g;
    };

    const lGeom = buildHalfGeom(leftVerts);
    if (lGeom) {
      const m = new THREE.Mesh(lGeom, srcMesh.material);
      m.name = `${srcMesh.name}_L`;
      m.castShadow = srcMesh.castShadow;
      leftGroup.add(m);
    }
    const rGeom = buildHalfGeom(rightVerts);
    if (rGeom) {
      const m = new THREE.Mesh(rGeom, srcMesh.material);
      m.name = `${srcMesh.name}_R`;
      m.castShadow = srcMesh.castShadow;
      rightGroup.add(m);
    }

    if (baseGeom !== srcMesh.geometry) {
      baseGeom.dispose();
    }
    srcMesh.visible = false;
  }

  carRoot.add(leftGroup, rightGroup);
  return { leftGroup, rightGroup };
}

const _box = new THREE.Box3();
const _center = new THREE.Vector3();
const _size = new THREE.Vector3();
const _tmpVec = new THREE.Vector3();

const SUPERCAR_LENGTH_BY_ERA: Partial<Record<CarEraId, number>> = {
  ferrari: 4.36,
  porsche: 4.29,
  mclaren: 4.87,
  fiat: 3.76,
  bmw: 4.36,
  valkyrie: 4.50,
};

/**
 * Front axis measured from the shipped GLB (headlight centroid vs tail-light centroid).
 * The race chassis faces +Z. A value of Math.PI yaws a model whose nose points -Z.
 * porsche_911: 930_lights at z=+2.4 (nose) and z=-2.1 (tail) → already +Z.
 * ferrari_f40: super_headlight at z=+2.14, super_brakelight at z=-2.11 → already +Z.
 * lamborghini_countach (era id mclaren): white emissive Material.005 at z=-3.95,
 * red emissive Material.009 at z=+4.5 → nose is -Z.
 * fiat_punto: world length is along Z (4.58 m). Cabin glass centroid sits toward -Z
 * and the body centroid sits near 0, so the nose is treated as +Z. No named lamp pair.
 * bmw_m3_e30: interior centroid z≈0.77, bumper cluster z≈4.7, rear cluster z≈-1.65 → nose +Z.
 */
const ROAD_CAR_YAW: Partial<Record<CarEraId, number>> = {
  mclaren: Math.PI,
};

export async function createGlbF1CarRig(
  initialLivery: LiveryOption,
  textures: ProceduralTexturePack,
  eraId: CarEraId = '2026',
  maxAnisotropy = 8,
  isRival = false,
  carNumber = '26'
): Promise<F1CarRig> {
  const isF1 = eraId === '2026';
  const nearLodLevel: CarGlbLodLevel = isRival ? 'lod1' : 'lod0';
  const manifest = isF1 ? await fetchLodManifest() : null;
  const hasDedicatedLod2 = Boolean(isRival && isF1 && manifest?.lod2);
  const [gltf, lod2Gltf] = await Promise.all([
    preloadCarGlb(eraId, nearLodLevel),
    hasDedicatedLod2 ? preloadCarGlb(eraId, 'lod2').catch(() => null) : Promise.resolve(null),
  ]);
  const spec = getCarEraSpec(eraId);

  const group = new THREE.Group();
  group.name = CAR_ASSET_CONTRACT.rootGroup;

  const carLod = new THREE.LOD();
  const nearRoot = new THREE.Group();
  const midRoot = new THREE.Group();
  const farRoot = new THREE.Group();
  const bodyTiltGroup = new THREE.Group();
  bodyTiltGroup.name = CAR_ASSET_CONTRACT.bodyTiltGroup;

  nearRoot.add(bodyTiltGroup);
  carLod.addLevel(nearRoot, 0);
  carLod.addLevel(midRoot, CAR_LOD_THRESHOLDS.nearMaxM);
  carLod.addLevel(farRoot, CAR_LOD_THRESHOLDS.midMaxM);
  group.add(carLod);

  const materialClones = new Map<THREE.Material, THREE.Material>();
  const clonedMaterials: THREE.Material[] = [];
  const localGeometries: THREE.BufferGeometry[] = [];
  const localMaterials: THREE.Material[] = [];
  const localTextures: THREE.Texture[] = [];

  const modelRoot = cloneGlbSceneGraph(gltf.scene, eraId, materialClones, maxAnisotropy);
  materialClones.forEach((m) => clonedMaterials.push(m));

  // Hide markings / floor planes / blur discs before measuring model bounds
  const f1Rig =
    eraId === '2026' && wantsOwnIpCar()
      ? getCarRigConfig('own_ip')
      : getCarRigConfig(getCarSpec(eraId).rigConfigId);
  const deviceProfile = getDeviceProfile();
  const bodyShadowKeywords = isF1
    ? (f1Rig.shadowNodeKeywords ?? ['APXGP_paint', 'APXGP_carbon', 'FWING_paint', 'RWING_paint', 'TYRE_'])
    : ['paint', 'body', 'wheel', 'tire', 'tyre', 'hood', 'door', 'bumper', 'boot', 'wing', 'chassis', 'carpaint'];

  modelRoot.traverse((obj) => {
    if (!(obj as THREE.Mesh).isMesh) return;
    const mesh = obj as THREE.Mesh;

    if (isMarkingMesh(eraId, mesh)) {
      mesh.visible = false;
      mesh.castShadow = false;
      return;
    }

    // Hide embedded static floor shadow cards and collision shells so a second
    // chassis cannot show through the 2026 body.
    const meshName = mesh.name.toLowerCase();
    if (mesh.geometry) mesh.geometry.computeBoundingBox();
    const localBox = mesh.geometry?.boundingBox;
    const isFlatGroundCard = Boolean(
      localBox &&
        /^plane([._]|\d)/i.test(mesh.name) &&
        (() => {
          const sx = localBox.max.x - localBox.min.x;
          const sy = localBox.max.y - localBox.min.y;
          const sz = localBox.max.z - localBox.min.z;
          const longest = Math.max(sx, sy, sz);
          const thinnest = Math.min(sx, sy, sz);
          return longest > 4 && thinnest < longest * 0.08;
        })()
    );
    const matList = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const materialIsShadow = matList.some((m) => /shadow|floorcard|groundplane/i.test(m?.name ?? ''));
    const isShadowCard =
      isFlatGroundCard ||
      materialIsShadow ||
      /shadow|collision|ucx|floorcard|groundplane/.test(meshName) ||
      (isF1 && /^plane(_\d+)?$/i.test(mesh.name));
    if (isShadowCard) {
      mesh.visible = false;
      mesh.castShadow = false;
      return;
    }

    let casts = false;
    if (!isRival) {
      let cursor: THREE.Object3D | null = mesh;
      while (cursor && cursor !== modelRoot) {
        const low = cursor.name.toLowerCase();
        if (bodyShadowKeywords.some((kw) => low.includes(kw.toLowerCase()))) {
          casts = true;
          break;
        }
        cursor = cursor.parent;
      }
      if (!isF1 && !casts) casts = true;
    }
    mesh.castShadow = casts;
    mesh.receiveShadow = false;
  });

  // Align forward orientation to +Z and normalize physical vehicle dimensions
  const orientWrap = new THREE.Group();
  orientWrap.rotation.y = ROAD_CAR_YAW[eraId] ?? 0;
  orientWrap.add(modelRoot);
  bodyTiltGroup.add(orientWrap);

  group.updateMatrixWorld(true);
  _box.setFromObject(orientWrap);
  _box.getSize(_size);
  _box.getCenter(_center);

  let carScale = 1;
  if (isF1) {
    const rawWheelbase = f1Rig.rawWheelbaseM ?? 3.5718;
    carScale = THREE.MathUtils.clamp(spec.wheelbase / rawWheelbase, 0.88, 1.02);
  } else {
    const targetLen = SUPERCAR_LENGTH_BY_ERA[eraId] ?? 4.52;
    const rawLen = Math.max(0.5, _size.z);
    carScale = THREE.MathUtils.clamp(targetLen / rawLen, 0.05, 6);
  }

  orientWrap.scale.setScalar(carScale);
  group.updateMatrixWorld(true);
  _box.setFromObject(orientWrap);
  _box.getCenter(_center);

  if (!isF1) {
    orientWrap.position.x -= _center.x;
    orientWrap.position.z -= _center.z;
  }
  let contactY = _box.min.y;
  if (isF1) {
    const wheelNames = [f1Rig.nodes.wheelFL, f1Rig.nodes.wheelFR, f1Rig.nodes.wheelRL, f1Rig.nodes.wheelRR];
    let lowest = Infinity;
    for (const name of wheelNames) {
      if (!name) continue;
      const node = findNode(modelRoot, name);
      if (!node) continue;
      _box.setFromObject(node);
      if (Number.isFinite(_box.min.y)) lowest = Math.min(lowest, _box.min.y);
    }
    if (lowest < Infinity) contactY = lowest;
  }
  orientWrap.position.y -= contactY;
  group.updateMatrixWorld(true);

  // Grounding soft contact shadow underneath chassis
  _box.setFromObject(orientWrap);
  _box.getSize(_size);
  const shadowGeo = new THREE.PlaneGeometry(
    isF1 ? 2.65 * carScale : _size.x * 1.24,
    isF1 ? 5.75 * carScale : _size.z * 1.16
  );
  shadowGeo.rotateX(-Math.PI / 2);
  localGeometries.push(shadowGeo);
  const shadowMat = new THREE.MeshBasicMaterial({
    map: textures.contactShadowMap,
    transparent: true,
    opacity: 0.78,
    depthWrite: false,
  });
  localMaterials.push(shadowMat);
  const contactShadow = new THREE.Mesh(shadowGeo, shadowMat);
  contactShadow.position.set(0, 0.022, isF1 ? 0.14 * carScale : 0);
  group.add(contactShadow);

  const paintMats: THREE.MeshStandardMaterial[] = [];
  const decalMats: THREE.MeshStandardMaterial[] = [];
  const numberMats: THREE.MeshStandardMaterial[] = [];
  const originalPaintMaps = new Map<THREE.MeshStandardMaterial, THREE.Texture | null>();
  const originalPaintColors = new Map<THREE.MeshStandardMaterial, THREE.Color>();
  const originalDecalMaps = new Map<THREE.MeshStandardMaterial, THREE.Texture | null>();
  const originalNumberMaps = new Map<THREE.MeshStandardMaterial, THREE.Texture | null>();
  let sidewallMat: THREE.MeshStandardMaterial | null = null;
  let originalSidewallMap: THREE.Texture | null = null;
  const brakeDiscMats: THREE.MeshStandardMaterial[] = [];
  const brakeLightMats: THREE.MeshStandardMaterial[] = [];

  modelRoot.traverse((obj) => {
    if (!(obj as THREE.Mesh).isMesh || !obj.visible) return;
    const mesh = obj as THREE.Mesh;
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const mat of mats) {
      const std = mat as THREE.MeshStandardMaterial;
      if (!mat.transparent && !isGlassMaterialName(mat.name)) {
        mat.side = THREE.FrontSide;
      }
      if ((isPaintMaterialName(eraId, mat.name) || mat.name === f1Rig.materials.paint) && std.isMeshStandardMaterial) {
        if (!paintMats.includes(std)) {
          paintMats.push(std);
          originalPaintMaps.set(std, std.map);
          originalPaintColors.set(std, std.color.clone());
          std.roughness = isF1 ? 0.16 : 0.19;
          std.metalness = isF1 ? 0.36 : 0.4;
          std.envMapIntensity = 1.32;
        }
      } else if (isF1 && mat.name === 'APXGP_decals' && std.isMeshStandardMaterial) {
        if (!decalMats.includes(std)) {
          decalMats.push(std);
          originalDecalMaps.set(std, std.map);
          std.transparent = true;
          std.alphaTest = 0.08;
          std.depthWrite = false;
          std.polygonOffset = true;
          std.polygonOffsetFactor = -1;
          std.roughness = 0.24;
          std.metalness = 0.15;
        }
      } else if (isF1 && mat.name === 'APXGP_number' && std.isMeshStandardMaterial) {
        if (!numberMats.includes(std)) {
          numberMats.push(std);
          originalNumberMaps.set(std, std.map);
          std.transparent = true;
          std.alphaTest = 0.08;
          std.depthWrite = false;
          std.polygonOffset = true;
          std.polygonOffsetFactor = -1;
          std.roughness = 0.24;
          std.metalness = 0.1;
        }
      } else if (isF1 && (mat.name === 'APXGP_carbon' || mat.name === 'carbon') && std.isMeshStandardMaterial) {
        std.roughness = 0.36;
        std.metalness = 0.28;
        std.envMapIntensity = 1.24;
      } else if (mat.name === f1Rig.materials.tyreSidewall && !sidewallMat) {
        sidewallMat = std;
        originalSidewallMap = std.map;
        std.roughness = 0.62;
      } else if ((isDiscMaterialName(eraId, mat.name) || mat.name === f1Rig.materials.brakeDisc) && std.isMeshStandardMaterial) {
        std.emissive.setHex(0xff4500);
        std.emissiveIntensity = 0;
        if (!brakeDiscMats.includes(std)) brakeDiscMats.push(std);
      } else if ((isBrakeLightMaterialName(eraId, mat.name) || mat.name === f1Rig.materials.rearLight) && std.isMeshStandardMaterial) {
        std.emissive.setHex(0xff1818);
        std.emissiveIntensity = 0.45;
        if (!brakeLightMats.includes(std)) brakeLightMats.push(std);
      }
    }
  });

  const ersLightMat =
    brakeLightMats[0] ??
    new THREE.MeshStandardMaterial({
      color: 0x450a0a,
      emissive: 0xff1111,
      emissiveIntensity: 0.3,
    });
  if (brakeLightMats.length === 0) localMaterials.push(ersLightMat);

  let ersGlowSprite: THREE.Sprite | null = null;
  if (isF1) {
    const rearLightNode = f1Rig.nodes.rearLight ? findNode(modelRoot, f1Rig.nodes.rearLight) : null;
    if (rearLightNode) {
      _box.setFromObject(rearLightNode);
      _box.getCenter(_center);
      bodyTiltGroup.worldToLocal(_center);
      const glowMat = new THREE.SpriteMaterial({
        map: textures.particleMap,
        color: 0xff2222,
        transparent: true,
        opacity: 0.22,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      localMaterials.push(glowMat);
      ersGlowSprite = new THREE.Sprite(glowMat);
      ersGlowSprite.position.set(0, _center.y - 0.05 * carScale, _box.min.z - 0.05);
      ersGlowSprite.scale.set(0.38 * carScale, 0.38 * carScale, 1);
      bodyTiltGroup.add(ersGlowSprite);
    }
  }

  // --- Articulated Front Steering + 4-Wheel Spin & Suspension Travel ---
  const frontLeftSteer = new THREE.Group();
  frontLeftSteer.name = CAR_ASSET_CONTRACT.wheels.FL.steerPivot!;
  const frontRightSteer = new THREE.Group();
  frontRightSteer.name = CAR_ASSET_CONTRACT.wheels.FR.steerPivot!;
  const wheelSpinGroups: THREE.Group[] = [];
  const wheelMeshes: THREE.Object3D[] = [];
  const uprightGroups: { group: THREE.Group; baseY: number }[] = [];
  const perWheelSidewallMats: THREE.MeshStandardMaterial[] = [];
  const wheelTireDeformUniforms: TireDeformUniforms[][] = [];

  const axleDiscMats: THREE.MeshStandardMaterial[] = [];
  const baseDiscMat = brakeDiscMats[0];
  if (baseDiscMat) {
    const frontDiscMat = baseDiscMat.clone();
    const rearDiscMat = baseDiscMat.clone();
    localMaterials.push(frontDiscMat, rearDiscMat);
    axleDiscMats.push(frontDiscMat, rearDiscMat);
  }

  const _invSpinWorld = new THREE.Matrix4();
  const _toSpinMat = new THREE.Matrix4();

  const attachWheelObject = (
    wheelNode: THREE.Object3D | null,
    caliperNode: THREE.Object3D | null,
    steerGroup: THREE.Group | null,
    contract: typeof CAR_ASSET_CONTRACT.wheels.FL,
    isFront: boolean
  ) => {
    if (!wheelNode) return;

    if (axleDiscMats.length === 2) {
      const targetMat = isFront ? axleDiscMats[0] : axleDiscMats[1];
      wheelNode.traverse((sub) => {
        if (!(sub as THREE.Mesh).isMesh) return;
        const m = sub as THREE.Mesh;
        if (!Array.isArray(m.material) && m.material && isDiscMaterialName(eraId, m.material.name)) {
          m.material = targetMat;
        }
      });
    }

    nearRoot.updateMatrixWorld(true);
    _box.setFromObject(wheelNode);
    _box.getCenter(_center);
    _box.getSize(_size);
    const tireRadiusM = Math.max(0.28, _size.y * 0.5);
    const rimRadiusM = tireRadiusM * 0.62;

    const spinGroup = new THREE.Group();
    spinGroup.name = contract.spinGroup;
    if (steerGroup) {
      steerGroup.position.copy(_center);
      nearRoot.add(steerGroup);
      uprightGroups.push({ group: steerGroup, baseY: _center.y });

      if (caliperNode) {
        caliperNode.name = contract.caliper;
        steerGroup.attach(caliperNode);
      }

      steerGroup.add(spinGroup);
    } else {
      const uprightGroup = new THREE.Group();
      uprightGroup.name = contract.uprightGroup;
      uprightGroup.position.copy(_center);
      nearRoot.add(uprightGroup);
      uprightGroups.push({ group: uprightGroup, baseY: _center.y });

      if (caliperNode) {
        caliperNode.name = contract.caliper;
        uprightGroup.attach(caliperNode);
      }

      uprightGroup.add(spinGroup);
    }

    spinGroup.attach(wheelNode);
    nearRoot.updateMatrixWorld(true);
    _invSpinWorld.copy(spinGroup.matrixWorld).invert();

    const cornerUniforms: TireDeformUniforms[] = [];
    wheelNode.traverse((sub) => {
      if (!(sub as THREE.Mesh).isMesh || !sub.visible) return;
      const m = sub as THREE.Mesh;
      wheelMeshes.push(m);
      if (!isF1) return;

      _toSpinMat.copy(_invSpinWorld).multiply(m.matrixWorld);
      const processMat = (rawMat: THREE.Material): THREE.Material => {
        if (rawMat.name !== f1Rig.materials.tyreSidewall && rawMat.name !== f1Rig.materials.tyreTread) {
          return rawMat;
        }
        const cornerMat = rawMat.clone();
        localMaterials.push(cornerMat);
        if (rawMat.name === f1Rig.materials.tyreSidewall) {
          perWheelSidewallMats.push(cornerMat as THREE.MeshStandardMaterial);
        }
        const u = applyGpuTireDeformation(cornerMat, {
          tireRadiusM,
          rimRadiusM,
          toSpinMatrix: _toSpinMat,
        });
        cornerUniforms.push(u);
        return cornerMat;
      };

      if (Array.isArray(m.material)) {
        m.material = m.material.map(processMat);
      } else if (m.material) {
        m.material = processMat(m.material);
      }
    });

    wheelTireDeformUniforms.push(cornerUniforms);
    wheelSpinGroups.push(spinGroup);
  };

  if (isF1) {
    attachWheelObject(
      findNode(modelRoot, f1Rig.nodes.wheelFL),
      f1Rig.nodes.caliperFL ? findNode(modelRoot, f1Rig.nodes.caliperFL) : null,
      frontLeftSteer,
      CAR_ASSET_CONTRACT.wheels.FL,
      true
    );
    attachWheelObject(
      findNode(modelRoot, f1Rig.nodes.wheelFR),
      f1Rig.nodes.caliperFR ? findNode(modelRoot, f1Rig.nodes.caliperFR) : null,
      frontRightSteer,
      CAR_ASSET_CONTRACT.wheels.FR,
      true
    );
    attachWheelObject(
      findNode(modelRoot, f1Rig.nodes.wheelRL),
      f1Rig.nodes.caliperRL ? findNode(modelRoot, f1Rig.nodes.caliperRL) : null,
      null,
      CAR_ASSET_CONTRACT.wheels.RL,
      false
    );
    attachWheelObject(
      findNode(modelRoot, f1Rig.nodes.wheelRR),
      f1Rig.nodes.caliperRR ? findNode(modelRoot, f1Rig.nodes.caliperRR) : null,
      null,
      CAR_ASSET_CONTRACT.wheels.RR,
      false
    );
  } else if (eraId === 'ferrari') {
    const wheelNames = ['wheel_fl', 'wheel_fr', 'wheel_rl', 'wheel_rr'];
    for (const wn of wheelNames) {
      const node = findNode(modelRoot, wn);
      if (!node) continue;
      _box.setFromObject(node);
      _box.getCenter(_center);
      const isFront = _center.z > 0;
      const isLeft = _center.x >= 0;
      const contract = isFront
        ? isLeft
          ? CAR_ASSET_CONTRACT.wheels.FL
          : CAR_ASSET_CONTRACT.wheels.FR
        : isLeft
          ? CAR_ASSET_CONTRACT.wheels.RL
          : CAR_ASSET_CONTRACT.wheels.RR;
      attachWheelObject(
        node,
        null,
        isFront ? (isLeft ? frontLeftSteer : frontRightSteer) : null,
        contract,
        isFront
      );
    }
  } else if (eraId === 'mclaren') {
    const wheelNames = [
      'LOD_A_WHEEL_mm_wheel',
      'LOD_A_WHEEL_mm_wheel.001',
      'LOD_A_WHEEL_mm_wheel.002',
      'LOD_A_WHEEL_mm_wheel.003',
    ];
    for (const wn of wheelNames) {
      const node = findNode(modelRoot, wn);
      if (!node) continue;
      _box.setFromObject(node);
      _box.getCenter(_center);
      const isFront = _center.z > 0;
      const isLeft = _center.x >= 0;
      const contract = isFront
        ? isLeft
          ? CAR_ASSET_CONTRACT.wheels.FL
          : CAR_ASSET_CONTRACT.wheels.FR
        : isLeft
          ? CAR_ASSET_CONTRACT.wheels.RL
          : CAR_ASSET_CONTRACT.wheels.RR;
      attachWheelObject(
        node,
        null,
        isFront ? (isLeft ? frontLeftSteer : frontRightSteer) : null,
        contract,
        isFront
      );
    }
  } else if (eraId === 'valkyrie') {
    const valkyrieWheels = [
      { w: 'WHEEL_LF_3', contract: CAR_ASSET_CONTRACT.wheels.FL, steer: frontLeftSteer, front: true },
      { w: 'WHEEL_RF_42', contract: CAR_ASSET_CONTRACT.wheels.FR, steer: frontRightSteer, front: true },
      { w: 'WHEEL_LR_16', contract: CAR_ASSET_CONTRACT.wheels.RL, steer: null, front: false },
      { w: 'WHEEL_RR_29', contract: CAR_ASSET_CONTRACT.wheels.RR, steer: null, front: false },
    ];
    for (const vw of valkyrieWheels) {
      const node = findNode(modelRoot, vw.w);
      attachWheelObject(node, null, vw.steer, vw.contract, vw.front);
    }
  } else if (eraId === 'porsche') {
    const rearAxle = findNode(modelRoot, 'Cylinder.000');
    const frontAxle = findNode(modelRoot, 'Cylinder.001');
    if (frontAxle) {
      const { leftGroup, rightGroup } = splitAxleNodeLeftRight(frontAxle, nearRoot, localGeometries);
      attachWheelObject(leftGroup, null, frontLeftSteer, CAR_ASSET_CONTRACT.wheels.FL, true);
      attachWheelObject(rightGroup, null, frontRightSteer, CAR_ASSET_CONTRACT.wheels.FR, true);
    }
    if (rearAxle) {
      const { leftGroup, rightGroup } = splitAxleNodeLeftRight(rearAxle, nearRoot, localGeometries);
      attachWheelObject(leftGroup, null, null, CAR_ASSET_CONTRACT.wheels.RL, false);
      attachWheelObject(rightGroup, null, null, CAR_ASSET_CONTRACT.wheels.RR, false);
    }
  }

  if (!isF1 && wheelSpinGroups.length === 0) {
    const tireMeshes: THREE.Mesh[] = [];
    modelRoot.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (!mesh.isMesh || !mesh.visible) return;
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      const wheelMat = eraId === 'bmw' ? /tire|tyre|rim|rubber|brake_disc/i : /tire|tyre|rim/i;
      if (!mats.some((m) => m && wheelMat.test(m.name))) return;
      _box.setFromObject(mesh);
      _box.getSize(_size);
      if (_size.x > 1.6 || _size.z > 1.6) return;
      tireMeshes.push(mesh);
    });
    if (tireMeshes.length >= 2) {
      const placed = tireMeshes.map((mesh) => {
        _box.setFromObject(mesh);
        _box.getCenter(_center);
        return { mesh, x: _center.x, z: _center.z };
      });
      const zMid = placed.reduce((sum, item) => sum + item.z, 0) / placed.length;
      const buckets = new Map<string, THREE.Mesh[]>();
      for (const item of placed) {
        const key = `${item.z >= zMid ? 'F' : 'R'}${item.x >= 0 ? 'L' : 'R'}`;
        const list = buckets.get(key) ?? [];
        list.push(item.mesh);
        buckets.set(key, list);
      }
      buckets.forEach((meshes, key) => {
        const holder = new THREE.Group();
        holder.name = `WHEEL_CLUSTER_${key}`;
        modelRoot.add(holder);
        for (const mesh of meshes) holder.attach(mesh);
        const isFront = key.startsWith('F');
        const isLeft = key.endsWith('L');
        const contract = isFront
          ? isLeft
            ? CAR_ASSET_CONTRACT.wheels.FL
            : CAR_ASSET_CONTRACT.wheels.FR
          : isLeft
            ? CAR_ASSET_CONTRACT.wheels.RL
            : CAR_ASSET_CONTRACT.wheels.RR;
        attachWheelObject(
          holder,
          null,
          isFront ? (isLeft ? frontLeftSteer : frontRightSteer) : null,
          contract,
          isFront
        );
      });
    }
  }

  if (axleDiscMats.length === 2) {
    brakeDiscMats.length = 0;
    brakeDiscMats.push(axleDiscMats[0], axleDiscMats[1]);
  }

  // --- Articulated Rear Wing DRS Flap & 2026 Front Wing Active Elements ---
  let drsPivot: THREE.Group | null = null;
  let frontActivePivot: THREE.Group | null = null;
  if (isF1) {
    const drsNode = f1Rig.nodes.drsFlap ? findNode(modelRoot, f1Rig.nodes.drsFlap) : null;
    if (drsNode) {
      drsNode.getWorldPosition(_tmpVec);
      bodyTiltGroup.worldToLocal(_tmpVec);
      drsPivot = new THREE.Group();
      drsPivot.name = CAR_ASSET_CONTRACT.drsFlap;
      drsPivot.position.copy(_tmpVec);
      bodyTiltGroup.add(drsPivot);
      drsPivot.attach(drsNode);
    }

    const fwingNode = f1Rig.nodes.frontWing ? findNode(modelRoot, f1Rig.nodes.frontWing) : null;
    if (fwingNode) {
      const activeChildren: THREE.Object3D[] = [];
      fwingNode.traverse((child) => {
        if (child !== fwingNode && /flap|upper|active|element/i.test(child.name)) {
          activeChildren.push(child);
        }
      });
      if (activeChildren.length > 0) {
        activeChildren[0].getWorldPosition(_tmpVec);
        bodyTiltGroup.worldToLocal(_tmpVec);
        frontActivePivot = new THREE.Group();
        frontActivePivot.name = CAR_ASSET_CONTRACT.frontActiveFlap;
        frontActivePivot.position.copy(_tmpVec);
        bodyTiltGroup.add(frontActivePivot);
        for (const ch of activeChildren) {
          frontActivePivot.attach(ch);
        }
      }
    }
  }

  // Merge static F1 meshes by material for draw-call reduction (kept intact for car_model.glb; skip on supercars with distinct per-part garage geometry)
  if (isF1) {
    bodyTiltGroup.updateMatrixWorld(true);
    const invBodyWorld = bodyTiltGroup.matrixWorld.clone().invert();
    const staticBuckets = new Map<THREE.Material, THREE.Mesh[]>();
    modelRoot.traverse((obj) => {
      if (!(obj as THREE.Mesh).isMesh || !obj.visible) return;
      const mesh = obj as THREE.Mesh;
      if (Array.isArray(mesh.material) || !mesh.material) return;
      let bucket = staticBuckets.get(mesh.material);
      if (!bucket) {
        bucket = [];
        staticBuckets.set(mesh.material, bucket);
      }
      bucket.push(mesh);
    });

    staticBuckets.forEach((meshes, mat) => {
      if (meshes.length < 2) return;
      const firstAttrs = Object.keys(meshes[0].geometry.attributes);
      const sharedAttrs = new Set(
        firstAttrs.filter((attr) => meshes.every((m) => Boolean(m.geometry.attributes[attr])))
      );
      const prepared: THREE.BufferGeometry[] = [];
      const relMat = new THREE.Matrix4();
      let anyCastShadow = false;

      for (const m of meshes) {
        if (m.castShadow) anyCastShadow = true;
        const g = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
        relMat.multiplyMatrices(invBodyWorld, m.matrixWorld);
        g.applyMatrix4(relMat);
        for (const attr of Object.keys(g.attributes)) {
          if (!sharedAttrs.has(attr)) {
            g.deleteAttribute(attr);
          }
        }
        prepared.push(g);
      }

      const merged = mergeGeometries(prepared, false);
      prepared.forEach((g) => g.dispose());
      if (!merged) return;

      for (const m of meshes) {
        m.parent?.remove(m);
      }
      localGeometries.push(merged);
      const mergedMesh = new THREE.Mesh(merged, mat);
      mergedMesh.castShadow = anyCastShadow;
      mergedMesh.receiveShadow = false;
      bodyTiltGroup.add(mergedMesh);
    });
  }

  // --- Articulated Cockpit Steering Wheel ---
  const steeringWheelGroup = new THREE.Group();
  const steerNodeName = isF1
    ? (f1Rig.nodes.steeringWheel ?? 'STEER_HR_105')
    : eraId === 'ferrari'
      ? 'steering_wheel'
      : eraId === 'mclaren'
        ? 'LOD_A_STEERING_WHEEL_mm_cab'
        : eraId === 'valkyrie'
          ? 'STEER_HR_55'
          : null;
  const steerNode = steerNodeName ? findNode(modelRoot, steerNodeName) : null;
  if (steerNode) {
    _box.setFromObject(steerNode);
    _box.getCenter(_tmpVec);
    bodyTiltGroup.worldToLocal(_tmpVec);
    steeringWheelGroup.position.copy(_tmpVec);
    bodyTiltGroup.add(steeringWheelGroup);
    steeringWheelGroup.attach(steerNode);
  } else {
    bodyTiltGroup.add(steeringWheelGroup);
  }

  const shiftLedMats: THREE.MeshBasicMaterial[] = [];
  const drsOnLedMat = new THREE.MeshBasicMaterial({ color: 0x064e3b });
  const drsAvailLedMat = new THREE.MeshBasicMaterial({ color: 0x1e293b });
  let dashCtx: CanvasRenderingContext2D | null = null;
  let dashTex: THREE.CanvasTexture | null = null;

  if (isF1 && steerNode) {
    for (let i = 1; i <= 11; i++) {
      const tagPrefix = `TAG_${i}_`;
      let tagNode: THREE.Object3D | null = null;
      steerNode.traverse((c) => {
        if (!tagNode && c.name.startsWith(tagPrefix)) tagNode = c;
      });
      const ledMat = new THREE.MeshBasicMaterial({ color: 0x1e293b });
      localMaterials.push(ledMat);
      shiftLedMats.push(ledMat);
      if (tagNode) {
        (tagNode as THREE.Object3D).traverse((sub) => {
          if ((sub as THREE.Mesh).isMesh) {
            (sub as THREE.Mesh).material = ledMat;
          }
        });
      }
    }

    localMaterials.push(drsOnLedMat, drsAvailLedMat);
    const tagDrs = f1Rig.nodes.drsOnTag ? findNode(steerNode, f1Rig.nodes.drsOnTag) : null;
    const tagDrsAvail = f1Rig.nodes.drsAvailTag ? findNode(steerNode, f1Rig.nodes.drsAvailTag) : null;
    tagDrs?.traverse((sub) => {
      if ((sub as THREE.Mesh).isMesh) (sub as THREE.Mesh).material = drsOnLedMat;
    });
    tagDrsAvail?.traverse((sub) => {
      if ((sub as THREE.Mesh).isMesh) (sub as THREE.Mesh).material = drsAvailLedMat;
    });

    const dashCanvas = document.createElement('canvas');
    dashCanvas.width = 256;
    dashCanvas.height = 128;
    dashCtx = dashCanvas.getContext('2d');
    dashTex = new THREE.CanvasTexture(dashCanvas);
    dashTex.colorSpace = THREE.SRGBColorSpace;
    dashTex.flipY = false;
    localTextures.push(dashTex);

    const lcdMat = new THREE.MeshBasicMaterial({ map: dashTex });
    localMaterials.push(lcdMat);
    const lcdNode = f1Rig.nodes.lcdScreen ? findNode(steerNode, f1Rig.nodes.lcdScreen) : null;
    lcdNode?.traverse((sub) => {
      if ((sub as THREE.Mesh).isMesh) (sub as THREE.Mesh).material = lcdMat;
    });
  }

  let lastDashSpeed = -1;
  let lastDashGear = -1;
  let lastDashErs = -1;
  let lastDashDrs = '';
  let lastLitCount = -1;
  let lastLedDrs = '';

  const updateCockpitDisplay = (
    speedKmh: number,
    gear: number,
    rpmRatio = 0.25,
    ersEnergy = 100,
    drsOpen = false,
    drsAvailable = false
  ) => {
    if (!isF1 || !dashCtx || !dashTex) return;
    let litCount = 0;
    for (let i = 0; i < shiftLedMats.length; i++) {
      if (rpmRatio >= (i + 1) / (shiftLedMats.length + 0.6)) litCount = i + 1;
    }
    if (litCount !== lastLitCount) {
      lastLitCount = litCount;
      for (let i = 0; i < shiftLedMats.length; i++) {
        if (i < litCount) {
          if (i < 4) shiftLedMats[i].color.setHex(0x22c55e);
          else if (i < 8) shiftLedMats[i].color.setHex(0xef4444);
          else shiftLedMats[i].color.setHex(0x38bdf8);
        } else {
          shiftLedMats[i].color.setHex(0x1f2937);
        }
      }
    }
    const drsKey = `${drsOpen ? 1 : 0}${drsAvailable ? 1 : 0}`;
    if (drsKey !== lastLedDrs) {
      lastLedDrs = drsKey;
      drsOnLedMat.color.setHex(drsOpen ? 0x10b981 : 0x064e3b);
      drsAvailLedMat.color.setHex(drsAvailable ? 0xfacc15 : 0x1f2937);
    }

    const roundedSpeed = Math.round(speedKmh);
    const roundedErs = Math.round(ersEnergy);
    if (
      roundedSpeed === lastDashSpeed &&
      gear === lastDashGear &&
      roundedErs === lastDashErs &&
      drsKey === lastDashDrs
    ) {
      return;
    }
    lastDashSpeed = roundedSpeed;
    lastDashGear = gear;
    lastDashErs = roundedErs;
    lastDashDrs = drsKey;

    dashCtx.fillStyle = '#090d14';
    dashCtx.fillRect(0, 0, 256, 128);
    dashCtx.fillStyle = '#0f172a';
    dashCtx.fillRect(14, 32, 228, 64);

    dashCtx.fillStyle = '#f8fafc';
    dashCtx.font = '800 42px "JetBrains Mono", monospace';
    dashCtx.textAlign = 'center';
    dashCtx.textBaseline = 'middle';
    dashCtx.fillText(gear === 0 ? 'N' : String(gear), 58, 66);

    dashCtx.fillStyle = '#38bdf8';
    dashCtx.font = '700 28px "JetBrains Mono", monospace';
    dashCtx.fillText(String(roundedSpeed), 144, 58);

    dashCtx.fillStyle = '#94a3b8';
    dashCtx.font = '600 10px "Plus Jakarta Sans", sans-serif';
    dashCtx.fillText('KM/H', 144, 82);

    dashCtx.fillStyle = '#facc15';
    dashCtx.font = '700 12px "JetBrains Mono", monospace';
    dashCtx.fillText(`E${roundedErs}`, 212, 54);

    dashCtx.fillStyle = drsOpen ? '#22c55e' : drsAvailable ? '#facc15' : '#475569';
    dashCtx.font = '700 12px "JetBrains Mono", monospace';
    dashCtx.fillText('DRS', 212, 78);

    dashTex.needsUpdate = true;
  };
  updateCockpitDisplay(0, 0, 0.2, 100, false, false);

  const defaultSignatureLiveryId = spec.variants[0]?.liveryId;
  const setLivery = (livery: LiveryOption) => {
    for (const pm of paintMats) {
      const origMap = originalPaintMaps.get(pm) ?? null;
      const origColor = originalPaintColors.get(pm);
      if (!isF1 && defaultSignatureLiveryId && livery.id === defaultSignatureLiveryId && origColor) {
        pm.map = origMap;
        pm.color.copy(origColor);
      } else if (origMap) {
        const tinted = getOrCreateTintedPaintTexture(eraId, origMap, livery);
        pm.map = tinted ?? origMap;
        pm.color.setHex(0xffffff);
      } else {
        pm.color.set(livery.primary);
      }
      pm.needsUpdate = true;
    }
    if (isF1) {
      for (const dm of decalMats) {
        const origMap = originalDecalMaps.get(dm) ?? null;
        const customDecal = getOrCreateCustomDecalTexture(origMap, livery);
        if (customDecal) {
          dm.map = customDecal;
          dm.color.setHex(0xffffff);
          dm.needsUpdate = true;
        }
      }
      for (const nm of numberMats) {
        const origMap = originalNumberMaps.get(nm) ?? null;
        const customNum = getOrCreateCustomNumberTexture(origMap, carNumber, livery);
        if (customNum) {
          nm.map = customNum;
          nm.color.setHex(0xffffff);
          nm.needsUpdate = true;
        }
      }
    }
  };

  const setTireCompound = (compound: TireCompound) => {
    if (!isF1) return;
    const tinted = getOrCreateCompoundSidewallTexture(originalSidewallMap, compound);
    if (!tinted) return;
    if (sidewallMat) {
      sidewallMat.map = tinted;
      sidewallMat.needsUpdate = true;
    }
    for (let i = 0; i < perWheelSidewallMats.length; i++) {
      perWheelSidewallMats[i].map = tinted;
      perWheelSidewallMats[i].needsUpdate = true;
    }
  };

  setLivery(initialLivery);
  setTireCompound('Soft');

  // Mid (~40-95m) & Far (>95m) LOD levels. The player camera stays inside the
  // near band; a second low-poly shell here reads as an older car underneath.
  const proxyPaintMat =
    paintMats[0] ??
    new THREE.MeshStandardMaterial({
      color: new THREE.Color(initialLivery.primary),
      roughness: 0.25,
      metalness: 0.35,
    });
  if (paintMats.length === 0) localMaterials.push(proxyPaintMat);
  const proxyDarkMat = new THREE.MeshStandardMaterial({ color: 0x181b22, roughness: 0.8 });
  localMaterials.push(proxyDarkMat);

  if (isRival && lod2Gltf) {
    const lod2Mats = new Map<THREE.Material, THREE.Material>();
    const lod2Root = cloneGlbSceneGraph(lod2Gltf.scene, eraId, lod2Mats, maxAnisotropy);
    lod2Mats.forEach((m) => {
      clonedMaterials.push(m);
      if (isPaintMaterialName(eraId, m.name) && (m as THREE.MeshStandardMaterial).isMeshStandardMaterial) {
        const std = m as THREE.MeshStandardMaterial;
        const tinted = getOrCreateTintedPaintTexture(eraId, std.map, initialLivery);
        if (tinted) {
          std.map = tinted;
          std.color.setHex(0xffffff);
        } else {
          std.color.set(initialLivery.primary);
        }
      }
    });
    lod2Root.traverse((obj) => {
      if (!(obj as THREE.Mesh).isMesh) return;
      const mesh = obj as THREE.Mesh;
      if (isMarkingMesh(eraId, mesh)) {
        mesh.visible = false;
      }
      mesh.castShadow = false;
      mesh.receiveShadow = false;
    });
    lod2Root.scale.setScalar(carScale);
    lod2Root.position.y = orientWrap.position.y;
    midRoot.add(lod2Root);
  } else if (isRival) {
    // Sculpted low-poly aero LOD1/LOD2 fallback so distant cars retain open-wheel/supercar profile
    const midMonocoqueGeo = new THREE.CylinderGeometry(
      isF1 ? 0.14 : 0.56,
      isF1 ? 0.30 : 0.72,
      spec.wheelbase + 0.85,
      8
    );
    midMonocoqueGeo.rotateX(Math.PI / 2);
    midMonocoqueGeo.scale(1.0, isF1 ? 0.68 : 0.55, 1.0);

    const midPodGeo = new THREE.CylinderGeometry(
      isF1 ? 0.46 : 0.76,
      isF1 ? 0.62 : 0.82,
      1.65,
      8
    );
    midPodGeo.rotateX(Math.PI / 2);
    midPodGeo.scale(1.0, isF1 ? 0.34 : 0.44, 1.0);

    const midFwGeo = new THREE.BoxGeometry(1.82 * carScale, 0.055, 0.34);
    const midRwGeo = new THREE.BoxGeometry(1.12 * carScale, 0.12, 0.30);
    const midWheelGeo = new THREE.CylinderGeometry(spec.wheelRadiusRear, spec.wheelRadiusRear, 0.35, 12);
    midWheelGeo.rotateZ(Math.PI / 2);
    localGeometries.push(midMonocoqueGeo, midPodGeo, midFwGeo, midRwGeo, midWheelGeo);

    const midBody = new THREE.Mesh(midMonocoqueGeo, proxyPaintMat);
    midBody.position.set(0, isF1 ? 0.34 : 0.50, 0.12);
    const midPods = new THREE.Mesh(midPodGeo, proxyPaintMat);
    midPods.position.set(0, isF1 ? 0.25 : 0.42, -0.18);
    midRoot.add(midBody, midPods);

    if (isF1) {
      const midFw = new THREE.Mesh(midFwGeo, proxyDarkMat);
      midFw.position.set(0, 0.13, spec.wheelbase * 0.56 + 0.18);
      const midRw = new THREE.Mesh(midRwGeo, proxyPaintMat);
      midRw.position.set(0, 0.84, -spec.wheelbase * 0.54);
      const midCowlGeo = new THREE.ConeGeometry(0.16, 1.25, 6);
      midCowlGeo.rotateX(-Math.PI / 2);
      midCowlGeo.scale(0.85, 1.4, 1.0);
      localGeometries.push(midCowlGeo);
      const midCowl = new THREE.Mesh(midCowlGeo, proxyPaintMat);
      midCowl.position.set(0, 0.58, -0.35);
      midRoot.add(midFw, midRw, midCowl);
    }
    for (const s of [-1, 1]) {
      const wf = new THREE.Mesh(midWheelGeo, proxyDarkMat);
      wf.position.set(s * spec.trackWidth * 0.88, spec.wheelRadiusFront, spec.wheelbase * 0.5);
      const wr = new THREE.Mesh(midWheelGeo, proxyDarkMat);
      wr.position.set(s * spec.trackWidth * 0.88, spec.wheelRadiusRear, -spec.wheelbase * 0.48);
      midRoot.add(wf, wr);
    }
  }

  if (isRival) {
  const farHullGeo = new THREE.CylinderGeometry(
    isF1 ? 0.34 : 0.68,
    isF1 ? 0.68 : 0.86,
    spec.wheelbase + 0.65,
    6
  );
  farHullGeo.rotateX(Math.PI / 2);
  farHullGeo.scale(1.0, isF1 ? 0.38 : 0.52, 1.0);
  const farWingGeo = new THREE.BoxGeometry(isF1 ? 1.08 * carScale : 1.5, 0.14, 0.28);
  localGeometries.push(farHullGeo, farWingGeo);
  const farBody = new THREE.Mesh(farHullGeo, proxyPaintMat);
  farBody.position.set(0, isF1 ? 0.30 : 0.48, 0);
  const farWing = new THREE.Mesh(farWingGeo, proxyDarkMat);
  farWing.position.set(0, isF1 ? 0.82 : 0.86, -spec.wheelbase * 0.52);
  farRoot.add(farBody, farWing);
  }

  const nightBeamGroup = new THREE.Group();
  const glbBeamGeo = new THREE.PlaneGeometry(5.6, 17);
  glbBeamGeo.rotateX(-Math.PI / 2);
  glbBeamGeo.translate(0, 0, 8.5);
  localGeometries.push(glbBeamGeo);
  const glbBeamTex = (() => {
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 128;
    const g = c.getContext('2d');
    if (g) {
      const grad = g.createRadialGradient(64, 114, 4, 64, 58, 62);
      grad.addColorStop(0, 'rgba(255, 245, 215, 0.72)');
      grad.addColorStop(0.45, 'rgba(255, 244, 214, 0.24)');
      grad.addColorStop(1, 'rgba(255, 244, 214, 0)');
      g.fillStyle = grad;
      g.fillRect(0, 0, 128, 128);
    }
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    localTextures.push(t);
    return t;
  })();
  const glbBeamMat = new THREE.MeshBasicMaterial({
    map: glbBeamTex,
    transparent: true,
    opacity: 0.24,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    polygonOffset: true,
    polygonOffsetFactor: -1,
  });
  localMaterials.push(glbBeamMat);
  const glbBeamMesh = new THREE.Mesh(glbBeamGeo, glbBeamMat);
  glbBeamMesh.position.set(0, 0.035, spec.wheelbase * 0.5 + 0.5);
  nightBeamGroup.add(glbBeamMesh);
  nightBeamGroup.visible = false;
  bodyTiltGroup.add(nightBeamGroup);

  const baseBodyY = bodyTiltGroup.position.y;

  return {
    group,
    eraId,
    bodyTiltGroup,
    frontLeftSteer,
    frontRightSteer,
    wheelMeshes,
    brakeDiscMats,
    ersLightMat,
    steeringWheelGroup,
    setLivery,
    setTireCompound,
    updateVisuals: (
      wheelSpinAngle,
      steerAngle,
      braking,
      nightFactor,
      pitch,
      roll,
      drsOpen = false,
      rainBlink = false,
      brakeTempC?: number | readonly number[],
      wheelLoadsN?: readonly number[],
      wheelBumpOffsetsM?: readonly number[],
      rideHeightDeltaM = 0,
      lateralSlipNorm?: number | readonly number[]
    ) => {
      frontLeftSteer.rotation.y = steerAngle;
      frontRightSteer.rotation.y = steerAngle;
      steeringWheelGroup.rotation.z = -steerAngle * 2.1;

      for (let i = 0; i < wheelSpinGroups.length; i++) {
        wheelSpinGroups[i].rotation.x = wheelSpinAngle;
        const uList = wheelTireDeformUniforms[i];
        if (uList && uList.length > 0) {
          const loadN = wheelLoadsN && i < wheelLoadsN.length ? wheelLoadsN[i] : 1950;
          const slipVal = Array.isArray(lateralSlipNorm)
            ? lateralSlipNorm[i] ?? lateralSlipNorm[0] ?? 0
            : (lateralSlipNorm as number | undefined) ?? 0;
          const cp = computeTireContactPatchParams(loadN, slipVal);
          for (let k = 0; k < uList.length; k++) {
            const u = uList[k];
            u.uWheelSpinAngle.value = wheelSpinAngle;
            u.uVerticalCompress.value = THREE.MathUtils.lerp(u.uVerticalCompress.value, cp.verticalCompressM, 0.35);
            u.uSidewallBulge.value = THREE.MathUtils.lerp(u.uSidewallBulge.value, cp.sidewallBulgeM, 0.35);
            u.uLateralShift.value = THREE.MathUtils.lerp(u.uLateralShift.value, cp.lateralShiftM, 0.35);
          }
        }
      }
      if (wheelBumpOffsetsM) {
        for (let i = 0; i < uprightGroups.length && i < wheelBumpOffsetsM.length; i++) {
          const u = uprightGroups[i];
          const targetY = u.baseY + Math.max(-0.015, Math.min(0.095, wheelBumpOffsetsM[i]));
          u.group.position.y = THREE.MathUtils.lerp(u.group.position.y, targetY, 0.38);
        }
      }

      bodyTiltGroup.position.y = THREE.MathUtils.lerp(
        bodyTiltGroup.position.y,
        baseBodyY + Math.max(-0.022, Math.min(0.018, rideHeightDeltaM)),
        0.24
      );
      bodyTiltGroup.rotation.x = pitch;
      bodyTiltGroup.rotation.z = roll;

      if (drsPivot) {
        drsPivot.rotation.x = THREE.MathUtils.lerp(drsPivot.rotation.x, drsOpen ? -0.44 : 0, 0.25);
      }
      if (frontActivePivot) {
        frontActivePivot.rotation.x = THREE.MathUtils.lerp(frontActivePivot.rotation.x, drsOpen ? -0.18 : 0.04, 0.25);
      }

      const beamOn = nightFactor > 0.32;
      nightBeamGroup.visible = beamOn;
      if (beamOn) {
        glbBeamMat.opacity = Math.min(0.14, (nightFactor - 0.25) * 0.16);
      }

      const pulse = braking || nightFactor > 0.3 || rainBlink ? 1.0 : 0.18;
      const tailEmissive = (braking ? 3.8 : rainBlink ? 3.2 : 0.45 + nightFactor * 2.2) * pulse;
      ersLightMat.emissiveIntensity = tailEmissive;
      for (let i = 0; i < brakeLightMats.length; i++) {
        brakeLightMats[i].emissiveIntensity = tailEmissive;
      }

      if (ersGlowSprite) {
        const glowActive = braking || rainBlink || nightFactor > 0.35;
        (ersGlowSprite.material as THREE.SpriteMaterial).opacity = glowActive
          ? braking
            ? 0.72
            : rainBlink
              ? 0.65
              : 0.32
          : 0.08;
      }

      for (let i = 0; i < brakeDiscMats.length; i++) {
        const tempForAxle = Array.isArray(brakeTempC)
          ? i === 0
            ? (brakeTempC[0] + (brakeTempC[1] ?? brakeTempC[0])) * 0.5
            : ((brakeTempC[2] ?? brakeTempC[0]) + (brakeTempC[3] ?? brakeTempC[0])) * 0.5
          : (brakeTempC as number | undefined) ?? (braking ? 760 : 260);
        const targetGlow = computeBrakeGlowIntensity(tempForAxle, braking) * (1 + nightFactor * 0.35);
        brakeDiscMats[i].emissiveIntensity = THREE.MathUtils.lerp(
          brakeDiscMats[i].emissiveIntensity,
          targetGlow,
          0.22
        );
      }
    },
    updateCockpitDisplay,
    dispose: () => {
      localTextures.forEach((t) => t.dispose());
      localGeometries.forEach((g) => g.dispose());
      localMaterials.forEach((m) => m.dispose());
      clonedMaterials.forEach((m) => m.dispose());
    },
  };
}
