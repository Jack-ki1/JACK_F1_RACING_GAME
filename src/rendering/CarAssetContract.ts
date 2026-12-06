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
  nearMaxM: 32,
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
  '2004': {
    noseHeightM: 0.145,
    rearWingWidthM: 1.02,
    rearWingHeightM: 0.78,
    frontWingWidthM: 1.54,
    frontWingSweepM: 0.08,
    hasCoandaOrChimneys: true,
    hasDoubleDiffuser: false,
    hasBargeboardsAndTWing: false,
    hasVenturiTunnels: false,
    hasActiveFrontFlap: false,
  },
  '2009': {
    noseHeightM: 0.35,
    rearWingWidthM: 0.8,
    rearWingHeightM: 1.0,
    frontWingWidthM: 1.96,
    frontWingSweepM: 0.05,
    hasCoandaOrChimneys: false,
    hasDoubleDiffuser: true,
    hasBargeboardsAndTWing: false,
    hasVenturiTunnels: false,
    hasActiveFrontFlap: false,
  },
  '2017': {
    noseHeightM: 0.19,
    rearWingWidthM: 1.16,
    rearWingHeightM: 0.85,
    frontWingWidthM: 1.96,
    frontWingSweepM: 0.24,
    hasCoandaOrChimneys: false,
    hasDoubleDiffuser: false,
    hasBargeboardsAndTWing: true,
    hasVenturiTunnels: false,
    hasActiveFrontFlap: false,
  },
  '2022': {
    noseHeightM: 0.185,
    rearWingWidthM: 1.16,
    rearWingHeightM: 0.85,
    frontWingWidthM: 1.96,
    frontWingSweepM: 0.11,
    hasCoandaOrChimneys: false,
    hasDoubleDiffuser: false,
    hasBargeboardsAndTWing: false,
    hasVenturiTunnels: true,
    hasActiveFrontFlap: false,
  },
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
