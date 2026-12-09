import * as THREE from 'three';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { GLTF, GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { getCarEraSpec } from '../data/cars';
import {
  applyGpuTireDeformation,
  CAR_ASSET_CONTRACT,
  CAR_LOD_THRESHOLDS,
  computeBrakeGlowIntensity,
  computeTireContactPatchParams,
  TireDeformUniforms,
} from '../rendering/CarAssetContract';
import { CarEraId, LiveryOption, TireCompound } from '../types/racing';
import { getDeviceProfile, getRecommendedAnisotropy } from './deviceProfile';
import { F1CarRig } from './f1CarBuilder';
import { ProceduralTexturePack } from './proceduralTextures';

const CAR_GLB_URLS: Partial<Record<CarEraId, string>> = {
  '2026': '/models/car_model.glb',
};

export function hasGlbAssetForEra(eraId: CarEraId): boolean {
  return Boolean(CAR_GLB_URLS[eraId]);
}

const cachedGlbPromises = new Map<CarEraId, Promise<GLTF>>();
const tintedPaintCache = new Map<string, THREE.CanvasTexture>();
const tintedSidewallCache = new Map<TireCompound, THREE.CanvasTexture>();

let sharedDracoLoader: DRACOLoader | null = null;
function getSharedDracoLoader(): DRACOLoader {
  if (!sharedDracoLoader) {
    sharedDracoLoader = new DRACOLoader();
    sharedDracoLoader.setDecoderPath('/draco/gltf/');
    sharedDracoLoader.preload();
  }
  return sharedDracoLoader;
}

export function preloadCarGlb(eraId: CarEraId = '2026'): Promise<GLTF> {
  const url = CAR_GLB_URLS[eraId];
  if (!url) {
    return Promise.reject(new Error(`No GLB asset bundled for era "${eraId}"`));
  }

  const existing = cachedGlbPromises.get(eraId);
  if (existing) return existing;

  const loader = new GLTFLoader();
  loader.setDRACOLoader(getSharedDracoLoader());
  try {
    loader.setMeshoptDecoder(MeshoptDecoder);
  } catch {
    // Optional meshopt decoder setup fallback
  }

  const promise = loader.loadAsync(url);
  cachedGlbPromises.set(eraId, promise);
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
  if (eraId === '2026' && livery.id === 'apex') return originalTex;

  const cacheKey = `${eraId}:${livery.id}:${livery.primary}`;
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

  const targetCol = new THREE.Color(livery.primary);
  const tr = targetCol.r * 255;
  const tg = targetCol.g * 255;
  const tb = targetCol.b * 255;

  const rLut = new Uint8Array(256);
  const gLut = new Uint8Array(256);
  const bLut = new Uint8Array(256);
  for (let i = 0; i < 256; i++) {
    const lum = i / 255;
    const shadeFactor = Math.min(1.12, 0.38 + lum * 1.38);
    const creaseMask = lum < 0.045 ? lum / 0.045 : 1.0;
    const mul = shadeFactor * creaseMask;
    rLut[i] = Math.min(255, (tr * mul + 0.5) | 0);
    gLut[i] = Math.min(255, (tg * mul + 0.5) | 0);
    bLut[i] = Math.min(255, (tb * mul + 0.5) | 0);
  }

  for (let i = 0; i < d.length; i += 4) {
    const r = d[i];
    const g = d[i + 1];
    const b = d[i + 2];

    const maxC = r > g ? (r > b ? r : b) : g > b ? g : b;
    const minC = r < g ? (r < b ? r : b) : g < b ? g : b;
    if (eraId === '2026' && maxC > 85 && maxC - minC > maxC * 0.28 && r > g * 1.05 && g > b * 1.2) {
      continue;
    }

    const lumIdx = (77 * r + 150 * g + 29 * b) >> 8;
    d[i] = rLut[lumIdx];
    d[i + 1] = gLut[lumIdx];
    d[i + 2] = bLut[lumIdx];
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
  const size = profile.isMobileOrTablet ? 256 : 512;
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
          d[idx] = 21;
          d[idx + 1] = 22;
          d[idx + 2] = 26;
        }
      }
    }
  }

  ctx.putImageData(imgData, 0, 0);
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

