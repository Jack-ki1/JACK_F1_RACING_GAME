import * as THREE from 'three';
import { CarEraId } from '../types/racing';

export interface WheelNodeContract {
  uprightGroup: string;
  steerPivot?: string;
  spinGroup: string;
  brakeDisc: string;
  caliper: string;
}

export interface CarNodeContract {
  rootGroup: string;
  bodyTiltGroup: string;
  chassisGroup: string;
  steeringWheel: string;
  cockpitScreen: string;
  rearLight: string;
  drsFlap: string;
  frontActiveFlap: string;
  wheels: {
    FL: WheelNodeContract;
    FR: WheelNodeContract;
    RL: WheelNodeContract;
    RR: WheelNodeContract;
  };
}

export const CAR_ASSET_CONTRACT: CarNodeContract = {
  rootGroup: 'carRoot',
  bodyTiltGroup: 'carBodyTilt',
  chassisGroup: 'carChassis',
  steeringWheel: 'carSteeringWheel',
  cockpitScreen: 'carCockpitScreen',
  rearLight: 'carRearLight',
  drsFlap: 'carDrsFlap',
  frontActiveFlap: 'carFrontActiveFlap',
  wheels: {
    FL: {
      uprightGroup: 'wheelUprightFL',
      steerPivot: 'wheelSteerFL',
      spinGroup: 'wheelSpinFL',
      brakeDisc: 'brakeDiscFL',
      caliper: 'brakeCaliperFL',
    },
    FR: {
      uprightGroup: 'wheelUprightFR',
      steerPivot: 'wheelSteerFR',
      spinGroup: 'wheelSpinFR',
      brakeDisc: 'brakeDiscFR',
      caliper: 'brakeCaliperFR',
    },
    RL: {
      uprightGroup: 'wheelUprightRL',
      spinGroup: 'wheelSpinRL',
      brakeDisc: 'brakeDiscRL',
      caliper: 'brakeCaliperRL',
    },
    RR: {
      uprightGroup: 'wheelUprightRR',
      spinGroup: 'wheelSpinRR',
      brakeDisc: 'brakeDiscRR',
      caliper: 'brakeCaliperRR',
    },
  },
};

export interface CarLodDistanceThresholds {
  nearMaxM: number;
  midMaxM: number;
}

export const CAR_LOD_THRESHOLDS: CarLodDistanceThresholds = {
  nearMaxM: 40,
  midMaxM: 95,
};

export interface EraSilhouetteMetrics {
  noseHeightM: number;
  rearWingWidthM: number;
  rearWingHeightM: number;
  frontWingWidthM: number;
  frontWingSweepM: number;
  hasCoandaOrChimneys: boolean;
  hasDoubleDiffuser: boolean;
  hasBargeboardsAndTWing: boolean;
  hasVenturiTunnels: boolean;
  hasActiveFrontFlap: boolean;
}

