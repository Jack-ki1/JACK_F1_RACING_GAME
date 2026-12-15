import { getEraRuleset } from '../domain/rulesets';
import { CarEraId, ErsDeployMode, GearRatioPreset } from '../types/racing';

const GEAR_RATIOS_8 = [3.18, 2.42, 1.92, 1.54, 1.26, 1.05, 0.9, 0.78] as const;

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
  } = params;

  const rules = getEraRuleset(eraId);
  const absSpeed = Math.abs(speedMs);

  // Era-gated ERS / KERS
  const hybridAllowed = rules.hasHybridErs || rules.hasKersOnly;
  let ersEnergy = hybridAllowed ? Math.max(0, Math.min(rules.ersMaxCapacity, currentErsEnergy)) : 0;

  let ersActive = false;
  if (hybridAllowed && ersEnergy > 0.5) {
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
      const brakeHarvest = brake * rules.harvestPerBrakeSec;
      const mguhHarvest = rules.hasHybridErs && throttle > 0.35 ? 2.8 : 0;
      const modeMult = ersMode === 'Harvest' ? 1.55 : ersMode === 'Quali' ? 0.55 : 1.0;
      ersEnergy = Math.min(rules.ersMaxCapacity, ersEnergy + (brakeHarvest + mguhHarvest) * modeMult * dt);
    }
  }

  // Gear ratio scaling & automatic sequential 8-speed shift schedule
  const finalDriveScale =
    gearRatioPreset === 'Short' ? 1.07 : gearRatioPreset === 'Tall' ? 0.93 : 1.0;
  const maxRefSpeed = (rules.maxSpeedKmh / 3.6) / finalDriveScale;

  let gear = Math.max(1, Math.min(8, Math.round(params.currentGear) || 1));
  if (absSpeed < 1.5 && throttle < 0.08) {
    gear = 1;
  } else {
    const idealGear = Math.min(
      8,
      Math.max(1, Math.floor((absSpeed / Math.max(40, maxRefSpeed)) * 7.8) + 1)
    );
    gear = idealGear;
  }

  const ratioNorm = GEAR_RATIOS_8[gear - 1] / GEAR_RATIOS_8[0];
  const gearBandTopMs = (maxRefSpeed / 8) * gear;
  const gearBandLowMs = gear === 1 ? 0 : (maxRefSpeed / 8) * (gear - 1) * 0.72;
  const span = Math.max(4, gearBandTopMs - gearBandLowMs);
  const rpmRatio = Math.max(0.22, Math.min(1.0, (absSpeed - gearBandLowMs) / span));

  // Clutch smooth launch engagement below 12 m/s without bogging off the line
  const clutchEngagement = Math.min(1, 0.65 + absSpeed / 12);

  // ICE + Hybrid longitudinal thrust scaled to era physics
  const totalKw = rules.icePowerKw + (ersActive ? rules.ersMaxPowerKw : 0);
  const basePeakForce = (totalKw * 1000) / Math.max(16, absSpeed);
  const thrustCap = params.boost ? 34000 : 13200;
  const boostMul = params.boost ? 2.7 : 1;
  const cappedThrust = Math.min(thrustCap, basePeakForce) * rules.accelScale * (0.78 + 0.22 * ratioNorm) * boostMul;

  // Speed limiter taper near era vMax
  const speedRatio = absSpeed / Math.max(30, speedCapMs);
  const revLimiterScale = speedRatio > 0.97 ? Math.max(0, 1 - (speedRatio - 0.97) * 18) : 1.0;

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
