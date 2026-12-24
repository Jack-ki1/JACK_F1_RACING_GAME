import { getEraRuleset } from '../domain/rulesets';
import { CarEraId, ErsDeployMode, GearRatioPreset } from '../types/racing';

const GEAR_RATIOS_8 = [3.18, 2.42, 1.92, 1.54, 1.26, 1.05, 0.90, 0.78] as const;
const GEAR_RATIOS_7 = [3.38, 2.48, 1.89, 1.48, 1.20, 0.98, 0.82] as const;
const GEAR_RATIOS_6 = [3.46, 2.34, 1.72, 1.33, 1.06, 0.86] as const;
const GEAR_RATIOS_5 = [3.62, 2.32, 1.64, 1.19, 0.92] as const;

export function getGearRatiosForEra(eraId: CarEraId): readonly number[] {
  if (eraId === 'bmw' || eraId === 'fwd-touring') return GEAR_RATIOS_5;
  if (eraId === 'gt3-evo') return GEAR_RATIOS_6;
  if (
    eraId === 'f1-2007' ||
    eraId === 'lmdh' ||
    eraId === 'porsche' ||
    eraId === 'mclaren' ||
    eraId === 'valkyrie'
  ) {
    return GEAR_RATIOS_7;
  }
  return GEAR_RATIOS_8;
}

export interface PowertrainStepOutput {
  driveForceN: number;
  engineBrakeForceN: number;
  gear: number;
  rpmRatio: number;
  ersActive: boolean;
  nextErsEnergy: number;
  clutchEngagement: number;
}

export function stepPowertrain(params: {
  eraId: CarEraId;
  speedMs: number;
  throttle: number;
  brake: number;
  ersRequest: boolean;
  ersMode: ErsDeployMode;
  gearRatioPreset: GearRatioPreset;
  currentGear: number;
  currentErsEnergy: number;
  speedCapMs: number;
  dt: number;
  boost?: boolean;
  powertrainScale?: number;
  reverseActive?: boolean;
}): PowertrainStepOutput {
  const {
    eraId,
    speedMs,
    throttle,
    brake,
    ersRequest,
    ersMode,
    gearRatioPreset,
    currentErsEnergy,
    speedCapMs,
    dt,
    powertrainScale = 1.0,
    reverseActive = false,
  } = params;

  const rules = getEraRuleset(eraId);
  const absSpeed = Math.abs(speedMs);

  // Era-gated ERS / KERS
  const hybridAllowed = rules.hasHybridErs || rules.hasKersOnly;
  let ersEnergy = hybridAllowed ? Math.max(0, Math.min(rules.ersMaxCapacity, currentErsEnergy)) : 0;

  let ersActive = false;
  if (hybridAllowed && ersEnergy > 0.5 && !reverseActive) {
    if (ersRequest && throttle > 0.4) {
      ersActive = true;
    } else if (
      rules.hasHybridErs &&
      throttle > 0.85 &&
      (ersMode === 'Attack' || ersMode === 'Quali')
    ) {
      ersActive = true;
    }
  }

  if (hybridAllowed) {
    if (ersActive) {
      const drainScale = ersMode === 'Quali' ? 1.25 : 1.0;
      ersEnergy = Math.max(0, ersEnergy - rules.deployPerSec * drainScale * dt);
    } else {
      const brakeHarvest = !reverseActive ? brake * rules.harvestPerBrakeSec : 0;
      const mguhHarvest = rules.hasHybridErs && throttle > 0.35 ? 2.8 : 0;
      const modeMult = ersMode === 'Harvest' ? 1.55 : ersMode === 'Quali' ? 0.55 : 1.0;
      ersEnergy = Math.min(rules.ersMaxCapacity, ersEnergy + (brakeHarvest + mguhHarvest) * modeMult * dt);
    }
  }

  if (reverseActive) {
    const revSpeedRatio = Math.min(1, absSpeed / 15.5);
    const revLimiter = revSpeedRatio > 0.9 ? Math.max(0, 1 - (revSpeedRatio - 0.9) * 10) : 1.0;
    const revThrustCap = Math.min(9200, (5400 * rules.accelScale + 2600) * Math.max(1, powertrainScale));
    const driveForceN = -Math.max(0, Math.min(1, brake)) * revThrustCap * revLimiter;
    const rpmRatio = Math.max(0.24, Math.min(0.96, 0.24 + revSpeedRatio * 0.66 + brake * 0.1));
    return {
      driveForceN,
      engineBrakeForceN: brake < 0.08 && speedMs < -0.5 ? -360 * rules.accelScale : 0,
      gear: -1,
      rpmRatio,
      ersActive: false,
      nextErsEnergy: ersEnergy,
      clutchEngagement: 1.0,
    };
  }

  // Era-authentic gear count & automatic sequential shift schedule
  const ratios = getGearRatiosForEra(eraId);
  const gearCount = ratios.length;
  const finalDriveScale =
    gearRatioPreset === 'Short' ? 1.07 : gearRatioPreset === 'Tall' ? 0.93 : 1.0;
  const maxRefSpeed = (rules.maxSpeedKmh / 3.6) / finalDriveScale;

  let gear = Math.max(1, Math.min(gearCount, Math.round(params.currentGear) || 1));
  if (absSpeed < 1.5 && throttle < 0.08) {
    gear = 1;
  } else {
    const idealGear = Math.min(
      gearCount,
      Math.max(1, Math.floor((absSpeed / Math.max(40, maxRefSpeed)) * (gearCount - 0.2)) + 1)
    );
    gear = idealGear;
  }

  const ratioNorm = ratios[gear - 1] / ratios[0];
  const gearBandTopMs = (maxRefSpeed / gearCount) * gear;
  const gearBandLowMs = gear === 1 ? 0 : (maxRefSpeed / gearCount) * (gear - 1) * 0.72;
  const span = Math.max(4, gearBandTopMs - gearBandLowMs);
  const rpmRatio = Math.max(0.22, Math.min(1.0, (absSpeed - gearBandLowMs) / span));

  // Clutch smooth launch engagement below 12 m/s without bogging off the line
  const clutchEngagement = Math.min(1, 0.65 + absSpeed / 12);

  // ICE + Hybrid longitudinal thrust scaled to era physics + R&D upgrade factor
  const totalKw = (rules.icePowerKw + (ersActive ? rules.ersMaxPowerKw : 0)) * powertrainScale;
  const basePeakForce = (totalKw * 1220) / Math.max(14, absSpeed);
  const thrustCap = params.boost ? 48000 : 18500 * Math.max(1, powertrainScale);
  const boostMul = params.boost ? 3.1 : 1.18;
  const cappedThrust =
    Math.min(thrustCap, basePeakForce) * rules.accelScale * (0.82 + 0.22 * ratioNorm) * boostMul;

  // Soft speed limiter taper only right at top ceiling so continuous throttle keeps climbing hard
  const speedRatio = absSpeed / Math.max(15, speedCapMs);
  const revLimiterScale = speedRatio > 0.985 ? Math.max(0, 1 - (speedRatio - 0.985) * 40) : 1.0;

  const driveForceN = throttle * cappedThrust * clutchEngagement * revLimiterScale;
  const engineBrakeForceN =
    throttle < 0.08 && speedMs > 2.5 ? (340 + rpmRatio * 680) * rules.accelScale : 0;

  return {
    driveForceN,
    engineBrakeForceN,
    gear,
    rpmRatio,
    ersActive,
    nextErsEnergy: ersEnergy,
    clutchEngagement,
  };
}
