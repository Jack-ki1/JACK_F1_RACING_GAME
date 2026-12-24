import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { getCarEraSpec } from '../data/cars';
import {
  applyGpuTireDeformation,
  CAR_ASSET_CONTRACT,
  CAR_LOD_THRESHOLDS,
  computeBrakeGlowIntensity,
  computeTireContactPatchParams,
  ERA_SILHOUETTES,
  TireDeformUniforms,
} from '../rendering/CarAssetContract';
import { CarEraId, LiveryOption, TireCompound } from '../types/racing';
import { getDeviceProfile } from './deviceProfile';
import { ProceduralTexturePack } from './proceduralTextures';

export interface F1CarRig {
  group: THREE.Group;
  eraId: CarEraId;
  bodyTiltGroup: THREE.Group;
  frontLeftSteer: THREE.Group;
  frontRightSteer: THREE.Group;
  wheelMeshes: THREE.Object3D[];
  brakeDiscMats: THREE.MeshStandardMaterial[];
  ersLightMat: THREE.MeshStandardMaterial;
  steeringWheelGroup: THREE.Group;
  cockpitEyeOffset?: { x: number; y: number; z: number };
  setCockpitViewActive?: (active: boolean) => void;
  setLivery: (livery: LiveryOption) => void;
  setTireCompound: (compound: TireCompound) => void;
  updateVisuals: (
    wheelSpinAngle: number,
    steerAngle: number,
    braking: boolean,
    nightFactor: number,
    pitch: number,
    roll: number,
    drsOpen?: boolean,
    rainBlink?: boolean,
    brakeTempC?: number | readonly number[],
    wheelLoadsN?: readonly number[],
    wheelBumpOffsetsM?: readonly number[],
    rideHeightDeltaM?: number,
    lateralSlipNorm?: number | readonly number[],
    dt?: number
  ) => void;
  updateCockpitDisplay: (
    speedKmh: number,
    gear: number,
    rpmRatio?: number,
    ersEnergy?: number,
    drsOpen?: boolean,
    drsAvailable?: boolean
  ) => void;
  dispose: () => void;
}

/**
 * Generates an IP-safe motorsport racing number & geometric stripe decal canvas texture
 * for the engine cover / dorsal spine fin.
 */
function createCarDecalTexture(
  primaryHex: string,
  accentHex: string,
  twoToneWhite: boolean,
  _carNumber: string
): THREE.CanvasTexture {
  const compact = getDeviceProfile().isMobileOrTablet;
  const W = compact ? 512 : 768;
  const H = compact ? 256 : 384;
  const sx = W / 512;
  const sy = H / 256;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const ctx = c.getContext('2d')!;

  ctx.fillStyle = twoToneWhite ? '#f8fafc' : primaryHex;
  ctx.fillRect(0, 0, W, H);

  // Clean aerodynamic angled nose-to-cover split block
  ctx.fillStyle = primaryHex;
  ctx.beginPath();
  ctx.moveTo(0, 256 * sy);
  ctx.lineTo(175 * sx, 256 * sy);
  ctx.lineTo(305 * sx, 0);
  ctx.lineTo(0, 0);
  ctx.closePath();
  ctx.fill();

  // Sharp parallel speed pinstripe + subtle secondary highlight
  ctx.strokeStyle = accentHex;
  ctx.lineWidth = 9 * sx;
  ctx.beginPath();
  ctx.moveTo(182 * sx, 256 * sy);
  ctx.lineTo(312 * sx, 0);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.28)';
  ctx.lineWidth = 3 * sx;
  ctx.beginPath();
  ctx.moveTo(196 * sx, 256 * sy);
  ctx.lineTo(326 * sx, 0);
  ctx.stroke();

  // Subtle dorsal panel shading gradient & lower carbon cowl trim
  const cowlShade = ctx.createLinearGradient(0, 175 * sy, 0, H);
  cowlShade.addColorStop(0, 'rgba(15, 23, 42, 0)');
  cowlShade.addColorStop(1, 'rgba(12, 16, 24, 0.26)');
  ctx.fillStyle = cowlShade;
  ctx.fillRect(0, 175 * sy, W, 81 * sy);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Superellipse mathematical lofting along Z (forward) producing realistic, seamless open-wheel
 * monocoque, nosecone, sculpted sidepod, and coke-bottle engine cover silhouettes.
 * Stations: [z, halfWidth, yBottom, yTop, superellipseExponent]
 */
