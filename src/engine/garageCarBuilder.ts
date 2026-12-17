import * as THREE from 'three';
import { getCarEraSpec } from '../data/cars';
import { GARAGE_PARTS } from '../persistence/garageStore';
import {
  CarEraId,
  GarageCarCondition,
  GaragePartId,
  LiveryOption,
} from '../types/racing';
import { F1CarRig } from './f1CarBuilder';
import { createGlbF1CarRig, hasGlbAssetForEra } from './glbCarRig';
import { ProceduralTexturePack } from './proceduralTextures';
import { createVehicleRig } from './supercarBuilder';

export interface GarageStudioStyling {
  rimColorHex: number;
  rimMetalness: number;
  rimRoughness: number;
  caliperColorHex: number;
  stanceDropM: number;
}

export interface GarageCarHandle {
  root: THREE.Group;
  getPartLocalCenter: (partId: GaragePartId) => THREE.Vector3;
  resolvePartFromObject: (obj: THREE.Object3D | null) => GaragePartId | null;
  setLivery: (livery: LiveryOption) => void;
  setStudioStyling: (styling: GarageStudioStyling) => void;
  updateVisualState: (params: {
    t: number;
    dt?: number;
    condition: GarageCarCondition;
    selectedPart: GaragePartId | null;
    hoveredPart: GaragePartId | null;
    exploded: boolean;
  }) => THREE.Mesh[];
  upgradeGlbModel?: (maxAnisotropy: number, isDisposed: () => boolean) => Promise<boolean>;
  dispose: () => void;
}

interface MeshEntry {
  mesh: THREE.Mesh;
  partId: GaragePartId;
  isRimMat: boolean[];
  isCaliperMat: boolean[];
  basePos: THREE.Vector3;
  explodeDirLocal: THREE.Vector3;
  damageOffsetLocal: THREE.Vector3;
  clonedMats: THREE.MeshStandardMaterial[];
  origColors: THREE.Color[];
  origEmissives: THREE.Color[];
  origEmissiveInts: number[];
  origRoughnesses: number[];
  origMetalnesses: number[];
}

const _box = new THREE.Box3();
const _center = new THREE.Vector3();
const _invQuat = new THREE.Quaternion();
const _tmpVec = new THREE.Vector3();

function isRimMaterialName(matName: string, meshName: string): boolean {
  const mn = matName.toLowerCase();
  const on = meshName.toLowerCase();
  if (
    mn.includes('tire') ||
    mn.includes('tyre') ||
    mn.includes('rubber') ||
    mn.includes('disc') ||
    mn.includes('rotor') ||
    mn.includes('brake')
  ) {
    return false;
  }
  return (
    mn.includes('rim') ||
    mn.includes('hubcap') ||
    mn.includes('wheel_screw') ||
    mn === 'aluminum' ||
    mn === 'gold' ||
    on.includes('rim') ||
    on.includes('alloy') ||
    on.includes('spoke') ||
    on.includes('hubcap')
  );
}

function isCaliperMaterialName(matName: string, meshName: string): boolean {
  const mn = matName.toLowerCase();
  const on = meshName.toLowerCase();
  return (
    mn.includes('caliper') ||
    mn === 'brake_2' ||
    mn === 'brake_wire' ||
    on.includes('caliper') ||
    on.includes('pad_')
  );
}

function getCarSpaceExplodeVec(partId: GaragePartId, centerInRoot: THREE.Vector3): THREE.Vector3 {
  const sideSign = centerInRoot.x >= 0 ? 1 : -1;
  switch (partId) {
    case 'frontAero':
      return new THREE.Vector3(0, 0.08, 0.72);
    case 'rearWing':
      return new THREE.Vector3(0, 0.42, -0.68);
    case 'tires':
      return new THREE.Vector3(sideSign * 0.78, 0, 0);
    case 'brakes':
      return new THREE.Vector3(sideSign * 0.44, 0, 0);
    case 'suspension':
      return new THREE.Vector3(sideSign * 0.24, 0.28, 0);
    case 'powertrain':
      return new THREE.Vector3(0, 0.56, -0.22);
    case 'chassis':
    default:
      return new THREE.Vector3(0, 0.02, 0);
  }
}

