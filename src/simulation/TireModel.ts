import { SurfaceMaterial } from '../domain/vehicleState';
import { getEraRuleset } from '../domain/rulesets';
import { resolveWeatherProfile } from '../domain/weather';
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
  const wp = resolveWeatherProfile(weather);
  const wetAmt = wp.wetness;
  switch (surface) {
    case 'groove':
      return 1.08 - wetAmt * 0.24;
    case 'rubber':
      return 1.06 - wetAmt * 0.20;
    case 'asphalt':
      return 1.0 - wetAmt * 0.18;
    case 'curb':
      return 0.92 - wetAmt * 0.20;
    case 'runoff':
      return 0.95 - wetAmt * 0.17;
    case 'wet_line':
      return 0.94 - wetAmt * 0.04;
    case 'puddle':
      return 0.78 - wetAmt * 0.22;
    case 'grass':
      return 0.58 - wetAmt * 0.14;
    case 'dirt':
      return 0.62 - wetAmt * 0.14;
    case 'gravel':
      return 0.46;
    case 'sand':
      return 0.40;
  }
}

export interface TireEvalOptions {
  relaxedSlipAngleRad?: number;
  relaxedSlipRatio?: number;
  brakeTempC?: number;
  brakeCmd?: number;
  tirePeakGripScale?: number;
}

export interface TireEvalResult {
  gripMult: number;
  peakWindowPct: number;
  wearDelta: number;
  nextTempC: number;
  combinedFxN: number;
  combinedFyN: number;
  relaxedSlipAngleRad: number;
  relaxedSlipRatio: number;
  nextBrakeTempC: number;
  brakeEfficiency: number;
}

/**
 * First-order tire carcass relaxation length filter (L_relax ≈ 0.24 m).
 */
export function stepRelaxedSlip(
  prevSlip: number,
  targetSlip: number,
  speedMs: number,
  dt: number,
  relaxLengthM = 0.24
): number {
  const effectiveSpeed = Math.max(6.0, Math.abs(speedMs));
  const tau = relaxLengthM / effectiveSpeed;
  const alpha = 1 - Math.exp(-Math.max(0, dt) / Math.max(0.001, tau));
  return prevSlip + (targetSlip - prevSlip) * alpha;
}

/**
 * Sublinear normal-load sensitivity: doubling load increases force less than 2x.
 */
export function computeLoadSensitiveFactor(normalLoadN: number): number {
  const safeLoad = Math.max(250, normalLoadN);
  const ratio = safeLoad / 3200;
  return Math.max(0.8, Math.min(1.24, Math.pow(ratio, -0.115)));
}

/**
 * Normalized Pacejka-like lateral force curve: peaks near 7.5–8.5 deg (0.135 rad)
 * with smooth progressive falloff past peak so over-slip feels communicative rather than snapping.
 */
export function pacejkaLatNorm(slipAngleRad: number): number {
  const absA = Math.abs(slipAngleRad);
  if (absA < 1e-5) return 0;
  const B = 13.8;
  const C = 1.48;
  const E = -0.35;
  const x = B * absA;
  const phi = x - E * (x - Math.atan(x));
  const val = Math.sin(C * Math.atan(phi));
  return Math.sign(slipAngleRad) * Math.max(0, Math.min(1.0, val * 1.02));
}

/**
 * Normalized longitudinal force curve peaking near 12–15% slip ratio.
 */
export function pacejkaLongNorm(slipRatio: number): number {
  const absK = Math.abs(slipRatio);
  if (absK < 1e-5) return 0;
  const B = 12.2;
  const C = 1.52;
  const E = -0.2;
  const x = B * absK;
  const phi = x - E * (x - Math.atan(x));
  const val = Math.sin(C * Math.atan(phi));
  return Math.sign(slipRatio) * Math.max(0, Math.min(1.0, val * 1.02));
}

