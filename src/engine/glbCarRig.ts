import * as THREE from 'three';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { GLTF, GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { getCarEraSpec } from '../data/cars';
import {
  CAR_ASSET_CONTRACT,
  CAR_LOD_THRESHOLDS,
  computeBrakeGlowIntensity,
  computeContactSquashScale,
} from '../rendering/CarAssetContract';
import { CarEraId, LiveryOption, TireCompound } from '../types/racing';
import { getDeviceProfile, getRecommendedAnisotropy } from './deviceProfile';
import { F1CarRig } from './f1CarBuilder';
import { ProceduralTexturePack } from './proceduralTextures';

const GLB_MODEL_URL = '/models/car_model.glb';

let cachedGlbPromise: Promise<GLTF> | null = null;
const tintedPaintCache = new Map<string, THREE.CanvasTexture>();
const tintedSidewallCache = new Map<TireCompound, THREE.CanvasTexture>();

export function preloadCarGlb(): Promise<GLTF> {
  if (!cachedGlbPromise) {
    const loader = new GLTFLoader();
    try {
      loader.setMeshoptDecoder(MeshoptDecoder);
    } catch {
      // Optional meshopt decoder setup fallback
    }
    cachedGlbPromise = loader.loadAsync(GLB_MODEL_URL);
  }
  return cachedGlbPromise;
}

function getImageSourceFromTexture(tex: THREE.Texture | null | undefined): CanvasImageSource | null {
  if (!tex || !tex.image) return null;
  const img = tex.image as { width?: number; height?: number };
  if (!img.width || !img.height) return null;
  return tex.image as CanvasImageSource;
}

function getOrCreateTintedPaintTexture(
  originalTex: THREE.Texture | null,
  livery: LiveryOption
): THREE.Texture | null {
  if (!originalTex) return null;
  if (livery.id === 'apex') return originalTex;

  const cacheKey = `${livery.id}:${livery.primary}`;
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

  // Pre-computed 256-entry Livery Shade LUT (avoids per-pixel float math across 262k pixels)
  const rLut = new Uint8Array(256);
  const gLut = new Uint8Array(256);
  const bLut = new Uint8Array(256);
  for (let i = 0; i < 256; i++) {
    const lum = i / 255;
    const shadeFactor = Math.min(1.08, 0.42 + lum * 1.45);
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
    // Preserve gold/accent striping & bright trim while tinting neutral dark/mid paint panels
    if (maxC > 85 && maxC - minC > maxC * 0.28 && r > g * 1.05 && g > b * 1.2) {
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

  // Detect radial sidewall ring bands (warm yellow arc rows in the factory UV sheet)
  // vs printed brand lettering (IRELLI / P ZERO / barcodes) and replace lettering cleanly.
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
        // Continuous clean solid color ring with zero brand text gaps
        d[idx] = cr;
        d[idx + 1] = cg;
        d[idx + 2] = cb;
      } else {
        const r = d[idx];
        const g = d[idx + 1];
        const b = d[idx + 2];
        const maxC = Math.max(r, g, b);
        if (maxC > 68) {
          // Neutralize white P ZERO / barcode graphics into clean matte rubber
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

function isMarkingMesh(mesh: THREE.Mesh): boolean {
  const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
  if (mats.some((m) => HIDDEN_MARKING_MATERIAL_NAMES.has(m.name))) {
    return true;
  }
  const lower = mesh.name.toLowerCase();
  return lower.includes('decal') || lower.includes('_number') || lower.includes('sw_name');
}

function cloneGlbSceneGraph(
  source: THREE.Object3D,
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
        if (mat.name === 'APXGP_paint' && isDesktop && (mat as THREE.MeshStandardMaterial).isMeshStandardMaterial) {
          const srcStd = mat as THREE.MeshStandardMaterial;
          const phys = new THREE.MeshPhysicalMaterial({
            name: srcStd.name,
            map: srcStd.map,
            normalMap: srcStd.normalMap,
            normalScale: srcStd.normalScale?.clone(),
            roughnessMap: srcStd.roughnessMap,
            metalnessMap: srcStd.metalnessMap,
            aoMap: srcStd.aoMap,
            color: srcStd.color.clone(),
            roughness: 0.15,
            metalness: 0.36,
            clearcoat: 1.0,
            clearcoatRoughness: 0.05,
            envMapIntensity: 1.42,
          });
          cloned = phys;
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
    clone.add(cloneGlbSceneGraph(child, materialClones, maxAniso));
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

const _box = new THREE.Box3();
const _center = new THREE.Vector3();
const _size = new THREE.Vector3();
const _tmpVec = new THREE.Vector3();

export async function createGlbF1CarRig(
  initialLivery: LiveryOption,
  textures: ProceduralTexturePack,
  eraId: CarEraId = '2026',
  maxAnisotropy = 8
): Promise<F1CarRig> {
  const gltf = await preloadCarGlb();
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

  const modelRoot = cloneGlbSceneGraph(gltf.scene, materialClones, maxAnisotropy);
  materialClones.forEach((m) => clonedMaterials.push(m));

  const rawWheelbase = 3.5718;
  const carScale = THREE.MathUtils.clamp(spec.wheelbase / rawWheelbase, 0.88, 1.02);
  modelRoot.scale.setScalar(carScale);
  bodyTiltGroup.add(modelRoot);

  // Ground lowest tyre surface cleanly at y = 0
  group.updateMatrixWorld(true);
  _box.setFromObject(modelRoot);
  modelRoot.position.y -= _box.min.y;
  group.updateMatrixWorld(true);

  // Grounding soft contact shadow underneath chassis
  const shadowGeo = new THREE.PlaneGeometry(2.65 * carScale, 5.75 * carScale);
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
  contactShadow.position.set(0, 0.022, 0.14 * carScale);
  group.add(contactShadow);

  const shadowKeywords = ['APXGP_paint', 'APXGP_carbon', 'FWING_paint', 'RWING_paint', 'TYRE_'];

  let paintMat: THREE.MeshStandardMaterial | null = null;
  let originalPaintMap: THREE.Texture | null = null;
  let sidewallMat: THREE.MeshStandardMaterial | null = null;
  let originalSidewallMap: THREE.Texture | null = null;
  const brakeDiscMats: THREE.MeshStandardMaterial[] = [];
  let rearLightMat: THREE.MeshStandardMaterial | null = null;

  const deviceProfile = getDeviceProfile();
  modelRoot.traverse((obj) => {
    if (!(obj as THREE.Mesh).isMesh) return;
    const mesh = obj as THREE.Mesh;

    // Strip all sponsor decals, team branding, and car numbers for clean IP safety
    if (isMarkingMesh(mesh)) {
      mesh.visible = false;
      mesh.castShadow = false;
      return;
    }

    let casts = false;
    if (!deviceProfile.isMobilePhone) {
      let cursor: THREE.Object3D | null = mesh;
      while (cursor && cursor !== modelRoot) {
        if (shadowKeywords.some((kw) => cursor!.name.includes(kw))) {
          casts = true;
          break;
        }
        cursor = cursor.parent;
      }
    }
    mesh.castShadow = casts;
    mesh.receiveShadow = false;

    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const mat of mats) {
      const std = mat as THREE.MeshStandardMaterial;
      if (!mat.transparent) {
        mat.side = THREE.FrontSide;
      }
      if (mat.name === 'APXGP_paint' && !paintMat) {
        paintMat = std;
        originalPaintMap = std.map;
        std.roughness = 0.17;
        std.metalness = 0.35;
        std.envMapIntensity = 1.25;
      } else if (mat.name === 'TYRE_SIDES' && !sidewallMat) {
        sidewallMat = std;
        originalSidewallMap = std.map;
        std.roughness = 0.62;
      } else if (mat.name === 'DISCS') {
        std.emissive.setHex(0xff4500);
        std.emissiveIntensity = 0;
        if (!brakeDiscMats.includes(std)) brakeDiscMats.push(std);
      } else if (mat.name === 'REAR_LIGHT' && !rearLightMat) {
        rearLightMat = std;
        std.emissive.setHex(0xff1414);
        std.emissiveIntensity = 0.4;
      }
    }
  });

  const ersLightMat =
    rearLightMat ??
    new THREE.MeshStandardMaterial({
      color: 0x450a0a,
      emissive: 0xff1111,
      emissiveIntensity: 0.3,
    });
  if (!rearLightMat) localMaterials.push(ersLightMat);

  let ersGlowSprite: THREE.Sprite | null = null;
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

  // --- Articulated Front Steering + Non-Spinning Uprights + 4-Wheel Spin & Suspension Travel ---
  const frontLeftSteer = new THREE.Group();
  frontLeftSteer.name = CAR_ASSET_CONTRACT.wheels.FL.steerPivot!;
  const frontRightSteer = new THREE.Group();
  frontRightSteer.name = CAR_ASSET_CONTRACT.wheels.FR.steerPivot!;
  const wheelSpinGroups: THREE.Group[] = [];
  const uprightGroups: { group: THREE.Group; baseY: number }[] = [];

  // Split shared DISCS material into front vs rear materials for accurate front/rear brake-bias glow
  const axleDiscMats: THREE.MeshStandardMaterial[] = [];
  const baseDiscMat = brakeDiscMats[0];
  if (baseDiscMat) {
    const frontDiscMat = baseDiscMat.clone();
    const rearDiscMat = baseDiscMat.clone();
    localMaterials.push(frontDiscMat, rearDiscMat);
    axleDiscMats.push(frontDiscMat, rearDiscMat);
  }

  const attachWheel = (
    wheelName: string,
    caliperName: string | null,
    steerGroup: THREE.Group | null,
    contract: typeof CAR_ASSET_CONTRACT.wheels.FL,
    isFront: boolean
  ) => {
    const wheelNode = findNode(modelRoot, wheelName);
    if (!wheelNode) return;

    if (axleDiscMats.length === 2) {
      const targetMat = isFront ? axleDiscMats[0] : axleDiscMats[1];
      wheelNode.traverse((sub) => {
        if (!(sub as THREE.Mesh).isMesh) return;
        const m = sub as THREE.Mesh;
        if (!Array.isArray(m.material) && m.material?.name === 'DISCS') {
          m.material = targetMat;
        }
      });
    }

    _box.setFromObject(wheelNode);
    _box.getCenter(_center);

    const spinGroup = new THREE.Group();
    spinGroup.name = contract.spinGroup;
    if (steerGroup) {
      steerGroup.position.copy(_center);
      nearRoot.add(steerGroup);
      uprightGroups.push({ group: steerGroup, baseY: _center.y });

      if (caliperName) {
        const calNode = findNode(modelRoot, caliperName);
        if (calNode) {
          calNode.name = contract.caliper;
          steerGroup.attach(calNode);
        }
      }

      steerGroup.add(spinGroup);
    } else {
      const uprightGroup = new THREE.Group();
      uprightGroup.name = contract.uprightGroup;
      uprightGroup.position.copy(_center);
      nearRoot.add(uprightGroup);
      uprightGroups.push({ group: uprightGroup, baseY: _center.y });

      if (caliperName) {
        const calNode = findNode(modelRoot, caliperName);
        if (calNode) {
          calNode.name = contract.caliper;
          uprightGroup.attach(calNode);
        }
      }

      uprightGroup.add(spinGroup);
    }

    spinGroup.attach(wheelNode);
    wheelSpinGroups.push(spinGroup);
  };

  attachWheel('WHEEL_LF_128', 'SUSP_LF_7', frontLeftSteer, CAR_ASSET_CONTRACT.wheels.FL, true);
  attachWheel('WHEEL_RF_66', 'SUSP_RF_45', frontRightSteer, CAR_ASSET_CONTRACT.wheels.FR, true);
  attachWheel('WHEEL_LR_56', 'SUSP_LR_14', null, CAR_ASSET_CONTRACT.wheels.RL, false);
  attachWheel('WHEEL_RR_118', 'SUSP_RR_28', null, CAR_ASSET_CONTRACT.wheels.RR, false);

  if (axleDiscMats.length === 2) {
    brakeDiscMats.length = 0;
    brakeDiscMats.push(axleDiscMats[0], axleDiscMats[1]);
  }

  // --- Articulated Rear Wing DRS Flap (DRS_76) & 2026 Front Wing Active Elements ---
  let drsPivot: THREE.Group | null = null;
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

  let frontActivePivot: THREE.Group | null = null;
  const fwingNode = findNode(modelRoot, 'FWING_22');
  if (fwingNode && eraId === '2026') {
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

  // Merge all static non-articulated chassis meshes left in modelRoot grouped by material (~41 draw calls -> ~6)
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
    // Compute common attribute intersection so mergeGeometries never mismatches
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

  // --- Articulated Cockpit Steering Wheel (STEER_HR_105) + Live LCD + 11 Shift LEDs ---
  const steeringWheelGroup = new THREE.Group();
  const steerNode = findNode(modelRoot, 'STEER_HR_105');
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
  for (let i = 1; i <= 11; i++) {
    const tagPrefix = `TAG_${i}_`;
    let tagNode: THREE.Object3D | null = null;
    steerNode?.traverse((c) => {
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

  const drsOnLedMat = new THREE.MeshBasicMaterial({ color: 0x064e3b });
  const drsAvailLedMat = new THREE.MeshBasicMaterial({ color: 0x1e293b });
  localMaterials.push(drsOnLedMat, drsAvailLedMat);
  const tagDrs = steerNode ? findNode(steerNode, 'TAG_DRS_103') : null;
  const tagDrsAvail = steerNode ? findNode(steerNode, 'TAG_DRS_AVAILABLE_104') : null;
  tagDrs?.traverse((sub) => {
    if ((sub as THREE.Mesh).isMesh) (sub as THREE.Mesh).material = drsOnLedMat;
  });
  tagDrsAvail?.traverse((sub) => {
    if ((sub as THREE.Mesh).isMesh) (sub as THREE.Mesh).material = drsAvailLedMat;
  });

  const dashCanvas = document.createElement('canvas');
  dashCanvas.width = 256;
  dashCanvas.height = 128;
  const dashCtx = dashCanvas.getContext('2d')!;
  const dashTex = new THREE.CanvasTexture(dashCanvas);
  dashTex.colorSpace = THREE.SRGBColorSpace;
  dashTex.flipY = false;
  localTextures.push(dashTex);

  const lcdMat = new THREE.MeshBasicMaterial({ map: dashTex });
  localMaterials.push(lcdMat);
  const lcdNode = steerNode ? findNode(steerNode, 'lcd_84') : null;
  lcdNode?.traverse((sub) => {
    if ((sub as THREE.Mesh).isMesh) (sub as THREE.Mesh).material = lcdMat;
  });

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

  const setLivery = (livery: LiveryOption) => {
    if (!paintMat) return;
    const tinted = getOrCreateTintedPaintTexture(originalPaintMap, livery);
    if (tinted) {
      paintMat.map = tinted;
      paintMat.color.setHex(0xffffff);
    } else {
      paintMat.color.set(livery.primary);
    }
    paintMat.needsUpdate = true;
  };

  const setTireCompound = (compound: TireCompound) => {
    if (!sidewallMat) return;
    const tinted = getOrCreateCompoundSidewallTexture(originalSidewallMap, compound);
    if (tinted) {
      sidewallMat.map = tinted;
      sidewallMat.needsUpdate = true;
    }
  };

  setLivery(initialLivery);
  setTireCompound('Soft');

  // Lightweight Mid (32m) and Far (95m) LOD proxies sharing paintMat
  const proxyPaintMat =
    paintMat ??
    new THREE.MeshStandardMaterial({ color: new THREE.Color(initialLivery.primary), roughness: 0.25, metalness: 0.35 });
  if (!paintMat) localMaterials.push(proxyPaintMat);
  const proxyDarkMat = new THREE.MeshStandardMaterial({ color: 0x181b22, roughness: 0.8 });
  localMaterials.push(proxyDarkMat);

  const midBodyGeo = new THREE.BoxGeometry(0.7, 0.36, spec.wheelbase + 0.9);
  const midFwGeo = new THREE.BoxGeometry(1.82 * carScale, 0.08, 0.38);
  const midRwGeo = new THREE.BoxGeometry(1.12 * carScale, 0.16, 0.34);
  const midWheelGeo = new THREE.CylinderGeometry(spec.wheelRadiusRear, spec.wheelRadiusRear, 0.35, 10);
  midWheelGeo.rotateZ(Math.PI / 2);
  const farBoxGeo = new THREE.BoxGeometry(1.45 * carScale, 0.44, spec.wheelbase + 0.7);
  localGeometries.push(midBodyGeo, midFwGeo, midRwGeo, midWheelGeo, farBoxGeo);

  const midBody = new THREE.Mesh(midBodyGeo, proxyPaintMat);
  midBody.position.set(0, 0.34, 0.05);
  const midFw = new THREE.Mesh(midFwGeo, proxyDarkMat);
  midFw.position.set(0, 0.14, spec.wheelbase * 0.56);
  const midRw = new THREE.Mesh(midRwGeo, proxyPaintMat);
  midRw.position.set(0, 0.84, -spec.wheelbase * 0.55);
  midRoot.add(midBody, midFw, midRw);
  for (const s of [-1, 1]) {
    const wf = new THREE.Mesh(midWheelGeo, proxyDarkMat);
    wf.position.set(s * spec.trackWidth, spec.wheelRadiusFront, spec.wheelbase * 0.52);
    const wr = new THREE.Mesh(midWheelGeo, proxyDarkMat);
    wr.position.set(s * spec.trackWidth, spec.wheelRadiusRear, -spec.wheelbase * 0.48);
    midRoot.add(wf, wr);
  }
  const farBody = new THREE.Mesh(farBoxGeo, proxyPaintMat);
  farBody.position.set(0, 0.32, 0);
  farRoot.add(farBody);

  const baseBodyY = bodyTiltGroup.position.y;

  return {
    group,
    eraId,
    bodyTiltGroup,
    frontLeftSteer,
    frontRightSteer,
    wheelMeshes: [],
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
      rideHeightDeltaM = 0
    ) => {
      frontLeftSteer.rotation.y = steerAngle;
      frontRightSteer.rotation.y = steerAngle;
      steeringWheelGroup.rotation.z = -steerAngle * 2.1;

      for (let i = 0; i < wheelSpinGroups.length; i++) {
        wheelSpinGroups[i].rotation.x = wheelSpinAngle;
        if (wheelLoadsN && i < wheelLoadsN.length) {
          wheelSpinGroups[i].scale.set(1, computeContactSquashScale(wheelLoadsN[i]), 1);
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
      ersLightMat.emissiveIntensity =
        (braking ? 3.8 : rainBlink ? 3.2 : 0.45 + nightFactor * 2.2) * pulse;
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

/**
 * Interactive 2026 GLB Explorer Handle for Paddock Section 3.
 * Uses the exact same logo-free studio car_model.glb, oriented +X forward / +Y up
 * to match the historical era showroom framing, with interactive per-part selection,
 * ghosting, exploded view, wheel-corner isolation, airflow streamlines, and HUD metrics.
 */
export async function createGlbExplorerCar(
  livery: LiveryOption,
  maxAnisotropy = 8
): Promise<import('./explorerCarBuilder').ExplorerCarHandle> {
  const gltf = await preloadCarGlb();
  const root = new THREE.Group();
  const carSpace = new THREE.Group();
  // Match explorerCarBuilder coordinate convention: +X = forward, +Y = up, +Z = driver-right toward camera
  carSpace.rotation.y = Math.PI / 2;
  root.add(carSpace);

  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];
  const localTextures: THREE.Texture[] = [];

  const materialClones = new Map<THREE.Material, THREE.Material>();
  const modelRoot = cloneGlbSceneGraph(gltf.scene, materialClones, maxAnisotropy);
  materialClones.forEach((m) => materials.push(m));

  const spec = getCarEraSpec('2026');
  const rawWheelbase = 3.5718;
  const carScale = THREE.MathUtils.clamp(spec.wheelbase / rawWheelbase, 0.9, 1.02);
  modelRoot.scale.setScalar(carScale);
  carSpace.add(modelRoot);

  root.updateMatrixWorld(true);
  _box.setFromObject(modelRoot);
  modelRoot.position.y -= _box.min.y;
  root.updateMatrixWorld(true);

  let paintMat: THREE.MeshStandardMaterial | null = null;
  let originalPaintMap: THREE.Texture | null = null;
  let sidewallMat: THREE.MeshStandardMaterial | null = null;
  let originalSidewallMap: THREE.Texture | null = null;

  modelRoot.traverse((obj) => {
    if (!(obj as THREE.Mesh).isMesh) return;
    const mesh = obj as THREE.Mesh;

    if (isMarkingMesh(mesh)) {
      mesh.visible = false;
      mesh.castShadow = false;
      return;
    }

    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const mat of mats) {
      const std = mat as THREE.MeshStandardMaterial;
      if (mat.name === 'APXGP_paint' && !paintMat) {
        paintMat = std;
        originalPaintMap = std.map;
        std.roughness = 0.16;
        std.metalness = 0.36;
        std.envMapIntensity = 1.3;
      } else if (mat.name === 'TYRE_SIDES' && !sidewallMat) {
        sidewallMat = std;
        originalSidewallMap = std.map;
        std.roughness = 0.62;
      } else if (mat.name === 'REAR_LIGHT') {
        std.emissive.setHex(0xff1414);
        std.emissiveIntensity = 0.95;
      }
    }
  });

  if (paintMat) {
    const tinted = getOrCreateTintedPaintTexture(originalPaintMap, livery);
    if (tinted) {
      (paintMat as THREE.MeshStandardMaterial).map = tinted;
      (paintMat as THREE.MeshStandardMaterial).color.setHex(0xffffff);
    } else {
      (paintMat as THREE.MeshStandardMaterial).color.set(livery.primary);
    }
    (paintMat as THREE.MeshStandardMaterial).needsUpdate = true;
  }

  if (sidewallMat) {
    const tintedSide = getOrCreateCompoundSidewallTexture(originalSidewallMap, 'Soft');
    if (tintedSide) {
      (sidewallMat as THREE.MeshStandardMaterial).map = tintedSide;
      (sidewallMat as THREE.MeshStandardMaterial).needsUpdate = true;
    }
  }

  // Clone each part's mesh materials independently so hover/selection highlights
  // and layer ghosting apply strictly to the targeted assembly
  const parts: THREE.Group[] = [];
  const registerNodeAsPart = (
    key: string,
    nodes: (THREE.Object3D | null)[],
    opts: {
      layer: import('./explorerCarBuilder').ExplorerLayerId;
      d: [number, number, number];
      iso?: 'pu' | 'co';
      side?: number;
      fr?: boolean;
    }
  ) => {
    const valid = nodes.filter((n): n is THREE.Object3D => Boolean(n));
    if (valid.length === 0) return;

    const g = new THREE.Group();
    carSpace.add(g);
    for (const node of valid) {
      g.attach(node);
    }

    const partMatMap = new Map<THREE.Material, THREE.Material>();
    g.traverse((sub) => {
      if (!(sub as THREE.Mesh).isMesh || !sub.visible) return;
      const mesh = sub as THREE.Mesh;
      const swap = (m: THREE.Material): THREE.Material => {
        let pm = partMatMap.get(m);
        if (!pm) {
          pm = m.clone();
          materials.push(pm);
          partMatMap.set(m, pm);
        }
        return pm;
      };
      if (Array.isArray(mesh.material)) {
        mesh.material = mesh.material.map(swap);
        const firstStd = mesh.material[0] as THREE.MeshStandardMaterial;
        mesh.userData.origEmissive = (firstStd.emissive ?? new THREE.Color(0x000000)).clone();
        mesh.userData.origEmissiveInt = firstStd.emissiveIntensity ?? 0;
        mesh.userData.origOpacity = firstStd.opacity ?? 1;
        mesh.userData.origTransparent = firstStd.transparent ?? false;
      } else if (mesh.material) {
        mesh.material = swap(mesh.material);
        const std = mesh.material as THREE.MeshStandardMaterial;
        mesh.userData.origEmissive = (std.emissive ?? new THREE.Color(0x000000)).clone();
        mesh.userData.origEmissiveInt = std.emissiveIntensity ?? 0;
        mesh.userData.origOpacity = std.opacity ?? 1;
        mesh.userData.origTransparent = std.transparent ?? false;
      }
    });

    carSpace.updateMatrixWorld(true);
    _box.setFromObject(g);
    _box.getCenter(_center);
    carSpace.worldToLocal(_center);

    const meta: import('./explorerCarBuilder').ExplorerPartMeta = {
      key,
      layer: opts.layer,
      isolate: opts.iso,
      isFront: opts.fr,
      side: opts.side,
      explodeVec: new THREE.Vector3(...opts.d),
      basePos: g.position.clone(),
      center: _center.clone(),
      visibilityState: 0,
    };
    g.userData.meta = meta;
    parts.push(g);
  };

  // Aero assemblies
  registerNodeAsPart('fw', [findNode(modelRoot, 'FWING_22')], {
    layer: 'aero',
    d: [0, 0.08, 0.85],
  });
  registerNodeAsPart('rw', [findNode(modelRoot, 'RWING_34')], {
    layer: 'aero',
    d: [0, 0.28, -0.75],
  });
  registerNodeAsPart('rwf', [findNode(modelRoot, 'DRS_76')], {
    layer: 'aero',
    d: [0, 0.62, -0.62],
  });

  // Running gear corners separated cleanly per component
  const corners: {
    wheelName: string;
    calName: string;
    wbNames: string[];
    prName?: string;
    isFront: boolean;
    sideSign: number;
  }[] = [
    {
      wheelName: 'WHEEL_LF_128',
      calName: 'SUSP_LF_7',
      wbNames: ['SUS_WBBOT_FL_11', 'SUS_WBTOP_FL_48', 'SUS_STEER_FL_50'],
      prName: 'SUS_ROD_FL_25',
      isFront: true,
      sideSign: 1,
    },
    {
      wheelName: 'WHEEL_RF_66',
      calName: 'SUSP_RF_45',
      wbNames: ['SUS_WBBOT_FR_17', 'SUS_WBTOP_FR_59', 'SUS_STEER_FR_30'],
      prName: 'SUS_ROD_FR_37',
      isFront: true,
      sideSign: -1,
    },
    {
      wheelName: 'WHEEL_LR_56',
      calName: 'SUSP_LR_14',
      wbNames: ['SUSP3_122'],
      isFront: false,
      sideSign: 1,
    },
    {
      wheelName: 'WHEEL_RR_118',
      calName: 'SUSP_RR_28',
      wbNames: ['SUSP4_131'],
      isFront: false,
      sideSign: -1,
    },
  ];

  for (const c of corners) {
    const wheelNode = findNode(modelRoot, c.wheelName);
    let tyreNode: THREE.Object3D | null = null;
    let rimNode: THREE.Object3D | null = null;
    let discNode: THREE.Object3D | null = null;
    wheelNode?.children.forEach((ch) => {
      if (ch.name.startsWith('TYRE_')) tyreNode = ch;
      else if (ch.name.startsWith('wheel_')) rimNode = ch;
      else if (ch.name.startsWith('disc_')) discNode = ch;
    });

    let outwardSign = c.sideSign;
    let cameraFacingSide = c.sideSign;
    if (wheelNode) {
      root.updateMatrixWorld(true);
      _box.setFromObject(wheelNode);
      _box.getCenter(_center);
      // In root space (+Z faces camera at [5.4, 2.5, 4.8])
      cameraFacingSide = _center.z >= 0 ? 1 : -1;
      // In carSpace local coordinates, wheel X is +/- track width
      carSpace.worldToLocal(_center);
      outwardSign = _center.x >= 0 ? 1 : -1;
    }

    const cornerOpts = {
      layer: 'run' as const,
      iso: 'co' as const,
      fr: c.isFront,
      side: cameraFacingSide,
    };
    registerNodeAsPart(c.isFront ? 'tyF' : 'tyR', [tyreNode], {
      ...cornerOpts,
      d: [outwardSign * 0.9, 0, 0],
    });
    registerNodeAsPart('rim', [rimNode], {
      ...cornerOpts,
      d: [outwardSign * 0.56, 0, 0],
    });
    registerNodeAsPart('disc', [discNode], {
      ...cornerOpts,
      d: [outwardSign * 0.24, 0, 0],
    });
    registerNodeAsPart('cal', [findNode(modelRoot, c.calName)], {
      ...cornerOpts,
      d: [outwardSign * 0.14, 0.28, 0],
    });
    registerNodeAsPart(
      'wb',
      c.wbNames.map((n) => findNode(modelRoot, n)),
      { ...cornerOpts, d: [0, 0.34, 0] }
    );
    if (c.prName) {
      registerNodeAsPart('pr', [findNode(modelRoot, c.prName)], {
        ...cornerOpts,
        d: [0, 0.55, 0],
      });
    }
  }

  // Bodywork / cockpit / steering wheel / rear light
  registerNodeAsPart('whl', [findNode(modelRoot, 'STEER_HR_105')], {
    layer: 'body',
    d: [0, 0.52, 0.15],
  });
  registerNodeAsPart('lt', [findNode(modelRoot, 'rear_light_119')], {
    layer: 'body',
    d: [0, 0, -0.4],
  });
  registerNodeAsPart('pod', [findNode(modelRoot, 'MIRRORL_8'), findNode(modelRoot, 'MIRRORR_60')], {
    layer: 'body',
    d: [0, 0.38, 0],
  });
  registerNodeAsPart('tub', [findNode(modelRoot, 'APXGP_112')], {
    layer: 'body',
    d: [0, 0.04, 0],
  });

  // Packaged internal Power Unit & ERS cutaway core visible in X-Ray / Isolate PU / Energy Flow
  const explorerProfile = getDeviceProfile();
  const makeCutawayMat = (params: THREE.MeshStandardMaterialParameters) =>
    explorerProfile.isMobileOrTablet
      ? new THREE.MeshStandardMaterial(params)
      : new THREE.MeshPhysicalMaterial(params);
  const puShellMat = makeCutawayMat({
    color: 0x7d848e,
    metalness: 0.9,
    roughness: 0.32,
  });
  const mguMat = makeCutawayMat({
    color: 0xb87333,
    metalness: 0.95,
    roughness: 0.28,
  });
  const batMat = makeCutawayMat({
    color: 0x1b2a46,
    emissive: 0x0a4a52,
    emissiveIntensity: 0.75,
    metalness: 0.6,
    roughness: 0.35,
  });
  const exhMat = makeCutawayMat({
    color: 0x9a7a3c,
    emissive: 0x501400,
    emissiveIntensity: 0.55,
    metalness: 0.9,
    roughness: 0.36,
  });
  materials.push(puShellMat, mguMat, batMat, exhMat);

  const registerSynthPu = (
    key: string,
    buildMesh: () => THREE.Object3D,
    d: [number, number, number]
  ) => {
    const obj = buildMesh();
    const g = new THREE.Group();
    g.add(obj);
    carSpace.add(g);
    g.traverse((sub) => {
      if (!(sub as THREE.Mesh).isMesh) return;
      const m = ((sub as THREE.Mesh).material as THREE.MeshStandardMaterial).clone();
      materials.push(m);
      (sub as THREE.Mesh).material = m;
      sub.userData.origEmissive = m.emissive.clone();
      sub.userData.origEmissiveInt = m.emissiveIntensity;
      sub.userData.origOpacity = m.opacity;
      sub.userData.origTransparent = m.transparent;
    });
    carSpace.updateMatrixWorld(true);
    _box.setFromObject(g);
    _box.getCenter(_center);
    carSpace.worldToLocal(_center);
    const meta: import('./explorerCarBuilder').ExplorerPartMeta = {
      key,
      layer: 'pu',
      isolate: 'pu',
      explodeVec: new THREE.Vector3(...d),
      basePos: g.position.clone(),
      center: _center.clone(),
      visibilityState: 0,
    };
    g.userData.meta = meta;
    parts.push(g);
  };

  registerSynthPu(
    'ice',
    () => {
      const geo = new THREE.BoxGeometry(0.32, 0.28, 0.72);
      geometries.push(geo);
      const m = new THREE.Mesh(geo, puShellMat);
      m.position.set(0, 0.32, -0.78);
      return m;
    },
    [0, -0.38, 0]
  );
  registerSynthPu(
    'mgu',
    () => {
      const geo = new THREE.CylinderGeometry(0.085, 0.085, 0.14, 18);
      geo.rotateZ(Math.PI / 2);
      geometries.push(geo);
      const m = new THREE.Mesh(geo, mguMat);
      m.position.set(0, 0.3, -1.24);
      return m;
    },
    [0, -0.35, -0.45]
  );
  registerSynthPu(
    'es',
    () => {
      const geo = new THREE.BoxGeometry(0.34, 0.1, 0.54);
      geometries.push(geo);
      const m = new THREE.Mesh(geo, batMat);
      m.position.set(0, 0.14, -0.1);
      return m;
    },
    [0, -0.45, 0.35]
  );
  registerSynthPu(
    'exh',
    () => {
      const curve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, 0.42, -1.05),
        new THREE.Vector3(0, 0.48, -1.65),
        new THREE.Vector3(0, 0.44, -2.18),
      ]);
      const geo = new THREE.TubeGeometry(curve, 18, 0.03, 8, false);
      geometries.push(geo);
      return new THREE.Mesh(geo, exhMat);
    },
    [0, 0.3, -0.35]
  );

  // Leader lines
  const leaderGeo = new THREE.BufferGeometry();
  leaderGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(parts.length * 6), 3));
  geometries.push(leaderGeo);
  const leaderMat = new THREE.LineBasicMaterial({ color: 0x06b6d4, transparent: true, opacity: 0.75 });
  materials.push(leaderMat);
  const leaderLines = new THREE.LineSegments(leaderGeo, leaderMat);
  leaderLines.frustumCulled = false;
  carSpace.add(leaderLines);

  // Clean longitudinal airflow streamlines aligned to +Z forward / +Y up in carSpace
  const NS = explorerProfile.isMobileOrTablet ? 32 : 56;
  const LN = explorerProfile.isMobileOrTablet ? 16 : 24;
  const profilePoints: [number, number][] = [
    [3.0, 0.04],
    [2.65, 0.18],
    [2.1, 0.3],
    [1.35, 0.42],
    [0.65, 0.65],
    [0.05, 0.88],
    [-0.55, 0.94],
    [-1.2, 0.68],
    [-1.95, 0.56],
    [-2.45, 0.86],
    [-3.3, 0.35],
  ];
  const profY = (z: number) => {
    for (let i = 0; i < profilePoints.length - 1; i++) {
      const a = profilePoints[i];
      const b = profilePoints[i + 1];
      if (z <= a[0] && z >= b[0]) {
        return a[1] + ((b[1] - a[1]) * (a[0] - z)) / (a[0] - b[0]);
      }
    }
    return 0.08;
  };
  const streams = Array.from({ length: NS }, (_, idx) => ({
    x: (((idx * 37) % NS) / NS - 0.5) * 2.0,
    y: 0.08 + (((idx * 19) % 13) / 13) * 1.05,
    o: ((idx * 29) % 80) * 0.1,
  }));
  const airGeo = new THREE.BufferGeometry();
  const airArr = new Float32Array(NS * (LN - 1) * 6);
  airGeo.setAttribute('position', new THREE.BufferAttribute(airArr, 3));
  geometries.push(airGeo);
  const airMat = new THREE.LineBasicMaterial({ color: 0x06b6d4, transparent: true, opacity: 0.6 });
  materials.push(airMat);
  const airflowLines = new THREE.LineSegments(airGeo, airMat);
  airflowLines.frustumCulled = false;
  carSpace.add(airflowLines);

  // Energy Flow Particles (Exhaust + High Voltage Bus)
  const exhaustCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0.38, -0.82),
    new THREE.Vector3(0, 0.46, -1.35),
    new THREE.Vector3(0, 0.45, -2.18),
  ]);
  const hvCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0.16, -0.08),
    new THREE.Vector3(0, 0.14, -0.6),
    new THREE.Vector3(0, 0.24, -1.05),
    new THREE.Vector3(0, 0.3, -1.24),
  ]);
  const makePoints = (count: number, color: number) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
    geometries.push(g);
    const m = new THREE.PointsMaterial({
      size: 0.075,
      color,
      transparent: true,
      opacity: 0.95,
      depthTest: false,
    });
    materials.push(m);
    const pts = new THREE.Points(g, m);
    pts.frustumCulled = false;
    pts.visible = false;
    carSpace.add(pts);
    return pts;
  };
  const exhaustParticles = makePoints(14, 0xff7a1a);
  const hvParticles = makePoints(14, 0x19e3d1);

  let flowPhase = 0;

  return {
    root,
    parts,
    activeFlaps: [],
    leaderLines,
    airflowLines,
    exhaustParticles,
    hvParticles,
    getPartByKey: (key: string) => parts.find((p) => (p.userData.meta as import('./explorerCarBuilder').ExplorerPartMeta).key === key),
    updateAnimation: ({
      t,
      dt,
      explode,
      iso,
      layers,
      aeroXRatio,
      showAirflow,
      showEnergy,
      selectedKey,
      hoveredKey,
    }) => {
      const pickables: THREE.Mesh[] = [];
      const kScale = explode * (iso ? 1.55 : 1);
      const lp = (leaderLines.geometry.attributes.position as THREE.BufferAttribute).array as Float32Array;

      parts.forEach((g, idx) => {
        const meta = g.userData.meta as import('./explorerCarBuilder').ExplorerPartMeta;
        const st: import('./explorerCarBuilder').ExplorerLayerMode = iso
          ? meta.isolate === iso && (iso !== 'co' || (Boolean(meta.isFront) && (meta.side ?? 0) > 0))
            ? 0
            : 2
          : layers[meta.layer];

        meta.visibilityState = st;
        g.visible = st < 2;

        const d = meta.explodeVec;
        g.position.set(
          meta.basePos.x + d.x * kScale,
          meta.basePos.y + d.y * kScale,
          meta.basePos.z + d.z * kScale
        );

        const isSel = selectedKey === meta.key;
        const isHov = hoveredKey === meta.key && !isSel;

        g.traverse((node) => {
          if (node instanceof THREE.Mesh && node.visible) {
            const mats = Array.isArray(node.material) ? node.material : [node.material];
            for (const rawMat of mats) {
              const m = rawMat as THREE.MeshStandardMaterial;
              m.transparent = st === 1 || Boolean(node.userData.origTransparent);
              m.opacity = st === 1 ? 0.12 : Number(node.userData.origOpacity ?? 1);
              m.depthWrite = st !== 1;

              if (m.emissive) {
                if (isSel) {
                  m.emissive.setHex(0x06b6d4);
                  m.emissiveIntensity = 0.45 + 0.25 * Math.sin(t * 5);
                } else if (isHov) {
                  m.emissive.setHex(0x06b6d4);
                  m.emissiveIntensity = 0.22;
                } else {
                  if (node.userData.origEmissive) {
                    m.emissive.copy(node.userData.origEmissive as THREE.Color);
                  }
                  m.emissiveIntensity = Number(node.userData.origEmissiveInt ?? 0);
                }
              }
            }
            if (st === 0) pickables.push(node);
          }
        });

        const on = explode > 0.01 && g.visible;
        const c = meta.center;
        if (on) {
          lp.set([c.x, c.y, c.z, c.x + d.x * kScale, c.y + d.y * kScale, c.z + d.z * kScale], idx * 6);
        } else {
          lp.set([0, 0, 0, 0, 0, 0], idx * 6);
        }
      });

      leaderLines.geometry.attributes.position.needsUpdate = true;

      airflowLines.visible = showAirflow;
      if (showAirflow) {
        const s2 = 2.4 + 1.8 * aeroXRatio;
        flowPhase += dt * s2;
        let n = 0;
        streams.forEach((s) => {
          const zh = 3.6 - ((flowPhase + s.o) % 8);
          let pz = 0;
          let py = 0;
          for (let j = 0; j < LN; j++) {
            const z = zh + j * 0.075;
            const y = Math.max(
              0.04,
              Math.max(s.y, profY(z) * (Math.abs(s.x) < 0.48 ? 1 : 0.45) + 0.05)
            );
            if (j > 0) {
              airArr.set([s.x, py, pz, s.x, y, z], n);
              n += 6;
            }
            pz = z;
            py = y;
          }
        });
        airflowLines.geometry.attributes.position.needsUpdate = true;
      }

      const showFlow = showEnergy && explode < 0.25;
      exhaustParticles.visible = showFlow;
      hvParticles.visible = showFlow;

      if (showFlow) {
        const exhArr = (exhaustParticles.geometry.attributes.position as THREE.BufferAttribute).array as Float32Array;
        for (let j = 0; j < 14; j++) {
          const p = exhaustCurve.getPointAt((t * 0.55 + j / 14) % 1);
          exhArr[j * 3] = p.x;
          exhArr[j * 3 + 1] = p.y;
          exhArr[j * 3 + 2] = p.z;
        }
        exhaustParticles.geometry.attributes.position.needsUpdate = true;

        const hvArr = (hvParticles.geometry.attributes.position as THREE.BufferAttribute).array as Float32Array;
        for (let j = 0; j < 14; j++) {
          const p = hvCurve.getPointAt((t * 0.45 + j / 14) % 1);
          hvArr[j * 3] = p.x;
          hvArr[j * 3 + 1] = p.y;
          hvArr[j * 3 + 2] = p.z;
        }
        hvParticles.geometry.attributes.position.needsUpdate = true;
      }

      return pickables;
    },
    dispose: () => {
      localTextures.forEach((t) => t.dispose());
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
    },
  };
}
