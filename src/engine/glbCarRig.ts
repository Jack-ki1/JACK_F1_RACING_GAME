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
  '2026': '/models/car_own_ip_lod0.glb',
  'f1-2007': '/models/lc_f1_2007.glb',
  lmdh: '/models/lc_lmdh.glb',
  'gt3-evo': '/models/lc_gt3_evo.glb',
  'fwd-touring': '/models/lc_fwd_cup.glb',
  ferrari: '/models/ferrari_f40.glb',
  porsche: '/models/porsche_911.glb',
  mclaren: '/models/lamborghini.glb',
  bmw: '/models/bmw_m3_e30.glb',
  valkyrie: '/models/concept_gt.glb',
};

export function hasGlbAssetForEra(eraId: CarEraId): boolean {
  return Boolean(CAR_GLB_URLS[eraId]);
}

const cachedGlbPromises = new Map<string, Promise<GLTF>>();
const tintedPaintCache = new Map<string, THREE.CanvasTexture>();
const tintedSidewallCache = new Map<TireCompound, THREE.CanvasTexture>();
const customDecalCache = new Map<string, THREE.CanvasTexture>();
const customNumberCache = new Map<string, THREE.CanvasTexture>();
const ownIpSidepodDecalCache = new Map<string, THREE.CanvasTexture>();
const ownIpNumberCache = new Map<string, THREE.CanvasTexture>();
const ownIpWingSignCache = new Map<string, THREE.CanvasTexture>();
const ownIpDriverTagCache = new Map<string, THREE.CanvasTexture>();

let sharedKtx2Loader: KTX2Loader | null = null;
let sharedDracoLoader: DRACOLoader | null = null;
let cachedManifestPromise: Promise<CarLodManifest | null> | null = null;

/**
 * Registers WebGLRenderer capability support for KTX2 Basis UASTC/ETC1S texture transcoding.
 */