export const ERA_SILHOUETTES: Record<CarEraId, EraSilhouetteMetrics> = {
  '2026': {
    noseHeightM: 0.185,
    rearWingWidthM: 1.08,
    rearWingHeightM: 0.83,
    frontWingWidthM: 1.8,
    frontWingSweepM: 0.11,
    hasCoandaOrChimneys: false,
    hasDoubleDiffuser: false,
    hasBargeboardsAndTWing: false,
    hasVenturiTunnels: true,
    hasActiveFrontFlap: true,
  },
  'f1-2007': {
    noseHeightM: 0.22,
    rearWingWidthM: 1.02,
    rearWingHeightM: 0.96,
    frontWingWidthM: 1.48,
    frontWingSweepM: 0.14,
    hasCoandaOrChimneys: true,
    hasDoubleDiffuser: false,
    hasBargeboardsAndTWing: true,
    hasVenturiTunnels: false,
    hasActiveFrontFlap: false,
  },
  lmdh: {
    noseHeightM: 0.20,
    rearWingWidthM: 1.88,
    rearWingHeightM: 1.02,
    frontWingWidthM: 1.98,
    frontWingSweepM: 0.12,
    hasCoandaOrChimneys: false,
    hasDoubleDiffuser: true,
    hasBargeboardsAndTWing: false,
    hasVenturiTunnels: true,
    hasActiveFrontFlap: false,
  },
  'gt3-evo': {
    noseHeightM: 0.26,
    rearWingWidthM: 1.82,
    rearWingHeightM: 1.12,
    frontWingWidthM: 1.94,
    frontWingSweepM: 0.08,
    hasCoandaOrChimneys: false,
    hasDoubleDiffuser: false,
    hasBargeboardsAndTWing: false,
    hasVenturiTunnels: false,
    hasActiveFrontFlap: false,
  },
  'fwd-touring': {
    noseHeightM: 0.34,
    rearWingWidthM: 1.38,
    rearWingHeightM: 1.18,
    frontWingWidthM: 1.66,
    frontWingSweepM: 0.04,
    hasCoandaOrChimneys: false,
    hasDoubleDiffuser: false,
    hasBargeboardsAndTWing: false,
    hasVenturiTunnels: false,
    hasActiveFrontFlap: false,
  },
  ferrari: {
    noseHeightM: 0.24,
    rearWingWidthM: 1.56,
    rearWingHeightM: 0.92,
    frontWingWidthM: 1.94,
    frontWingSweepM: 0.14,
    hasCoandaOrChimneys: false,
    hasDoubleDiffuser: false,
    hasBargeboardsAndTWing: false,
    hasVenturiTunnels: true,
    hasActiveFrontFlap: true,
  },
  porsche: {
    noseHeightM: 0.28,
    rearWingWidthM: 1.62,
    rearWingHeightM: 1.12,
    frontWingWidthM: 1.84,
    frontWingSweepM: 0.08,
    hasCoandaOrChimneys: false,
    hasDoubleDiffuser: false,
    hasBargeboardsAndTWing: false,
    hasVenturiTunnels: false,
    hasActiveFrontFlap: true,
  },
  mclaren: {
    noseHeightM: 0.23,
    rearWingWidthM: 1.48,
    rearWingHeightM: 0.9,
    frontWingWidthM: 1.88,
    frontWingSweepM: 0.12,
    hasCoandaOrChimneys: false,
    hasDoubleDiffuser: false,
    hasBargeboardsAndTWing: false,
    hasVenturiTunnels: false,
    hasActiveFrontFlap: false,
  },
  bmw: {
    noseHeightM: 0.38,
    rearWingWidthM: 1.35,
    rearWingHeightM: 0.78,
    frontWingWidthM: 1.62,
    frontWingSweepM: 0.05,
    hasCoandaOrChimneys: false,
    hasDoubleDiffuser: false,
    hasBargeboardsAndTWing: false,
    hasVenturiTunnels: false,
    hasActiveFrontFlap: false,
  },
  valkyrie: {
    noseHeightM: 0.21,
    rearWingWidthM: 1.52,
    rearWingHeightM: 0.88,
    frontWingWidthM: 1.92,
    frontWingSweepM: 0.16,
    hasCoandaOrChimneys: false,
    hasDoubleDiffuser: true,
    hasBargeboardsAndTWing: false,
    hasVenturiTunnels: true,
    hasActiveFrontFlap: true,
  },
};

/**
 * Computes physically grounded carbon-ceramic rotor emissive glow intensity
 * from simulated rotor temperature (320C threshold -> 1050C incandescent peak).
 */
export function computeBrakeGlowIntensity(brakeTempC: number, braking: boolean): number {
  const effectiveTemp = braking ? Math.max(brakeTempC, 620) : brakeTempC;
  if (effectiveTemp <= 330) return 0;
  const norm = Math.max(0, Math.min(1, (effectiveTemp - 330) / 720));
  return norm * norm * 2.4;
}

/**
 * Computes subtle tire carcass vertical deflection scale from normal wheel load (N).
 */
export function computeContactSquashScale(normalLoadN: number, nominalLoadN = 1950): number {
  const loadRatio = Math.max(0, Math.min(2.8, normalLoadN / Math.max(400, nominalLoadN)));
  return 1 - Math.max(0, loadRatio - 0.5) * 0.011;
}

export interface TireContactPatchParams {
  verticalCompressM: number;
  sidewallBulgeM: number;
  lateralShiftM: number;
}

