import * as THREE from 'three';
import jr26RigJson from '../data/rigs/jr26.json';
import ownIpRigJson from '../data/rigs/own_ip.json';

export interface CarRigNodeMap {
  wheelFL: string;
  wheelFR: string;
  wheelRL: string;
  wheelRR: string;
  caliperFL?: string;
  caliperFR?: string;
  caliperRL?: string;
  caliperRR?: string;
  drsFlap?: string;
  frontWing?: string;
  rearWing?: string;
  halo?: string;
  cockpitCam?: string;
  chaseAnchor?: string;
  exhaustL?: string;
  exhaustR?: string;
  steeringWheel?: string;
  lcdScreen?: string;
  rearLight?: string;
  drsOnTag?: string;
  drsAvailTag?: string;
}

export interface CarRigMaterialMap {
  paint: string;
  carbon?: string;
  tyreSidewall: string;
  tyreTread: string;
  glass?: string;
  brakeDisc: string;
  rearLight: string;
}

export interface CarRigConfig {
  contractVersion: number;
  rigConfigId: string;
  carId: string;
  rawWheelbaseM?: number;
  nodes: CarRigNodeMap;
  materials: CarRigMaterialMap;
  hiddenMarkingMaterials?: string[];
  shadowNodeKeywords?: string[];
  requiredNodes: string[];
  requiredMaterials: string[];
}

export interface CarAssetValidationResult {
  valid: boolean;
  missingNodes: string[];
  missingMaterials: string[];
  foundNodes: string[];
  foundMaterials: string[];
  triangleCount: number;
}

const JR26_RIG_CONFIG: CarRigConfig = jr26RigJson as CarRigConfig;
const OWN_IP_RIG_CONFIG: CarRigConfig = ownIpRigJson as CarRigConfig;

const RIG_CONFIG_REGISTRY: Record<string, CarRigConfig> = {
  jr26: JR26_RIG_CONFIG,
  own_ip: OWN_IP_RIG_CONFIG,
};

export function getCarRigConfig(rigConfigId: string): CarRigConfig {
  return RIG_CONFIG_REGISTRY[rigConfigId] ?? JR26_RIG_CONFIG;
}

export function validateCarAsset(
  rootOrScene: THREE.Object3D,
  rigConfig: CarRigConfig
): CarAssetValidationResult {
  const foundNodeSet = new Set<string>();
  const foundMaterialSet = new Set<string>();
  let triangleCount = 0;

  rootOrScene.traverse((obj) => {
    if (obj.name) {
      foundNodeSet.add(obj.name);
    }
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;

    if (mesh.geometry) {
      const idx = mesh.geometry.getIndex();
      const pos = mesh.geometry.getAttribute('position');
      if (idx) {
        triangleCount += Math.floor(idx.count / 3);
      } else if (pos) {
        triangleCount += Math.floor(pos.count / 3);
      }
    }

    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const mat of mats) {
      if (mat && mat.name) {
        foundMaterialSet.add(mat.name);
      }
    }
  });

  const missingNodes = rigConfig.requiredNodes.filter((name) => !foundNodeSet.has(name));
  const missingMaterials = rigConfig.requiredMaterials.filter(
    (name) => !foundMaterialSet.has(name)
  );

  return {
    valid: missingNodes.length === 0 && missingMaterials.length === 0,
    missingNodes,
    missingMaterials,
    foundNodes: Array.from(foundNodeSet).sort(),
    foundMaterials: Array.from(foundMaterialSet).sort(),
    triangleCount,
  };
}
