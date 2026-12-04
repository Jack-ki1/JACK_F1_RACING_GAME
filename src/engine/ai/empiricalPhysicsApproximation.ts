import { CarEraId, TireCompound, WeatherMode } from '../../types/racing';

/**
 * Empirical Track & Tire Approximation Helpers
 * Deterministic reduced-order curves modeling thermal windows, wear cliff drop-off,
 * aerodynamic wake loss, slipstream drag reduction, and surface moisture/rubber evolution.
 */

export interface EmpiricalPhysicsInputs {
  speedNorm: number; // speedMs / 95
  lateralSlipNorm: number;
  longAccelNorm: number;
  tireWearNorm: number; // 0..1 (1 = fresh, 0.32 = cliff)
  tireTempC: number;
  compound: TireCompound;
  weather: WeatherMode;
  carEra: CarEraId;
  leadGapM: number;
  leadLateralDeltaM: number;
  curvAbs: number;
  grade: number;
  drsOpen: boolean;
}

export interface EmpiricalPhysicsOutputs {
  tireGripMult: number;
  dirtyAirDownforceMult: number;
  slipstreamDragMult: number;
  groundEffectGain: number;
  tirePeakWindowPct: number;
  dirtyAirLossPct: number;
  slipstreamGainKmh: number;
}

export function getCompoundOptimalTempC(compound: TireCompound): { min: number; peak: number; max: number } {
  if (compound === 'Soft') return { min: 86, peak: 97, max: 108 };
  if (compound === 'Medium') return { min: 82, peak: 93, max: 104 };
  return { min: 78, peak: 89, max: 100 };
}

export function updateTireThermals(
  currentTempC: number,
  speedMs: number,
  lateralVel: number,
  brake: number,
  curvAbs: number,
  weather: WeatherMode,
  dt: number
): number {
  const ambientC = weather === 'Wet' ? 24 : weather === 'Overcast' ? 30 : 36;
  const frictionHeat =
    (Math.abs(lateralVel) * 4.8 + brake * 18.0 + curvAbs * speedMs * speedMs * 0.28) *
    (speedMs > 8 ? 1 : 0.15);
  const airflowCool = (0.32 + Math.abs(speedMs) * 0.015) * (weather === 'Wet' ? 1.85 : 1.0);
  const dTemp = (frictionHeat - airflowCool * (currentTempC - ambientC) * 0.14) * dt;
  const next = currentTempC + dTemp;
  return Math.max(ambientC, Math.min(132, next));
}

export function evaluateEmpiricalPhysics(
  inp: EmpiricalPhysicsInputs,
  out: EmpiricalPhysicsOutputs
): EmpiricalPhysicsOutputs {
  const { peak, min, max } = getCompoundOptimalTempC(inp.compound);
  const tempDiff = inp.tireTempC - peak;

  const halfSpan = (max - min) * 0.5;
  const normDist = Math.abs(tempDiff) / Math.max(8, halfSpan);
  const thermalCurve =
    inp.tireTempC < min
      ? Math.max(0.86, 1 - Math.pow((min - inp.tireTempC) / 55, 1.35) * 0.14)
      : inp.tireTempC > max
        ? Math.max(0.84, 1 - Math.pow((inp.tireTempC - max) / 35, 1.25) * 0.16)
        : 1.0 + (1.0 - normDist * normDist) * 0.035;

  const wearCliff =
    inp.tireWearNorm >= 0.32
      ? 0.94 + ((inp.tireWearNorm - 0.32) / 0.68) * 0.06
      : 0.72 + Math.pow(inp.tireWearNorm / 0.32, 1.65) * 0.22;

  const tireGripMult = Math.max(0.66, Math.min(1.08, thermalCurve * wearCliff));

  const wakeSensitivity =
    inp.carEra === '2017' ? 1.25 : inp.carEra === '2009' ? 1.15 : inp.carEra === '2026' ? 0.72 : 0.85;
  const latAlign = Math.max(0, 1 - Math.abs(inp.leadLateralDeltaM) / 3.4);
  const gapProx =
    Number.isFinite(inp.leadGapM) && inp.leadGapM > 1.2 && inp.leadGapM < 28
      ? Math.pow(1 - inp.leadGapM / 28, 1.15)
      : 0;
  const wakeSignal = gapProx * latAlign;

  const cornerWeight = Math.min(1, inp.curvAbs / 0.0045);
  const dirtyAirLoss = wakeSignal * cornerWeight * 0.18 * wakeSensitivity;
  const dirtyAirDownforceMult = Math.max(0.76, 1.0 - dirtyAirLoss);

  const straightWeight = Math.max(0, 1 - cornerWeight) * Math.min(1, inp.speedNorm * 1.4);
  const towReduction = wakeSignal * straightWeight * 0.16;
  const slipstreamDragMult = Math.max(0.83, 1.0 - towReduction);

  const isGroundEffectEra = inp.carEra === '2026' || inp.carEra === '2022';
  const rideGain =
    (isGroundEffectEra ? 1.04 : 1.0) +
    inp.speedNorm * 0.035 +
    Math.max(-0.03, Math.min(0.04, -inp.grade * 0.18));

  out.tireGripMult = tireGripMult;
  out.dirtyAirDownforceMult = dirtyAirDownforceMult;
  out.slipstreamDragMult = slipstreamDragMult;
  out.groundEffectGain = rideGain;
  out.tirePeakWindowPct = Math.round(Math.max(0, Math.min(100, (1 - Math.abs(tempDiff) / 38) * 100)));
  out.dirtyAirLossPct = Math.round(dirtyAirLoss * 100);
  out.slipstreamGainKmh = Math.round(towReduction * 105);
  return out;
}
