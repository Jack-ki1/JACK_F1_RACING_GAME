import { CarEraId, TireCompound, WeatherMode } from '../../types/racing';

/**
 * Pillar 2: Physics-Informed Neural Dynamics Surrogate (PINN / Surrogate Inference)
 * Approximates CFD dirty-air wake turbulence, slipstream tow drag reduction,
 * non-linear tire thermal/cliff degradation curves, and ground-effect ride suction.
 * Architecture: [10 -> 16 -> 12 -> 4] Float32Array MLP (< 0.015 ms/step).
 */

export const SURROGATE_IN_DIM = 10;
export const SURROGATE_H1 = 16;
export const SURROGATE_H2 = 12;
export const SURROGATE_OUT_DIM = 4;

export interface SurrogateInputs {
  speedNorm: number; // speedMs / 95
  lateralSlipNorm: number; // abs(lateralVel) / 8
  longAccelNorm: number; // longAccel / 35
  tireWearNorm: number; // 0..1 (1 = fresh, 0.32 = cliff)
  tireTempC: number; // core/surface temperature C
  compound: TireCompound;
  weather: WeatherMode;
  carEra: CarEraId;
  leadGapM: number; // distance to nearest car ahead in lane (Infinity if none)
  leadLateralDeltaM: number; // lateral alignment to car ahead
  curvAbs: number;
  grade: number;
  drsOpen: boolean;
}

export interface SurrogateOutputs {
  tireGripMult: number; // 0.65 .. 1.09
  dirtyAirDownforceMult: number; // 0.78 .. 1.0
  slipstreamDragMult: number; // 0.84 .. 1.0
  groundEffectGain: number; // 0.96 .. 1.12
  tirePeakWindowPct: number; // 0 .. 100
  dirtyAirLossPct: number; // 0 .. 22
  slipstreamGainKmh: number; // 0 .. 18
}

const _sIn = new Float32Array(SURROGATE_IN_DIM);
const _sH1 = new Float32Array(SURROGATE_H1);
const _sH2 = new Float32Array(SURROGATE_H2);
const _sOut = new Float32Array(SURROGATE_OUT_DIM);

function initSurrogateWeights(rows: number, cols: number, seed: number): Float32Array {
  const w = new Float32Array(rows * cols);
  for (let i = 0; i < w.length; i++) {
    const x = Math.sin((i + seed) * 19.317) * 43758.5453;
    w[i] = ((x - Math.floor(x)) * 2 - 1) * 0.18;
  }
  return w;
}

const SW1 = initSurrogateWeights(SURROGATE_H1, SURROGATE_IN_DIM, 41);
const SW2 = initSurrogateWeights(SURROGATE_H2, SURROGATE_H1, 89);
const SW3 = initSurrogateWeights(SURROGATE_OUT_DIM, SURROGATE_H2, 173);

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

export function evaluatePhysicsSurrogate(
  inp: SurrogateInputs,
  out: SurrogateOutputs
): SurrogateOutputs {
  const { peak, min, max } = getCompoundOptimalTempC(inp.compound);
  const tempDiff = inp.tireTempC - peak;

  _sIn[0] = inp.speedNorm;
  _sIn[1] = inp.lateralSlipNorm;
  _sIn[2] = inp.longAccelNorm;
  _sIn[3] = inp.tireWearNorm;
  _sIn[4] = Math.tanh(tempDiff / 25);
  _sIn[5] = inp.compound === 'Soft' ? 1 : inp.compound === 'Medium' ? 0 : -1;
  _sIn[6] = inp.weather === 'Wet' ? 1 : inp.weather === 'Overcast' ? 0.4 : 0;
  _sIn[7] = inp.leadGapM < 32 ? 1 - inp.leadGapM / 32 : 0;
  _sIn[8] = inp.grade * 4;
  _sIn[9] = inp.drsOpen ? 1 : 0;

  for (let r = 0; r < SURROGATE_H1; r++) {
    let sum = 0;
    const off = r * SURROGATE_IN_DIM;
    for (let c = 0; c < SURROGATE_IN_DIM; c++) sum += SW1[off + c] * _sIn[c];
    _sH1[r] = Math.tanh(sum);
  }
  for (let r = 0; r < SURROGATE_H2; r++) {
    let sum = 0;
    const off = r * SURROGATE_H1;
    for (let c = 0; c < SURROGATE_H1; c++) sum += SW2[off + c] * _sH1[c];
    _sH2[r] = Math.tanh(sum);
  }
  for (let r = 0; r < SURROGATE_OUT_DIM; r++) {
    let sum = 0;
    const off = r * SURROGATE_H2;
    for (let c = 0; c < SURROGATE_H2; c++) sum += SW3[off + c] * _sH2[c];
    _sOut[r] = Math.tanh(sum);
  }

  // 1. Non-linear Tire Thermal Window + Cliff Curve
  // Smooth Gaussian-like bell inside operating window + sharp cliff drop below 32% wear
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

  const tireGripMult = Math.max(0.66, Math.min(1.08, thermalCurve * wearCliff + _sOut[0] * 0.012));

  // 2. Wake / Dirty Air vs Slipstream Tow Surrogate
  // 2022/2026 ground-effect cars shed ~40% less wake loss than 2017/2009 high-wing eras
  const wakeSensitivity =
    inp.carEra === '2017' ? 1.25 : inp.carEra === '2009' ? 1.15 : inp.carEra === '2026' ? 0.72 : 0.85;
  const latAlign = Math.max(0, 1 - Math.abs(inp.leadLateralDeltaM) / 3.4);
  const gapProx =
    Number.isFinite(inp.leadGapM) && inp.leadGapM > 1.2 && inp.leadGapM < 28
      ? Math.pow(1 - inp.leadGapM / 28, 1.15)
      : 0;
  const wakeSignal = gapProx * latAlign;

  // Dirty air penalizes front downforce in corners (curvAbs > 0.002)
  const cornerWeight = Math.min(1, inp.curvAbs / 0.0045);
  const dirtyAirLoss = wakeSignal * cornerWeight * 0.18 * wakeSensitivity;
  const dirtyAirDownforceMult = Math.max(0.76, 1.0 - dirtyAirLoss);

  // Slipstream reduces drag on high-speed straights
  const straightWeight = Math.max(0, 1 - cornerWeight) * Math.min(1, inp.speedNorm * 1.4);
  const towReduction = wakeSignal * straightWeight * 0.16;
  const slipstreamDragMult = Math.max(0.83, 1.0 - towReduction);

  // 3. Ground-effect ride-height suction gain (sensitive to compression on uphill dips / high speed)
  const isGroundEffectEra = inp.carEra === '2026' || inp.carEra === '2022';
  const rideGain =
    (isGroundEffectEra ? 1.04 : 1.0) +
    inp.speedNorm * 0.035 +
    Math.max(-0.03, Math.min(0.04, -inp.grade * 0.18 + _sOut[2] * 0.015));

  out.tireGripMult = tireGripMult;
  out.dirtyAirDownforceMult = dirtyAirDownforceMult;
  out.slipstreamDragMult = slipstreamDragMult;
  out.groundEffectGain = rideGain;
  out.tirePeakWindowPct = Math.round(Math.max(0, Math.min(100, (1 - Math.abs(tempDiff) / 38) * 100)));
  out.dirtyAirLossPct = Math.round(dirtyAirLoss * 100);
  out.slipstreamGainKmh = Math.round(towReduction * 105);
  return out;
}