function buildSuperellipseLoft(
  stations: [number, number, number, number, number?][],
  radialSegs = 28
): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let sIdx = 0; sIdx < stations.length; sIdx++) {
    const [z, rx, yBottom, yTop, n = 2.4] = stations[sIdx];
    const yc = (yBottom + yTop) * 0.5;
    const ry = Math.max(0.008, (yTop - yBottom) * 0.5);
    const w = Math.max(0.008, rx);
    const e = 2 / n;
    const v = sIdx / Math.max(1, stations.length - 1);

    for (let r = 0; r <= radialSegs; r++) {
      const q = (r / radialSegs) * Math.PI * 2;
      const cos = Math.cos(q);
      const sin = Math.sin(q);
      const x = w * Math.sign(cos) * Math.pow(Math.abs(cos), e);
      const y = yc + ry * Math.sign(sin) * Math.pow(Math.abs(sin), e);
      positions.push(x, y, z);
      uvs.push(r / radialSegs, v);
    }
  }

  const stride = radialSegs + 1;
  for (let sIdx = 0; sIdx < stations.length - 1; sIdx++) {
    for (let r = 0; r < radialSegs; r++) {
      const a = sIdx * stride + r;
      const b = a + 1;
      const c = (sIdx + 1) * stride + r;
      const d = c + 1;
      indices.push(a, c, b);
      indices.push(b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Generates a cambered airfoil extrusion oriented across X (span) and extending along Z (chord).
 */
function buildAirfoilGeometry(
  chord: number,
  thickness: number,
  span: number,
  sweepZ = 0,
  spoonDroopY = 0.014,
  bevel = false
): THREE.BufferGeometry {
  const s = new THREE.Shape();
  s.moveTo(0, 0);
  s.quadraticCurveTo(chord * 0.22, thickness * 1.95, chord, thickness * 0.14);
  s.lineTo(chord, 0);
  s.quadraticCurveTo(chord * 0.5, -thickness * 0.3, 0, 0);
  const g = new THREE.ExtrudeGeometry(s, {
    depth: span,
    curveSegments: 10,
    bevelEnabled: bevel,
    bevelThickness: 0.0035,
    bevelSize: 0.003,
    bevelSegments: 2,
  });
  g.rotateY(-Math.PI / 2);
  g.translate(span * 0.5, 0, -chord * 0.5);

  if (sweepZ !== 0 || spoonDroopY !== 0) {
    const pos = g.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const px = pos.getX(i);
      const ratio = Math.abs(px) / Math.max(0.01, span * 0.5);
      pos.setZ(i, pos.getZ(i) - ratio * sweepZ);
      pos.setY(i, pos.getY(i) + ratio * ratio * spoonDroopY);
    }
    g.computeVertexNormals();
  }
  return g;
}

function buildSuspensionRod(
  a: [number, number, number],
  b: [number, number, number],
  radius: number,
  mat: THREE.Material
): THREE.Mesh {
  const A = new THREE.Vector3(...a);
  const B = new THREE.Vector3(...b);
  const g = new THREE.CylinderGeometry(radius, radius, A.distanceTo(B), 8);
  // Subtle aero-blade flattening on wishbone struts
  g.scale(1.35, 1, 0.65);
  const mesh = new THREE.Mesh(g, mat);
  mesh.position.copy(A).add(B).multiplyScalar(0.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), B.clone().sub(A).normalize());
  return mesh;
}

/**
 * Merges static child meshes sharing the same Material inside a Group into a single draw call.
 * Leaves articulated/excluded meshes untouched.
 */
function mergeStaticChildrenByMaterial(
  parent: THREE.Group,
  skipSet: Set<THREE.Object3D>,
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T
): void {
  const buckets = new Map<THREE.Material, THREE.Mesh[]>();
  for (const child of parent.children) {
    if (skipSet.has(child)) continue;
    if (!(child as THREE.Mesh).isMesh) continue;
    const mesh = child as THREE.Mesh;
    if (Array.isArray(mesh.material) || !mesh.material) continue;
    let list = buckets.get(mesh.material);
    if (!list) {
      list = [];
      buckets.set(mesh.material, list);
    }
    list.push(mesh);
  }

  buckets.forEach((meshes, mat) => {
    if (meshes.length < 2) return;

    const allHaveUv = meshes.every((m) => Boolean(m.geometry.attributes.uv));
    const prepared: THREE.BufferGeometry[] = [];
    let anyCastShadow = false;

    for (const m of meshes) {
      if (m.castShadow) anyCastShadow = true;
      m.updateMatrix();
      const g = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
      g.applyMatrix4(m.matrix);
      if (!g.attributes.normal) g.computeVertexNormals();

      // Strip extra attributes so every geometry has identical layout
      for (const attrName of Object.keys(g.attributes)) {
        if (attrName === 'position' || attrName === 'normal') continue;
        if (attrName === 'uv' && allHaveUv) continue;
        g.deleteAttribute(attrName);
      }
      prepared.push(g);
    }

    const merged = mergeGeometries(prepared, false);
    prepared.forEach((g) => g.dispose());
    if (!merged) return;

    for (const m of meshes) {
      parent.remove(m);
    }
    trackGeo(merged);
    const mergedMesh = new THREE.Mesh(merged, mat);
    mergedMesh.castShadow = anyCastShadow;
    mergedMesh.receiveShadow = false;
    parent.add(mergedMesh);
  });
}

export function createF1Car(
  initialLivery: LiveryOption,
  textures: ProceduralTexturePack,
  isGhost = false,
  eraId: CarEraId = '2026',
  carNumber = '16',
  isLightweightAi = false,
  designVariant = 0
): F1CarRig {
  const spec = getCarEraSpec(eraId);
  const eraSil = ERA_SILHOUETTES[spec.id];
  const group = new THREE.Group();
  group.name = CAR_ASSET_CONTRACT.rootGroup;

  const carLod = new THREE.LOD();
  const nearRoot = new THREE.Group();
  const midRoot = new THREE.Group();
  const farRoot = new THREE.Group();
  const bodyTiltGroup = new THREE.Group();
  bodyTiltGroup.name = CAR_ASSET_CONTRACT.bodyTiltGroup;

  if (isGhost) {
    group.add(bodyTiltGroup);
  } else {
    nearRoot.add(bodyTiltGroup);
    carLod.addLevel(nearRoot, 0);
    carLod.addLevel(midRoot, CAR_LOD_THRESHOLDS.nearMaxM);
    carLod.addLevel(farRoot, CAR_LOD_THRESHOLDS.midMaxM);
    group.add(carLod);
  }
  const nearMount = isGhost ? group : nearRoot;

  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];
  const localTextures: THREE.Texture[] = [];

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geometries.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    materials.push(m);
    return m;
  };

  const device = getDeviceProfile();
  const useFastShaders = isLightweightAi || device.isMobileOrTablet;
  const allowCastShadow = !isGhost && !device.isMobilePhone && !(device.isMobileOrTablet && isLightweightAi);

  let currentLivery = initialLivery;
  const decalTex = isLightweightAi || isGhost
    ? null
    : createCarDecalTexture(
        initialLivery.primary,
        initialLivery.accent,
        spec.hasTwoToneCowl,
        carNumber
      );
  if (decalTex) localTextures.push(decalTex);

  const makeStdMat = (opts: THREE.MeshStandardMaterialParameters) =>
    isGhost ? paintMat : trackMat(new THREE.MeshStandardMaterial(opts));
  const makePbrMat = (
    stdOpts: THREE.MeshStandardMaterialParameters,
    physExtras: THREE.MeshPhysicalMaterialParameters
  ) =>
    isGhost
      ? paintMat
      : useFastShaders
        ? trackMat(new THREE.MeshStandardMaterial(stdOpts))
        : trackMat(new THREE.MeshPhysicalMaterial({ ...stdOpts, ...physExtras }));

  // Calibrated PBR Materials (AI & mobile/tablet use fast MeshStandardMaterial; desktop player uses clearcoat)
  const paintMat: THREE.Material = isGhost
    ? trackMat(
        new THREE.MeshStandardMaterial({
          color: 0x38bdf8,
          emissive: 0x0ea5e9,
          emissiveIntensity: 0.45,
          transparent: true,
          opacity: 0.36,
          roughness: 0.2,
          depthWrite: false,
        })
      )
    : useFastShaders
      ? trackMat(
          new THREE.MeshStandardMaterial({
            color: new THREE.Color(initialLivery.primary),
            metalness: 0.36,
            roughness: 0.21,
            envMapIntensity: 1.18,
          })
        )
      : trackMat(
          new THREE.MeshPhysicalMaterial({
            color: new THREE.Color(initialLivery.primary),
            metalness: 0.34,
            roughness: 0.16,
            clearcoat: 1.0,
            clearcoatRoughness: 0.05,
            envMapIntensity: 1.38,
          })
        );

  const liveryStyle = designVariant % 4;
  const finStyle = Math.floor(designVariant / 2) % 3;

  const secondaryMat = makeStdMat({
    color: new THREE.Color(initialLivery.secondary),
    metalness: 0.32,
    roughness: 0.24,
    envMapIntensity: 1.2,
  });

  const cowlMat = isGhost
    ? paintMat
    : isLightweightAi
      ? liveryStyle === 0 || liveryStyle === 2
        ? secondaryMat
        : paintMat
      : makePbrMat(
          { map: decalTex, metalness: 0.26, roughness: 0.21, envMapIntensity: 1.18 },
          { metalness: 0.24, roughness: 0.18, clearcoat: 1.0, clearcoatRoughness: 0.05, envMapIntensity: 1.36 }
        );

  const carbonMat = makePbrMat(
    {
      ...(isLightweightAi ? {} : { map: textures.carbonMap }),
      color: isLightweightAi ? 0x20242c : 0x2e333d,
      metalness: 0.34,
      roughness: 0.42,
      envMapIntensity: 1.1,
    },
    { color: 0x313742, metalness: 0.36, roughness: 0.38, clearcoat: 0.55, clearcoatRoughness: 0.18, envMapIntensity: 1.25 }
  );

  const accentMat = makePbrMat(
    { color: new THREE.Color(initialLivery.accent), metalness: 0.36, roughness: 0.24, envMapIntensity: 1.18 },
    { metalness: 0.4, roughness: 0.2, clearcoat: 0.95, clearcoatRoughness: 0.06, envMapIntensity: 1.35 }
  );

  const tireMat = makeStdMat({
    ...(spec.hasGroovedTires ? { map: textures.tireGroovedMap } : {}),
    color: 0x16171a,
    roughness: 0.84,
    metalness: 0.04,
  });

  const sidewallMat = makeStdMat({
    map: textures.tireSidewallMap,
    color: new THREE.Color('#ef4444'),
    roughness: 0.64,
    metalness: 0.08,
  });

  const rimPalette = [0x1e2430, 0xd4af37, 0x94a3b8, 0x1e293b, 0x334155];
  const rimMat = makeStdMat({
    map: spec.hasWheelCovers ? textures.wheelCoverMap : textures.wheelSpokeMap,
    color: spec.hasWheelCovers
      ? isLightweightAi && liveryStyle === 3
        ? new THREE.Color(initialLivery.accent)
        : 0xffffff
      : isLightweightAi
        ? rimPalette[(designVariant + 2) % rimPalette.length]
        : 0xffffff,
    metalness: spec.hasWheelCovers ? 0.42 : 0.86,
    roughness: spec.hasWheelCovers ? 0.32 : 0.22,
    envMapIntensity: 1.32,
  });

  const rimLipMat = makeStdMat({
    color: spec.hasWheelCovers ? 0x222630 : 0xd4dae3,
    metalness: spec.hasWheelCovers ? 0.48 : 0.92,
    roughness: spec.hasWheelCovers ? 0.34 : 0.18,
    envMapIntensity: 1.38,
  });

  const metallicTitaniumMat = makePbrMat(
    { color: 0xb0b8c2, metalness: 0.92, roughness: 0.24 },
    { metalness: 0.94, roughness: 0.22, anisotropy: 0.7 }
  );

  const radiatorMat = makeStdMat({ color: 0x8a5b32, metalness: 0.88, roughness: 0.35 });

  const extrudeY90 = (
    shape: THREE.Shape,
    depth: number,
    bevel = !isLightweightAi,
    bevelSize = 0.003,
    bevelSegs?: number,
    curveSegs?: number
  ) => {
    const g = trackGeo(
      new THREE.ExtrudeGeometry(shape, {
        depth,
        ...(curveSegs ? { curveSegments: curveSegs } : {}),
        bevelEnabled: bevel,
        bevelThickness: bevelSize,
        bevelSize,
        ...(bevelSegs ? { bevelSegments: bevelSegs } : {}),
      })
    );
    g.rotateY(Math.PI / 2);
    return g;
  };

  const frontAxleZ = spec.wheelbase * 0.52;
  const rearAxleZ = -spec.wheelbase * 0.48;
  const bodyScaleLen = spec.wheelbase / 3.4;

  // 1. Grounding Contact Shadow
  if (!isGhost) {
    const mobilePhoneShadow = getDeviceProfile().isMobilePhone;
    const shadowGeo = trackGeo(new THREE.PlaneGeometry(2.75, 5.7));
    shadowGeo.rotateX(-Math.PI / 2);
    const shadowMat = trackMat(
      new THREE.MeshBasicMaterial({
        map: textures.contactShadowMap,
        transparent: true,
        opacity: isLightweightAi ? 0.72 : mobilePhoneShadow ? 0.88 : 0.78,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      })
    );
    const contactShadow = new THREE.Mesh(shadowGeo, shadowMat);
    contactShadow.position.set(0, 0.024, 0.04);
    contactShadow.renderOrder = 2;
    group.add(contactShadow);
  }

  // 2. Sculpted Carbon Venturi Floor, Edge Wing Curls, Throat Fences & Rear Diffuser
  const floorHalfW = 0.76;
  const floorShape = new THREE.Shape();
  floorShape.moveTo(-0.26, 1.32 * bodyScaleLen);
  floorShape.lineTo(0.26, 1.32 * bodyScaleLen);
  floorShape.lineTo(floorHalfW * 0.92, 0.72 * bodyScaleLen);
  floorShape.lineTo(floorHalfW, 0.35 * bodyScaleLen);
  floorShape.lineTo(floorHalfW, rearAxleZ + 0.16);
  floorShape.lineTo(0.48, rearAxleZ - 0.5);
  floorShape.lineTo(-0.48, rearAxleZ - 0.5);
  floorShape.lineTo(-floorHalfW, rearAxleZ + 0.16);
  floorShape.lineTo(-floorHalfW, 0.35 * bodyScaleLen);
  floorShape.lineTo(-floorHalfW * 0.92, 0.72 * bodyScaleLen);
  floorShape.closePath();

  const floorGeo = trackGeo(
    new THREE.ExtrudeGeometry(floorShape, {
      depth: 0.036,
      bevelEnabled: true,
      bevelSize: 0.012,
      bevelThickness: 0.012,
      bevelSegments: 2,
    })
  );
  floorGeo.rotateX(Math.PI / 2);
  const floorMesh = new THREE.Mesh(floorGeo, carbonMat);
  floorMesh.position.set(0, 0.092, 0);
  floorMesh.castShadow = allowCastShadow;
  bodyTiltGroup.add(floorMesh);

  // Outer floor edge wing scrolls + front Venturi throat fences + inwash wake boards
  for (const side of [-1, 1]) {
    if (!isLightweightAi) {
      const ewShape = new THREE.Shape();
      ewShape.moveTo(0, 0);
      ewShape.lineTo(1.38 * bodyScaleLen, 0);
      ewShape.lineTo(1.26 * bodyScaleLen, 0.058);
      ewShape.lineTo(0.14, 0.048);
      ewShape.closePath();
      const edgeWingGeo = extrudeY90(ewShape, 0.022, true, 0.004, 2);
      const edgeWing = new THREE.Mesh(edgeWingGeo, carbonMat);
      edgeWing.position.set(side * (floorHalfW + 0.008), 0.105, -1.04 * bodyScaleLen);
      edgeWing.rotation.z = side * -0.22;
      bodyTiltGroup.add(edgeWing);

      // 2026 titanium rear floor stay tie-rod
      const stayRod = buildSuspensionRod(
        [side * (floorHalfW - 0.05), 0.115, rearAxleZ + 0.12],
        [side * 0.16, 0.34, rearAxleZ + 0.22],
        0.006,
        metallicTitaniumMat
      );
      trackGeo(stayRod.geometry);
      bodyTiltGroup.add(stayRod);
    } else {
      const edgeWingGeo = trackGeo(new THREE.BoxGeometry(0.042, 0.046, 1.38 * bodyScaleLen));
      const edgeWing = new THREE.Mesh(edgeWingGeo, carbonMat);
      edgeWing.position.set(side * (floorHalfW + 0.014), 0.122, -0.35);
      edgeWing.rotation.z = side * -0.18;
      bodyTiltGroup.add(edgeWing);
    }

    // Front floor throat strakes
    for (let f = 0; f < 2; f++) {
      const fenceShape = new THREE.Shape();
      fenceShape.moveTo(0, 0);
      fenceShape.lineTo(0.44, 0);
      fenceShape.quadraticCurveTo(0.36, 0.11, 0.04, 0.09);
      fenceShape.closePath();
      const fence = new THREE.Mesh(extrudeY90(fenceShape, 0.012), carbonMat);
      fence.position.set(side * (0.36 + f * 0.15), 0.095, 0.64 * bodyScaleLen);
      fence.rotation.y = side * (0.12 + f * 0.08);
      bodyTiltGroup.add(fence);
    }

    // 2026 Inwash Wake Boards
    const wakeShape = new THREE.Shape();
    wakeShape.moveTo(0, 0);
    wakeShape.lineTo(0.48, 0);
    wakeShape.quadraticCurveTo(0.42, 0.26, 0.04, 0.17);
    wakeShape.closePath();
    const wake = new THREE.Mesh(extrudeY90(wakeShape, 0.016), carbonMat);
    wake.position.set(side * (floorHalfW - 0.15), 0.105, 0.64 * bodyScaleLen);
    wake.rotation.y = side * -0.16;
    bodyTiltGroup.add(wake);
  }

  // Up-swept Multi-Channel Rear Diffuser
  const diffDeckGeo = trackGeo(buildAirfoilGeometry(0.56, 0.022, 0.94, 0.02, 0.012, !isLightweightAi));
  const diffDeck = new THREE.Mesh(diffDeckGeo, carbonMat);
  diffDeck.position.set(0, 0.175, rearAxleZ - 0.36);
  diffDeck.rotation.x = 0.24;
  bodyTiltGroup.add(diffDeck);

  for (let i = -3; i <= 3; i++) {
    if (i === 0) continue;
    const strakeShape = new THREE.Shape();
    strakeShape.moveTo(0, 0);
    strakeShape.lineTo(0.48, 0);
    strakeShape.lineTo(0.46, 0.17);
    strakeShape.lineTo(0.05, 0.09);
    strakeShape.closePath();
    const fin = new THREE.Mesh(extrudeY90(strakeShape, 0.014), carbonMat);
    fin.position.set(i * 0.125, 0.09, rearAxleZ - 0.64);
    bodyTiltGroup.add(fin);
  }

  // 3. Seamless High-Res Superellipse Lofted Monocoque, Nosecone & Survival Cell
  const radialSegs = isLightweightAi ? 14 : 32;
  const hullGeo = trackGeo(
    buildSuperellipseLoft(
      [
        [frontAxleZ + 0.94, 0.05, 0.155, 0.215, 2.3],
        [frontAxleZ + 0.55, 0.108, 0.145, 0.285, 2.4],
        [frontAxleZ + 0.05, 0.155, 0.135, 0.375, 2.5],
        [1.15 * bodyScaleLen, 0.215, 0.12, 0.47, 2.6],
        [0.62 * bodyScaleLen, 0.29, 0.12, 0.565, 2.6],
        [0.2, 0.325, 0.12, 0.595, 2.45],
        [-0.25, 0.31, 0.12, 0.595, 2.45],
        [-0.85, 0.25, 0.13, 0.555, 2.3],
        [rearAxleZ - 0.05, 0.16, 0.14, 0.44, 2.3],
        [rearAxleZ - 0.5, 0.09, 0.17, 0.33, 2.2],
      ],
      radialSegs
    )
  );
  const hullMesh = new THREE.Mesh(hullGeo, paintMat);
  hullMesh.castShadow = allowCastShadow;
  bodyTiltGroup.add(hullMesh);

  // Sculpted cockpit coaming rim, padded HANS/headrest collar & forward nose pitot/cameras
  const cockpitWellGeo = trackGeo(
    buildSuperellipseLoft(
      [
        [0.62, 0.175, 0.47, 0.555, 2.6],
        [0.24, 0.205, 0.47, 0.565, 2.6],
        [-0.08, 0.165, 0.47, 0.555, 2.5],
      ],
      isLightweightAi ? 12 : 20
    )
  );
  const cockpitWell = new THREE.Mesh(cockpitWellGeo, carbonMat);
  bodyTiltGroup.add(cockpitWell);

  const collarCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.19, 0.55, 0.42),
    new THREE.Vector3(-0.21, 0.58, 0.18),
    new THREE.Vector3(0, 0.62, -0.05),
    new THREE.Vector3(0.21, 0.58, 0.18),
    new THREE.Vector3(0.19, 0.55, 0.42),
  ]);
  const collarGeo = trackGeo(new THREE.TubeGeometry(collarCurve, isLightweightAi ? 12 : 22, 0.036, 8, false));
  const collarMesh = new THREE.Mesh(collarGeo, carbonMat);
  bodyTiltGroup.add(collarMesh);

  // Molded carbon cockpit bucket seat & 6-point racing harness straps
  if (!isGhost && !isLightweightAi) {
    const seatShape = new THREE.Shape();
    seatShape.moveTo(0.42, 0.14);
    seatShape.quadraticCurveTo(0.26, 0.13, 0.12, 0.18);
    seatShape.quadraticCurveTo(-0.02, 0.25, -0.07, 0.52);
    seatShape.lineTo(-0.04, 0.53);
    seatShape.quadraticCurveTo(0.02, 0.28, 0.15, 0.22);
    seatShape.quadraticCurveTo(0.27, 0.17, 0.42, 0.17);
    seatShape.closePath();
    const seatGeo = extrudeY90(seatShape, 0.32, true, 0.008, 2);
    seatGeo.translate(-0.16, 0, 0);
    bodyTiltGroup.add(new THREE.Mesh(seatGeo, carbonMat));

    const harnessMat = trackMat(
      new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.72, metalness: 0.06 })
    );
    for (const side of [-1, 1]) {
      const strapCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(side * 0.075, 0.49, 0.02),
        new THREE.Vector3(side * 0.09, 0.43, 0.16),
        new THREE.Vector3(side * 0.045, 0.30, 0.25),
      ]);
      const strapGeo = trackGeo(new THREE.TubeGeometry(strapCurve, 10, 0.014, 6, false));
      strapGeo.scale(1.5, 0.45, 1.0);
      bodyTiltGroup.add(new THREE.Mesh(strapGeo, harnessMat));
    }
  }

  if (!isLightweightAi) {
    // Nosecone titanium pitot probe + telemetry antenna mast
    const pitotMast = buildSuspensionRod(
      [0, 0.36, frontAxleZ + 0.14],
      [0, 0.42, frontAxleZ + 0.17],
      0.004,
      metallicTitaniumMat
    );
    trackGeo(pitotMast.geometry);
    bodyTiltGroup.add(pitotMast);

    // Nose side optical track-temp camera blisters (streamlined airfoil pods)
    for (const side of [-1, 1]) {
      const camBlister = new THREE.Mesh(
        trackGeo(buildAirfoilGeometry(0.085, 0.016, 0.052, 0.01, 0, false)),
        carbonMat
      );
      camBlister.position.set(side * 0.145, 0.26, frontAxleZ + 0.42);
      bodyTiltGroup.add(camBlister);
    }
  }

  const noseStripeGeo = trackGeo(
    buildSuperellipseLoft(
      [
        [frontAxleZ + 0.76, 0.036, 0.228, 0.242, 2.2],
        [frontAxleZ + 0.44, 0.048, 0.282, 0.298, 2.3],
        [frontAxleZ + 0.08, 0.054, 0.356, 0.372, 2.3],
      ],
      10
    )
  );
  const noseStripe = new THREE.Mesh(noseStripeGeo, liveryStyle === 1 ? secondaryMat : accentMat);
  bodyTiltGroup.add(noseStripe);

  // Contrasting sculpted nosecone tip block
  const noseTipGeo = trackGeo(
    buildSuperellipseLoft(
      [
        [frontAxleZ + 0.95, 0.052, 0.152, 0.218, 2.3],
        [frontAxleZ + 0.72, 0.086, 0.148, 0.252, 2.35],
      ],
      isLightweightAi ? 12 : 24
    )
  );
  const noseTipMesh = new THREE.Mesh(
    noseTipGeo,
    liveryStyle === 0 || liveryStyle === 3 ? secondaryMat : accentMat
  );
  bodyTiltGroup.add(noseTipMesh);

  // 4. Sculpted Multi-Profile Sidepods, Undercut Vanes, Color-Block Spears & Aero Wing Mirrors
  const podProfileType = (designVariant + (spec.id === '2026' ? 0 : 1)) % 4;
  const podStations: [number, number, number, number, number?][] =
    podProfileType === 1
      ? [
          // Deep undercut waterslide ramp pod
          [0.64, 0.085, 0.27, 0.43, 2.6],
          [0.42, 0.195, 0.22, 0.49, 2.7],
          [0.05, 0.215, 0.18, 0.48, 2.5],
          [-0.5, 0.18, 0.14, 0.43, 2.4],
          [-1.08, 0.125, 0.13, 0.35, 2.3],
          [rearAxleZ + 0.1, 0.055, 0.15, 0.27, 2.2],
        ]
      : podProfileType === 2
        ? [
            // Cannon-shoulder high-waist gull pod
            [0.62, 0.08, 0.24, 0.45, 2.6],
            [0.4, 0.18, 0.17, 0.52, 2.7],
            [0.02, 0.21, 0.15, 0.53, 2.6],
            [-0.52, 0.185, 0.14, 0.49, 2.5],
            [-1.08, 0.13, 0.14, 0.41, 2.3],
            [rearAxleZ + 0.1, 0.06, 0.15, 0.31, 2.2],
          ]
        : podProfileType === 3
          ? [
              // Compact zero-pod tapered vertical cooling inlet
              [0.64, 0.06, 0.21, 0.44, 2.5],
              [0.4, 0.145, 0.15, 0.46, 2.5],
              [0.04, 0.16, 0.13, 0.46, 2.4],
              [-0.5, 0.145, 0.12, 0.42, 2.3],
              [-1.08, 0.105, 0.13, 0.35, 2.2],
              [rearAxleZ + 0.1, 0.05, 0.15, 0.26, 2.2],
            ]
          : [
              // Classic sculpted coke-bottle downwash pod
              [0.64, 0.075, 0.24, 0.41, 2.6],
              [0.42, 0.185, 0.15, 0.47, 2.6],
              [0.05, 0.215, 0.125, 0.48, 2.5],
              [-0.5, 0.19, 0.12, 0.45, 2.4],
              [-1.08, 0.135, 0.13, 0.37, 2.3],
              [rearAxleZ + 0.1, 0.055, 0.15, 0.28, 2.2],
            ];

  const podGeo = trackGeo(buildSuperellipseLoft(podStations, isLightweightAi ? 14 : 28));
  const podMat = liveryStyle === 1 ? secondaryMat : paintMat;
  const podOffsetX = podProfileType === 3 ? 0.36 : podProfileType === 2 ? 0.42 : 0.405;

  for (const side of [-1, 1]) {
    const pod = new THREE.Mesh(podGeo, podMat);
    pod.position.set(side * podOffsetX, 0, 0);
    pod.castShadow = allowCastShadow;
    bodyTiltGroup.add(pod);

    // Sculpted overbite carbon sidepod intake lip
    const inletUpper = new THREE.Mesh(
      trackGeo(buildAirfoilGeometry(0.11, 0.015, podProfileType === 3 ? 0.21 : 0.3, 0.03, 0.012, !isLightweightAi)),
      carbonMat
    );
    inletUpper.position.set(side * podOffsetX, 0.42, 0.65);
    inletUpper.rotation.y = side * -0.15;
    bodyTiltGroup.add(inletUpper);

    const inletLipGeo = trackGeo(
      buildSuperellipseLoft(
        [
          [0.64, podProfileType === 3 ? 0.095 : 0.132, 0.27, 0.415, 3.0],
          [0.57, podProfileType === 3 ? 0.10 : 0.138, 0.265, 0.42, 3.0],
        ],
        16
      )
    );
    const inletLip = new THREE.Mesh(inletLipGeo, carbonMat);
    inletLip.position.set(side * podOffsetX, 0, 0);
    inletLip.rotation.y = side * -0.15;
    bodyTiltGroup.add(inletLip);

    // Sculpted sidepod speed-spear accent stripe (contoured airfoil strake along pod shoulder)
    const spearGeo = trackGeo(buildAirfoilGeometry(1.26, 0.018, 0.044, 0.02, 0.008, !isLightweightAi));
    spearGeo.rotateZ(side * Math.PI * 0.5);
    const spear = new THREE.Mesh(spearGeo, liveryStyle === 1 ? paintMat : accentMat);
    spear.position.set(side * (podOffsetX + (podProfileType === 3 ? 0.145 : 0.195)), 0.31, -0.14);
    spear.rotation.y = side * 0.075;
    spear.rotation.x = -0.06;
    bodyTiltGroup.add(spear);

    // Sculpted undercut sidepod floor deflector vane
    const vaneShape = new THREE.Shape();
    vaneShape.moveTo(0, 0);
    vaneShape.lineTo(0.36, 0);
    vaneShape.quadraticCurveTo(0.32, 0.24, 0.04, 0.2);
    vaneShape.closePath();
    const vane = new THREE.Mesh(extrudeY90(vaneShape, 0.014), liveryStyle === 2 ? accentMat : carbonMat);
    vane.position.set(side * (floorHalfW - 0.04), 0.1, 0.48);
    vane.rotation.y = side * -0.18;
    bodyTiltGroup.add(vane);

    if (!isGhost && !isLightweightAi) {
      const radCoreGeo = trackGeo(new THREE.BoxGeometry(0.2, 0.09, 0.03));
      const radCore = new THREE.Mesh(radCoreGeo, radiatorMat);
      radCore.position.set(side * podOffsetX, 0.34, 0.58);
      radCore.rotation.y = side * -0.15;
      bodyTiltGroup.add(radCore);
    }

    // Sidepod top cooling louver gills (2026 Spec) or twin 2007-era cooling chimneys & bargeboards
    if (!isLightweightAi) {
      if (eraSil.hasCoandaOrChimneys) {
        const chimneyGeo = trackGeo(new THREE.BoxGeometry(0.11, 0.14, 0.16));
        const chimney = new THREE.Mesh(chimneyGeo, cowlMat);
        chimney.position.set(side * (podOffsetX + 0.02), 0.49, 0.05);
        chimney.rotation.x = -0.32;
        chimney.rotation.z = side * -0.14;
        bodyTiltGroup.add(chimney);
      } else {
        const gillGeo = trackGeo(buildAirfoilGeometry(0.048, 0.009, 0.155, 0.01, 0, false));
        for (let gIdx = 0; gIdx < 6; gIdx++) {
          const gill = new THREE.Mesh(gillGeo, carbonMat);
          gill.position.set(side * podOffsetX, 0.468 - gIdx * 0.009, 0.18 - gIdx * 0.115);
          gill.rotation.x = 0.28;
          bodyTiltGroup.add(gill);
        }
      }
      if (eraSil.hasBargeboardsAndTWing) {
        const bbShape = new THREE.Shape();
        bbShape.moveTo(0, 0);
        bbShape.lineTo(0.46, 0);
        bbShape.quadraticCurveTo(0.42, 0.28, 0.08, 0.24);
        bbShape.closePath();
        const bbMesh = new THREE.Mesh(extrudeY90(bbShape, 0.014), carbonMat);
        bbMesh.position.set(side * (floorHalfW - 0.18), 0.11, 0.72);
        bbMesh.rotation.y = side * -0.22;
        bodyTiltGroup.add(bbMesh);
      }
    }

    // Sculpted aero wing mirrors on dual carbon stalks + mirror turn-vane
    const stalkGeo = trackGeo(new THREE.BoxGeometry(0.25, 0.012, 0.03));
    const stalk = new THREE.Mesh(stalkGeo, carbonMat);
    stalk.position.set(side * 0.44, 0.535, 0.56);
    stalk.rotation.z = side * 0.22;
    bodyTiltGroup.add(stalk);

    const mirrorGeo = trackGeo(
      buildSuperellipseLoft(
        [
          [0.62, 0.07, 0.545, 0.605, 2.8],
          [0.52, 0.08, 0.54, 0.61, 2.8],
        ],
        18
      )
    );
    const mirror = new THREE.Mesh(mirrorGeo, liveryStyle >= 1 ? accentMat : paintMat);
    mirror.position.set(side * 0.56, 0, 0);
    bodyTiltGroup.add(mirror);
  }

  // 5. Sculpted Dorsal Engine Cowl (Two-Tone Support) + Airbox Intake + Shark Fin + T-Cam
  const cowlGeo = trackGeo(
    buildSuperellipseLoft(
      [
        [0.02, 0.23, 0.38, 0.64, 2.4],
        [-0.28, 0.21, 0.36, 0.86, 2.3],
        [-0.75, 0.165, 0.34, 0.78, 2.3],
        [-1.35, 0.105, 0.3, 0.62, 2.2],
        [rearAxleZ - 0.1, 0.055, 0.26, 0.42, 2.1],
      ],
      isLightweightAi ? 14 : 28
    )
  );
  const cowlMesh = new THREE.Mesh(cowlGeo, cowlMat);
  cowlMesh.castShadow = allowCastShadow;
  bodyTiltGroup.add(cowlMesh);

  // Airbox upper oval intake fairing
  const airboxIntakeGeo = trackGeo(
    buildSuperellipseLoft(
      [
        [-0.08, 0.115, 0.64, 0.91, 2.2],
        [-0.36, 0.135, 0.62, 0.93, 2.4],
      ],
      isLightweightAi ? 12 : 24
    )
  );
  const airboxIntake = new THREE.Mesh(airboxIntakeGeo, cowlMat);
  bodyTiltGroup.add(airboxIntake);

  const airboxMouthGeo = trackGeo(new THREE.CylinderGeometry(0.085, 0.1, 0.08, 20));
  airboxMouthGeo.rotateX(Math.PI / 2);
  const airboxMouth = new THREE.Mesh(airboxMouthGeo, carbonMat);
  airboxMouth.position.set(0, 0.79, -0.06);
  bodyTiltGroup.add(airboxMouth);

  if (spec.hasSharkFin) {
    const finTailY = isLightweightAi && finStyle === 1 ? 0.84 : isLightweightAi && finStyle === 2 ? 0.56 : 0.68;
    const finLen = isLightweightAi && finStyle === 2 ? 0.92 : 1.18;
    const sharkShape = new THREE.Shape();
    sharkShape.moveTo(0, 0.83);
    sharkShape.quadraticCurveTo(-finLen * 0.55 * bodyScaleLen, finTailY + 0.06, -finLen * bodyScaleLen, finTailY);
    sharkShape.lineTo(-1.46 * bodyScaleLen, 0.38);
    sharkShape.lineTo(0, 0.42);
    sharkShape.closePath();
    const sharkFin = new THREE.Mesh(
      extrudeY90(sharkShape, 0.018),
      isLightweightAi && liveryStyle === 2 ? accentMat : spec.hasTwoToneCowl ? cowlMat : paintMat
    );
    sharkFin.position.set(-0.009, 0.02, -0.22);
    sharkFin.castShadow = allowCastShadow;
    bodyTiltGroup.add(sharkFin);
  }

  // Yellow Broadcast T-Cam
  if (!isGhost) {
    const tCamPoleGeo = trackGeo(buildAirfoilGeometry(0.054, 0.018, 0.095, 0.008, 0, false));
    tCamPoleGeo.rotateZ(Math.PI / 2);
    const tCamPole = new THREE.Mesh(tCamPoleGeo, carbonMat);
    tCamPole.position.set(0, 0.955, -0.18);
    const tCamBarGeo = trackGeo(buildAirfoilGeometry(0.072, 0.018, 0.3, 0.01, 0.006, !isLightweightAi));
    const tCamMat = trackMat(
      new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.22, metalness: 0.24 })
    );
    const tCamBar = new THREE.Mesh(tCamBarGeo, tCamMat);
    tCamBar.position.set(0, 1.0, -0.18);
    bodyTiltGroup.add(tCamPole, tCamBar);
  }

  // 6. Driver Helmet + HANS Collar + Tinted Visor + Titanium Halo
  const helmetPalette = [
    0xf8fafc, 0x38bdf8, 0xfacc15, 0xf43f5e, 0xa855f7, 0x10b981, 0xf97316, 0xe2e8f0, 0x22d3ee, 0xec4899,
  ];
  const helmetGeo = trackGeo(new THREE.SphereGeometry(0.14, 22, 16));
  const helmetColor = isLightweightAi ? helmetPalette[designVariant % helmetPalette.length] : 0xf8fafc;
  const helmetMat = makePbrMat(
    { color: helmetColor, metalness: 0.25, roughness: 0.16 },
    { clearcoat: 1.0, clearcoatRoughness: 0.05, roughness: 0.1 }
  );
  const helmet = new THREE.Mesh(helmetGeo, helmetMat);
  helmet.position.set(0, 0.59, 0.12);
  bodyTiltGroup.add(helmet);

  let visorMesh: THREE.Mesh | null = null;
  if (!isGhost) {
    const visorGeo = trackGeo(new THREE.CylinderGeometry(0.143, 0.143, 0.062, 20, 1, true, -0.82, 1.64));
    const visorMat = makePbrMat(
      { color: 0x0f172a, metalness: 0.9, roughness: 0.1, side: THREE.DoubleSide },
      { metalness: 0.92, roughness: 0.06, iridescence: 0.9 }
    );
    visorMesh = new THREE.Mesh(visorGeo, visorMat);
    visorMesh.position.set(0, 0.6, 0.12);
    bodyTiltGroup.add(visorMesh);
  }

  if (spec.hasHalo) {
    const haloCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.265, 0.55, -0.05),
      new THREE.Vector3(-0.24, 0.68, 0.34),
      new THREE.Vector3(0, 0.715, 0.66),
      new THREE.Vector3(0.24, 0.68, 0.34),
      new THREE.Vector3(0.265, 0.55, -0.05),
    ]);
    const haloGeo = trackGeo(new THREE.TubeGeometry(haloCurve, 26, 0.028, 10, false));
    const haloMesh = new THREE.Mesh(
      haloGeo,
      liveryStyle === 3 ? accentMat : liveryStyle === 1 ? secondaryMat : carbonMat
    );
    haloMesh.castShadow = allowCastShadow;
    bodyTiltGroup.add(haloMesh);

    const haloPillarCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0.715, 0.66),
      new THREE.Vector3(0, 0.49, 0.74),
    ]);
    const haloPillarGeo = trackGeo(new THREE.TubeGeometry(haloPillarCurve, 8, 0.024, 8, false));
    const haloPillar = new THREE.Mesh(haloPillarGeo, carbonMat);
    bodyTiltGroup.add(haloPillar);
  } else {
    const screenGeo = trackGeo(new THREE.CylinderGeometry(0.25, 0.27, 0.1, 16, 1, true, -1.1, 2.2));
    const screenWind = new THREE.Mesh(screenGeo, carbonMat);
    screenWind.position.set(0, 0.54, 0.34);
    bodyTiltGroup.add(screenWind);
  }

  // 7. Swept Multi-Element Cambered Front Wing + Twin Pylons + Varied Endplate Silhouettes & Diveplanes
  const fwWidth = eraSil.frontWingWidthM;
  const fwZ = frontAxleZ + 0.75;
  const fwStyle = designVariant % 3;
  const baseSweep = eraSil.frontWingSweepM;
  const fwSweep = baseSweep + (fwStyle === 1 ? 0.06 : fwStyle === 2 ? -0.04 : 0);
  const fwDroop = fwStyle === 1 ? 0.032 : fwStyle === 2 ? -0.01 : 0.014;

  const fwMainGeo = trackGeo(buildAirfoilGeometry(0.3, 0.04, fwWidth, fwSweep, fwDroop, !isLightweightAi));
  const fwMain = new THREE.Mesh(fwMainGeo, carbonMat);
  fwMain.position.set(0, 0.105, fwZ);
  fwMain.castShadow = allowCastShadow;
  bodyTiltGroup.add(fwMain);

  const fwMidGeo = trackGeo(buildAirfoilGeometry(0.21, 0.028, fwWidth * 0.96, fwSweep * 0.92, fwDroop * 0.85, !isLightweightAi));
  const fwMid = new THREE.Mesh(fwMidGeo, liveryStyle === 2 ? secondaryMat : paintMat);
  fwMid.position.set(0, 0.145, fwZ - 0.11);
  fwMid.rotation.x = 0.2;
  bodyTiltGroup.add(fwMid);

  const fwTopFlapGeo = trackGeo(buildAirfoilGeometry(0.15, 0.024, fwWidth * 0.92, fwSweep * 0.85, fwDroop * 0.7, !isLightweightAi));
  const fwTopFlap = new THREE.Mesh(fwTopFlapGeo, accentMat);
  fwTopFlap.position.set(0, 0.195, fwZ - 0.21);
  fwTopFlap.rotation.x = 0.28;
  bodyTiltGroup.add(fwTopFlap);

  // Twin nose-to-mainplane front wing aero pylons
  const pylonHeight = 0.115;
  const pylonY = 0.16;
  for (const side of [-1, 1]) {
    const pylonGeo = trackGeo(buildAirfoilGeometry(0.16, 0.012, pylonHeight, 0.015, 0, false));
    pylonGeo.rotateZ(Math.PI / 2);
    const pylon = new THREE.Mesh(pylonGeo, carbonMat);
    pylon.position.set(side * 0.095, pylonY, fwZ - 0.04);
    bodyTiltGroup.add(pylon);

    const endShape = new THREE.Shape();
    endShape.moveTo(0, 0);
    endShape.lineTo(0.46, 0);
    if (fwStyle === 1) {
      // Smooth curved swept gull endplate
      endShape.quadraticCurveTo(0.44, 0.26, 0.34, 0.31);
      endShape.quadraticCurveTo(0.16, 0.3, 0, 0.14);
    } else if (fwStyle === 2) {
      // Aggressive cutback outwash cascade endplate
      endShape.lineTo(0.45, 0.22);
      endShape.quadraticCurveTo(0.24, 0.25, 0.08, 0.24);
      endShape.lineTo(0, 0.09);
    } else {
      endShape.lineTo(0.42, 0.26);
      endShape.quadraticCurveTo(0.24, 0.28, 0.1, 0.27);
      endShape.lineTo(0, 0.13);
    }
    endShape.closePath();
    const endGeo = extrudeY90(endShape, 0.024, true, 0.006, 2, 10);
    const endplate = new THREE.Mesh(
      endGeo,
      liveryStyle === 0 || liveryStyle === 3 ? accentMat : paintMat
    );
    endplate.position.set(side * (fwWidth * 0.5), 0.1, fwZ - 0.31);
    endplate.castShadow = allowCastShadow;
    bodyTiltGroup.add(endplate);

    // Outer endplate vortex diveplane + lower airfoil footplate skirt
    const diveGeo = trackGeo(buildAirfoilGeometry(0.22, 0.012, 0.09, 0.02, 0.004, !isLightweightAi));
    const dive = new THREE.Mesh(diveGeo, liveryStyle === 1 ? accentMat : carbonMat);
    dive.position.set(side * (fwWidth * 0.5 + 0.03), 0.22, fwZ - 0.14);
    dive.rotation.x = 0.24;
    bodyTiltGroup.add(dive);

    if (!isLightweightAi) {
      const footGeo = trackGeo(buildAirfoilGeometry(0.42, 0.008, 0.058, 0.015, 0.003, true));
      const foot = new THREE.Mesh(footGeo, carbonMat);
      foot.position.set(side * (fwWidth * 0.5 + 0.025), 0.105, fwZ - 0.08);
      bodyTiltGroup.add(foot);
    }
  }

  // 8. Curved Cambered Rear Wing + Swan-Neck Pylon + Active DRS Flap + Beam Wing + Exhaust + Rain/ERS Light
  const rwWidth = eraSil.rearWingWidthM;
  const rwHeight = eraSil.rearWingHeightM;
  const rwZ = rearAxleZ - 0.52;

  const swanCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0.34, rwZ + 0.18),
    new THREE.Vector3(0, rwHeight - 0.02, rwZ + 0.12),
    new THREE.Vector3(0, rwHeight + 0.04, rwZ - 0.02),
  ]);
  const rwPillarGeo = trackGeo(new THREE.TubeGeometry(swanCurve, 14, 0.026, 8, false));
  rwPillarGeo.scale(0.65, 1, 1.8);
  const rwPillar = new THREE.Mesh(rwPillarGeo, carbonMat);
  bodyTiltGroup.add(rwPillar);

  const beamWingGeo = trackGeo(buildAirfoilGeometry(0.2, 0.024, Math.min(0.88, rwWidth * 0.92), 0.04, 0.012, !isLightweightAi));
  const beamWing = new THREE.Mesh(beamWingGeo, carbonMat);
  beamWing.position.set(0, 0.42, rwZ + 0.08);
  beamWing.rotation.x = -0.22;
  bodyTiltGroup.add(beamWing);

  const rwMainGeo = trackGeo(
    buildAirfoilGeometry(0.3, 0.042, rwWidth, fwStyle === 1 ? 0.07 : 0.03, fwStyle === 1 ? 0.028 : 0.012, !isLightweightAi)
  );
  const rwMain = new THREE.Mesh(
    rwMainGeo,
    liveryStyle === 3 ? secondaryMat : carbonMat
  );
  rwMain.position.set(0, rwHeight, rwZ);
  rwMain.castShadow = allowCastShadow;
  bodyTiltGroup.add(rwMain);

  const rwDrsGeo = trackGeo(buildAirfoilGeometry(0.21, 0.032, rwWidth - 0.03, 0.02, 0.01, !isLightweightAi));
  const rwDrs = new THREE.Mesh(
    rwDrsGeo,
    liveryStyle === 2 ? accentMat : paintMat
  );
  rwDrs.position.set(0, rwHeight + 0.11, rwZ - 0.08);
  rwDrs.rotation.x = -0.36;
  bodyTiltGroup.add(rwDrs);

  for (const side of [-1, 1]) {
    const rwEndShape = new THREE.Shape();
    rwEndShape.moveTo(0, 0);
    rwEndShape.lineTo(0.45, 0);
    // Swept curved ground-effect rear endplate silhouette
    rwEndShape.quadraticCurveTo(0.46, rwHeight - 0.32, 0.38, rwHeight - 0.22);
    rwEndShape.quadraticCurveTo(0.2, rwHeight - 0.17, 0.06, rwHeight - 0.21);
    rwEndShape.quadraticCurveTo(0.02, (rwHeight - 0.24) * 0.45, 0, 0);
    rwEndShape.closePath();
    const rwEnd = new THREE.Mesh(
      extrudeY90(rwEndShape, 0.022, true, 0.005, 2, 10),
      finStyle === 2 ? accentMat : liveryStyle === 1 ? secondaryMat : paintMat
    );
    rwEnd.position.set(side * (rwWidth * 0.5 + 0.008), 0.34, rwZ - 0.21);
    rwEnd.castShadow = allowCastShadow;
    bodyTiltGroup.add(rwEnd);
  }

  // Heat-tinted central Inconel exhaust tailpipe
  const exhaustGeo = trackGeo(new THREE.CylinderGeometry(0.052, 0.058, 0.24, 14));
  exhaustGeo.rotateX(Math.PI / 2);
  const exhaust = new THREE.Mesh(exhaustGeo, metallicTitaniumMat);
  exhaust.position.set(0, 0.36, rearAxleZ - 0.44);
  bodyTiltGroup.add(exhaust);

  const ersLightMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x450a0a,
      emissive: 0xff1111,
      emissiveIntensity: 0.25,
      roughness: 0.2,
    })
  );
  const ersShape = new THREE.Shape();
  ersShape.moveTo(-0.04, -0.065);
  ersShape.lineTo(0.04, -0.065);
  ersShape.quadraticCurveTo(0.048, 0, 0.036, 0.068);
  ersShape.lineTo(-0.036, 0.068);
  ersShape.quadraticCurveTo(-0.048, 0, -0.04, -0.065);
  const ersGeo = trackGeo(
    new THREE.ExtrudeGeometry(ersShape, {
      depth: 0.044,
      bevelEnabled: true,
      bevelThickness: 0.006,
      bevelSize: 0.005,
      bevelSegments: 2,
    })
  );
  ersGeo.translate(0, 0, -0.022);
  const ersMesh = new THREE.Mesh(ersGeo, ersLightMat);
  ersMesh.position.set(0, 0.25, rearAxleZ - 0.54);
  bodyTiltGroup.add(ersMesh);

  let ersGlowSprite: THREE.Sprite | null = null;
  if (!isGhost) {
    const glowMat = trackMat(
      new THREE.SpriteMaterial({
        map: textures.particleMap,
        color: 0xff2222,
        transparent: true,
        opacity: 0.2,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    ersGlowSprite = new THREE.Sprite(glowMat);
    ersGlowSprite.position.set(0, 0.25, rearAxleZ - 0.59);
    ersGlowSprite.scale.set(0.42, 0.42, 1);
    bodyTiltGroup.add(ersGlowSprite);
  }

  // 9. Articulated Diagonal Aero Double-Wishbone Suspension + Titanium Pushrods + Rear Carbon Driveshaft
  const suspPivots: { pivot: THREE.Group; cornerIdx: number; sideSign: number; spanX: number }[] = [];
  for (const [cornerIdx, side, isFront] of [
    [0, 1, true],
    [1, -1, true],
    [2, 1, false],
    [3, -1, false],
  ] as const) {
    const axleZ = isFront ? frontAxleZ : rearAxleZ;
    const hubX = side * (spec.trackWidth - (isFront ? 0.13 : 0.14));
    const innerPivotX = side * 0.14;
    const innerPivotY = isFront ? 0.27 : 0.28;
    const pivot = new THREE.Group();
    pivot.position.set(innerPivotX, innerPivotY, axleZ);
    bodyTiltGroup.add(pivot);
    const spanX = Math.max(0.25, Math.abs(hubX - innerPivotX));
    suspPivots.push({ pivot, cornerIdx, sideSign: side, spanX });

    const rel = (pt: [number, number, number]): [number, number, number] => [
      pt[0] - innerPivotX,
      pt[1] - innerPivotY,
      pt[2] - axleZ,
    ];

    const topPt: [number, number, number] = [
      hubX,
      (isFront ? spec.wheelRadiusFront : spec.wheelRadiusRear) + 0.115,
      axleZ,
    ];
    const botPt: [number, number, number] = [
      hubX,
      (isFront ? spec.wheelRadiusFront : spec.wheelRadiusRear) - 0.11,
      axleZ,
    ];
    const rods: [[number, number, number], [number, number, number], number, THREE.Material][] = isFront
      ? [
          [topPt, [side * 0.15, 0.36, axleZ + 0.21], 0.012, carbonMat],
          [topPt, [side * 0.15, 0.36, axleZ - 0.2], 0.012, carbonMat],
          [botPt, [side * 0.14, 0.17, axleZ + 0.19], 0.012, carbonMat],
          [botPt, [side * 0.14, 0.17, axleZ - 0.18], 0.012, carbonMat],
          [botPt, [side * 0.13, 0.44, axleZ - 0.03], 0.01, metallicTitaniumMat],
        ]
      : [
          [topPt, [side * 0.14, 0.37, axleZ + 0.2], 0.013, carbonMat],
          [topPt, [side * 0.14, 0.37, axleZ - 0.18], 0.013, carbonMat],
          [botPt, [side * 0.13, 0.18, axleZ + 0.2], 0.013, carbonMat],
          [botPt, [side * 0.13, 0.18, axleZ - 0.18], 0.013, carbonMat],
          [[hubX, spec.wheelRadiusRear, axleZ], [side * 0.1, 0.32, axleZ], 0.018, metallicTitaniumMat],
        ];
    for (const [a, b, r, mat] of rods) {
      const rMesh = buildSuspensionRod(rel(a), rel(b), r, mat);
      trackGeo(rMesh.geometry);
      pivot.add(rMesh);
    }
  }

  // 10. Cockpit Sculpted Butterfly Carbon Steering Wheel + Shift Paddles + Live OLED Screen
  const steeringWheelGroup = new THREE.Group();
  steeringWheelGroup.position.set(0, 0.49, 0.48);
  steeringWheelGroup.rotation.x = -0.35;

  const dashCanvas = document.createElement('canvas');
  dashCanvas.width = 256;
  dashCanvas.height = 128;
  const dashCtx = dashCanvas.getContext('2d')!;
  const dashTex = new THREE.CanvasTexture(dashCanvas);
  dashTex.colorSpace = THREE.SRGBColorSpace;
  localTextures.push(dashTex);

  const swShape = new THREE.Shape();
  swShape.moveTo(-0.145, 0.045);
  swShape.quadraticCurveTo(-0.145, 0.08, -0.075, 0.072);
  swShape.lineTo(0.075, 0.072);
  swShape.quadraticCurveTo(0.145, 0.08, 0.145, 0.045);
  swShape.lineTo(0.135, -0.055);
  swShape.quadraticCurveTo(0.125, -0.082, 0.065, -0.066);
  swShape.quadraticCurveTo(0, -0.048, -0.065, -0.066);
  swShape.quadraticCurveTo(-0.125, -0.082, -0.135, -0.055);
  swShape.closePath();

  const wheelBodyGeo = trackGeo(
    new THREE.ExtrudeGeometry(swShape, {
      depth: 0.024,
      bevelEnabled: true,
      bevelThickness: 0.005,
      bevelSize: 0.005,
      bevelSegments: 2,
    })
  );
  wheelBodyGeo.translate(0, 0, -0.012);
  const wheelBody = new THREE.Mesh(wheelBodyGeo, carbonMat);
  steeringWheelGroup.add(wheelBody);

  if (!isLightweightAi) {
    for (const s of [-1, 1]) {
      const grip = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.017, 0.017, 0.105, 10)), tireMat);
      grip.position.set(s * 0.132, -0.005, 0);
      grip.rotation.z = s * 0.08;
      steeringWheelGroup.add(grip);

      const paddle = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.045, 0.032, 0.006)), carbonMat);
      paddle.position.set(s * 0.075, 0.005, 0.02);
      steeringWheelGroup.add(paddle);
    }
  }

  const screenGeo = trackGeo(new THREE.PlaneGeometry(0.145, 0.082));
  const screenMat = trackMat(
    new THREE.MeshBasicMaterial({
      map: dashTex,
      transparent: isGhost,
      opacity: isGhost ? 0.3 : 1,
    })
  );
  const screenMesh = new THREE.Mesh(screenGeo, screenMat);
  screenMesh.position.set(0, 0.008, -0.019);
  screenMesh.rotation.y = Math.PI;
  steeringWheelGroup.add(screenMesh);
  bodyTiltGroup.add(steeringWheelGroup);

  let lastDashSpeed = -1;
  let lastDashGear = -1;
  let lastDashRpmBucket = -1;
  const updateCockpitDisplay = (
    speedKmh: number,
    gear: number,
    rpmRatio = 0.25,
    ersEnergy = 100,
    drsOpen = false,
    drsAvailable = false
  ) => {
    if (isGhost) return;
    const roundedSpeed = Math.round(speedKmh);
    const rpmBucket = Math.max(0, Math.min(10, Math.round(rpmRatio * 10)));
    const drsTag = drsOpen ? 2 : drsAvailable ? 1 : 0;
    const combinedKey = gear * 100 + rpmBucket * 4 + drsTag;
    if (roundedSpeed === lastDashSpeed && combinedKey === lastDashGear) return;
    lastDashSpeed = roundedSpeed;
    lastDashGear = combinedKey;
    lastDashRpmBucket = rpmBucket;
    void lastDashRpmBucket;

    dashCtx.fillStyle = '#090e1a';
    dashCtx.fillRect(0, 0, 256, 128);
    for (let i = 0; i < 10; i++) {
      const lit = i < rpmBucket;
      dashCtx.fillStyle = lit
        ? i < 4
          ? '#22c55e'
          : i < 8
            ? '#ef4444'
            : '#38bdf8'
        : '#1e293b';
      dashCtx.fillRect(18 + i * 22, 8, 16, 10);
    }
    dashCtx.fillStyle = '#f8fafc';
    dashCtx.font = '700 50px "JetBrains Mono", monospace';
    dashCtx.textAlign = 'center';
    dashCtx.fillText(gear < 0 ? 'R' : gear === 0 ? 'N' : String(gear), 64, 84);

    dashCtx.fillStyle = '#38bdf8';
    dashCtx.font = '600 34px "JetBrains Mono", monospace';
    dashCtx.fillText(String(roundedSpeed), 160, 74);
    dashCtx.fillStyle = '#94a3b8';
    dashCtx.font = '500 13px "Plus Jakarta Sans", sans-serif';
    dashCtx.fillText('KM/H', 160, 100);

    dashCtx.fillStyle = '#facc15';
    dashCtx.font = '700 13px "JetBrains Mono", monospace';
    dashCtx.fillText(`E${Math.round(ersEnergy)}`, 222, 60);
    dashCtx.fillStyle = drsOpen ? '#22c55e' : drsAvailable ? '#facc15' : '#475569';
    dashCtx.fillText('DRS', 222, 88);

    dashTex.needsUpdate = true;
  };
  updateCockpitDisplay(0, 0, 0.25, 100, false, false);

  // 11. Lathe-Contoured Tires, Stepped Deep-Dish Rims, 3D Forged Spokes / Aero Wheel Covers, Drilled Discs & Calipers
  const wheelMeshes: THREE.Mesh[] = [];
  const brakeDiscMats: THREE.MeshStandardMaterial[] = [];
  const cornerSidewallMats: THREE.MeshStandardMaterial[] = [];
  const wheelTireDeformUniforms: TireDeformUniforms[][] = [];

  const createWheel = (radius: number, width: number, isFront: boolean, sideSign: number) => {
    const rimRadius = spec.hasWheelCovers ? radius * 0.64 : radius * 0.54;
    const tireProfile = [
      new THREE.Vector2(rimRadius * 0.96, -width * 0.5),
      new THREE.Vector2(radius * 0.9, -width * 0.5),
      new THREE.Vector2(radius * 0.986, -width * 0.5 + 0.032),
      new THREE.Vector2(radius, -width * 0.5 + 0.066),
      new THREE.Vector2(radius, width * 0.5 - 0.066),
      new THREE.Vector2(radius * 0.986, width * 0.5 - 0.032),
      new THREE.Vector2(radius * 0.9, width * 0.5),
      new THREE.Vector2(rimRadius * 0.96, width * 0.5),
    ];
    const geo = trackGeo(new THREE.LatheGeometry(tireProfile, isLightweightAi ? 16 : 36));
    geo.rotateZ(Math.PI / 2);

    const useDeformShader = !isGhost && !isLightweightAi;
    const cornerTireMat = useDeformShader ? trackMat(tireMat.clone()) : tireMat;
    const cornerSidewallMat = useDeformShader ? trackMat(sidewallMat.clone()) : sidewallMat;
    if (useDeformShader) {
      cornerSidewallMats.push(cornerSidewallMat as THREE.MeshStandardMaterial);
      const treadUniforms = applyGpuTireDeformation(cornerTireMat, {
        tireRadiusM: radius,
        rimRadiusM: rimRadius,
      });
      const sideUniforms = applyGpuTireDeformation(cornerSidewallMat, {
        tireRadiusM: radius,
        rimRadiusM: rimRadius,
      });
      wheelTireDeformUniforms.push([treadUniforms, sideUniforms]);
    }

    const mesh = new THREE.Mesh(geo, cornerTireMat);
    mesh.castShadow = allowCastShadow;

    // Merged Sidewall compound rings on inner & outer wheel faces (1 draw call instead of 2)
    const ringSegs = isLightweightAi ? 14 : 32;
    const innerRing = new THREE.RingGeometry(rimRadius * 1.02, radius * 0.88, ringSegs);
    innerRing.rotateY(-Math.PI / 2);
    innerRing.translate(-width * 0.503, 0, 0);
    const outerRing = new THREE.RingGeometry(rimRadius * 1.02, radius * 0.88, ringSegs);
    outerRing.rotateY(Math.PI / 2);
    outerRing.translate(width * 0.503, 0, 0);
    const mergedRings = mergeGeometries(
      [
        innerRing.index ? innerRing.toNonIndexed() : innerRing,
        outerRing.index ? outerRing.toNonIndexed() : outerRing,
      ],
      false
    );
    innerRing.dispose();
    outerRing.dispose();
    if (mergedRings) {
      trackGeo(mergedRings);
      mesh.add(new THREE.Mesh(mergedRings, cornerSidewallMat));
    }

    // 2007-era 4-groove F1 tires (circumferential dark tread ribs)
    if (spec.hasGroovedTires && !isGhost && !isLightweightAi) {
      const grooveOffsets = [-0.28, -0.095, 0.095, 0.28];
      for (const frac of grooveOffsets) {
        const gGeo = trackGeo(new THREE.TorusGeometry(radius * 0.996, 0.0045, 6, 28));
        gGeo.rotateY(Math.PI / 2);
        gGeo.translate(width * frac, 0, 0);
        mesh.add(new THREE.Mesh(gGeo, carbonMat));
      }
    }

    // Stepped Lathe Rim Barrel + Chamfered Outer Metallic Lip
    const lipOutX = sideSign * (width * 0.5 + 0.004);
    const lipInX = -sideSign * (width * 0.46);
    const dishMidX = sideSign * (width * 0.24);
    const barrelPts = [
      new THREE.Vector2(rimRadius * 0.99, lipOutX),
      new THREE.Vector2(rimRadius * 0.89, lipOutX),
      new THREE.Vector2(rimRadius * 0.85, dishMidX),
      new THREE.Vector2(rimRadius * 0.85, lipInX),
      new THREE.Vector2(rimRadius * 0.97, lipInX),
    ];
    const barrelGeo = trackGeo(new THREE.LatheGeometry(barrelPts, isLightweightAi ? 16 : 32));
    barrelGeo.rotateZ(Math.PI / 2);
    mesh.add(new THREE.Mesh(barrelGeo, rimLipMat));

    // Wheel Face Disc (Aero Turbine Cover on 2022 vs Forged Deep-Dish 10-Y-Spoke on 2017/2009/2004)
    const faceGeo = trackGeo(new THREE.CircleGeometry(rimRadius * 0.9, isLightweightAi ? 16 : 32));
    faceGeo.rotateY(sideSign > 0 ? Math.PI / 2 : -Math.PI / 2);
    faceGeo.translate(sideSign * (spec.hasWheelCovers ? width * 0.49 : width * 0.25), 0, 0);
    mesh.add(new THREE.Mesh(faceGeo, rimMat));

    // Inner wheel face backplate for AI / camera angles from opposite side
    const innerFaceGeo = trackGeo(new THREE.CircleGeometry(rimRadius * 0.88, isLightweightAi ? 14 : 24));
    innerFaceGeo.rotateY(sideSign > 0 ? -Math.PI / 2 : Math.PI / 2);
    innerFaceGeo.translate(-sideSign * width * 0.44, 0, 0);
    mesh.add(new THREE.Mesh(innerFaceGeo, carbonMat));

    if (!isGhost && !isLightweightAi) {
      // 3D Sculpted Forged 5-Y-Spoke Spider on Open-Wheel Eras (2017 / 2009 / 2004)
      if (!spec.hasWheelCovers) {
        const spokeParts: THREE.BufferGeometry[] = [];
        for (let s = 0; s < 5; s++) {
          const baseA = (s / 5) * Math.PI * 2;
          for (const branch of [-1, 1]) {
            const ang = baseA + branch * 0.22;
            const sg = new THREE.BoxGeometry(0.018, rimRadius * 0.68, 0.014);
            sg.translate(0, rimRadius * 0.54, 0);
            sg.rotateX(ang);
            sg.translate(sideSign * (width * 0.36), 0, 0);
            spokeParts.push(sg.index ? sg.toNonIndexed() : sg.clone());
            sg.dispose();
          }
        }
        const mergedSpokes = mergeGeometries(spokeParts, false);
        spokeParts.forEach((p) => p.dispose());
        if (mergedSpokes) {
          trackGeo(mergedSpokes);
          mesh.add(new THREE.Mesh(mergedSpokes, rimLipMat));
        }
      }

      // Anodized Billet Centerlock Retaining Ring & Hex Nut
      const nutGeo = trackGeo(new THREE.CylinderGeometry(0.036, 0.044, 0.045, 6));
      nutGeo.rotateZ(Math.PI / 2);
      nutGeo.translate(sideSign * (width * 0.49), 0, 0);
      mesh.add(new THREE.Mesh(nutGeo, accentMat));

      const discMat = trackMat(
        new THREE.MeshStandardMaterial({
          map: textures.brakeDiscMap,
          color: 0xb4bac4,
          emissive: 0xff4500,
          emissiveIntensity: 0,
          metalness: 0.78,
          roughness: 0.34,
        })
      );
      brakeDiscMats.push(discMat);
      const discGeo = trackGeo(new THREE.CylinderGeometry(rimRadius * 0.76, rimRadius * 0.76, 0.036, 28));
      discGeo.rotateZ(Math.PI / 2);
      discGeo.translate(-sideSign * (width * 0.14), 0, 0);
      mesh.add(new THREE.Mesh(discGeo, discMat));

      // Non-rotating sculpted curved 6-piston billet caliper + carbon cooling duct
      const calShape = new THREE.Shape();
      const crIn = rimRadius * 0.56;
      const crOut = rimRadius * 0.84;
      calShape.absarc(0, 0, crOut, 0.35, 1.35, false);
      calShape.absarc(0, 0, crIn, 1.35, 0.35, true);
      calShape.closePath();
      const calGeo = trackGeo(
        new THREE.ExtrudeGeometry(calShape, {
          depth: 0.062,
          curveSegments: 10,
          bevelEnabled: true,
          bevelThickness: 0.006,
          bevelSize: 0.005,
          bevelSegments: 2,
        })
      );
      calGeo.rotateY(Math.PI / 2);
      const cal = new THREE.Mesh(calGeo, paintMat);
      cal.position.set(-sideSign * (width * 0.14) - 0.031, 0, 0);
      mesh.userData.calMesh = cal;

      const ductShape = new THREE.Shape();
      ductShape.moveTo(-0.08, -0.05);
      ductShape.lineTo(0.11, -0.05);
      ductShape.quadraticCurveTo(0.14, 0.04, 0.06, 0.06);
      ductShape.lineTo(-0.08, 0.04);
      ductShape.closePath();
      const ductGeo = trackGeo(
        new THREE.ExtrudeGeometry(ductShape, { depth: 0.065, bevelEnabled: true, bevelThickness: 0.005, bevelSize: 0.004 })
      );
      ductGeo.rotateY(Math.PI / 2);
      const duct = new THREE.Mesh(ductGeo, carbonMat);
      duct.position.set(-sideSign * (width * 0.44), -0.05, 0.02);
      mesh.userData.ductMesh = duct;
    }

    // Over-wheel aero deflector brow (2026 spec)
    if (!isLightweightAi && isFront) {
      const browCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(-sideSign * (width * 0.56), radius * 0.55, 0.25),
        new THREE.Vector3(-sideSign * (width * 0.52), radius + 0.055, 0.04),
        new THREE.Vector3(-sideSign * (width * 0.45), radius * 0.62, -0.22),
      ]);
      const browGeo = trackGeo(new THREE.TubeGeometry(browCurve, 14, 0.02, 8, false));
      const browMesh = new THREE.Mesh(browGeo, carbonMat);
      mesh.userData.browMesh = browMesh;
    }

    wheelMeshes.push(mesh);
    return mesh;
  };

  const cornerAssemblies: Record<'FL' | 'FR' | 'RL' | 'RR', { group: THREE.Group; wheel: THREE.Mesh }> = {} as never;
  for (const [key, sideSign, isFront] of [
    ['FL', 1, true],
    ['FR', -1, true],
    ['RL', 1, false],
    ['RR', -1, false],
  ] as const) {
    const rad = isFront ? spec.wheelRadiusFront : spec.wheelRadiusRear;
    const width = isFront ? spec.wheelWidthFront : spec.wheelWidthRear;
    const grp = new THREE.Group();
    const contractCorner = CAR_ASSET_CONTRACT.wheels[key];
    grp.name = isFront ? contractCorner.steerPivot! : contractCorner.uprightGroup;
    grp.position.set(sideSign * (spec.trackWidth + (isFront ? 0 : 0.02)), rad, isFront ? frontAxleZ : rearAxleZ);
    const wheel = createWheel(rad, width, isFront, sideSign);
    wheel.name = contractCorner.spinGroup;
    grp.add(wheel);
    for (const part of [wheel.userData.browMesh, wheel.userData.calMesh, wheel.userData.ductMesh] as (
      | THREE.Object3D
      | undefined
    )[]) {
      if (part) grp.add(part);
    }
    nearMount.add(grp);
    cornerAssemblies[key] = { group: grp, wheel };
  }
  const frontLeftSteer = cornerAssemblies.FL.group;
  const frontRightSteer = cornerAssemblies.FR.group;
  const flWheel = cornerAssemblies.FL.wheel;
  const frWheel = cornerAssemblies.FR.wheel;
  const rearLeftWheel = cornerAssemblies.RL.wheel;
  const rearRightWheel = cornerAssemblies.RR.wheel;

  // Canonical node names for articulated parts
  rwDrs.name = CAR_ASSET_CONTRACT.drsFlap;
  fwTopFlap.name = CAR_ASSET_CONTRACT.frontActiveFlap;
  steeringWheelGroup.name = CAR_ASSET_CONTRACT.steeringWheel;
  screenMesh.name = CAR_ASSET_CONTRACT.cockpitScreen;
  ersMesh.name = CAR_ASSET_CONTRACT.rearLight;

  // Build Mid (40m) and Far (95m) sculpted aero LOD tiers for non-ghost cars
  if (!isGhost) {
    const midHullGeo = trackGeo(new THREE.CylinderGeometry(0.14, 0.28, spec.wheelbase + 0.85, 8));
    midHullGeo.rotateX(Math.PI / 2);
    midHullGeo.scale(1.0, 0.68, 1.0);
    const midHull = new THREE.Mesh(midHullGeo, paintMat);
    midHull.position.set(0, 0.34, 0.12);

    const midPodGeo = trackGeo(new THREE.CylinderGeometry(0.46, 0.64, 1.65, 8));
    midPodGeo.rotateX(Math.PI / 2);
    midPodGeo.scale(1.0, 0.34, 1.0);
    const midPods = new THREE.Mesh(midPodGeo, paintMat);
    midPods.position.set(0, 0.25, -0.18);

    const midCowlGeo = trackGeo(new THREE.ConeGeometry(0.16, 1.25, 6));
    midCowlGeo.rotateX(-Math.PI / 2);
    midCowlGeo.scale(0.85, 1.4, 1.0);
    const midCowl = new THREE.Mesh(midCowlGeo, cowlMat);
    midCowl.position.set(0, 0.56, -0.35);

    const midFwGeo = trackGeo(new THREE.BoxGeometry(fwWidth, 0.055, 0.34));
    const midFw = new THREE.Mesh(midFwGeo, carbonMat);
    midFw.position.set(0, 0.13, fwZ);

    const midRwGeo = trackGeo(new THREE.BoxGeometry(rwWidth, 0.12, 0.3));
    const midRw = new THREE.Mesh(midRwGeo, paintMat);
    midRw.position.set(0, rwHeight, rwZ);

    const midTireFGeo = trackGeo(new THREE.CylinderGeometry(spec.wheelRadiusFront, spec.wheelRadiusFront, spec.wheelWidthFront, 12));
    midTireFGeo.rotateZ(Math.PI / 2);
    const midTireRGeo = trackGeo(new THREE.CylinderGeometry(spec.wheelRadiusRear, spec.wheelRadiusRear, spec.wheelWidthRear, 12));
    midTireRGeo.rotateZ(Math.PI / 2);

    midRoot.add(midHull, midPods, midCowl, midFw, midRw);
    for (const s of [-1, 1]) {
      const mfw = new THREE.Mesh(midTireFGeo, tireMat);
      mfw.position.set(s * spec.trackWidth, spec.wheelRadiusFront, frontAxleZ);
      const mrw = new THREE.Mesh(midTireRGeo, tireMat);
      mrw.position.set(s * (spec.trackWidth + 0.02), spec.wheelRadiusRear, rearAxleZ);
      midRoot.add(mfw, mrw);
    }

    const farBodyGeo = trackGeo(new THREE.CylinderGeometry(0.32, 0.66, spec.wheelbase + 0.65, 6));
    farBodyGeo.rotateX(Math.PI / 2);
    farBodyGeo.scale(1.0, 0.38, 1.0);
    const farBody = new THREE.Mesh(farBodyGeo, paintMat);
    farBody.position.set(0, 0.30, 0);
    const farWingGeo = trackGeo(new THREE.BoxGeometry(rwWidth, 0.14, 0.28));
    const farWing = new THREE.Mesh(farWingGeo, carbonMat);
    farWing.position.set(0, rwHeight - 0.05, rwZ);
    farRoot.add(farBody, farWing);
  }

  let nightBeamGroup: THREE.Group | null = null;
  let nightBeamMat: THREE.MeshBasicMaterial | null = null;
  if (!isGhost && !isLightweightAi) {
    nightBeamGroup = new THREE.Group();
    const beamGeo = trackGeo(new THREE.PlaneGeometry(5.6, 17));
    beamGeo.rotateX(-Math.PI / 2);
    beamGeo.translate(0, 0, 8.5);
    const beamTex = (() => {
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
    nightBeamMat = new THREE.MeshBasicMaterial({
      map: beamTex,
      transparent: true,
      opacity: 0.24,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });
    materials.push(nightBeamMat);
    const beamMesh = new THREE.Mesh(beamGeo, nightBeamMat);
    beamMesh.position.set(0, 0.035, spec.wheelbase * 0.5 + 0.5);
    nightBeamGroup.add(beamMesh);
    nightBeamGroup.visible = false;
    bodyTiltGroup.add(nightBeamGroup);
  }

  // Merge all static sub-meshes on bodyTiltGroup grouped by material (~80 draw calls -> ~6-7!)
  const dynamicBodySet = new Set<THREE.Object3D>([rwDrs, steeringWheelGroup, helmet]);
  if (visorMesh) dynamicBodySet.add(visorMesh);
  for (const sp of suspPivots) dynamicBodySet.add(sp.pivot);
  if (spec.hasActiveFrontWing) dynamicBodySet.add(fwTopFlap);
  if (ersGlowSprite) dynamicBodySet.add(ersGlowSprite);
  if (nightBeamGroup) dynamicBodySet.add(nightBeamGroup);
  mergeStaticChildrenByMaterial(bodyTiltGroup, dynamicBodySet, trackGeo);

  const wheelUprightGroups = [
    frontLeftSteer,
    frontRightSteer,
    cornerAssemblies.RL.group,
    cornerAssemblies.RR.group,
  ];
  const wheelBaseUprightY = [
    spec.wheelRadiusFront,
    spec.wheelRadiusFront,
    spec.wheelRadiusRear,
    spec.wheelRadiusRear,
  ];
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
    cockpitEyeOffset: { x: 0, y: 0.72, z: 0.14 },
    setCockpitViewActive: (active: boolean) => {
      helmet.visible = !active;
      if (visorMesh) visorMesh.visible = !active;
    },
    setLivery: (livery: LiveryOption) => {
      if (isGhost) return;
      currentLivery = livery;
      (paintMat as THREE.MeshStandardMaterial).color.set(livery.primary);
      (accentMat as THREE.MeshStandardMaterial).color.set(livery.accent);
      if (!isLightweightAi) {
        const nextTex = createCarDecalTexture(
          currentLivery.primary,
          currentLivery.accent,
          spec.hasTwoToneCowl,
          carNumber
        );
        localTextures.push(nextTex);
        (cowlMat as THREE.MeshPhysicalMaterial).map = nextTex;
        (cowlMat as THREE.MeshPhysicalMaterial).needsUpdate = true;
      }
    },
    setTireCompound: (compound: TireCompound) => {
      if (isGhost) return;
      const hex = compound === 'Soft' ? '#ef4444' : compound === 'Medium' ? '#facc15' : '#f8fafc';
      (sidewallMat as THREE.MeshStandardMaterial).color.set(hex);
      for (let i = 0; i < cornerSidewallMats.length; i++) {
        cornerSidewallMats[i].color.set(hex);
      }
    },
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

      // Subtle Ackerman differential: inside front wheel steers ~12% sharper than outside wheel
      const ackFactor = 0.12;
      frontLeftSteer.rotation.y = steerAngle * (steerAngle > 0 ? 1 + ackFactor : 1 - ackFactor * 0.65);
      frontRightSteer.rotation.y = steerAngle * (steerAngle < 0 ? 1 + ackFactor : 1 - ackFactor * 0.65);
      steeringWheelGroup.rotation.z = -steerAngle * 2.2;
      for (let i = 0; i < wheelMeshes.length; i++) {
        wheelMeshes[i].rotation.x = wheelSpinAngle;
      }
      if (wheelTireDeformUniforms.length >= 4) {
        for (let i = 0; i < 4; i++) {
          const loadN = wheelLoadsN && i < wheelLoadsN.length ? wheelLoadsN[i] : 1950;
          const slipVal = Array.isArray(lateralSlipNorm)
            ? lateralSlipNorm[i] ?? lateralSlipNorm[0] ?? 0
            : (lateralSlipNorm as number | undefined) ?? 0;
          const cp = computeTireContactPatchParams(loadN, slipVal);
          const uList = wheelTireDeformUniforms[i];
          for (let k = 0; k < uList.length; k++) {
            const u = uList[k];
            u.uWheelSpinAngle.value = wheelSpinAngle;
            u.uVerticalCompress.value = THREE.MathUtils.lerp(u.uVerticalCompress.value, cp.verticalCompressM, tireAlpha);
            u.uSidewallBulge.value = THREE.MathUtils.lerp(u.uSidewallBulge.value, cp.sidewallBulgeM, tireAlpha);
            u.uLateralShift.value = THREE.MathUtils.lerp(u.uLateralShift.value, cp.lateralShiftM, tireAlpha);
          }
        }
      }
      if (wheelBumpOffsetsM && wheelBumpOffsetsM.length >= 4) {
        for (let i = 0; i < 4; i++) {
          const targetY = wheelBaseUprightY[i] + Math.max(-0.015, Math.min(0.095, wheelBumpOffsetsM[i]));
          wheelUprightGroups[i].position.y = THREE.MathUtils.lerp(wheelUprightGroups[i].position.y, targetY, suspAlpha);
        }
      }
      bodyTiltGroup.position.y = THREE.MathUtils.lerp(
        bodyTiltGroup.position.y,
        baseBodyY + Math.max(-0.022, Math.min(0.018, rideHeightDeltaM)),
        bodyAlpha
      );
      const bodyDeltaY = bodyTiltGroup.position.y - baseBodyY;
      for (let i = 0; i < suspPivots.length; i++) {
        const sp = suspPivots[i];
        const uprightDeltaY = wheelUprightGroups[sp.cornerIdx].position.y - wheelBaseUprightY[sp.cornerIdx];
        sp.pivot.rotation.z = sp.sideSign * Math.atan2(uprightDeltaY - bodyDeltaY, sp.spanX);
      }
      bodyTiltGroup.rotation.x = THREE.MathUtils.lerp(bodyTiltGroup.rotation.x, pitch, bodyAlpha);
      bodyTiltGroup.rotation.z = THREE.MathUtils.lerp(bodyTiltGroup.rotation.z, roll, bodyAlpha);

      rwDrs.rotation.x = THREE.MathUtils.lerp(rwDrs.rotation.x, drsOpen ? -0.04 : -0.36, aeroAlpha);
      if (spec.hasActiveFrontWing) {
        fwTopFlap.rotation.x = THREE.MathUtils.lerp(fwTopFlap.rotation.x, drsOpen ? 0.06 : 0.28, aeroAlpha);
      }

      if (nightBeamGroup && nightBeamMat) {
        const beamOn = nightFactor > 0.32;
        nightBeamGroup.visible = beamOn;
        if (beamOn) {
          nightBeamMat.opacity = Math.min(0.14, (nightFactor - 0.25) * 0.16);
        }
      }

      if (!isGhost) {
        const pulse = braking || nightFactor > 0.3 || rainBlink ? 1.0 : 0.15;
        ersLightMat.emissiveIntensity =
          (braking ? 3.5 : rainBlink ? 3.0 : 0.4 + nightFactor * 2.0) * pulse;
        if (ersGlowSprite) {
          const glowActive = braking || rainBlink || nightFactor > 0.35;
          const mat = ersGlowSprite.material as THREE.SpriteMaterial;
          const targetOp = glowActive ? (braking ? 0.74 : rainBlink ? 0.66 : 0.32) : 0;
          mat.opacity = THREE.MathUtils.lerp(mat.opacity, targetOp, 1 - Math.exp(-20 * safeDt));
          ersGlowSprite.visible = mat.opacity > 0.02;
        }
        for (let i = 0; i < brakeDiscMats.length; i++) {
          const wheelTemp = Array.isArray(brakeTempC)
            ? brakeTempC[i] ?? brakeTempC[0] ?? (braking ? 740 : 250)
            : (brakeTempC as number | undefined) ?? (braking ? 740 : 250);
          const targetGlow = computeBrakeGlowIntensity(wheelTemp, braking) * (1 + nightFactor * 0.35);
          brakeDiscMats[i].emissiveIntensity = THREE.MathUtils.lerp(
            brakeDiscMats[i].emissiveIntensity,
            targetGlow,
            brakeAlpha
          );
          const heatT = THREE.MathUtils.clamp((wheelTemp - 300) / 720, 0, 1);
          const cr = THREE.MathUtils.lerp(0.54, 1.0, Math.min(1, heatT * 1.4));
          const cg = THREE.MathUtils.lerp(0.06, 0.78, Math.pow(heatT, 1.5));
          const cb = THREE.MathUtils.lerp(0.06, 0.16, Math.pow(heatT, 2.2));
          brakeDiscMats[i].emissive.setRGB(cr, cg, cb);
        }
      }
    },
    updateCockpitDisplay,
    dispose: () => {
      localTextures.forEach((t) => t.dispose());
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
    },
  };
}