const HIDDEN_MARKING_MATERIAL_NAMES = new Set([
  'APXGP_decals',
  'APXGP_number',
  'APXGP_sw_decals',
]);

function isPaintMaterialName(eraId: CarEraId, matName: string): boolean {
  const n = matName.toLowerCase();
  if (eraId === '2026') return matName === 'APXGP_paint';
  if (eraId === 'ferrari') return matName === 'Body_Color';
  if (eraId === 'porsche') return n === 'paint' || n === 'coat' || n === 'paint-0';
  if (eraId === 'mclaren') return matName === 'Vehicle_Exterior_mm_ext';
  if (eraId === 'valkyrie') return matName === 'EXT_CARPAINT';
  return n.includes('paint') || n === 'body_color';
}

function isGlassMaterialName(matName: string): boolean {
  const n = matName.toLowerCase();
  return n.includes('glass') || n.includes('window') || n.includes('windshield');
}

function isBrakeLightMaterialName(eraId: CarEraId, matName: string): boolean {
  const n = matName.toLowerCase();
  if (eraId === '2026') return matName === 'REAR_LIGHT';
  if (eraId === 'ferrari') return matName === 'Taillight_Glass' || matName === 'Turn_Signal_LED';
  if (eraId === 'porsche') return n === 'lights';
  if (eraId === 'mclaren') return matName === 'Vehicle_Exterior_mm_lights';
  if (eraId === 'valkyrie') return matName === 'EXT_GLASS_LIGHTS_RED' || matName === 'EXT_PANEL_LED';
  return n.includes('taillight') || n.includes('rear_light') || n.includes('lights_red');
}

function isDiscMaterialName(eraId: CarEraId, matName: string): boolean {
  const n = matName.toLowerCase();
  if (eraId === '2026') return matName === 'DISCS';
  if (eraId === 'mclaren') return matName === 'Vehicle_Exterior_mm_rotor';
  if (eraId === 'valkyrie') return matName === 'BRAKE_DISC';
  return n.includes('disc') || n.includes('rotor') || n === 'brakes';
}