function classifyMeshPart(
  mesh: THREE.Mesh,
  rig: F1CarRig,
  wheelbase: number,
  rootObj: THREE.Object3D
): GaragePartId {
  let cur: THREE.Object3D | null = mesh;
  while (cur && cur !== rootObj) {
    if (cur.userData?.garagePartId) {
      return cur.userData.garagePartId as GaragePartId;
    }
    cur = cur.parent;
  }

  const upperName = (mesh.name + ' ' + (mesh.parent?.name ?? '') + ' ' + (mesh.parent?.parent?.name ?? '')).toUpperCase();
  if (
    upperName.includes('FWING') ||
    upperName.includes('FRONTBUMPER') ||
    upperName.includes('BUMPER_FRONT') ||
    upperName.includes('FRONT_BUMPER') ||
    upperName.includes('FRONT_GRILLE') ||
    upperName.includes('FRONT FINS') ||
    upperName.includes('SPLITTER')
  ) {
    return 'frontAero';
  }
  if (
    upperName.includes('RWING') ||
    upperName.includes('WING_REAR') ||
    upperName.includes('DRS_') ||
    upperName.includes('DIFFUSER') ||
    upperName.includes('SPOILER') ||
    upperName.includes('BACK FINS')
  ) {
    return 'rearWing';
  }
  if (
    upperName.includes('DISC') ||
    upperName.includes('ROTOR') ||
    upperName.includes('CALIPER') ||
    upperName.includes('BRAKE') ||
    upperName.includes('PAD_')
  ) {
    return 'brakes';
  }
  if (upperName.includes('SUS_') || upperName.includes('SUSP')) {
    return 'suspension';
  }

  if (
    rig.wheelMeshes.includes(mesh) ||
    upperName.includes('TYRE') ||
    upperName.includes('TIRE') ||
    upperName.includes('WHEEL') ||
    upperName.includes('RIM') ||
    upperName.includes('RUBBER') ||
    upperName.includes('HUBCAP') ||
    upperName.includes('CAPS_') ||
    upperName.includes('CYLINDER.000') ||
    upperName.includes('CYLINDER.001')
  ) {
    return 'tires';
  }
  if (
    upperName.includes('EXHAUST') ||
    upperName.includes('ENGINE') ||
    upperName.includes('MECANICAL') ||
    upperName.includes('MECHANICS')
  ) {
    return 'powertrain';
  }

  rootObj.updateMatrixWorld(true);
  _box.setFromObject(mesh);
  _box.getCenter(_center);
  rootObj.worldToLocal(_center);

  const halfWb = wheelbase * 0.5;
  const size = _box.getSize(_tmpVec);
  const nearWheelCorner =
    Math.abs(_center.x) > 0.62 &&
    (Math.abs(_center.z - halfWb) < 0.45 || Math.abs(_center.z + halfWb) < 0.45);
  if (nearWheelCorner) {
    const maxDim = Math.max(size.y, size.z);
    if (maxDim < 0.42 || size.x < 0.09) return 'brakes';
    return 'tires';
  }
  if (_center.z > halfWb * 0.72 && _center.y < 0.56) return 'frontAero';
  if (_center.z < -halfWb * 0.72 && _center.y > 0.36) return 'rearWing';
  if (
    _center.z < -halfWb * 0.18 &&
    _center.z > -halfWb * 1.15 &&
    _center.y > 0.24 &&
    _center.y < 0.76 &&
    Math.abs(_center.x) < 0.36
  ) {
    return 'powertrain';
  }
  if (
    Math.abs(_center.x) > 0.28 &&
    Math.abs(_center.x) < 0.75 &&
    (Math.abs(_center.z - halfWb) < 0.44 || Math.abs(_center.z + halfWb) < 0.44) &&
    _center.y > 0.16 &&
    _center.y < 0.52
  ) {
    return 'suspension';
  }

  return 'chassis';
}

