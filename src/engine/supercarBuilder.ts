import * as THREE from 'three';
import { getCarEraSpec } from '../data/cars';
import {
  CAR_ASSET_CONTRACT,
  computeBrakeGlowIntensity,
} from '../rendering/CarAssetContract';
import { CarEraId, GaragePartId, LiveryOption, TireCompound } from '../types/racing';
import { getDeviceProfile } from './deviceProfile';
import { createF1Car, F1CarRig } from './f1CarBuilder';
import { ProceduralTexturePack } from './proceduralTextures';

interface LoftStation {
  z: number;
  halfW: number;
  yBot: number;
  yTop: number;
  exp: number;
}

function buildLoftedHullGeometry(stations: LoftStation[], radialSegs = 24): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const nRings = stations.length;

  for (let i = 0; i < nRings; i++) {
    const st = stations[i];
    const cy = (st.yBot + st.yTop) * 0.5;
    const ry = Math.max(0.012, (st.yTop - st.yBot) * 0.5);
    const rx = Math.max(0.012, st.halfW);
    const p = 2 / Math.max(1.4, st.exp);

    for (let j = 0; j <= radialSegs; j++) {
      const u = j / radialSegs;
      const theta = u * Math.PI * 2;
      const c = Math.cos(theta);
      const s = Math.sin(theta);
      const x = Math.sign(c) * Math.pow(Math.abs(c), p) * rx;
      // Slightly flatter lower belly than curved upper deck
      const yMul = s >= 0 ? 1.0 : 0.72;
      const y = cy + Math.sign(s) * Math.pow(Math.abs(s), p) * ry * yMul;
      positions.push(x, y, st.z);
      uvs.push(u, i / Math.max(1, nRings - 1));
    }
  }

  const rowStride = radialSegs + 1;
  for (let i = 0; i < nRings - 1; i++) {
    for (let j = 0; j < radialSegs; j++) {
      const a = i * rowStride + j;
      const b = a + 1;
      const c = (i + 1) * rowStride + j;
      const d = c + 1;
      indices.push(a, b, d, a, d, c);
    }
  }

  // Cap front & rear noses
  const firstCenterIdx = positions.length / 3;
  const st0 = stations[0];
  positions.push(0, (st0.yBot + st0.yTop) * 0.5, st0.z);
  uvs.push(0.5, 0);
  for (let j = 0; j < radialSegs; j++) {
    indices.push(firstCenterIdx, j + 1, j);
  }

  const lastCenterIdx = positions.length / 3;
  const stN = stations[nRings - 1];
  positions.push(0, (stN.yBot + stN.yTop) * 0.5, stN.z);
  uvs.push(0.5, 1);
  const lastBase = (nRings - 1) * rowStride;
  for (let j = 0; j < radialSegs; j++) {
    indices.push(lastCenterIdx, lastBase + j, lastBase + j + 1);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function tagGaragePart(obj: THREE.Object3D, partId: GaragePartId): void {
  obj.userData.garagePartId = partId;
  obj.traverse((child) => {
    child.userData.garagePartId = partId;
  });
}

function getBodyStations(eraId: CarEraId, halfSpanZ: number): LoftStation[] {
  const zNose = halfSpanZ + 0.66;
  const zTail = -(halfSpanZ + 0.62);

  if (eraId === 'porsche') {
    // 992 911 GT3 RS: sculpted sloping hood, pronounced 911 roofline, wide rear haunches
    return [
      { z: zNose, halfW: 0.42, yBot: 0.14, yTop: 0.25, exp: 3.0 },
      { z: zNose - 0.38, halfW: 0.84, yBot: 0.13, yTop: 0.46, exp: 2.9 },
      { z: halfSpanZ * 0.42, halfW: 0.94, yBot: 0.13, yTop: 0.68, exp: 2.8 },
      { z: 0.18, halfW: 0.93, yBot: 0.13, yTop: 0.78, exp: 2.8 },
      { z: -0.58, halfW: 0.96, yBot: 0.14, yTop: 0.76, exp: 2.7 },
      { z: -halfSpanZ * 0.85, halfW: 0.98, yBot: 0.16, yTop: 0.72, exp: 2.9 },
      { z: zTail, halfW: 0.88, yBot: 0.22, yTop: 0.64, exp: 3.1 },
    ];
  }

  if (eraId === 'mclaren') {
    // McLaren 750S: razor low nose, pinched wasp-waist doors, tapering rear deck
    return [
      { z: zNose + 0.06, halfW: 0.36, yBot: 0.13, yTop: 0.23, exp: 2.7 },
      { z: zNose - 0.44, halfW: 0.86, yBot: 0.12, yTop: 0.44, exp: 2.9 },
      { z: halfSpanZ * 0.35, halfW: 0.92, yBot: 0.12, yTop: 0.62, exp: 2.8 },
      { z: 0.05, halfW: 0.86, yBot: 0.12, yTop: 0.66, exp: 2.6 },
      { z: -0.68, halfW: 0.93, yBot: 0.14, yTop: 0.67, exp: 2.8 },
      { z: -halfSpanZ * 0.9, halfW: 0.91, yBot: 0.17, yTop: 0.64, exp: 3.0 },
      { z: zTail, halfW: 0.82, yBot: 0.23, yTop: 0.56, exp: 3.2 },
    ];
  }

  if (eraId === 'valkyrie') {
    // Aston Martin Valkyrie: extreme sculpted Le Mans waist & flaring fenders over Venturi floor
    return [
      { z: zNose + 0.12, halfW: 0.46, yBot: 0.16, yTop: 0.28, exp: 2.4 },
      { z: zNose - 0.46, halfW: 0.94, yBot: 0.22, yTop: 0.52, exp: 2.4 },
      { z: halfSpanZ * 0.32, halfW: 0.92, yBot: 0.2, yTop: 0.58, exp: 2.2 },
      { z: 0.0, halfW: 0.72, yBot: 0.16, yTop: 0.62, exp: 2.1 },
      { z: -0.78, halfW: 0.94, yBot: 0.2, yTop: 0.64, exp: 2.4 },
      { z: -halfSpanZ * 0.95, halfW: 0.95, yBot: 0.22, yTop: 0.58, exp: 2.6 },
      { z: zTail - 0.06, halfW: 0.82, yBot: 0.28, yTop: 0.49, exp: 2.8 },
    ];
  }

  if (eraId === 'lmdh') {
    // LC-LMDh Endurance Hypercar: flared wheel arches, low Le Mans nose, sculpted sidepod undercut
    return [
      { z: zNose + 0.1, halfW: 0.56, yBot: 0.11, yTop: 0.25, exp: 2.6 },
      { z: zNose - 0.45, halfW: 0.97, yBot: 0.12, yTop: 0.54, exp: 2.5 },
      { z: halfSpanZ * 0.36, halfW: 0.95, yBot: 0.12, yTop: 0.57, exp: 2.4 },
      { z: 0.0, halfW: 0.84, yBot: 0.11, yTop: 0.60, exp: 2.3 },
      { z: -0.78, halfW: 0.96, yBot: 0.13, yTop: 0.63, exp: 2.5 },
      { z: -halfSpanZ * 0.95, halfW: 0.98, yBot: 0.16, yTop: 0.58, exp: 2.7 },
      { z: zTail - 0.05, halfW: 0.88, yBot: 0.22, yTop: 0.48, exp: 3.0 },
    ];
  }

  if (eraId === 'gt3-evo') {
    // GT3 Evo Widebody: broad front-mid nose, muscular widebody fenders, tall GT deck
    return [
      { z: zNose + 0.04, halfW: 0.52, yBot: 0.11, yTop: 0.26, exp: 3.2 },
      { z: zNose - 0.38, halfW: 0.94, yBot: 0.12, yTop: 0.50, exp: 3.1 },
      { z: halfSpanZ * 0.4, halfW: 0.98, yBot: 0.12, yTop: 0.68, exp: 3.0 },
      { z: 0.12, halfW: 0.97, yBot: 0.12, yTop: 0.74, exp: 3.0 },
      { z: -0.62, halfW: 0.99, yBot: 0.14, yTop: 0.74, exp: 3.0 },
      { z: -halfSpanZ * 0.9, halfW: 0.98, yBot: 0.17, yTop: 0.70, exp: 3.1 },
      { z: zTail, halfW: 0.92, yBot: 0.22, yTop: 0.62, exp: 3.3 },
    ];
  }

  if (eraId === 'fwd-touring') {
    // Corsa 1.6 FWD Touring Hatch: compact club proportions & upright hatchback tail
    return [
      { z: zNose - 0.06, halfW: 0.58, yBot: 0.15, yTop: 0.34, exp: 3.4 },
      { z: zNose - 0.42, halfW: 0.82, yBot: 0.14, yTop: 0.60, exp: 3.3 },
      { z: halfSpanZ * 0.35, halfW: 0.85, yBot: 0.14, yTop: 0.74, exp: 3.2 },
      { z: 0.05, halfW: 0.85, yBot: 0.14, yTop: 0.78, exp: 3.2 },
      { z: -0.65, halfW: 0.85, yBot: 0.15, yTop: 0.78, exp: 3.2 },
      { z: -halfSpanZ * 0.95, halfW: 0.82, yBot: 0.18, yTop: 0.74, exp: 3.3 },
      { z: zTail + 0.12, halfW: 0.76, yBot: 0.24, yTop: 0.68, exp: 3.5 },
    ];
  }

  // Ferrari SF90 XX Stradale: wide aggressive wedge nose & muscular rear deck
  return [
    { z: zNose + 0.05, halfW: 0.44, yBot: 0.12, yTop: 0.24, exp: 3.1 },
    { z: zNose - 0.42, halfW: 0.92, yBot: 0.12, yTop: 0.46, exp: 3.1 },
    { z: halfSpanZ * 0.38, halfW: 0.96, yBot: 0.12, yTop: 0.64, exp: 3.0 },
    { z: 0.12, halfW: 0.95, yBot: 0.12, yTop: 0.68, exp: 2.9 },
    { z: -0.68, halfW: 0.98, yBot: 0.14, yTop: 0.7, exp: 3.0 },
    { z: -halfSpanZ * 0.92, halfW: 0.97, yBot: 0.17, yTop: 0.68, exp: 3.2 },
    { z: zTail, halfW: 0.91, yBot: 0.22, yTop: 0.61, exp: 3.4 },
  ];
}

function getCabinStations(eraId: CarEraId): LoftStation[] {
  if (eraId === 'porsche') {
    return [
      { z: 0.62, halfW: 0.56, yBot: 0.64, yTop: 0.78, exp: 2.5 },
      { z: 0.24, halfW: 0.61, yBot: 0.68, yTop: 1.07, exp: 2.4 },
      { z: -0.34, halfW: 0.58, yBot: 0.68, yTop: 1.11, exp: 2.4 },
      { z: -0.96, halfW: 0.52, yBot: 0.64, yTop: 0.89, exp: 2.5 },
      { z: -1.48, halfW: 0.44, yBot: 0.6, yTop: 0.72, exp: 2.6 },
    ];
  }

  if (eraId === 'lmdh') {
    // Low-profile endurance prototype teardrop canopy with tight aero shoulders
    return [
      { z: 0.84, halfW: 0.40, yBot: 0.52, yTop: 0.70, exp: 2.2 },
      { z: 0.34, halfW: 0.47, yBot: 0.54, yTop: 0.97, exp: 2.1 },
      { z: -0.34, halfW: 0.44, yBot: 0.54, yTop: 0.99, exp: 2.1 },
      { z: -1.04, halfW: 0.32, yBot: 0.52, yTop: 0.76, exp: 2.2 },
      { z: -1.62, halfW: 0.18, yBot: 0.48, yTop: 0.58, exp: 2.3 },
    ];
  }

  if (eraId === 'gt3-evo') {
    return [
      { z: 0.68, halfW: 0.58, yBot: 0.66, yTop: 0.84, exp: 2.6 },
      { z: 0.22, halfW: 0.63, yBot: 0.68, yTop: 1.16, exp: 2.5 },
      { z: -0.38, halfW: 0.60, yBot: 0.68, yTop: 1.18, exp: 2.5 },
      { z: -0.96, halfW: 0.52, yBot: 0.64, yTop: 0.92, exp: 2.6 },
      { z: -1.42, halfW: 0.40, yBot: 0.60, yTop: 0.74, exp: 2.7 },
    ];
  }

  if (eraId === 'fwd-touring') {
    return [
      { z: 0.72, halfW: 0.60, yBot: 0.72, yTop: 0.90, exp: 3.0 },
      { z: 0.28, halfW: 0.65, yBot: 0.74, yTop: 1.28, exp: 2.9 },
      { z: -0.52, halfW: 0.64, yBot: 0.74, yTop: 1.28, exp: 2.9 },
      { z: -1.24, halfW: 0.59, yBot: 0.70, yTop: 1.18, exp: 3.0 },
      { z: -1.56, halfW: 0.54, yBot: 0.66, yTop: 0.90, exp: 3.1 },
    ];
  }

  if (eraId === 'valkyrie') {
    // Narrow fighter-jet teardrop canopy
    return [
      { z: 0.74, halfW: 0.42, yBot: 0.54, yTop: 0.72, exp: 2.2 },
      { z: 0.28, halfW: 0.48, yBot: 0.56, yTop: 0.97, exp: 2.1 },
      { z: -0.34, halfW: 0.44, yBot: 0.56, yTop: 0.99, exp: 2.1 },
      { z: -0.98, halfW: 0.34, yBot: 0.54, yTop: 0.78, exp: 2.2 },
      { z: -1.52, halfW: 0.22, yBot: 0.5, yTop: 0.62, exp: 2.2 },
    ];
  }

  // Ferrari SF90 XX / McLaren 750S forward-cab mid-engine silhouette
  return [
    { z: 0.78, halfW: 0.55, yBot: 0.6, yTop: 0.76, exp: 2.5 },
    { z: 0.34, halfW: 0.6, yBot: 0.62, yTop: 1.04, exp: 2.4 },
    { z: -0.22, halfW: 0.57, yBot: 0.62, yTop: 1.06, exp: 2.4 },
    { z: -0.86, halfW: 0.48, yBot: 0.58, yTop: 0.82, exp: 2.6 },
    { z: -1.38, halfW: 0.36, yBot: 0.56, yTop: 0.66, exp: 2.6 },
  ];
}

export function createSupercarRig(
  initialLivery: LiveryOption,
  textures: ProceduralTexturePack,
  isGhost = false,
  eraId: CarEraId = 'ferrari',
  _carNumber = '90',
  isLightweightAi = false,
  designVariant = 0
): F1CarRig {
  const spec = getCarEraSpec(eraId);
  const profile = getDeviceProfile();
  const useFastShaders = isGhost || isLightweightAi || profile.isMobileOrTablet;
  const allowCastShadow = !isGhost && (!profile.isMobilePhone || !isLightweightAi);

  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];
  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geometries.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    materials.push(m);
    return m;
  };

  const group = new THREE.Group();
  group.name = CAR_ASSET_CONTRACT.rootGroup;

  const bodyTiltGroup = new THREE.Group();
  bodyTiltGroup.name = CAR_ASSET_CONTRACT.bodyTiltGroup;
  group.add(bodyTiltGroup);

  const halfWheelbase = spec.wheelbase * 0.5;
  const frontAxleZ = halfWheelbase;
  const rearAxleZ = -halfWheelbase;

  // Ground contact shadow
  if (!isGhost) {
    const shadowGeo = trackGeo(new THREE.PlaneGeometry(2.35, spec.wheelbase + 2.0));
    shadowGeo.rotateX(-Math.PI / 2);
    const shadowMat = trackMat(
      new THREE.MeshBasicMaterial({
        map: textures.contactShadowMap,
        transparent: true,
        opacity: 0.78,
        depthWrite: false,
      })
    );
    const shadowMesh = new THREE.Mesh(shadowGeo, shadowMat);
    shadowMesh.position.set(0, 0.018, 0);
    group.add(shadowMesh);
  }

  // Paint & surface materials
  const paintMat = trackMat(
    isGhost
      ? new THREE.MeshStandardMaterial({
          color: initialLivery.primary,
          transparent: true,
          opacity: 0.34,
          depthWrite: false,
          roughness: 0.3,
        })
      : useFastShaders
        ? new THREE.MeshStandardMaterial({
            color: initialLivery.primary,
            roughness: 0.16,
            metalness: 0.34,
          })
        : new THREE.MeshPhysicalMaterial({
            color: initialLivery.primary,
            roughness: 0.12,
            metalness: 0.36,
            clearcoat: 1.0,
            clearcoatRoughness: 0.05,
            envMapIntensity: 1.38,
          })
  );

  const accentMat = trackMat(
    isGhost
      ? paintMat
      : new THREE.MeshStandardMaterial({
          color: initialLivery.accent,
          roughness: 0.25,
          metalness: 0.42,
        })
  );

  const carbonMat = trackMat(
    isGhost
      ? paintMat
      : new THREE.MeshStandardMaterial({
          color: 0x161920,
          map: textures.carbonMap,
          roughness: 0.42,
          metalness: 0.24,
        })
  );

  const glassMat = trackMat(
    isGhost
      ? paintMat
      : useFastShaders
        ? new THREE.MeshStandardMaterial({
            color: 0x0b1220,
            roughness: 0.08,
            metalness: 0.88,
          })
        : new THREE.MeshPhysicalMaterial({
            color: 0x0b1220,
            roughness: 0.05,
            metalness: 0.18,
            clearcoat: 1.0,
            clearcoatRoughness: 0.03,
            envMapIntensity: 1.5,
          })
  );

  const alloyMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: designVariant % 2 === 1 ? 0xb49456 : 0xcbd5e1,
      roughness: 0.24,
      metalness: 0.88,
    })
  );

  const caliperMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: eraId === 'porsche' ? 0xeab308 : eraId === 'mclaren' ? 0xf97316 : 0xef4444,
      roughness: 0.28,
      metalness: 0.35,
    })
  );

  const exhaustMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x9ca3af,
      roughness: 0.25,
      metalness: 0.92,
      emissive: 0x3b1808,
      emissiveIntensity: 0.25,
    })
  );

  const headlightMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xf8fafc,
      emissive: 0xe0f2fe,
      emissiveIntensity: 1.1,
      roughness: 0.1,
    })
  );

  const ersLightMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x7f1d1d,
      emissive: 0xff1b1b,
      emissiveIntensity: 0.65,
      roughness: 0.18,
    })
  );

  const compoundMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xef4444,
      roughness: 0.45,
      metalness: 0.1,
    })
  );

  const tireMat = trackMat(
    isGhost
      ? paintMat
      : new THREE.MeshStandardMaterial({
          color: 0x16181c,
          roughness: 0.72,
          metalness: 0.04,
        })
  );

  const brakeDiscMats: THREE.MeshStandardMaterial[] = [
    trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x475569,
        roughness: 0.46,
        metalness: 0.75,
        emissive: 0xff4500,
        emissiveIntensity: 0,
      })
    ),
    trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x475569,
        roughness: 0.46,
        metalness: 0.75,
        emissive: 0xff4500,
        emissiveIntensity: 0,
      })
    ),
  ];

  // 1. Main Sculpted Monocoque Body Shell & Underbody Floor ('chassis')
  const chassisGroup = new THREE.Group();
  const bodyGeo = trackGeo(buildLoftedHullGeometry(getBodyStations(eraId, halfWheelbase), isLightweightAi ? 14 : 26));
  const bodyMesh = new THREE.Mesh(bodyGeo, paintMat);
  bodyMesh.castShadow = allowCastShadow;
  bodyMesh.receiveShadow = false;
  chassisGroup.add(bodyMesh);

  // Underfloor & Venturi side skirts
  const floorGeo = trackGeo(new THREE.BoxGeometry(1.78, 0.045, spec.wheelbase + 0.95));
  const floorMesh = new THREE.Mesh(floorGeo, carbonMat);
  floorMesh.position.set(0, 0.105, 0);
  chassisGroup.add(floorMesh);

  // Sculpted glasshouse canopy
  const cabinGeo = trackGeo(buildLoftedHullGeometry(getCabinStations(eraId), isLightweightAi ? 12 : 22));
  const cabinMesh = new THREE.Mesh(cabinGeo, glassMat);
  cabinMesh.castShadow = allowCastShadow;
  chassisGroup.add(cabinMesh);

  // Center racing hood/roof accent stripe for Ferrari / Porsche / McLaren / Valkyrie
  if (!isGhost) {
    const stripeGeo = trackGeo(new THREE.BoxGeometry(0.24, 0.025, 1.35));
    const stripe = new THREE.Mesh(stripeGeo, accentMat);
    stripe.position.set(0, 0.48, frontAxleZ - 0.15);
    stripe.rotation.x = 0.22;
    chassisGroup.add(stripe);
  }

  // Side aero mirrors
  if (!isGhost) {
    for (const s of [-1, 1]) {
      const stalk = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.18, 0.02, 0.05)), carbonMat);
      stalk.position.set(s * 0.88, 0.67, 0.44);
      stalk.rotation.z = s * 0.28;
      const cap = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.14, 0.075, 0.14)), paintMat);
      cap.position.set(s * 0.97, 0.71, 0.42);
      chassisGroup.add(stalk, cap);
    }
  }

  // Side intake grilles / sculpting
  for (const s of [-1, 1]) {
    const intake = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.08, 0.26, eraId === 'valkyrie' ? 1.15 : 0.72)),
      carbonMat
    );
    intake.position.set(s * 0.88, 0.39, -0.35);
    chassisGroup.add(intake);
  }

  // Valkyrie dorsal shark fin + roof scoop
  if (spec.hasSharkFin) {
    const finGeo = trackGeo(new THREE.BoxGeometry(0.032, 0.26, 0.92));
    const fin = new THREE.Mesh(finGeo, carbonMat);
    fin.position.set(0, 0.84, -0.98);
    chassisGroup.add(fin);
  }

  // Front Headlights (distinct per model)
  if (!isGhost) {
    if (eraId === 'porsche') {
      for (const s of [-1, 1]) {
        const pod = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.11, 0.12, 0.08, 16)), headlightMat);
        pod.rotation.x = Math.PI * 0.34;
        pod.position.set(s * 0.64, 0.41, frontAxleZ + 0.22);
        chassisGroup.add(pod);
      }
    } else {
      for (const s of [-1, 1]) {
        const blade = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.32, 0.045, 0.16)), headlightMat);
        blade.position.set(s * 0.64, 0.36, frontAxleZ + 0.34);
        blade.rotation.y = s * -0.28;
        blade.rotation.x = 0.22;
        chassisGroup.add(blade);
      }
    }

    // Rear Taillights (Porsche/LMDh full-width light bar vs twin aggressive LED blades)
    if (eraId === 'porsche' || eraId === 'lmdh') {
      const bar = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.62, 0.042, 0.05)), ersLightMat);
      bar.position.set(0, eraId === 'lmdh' ? 0.44 : 0.53, rearAxleZ - 0.62);
      chassisGroup.add(bar);
    } else {
      for (const s of [-1, 1]) {
        const tail = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.42, 0.055, 0.06)), ersLightMat);
        tail.position.set(s * 0.56, eraId === 'fwd-touring' ? 0.62 : 0.5, rearAxleZ - 0.6);
        chassisGroup.add(tail);
      }
    }
  }
  tagGaragePart(chassisGroup, 'chassis');
  bodyTiltGroup.add(chassisGroup);

  // 2. Front Aero Splitter, Canards & Active Flaps ('frontAero')
  const frontAeroGroup = new THREE.Group();
  const splitterGeo = trackGeo(new THREE.BoxGeometry(1.88, 0.036, 0.44));
  const splitter = new THREE.Mesh(splitterGeo, carbonMat);
  splitter.position.set(0, 0.11, frontAxleZ + 0.56);
  frontAeroGroup.add(splitter);

  const lip = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.72, 0.024, 0.12)), accentMat);
  lip.position.set(0, 0.125, frontAxleZ + 0.76);
  frontAeroGroup.add(lip);

  for (const s of [-1, 1]) {
    const fEndplate = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.035, 0.16, 0.34)), carbonMat);
    fEndplate.position.set(s * 0.94, 0.17, frontAxleZ + 0.52);
    frontAeroGroup.add(fEndplate);

    const canard = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.16, 0.02, 0.22)), carbonMat);
    canard.position.set(s * 0.9, 0.29, frontAxleZ + 0.36);
    canard.rotation.z = s * -0.18;
    canard.rotation.x = 0.24;
    frontAeroGroup.add(canard);
  }
  tagGaragePart(frontAeroGroup, 'frontAero');
  bodyTiltGroup.add(frontAeroGroup);

  // 3. Rear Wing, Swan-Neck Stanchions, Diffuser & Active DRS/Airbrake ('rearWing')
  const rearWingGroup = new THREE.Group();
  const rwWidth =
    eraId === 'lmdh'
      ? 1.92
      : eraId === 'porsche' || eraId === 'gt3-evo'
        ? 1.82
        : eraId === 'valkyrie'
          ? 1.78
          : eraId === 'ferrari'
            ? 1.66
            : eraId === 'fwd-touring'
              ? 1.38
              : 1.54;
  const rwY =
    eraId === 'fwd-touring'
      ? 1.18
      : eraId === 'porsche' || eraId === 'gt3-evo'
        ? 1.09
        : eraId === 'lmdh'
          ? 1.02
          : eraId === 'valkyrie'
            ? 0.96
            : eraId === 'ferrari'
              ? 0.88
              : 0.72;
  const rwZ = rearAxleZ - 0.54;

  // Rear diffuser tunnels
  const diffBase = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.52, 0.12, 0.32)), carbonMat);
  diffBase.position.set(0, 0.18, rearAxleZ - 0.54);
  rearWingGroup.add(diffBase);
  for (let i = -2; i <= 2; i++) {
    const strake = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.026, 0.14, 0.36)), carbonMat);
    strake.position.set(i * 0.26, 0.17, rearAxleZ - 0.56);
    rearWingGroup.add(strake);
  }

  // Wing stanchions (top-mounted swan-neck on Porsche GT3 RS, dual carbon pylons on others)
  for (const s of [-1, 1]) {
    const pylon = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.032, rwY - 0.54, 0.24)),
      carbonMat
    );
    pylon.position.set(s * (eraId === 'porsche' ? 0.44 : 0.48), (rwY + 0.58) * 0.5, rwZ + 0.08);
    rearWingGroup.add(pylon);

    const rwEnd = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.03, 0.24, 0.42)),
      eraId === 'ferrari' || eraId === 'porsche' ? carbonMat : paintMat
    );
    rwEnd.position.set(s * (rwWidth * 0.5), rwY, rwZ);
    rearWingGroup.add(rwEnd);
  }

  const rwMain = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(rwWidth, 0.042, 0.28)), carbonMat);
  rwMain.position.set(0, rwY - 0.02, rwZ + 0.04);
  rwMain.rotation.x = -0.08;
  rwMain.castShadow = allowCastShadow;
  rearWingGroup.add(rwMain);

  const rwDrsPivot = new THREE.Group();
  rwDrsPivot.name = CAR_ASSET_CONTRACT.drsFlap;
  rwDrsPivot.position.set(0, rwY + 0.04, rwZ - 0.06);
  const rwDrsFlap = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(rwWidth - 0.04, 0.032, 0.18)),
    eraId === 'mclaren' || eraId === 'ferrari' ? paintMat : accentMat
  );
  rwDrsFlap.position.set(0, 0, -0.04);
  rwDrsFlap.rotation.x = -0.24;
  rwDrsPivot.add(rwDrsFlap);
  rearWingGroup.add(rwDrsPivot);

  tagGaragePart(rearWingGroup, 'rearWing');
  bodyTiltGroup.add(rearWingGroup);

  // 4. Engine Decklid & Exhaust Tailpipes ('powertrain')
  const powertrainGroup = new THREE.Group();
  const louverMesh = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.76, 0.06, 0.88)),
    carbonMat
  );
  louverMesh.position.set(0, 0.67, -1.02);
  louverMesh.rotation.x = 0.06;
  powertrainGroup.add(louverMesh);

  if (eraId === 'mclaren') {
    const ex = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.065, 0.07, 0.18, 16)), exhaustMat);
    ex.rotation.x = Math.PI / 2;
    ex.position.set(0, 0.56, rearAxleZ - 0.58);
    powertrainGroup.add(ex);
  } else {
    for (const s of [-1, 1]) {
      const ex = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.048, 0.052, 0.18, 14)), exhaustMat);
      ex.rotation.x = Math.PI / 2;
      ex.position.set(s * 0.16, eraId === 'ferrari' ? 0.5 : 0.34, rearAxleZ - 0.61);
      powertrainGroup.add(ex);
    }
  }
  tagGaragePart(powertrainGroup, 'powertrain');
  bodyTiltGroup.add(powertrainGroup);

  // 5. Four Wheels, Suspension Uprights & Drilled Carbon-Ceramic Brakes
  const steeringWheelGroup = new THREE.Group();
  steeringWheelGroup.position.set(0.32, 0.64, 0.28);
  bodyTiltGroup.add(steeringWheelGroup);

  const frontLeftSteer = new THREE.Group();
  frontLeftSteer.name = CAR_ASSET_CONTRACT.wheels.FL.steerPivot!;
  frontLeftSteer.position.set(spec.trackWidth, spec.wheelRadiusFront, frontAxleZ);

  const frontRightSteer = new THREE.Group();
  frontRightSteer.name = CAR_ASSET_CONTRACT.wheels.FR.steerPivot!;
  frontRightSteer.position.set(-spec.trackWidth, spec.wheelRadiusFront, frontAxleZ);

  const wheelMeshes: THREE.Mesh[] = [];
  const wheelSpinGroups: THREE.Group[] = [];

  const buildCorner = (
    parent: THREE.Group,
    radius: number,
    width: number,
    isFront: boolean,
    sideSign: 1 | -1
  ) => {
    // Suspension hub & wishbone links ('suspension')
    const suspArm = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.28, 0.03, 0.07)), carbonMat);
    suspArm.position.set(-sideSign * 0.18, 0.03, 0);
    tagGaragePart(suspArm, 'suspension');
    parent.add(suspArm);

    // Non-spinning rotor + caliper ('brakes')
    const brakeMat = isFront ? brakeDiscMats[0] : brakeDiscMats[1];
    const disc = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(radius * 0.56, radius * 0.56, 0.032, 20)),
      brakeMat
    );
    disc.rotation.z = Math.PI / 2;
    disc.position.set(-sideSign * 0.04, 0, 0);
    tagGaragePart(disc, 'brakes');
    parent.add(disc);

    if (!isGhost) {
      const cal = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.06, 0.14, 0.09)), caliperMat);
      cal.position.set(-sideSign * 0.04, 0.04, -radius * 0.36);
      tagGaragePart(cal, 'brakes');
      parent.add(cal);
    }

    // Spinning Tire & Multi-Spoke Rim ('tires')
    const spinGroup = new THREE.Group();
    const tireGeo = trackGeo(new THREE.CylinderGeometry(radius, radius, width, 24));
    tireGeo.rotateZ(Math.PI / 2);
    const tireMesh = new THREE.Mesh(tireGeo, tireMat);
    tireMesh.castShadow = allowCastShadow;
    tagGaragePart(tireMesh, 'tires');
    spinGroup.add(tireMesh);
    wheelMeshes.push(tireMesh);

    if (!isGhost) {
      const rim = new THREE.Mesh(
        trackGeo(new THREE.CylinderGeometry(radius * 0.68, radius * 0.68, width + 0.008, 18)),
        alloyMat
      );
      rim.rotation.z = Math.PI / 2;
      tagGaragePart(rim, 'tires');
      spinGroup.add(rim);

      for (let sp = 0; sp < 5; sp++) {
        const spoke = new THREE.Mesh(
          trackGeo(new THREE.BoxGeometry(width + 0.016, radius * 1.18, 0.03)),
          alloyMat
        );
        spoke.rotation.x = (sp * Math.PI) / 5;
        tagGaragePart(spoke, 'tires');
        spinGroup.add(spoke);
      }

      const ring = new THREE.Mesh(
        trackGeo(new THREE.TorusGeometry(radius * 0.84, 0.011, 6, 22)),
        compoundMat
      );
      ring.rotation.y = Math.PI / 2;
      ring.position.x = sideSign * (width * 0.5 + 0.004);
      tagGaragePart(ring, 'tires');
      spinGroup.add(ring);
    }

    parent.add(spinGroup);
    wheelSpinGroups.push(spinGroup);
  };

  buildCorner(frontLeftSteer, spec.wheelRadiusFront, spec.wheelWidthFront, true, 1);
  buildCorner(frontRightSteer, spec.wheelRadiusFront, spec.wheelWidthFront, true, -1);

  const rearLeftGroup = new THREE.Group();
  rearLeftGroup.position.set(spec.trackWidth + 0.02, spec.wheelRadiusRear, rearAxleZ);
  buildCorner(rearLeftGroup, spec.wheelRadiusRear, spec.wheelWidthRear, false, 1);

  const rearRightGroup = new THREE.Group();
  rearRightGroup.position.set(-(spec.trackWidth + 0.02), spec.wheelRadiusRear, rearAxleZ);
  buildCorner(rearRightGroup, spec.wheelRadiusRear, spec.wheelWidthRear, false, -1);

  group.add(frontLeftSteer, frontRightSteer, rearLeftGroup, rearRightGroup);

  const setLivery = (livery: LiveryOption) => {
    paintMat.color.set(livery.primary);
    if (!isGhost) {
      accentMat.color.set(livery.accent);
    }
  };

  const setTireCompound = (compound: TireCompound) => {
    compoundMat.color.setHex(
      compound === 'Soft' ? 0xef4444 : compound === 'Medium' ? 0xfacc15 : 0xf8fafc
    );
  };

  const cockpitEyeOffset =
    eraId === 'lmdh'
      ? { x: 0.24, y: 0.84, z: 0.02 }
      : eraId === 'valkyrie'
        ? { x: 0.0, y: 0.84, z: 0.04 }
        : eraId === 'fwd-touring'
          ? { x: 0.34, y: 1.04, z: -0.04 }
          : { x: 0.32, y: 0.88, z: -0.02 };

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
    setCockpitViewActive: (active: boolean) => {
      cabinMesh.visible = !active;
    },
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
      _wheelLoadsN?: readonly number[],
      _wheelBumpOffsetsM?: readonly number[],
      rideHeightDeltaM = 0,
      _lateralSlipNorm?: number | readonly number[],
      dt = 1 / 60
    ) => {
      const safeDt = Math.max(0.001, Math.min(dt, 0.05));
      const bodyAlpha = 1 - Math.exp(-16 * safeDt);
      const aeroAlpha = 1 - Math.exp(-15 * safeDt);
      const brakeAlpha = 1 - Math.exp(-12 * safeDt);
      const ackFactor = 0.12;
      frontLeftSteer.rotation.y = steerAngle * (steerAngle > 0 ? 1 + ackFactor : 1 - ackFactor * 0.65);
      frontRightSteer.rotation.y = steerAngle * (steerAngle < 0 ? 1 + ackFactor : 1 - ackFactor * 0.65);
      for (let i = 0; i < wheelSpinGroups.length; i++) {
        wheelSpinGroups[i].rotation.x = wheelSpinAngle;
      }

      bodyTiltGroup.position.y = THREE.MathUtils.lerp(
        bodyTiltGroup.position.y,
        THREE.MathUtils.clamp(rideHeightDeltaM, -0.02, 0.015),
        bodyAlpha
      );
      bodyTiltGroup.rotation.x = THREE.MathUtils.lerp(bodyTiltGroup.rotation.x, pitch, bodyAlpha);
      bodyTiltGroup.rotation.z = THREE.MathUtils.lerp(bodyTiltGroup.rotation.z, roll, bodyAlpha);

      // Active hydraulic DRS / airbrake wing actuation
      const flapTargetRot = braking ? 0.34 : drsOpen ? -0.38 : 0;
      rwDrsPivot.rotation.x = THREE.MathUtils.lerp(rwDrsPivot.rotation.x, flapTargetRot, aeroAlpha);

      headlightMat.emissiveIntensity = nightFactor > 0.25 ? 2.6 : 0.85;
      ersLightMat.emissiveIntensity = braking ? 3.8 : rainBlink ? 2.8 : 0.55 + nightFactor * 1.9;

      for (let i = 0; i < brakeDiscMats.length; i++) {
        const tempForAxle = Array.isArray(brakeTempC)
          ? i === 0
            ? (brakeTempC[0] + (brakeTempC[1] ?? brakeTempC[0])) * 0.5
            : ((brakeTempC[2] ?? brakeTempC[0]) + (brakeTempC[3] ?? brakeTempC[0])) * 0.5
          : (brakeTempC as number | undefined) ?? (braking ? 760 : 250);
        const glow = computeBrakeGlowIntensity(tempForAxle, braking) * (1 + nightFactor * 0.35);
        brakeDiscMats[i].emissiveIntensity = THREE.MathUtils.lerp(
          brakeDiscMats[i].emissiveIntensity,
          glow,
          brakeAlpha
        );
        const heatT = THREE.MathUtils.clamp((tempForAxle - 300) / 720, 0, 1);
        brakeDiscMats[i].emissive.setRGB(
          THREE.MathUtils.lerp(0.54, 1.0, Math.min(1, heatT * 1.4)),
          THREE.MathUtils.lerp(0.06, 0.78, Math.pow(heatT, 1.5)),
          THREE.MathUtils.lerp(0.06, 0.16, Math.pow(heatT, 2.2))
        );
      }
    },
    updateCockpitDisplay: () => {
      // Closed-cockpit supercars render dash telemetry cleanly in the HUD
    },
    dispose: () => {
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
    },
  };
}

export function createVehicleRig(
  eraId: CarEraId,
  livery: LiveryOption,
  textures: ProceduralTexturePack,
  isGhost = false,
  carNumber = '26',
  isLightweightAi = false,
  designVariant = 0
): F1CarRig {
  const spec = getCarEraSpec(eraId);
  if (spec.bodyStyle === 'f1' || eraId === '2026' || eraId === 'f1-2007') {
    return createF1Car(livery, textures, isGhost, eraId, carNumber, isLightweightAi, designVariant);
  }
  return createSupercarRig(livery, textures, isGhost, eraId, carNumber, isLightweightAi, designVariant);
}