/**
 * Evaluates thermal window, 32% wear cliff, sublinear load sensitivity,
 * carcass relaxation, brake rotor temperatures, and combined-slip forces.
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
  dt: number,
  options?: TireEvalOptions
): TireEvalResult {
  const spec = COMPOUND_SPECS[compound];
  const rules = getEraRuleset(eraId);
  const wp = resolveWeatherProfile(weather);
  const ambientC = Math.max(20, Math.min(36, 36 - wp.wetness * 12 - wp.cloudCover * 6));

  // Apply tire carcass relaxation length when persistent wheel state is provided
  const relaxedSlipAngleRad =
    options?.relaxedSlipAngleRad !== undefined
      ? stepRelaxedSlip(options.relaxedSlipAngleRad, slipAngleRad, speedMs, dt, 0.24)
      : slipAngleRad;
  const relaxedSlipRatio =
    options?.relaxedSlipRatio !== undefined
      ? stepRelaxedSlip(options.relaxedSlipRatio, slipRatio, speedMs, dt, 0.16)
      : slipRatio;

  // Slip energy heats tread; airflow and standing moisture cool it
  const slipWork =
    (Math.abs(relaxedSlipAngleRad) * 95 + Math.abs(relaxedSlipRatio) * 140) * Math.min(1, speedMs / 25);
  const wetCoolMult = surface === 'puddle' ? 1.8 : 1.0 + wp.wetness * 0.8;
  const coolRate = (0.34 + speedMs * 0.014) * wetCoolMult;
  const dTemp = (slipWork - coolRate * (currentTempC - ambientC) * 0.145) * dt;
  const nextTempC = Math.max(ambientC, Math.min(134, currentTempC + dTemp));

  // Carbon-carbon brake disc thermal dynamics (350–850°C optimal window, fade > 950°C)
  const brakeTempPrev = options?.brakeTempC ?? 340;
  const brakeCmd = Math.max(0, Math.min(1, options?.brakeCmd ?? 0));
  const brakeHeatPower = brakeCmd * Math.min(1.4, Math.abs(speedMs) / 55) * 320;
  const brakeCoolRate = (0.38 + Math.abs(speedMs) * 0.022) * (1.0 + wp.wetness * 0.35);
  const nextBrakeTempC = Math.max(
    ambientC + 25,
    Math.min(1150, brakeTempPrev + (brakeHeatPower - brakeCoolRate * (brakeTempPrev - (ambientC + 40)) * 0.22) * dt)
  );
  const brakeEfficiency =
    nextBrakeTempC < 240
      ? 0.88 + ((nextBrakeTempC - ambientC) / Math.max(1, 240 - ambientC)) * 0.12
      : nextBrakeTempC > 950
        ? Math.max(0.76, 1.0 - (nextBrakeTempC - 950) / 850)
        : 1.0;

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
  const compoundWetScale = compound === 'Soft' ? 0.91 : compound === 'Medium' ? 0.87 : 0.82;
  const wetBlend = Math.min(1.25, wp.wetness * (0.9 + wp.rainIntensity * 0.25));
  const weatherMult = wp.isWet
    ? 1.0 - (1.0 - compoundWetScale) * wetBlend
    : wp.id === 'Overcast'
      ? 0.99
      : 1.0;

  const grooveRubberBonus =
    surface === 'groove' || surface === 'rubber' ? trackRubberLevel * 0.045 : 0;
  const surfaceMu = getSurfaceBaseFriction(surface, weather) + grooveRubberBonus;
  const groovedEraTrim = rules.hasGroovedTires ? 0.96 : 1.0;
  const punctureMult = punctureActive ? 0.42 : 1.0;
  const loadSensitivityMult = computeLoadSensitiveFactor(normalLoadN);

  const gripScale = options?.tirePeakGripScale ?? 1.0;
  const effectiveMu =
    spec.baseGripMult *
    thermalGrip *
    wearGrip *
    weatherMult *
    surfaceMu *
    groovedEraTrim *
    punctureMult *
    loadSensitivityMult *
    gripScale;

  // Wear accumulation accelerates on curbs, gravel, lockups, and overheating
  const overTempPenalty = nextTempC > spec.maxTempC ? 1 + (nextTempC - spec.maxTempC) * 0.03 : 1.0;
  const slipStress = 1 + Math.min(2.6, (Math.abs(relaxedSlipAngleRad) * 4.5 + Math.abs(relaxedSlipRatio) * 5.0));
  const surfaceWearMult =
    surface === 'curb'
      ? 1.35
      : surface === 'gravel'
        ? 2.4
        : surface === 'sand'
          ? 2.1
          : surface === 'dirt'
            ? 1.65
            : surface === 'grass'
              ? 1.45
              : 1.0;
  const speedRatio = Math.min(1.25, speedMs / 65);
  const wearDelta =
    spec.baseWearRatePerSec *
    rules.wearRateMultiplier *
    overTempPenalty *
    slipStress *
    surfaceWearMult *
    speedRatio *
    dt;

  // Pacejka combined-slip friction ellipse calibrated for F1 peak ~7.5–8.5 deg slip angle
  const peakForceN = Math.max(0, normalLoadN) * effectiveMu * 1.56;
  const rawFxRatio = pacejkaLongNorm(relaxedSlipRatio);
  const rawFyRatio = pacejkaLatNorm(relaxedSlipAngleRad);
  const combMag = Math.hypot(rawFxRatio * 0.78, rawFyRatio);
  const scale = combMag > 1 ? 1 / combMag : 1;

  const combinedFxN = peakForceN * rawFxRatio * scale;
  const latFloorScale =
    surface === 'grass' || surface === 'gravel' || surface === 'sand' || surface === 'puddle'
      ? 0.30
      : surface === 'dirt'
        ? 0.42
        : 0.54;
  const combinedFyN = peakForceN * rawFyRatio * Math.max(latFloorScale, scale);

  const peakWindowPct = Math.round(Math.max(0, Math.min(100, (1 - Math.abs(tempDiff) / 38) * 100)));

  return {
    gripMult: effectiveMu,
    peakWindowPct,
    wearDelta,
    nextTempC,
    combinedFxN,
    combinedFyN,
    relaxedSlipAngleRad,
    relaxedSlipRatio,
    nextBrakeTempC,
    brakeEfficiency,
  };
}