export function registerGlbRenderer(renderer: THREE.WebGLRenderer): void {
  try {
    void MeshoptDecoder.ready;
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

async function resolveGlbCandidateUrls(eraId: CarEraId, lodLevel: CarGlbLodLevel): Promise<string[]> {
  const shippedUrl = CAR_GLB_URLS[eraId];
  if (!shippedUrl) return [];
  if (eraId === '2026') {
    const lodUrl = `/models/car_own_ip_${lodLevel}.glb`;
    return lodUrl === shippedUrl ? [shippedUrl] : [lodUrl, shippedUrl];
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
  void MeshoptDecoder.ready;
  const res = await fetch(url, { cache: 'force-cache' });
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
    await MeshoptDecoder.ready;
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

  void MeshoptDecoder.ready;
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

let backgroundWarmStarted = false;
const VISIBLE_GARAGE_ERAS: CarEraId[] = [
  '2026',
  'f1-2007',
  'lmdh',
  'gt3-evo',
  'fwd-touring',
  'ferrari',
  'porsche',
  'mclaren',
  'bmw',
];

/**
 * Sequentially warms visible car GLBs during browser idle windows so switching cars
 * in the 3D Garage or starting a race feels instantaneous without starving startup.
 */
export function preloadVisibleGarageCars(priorityEra: CarEraId = '2026'): void {
  if (typeof window === 'undefined' || typeof fetch !== 'function') return;
  if (backgroundWarmStarted) {
    if (hasGlbAssetForEra(priorityEra)) {
      void preloadCarGlb(priorityEra, 'lod0').catch(() => {});
    }
    return;
  }
  backgroundWarmStarted = true;

  const queue: CarEraId[] = [
    priorityEra,
    ...VISIBLE_GARAGE_ERAS.filter((era) => era !== priorityEra),
  ].filter((era) => hasGlbAssetForEra(era));

  // Warm the priority car immediately and batch remaining cars in parallel (3 at a time)
  const warmBatch = (startIdx: number) => {
    if (startIdx >= queue.length) return;
    const batch = queue.slice(startIdx, startIdx + 3);
    void Promise.allSettled(batch.map((era) => preloadCarGlb(era, 'lod0'))).finally(() => {
      warmBatch(startIdx + 3);
    });
  };

  warmBatch(0);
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

function getOrCreateOwnIpSidepodDecalTexture(livery: LiveryOption): THREE.CanvasTexture | null {
  const key = `${livery.id}:${livery.primary}:${livery.secondary}:${livery.accent}`;
  const existing = ownIpSidepodDecalCache.get(key);
  if (existing) return existing;

  const profile = getDeviceProfile();
  const w = profile.isMobileOrTablet ? 512 : 1024;
  const h = profile.isMobileOrTablet ? 128 : 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.clearRect(0, 0, w, h);

  // Diagonal livery speed chevrons
  ctx.fillStyle = livery.secondary || '#0f172a';
  ctx.beginPath();
  ctx.moveTo(w * 0.04, h * 0.08);
  ctx.lineTo(w * 0.34, h * 0.08);
  ctx.lineTo(w * 0.25, h * 0.92);
  ctx.lineTo(w * 0.00, h * 0.92);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = livery.accent || '#f8fafc';
  ctx.beginPath();
  ctx.moveTo(w * 0.355, h * 0.08);
  ctx.lineTo(w * 0.395, h * 0.08);
  ctx.lineTo(w * 0.305, h * 0.92);
  ctx.lineTo(w * 0.265, h * 0.92);
  ctx.closePath();
  ctx.fill();

  // Horizontal technical pinstripe
  ctx.fillStyle = livery.accent || '#f8fafc';
  ctx.fillRect(w * 0.36, h * 0.72, w * 0.58, h * 0.06);

  // Primary original-IP sponsor wordmark with subtle dark halo for legibility on light/dark paint
  ctx.save();
  ctx.font = `900 ${Math.round(h * 0.32)}px "Plus Jakarta Sans", sans-serif`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.lineWidth = Math.max(4, h * 0.032);
  ctx.strokeStyle = 'rgba(5, 8, 15, 0.72)';
  ctx.strokeText('VELOCE AERO', w * 0.39, h * 0.44);
  ctx.fillStyle = '#f8fafc';
  ctx.fillText('VELOCE AERO', w * 0.39, h * 0.44);
  ctx.restore();

  // Secondary micro sponsor lockup
  ctx.font = `800 ${Math.round(h * 0.13)}px "JetBrains Mono", monospace`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = 'rgba(248, 250, 252, 0.92)';
  ctx.fillText('KINETIC EV  •  CHRONO TIME', w * 0.40, h * 0.86);

  // FIA-style high-voltage safety triangle badge near intake edge
  ctx.fillStyle = '#facc15';
  ctx.beginPath();
  ctx.moveTo(w * 0.13, h * 0.26);
  ctx.lineTo(w * 0.18, h * 0.66);
  ctx.lineTo(w * 0.08, h * 0.66);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = '#dc2626';
  ctx.lineWidth = Math.max(3, h * 0.022);
  ctx.stroke();
  ctx.fillStyle = '#0f172a';
  ctx.font = `900 ${Math.round(h * 0.20)}px "JetBrains Mono", monospace`;
  ctx.textAlign = 'center';
  ctx.fillText('E', w * 0.13, h * 0.56);

  const outTex = new THREE.CanvasTexture(canvas);
  outTex.colorSpace = THREE.SRGBColorSpace;
  outTex.flipY = false;
  outTex.anisotropy = getRecommendedAnisotropy(8, profile);
  outTex.needsUpdate = true;
  ownIpSidepodDecalCache.set(key, outTex);
  return outTex;
}

function getOrCreateOwnIpNumberTexture(carNumber: string, livery: LiveryOption): THREE.CanvasTexture | null {
  const key = `${carNumber}:${livery.accent}:${livery.secondary}`;
  const existing = ownIpNumberCache.get(key);
  if (existing) return existing;

  const profile = getDeviceProfile();
  const size = profile.isMobileOrTablet ? 256 : 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.clearRect(0, 0, size, size);

  // Backing dark motorsport diamond strip for sharp contrast over any chassis color
  ctx.fillStyle = 'rgba(15, 23, 42, 0.72)';
  ctx.beginPath();
  ctx.moveTo(size * 0.18, size * 0.12);
  ctx.lineTo(size * 0.90, size * 0.12);
  ctx.lineTo(size * 0.80, size * 0.88);
  ctx.lineTo(size * 0.08, size * 0.88);
  ctx.closePath();
  ctx.fill();

  ctx.strokeStyle = livery.accent || '#f8fafc';
  ctx.lineWidth = Math.max(4, size * 0.022);
  ctx.stroke();

  // Accent corner speed slash
  ctx.fillStyle = livery.accent || '#38bdf8';
  ctx.fillRect(size * 0.16, size * 0.78, size * 0.62, size * 0.045);

  // Bold italicized racing number
  ctx.save();
  ctx.translate(size * 0.49, size * 0.47);
  ctx.transform(1, 0, -0.14, 1, 0, 0);
  ctx.font = `900 ${Math.round(size * 0.56)}px "JetBrains Mono", monospace`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineWidth = Math.max(6, size * 0.032);
  ctx.strokeStyle = 'rgba(5, 8, 15, 0.85)';
  const label = String(carNumber);
  ctx.strokeText(label, 0, 0);
  ctx.fillStyle = '#f8fafc';
  ctx.fillText(label, 0, 0);
  ctx.restore();

  const outTex = new THREE.CanvasTexture(canvas);
  outTex.colorSpace = THREE.SRGBColorSpace;
  outTex.flipY = false;
  outTex.anisotropy = getRecommendedAnisotropy(8, profile);
  outTex.needsUpdate = true;
  ownIpNumberCache.set(key, outTex);
  return outTex;
}

function getOrCreateOwnIpWingSignTexture(livery: LiveryOption): THREE.CanvasTexture | null {
  const key = `${livery.id}:${livery.accent}:${livery.secondary}`;
  const existing = ownIpWingSignCache.get(key);
  if (existing) return existing;

  const profile = getDeviceProfile();
  const w = profile.isMobileOrTablet ? 512 : 1024;
  const h = profile.isMobileOrTablet ? 128 : 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.clearRect(0, 0, w, h);

  // Subtle translucent rear wing plate band
  ctx.fillStyle = 'rgba(9, 13, 20, 0.86)';
  ctx.fillRect(w * 0.02, h * 0.14, w * 0.96, h * 0.72);

  // Top & bottom accent pinstripes
  ctx.fillStyle = livery.accent || '#facc15';
  ctx.fillRect(w * 0.02, h * 0.14, w * 0.96, h * 0.09);
  ctx.fillRect(w * 0.02, h * 0.77, w * 0.96, h * 0.09);

  // Bold high-contrast chase-camera readable original-IP sponsor text
  ctx.fillStyle = '#f8fafc';
  ctx.font = `900 ${Math.round(h * 0.44)}px "Plus Jakarta Sans", sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('APEX OIL', w * 0.50, h * 0.51);

  const outTex = new THREE.CanvasTexture(canvas);
  outTex.colorSpace = THREE.SRGBColorSpace;
  outTex.flipY = false;
  outTex.anisotropy = getRecommendedAnisotropy(8, profile);
  outTex.needsUpdate = true;
  ownIpWingSignCache.set(key, outTex);
  return outTex;
}

function getOrCreateOwnIpDriverTagTexture(carNumber: string, livery: LiveryOption): THREE.CanvasTexture | null {
  const key = `${carNumber}:${livery.id}:${livery.accent}`;
  const existing = ownIpDriverTagCache.get(key);
  if (existing) return existing;

  const profile = getDeviceProfile();
  const w = profile.isMobileOrTablet ? 256 : 512;
  const h = profile.isMobileOrTablet ? 64 : 128;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.clearRect(0, 0, w, h);

  ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
  ctx.fillRect(0, h * 0.14, w, h * 0.72);
  ctx.fillStyle = livery.accent || '#38bdf8';
  ctx.fillRect(0, h * 0.14, w * 0.06, h * 0.72);
  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(w * 0.06, h * 0.14, w * 0.03, h * 0.72);

  ctx.fillStyle = '#f8fafc';
  ctx.font = `800 ${Math.round(h * 0.36)}px "JetBrains Mono", monospace`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(`JR-26  #${carNumber}`, w * 0.14, h * 0.51);

  const outTex = new THREE.CanvasTexture(canvas);
  outTex.colorSpace = THREE.SRGBColorSpace;
  outTex.flipY = false;
  outTex.anisotropy = getRecommendedAnisotropy(8, profile);
  outTex.needsUpdate = true;
  ownIpDriverTagCache.set(key, outTex);
  return outTex;
}

function getOrCreateCompoundSidewallTexture(
  originalTex: THREE.Texture | null,
  compound: TireCompound,
  fallbackSidewallTex?: THREE.Texture | null
): THREE.Texture | null {
  const existing = tintedSidewallCache.get(compound);
  if (existing) return existing;

  const profile = getDeviceProfile();
  const hex = compound === 'Soft' ? '#ef4444' : compound === 'Medium' ? '#facc15' : '#f8fafc';

  if (!originalTex) {
    const size = profile.isMobileOrTablet ? 256 : 512;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    const srcImg = fallbackSidewallTex ? getImageSourceFromTexture(fallbackSidewallTex) : null;
    if (srcImg) {
      // Composite 2026 chequered-flag PRISMA / P-SPEC sidewall artwork and tint bright markings by compound
      ctx.drawImage(srcImg, 0, 0, size, size);
      const imgData = ctx.getImageData(0, 0, size, size);
      const d = imgData.data;
      const col = new THREE.Color(hex);
      const cr = col.r;
      const cg = col.g;
      const cb = col.b;
      for (let i = 0; i < d.length; i += 4) {
        const lum = Math.max(d[i], d[i + 1], d[i + 2]);
        if (lum > 140) {
          d[i] = Math.round(d[i] * cr);
          d[i + 1] = Math.round(d[i + 1] * cg);
          d[i + 2] = Math.round(d[i + 2] * cb);
        }
      }
      ctx.putImageData(imgData, 0, 0);
    } else {
      ctx.fillStyle = '#14161a';
      ctx.fillRect(0, 0, size, size);
      const cx = size * 0.5;
      const cy = size * 0.5;
      ctx.strokeStyle = hex;
      ctx.lineWidth = Math.max(4, size * 0.028);
      ctx.beginPath();
      ctx.arc(cx, cy, size * 0.39, -0.52, 0.52);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(cx, cy, size * 0.39, Math.PI - 0.52, Math.PI + 0.52);
      ctx.stroke();
      // Curved original-IP PRISMA / P-SPEC lettering fallback
      const drawArc = (word: string, startRad: number) => {
        ctx.save();
        ctx.translate(cx, cy);
        ctx.fillStyle = hex;
        ctx.font = `900 ${Math.round(size * 0.045)}px "Plus Jakarta Sans", sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        const mid = (word.length - 1) * 0.5;
        for (let ci = 0; ci < word.length; ci++) {
          ctx.save();
          ctx.rotate(startRad + (ci - mid) * 0.13);
          ctx.translate(0, -size * 0.39);
          ctx.fillText(word[ci], 0, 0);
          ctx.restore();
        }
        ctx.restore();
      };
      drawArc('PRISMA', 0);
      drawArc('P-SPEC', Math.PI);
    }

    const outTex = new THREE.CanvasTexture(canvas);
    outTex.colorSpace = THREE.SRGBColorSpace;
    outTex.flipY = false;
    outTex.anisotropy = getRecommendedAnisotropy(8, profile);
    outTex.needsUpdate = true;
    tintedSidewallCache.set(compound, outTex);
    return outTex;
  }

  const srcImg = getImageSourceFromTexture(originalTex);
  if (!srcImg) return originalTex;

  const size = profile.isMobileOrTablet ? 512 : 1024;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return originalTex;

  ctx.drawImage(srcImg, 0, 0, size, size);
  const imgData = ctx.getImageData(0, 0, size, size);
  const d = imgData.data;

  const col = new THREE.Color(hex);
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
const OWN_IP_RIG = getCarRigConfig('own_ip');
const HIDDEN_MARKING_MATERIAL_NAMES = new Set(
  DEFAULT_F1_RIG.hiddenMarkingMaterials ?? ['APXGP_decals', 'APXGP_number', 'APXGP_sw_decals']
);

function isPaintMaterialName(eraId: CarEraId, matName: string): boolean {
  const n = matName.toLowerCase();
  if (eraId === '2026') {
    return matName === OWN_IP_RIG.materials.paint || matName === DEFAULT_F1_RIG.materials.paint;
  }
  if (eraId === 'f1-2007') {
    return matName === 'paint_000';
  }
  if (eraId === 'lmdh') {
    return matName === 'paint_primary' || matName === 'paint_secondary';
  }
  if (eraId === 'gt3-evo') {
    return matName === 'MI_Mercedes_AMG_GT3_Evo_Livery';
  }
  if (eraId === 'fwd-touring') {
    return matName === 'liana_body_paint';
  }
  if (eraId === 'ferrari') return matName === 'material' || matName === 'Body_Color';
  if (eraId === 'porsche') return n === 'paint' || n === 'paint-0' || n === 'coat';
  if (eraId === 'mclaren') return matName === 'Body' || matName === 'Material.002' || matName === 'Vehicle_Exterior_mm_ext';
  if (eraId === 'bmw') return matName === 'Material.001';
  if (eraId === 'valkyrie') {
    return matName === 'Paint 1 Carmine' || matName === 'Paint 2 Carmine' || matName === 'EXT_CARPAINT';
  }
  return n.includes('paint') || n === 'body_color';
}

function isGlassMaterialName(eraId: CarEraId, matName: string): boolean {
  const n = matName.toLowerCase();
  if (eraId === 'bmw') {
    return (
      matName === 'Material' ||
      matName === 'Material.005' ||
      matName === 'Material.011' ||
      matName === 'Material.022' ||
      n.includes('glass')
    );
  }
  return n.includes('glass') || n.includes('window') || n.includes('windshield');
}

function isBrakeLightMaterialName(eraId: CarEraId, matName: string): boolean {
  const n = matName.toLowerCase();
  if (eraId === '2026') {
    return matName === OWN_IP_RIG.materials.rearLight || matName === DEFAULT_F1_RIG.materials.rearLight;
  }
  if (eraId === 'f1-2007') return matName === 'light_007';
  if (eraId === 'lmdh') return /^light_00[1-4]$/.test(matName);
  if (eraId === 'gt3-evo') {
    return matName === 'MI_Mercedes_AMG_GT3_Evo_Interactive_Lights' || matName === 'MI_Mercedes_AMG_GT3_Evo_Lights';
  }
  if (eraId === 'fwd-touring') return matName === 'tail_light';
  if (eraId === 'ferrari') return matName === 'super_brakelight' || matName === 'Taillight_Glass' || matName === 'Turn_Signal_LED';
  if (eraId === 'porsche') return n === 'lights' || n === '930_lights';
  if (eraId === 'mclaren') return matName === 'Red_Lights' || matName === 'Vehicle_Exterior_mm_lights';
  if (eraId === 'bmw') return matName === 'Material.014';
  if (eraId === 'valkyrie') {
    return matName === 'Brakelight' || matName === 'EXT_GLASS_LIGHTS_RED' || matName === 'EXT_PANEL_LED';
  }
  return n.includes('taillight') || n.includes('rear_light') || n.includes('lights_red');
}

function isDiscMaterialName(eraId: CarEraId, matName: string): boolean {
  const n = matName.toLowerCase();
  if (eraId === '2026') {
    return matName === OWN_IP_RIG.materials.brakeDisc || matName === DEFAULT_F1_RIG.materials.brakeDisc;
  }
  if (eraId === 'gt3-evo') return matName === 'MI_Mercedes_AMG_GT3_Evo_Brake_Disc_Inst';
  if (eraId === 'fwd-touring') return matName === 'brake_disc';
  if (eraId === 'ferrari') return matName === 'F40_Brake';
  if (eraId === 'mclaren') return matName === 'Brake_disk' || matName === 'Vehicle_Exterior_mm_rotor';
  if (eraId === 'bmw') return matName === 'brake_disc' || matName === 'brake_disc1';
  if (eraId === 'valkyrie') return matName === 'Disc' || matName === 'BRAKE_DISC';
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

  if (eraId === 'f1-2007') {
    let cur: THREE.Object3D | null = mesh;
    while (cur) {
      if (cur.name.includes('early_model')) return true;
      cur = cur.parent;
    }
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
            roughness: eraId === '2026' ? 0.12 : 0.15,
            metalness: eraId === '2026' ? 0.48 : 0.46,
            clearcoat: 1.0,
            clearcoatRoughness: 0.04,
            envMapIntensity: 1.72,
          };
          if (srcStd.map) physOpts.map = srcStd.map;
          if (srcStd.normalMap) physOpts.normalMap = srcStd.normalMap;
          if (srcStd.normalScale) physOpts.normalScale = srcStd.normalScale.clone();
          if (srcStd.roughnessMap) physOpts.roughnessMap = srcStd.roughnessMap;
          if (srcStd.metalnessMap) physOpts.metalnessMap = srcStd.metalnessMap;
          if (srcStd.aoMap) physOpts.aoMap = srcStd.aoMap;
          cloned = new THREE.MeshPhysicalMaterial(physOpts);
        } else if (
          eraId === '2026' &&
          (mat.name === 'carbon' || mat.name === 'APXGP_carbon') &&
          isDesktop &&
          (mat as THREE.MeshStandardMaterial).isMeshStandardMaterial
        ) {
          const srcStd = mat as THREE.MeshStandardMaterial;
          const physOpts: THREE.MeshPhysicalMaterialParameters = {
            name: srcStd.name,
            color: srcStd.color.clone(),
            roughness: 1.0,
            metalness: 0.30,
            clearcoat: 0.58,
            clearcoatRoughness: 0.16,
            envMapIntensity: 1.55,
          };
          if (srcStd.map) physOpts.map = srcStd.map;
          if (srcStd.normalMap) physOpts.normalMap = srcStd.normalMap;
          if (srcStd.normalScale) physOpts.normalScale = srcStd.normalScale.clone();
          if (srcStd.roughnessMap) physOpts.roughnessMap = srcStd.roughnessMap;
          if (srcStd.metalnessMap) physOpts.metalnessMap = srcStd.metalnessMap;
          if (srcStd.aoMap) physOpts.aoMap = srcStd.aoMap;
          cloned = new THREE.MeshPhysicalMaterial(physOpts);
        } else if (
          eraId === '2026' &&
          isGlassMaterialName(eraId, mat.name) &&
          isDesktop &&
          (mat as THREE.MeshStandardMaterial).isMeshStandardMaterial
        ) {
          const srcStd = mat as THREE.MeshStandardMaterial;
          const physOpts: THREE.MeshPhysicalMaterialParameters = {
            name: srcStd.name,
            color: srcStd.color.clone(),
            roughness: 0.04,
            metalness: 0.88,
            clearcoat: 1.0,
            clearcoatRoughness: 0.03,
            iridescence: 0.55,
            iridescenceIOR: 1.4,
            envMapIntensity: 1.65,
          };
          if (srcStd.map) physOpts.map = srcStd.map;
          if (srcStd.normalMap) physOpts.normalMap = srcStd.normalMap;
          if (srcStd.roughnessMap) physOpts.roughnessMap = srcStd.roughnessMap;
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

type WheelCornerKey = 'FL' | 'FR' | 'RL' | 'RR';

/**
 * Splits one or more multi-corner combined meshes (whose triangles span left/right and/or front/rear)
 * around `(midX, midZ)` into independent per-corner Groups in `carRoot` space so all 4 corners can
 * spin and front wheels can steer independently.
 */
function rotateGroupGeometriesAroundY(
  group: THREE.Object3D | null,
  pivot: THREE.Vector3,
  angleRad: number
): void {
  if (!group || Math.abs(angleRad) < 1e-5) return;
  const _m = new THREE.Matrix4()
    .makeTranslation(pivot.x, pivot.y, pivot.z)
    .multiply(new THREE.Matrix4().makeRotationY(angleRad))
    .multiply(new THREE.Matrix4().makeTranslation(-pivot.x, -pivot.y, -pivot.z));
  group.traverse((obj) => {
    if (!(obj as THREE.Mesh).isMesh) return;
    const g = (obj as THREE.Mesh).geometry;
    g.applyMatrix4(_m);
    g.computeBoundingBox();
    g.computeBoundingSphere();
  });
}

function splitMeshesByWheelQuadrant(
  sourceNodes: THREE.Object3D[],
  carRoot: THREE.Object3D,
  localGeometries: THREE.BufferGeometry[],
  prefix: string,
  boundsReferenceNodes?: THREE.Object3D[]
): Record<WheelCornerKey, THREE.Group | null> {
  carRoot.updateMatrixWorld(true);
  const invRoot = new THREE.Matrix4().copy(carRoot.matrixWorld).invert();
  const toRoot = new THREE.Matrix4();
  const vPos = new THREE.Vector3();

  const sourceMeshes: THREE.Mesh[] = [];
  for (const root of sourceNodes) {
    root.traverse((c) => {
      if ((c as THREE.Mesh).isMesh && c.visible) {
        const m = c as THREE.Mesh;
        if (!sourceMeshes.includes(m)) sourceMeshes.push(m);
      }
    });
  }
  if (sourceMeshes.length === 0) {
    return { FL: null, FR: null, RL: null, RR: null };
  }

  const boundMeshes: THREE.Mesh[] = [];
  if (boundsReferenceNodes && boundsReferenceNodes.length > 0) {
    for (const root of boundsReferenceNodes) {
      root.traverse((c) => {
        if ((c as THREE.Mesh).isMesh && c.visible) {
          const m = c as THREE.Mesh;
          if (!boundMeshes.includes(m)) boundMeshes.push(m);
        }
      });
    }
  }
  const refList = boundMeshes.length > 0 ? boundMeshes : sourceMeshes;

  // Determine bounding center across candidate wheel meshes in carRoot space
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  const cornerBox = new THREE.Box3();
  const boxCenter = new THREE.Vector3();
  for (const m of refList) {
    cornerBox.setFromObject(m);
    cornerBox.getCenter(boxCenter);
    carRoot.worldToLocal(boxCenter);
    const pts = [
      new THREE.Vector3(cornerBox.min.x, cornerBox.min.y, cornerBox.min.z),
      new THREE.Vector3(cornerBox.max.x, cornerBox.max.y, cornerBox.max.z),
    ];
    for (const pt of pts) {
      carRoot.worldToLocal(pt);
      minX = Math.min(minX, pt.x);
      maxX = Math.max(maxX, pt.x);
      minZ = Math.min(minZ, pt.z);
      maxZ = Math.max(maxZ, pt.z);
    }
  }
  const midX = Number.isFinite(minX) ? (minX + maxX) * 0.5 : 0;
  const midZ = Number.isFinite(minZ) ? (minZ + maxZ) * 0.5 : 0;

  const groups: Record<WheelCornerKey, THREE.Group> = {
    FL: new THREE.Group(),
    FR: new THREE.Group(),
    RL: new THREE.Group(),
    RR: new THREE.Group(),
  };
  groups.FL.name = `${prefix}_FL`;
  groups.FR.name = `${prefix}_FR`;
  groups.RL.name = `${prefix}_RL`;
  groups.RR.name = `${prefix}_RR`;

  for (const srcMesh of sourceMeshes) {
    const baseGeom = srcMesh.geometry.index ? srcMesh.geometry.toNonIndexed() : srcMesh.geometry;
    const posAttr = baseGeom.attributes.position;
    if (!posAttr || posAttr.count < 3) continue;

    toRoot.multiplyMatrices(invRoot, srcMesh.matrixWorld);
    const triCount = Math.floor(posAttr.count / 3);
    const buckets: Record<WheelCornerKey, number[]> = { FL: [], FR: [], RL: [], RR: [] };

    for (let t = 0; t < triCount; t++) {
      const i0 = t * 3;
      let cx = 0;
      let cz = 0;
      for (let k = 0; k < 3; k++) {
        vPos.fromBufferAttribute(posAttr, i0 + k).applyMatrix4(toRoot);
        cx += vPos.x;
        cz += vPos.z;
      }
      cx /= 3;
      cz /= 3;
      const key: WheelCornerKey = `${cz >= midZ ? 'F' : 'R'}${cx >= midX ? 'L' : 'R'}` as WheelCornerKey;
      buckets[key].push(i0, i0 + 1, i0 + 2);
    }

    for (const key of ['FL', 'FR', 'RL', 'RR'] as WheelCornerKey[]) {
      const indices = buckets[key];
      if (indices.length === 0) continue;
      const g = new THREE.BufferGeometry();
      for (const attrName of Object.keys(baseGeom.attributes)) {
        const srcAttr = baseGeom.attributes[attrName] as THREE.BufferAttribute;
        const itemSize = srcAttr.itemSize;
        const arr = new Float32Array(indices.length * itemSize);
        for (let i = 0; i < indices.length; i++) {
          const vi = indices[i];
          if (srcAttr.normalized) {
            arr[i * itemSize] = srcAttr.getX(vi);
            if (itemSize > 1) arr[i * itemSize + 1] = srcAttr.getY(vi);
            if (itemSize > 2) arr[i * itemSize + 2] = srcAttr.getZ(vi);
            if (itemSize > 3) arr[i * itemSize + 3] = srcAttr.getW(vi);
          } else {
            for (let c = 0; c < itemSize; c++) {
              arr[i * itemSize + c] = srcAttr.array[vi * itemSize + c];
            }
          }
        }
        g.setAttribute(attrName, new THREE.BufferAttribute(arr, itemSize, false));
      }
      g.applyMatrix4(toRoot);
      g.computeBoundingBox();
      g.computeBoundingSphere();
      localGeometries.push(g);

      const m = new THREE.Mesh(g, srcMesh.material);
      m.name = `${srcMesh.name}_${key}`;
      m.castShadow = srcMesh.castShadow;
      groups[key].add(m);
    }

    if (baseGeom !== srcMesh.geometry) {
      baseGeom.dispose();
    }
    srcMesh.visible = false;
  }

  const out: Record<WheelCornerKey, THREE.Group | null> = { FL: null, FR: null, RL: null, RR: null };
  for (const key of ['FL', 'FR', 'RL', 'RR'] as WheelCornerKey[]) {
    if (groups[key].children.length > 0) {
      carRoot.add(groups[key]);
      out[key] = groups[key];
    }
  }
  return out;
}

const _box = new THREE.Box3();
const _center = new THREE.Vector3();
const _size = new THREE.Vector3();
const _tmpVec = new THREE.Vector3();

const SUPERCAR_LENGTH_BY_ERA: Partial<Record<CarEraId, number>> = {
  'f1-2007': 4.58,
  lmdh: 5.05,
  'gt3-evo': 4.65,
  'fwd-touring': 4.33,
  ferrari: 4.36,
  porsche: 4.29,
  mclaren: 4.84,
  bmw: 4.36,
  valkyrie: 4.65,
};

/**
 * All shipped GLB models are normalized to face +Z forward (headlights +Z, taillights -Z).
 */
const ROAD_CAR_YAW: Partial<Record<CarEraId, number>> = {};

export async function createGlbF1CarRig(
  initialLivery: LiveryOption,
  textures: ProceduralTexturePack,
  eraId: CarEraId = '2026',
  maxAnisotropy = 8,
  isRival = false,
  carNumber = '26',
  mergeStaticMeshes = true
): Promise<F1CarRig> {
  const isF1 = eraId === '2026';
  const nearLodLevel: CarGlbLodLevel = isRival ? 'lod1' : 'lod0';
  // Start GLB fetch immediately in parallel with manifest lookup for rival 2026 LOD2
  const nearPromise = preloadCarGlb(eraId, nearLodLevel);
  const lod2Promise =
    isRival && isF1
      ? fetchLodManifest().then((m) => (m?.lod2 ? preloadCarGlb(eraId, 'lod2').catch(() => null) : null))
      : Promise.resolve(null);
  const [gltf, lod2Gltf] = await Promise.all([nearPromise, lod2Promise]);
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
  const f1Rig = isF1 ? OWN_IP_RIG : getCarRigConfig(getCarSpec(eraId).rigConfigId);
  const deviceProfile = getDeviceProfile();
  const bodyShadowKeywords = isF1
    ? (f1Rig.shadowNodeKeywords ?? ['MONOCOQUE', 'NOSE_CONE', 'SIDEPOD', 'ENGINE_COVER', 'FWING', 'RWING', 'TYRE_'])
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
    const materialIsShadow = matList.some(
      (m) =>
        /shadow|floorcard|groundplane/i.test(m?.name ?? '') ||
        (eraId === 'porsche' && m?.name === 'material_0')
    );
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
    isF1 ? 2.48 * carScale : _size.x * 1.20,
    isF1 ? 5.65 * carScale : _size.z * 1.14
  );
  shadowGeo.rotateX(-Math.PI / 2);
  localGeometries.push(shadowGeo);
  const shadowMat = new THREE.MeshBasicMaterial({
    map: textures.contactShadowMap,
    transparent: true,
    opacity: 0.86,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -2,
  });
  localMaterials.push(shadowMat);
  const contactShadow = new THREE.Mesh(shadowGeo, shadowMat);
  contactShadow.position.set(0, 0.022, isF1 ? 0.14 * carScale : 0);
  group.add(contactShadow);

  const paintMats: THREE.MeshStandardMaterial[] = [];
  const accentMats: THREE.MeshStandardMaterial[] = [];
  const decalMats: THREE.MeshStandardMaterial[] = [];
  const numberMats: THREE.MeshStandardMaterial[] = [];
  const ownIpSidepodDecalMats: THREE.MeshStandardMaterial[] = [];
  const ownIpNumberMats: THREE.MeshStandardMaterial[] = [];
  const ownIpWingSignMats: THREE.MeshStandardMaterial[] = [];
  const ownIpDriverTagMats: THREE.MeshStandardMaterial[] = [];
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
      if (
        !mat.transparent &&
        !isGlassMaterialName(eraId, mat.name) &&
        !(eraId === 'mclaren' || eraId === 'bmw')
      ) {
        mat.side = THREE.FrontSide;
      }
      if (eraId === 'mclaren' && (mat.name === 'Tires' || mat.name === 'Tires_2') && std.isMeshStandardMaterial) {
        std.side = THREE.DoubleSide;
        if (mat.name === 'Tires') {
          std.color.setHex(0x1b1e24);
          std.roughness = 0.72;
          std.metalness = 0.04;
          std.envMapIntensity = 0.85;
        }
      }
      if ((isPaintMaterialName(eraId, mat.name) || mat.name === f1Rig.materials.paint) && std.isMeshStandardMaterial) {
        if (!paintMats.includes(std)) {
          paintMats.push(std);
          originalPaintMaps.set(std, std.map);
          originalPaintColors.set(std, std.color.clone());
          std.roughness = isF1 ? 0.12 : 0.14;
          std.metalness = isF1 ? 0.48 : 0.50;
          std.envMapIntensity = 1.72;
        }
      } else if (isF1 && mat.name === 'livery_accent' && std.isMeshStandardMaterial) {
        if (!accentMats.includes(std)) {
          accentMats.push(std);
          std.roughness = 0.14;
          std.metalness = 0.44;
          std.envMapIntensity = 1.62;
        }
      } else if (isF1 && mat.name === 'decal_sidepod' && std.isMeshStandardMaterial) {
        if (!ownIpSidepodDecalMats.includes(std)) {
          ownIpSidepodDecalMats.push(std);
          std.transparent = true;
          std.alphaTest = 0.06;
          std.depthWrite = false;
          std.polygonOffset = true;
          std.polygonOffsetFactor = -1;
          std.roughness = 0.22;
          std.metalness = 0.14;
        }
      } else if (isF1 && mat.name === 'decal_number' && std.isMeshStandardMaterial) {
        if (!ownIpNumberMats.includes(std)) {
          ownIpNumberMats.push(std);
          std.transparent = true;
          std.alphaTest = 0.06;
          std.depthWrite = false;
          std.polygonOffset = true;
          std.polygonOffsetFactor = -1;
          std.roughness = 0.22;
          std.metalness = 0.10;
        }
      } else if (isF1 && mat.name === 'decal_wing' && std.isMeshStandardMaterial) {
        if (!ownIpWingSignMats.includes(std)) {
          ownIpWingSignMats.push(std);
          std.transparent = true;
          std.alphaTest = 0.06;
          std.depthWrite = false;
          std.polygonOffset = true;
          std.polygonOffsetFactor = -1;
          std.roughness = 0.24;
          std.metalness = 0.12;
        }
      } else if (isF1 && mat.name === 'decal_driver' && std.isMeshStandardMaterial) {
        if (!ownIpDriverTagMats.includes(std)) {
          ownIpDriverTagMats.push(std);
          std.transparent = true;
          std.alphaTest = 0.06;
          std.depthWrite = false;
          std.polygonOffset = true;
          std.polygonOffsetFactor = -1;
          std.roughness = 0.26;
          std.metalness = 0.08;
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
        if (!std.map && textures.carbonMap) {
          std.map = textures.carbonMap;
          std.color.setHex(0xffffff);
        }
        if (textures.carbonNormalMap && !deviceProfile.isMobilePhone) {
          std.normalMap = textures.carbonNormalMap;
          std.normalScale = new THREE.Vector2(0.55, 0.55);
        }
        if (textures.carbonRoughnessMap && !deviceProfile.isMobilePhone) {
          std.roughnessMap = textures.carbonRoughnessMap;
          std.roughness = 1.0;
        } else {
          std.roughness = 0.36;
        }
        std.metalness = 0.30;
        std.envMapIntensity = 1.55;
        std.needsUpdate = true;
      } else if (isF1 && mat.name === 'wheel_cover' && std.isMeshStandardMaterial) {
        if (textures.wheelCoverMap) {
          std.map = textures.wheelCoverMap;
          std.color.setHex(0xffffff);
        }
        std.roughness = 0.34;
        std.metalness = 0.38;
        std.envMapIntensity = 1.32;
        std.needsUpdate = true;
      } else if (isF1 && mat.name === 'rim_metal' && std.isMeshStandardMaterial) {
        std.color.setHex(0x94a3b8);
        std.roughness = 0.24;
        std.metalness = 0.90;
        std.envMapIntensity = 1.48;
      } else if (isF1 && mat.name === 'nut_left' && std.isMeshStandardMaterial) {
        std.color.setHex(0xdc2626);
        std.roughness = 0.22;
        std.metalness = 0.85;
        std.envMapIntensity = 1.42;
      } else if (isF1 && mat.name === 'nut_right' && std.isMeshStandardMaterial) {
        std.color.setHex(0x2563eb);
        std.roughness = 0.22;
        std.metalness = 0.85;
        std.envMapIntensity = 1.42;
      } else if (isF1 && mat.name === 'cockpit_pad' && std.isMeshStandardMaterial) {
        std.color.setHex(0x16191f);
        std.roughness = 0.94;
        std.metalness = 0.02;
        std.envMapIntensity = 0.45;
      } else if (mat.name === f1Rig.materials.tyreSidewall && !sidewallMat) {
        sidewallMat = std;
        originalSidewallMap = std.map;
        std.roughness = 0.62;
        std.envMapIntensity = 0.95;
      } else if (isF1 && mat.name === f1Rig.materials.tyreTread && std.isMeshStandardMaterial) {
        std.roughness = 0.74;
        std.metalness = 0.04;
        std.envMapIntensity = 0.85;
      } else if ((isDiscMaterialName(eraId, mat.name) || mat.name === f1Rig.materials.brakeDisc) && std.isMeshStandardMaterial) {
        if (isF1 && !std.map && textures.brakeDiscMap) {
          std.map = textures.brakeDiscMap;
          std.color.setHex(0xffffff);
          std.roughness = 0.38;
          std.metalness = 0.72;
          std.needsUpdate = true;
        }
        std.emissive.setHex(0xff4500);
        std.emissiveIntensity = 0;
        if (!brakeDiscMats.includes(std)) brakeDiscMats.push(std);
      } else if ((isBrakeLightMaterialName(eraId, mat.name) || mat.name === f1Rig.materials.rearLight) && std.isMeshStandardMaterial) {
        std.emissive.setHex(0xff1818);
        std.emissiveIntensity = 0.35;
        if (!brakeLightMats.includes(std)) brakeLightMats.push(std);
      }
    }
  });

  const ersLightMat =
    brakeLightMats[0] ??
    new THREE.MeshStandardMaterial({
      color: 0x450a0a,
      emissive: 0xff1111,
      emissiveIntensity: 0.25,
    });
  if (brakeLightMats.length === 0) localMaterials.push(ersLightMat);

  let ersGlowSprite: THREE.Sprite | null = null;
  if (isF1) {
    const rearLightNode = f1Rig.nodes.rearLight ? findNode(modelRoot, f1Rig.nodes.rearLight) : null;
    if (rearLightNode) {
      _box.setFromObject(rearLightNode);
      _box.getCenter(_center);
      const rearEdgeLocal = new THREE.Vector3(_center.x, _center.y, _box.min.z);
      bodyTiltGroup.worldToLocal(rearEdgeLocal);
      bodyTiltGroup.worldToLocal(_center);
      const glowMat = new THREE.SpriteMaterial({
        map: textures.particleMap,
        color: 0xff2222,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      localMaterials.push(glowMat);
      ersGlowSprite = new THREE.Sprite(glowMat);
      ersGlowSprite.position.set(0, _center.y - 0.05 * carScale, rearEdgeLocal.z - 0.05);
      ersGlowSprite.scale.set(0.34 * carScale, 0.34 * carScale, 1);
      ersGlowSprite.visible = false;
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
      for (const root of [wheelNode, caliperNode]) {
        root?.traverse((sub) => {
          if (!(sub as THREE.Mesh).isMesh) return;
          const m = sub as THREE.Mesh;
          if (!Array.isArray(m.material) && m.material && isDiscMaterialName(eraId, m.material.name)) {
            m.material = targetMat;
          }
        });
      }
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
      findNode(modelRoot, isF1 ? f1Rig.nodes.wheelFL : 'WHEEL_FL'),
      findNode(modelRoot, (isF1 ? f1Rig.nodes.caliperFL : 'CALIPER_FL') ?? 'CALIPER_FL'),
      frontLeftSteer,
      CAR_ASSET_CONTRACT.wheels.FL,
      true
    );
    attachWheelObject(
      findNode(modelRoot, isF1 ? f1Rig.nodes.wheelFR : 'WHEEL_FR'),
      findNode(modelRoot, (isF1 ? f1Rig.nodes.caliperFR : 'CALIPER_FR') ?? 'CALIPER_FR'),
      frontRightSteer,
      CAR_ASSET_CONTRACT.wheels.FR,
      true
    );
    attachWheelObject(
      findNode(modelRoot, isF1 ? f1Rig.nodes.wheelRL : 'WHEEL_RL'),
      findNode(modelRoot, (isF1 ? f1Rig.nodes.caliperRL : 'CALIPER_RL') ?? 'CALIPER_RL'),
      null,
      CAR_ASSET_CONTRACT.wheels.RL,
      false
    );
    attachWheelObject(
      findNode(modelRoot, isF1 ? f1Rig.nodes.wheelRR : 'WHEEL_RR'),
      findNode(modelRoot, (isF1 ? f1Rig.nodes.caliperRR : 'CALIPER_RR') ?? 'CALIPER_RR'),
      null,
      CAR_ASSET_CONTRACT.wheels.RR,
      false
    );
  } else if (eraId === 'ferrari') {
    const tireMeshes: THREE.Mesh[] = [];
    const rimNodes: THREE.Object3D[] = [];
    const brakeNodes: THREE.Object3D[] = [];
    modelRoot.traverse((obj) => {
      if (!(obj as THREE.Mesh).isMesh || !obj.visible) return;
      const m = obj as THREE.Mesh;
      const mats = Array.isArray(m.material) ? m.material : [m.material];
      if (mats.some((mat) => mat?.name === 'Scene_-_Root.002')) {
        tireMeshes.push(m);
      } else if (mats.some((mat) => mat?.name === 'F40_Rrims')) {
        rimNodes.push(m);
      } else if (mats.some((mat) => mat?.name === 'F40_Brake')) {
        brakeNodes.push(m);
      }
    });
    const splitRims = splitMeshesByWheelQuadrant([...tireMeshes, ...rimNodes], nearRoot, localGeometries, 'F40_WHEEL');
    const splitBrakes = splitMeshesByWheelQuadrant(brakeNodes, nearRoot, localGeometries, 'F40_CALIPER');
    attachWheelObject(splitRims.FL, splitBrakes.FL, frontLeftSteer, CAR_ASSET_CONTRACT.wheels.FL, true);
    attachWheelObject(splitRims.FR, splitBrakes.FR, frontRightSteer, CAR_ASSET_CONTRACT.wheels.FR, true);
    attachWheelObject(splitRims.RL, splitBrakes.RL, null, CAR_ASSET_CONTRACT.wheels.RL, false);
    attachWheelObject(splitRims.RR, splitBrakes.RR, null, CAR_ASSET_CONTRACT.wheels.RR, false);
  } else if (eraId === 'mclaren') {
    const tireNode = findNode(modelRoot, 'Tires_18');
    const wheelSources = ['Wheels_17', 'Tires_18', 'Brake_disk_new_20', 'Brake disk new_20']
      .map((n) => findNode(modelRoot, n))
      .filter((n): n is THREE.Object3D => Boolean(n));
    const caliperSource = findNode(modelRoot, 'Brake_19');
    const refNodes = tireNode ? [tireNode] : wheelSources;
    const splitWheels = splitMeshesByWheelQuadrant(wheelSources, nearRoot, localGeometries, 'AVENTADOR_WHEEL', refNodes);
    const splitCalipers = caliperSource
      ? splitMeshesByWheelQuadrant([caliperSource], nearRoot, localGeometries, 'AVENTADOR_CALIPER', refNodes)
      : { FL: null, FR: null, RL: null, RR: null };
    attachWheelObject(splitWheels.FL, splitCalipers.FL, frontLeftSteer, CAR_ASSET_CONTRACT.wheels.FL, true);
    attachWheelObject(splitWheels.FR, splitCalipers.FR, frontRightSteer, CAR_ASSET_CONTRACT.wheels.FR, true);
    attachWheelObject(splitWheels.RL, splitCalipers.RL, null, CAR_ASSET_CONTRACT.wheels.RL, false);
    attachWheelObject(splitWheels.RR, splitCalipers.RR, null, CAR_ASSET_CONTRACT.wheels.RR, false);
  } else if (eraId === 'bmw') {
    const tireSources: THREE.Object3D[] = [];
    const wheelSources: THREE.Object3D[] = [];
    const discSources: THREE.Object3D[] = [];
    const tmpBox = new THREE.Box3();
    const tmpCenter = new THREE.Vector3();
    nearRoot.updateMatrixWorld(true);
    modelRoot.traverse((obj) => {
      if (!(obj as THREE.Mesh).isMesh || !obj.visible) return;
      const m = obj as THREE.Mesh;
      const mats = Array.isArray(m.material) ? m.material : [m.material];
      if (mats.some((mat) => mat && /rubber/i.test(mat.name))) {
        tireSources.push(m);
        wheelSources.push(m);
      } else if (mats.some((mat) => mat && /Material\.009/i.test(mat.name))) {
        // Material.009 is shared by the 4 alloy rims AND centerline front/rear bumper plates (Object_6, Object_32).
        // Only pull off-center wheel rims into the rotating wheel groups.
        tmpBox.setFromObject(m);
        tmpBox.getCenter(tmpCenter);
        nearRoot.worldToLocal(tmpCenter);
        if (Math.abs(tmpCenter.x) > 0.55) {
          wheelSources.push(m);
        }
      } else if (mats.some((mat) => mat && /brake_disc/i.test(mat.name))) {
        discSources.push(m);
      }
    });
    const refNodes = tireSources.length > 0 ? tireSources : wheelSources;
    const splitWheels = splitMeshesByWheelQuadrant(wheelSources, nearRoot, localGeometries, 'E30_WHEEL', refNodes);
    const splitDiscs = splitMeshesByWheelQuadrant(discSources, nearRoot, localGeometries, 'E30_BRAKE', refNodes);
    // Align E30 pre-steered front wheels (~ -31.25 deg) cleanly straight ahead (+0 deg at zero steering)
    const e30FrontUnsteerRad = (31.25 * Math.PI) / 180;
    const getGroupBoxCenter = (grp: THREE.Object3D | null): THREE.Vector3 => {
      const c = new THREE.Vector3();
      if (!grp) return c;
      new THREE.Box3().setFromObject(grp).getCenter(c);
      nearRoot.worldToLocal(c);
      return c;
    };
    const flCenter = getGroupBoxCenter(splitWheels.FL);
    const frCenter = getGroupBoxCenter(splitWheels.FR);
    rotateGroupGeometriesAroundY(splitWheels.FL, flCenter, e30FrontUnsteerRad);
    rotateGroupGeometriesAroundY(splitDiscs.FL, flCenter, e30FrontUnsteerRad);
    rotateGroupGeometriesAroundY(splitWheels.FR, frCenter, e30FrontUnsteerRad);
    rotateGroupGeometriesAroundY(splitDiscs.FR, frCenter, e30FrontUnsteerRad);
    attachWheelObject(splitWheels.FL, splitDiscs.FL, frontLeftSteer, CAR_ASSET_CONTRACT.wheels.FL, true);
    attachWheelObject(splitWheels.FR, splitDiscs.FR, frontRightSteer, CAR_ASSET_CONTRACT.wheels.FR, true);
    attachWheelObject(splitWheels.RL, splitDiscs.RL, null, CAR_ASSET_CONTRACT.wheels.RL, false);
    attachWheelObject(splitWheels.RR, splitDiscs.RR, null, CAR_ASSET_CONTRACT.wheels.RR, false);
  } else if (eraId === 'valkyrie') {
    const valkyrieWheels = [
      { w: 'WheelFrontL', pad: 'WheelFrontLBrakePad', contract: CAR_ASSET_CONTRACT.wheels.FL, steer: frontLeftSteer, front: true },
      { w: 'WheelFrontR', pad: 'WheelFrontRBrakePad', contract: CAR_ASSET_CONTRACT.wheels.FR, steer: frontRightSteer, front: true },
      { w: 'WheelRearL', pad: 'WheelRearLBrakePad', contract: CAR_ASSET_CONTRACT.wheels.RL, steer: null, front: false },
      { w: 'WheelRearR', pad: 'WheelRearRBrakePad', contract: CAR_ASSET_CONTRACT.wheels.RR, steer: null, front: false },
    ];
    for (const vw of valkyrieWheels) {
      attachWheelObject(
        findNode(modelRoot, vw.w),
        findNode(modelRoot, vw.pad),
        vw.steer,
        vw.contract,
        vw.front
      );
    }
  } else if (
    eraId === 'f1-2007' ||
    eraId === 'lmdh' ||
    eraId === 'gt3-evo' ||
    eraId === 'fwd-touring'
  ) {
    attachWheelObject(
      findNode(modelRoot, 'WHEEL_LF'),
      findNode(modelRoot, 'HUB_LF'),
      frontLeftSteer,
      CAR_ASSET_CONTRACT.wheels.FL,
      true
    );
    attachWheelObject(
      findNode(modelRoot, 'WHEEL_RF'),
      findNode(modelRoot, 'HUB_RF'),
      frontRightSteer,
      CAR_ASSET_CONTRACT.wheels.FR,
      true
    );
    attachWheelObject(
      findNode(modelRoot, 'WHEEL_LR'),
      findNode(modelRoot, 'HUB_LR'),
      null,
      CAR_ASSET_CONTRACT.wheels.RL,
      false
    );
    attachWheelObject(
      findNode(modelRoot, 'WHEEL_RR'),
      findNode(modelRoot, 'HUB_RR'),
      null,
      CAR_ASSET_CONTRACT.wheels.RR,
      false
    );
  } else if (eraId === 'porsche') {
    const wheelMeshes930: THREE.Mesh[] = [];
    modelRoot.traverse((obj) => {
      if (!(obj as THREE.Mesh).isMesh || !obj.visible) return;
      const m = obj as THREE.Mesh;
      const mats = Array.isArray(m.material) ? m.material : [m.material];
      if (!mats.some((mat) => mat && /930_tire|930_rim/i.test(mat.name))) return;
      _box.setFromObject(m);
      _box.getSize(_size);
      if (Math.max(_size.x, _size.y, _size.z) < 0.14) return;
      wheelMeshes930.push(m);
    });
    const split930 = splitMeshesByWheelQuadrant(wheelMeshes930, nearRoot, localGeometries, 'P930_WHEEL');
    attachWheelObject(split930.FL, null, frontLeftSteer, CAR_ASSET_CONTRACT.wheels.FL, true);
    attachWheelObject(split930.FR, null, frontRightSteer, CAR_ASSET_CONTRACT.wheels.FR, true);
    attachWheelObject(split930.RL, null, null, CAR_ASSET_CONTRACT.wheels.RL, false);
    attachWheelObject(split930.RR, null, null, CAR_ASSET_CONTRACT.wheels.RR, false);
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

  const steerNodeName = isF1
    ? (f1Rig.nodes.steeringWheel ?? 'STEERING_WHEEL')
    : eraId === 'f1-2007' || eraId === 'lmdh' || eraId === 'gt3-evo' || eraId === 'fwd-touring'
      ? 'STEER'
      : eraId === 'ferrari'
        ? 'steering_wheel'
        : eraId === 'valkyrie'
          ? 'InteriorSteeringCylinder'
          : null;
  const steerNode = steerNodeName ? findNode(modelRoot, steerNodeName) : null;
  const rearLightNodeProtect = isF1 && f1Rig.nodes.rearLight ? findNode(modelRoot, f1Rig.nodes.rearLight) : null;
  const cockpitHideNodes: THREE.Object3D[] = [];
  const cockpitGlassStates: {
    mat: THREE.MeshStandardMaterial;
    origTransparent: boolean;
    origOpacity: number;
    origDepthWrite: boolean;
    origSide: THREE.Side;
  }[] = [];
  const seenGlassMats = new Set<THREE.Material>();

  modelRoot.traverse((obj) => {
    if (!obj.visible) return;
    const low = obj.name.toLowerCase();
    if (
      /driver_helmet|drv_driver|drv_helmet|drv_geo_driver|helmet|visor|defrost_lines|windows_stickers|sunstrip|windshield_sticker/i.test(
        low
      )
    ) {
      cockpitHideNodes.push(obj);
    }
    if ((obj as THREE.Mesh).isMesh) {
      const m = obj as THREE.Mesh;
      const mats = Array.isArray(m.material) ? m.material : [m.material];
      for (const mat of mats) {
        if (!mat) continue;
        const mLow = mat.name.toLowerCase();
        if (/windows_stickers|defrost_lines|sunstrip/i.test(mLow) && !cockpitHideNodes.includes(m)) {
          cockpitHideNodes.push(m);
        }
        if (isGlassMaterialName(eraId, mat.name) && !seenGlassMats.has(mat)) {
          seenGlassMats.add(mat);
          const std = mat as THREE.MeshStandardMaterial;
          cockpitGlassStates.push({
            mat: std,
            origTransparent: std.transparent,
            origOpacity: std.opacity,
            origDepthWrite: std.depthWrite,
            origSide: std.side,
          });
        }
      }
    }
  });

  const isProtectedFromMerge = (obj: THREE.Object3D): boolean => {
    let cur: THREE.Object3D | null = obj;
    while (cur && cur !== modelRoot) {
      if (cur === steerNode || cur === rearLightNodeProtect || cockpitHideNodes.includes(cur)) {
        return true;
      }
      cur = cur.parent;
    }
    return false;
  };

  // Merge static F1 meshes by material for race draw-call reduction; keep distinct meshes in Garage
  if (isF1 && mergeStaticMeshes) {
    bodyTiltGroup.updateMatrixWorld(true);
    const invBodyWorld = bodyTiltGroup.matrixWorld.clone().invert();
    const staticBuckets = new Map<THREE.Material, THREE.Mesh[]>();
    modelRoot.traverse((obj) => {
      if (!(obj as THREE.Mesh).isMesh || !obj.visible) return;
      if (isProtectedFromMerge(obj)) return;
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
    dashCanvas.width = 512;
    dashCanvas.height = 256;
    dashCtx = dashCanvas.getContext('2d');
    dashTex = new THREE.CanvasTexture(dashCanvas);
    dashTex.colorSpace = THREE.SRGBColorSpace;
    dashTex.flipY = false;
    dashTex.anisotropy = getRecommendedAnisotropy(8);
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
  let lastDashRpmBucket = -1;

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
    const rpmBucket = Math.min(15, Math.max(0, Math.round(rpmRatio * 15)));
    if (
      roundedSpeed === lastDashSpeed &&
      gear === lastDashGear &&
      roundedErs === lastDashErs &&
      drsKey === lastDashDrs &&
      rpmBucket === lastDashRpmBucket
    ) {
      return;
    }
    lastDashSpeed = roundedSpeed;
    lastDashGear = gear;
    lastDashErs = roundedErs;
    lastDashDrs = drsKey;
    lastDashRpmBucket = rpmBucket;

    // 512x256 high-contrast motorsport LCD telemetry screen
    dashCtx.fillStyle = '#060910';
    dashCtx.fillRect(0, 0, 512, 256);

    // Outer frame bezel
    dashCtx.strokeStyle = '#1e293b';
    dashCtx.lineWidth = 4;
    dashCtx.strokeRect(6, 6, 500, 244);

    // Top 15-segment RPM bar graph
    const segW = 28;
    const segGap = 4;
    for (let s = 0; s < 15; s++) {
      const sx = 18 + s * (segW + segGap);
      const active = s < rpmBucket;
      dashCtx.fillStyle = active
        ? s < 6
          ? '#22c55e'
          : s < 11
            ? '#ef4444'
            : '#38bdf8'
        : '#111827';
      dashCtx.fillRect(sx, 18, segW, 24);
    }

    // Center telemetry panel
    dashCtx.fillStyle = '#0b1120';
    dashCtx.fillRect(16, 52, 480, 148);

    // Left: Oversized Gear box
    dashCtx.fillStyle = '#131d31';
    dashCtx.fillRect(24, 60, 126, 132);
    dashCtx.fillStyle = '#94a3b8';
    dashCtx.font = '700 13px "JetBrains Mono", monospace';
    dashCtx.textAlign = 'center';
    dashCtx.textBaseline = 'middle';
    dashCtx.fillText('GEAR', 87, 78);
    dashCtx.fillStyle = '#f8fafc';
    dashCtx.font = '900 84px "JetBrains Mono", monospace';
    dashCtx.fillText(gear < 0 ? 'R' : gear === 0 ? 'N' : String(gear), 87, 138);

    // Center: Speed readout
    dashCtx.fillStyle = '#38bdf8';
    dashCtx.font = '800 72px "JetBrains Mono", monospace';
    dashCtx.fillText(String(roundedSpeed), 258, 120);
    dashCtx.fillStyle = '#94a3b8';
    dashCtx.font = '700 18px "Plus Jakarta Sans", sans-serif';
    dashCtx.fillText('KM/H', 258, 168);

    // Right: ERS fill bar + DRS badge
    dashCtx.fillStyle = '#94a3b8';
    dashCtx.font = '700 13px "JetBrains Mono", monospace';
    dashCtx.textAlign = 'left';
    dashCtx.fillText(`ERS ${roundedErs}%`, 366, 78);

    dashCtx.fillStyle = '#111827';
    dashCtx.fillRect(366, 92, 118, 22);
    const ersFrac = Math.max(0, Math.min(1, ersEnergy / 100));
    dashCtx.fillStyle = ersFrac > 0.35 ? '#facc15' : '#ef4444';
    dashCtx.fillRect(368, 94, Math.round(114 * ersFrac), 18);

    // DRS / Active Aero status badge
    dashCtx.fillStyle = drsOpen ? '#10b981' : drsAvailable ? '#f59e0b' : '#1e293b';
    dashCtx.fillRect(366, 132, 118, 48);
    dashCtx.fillStyle = drsOpen || drsAvailable ? '#05080f' : '#64748b';
    dashCtx.font = '900 22px "JetBrains Mono", monospace';
    dashCtx.textAlign = 'center';
    dashCtx.fillText(drsOpen ? 'OPEN' : drsAvailable ? 'AVAIL' : 'OFF', 425, 158);

    // Bottom micro telemetry strip
    dashCtx.fillStyle = '#0f172a';
    dashCtx.fillRect(16, 208, 480, 34);
    dashCtx.fillStyle = '#94a3b8';
    dashCtx.font = '700 15px "JetBrains Mono", monospace';
    dashCtx.textAlign = 'left';
    dashCtx.fillText('BIAS 56.5%', 28, 226);
    dashCtx.textAlign = 'center';
    dashCtx.fillText('DIFF ENTRY', 256, 226);
    dashCtx.textAlign = 'right';
    dashCtx.fillStyle = '#38bdf8';
    dashCtx.fillText('MAP RACE', 484, 226);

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
      for (const am of accentMats) {
        am.color.set(livery.accent || livery.secondary || '#f8fafc');
        am.needsUpdate = true;
      }
      if (ownIpSidepodDecalMats.length > 0) {
        const tex = getOrCreateOwnIpSidepodDecalTexture(livery);
        if (tex) {
          for (const dm of ownIpSidepodDecalMats) {
            dm.map = tex;
            dm.color.setHex(0xffffff);
            dm.needsUpdate = true;
          }
        }
      }
      if (ownIpNumberMats.length > 0) {
        const tex = getOrCreateOwnIpNumberTexture(carNumber, livery);
        if (tex) {
          for (const nm of ownIpNumberMats) {
            nm.map = tex;
            nm.color.setHex(0xffffff);
            nm.needsUpdate = true;
          }
        }
      }
      if (ownIpWingSignMats.length > 0) {
        const tex = getOrCreateOwnIpWingSignTexture(livery);
        if (tex) {
          for (const wm of ownIpWingSignMats) {
            wm.map = tex;
            wm.color.setHex(0xffffff);
            wm.needsUpdate = true;
          }
        }
      }
      if (ownIpDriverTagMats.length > 0) {
        const tex = getOrCreateOwnIpDriverTagTexture(carNumber, livery);
        if (tex) {
          for (const tm of ownIpDriverTagMats) {
            tm.map = tex;
            tm.color.setHex(0xffffff);
            tm.needsUpdate = true;
          }
        }
      }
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
    const tinted = getOrCreateCompoundSidewallTexture(
      originalSidewallMap,
      compound,
      textures.tireSidewallMap
    );
    if (!tinted) return;
    if (sidewallMat) {
      sidewallMat.map = tinted;
      if (!originalSidewallMap) sidewallMat.color.setHex(0xffffff);
      sidewallMat.needsUpdate = true;
    }
    for (let i = 0; i < perWheelSidewallMats.length; i++) {
      perWheelSidewallMats[i].map = tinted;
      if (!originalSidewallMap) perWheelSidewallMats[i].color.setHex(0xffffff);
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
      } else if (m.name === 'livery_accent' && (m as THREE.MeshStandardMaterial).isMeshStandardMaterial) {
        (m as THREE.MeshStandardMaterial).color.set(initialLivery.accent || initialLivery.secondary || '#f8fafc');
      } else if (m.name === 'wheel_cover' && textures.wheelCoverMap && (m as THREE.MeshStandardMaterial).isMeshStandardMaterial) {
        const std = m as THREE.MeshStandardMaterial;
        std.map = textures.wheelCoverMap;
        std.color.setHex(0xffffff);
      } else if (
        (m.name === 'decal_sidepod' || m.name === 'decal_number' || m.name === 'decal_wing' || m.name === 'decal_driver') &&
        (m as THREE.MeshStandardMaterial).isMeshStandardMaterial
      ) {
        const std = m as THREE.MeshStandardMaterial;
        const tex =
          m.name === 'decal_sidepod'
            ? getOrCreateOwnIpSidepodDecalTexture(initialLivery)
            : m.name === 'decal_number'
              ? getOrCreateOwnIpNumberTexture(carNumber, initialLivery)
              : m.name === 'decal_wing'
                ? getOrCreateOwnIpWingSignTexture(initialLivery)
                : getOrCreateOwnIpDriverTagTexture(carNumber, initialLivery);
        if (tex) {
          std.map = tex;
          std.color.setHex(0xffffff);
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

  let cockpitEyeOffset = { x: 0.34, y: 0.9, z: -0.04 };
  if (isF1) {
    const camNode = findNode(modelRoot, 'COCKPIT_CAM');
    if (camNode) {
      camNode.getWorldPosition(_tmpVec);
      bodyTiltGroup.worldToLocal(_tmpVec);
      cockpitEyeOffset = {
        x: THREE.MathUtils.clamp(_tmpVec.x, -0.05, 0.05),
        y: THREE.MathUtils.clamp(_tmpVec.y + 0.02, 0.68, 0.82),
        z: THREE.MathUtils.clamp(_tmpVec.z + 0.02, -0.05, 0.28),
      };
    } else {
      cockpitEyeOffset = { x: 0, y: 0.74, z: 0.16 };
    }
  } else if (eraId === 'f1-2007') {
    cockpitEyeOffset = steerNode
      ? {
          x: steeringWheelGroup.position.x,
          y: THREE.MathUtils.clamp(steeringWheelGroup.position.y + 0.18, 0.66, 0.80),
          z: steeringWheelGroup.position.z - 0.36,
        }
      : { x: 0, y: 0.70, z: 0.10 };
  } else if (steerNode) {
    cockpitEyeOffset = {
      x: steeringWheelGroup.position.x,
      y: THREE.MathUtils.clamp(
        steeringWheelGroup.position.y + (eraId === 'lmdh' ? 0.15 : 0.19),
        0.70,
        1.12
      ),
      z: steeringWheelGroup.position.z - (eraId === 'lmdh' ? 0.30 : 0.36),
    };
  } else if (eraId === 'porsche') {
    cockpitEyeOffset = { x: 0.33, y: 0.90, z: -0.06 };
  } else if (eraId === 'mclaren') {
    cockpitEyeOffset = { x: 0.34, y: 0.85, z: -0.04 };
  } else if (eraId === 'bmw') {
    cockpitEyeOffset = { x: 0.34, y: 1.03, z: -0.06 };
  }

  let lastCockpitActive = false;
  const setCockpitViewActive = (active: boolean) => {
    if (active === lastCockpitActive) return;
    lastCockpitActive = active;
    for (let i = 0; i < cockpitHideNodes.length; i++) {
      cockpitHideNodes[i].visible = !active;
    }
    for (let i = 0; i < cockpitGlassStates.length; i++) {
      const s = cockpitGlassStates[i];
      if (active) {
        s.mat.transparent = true;
        s.mat.opacity = 0.08;
        s.mat.depthWrite = false;
        s.mat.side = THREE.FrontSide;
      } else {
        s.mat.transparent = s.origTransparent;
        s.mat.opacity = s.origOpacity;
        s.mat.depthWrite = s.origDepthWrite;
        s.mat.side = s.origSide;
      }
      s.mat.needsUpdate = true;
    }
  };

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
    cockpitEyeOffset,
    setCockpitViewActive,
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
      lateralSlipNorm?: number | readonly number[],
      dt = 1 / 60
    ) => {
      const safeDt = Math.max(0.001, Math.min(dt, 0.05));
      const suspAlpha = 1 - Math.exp(-18 * safeDt);
      const bodyAlpha = 1 - Math.exp(-16 * safeDt);
      const aeroAlpha = 1 - Math.exp(-15 * safeDt);
      const tireAlpha = 1 - Math.exp(-22 * safeDt);
      const brakeAlpha = 1 - Math.exp(-12 * safeDt);

      // Subtle Ackerman steering geometry: inside front wheel turns ~12% sharper than outside wheel
      const ackFactor = 0.12;
      frontLeftSteer.rotation.y = steerAngle * (steerAngle > 0 ? 1 + ackFactor : 1 - ackFactor * 0.65);
      frontRightSteer.rotation.y = steerAngle * (steerAngle < 0 ? 1 + ackFactor : 1 - ackFactor * 0.65);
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
            u.uVerticalCompress.value = THREE.MathUtils.lerp(u.uVerticalCompress.value, cp.verticalCompressM, tireAlpha);
            u.uSidewallBulge.value = THREE.MathUtils.lerp(u.uSidewallBulge.value, cp.sidewallBulgeM, tireAlpha);
            u.uLateralShift.value = THREE.MathUtils.lerp(u.uLateralShift.value, cp.lateralShiftM, tireAlpha);
          }
        }
      }
      if (wheelBumpOffsetsM) {
        for (let i = 0; i < uprightGroups.length && i < wheelBumpOffsetsM.length; i++) {
          const u = uprightGroups[i];
          const targetY = u.baseY + Math.max(-0.015, Math.min(0.095, wheelBumpOffsetsM[i]));
          u.group.position.y = THREE.MathUtils.lerp(u.group.position.y, targetY, suspAlpha);
        }
      }

      bodyTiltGroup.position.y = THREE.MathUtils.lerp(
        bodyTiltGroup.position.y,
        baseBodyY + Math.max(-0.022, Math.min(0.018, rideHeightDeltaM)),
        bodyAlpha
      );
      bodyTiltGroup.rotation.x = THREE.MathUtils.lerp(bodyTiltGroup.rotation.x, pitch, bodyAlpha);
      bodyTiltGroup.rotation.z = THREE.MathUtils.lerp(bodyTiltGroup.rotation.z, roll, bodyAlpha);

      if (drsPivot) {
        drsPivot.rotation.x = THREE.MathUtils.lerp(drsPivot.rotation.x, drsOpen ? -0.44 : 0, aeroAlpha);
      }
      if (frontActivePivot) {
        frontActivePivot.rotation.x = THREE.MathUtils.lerp(frontActivePivot.rotation.x, drsOpen ? -0.18 : 0.04, aeroAlpha);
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
        const mat = ersGlowSprite.material as THREE.SpriteMaterial;
        const targetOp = glowActive ? (braking ? 0.74 : rainBlink ? 0.66 : 0.32) : 0;
        mat.opacity = THREE.MathUtils.lerp(mat.opacity, targetOp, 1 - Math.exp(-20 * safeDt));
        ersGlowSprite.visible = mat.opacity > 0.02;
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
          brakeAlpha
        );
        // Smooth continuous blackbody thermal ramp: dark cherry (<350C) -> orange -> incandescent amber (>950C)
        const heatT = THREE.MathUtils.clamp((tempForAxle - 300) / 720, 0, 1);
        const cr = THREE.MathUtils.lerp(0.54, 1.0, Math.min(1, heatT * 1.4));
        const cg = THREE.MathUtils.lerp(0.06, 0.78, Math.pow(heatT, 1.5));
        const cb = THREE.MathUtils.lerp(0.06, 0.16, Math.pow(heatT, 2.2));
        brakeDiscMats[i].emissive.setRGB(cr, cg, cb);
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
