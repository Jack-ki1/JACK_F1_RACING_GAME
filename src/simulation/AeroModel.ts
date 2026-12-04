import { getEraRuleset } from '../domain/rulesets';
import { CarEraId, CarTuningSetup } from '../types/racing';

export interface AeroStepOutput {
  frontDownforceN: number;
  rearDownforceN: number;
  totalDragForceN: number;
  dirtyAirLossPct: number;
  slipstreamGainKmh: number;
  effectiveRideHeightMm: number;
  groundEffectStalled: boolean;
}

/**
 * Evaluates wing downforce, Venturi floor suction vs ride height,
 * yaw aero loss, wake dirty air, slipstream tow, and era-gated DRS/active aero.
 */
export function evaluateAero(params: {
  eraId: CarEraId;
  setup: CarTuningSetup;
  forwardSpeedMs: number;
  lateralSpeedMs: number;
  curvAbs: number;
  grade: number;
  drsOpen: boolean;
  leadGapM: number;
  leadLateralDeltaM: number;
  frontWingDamageLoss: number;
  floorDamageLoss: number;
  downforceBias?: number;
}): AeroStepOutput {
  const {
    eraId,
    setup,
    forwardSpeedMs,
    lateralSpeedMs,
    curvAbs,
    grade,
    drsOpen,
    leadGapM,
    leadLateralDeltaM,
    frontWingDamageLoss,
    floorDamageLoss,
    downforceBias = 1.0,
  } = params;

  const rules = getEraRuleset(eraId);
  const speed = Math.max(0, forwardSpeedMs);
  const qDyn = 0.5 * 1.225 * speed * speed; // dynamic pressure (Pa)

  // Wing & ride-height coupling
  const frontWingFactor = 0.82 + (setup.frontWing / 50) * 0.36;
  const rearWingFactor = 0.82 + (setup.rearWing / 50) * 0.36;
  const rideCompressionMm = Math.min(18, (speed / 95) * 12 + Math.max(0, -grade) * 14);
  const effectiveRideHeightMm = Math.max(6, setup.rideHeightMm - rideCompressionMm);

  // Venturi suction increases closer to ground, but stalls sharply below 9 mm (porpoising/bottoming)
  const groundEffectStalled = effectiveRideHeightMm < 9.0;
  const venturiSuction =
    groundEffectStalled
      ? 0.78
      : rules.groundEffectGain * (1.0 + (28 - Math.min(28, effectiveRideHeightMm)) * 0.0045);

  // High yaw angle bleeds underfloor seal & wing efficiency
  const yawAngleRad = speed > 6 ? Math.abs(Math.atan2(lateralSpeedMs, speed)) : 0;
  const yawLoss = Math.max(0.72, 1 - yawAngleRad * 0.55);

  // Dirty air wake vs slipstream tow
  const latAlign = Math.max(0, 1 - Math.abs(leadLateralDeltaM) / 3.4);
  const gapProx =
    Number.isFinite(leadGapM) && leadGapM > 1.2 && leadGapM < 28
      ? Math.pow(1 - leadGapM / 28, 1.15)
      : 0;
  const wakeSignal = gapProx * latAlign;

  const cornerWeight = Math.min(1, curvAbs / 0.0045);
  const dirtyAirLossFrac = wakeSignal * cornerWeight * 0.18 * rules.wakeLossSensitivity;
  const dirtyAirMult = Math.max(0.76, 1 - dirtyAirLossFrac);

  const straightWeight = Math.max(0, 1 - cornerWeight) * Math.min(1, (speed / 95) * 1.4);
  const towFrac = wakeSignal * straightWeight * 0.16;

  // Era-gated DRS / 2026 Active Aero
  const drsEffectiveOpen = rules.hasDrsZones && drsOpen;
  const drsDragMult = drsEffectiveOpen ? 1 - rules.drsDragReduction : 1.0;
  const drsRearDfMult = drsEffectiveOpen ? rules.drsDownforceRetention : 1.0;
  const drsFrontDfMult = drsEffectiveOpen && rules.hasActiveFrontWing ? 0.9 : 1.0;

  // Reference Cl*A scaled by era downforceScale
  const baseAreaCl = 2.65 * rules.downforceScale * downforceBias * venturiSuction * yawLoss * dirtyAirMult;
  const floorShare = 1 - floorDamageLoss;

  const frontDownforceN =
    qDyn * baseAreaCl * 0.415 * frontWingFactor * drsFrontDfMult * (1 - frontWingDamageLoss) * floorShare;
  const rearDownforceN = qDyn * baseAreaCl * 0.585 * rearWingFactor * drsRearDfMult * floorShare;

  const wingDragFactor = 0.86 + ((setup.frontWing + setup.rearWing) / 100) * 0.34;
  const cdArea = (rules.aeroDragCoeff * 2200) * wingDragFactor * drsDragMult * (1 - towFrac);
  const totalDragForceN = qDyn * cdArea;

  return {
    frontDownforceN,
    rearDownforceN,
    totalDragForceN,
    dirtyAirLossPct: Math.round(dirtyAirLossFrac * 100),
    slipstreamGainKmh: Math.round(towFrac * 105),
    effectiveRideHeightMm: Number(effectiveRideHeightMm.toFixed(1)),
    groundEffectStalled,
  };
}