function indexRigForGarage(
  rig: F1CarRig,
  eraId: CarEraId,
  rootGroup: THREE.Group
): {
  entries: MeshEntry[];
  partCenters: Record<GaragePartId, THREE.Vector3>;
  extraClonedMats: THREE.Material[];
} {
  const spec = getCarEraSpec(eraId);
  const entries: MeshEntry[] = [];
  const extraClonedMats: THREE.Material[] = [];
  const partBoxes: Record<GaragePartId, THREE.Box3> = {
    frontAero: new THREE.Box3(),
    rearWing: new THREE.Box3(),
    suspension: new THREE.Box3(),
    brakes: new THREE.Box3(),
    tires: new THREE.Box3(),
    powertrain: new THREE.Box3(),
    chassis: new THREE.Box3(),
  };

  rootGroup.updateMatrixWorld(true);
  const carRootWorldQuat = new THREE.Quaternion();
  rootGroup.getWorldQuaternion(carRootWorldQuat);

  rig.group.traverse((obj) => {
    if (!(obj as THREE.Mesh).isMesh || !obj.visible) return;
    const mesh = obj as THREE.Mesh;

    const partId = classifyMeshPart(mesh, rig, spec.wheelbase, rootGroup);
    mesh.userData.garagePartId = partId;

    const clonedMats: THREE.MeshStandardMaterial[] = [];
    const origColors: THREE.Color[] = [];
    const origEmissives: THREE.Color[] = [];
    const origEmissiveInts: number[] = [];
    const origRoughnesses: number[] = [];
    const origMetalnesses: number[] = [];
    const isRimMat: boolean[] = [];
    const isCaliperMat: boolean[] = [];

    const cloneMat = (raw: THREE.Material): THREE.Material => {
      const m = raw.clone();
      extraClonedMats.push(m);
      const std = m as THREE.MeshStandardMaterial;
      if (std && std.isMeshStandardMaterial) {
        clonedMats.push(std);
        origColors.push(std.color.clone());
        origEmissives.push((std.emissive ?? new THREE.Color(0x000000)).clone());
        origEmissiveInts.push(std.emissiveIntensity ?? 0);
        origRoughnesses.push(std.roughness ?? 0.5);
        origMetalnesses.push(std.metalness ?? 0.2);
        isRimMat.push(isRimMaterialName(std.name ?? '', mesh.name ?? ''));
        isCaliperMat.push(isCaliperMaterialName(std.name ?? '', mesh.name ?? ''));
      }
      return m;
    };

    if (Array.isArray(mesh.material)) {
      mesh.material = mesh.material.map(cloneMat);
    } else if (mesh.material) {
      mesh.material = cloneMat(mesh.material);
    }

    _box.setFromObject(mesh);
    partBoxes[partId].union(_box);
    _box.getCenter(_center);
    rootGroup.worldToLocal(_center);

    const carSpaceExplode = getCarSpaceExplodeVec(partId, _center);
    if (mesh.parent) {
      mesh.parent.getWorldQuaternion(_invQuat);
      _invQuat.invert().multiply(carRootWorldQuat);
      carSpaceExplode.applyQuaternion(_invQuat);
    }

    const damageJitter = new THREE.Vector3(
      partId === 'frontAero' ? 0 : 0.014 * (_center.x >= 0 ? 1 : -1),
      partId === 'frontAero' || partId === 'rearWing' ? -0.022 : -0.008,
      0
    );
    if (mesh.parent) {
      damageJitter.applyQuaternion(_invQuat);
    }

    entries.push({
      mesh,
      partId,
      isRimMat,
      isCaliperMat,
      basePos: mesh.position.clone(),
      explodeDirLocal: carSpaceExplode,
      damageOffsetLocal: damageJitter,
      clonedMats,
      origColors,
      origEmissives,
      origEmissiveInts,
      origRoughnesses,
      origMetalnesses,
    });
  });

  const fallbackCenters: Record<GaragePartId, THREE.Vector3> = {
    frontAero: new THREE.Vector3(0, 0.22, spec.wheelbase * 0.62),
    rearWing: new THREE.Vector3(0, 0.88, -spec.wheelbase * 0.58),
    suspension: new THREE.Vector3(spec.trackWidth * 0.55, 0.34, spec.wheelbase * 0.45),
    brakes: new THREE.Vector3(spec.trackWidth * 0.85, 0.34, spec.wheelbase * 0.48),
    tires: new THREE.Vector3(spec.trackWidth * 0.96, 0.34, spec.wheelbase * 0.48),
    powertrain: new THREE.Vector3(0, 0.44, -spec.wheelbase * 0.28),
    chassis: new THREE.Vector3(0, 0.48, 0),
  };

  const partCenters: Record<GaragePartId, THREE.Vector3> = { ...fallbackCenters };
  for (const part of GARAGE_PARTS) {
    const b = partBoxes[part.id];
    if (!b.isEmpty()) {
      const c = new THREE.Vector3();
      b.getCenter(c);
      rootGroup.worldToLocal(c);
      partCenters[part.id] = c;
    }
  }

  return { entries, partCenters, extraClonedMats };
}