function isMarkingMesh(eraId: CarEraId, mesh: THREE.Mesh): boolean {
  const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
  if (eraId === '2026') {
    if (mats.some((m) => HIDDEN_MARKING_MATERIAL_NAMES.has(m.name))) {
      return true;
    }
    const lower = mesh.name.toLowerCase();
    return lower.includes('decal') || lower.includes('_number') || lower.includes('sw_name');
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
  ferrari: 4.53,
  porsche: 4.52,
  mclaren: 4.60,
  valkyrie: 4.50,
};

export async function createGlbF1CarRig(
  initialLivery: LiveryOption,
  textures: ProceduralTexturePack,
  eraId: CarEraId = '2026',
  maxAnisotropy = 8,
  isRival = false
): Promise<F1CarRig> {
  const gltf = await preloadCarGlb(eraId);
  const spec = getCarEraSpec(eraId);
  const isF1 = eraId === '2026';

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
  carLod.addLevel(midRoot, isRival ? 38 : CAR_LOD_THRESHOLDS.nearMaxM);
  carLod.addLevel(farRoot, isRival ? 92 : CAR_LOD_THRESHOLDS.midMaxM);
  group.add(carLod);

  const materialClones = new Map<THREE.Material, THREE.Material>();
  const clonedMaterials: THREE.Material[] = [];
  const localGeometries: THREE.BufferGeometry[] = [];
  const localMaterials: THREE.Material[] = [];
  const localTextures: THREE.Texture[] = [];

  const modelRoot = cloneGlbSceneGraph(gltf.scene, eraId, materialClones, maxAnisotropy);
  materialClones.forEach((m) => clonedMaterials.push(m));

  // Hide markings / floor planes / blur discs before measuring model bounds
  const deviceProfile = getDeviceProfile();
  const bodyShadowKeywords = isF1
    ? ['APXGP_paint', 'APXGP_carbon', 'FWING_paint', 'RWING_paint', 'TYRE_']
    : ['paint', 'body', 'wheel', 'tire', 'tyre', 'hood', 'door', 'bumper', 'boot', 'wing', 'chassis', 'carpaint'];

  modelRoot.traverse((obj) => {
    if (!(obj as THREE.Mesh).isMesh) return;
    const mesh = obj as THREE.Mesh;

    if (isMarkingMesh(eraId, mesh)) {
      mesh.visible = false;
      mesh.castShadow = false;
      return;
    }

    // Hide embedded static floor shadow card on porsche.glb (Plane / Plane_0)
    if (eraId === 'porsche' && /^Plane(_\d+)?$/i.test(mesh.name) && !Array.isArray(mesh.material) && mesh.material?.name === 'Material') {
      mesh.visible = false;
      mesh.castShadow = false;
      return;
    }

    let casts = false;
    if (!deviceProfile.isMobilePhone && !isRival) {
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
  if (eraId === 'ferrari') {
    // ferrari.glb front axle is at -Z -> rotate 180 deg so front faces +Z
    orientWrap.rotation.y = Math.PI;
  }
  orientWrap.add(modelRoot);
  bodyTiltGroup.add(orientWrap);

  group.updateMatrixWorld(true);
  _box.setFromObject(orientWrap);
  _box.getSize(_size);
  _box.getCenter(_center);

  let carScale = 1;
  if (isF1) {
    const rawWheelbase = 3.5718;
    carScale = THREE.MathUtils.clamp(spec.wheelbase / rawWheelbase, 0.88, 1.02);
  } else {
    const targetLen = SUPERCAR_LENGTH_BY_ERA[eraId] ?? 4.52;
    const rawLen = Math.max(0.5, _size.z);
    carScale = THREE.MathUtils.clamp(targetLen / rawLen, 0.2, 4.0);
  }

  orientWrap.scale.setScalar(carScale);
  group.updateMatrixWorld(true);
  _box.setFromObject(orientWrap);
  _box.getCenter(_center);

  if (!isF1) {
    orientWrap.position.x -= _center.x;
    orientWrap.position.z -= _center.z;
  }
  orientWrap.position.y -= _box.min.y;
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
  const originalPaintMaps = new Map<THREE.MeshStandardMaterial, THREE.Texture | null>();
  const originalPaintColors = new Map<THREE.MeshStandardMaterial, THREE.Color>();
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
      if (isPaintMaterialName(eraId, mat.name) && std.isMeshStandardMaterial) {
        if (!paintMats.includes(std)) {
          paintMats.push(std);
          originalPaintMaps.set(std, std.map);
          originalPaintColors.set(std, std.color.clone());
          std.roughness = isF1 ? 0.17 : 0.19;
          std.metalness = isF1 ? 0.35 : 0.4;
          std.envMapIntensity = 1.28;
        }
      } else if (mat.name === 'TYRE_SIDES' && !sidewallMat) {
        sidewallMat = std;
        originalSidewallMap = std.map;
        std.roughness = 0.62;
      } else if (isDiscMaterialName(eraId, mat.name) && std.isMeshStandardMaterial) {
        std.emissive.setHex(0xff4500);
        std.emissiveIntensity = 0;
        if (!brakeDiscMats.includes(std)) brakeDiscMats.push(std);
      } else if (isBrakeLightMaterialName(eraId, mat.name) && std.isMeshStandardMaterial) {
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
    const rearLightNode = findNode(modelRoot, 'rear_light_119');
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
        if (rawMat.name !== 'TYRE_SIDES' && rawMat.name !== 'TYRE_THREAD') {
          return rawMat;
        }
        const cornerMat = rawMat.clone();
        localMaterials.push(cornerMat);
        if (rawMat.name === 'TYRE_SIDES') {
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
      findNode(modelRoot, 'WHEEL_LF_128'),
      findNode(modelRoot, 'SUSP_LF_7'),
      frontLeftSteer,
      CAR_ASSET_CONTRACT.wheels.FL,
      true
    );
    attachWheelObject(
      findNode(modelRoot, 'WHEEL_RF_66'),
      findNode(modelRoot, 'SUSP_RF_45'),
      frontRightSteer,
      CAR_ASSET_CONTRACT.wheels.FR,
      true
    );
    attachWheelObject(
      findNode(modelRoot, 'WHEEL_LR_56'),
      findNode(modelRoot, 'SUSP_LR_14'),
      null,
      CAR_ASSET_CONTRACT.wheels.RL,
      false
    );
    attachWheelObject(
      findNode(modelRoot, 'WHEEL_RR_118'),
      findNode(modelRoot, 'SUSP_RR_28'),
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

  if (axleDiscMats.length === 2) {
    brakeDiscMats.length = 0;
    brakeDiscMats.push(axleDiscMats[0], axleDiscMats[1]);
  }

  // --- Articulated Rear Wing DRS Flap & 2026 Front Wing Active Elements ---
  let drsPivot: THREE.Group | null = null;
  let frontActivePivot: THREE.Group | null = null;
  if (isF1) {
    const drsNode = findNode(modelRoot, 'DRS_76');
    if (drsNode) {
      drsNode.getWorldPosition(_tmpVec);
      bodyTiltGroup.worldToLocal(_tmpVec);
      drsPivot = new THREE.Group();
      drsPivot.name = CAR_ASSET_CONTRACT.drsFlap;
      drsPivot.position.copy(_tmpVec);
      bodyTiltGroup.add(drsPivot);
      drsPivot.attach(drsNode);
    }

    const fwingNode = findNode(modelRoot, 'FWING_22');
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
    ? 'STEER_HR_105'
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
    const tagDrs = findNode(steerNode, 'TAG_DRS_103');
    const tagDrsAvail = findNode(steerNode, 'TAG_DRS_AVAILABLE_104');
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
    const lcdNode = findNode(steerNode, 'lcd_84');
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

  // Lightweight Mid & Far LOD proxies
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

  const midBodyGeo = new THREE.BoxGeometry(
    isF1 ? 0.7 : 1.75,
    isF1 ? 0.36 : 0.62,
    spec.wheelbase + 0.9
  );
  const midFwGeo = new THREE.BoxGeometry(1.82 * carScale, 0.08, 0.38);
  const midRwGeo = new THREE.BoxGeometry(1.12 * carScale, 0.16, 0.34);
  const midWheelGeo = new THREE.CylinderGeometry(spec.wheelRadiusRear, spec.wheelRadiusRear, 0.35, 10);
  midWheelGeo.rotateZ(Math.PI / 2);
  const farBoxGeo = new THREE.BoxGeometry(
    isF1 ? 1.45 * carScale : 1.85,
    isF1 ? 0.44 : 0.78,
    spec.wheelbase + 0.7
  );
  localGeometries.push(midBodyGeo, midFwGeo, midRwGeo, midWheelGeo, farBoxGeo);

  const midBody = new THREE.Mesh(midBodyGeo, proxyPaintMat);
  midBody.position.set(0, isF1 ? 0.34 : 0.54, 0.05);
  midRoot.add(midBody);
  if (isF1) {
    const midFw = new THREE.Mesh(midFwGeo, proxyDarkMat);
    midFw.position.set(0, 0.14, spec.wheelbase * 0.56);
    const midRw = new THREE.Mesh(midRwGeo, proxyPaintMat);
    midRw.position.set(0, 0.84, -spec.wheelbase * 0.55);
    midRoot.add(midFw, midRw);
  }
  for (const s of [-1, 1]) {
    const wf = new THREE.Mesh(midWheelGeo, proxyDarkMat);
    wf.position.set(s * spec.trackWidth * 0.88, spec.wheelRadiusFront, spec.wheelbase * 0.5);
    const wr = new THREE.Mesh(midWheelGeo, proxyDarkMat);
    wr.position.set(s * spec.trackWidth * 0.88, spec.wheelRadiusRear, -spec.wheelbase * 0.48);
    midRoot.add(wf, wr);
  }
  const farBody = new THREE.Mesh(farBoxGeo, proxyPaintMat);
  farBody.position.set(0, isF1 ? 0.32 : 0.52, 0);
  farRoot.add(farBody);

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
        const targetGlow = computeBrakeGlowIntensity(tempForAxle, braking);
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