/**
 * Computes physically grounded rubber contact-patch flattening, lower-sidewall
 * volume-preserving bulge, and cornering lateral carcass shear (all in meters).
 */
export function computeTireContactPatchParams(
  normalLoadN: number,
  lateralSlipNorm = 0,
  nominalLoadN = 1950
): TireContactPatchParams {
  const loadRatio = Math.max(0, Math.min(2.8, normalLoadN / Math.max(400, nominalLoadN)));
  const excessLoad = Math.max(0, loadRatio - 0.15);
  const verticalCompressM = Math.max(0, Math.min(0.022, excessLoad * 0.0095));
  const sidewallBulgeM = Math.max(0, Math.min(0.016, verticalCompressM * 0.72));
  const clampedSlip = Math.max(-1, Math.min(1, lateralSlipNorm));
  const lateralShiftM = clampedSlip * Math.min(0.014, 0.004 + verticalCompressM * 0.45);
  return { verticalCompressM, sidewallBulgeM, lateralShiftM };
}

export interface TireDeformUniforms {
  uWheelSpinAngle: { value: number };
  uTireRadius: { value: number };
  uRimRadius: { value: number };
  uVerticalCompress: { value: number };
  uSidewallBulge: { value: number };
  uLateralShift: { value: number };
  uToSpin: { value: THREE.Matrix4 };
  uFromSpin: { value: THREE.Matrix4 };
}

/**
 * Injects GPU-driven contact-patch flattening and sidewall bulging ONLY into
 * rubber tire materials while keeping metallic rims, covers, and brake rotors rigid.
 */
export function applyGpuTireDeformation(
  mat: THREE.Material,
  options: {
    tireRadiusM: number;
    rimRadiusM: number;
    toSpinMatrix?: THREE.Matrix4;
    fromSpinMatrix?: THREE.Matrix4;
  }
): TireDeformUniforms {
  const toSpin = options.toSpinMatrix ? options.toSpinMatrix.clone() : new THREE.Matrix4();
  const fromSpin = options.fromSpinMatrix
    ? options.fromSpinMatrix.clone()
    : toSpin.clone().invert();

  const uniforms: TireDeformUniforms = {
    uWheelSpinAngle: { value: 0 },
    uTireRadius: { value: Math.max(0.24, options.tireRadiusM) },
    uRimRadius: { value: Math.max(0.12, options.rimRadiusM) },
    uVerticalCompress: { value: 0.006 },
    uSidewallBulge: { value: 0.004 },
    uLateralShift: { value: 0 },
    uToSpin: { value: toSpin },
    uFromSpin: { value: fromSpin },
  };

  mat.customProgramCacheKey = () => 'gpu-tire-deform-v1';
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
uniform float uWheelSpinAngle;
uniform float uTireRadius;
uniform float uRimRadius;
uniform float uVerticalCompress;
uniform float uSidewallBulge;
uniform float uLateralShift;
uniform mat4 uToSpin;
uniform mat4 uFromSpin;`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
vec3 pSpin = (uToSpin * vec4(transformed, 1.0)).xyz;
float cSpin = cos(uWheelSpinAngle);
float sSpin = sin(uWheelSpinAngle);
vec3 pUp = vec3(pSpin.x, pSpin.y * cSpin - pSpin.z * sSpin, pSpin.y * sSpin + pSpin.z * cSpin);
float radialYZ = length(pUp.yz);
float beadLock = smoothstep(uRimRadius * 1.01, uRimRadius * 1.18, radialYZ);
float belowMid = smoothstep(uTireRadius * 0.36, uTireRadius * 0.94, -pUp.y);
float targetFloorY = -(uTireRadius - uVerticalCompress);
float pen = max(0.0, targetFloorY - pUp.y);
pUp.y += pen * 0.94 * beadLock;
float sideSign = pUp.x >= 0.0 ? 1.0 : -1.0;
pUp.x += (sideSign * uSidewallBulge + uLateralShift) * belowMid * beadLock;
vec3 pSpinDef = vec3(pUp.x, pUp.y * cSpin + pUp.z * sSpin, -pUp.y * sSpin + pUp.z * cSpin);
transformed = (uFromSpin * vec4(pSpinDef, 1.0)).xyz;`
      );
  };
  mat.needsUpdate = true;
  return uniforms;
}