export function createGarageCarModel(
  eraId: CarEraId,
  livery: LiveryOption,
  textures: ProceduralTexturePack,
  variantNumber = '26'
): GarageCarHandle {
  const root = new THREE.Group();
  let currentRig: F1CarRig = createVehicleRig(eraId, livery, textures, false, variantNumber);
  if (hasGlbAssetForEra(eraId)) currentRig.group.visible = false;
  root.add(currentRig.group);

  let indexed = indexRigForGarage(currentRig, eraId, root);
  let pickableMeshes: THREE.Mesh[] = indexed.entries.map((e) => e.mesh);
  let explodeProgress = 0;
  let currentStanceDrop = 0;
  let activeStyling: GarageStudioStyling | null = null;

  const applyStylingToEntries = () => {
    if (!activeStyling) return;
    for (const entry of indexed.entries) {
      for (let mIdx = 0; mIdx < entry.clonedMats.length; mIdx++) {
        if (entry.isRimMat[mIdx]) {
          entry.origColors[mIdx].setHex(activeStyling.rimColorHex);
          entry.origMetalnesses[mIdx] = activeStyling.rimMetalness;
          entry.origRoughnesses[mIdx] = activeStyling.rimRoughness;
          entry.clonedMats[mIdx].metalness = activeStyling.rimMetalness;
        } else if (entry.isCaliperMat[mIdx]) {
          entry.origColors[mIdx].setHex(activeStyling.caliperColorHex);
          entry.origMetalnesses[mIdx] = 0.55;
          entry.origRoughnesses[mIdx] = 0.28;
          entry.clonedMats[mIdx].metalness = 0.55;
        }
      }
    }
  };

  const attachNewRig = (nextRig: F1CarRig) => {
    const prevMats = indexed.extraClonedMats;
    const prevRig = currentRig;
    root.remove(prevRig.group);
    currentRig = nextRig;
    root.add(currentRig.group);
    indexed = indexRigForGarage(currentRig, eraId, root);
    applyStylingToEntries();
    pickableMeshes = indexed.entries.map((e) => e.mesh);
    prevMats.forEach((m) => m.dispose());
    prevRig.dispose();
  };

  return {
    root,
    getPartLocalCenter: (partId) => indexed.partCenters[partId].clone(),
    resolvePartFromObject: (obj) => {
      let cur: THREE.Object3D | null = obj;
      while (cur && cur !== root) {
        if (cur.userData?.garagePartId) {
          return cur.userData.garagePartId as GaragePartId;
        }
        cur = cur.parent;
      }
      return null;
    },
    setLivery: (nextLivery) => {
      currentRig.setLivery(nextLivery);
      for (const entry of indexed.entries) {
        for (let mIdx = 0; mIdx < entry.clonedMats.length; mIdx++) {
          if (!entry.isRimMat[mIdx] && !entry.isCaliperMat[mIdx]) {
            entry.origColors[mIdx].copy(entry.clonedMats[mIdx].color);
          }
        }
      }
      applyStylingToEntries();
    },
    setStudioStyling: (styling) => {
      activeStyling = styling;
      applyStylingToEntries();
    },
    updateVisualState: ({ t, dt = 0.016, condition, selectedPart, hoveredPart, exploded }) => {
      const clampedDt = Math.min(dt, 0.05);
      explodeProgress = THREE.MathUtils.damp(explodeProgress, exploded ? 1 : 0, 8.5, clampedDt);
      const targetDrop = activeStyling?.stanceDropM ?? 0;
      currentStanceDrop = THREE.MathUtils.damp(currentStanceDrop, targetDrop, 10, clampedDt);
      currentRig.bodyTiltGroup.position.y = currentStanceDrop;

      const explodeLerp = explodeProgress;

      for (let i = 0; i < indexed.entries.length; i++) {
        const entry = indexed.entries[i];
        const pct = condition[entry.partId] ?? 100;
        const isSel = selectedPart === entry.partId;
        const isHov = hoveredPart === entry.partId && !isSel;
        const damageRatio = THREE.MathUtils.clamp((85 - pct) / 60, 0, 1);

        const dmgScale = pct < 60 ? 1 : 0;
        entry.mesh.position.set(
          entry.basePos.x + entry.explodeDirLocal.x * explodeLerp + entry.damageOffsetLocal.x * dmgScale,
          entry.basePos.y + entry.explodeDirLocal.y * explodeLerp + entry.damageOffsetLocal.y * dmgScale,
          entry.basePos.z + entry.explodeDirLocal.z * explodeLerp + entry.damageOffsetLocal.z * dmgScale
        );

        for (let mIdx = 0; mIdx < entry.clonedMats.length; mIdx++) {
          const mat = entry.clonedMats[mIdx];
          const origCol = entry.origColors[mIdx];
          const origEm = entry.origEmissives[mIdx];
          const origEmInt = entry.origEmissiveInts[mIdx];
          const origRough = entry.origRoughnesses[mIdx];

          mat.roughness = THREE.MathUtils.clamp(origRough + damageRatio * 0.24, 0.05, 0.98);
          if (pct < 85) {
            const wearShade = 1 - damageRatio * 0.18;
            mat.color.copy(origCol).multiplyScalar(wearShade);
          } else {
            mat.color.copy(origCol);
          }

          if (isSel) {
            mat.emissive.setHex(0x38bdf8);
            mat.emissiveIntensity = 0.035 + 0.015 * Math.sin(t * 4);
          } else if (isHov) {
            mat.emissive.setHex(0xbae6fd);
            mat.emissiveIntensity = 0.03;
          } else {
            mat.emissive.copy(origEm);
            mat.emissiveIntensity = origEmInt;
          }
        }
      }

      return pickableMeshes;
    },
    upgradeGlbModel: async (maxAnisotropy, isDisposed) => {
      if (!hasGlbAssetForEra(eraId)) return false;
      try {
        const glbRig = await createGlbF1CarRig(
          livery,
          textures,
          eraId,
          maxAnisotropy,
          false,
          variantNumber,
          false
        );
        if (isDisposed()) {
          glbRig.dispose();
          return false;
        }
        attachNewRig(glbRig);
        return true;
      } catch {
        return false;
      }
    },
    dispose: () => {
      indexed.extraClonedMats.forEach((m) => m.dispose());
      currentRig.dispose();
    },
  };
}
