import { SurfaceMaterial } from '../domain/vehicleState';
import { getEraRuleset } from '../domain/rulesets';
import { CarEraId, TireCompound, WeatherMode } from '../types/racing';

export interface CompoundThermalSpec {
  minTempC: number;
  peakTempC: number;
  maxTempC: number;
  baseGripMult: number;
  baseWearRatePerSec: number;
  cliffThreshold: number;
}

export const COMPOUND_SPECS: Record<TireCompound, CompoundThermalSpec> = {
  Soft: {
    minTempC: 86,
    peakTempC: 97,
    maxTempC: 108,
    baseGripMult: 1.075,
    baseWearRatePerSec: 0.0031,
    cliffThreshold: 0.32,
  },
  Medium: {
    minTempC: 82,
    peakTempC: 93,
    maxTempC: 104,
    baseGripMult: 1.015,
    baseWearRatePerSec: 0.00205,
    cliffThreshold: 0.32,
  },
  Hard: {
    minTempC: 78,
    peakTempC: 89,
    maxTempC: 100,
    baseGripMult: 0.965,
    baseWearRatePerSec: 0.00135,
    cliffThreshold: 0.32,
  },
};

export function getSurfaceBaseFriction(surface: SurfaceMaterial, weather: WeatherMode): number {
  const wet = weather === 'Wet';
  switch (surface) {
    case 'groove':
      return wet ? 0.84 : 1.08;
    case 'rubber':
      return wet ? 0.86 : 1.06;
    case 'asphalt':
      return wet ? 0.82 : 1.0;
    case 'curb':
      return wet ? 0.72 : 0.92;
    case 'runoff':
      return wet ? 0.78 : 0.95;
    case 'wet_line':
      return wet ? 0.9 : 0.94;
    case 'puddle':
      return wet ? 0.56 : 0.78;
    case 'grass':
      return wet ? 0.44 : 0.58;
    case 'gravel':
      return 0.46;
  }
}

export interface TireEvalResult {
  gripMult: number;
  peakWindowPct: number;
  wearDelta: number;
  nextTempC: number;
  combinedFxN: number;
  combinedFyN: number;
}

/**
 * Evaluates thermal window, 32% wear cliff, weather crossover, and stable
 * combined-slip longitudinal/lateral tire forces.
 */
export function evaluateTirePatch(
  compound: TireCompound,
  eraId: CarEraId,
  weather: WeatherMode,
  surface: SurfaceMaterial,
  currentTempC: number,
  currentWear: number,
  normalLoadN: number,
  slipAngleRad: number,
  slipRatio: number,
  speedMs: number,
  trackRubberLevel: number,
  punctureActive: boolean,
  dt: number
): TireEvalResult {
  const spec = COMPOUND_SPECS[compound];
  const rules = getEraRuleset(eraId);
  const ambientC = weather === 'Wet' ? 24 : weather === 'Overcast' ? 30 : 36;

  // Slip energy heats tread; airflow and standing moisture cool it
  const slipWork =
    (Math.abs(slipAngleRad) * 95 + Math.abs(slipRatio) * 140) * Math.min(1, speedMs / 25);
  const coolRate = (0.34 + speedMs * 0.014) * (weather === 'Wet' || surface === 'puddle' ? 1.8 : 1.0);
  const dTemp = (slipWork - coolRate * (currentTempC - ambientC) * 0.145) * dt;
  const nextTempC = Math.max(ambientC, Math.min(134, currentTempC + dTemp));

  const tempDiff = nextTempC - spec.peakTempC;
  const halfSpan = (spec.maxTempC - spec.minTempC) * 0.5;
  const normDist = Math.abs(tempDiff) / Math.max(8, halfSpan);

  // Asymmetric thermal curve: cold tires lose bite sharply; overheated tires blister progressively
  let thermalGrip: number;
  if (nextTempC < spec.minTempC) {
    const coldRatio = (spec.minTempC - nextTempC) / 55;
    thermalGrip = Math.max(0.84, 1 - Math.pow(coldRatio, 1.35) * rules.coldTirePenalty);
  } else if (nextTempC > spec.maxTempC) {
    const hotRatio = (nextTempC - spec.maxTempC) / 36;
    thermalGrip = Math.max(0.82, 1 - Math.pow(hotRatio, 1.25) * 0.18);
  } else {
    thermalGrip = 1.0 + (1.0 - normDist * normDist) * 0.036;
  }

  // Wear cliff at 32%
  const cliff = spec.cliffThreshold;
  const wearGrip =
    currentWear >= cliff
      ? 0.94 + ((currentWear - cliff) / (1 - cliff)) * 0.06
      : 0.68 + Math.pow(Math.max(0, currentWear) / cliff, 1.65) * 0.26;

  // Rain/Dry crossover: slicks overheat less in wet but lose hydroplaning stability unless Soft clears cold puddles slightly better
  const weatherMult =
    weather === 'Wet'
      ? compound === 'Soft'
        ? 0.91
        : compound === 'Medium'
          ? 0.87
          : 0.82
      : weather === 'Overcast'
        ? 0.99
        : 1.0;

  const grooveRubberBonus =
    surface === 'groove' || surface === 'rubber' ? trackRubberLevel * 0.045 : 0;
  const surfaceMu = getSurfaceBaseFriction(surface, weather) + grooveRubberBonus;
  const groovedEraTrim = rules.hasGroovedTires ? 0.96 : 1.0;
  const punctureMult = punctureActive ? 0.42 : 1.0;

  const effectiveMu =
    spec.baseGripMult * thermalGrip * wearGrip * weatherMult * surfaceMu * groovedEraTrim * punctureMult;

  // Wear accumulation accelerates on curbs, gravel, lockups, and overheating
  const overTempPenalty = nextTempC > spec.maxTempC ? 1 + (nextTempC - spec.maxTempC) * 0.03 : 1.0;
  const slipStress = 1 + Math.min(2.6, (Math.abs(slipAngleRad) * 4.5 + Math.abs(slipRatio) * 5.0));
  const surfaceWearMult =
    surface === 'curb' ? 1.35 : surface === 'gravel' ? 2.4 : surface === 'grass' ? 1.45 : 1.0;
  const speedRatio = Math.min(1.25, speedMs / 65);
  const wearDelta =
    spec.baseWearRatePerSec *
    rules.wearRateMultiplier *
    overTempPenalty *
    slipStress *
    surfaceWearMult *
    speedRatio *
    dt;

  // Progressive combined-slip force curve calibrated for F1 slip-angle peak (~6-8 deg)
  const peakForceN = Math.max(0, normalLoadN) * effectiveMu * 1.58;
  const rawFxRatio = Math.tanh(slipRatio * 7.6);
  const rawFyRatio = Math.tanh(slipAngleRad * 11.2);
  const combMag = Math.hypot(rawFxRatio * 0.72, rawFyRatio);
  const scale = combMag > 1 ? 1 / combMag : 1;

  const combinedFxN = peakForceN * rawFxRatio * scale;
  const latFloorScale = surface === 'grass' || surface === 'gravel' || surface === 'puddle' ? 0.30 : 0.54;
  const combinedFyN = peakForceN * rawFyRatio * Math.max(latFloorScale, scale);

  const peakWindowPct = Math.round(Math.max(0, Math.min(100, (1 - Math.abs(tempDiff) / 38) * 100)));

  return {
    gripMult: effectiveMu,
    peakWindowPct,
    wearDelta,
    nextTempC,
    combinedFxN,
    combinedFyN,
  };
}
