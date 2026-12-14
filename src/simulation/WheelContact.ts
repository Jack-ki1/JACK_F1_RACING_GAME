import { SurfaceMaterial, WheelPatchState } from '../domain/vehicleState';
import { resolveWeatherProfile } from '../domain/weather';
import { TRACK_HALF_WIDTH_M } from '../track/TrackAssetSchema';
import { getDesignSampleAtS, TrackDesignData, TrackDesignSample } from '../track/TrackDesign';
import { TrackData, WeatherMode } from '../types/racing';

export interface WheelCornerSampleResult {
  surface: SurfaceMaterial;
  curbLiftM: number;
  inPitCorridor: boolean;
}

export interface PitCorridorEnvelope {
  inPitWindow: boolean;
  isInsidePitCorridor: boolean;
  pitCenterLatM: number;
  pitHalfWidthM: number;
  pitOuterBarrierOffsetM: number;
  isAtPitBox: boolean;
  speedLimitKmh: number;
}

export function classifyWheelSurface(
  lateralOffsetM: number,
  weather: WeatherMode,
  trackCurvature: number,
  s: number,
  designSample?: TrackDesignSample,
  biome?: string
): SurfaceMaterial {
  const halfWidth = designSample
    ? lateralOffsetM < 0
      ? designSample.halfWidthLeftM
      : designSample.halfWidthRightM
    : TRACK_HALF_WIDTH_M;
  const curbWidth = designSample
    ? lateralOffsetM < 0
      ? designSample.curbLeftWidthM
      : designSample.curbRightWidthM
    : 1.15;
  const curbType = designSample
    ? lateralOffsetM < 0
      ? designSample.curbLeftType
      : designSample.curbRightType
    : 'positive_apex';
  const runoffType = designSample
    ? lateralOffsetM < 0
      ? designSample.runoffLeftType
      : designSample.runoffRightType
    : undefined;
  const runoffWidth = designSample
    ? lateralOffsetM < 0
      ? designSample.runoffLeftWidthM
      : designSample.runoffRightWidthM
    : 4.9;

  const absLat = Math.abs(lateralOffsetM);
  const idealOffset = designSample
    ? designSample.racingLineLatM
    : -Math.sign(trackCurvature) * Math.min(3.8, Math.abs(trackCurvature) * 240);
  const distToGroove = Math.abs(lateralOffsetM - idealOffset);

  const wp = resolveWeatherProfile(weather);
  if (absLat <= halfWidth) {
    if (wp.isWet) {
      // Standing water puddles collect along outer edges / low-drainage valleys deterministically
      const puddleWave = Math.sin(s * 0.043) + Math.cos(s * 0.017);
      const baseBias = designSample ? 1.32 - designSample.drainageSlope * 4.5 : 1.25;
      const drainageBias = baseBias + (1.0 - wp.puddleCoverage) * 0.85;
      if (wp.puddleCoverage > 0.15 && absLat > halfWidth * (0.86 - wp.puddleCoverage * 0.2) && puddleWave > drainageBias) {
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
    if (absLat > halfWidth - 1.35 && Math.abs(trackCurvature) > 0.002) {
      return 'rubber';
    }
    return 'asphalt';
  }

  if (absLat <= halfWidth + curbWidth && curbType !== 'none') {
    return 'curb';
  }

  const isDesert = biome === 'desert';
  if (absLat <= halfWidth + curbWidth + runoffWidth) {
    if (runoffType === 'gravel') return isDesert ? 'sand' : 'gravel';
    if (runoffType === 'grass') return isDesert ? 'dirt' : 'grass';
    if (runoffType === 'asphalt' || runoffType === 'street_apron') return 'runoff';
    const inOuterGravelTrap =
      Math.abs(trackCurvature) > 0.0056 && lateralOffsetM * trackCurvature < 0;
    return inOuterGravelTrap ? (isDesert ? 'sand' : 'gravel') : 'runoff';
  }

  if (absLat <= halfWidth + curbWidth + runoffWidth + 1.8) {
    return runoffType === 'street_apron' ? 'runoff' : isDesert ? 'dirt' : 'grass';
  }
  return runoffType === 'street_apron' ? 'runoff' : isDesert ? 'sand' : 'gravel';
}

function wrapRatioDist(a: number, b: number): number {
  let d = b - a;
  if (d < 0) d += 1;
  return d;
}

/**
 * Resolves exact pit-lane corridor containment & widened outer barrier offset from TrackDesign.pitPath.
 */
export function resolvePitCorridorEnvelope(
  design: TrackDesignData | undefined,
  s: number,
  totalLength: number,
  lateralOffsetM: number
): PitCorridorEnvelope {
  const closed: PitCorridorEnvelope = {
    inPitWindow: false,
    isInsidePitCorridor: false,
    pitCenterLatM: 0,
    pitHalfWidthM: 0,
    pitOuterBarrierOffsetM: 0,
    isAtPitBox: false,
    speedLimitKmh: 80,
  };
  if (!design || design.pitPath.length < 2 || totalLength <= 0) {
    return closed;
  }

  const nodes = design.pitPath;
  const t = (((s % totalLength) + totalLength) % totalLength) / totalLength;
  const entryT = nodes[0].sRatio;
  const exitT = nodes[nodes.length - 1].sRatio;

  const span = wrapRatioDist(entryT, exitT);
  const relT = wrapRatioDist(entryT, t);
  if (relT > span) {
    return closed;
  }

  // Find active segment in pitPath (supports wrapping over t = 1.0 -> 0.0)
  let segNodeA = nodes[0];
  let segNodeB = nodes[nodes.length - 1];
  let segAlpha = 0;

  for (let i = 0; i < nodes.length - 1; i++) {
    const a = nodes[i];
    const b = nodes[i + 1];
    const segSpan = wrapRatioDist(a.sRatio, b.sRatio);
    const localPos = wrapRatioDist(a.sRatio, t);
    if (localPos <= segSpan + 1e-6) {
      segNodeA = a;
      segNodeB = b;
      segAlpha = segSpan > 1e-5 ? Math.max(0, Math.min(1, localPos / segSpan)) : 0;
      break;
    }
  }

  const pitCenterLatM =
    segNodeA.lateralOffsetM + (segNodeB.lateralOffsetM - segNodeA.lateralOffsetM) * segAlpha;
  const pitWidthM = segNodeA.widthM + (segNodeB.widthM - segNodeA.widthM) * segAlpha;
  const pitHalfWidthM = pitWidthM * 0.55;
  const boxNode = nodes.find((n) => n.isBox) ?? nodes[Math.floor(nodes.length * 0.5)];
  const boxDistM = Math.min(wrapRatioDist(boxNode.sRatio, t), wrapRatioDist(t, boxNode.sRatio)) * totalLength;

  const distToPitCenter = Math.abs(lateralOffsetM - pitCenterLatM);
  const sameSide = lateralOffsetM * design.pitSide > 0;
  const isInsidePitCorridor = sameSide && distToPitCenter <= pitHalfWidthM + 1.1;
  const pitOuterBarrierOffsetM = Math.abs(pitCenterLatM) + pitHalfWidthM + 1.25;

  return {
    inPitWindow: true,
    isInsidePitCorridor,
    pitCenterLatM,
    pitHalfWidthM,
    pitOuterBarrierOffsetM,
    isAtPitBox: isInsidePitCorridor && boxDistM < 12,
    speedLimitKmh: segNodeA.speedLimitKmh,
  };
}

/**
 * Evaluates an individual tire contact patch (FL/FR/RL/RR) at its true world lateral/longitudinal offset,
 * returning exact surface material and profiled curb vertical lift + serrated rumble height.
 */
export function evaluateWheelCornerSurface(params: {
  track: TrackData;
  carS: number;
  carLateralOffsetM: number;
  headingErrRad: number;
  localOffsetForwardM: number;
  localOffsetRightM: number;
  weather: WeatherMode;
  curvature: number;
  biome?: string;
  out: WheelCornerSampleResult;
}): void {
  const {
    track,
    carS,
    carLateralOffsetM,
    headingErrRad,
    localOffsetForwardM,
    localOffsetRightM,
    weather,
    curvature,
    biome,
    out,
  } = params;

  const cosH = Math.cos(headingErrRad);
  const sinH = Math.sin(headingErrRad);

  // Car +heading turns toward +X_local (-trackRight), so +localOffsetForwardM shifts -sinH in trackRight
  const wheelDs = localOffsetForwardM * cosH + localOffsetRightM * sinH;
  const wheelDLat = localOffsetRightM * cosH - localOffsetForwardM * sinH;

  const wheelS =
    (((carS + wheelDs) % track.totalLength) + track.totalLength) % track.totalLength;
  const wheelLat = carLateralOffsetM + wheelDLat;

  const dsgn = track.design ? getDesignSampleAtS(track, wheelS) : undefined;
  const pitEnv = resolvePitCorridorEnvelope(track.design, wheelS, track.totalLength, wheelLat);

  if (pitEnv.isInsidePitCorridor) {
    out.surface = 'asphalt';
    out.curbLiftM = 0;
    out.inPitCorridor = true;
    return;
  }

  const surface = classifyWheelSurface(wheelLat, weather, curvature, wheelS, dsgn, biome);
  out.surface = surface;
  out.inPitCorridor = false;

  if (surface === 'curb' && dsgn) {
    const isLeft = wheelLat < 0;
    const hw = isLeft ? dsgn.halfWidthLeftM : dsgn.halfWidthRightM;
    const cw = isLeft ? dsgn.curbLeftWidthM : dsgn.curbRightWidthM;
    const ch = isLeft ? dsgn.curbLeftHeightM : dsgn.curbRightHeightM;
    const cType = isLeft ? dsgn.curbLeftType : dsgn.curbRightType;
    const intoCurb = Math.max(0, Math.min(1, (Math.abs(wheelLat) - hw) / Math.max(0.25, cw)));
    // Bevelled trapezoid + subtle 1.1m periodic serration rumble + sausage peak near middle
    const ramp = intoCurb < 0.25 ? intoCurb / 0.25 : intoCurb > 0.85 ? (1 - intoCurb) / 0.15 : 1;
    const serration =
      cType === 'sausage'
        ? Math.max(0, Math.sin(wheelS * 1.45)) * 0.042
        : Math.abs(Math.sin(wheelS * 3.8)) * 0.011;
    out.curbLiftM = Math.max(0, ch * ramp + serration);
  } else if (surface === 'sand') {
    out.curbLiftM = Math.sin(wheelS * 4.4 + wheelLat * 2.8) * 0.022;
  } else if (surface === 'gravel') {
    out.curbLiftM = Math.sin(wheelS * 5.2 + wheelLat * 3.1) * 0.018;
  } else if (surface === 'dirt') {
    out.curbLiftM = Math.sin(wheelS * 3.6 + wheelLat * 2.5) * 0.015;
  } else if (surface === 'grass') {
    out.curbLiftM = Math.sin(wheelS * 3.1 + wheelLat * 2.4) * 0.012;
  } else {
    out.curbLiftM = 0;
  }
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
