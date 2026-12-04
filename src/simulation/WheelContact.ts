import { SurfaceMaterial, WheelPatchState } from '../domain/vehicleState';
import { TRACK_HALF_WIDTH_M } from '../track/TrackAssetSchema';
import { WeatherMode } from '../types/racing';

export function classifyWheelSurface(
  lateralOffsetM: number,
  weather: WeatherMode,
  trackCurvature: number,
  s: number
): SurfaceMaterial {
  const absLat = Math.abs(lateralOffsetM);
  const idealOffset = -Math.sign(trackCurvature) * Math.min(3.8, Math.abs(trackCurvature) * 240);
  const distToGroove = Math.abs(lateralOffsetM - idealOffset);

  if (absLat <= TRACK_HALF_WIDTH_M) {
    if (weather === 'Wet') {
      // Standing water puddles collect along outer edges / low-curvature valleys deterministically
      const puddleWave = Math.sin(s * 0.043) + Math.cos(s * 0.017);
      if (absLat > TRACK_HALF_WIDTH_M * 0.72 && puddleWave > 1.25) {
        return 'puddle';
      }
      if (distToGroove < 1.65) {
        return 'wet_line';
      }
      return 'asphalt';
    }
    if (distToGroove < 1.55) {
      return 'groove';
    }
    if (absLat > TRACK_HALF_WIDTH_M - 1.35 && Math.abs(trackCurvature) > 0.002) {
      return 'rubber';
    }
    return 'asphalt';
  }

  if (absLat <= TRACK_HALF_WIDTH_M + 1.15) {
    return 'curb';
  }
  const inOuterGravelTrap =
    Math.abs(trackCurvature) > 0.0056 && lateralOffsetM * trackCurvature < 0;
  if (absLat <= TRACK_HALF_WIDTH_M + 4.9) {
    return inOuterGravelTrap ? 'gravel' : 'runoff';
  }
  if (absLat <= TRACK_HALF_WIDTH_M + 6.4) {
    return 'grass';
  }
  return 'gravel';
}

/**
 * Distributes sprung mass + aerodynamic downforce + longitudinal/lateral load transfer
 * across the 4 contact patches [FL, FR, RL, RR].
 */
export function updateFourWheelLoads(params: {
  wheels: [WheelPatchState, WheelPatchState, WheelPatchState, WheelPatchState];
  massKg: number;
  frontDownforceN: number;
  rearDownforceN: number;
  longAccelMs2: number;
  latAccelMs2: number;
  wheelbaseM: number;
  trackWidthM: number;
  antiRollStiffness: number; // 1..10
}): void {
  const {
    wheels,
    massKg,
    frontDownforceN,
    rearDownforceN,
    longAccelMs2,
    latAccelMs2,
    wheelbaseM,
    trackWidthM,
    antiRollStiffness,
  } = params;

  const g = 9.81;
  const cogHeightM = 0.31;
  const frontStaticWeight = massKg * g * 0.46;
  const rearStaticWeight = massKg * g * 0.54;

  // Longitudinal load transfer: braking pushes weight onto front axle
  const longTransferN = (massKg * longAccelMs2 * cogHeightM) / Math.max(2.4, wheelbaseM);
  const frontAxleLoadN = Math.max(600, frontStaticWeight + frontDownforceN - longTransferN);
  const rearAxleLoadN = Math.max(600, rearStaticWeight + rearDownforceN + longTransferN);

  // Lateral load transfer split by anti-roll stiffness bias
  const totalLatTransferN = (massKg * latAccelMs2 * cogHeightM) / Math.max(1.2, trackWidthM * 2);
  const arbFrontRatio = 0.44 + (antiRollStiffness / 10) * 0.14;
  const frontLatDeltaN = totalLatTransferN * arbFrontRatio;
  const rearLatDeltaN = totalLatTransferN * (1 - arbFrontRatio);

  // Right turn -> positive lateral accel -> loads left wheels (FL, RL) more
  const minWheelN = 180;
  const flLoad = Math.max(minWheelN, frontAxleLoadN * 0.5 + frontLatDeltaN);
  const frLoad = Math.max(minWheelN, frontAxleLoadN * 0.5 - frontLatDeltaN);
  const rlLoad = Math.max(minWheelN, rearAxleLoadN * 0.5 + rearLatDeltaN);
  const rrLoad = Math.max(minWheelN, rearAxleLoadN * 0.5 - rearLatDeltaN);

  const suspSpringK = 195000;
  wheels[0].normalLoadN = flLoad;
  wheels[1].normalLoadN = frLoad;
  wheels[2].normalLoadN = rlLoad;
  wheels[3].normalLoadN = rrLoad;

  for (let i = 0; i < 4; i++) {
    wheels[i].suspensionCompressionM = Math.max(0.002, Math.min(0.055, wheels[i].normalLoadN / suspSpringK));
  }
}
