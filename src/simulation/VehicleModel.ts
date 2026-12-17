import { getCarEraSpec } from '../data/cars';
import { getEraRuleset } from '../domain/rulesets';
import {
  createInitialDamage,
  createInitialWheels,
  DriverControlCommand,
  VehicleAuthoritativeState,
} from '../domain/vehicleState';
import { interpolateTrackSample, TRACK_HALF_WIDTH_M } from '../track/TrackAssetSchema';
import { getDesignSampleAtS } from '../track/TrackDesign';
import { TrackProjectionResult, TrackSpatialIndex } from '../track/TrackSpatialIndex';
import {
  AssistLevel,
  CarEraId,
  CarTuningSetup,
  RaceFlagState,
  TireCompound,
  TrackData,
  WeatherMode,
} from '../types/racing';
import { evaluateAero } from './AeroModel';
import { CollisionEvent, resolveBarrierCollision } from './CollisionWorld';
import {
  DEFAULT_HANDLING_TUNING,
  HandlingTuning,
  resolveStabDamping,
  resolveTcCap,
} from './HandlingTuning';
import { stepPowertrain } from './Powertrain';
import { evaluateTirePatch } from './TireModel';
import {
  classifyWheelSurface,
  evaluateWheelCornerSurface,
  resolvePitCorridorEnvelope,
  updateFourWheelLoads,
  WheelCornerSampleResult,
} from './WheelContact';

export interface VehicleStepContext {
  track: TrackData;
  spatialIndex: TrackSpatialIndex;
  weather: WeatherMode;
  setup: CarTuningSetup;
  stabilityAssist: AssistLevel;
  trackRubberLevel: number;
  flagState: RaceFlagState;
  raceStarted: boolean;
  leadGapM: number;
  leadLateralDeltaM: number;
  inDrsZone: boolean;
  drsEligible: boolean;
  pitSpeedLimitMs: number;
  downforceBias?: number;
  aeroDragScale?: number;
  powertrainScale?: number;
  tireWearScale?: number;
  speedBonusKmh?: number;
  mechanicalGripScale?: number;
  brakeForceScale?: number;
  handlingTuning?: HandlingTuning;
  biome?: string;
  absEnabled?: boolean;
  tractionControl?: AssistLevel;
}

const _pos = { x: 0, y: 0, z: 0 };
const _tan = { x: 0, y: 0, z: 1 };
const _right = { x: 1, y: 0, z: 0 };
const _proj: TrackProjectionResult = {
  s: 0,
  progressT: 0,
  sampleIndex: 0,
  lateralOffsetM: 0,
  verticalDeltaM: 0,
  distSqXZ: 0,
  surfaceY: 0,
};
const _wheelCornerScratch: WheelCornerSampleResult = {
  surface: 'asphalt',
  curbLiftM: 0,
  inPitCorridor: false,
};

function normalizeAngle(rad: number): number {
  let a = rad;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

export function createVehicleState(params: {
  id: string;
  name: string;
  color: string;
  isPlayer: boolean;
  eraId: CarEraId;
  compound: TireCompound;
  track: TrackData;
  startS: number;
  startLateralOffsetM: number;
}): VehicleAuthoritativeState {
  const { id, name, color, isPlayer, eraId, compound, track, startS, startLateralOffsetM } = params;
  const rules = getEraRuleset(eraId);
  const curv = interpolateTrackSample(track, startS, _pos, _tan, _right);
  void curv;
  const heading = Math.atan2(_tan.x, _tan.z);
  const x = _pos.x + _right.x * startLateralOffsetM;
  const y = _pos.y;
  const z = _pos.z + _right.z * startLateralOffsetM;

  return {
    id,
    name,
    color,
    isPlayer,
    eraId,
    x,
    y,
    z,
    prevX: x,
    prevY: y,
    prevZ: z,
    heading,
    prevHeading: heading,
    pitch: 0,
    roll: 0,
    vx: 0,
    vz: 0,
    forwardSpeedMs: 0,
    lateralSpeedMs: 0,
    yawRateRadS: 0,
    s: ((startS % track.totalLength) + track.totalLength) % track.totalLength,
    progressT: (((startS % track.totalLength) + track.totalLength) % track.totalLength) / track.totalLength,
    lateralOffsetM: startLateralOffsetM,
    lapNumber: 1,
    totalDistance: 0,
    gear: 1,
    rpmRatio: 0.25,
    clutchEngagement: 0.5,
    ersEnergy: rules.ersMaxCapacity,
    ersActive: false,
    drsAvailable: false,
    drsOpen: false,
    tireCompound: compound,
    tireWear: 1,
    tireTempC: 72,
    wheels: createInitialWheels(),
    surface: 'asphalt',
    onCurb: false,
    offTrack: false,
    dirtyAirLossPct: 0,
    slipstreamGainKmh: 0,
    activeAeroMode: 'Z',
    aquaplaningNorm: 0,
    rideHeightMm: 28,
    aeroBalancePct: 41.5,
    floorStallFactor: 0,
    peakBrakeTempC: 260,
    normLoadVariance: 0,
    damage: createInitialDamage(),
    pitting: false,
    inPitLane: false,
    pitTimerSec: 0,
    pitStopCount: 0,
    pitLimiterActive: false,
    finished: false,
    finishTimeMs: null,
    lastCollisionCooldown: 0,
  };
}

/**
 * Shared reduced-order 4-wheel vehicle dynamics step used by BOTH Player and AI rivals.
 * Guaranteed deterministic for a fixed dt (1/120 s) and zero heap allocations on hot path.
 */
export function stepVehicleDynamics(
  car: VehicleAuthoritativeState,
  cmd: DriverControlCommand,
  ctx: VehicleStepContext,
  dt: number
): CollisionEvent | null {
  car.prevX = car.x;
  car.prevY = car.y;
  car.prevZ = car.z;
  car.prevHeading = car.heading;
  if (car.lastCollisionCooldown > 0) {
    car.lastCollisionCooldown = Math.max(0, car.lastCollisionCooldown - dt);
  }

  const rules = getEraRuleset(car.eraId);
  const eraSpec = getCarEraSpec(car.eraId);
  const setup = ctx.setup;

  const boost = Boolean(cmd.boost);
  const effectiveThrottle = boost ? 1 : Math.max(0, Math.min(1, cmd.throttle));
  const effectiveBrake = Math.max(0, Math.min(1, cmd.brake));
  const steerInput = Math.max(-1, Math.min(1, cmd.steer));

  // Track frame at current s
  const curv = interpolateTrackSample(ctx.track, car.s, _pos, _tan, _right);
  const grade = _tan.y;

  // If pitting in box, hold car stationary at pit slot while pit crew timer runs
  if (car.pitting) {
    car.vx = 0;
    car.vz = 0;
    car.forwardSpeedMs = 0;
    car.lateralSpeedMs = 0;
    car.yawRateRadS = 0;
    car.ersActive = false;
    car.drsOpen = false;
    return null;
  }

  // Forward/right unit vectors of vehicle chassis in XZ plane
  const fwdX = Math.sin(car.heading);
  const fwdZ = Math.cos(car.heading);
  const latX = Math.cos(car.heading);
  const latZ = -Math.sin(car.heading);

  const vLong = car.vx * fwdX + car.vz * fwdZ;
  const vLat = car.vx * latX + car.vz * latZ;

  // DRS gating: strictly era-regulated + DRS zone + eligibility + braking closes DRS automatically
  car.drsAvailable = rules.hasDrsZones && ctx.inDrsZone && ctx.drsEligible && !car.offTrack;
  if (!car.drsAvailable || effectiveBrake > 0.15) {
    car.drsOpen = false;
  } else if (cmd.drsRequest) {
    car.drsOpen = true;
  }

  const hTuning = ctx.handlingTuning ?? DEFAULT_HANDLING_TUNING;
  const activeAeroMode: 'Z' | 'X' =
    rules.hasZXActiveAero &&
    (car.drsOpen ||
      (vLong > 42 &&
        Math.abs(steerInput) < 0.16 &&
        effectiveBrake < 0.08 &&
        !car.offTrack &&
        Math.abs(curv) < 0.0022))
      ? 'X'
      : 'Z';
  car.activeAeroMode = activeAeroMode;

  // Aerodynamics
  const aero = evaluateAero({
    eraId: car.eraId,
    setup,
    forwardSpeedMs: vLong,
    lateralSpeedMs: vLat,
    curvAbs: Math.abs(curv),
    grade,
    drsOpen: car.drsOpen,
    leadGapM: ctx.leadGapM,
    leadLateralDeltaM: ctx.leadLateralDeltaM,
    frontWingDamageLoss: car.damage.frontWingLoss,
    floorDamageLoss: car.damage.floorLoss,
    downforceBias: ctx.downforceBias,
    prevFloorStallFactor: car.floorStallFactor,
    aeroDownforceScale: hTuning.aeroDownforceScale,
    aeroDragScale: ctx.aeroDragScale,
    activeAeroMode,
  });

  car.dirtyAirLossPct = aero.dirtyAirLossPct;
  car.slipstreamGainKmh = aero.slipstreamGainKmh;
  car.rideHeightMm = aero.effectiveRideHeightMm;
  car.aeroBalancePct = aero.aeroBalancePct;
  car.floorStallFactor = aero.floorStallFactor;

  // Flag & pit lane speed limit cap
  let speedCapMs = (rules.maxSpeedKmh + (ctx.speedBonusKmh ?? 0) + (boost ? 160 : 0)) / 3.6;
  car.pitLimiterActive = car.inPitLane && !car.pitting;
  let powertrainCapMs = speedCapMs;
  if (car.pitLimiterActive) {
    powertrainCapMs = Math.min(powertrainCapMs, ctx.pitSpeedLimitMs);
  }
  if (ctx.flagState === 'SC' || ctx.flagState === 'VSC') {
    const flagCap = ctx.flagState === 'SC' ? 42 : 52;
    speedCapMs = Math.min(speedCapMs, flagCap);
    powertrainCapMs = Math.min(powertrainCapMs, flagCap);
  }

  // Brake long-press -> Reverse gear engagement once slowed/stopped
  const prevHold = car.reverseHoldSec ?? 0;
  let reverseActive = false;
  if (effectiveThrottle > 0.1) {
    car.reverseHoldSec = 0;
    reverseActive = false;
  } else if (car.gear === -1 && (vLong < -0.35 || effectiveBrake > 0.15)) {
    car.reverseHoldSec = Math.max(0.24, prevHold);
    reverseActive = true;
  } else if (vLong <= 0.6 && effectiveBrake > 0.25) {
    const nextHold = prevHold + dt;
    car.reverseHoldSec = nextHold;
    reverseActive = nextHold >= 0.22;
  } else {
    car.reverseHoldSec = 0;
    reverseActive = false;
  }

  // Powertrain
  const pt = stepPowertrain({
    eraId: car.eraId,
    speedMs: vLong,
    throttle: effectiveThrottle,
    boost,
    brake: effectiveBrake,
    ersRequest: cmd.ersDeploy,
    ersMode: setup.ersMode,
    gearRatioPreset: setup.gearRatio,
    currentGear: car.gear,
    currentErsEnergy: car.ersEnergy,
    speedCapMs: powertrainCapMs,
    powertrainScale: ctx.powertrainScale,
    reverseActive,
    dt,
  });
  car.gear = pt.gear;
  car.rpmRatio = pt.rpmRatio;
  car.ersActive = pt.ersActive;
  car.ersEnergy = pt.nextErsEnergy;
  car.clutchEngagement = pt.clutchEngagement;

  // Estimate instantaneous longitudinal & lateral g for 4-wheel weight transfer
  const estLongAccel = (pt.driveForceN - effectiveBrake * 13500 - aero.totalDragForceN) / rules.massKg;
  const estLatAccel = Math.max(-38, Math.min(38, vLong * car.yawRateRadS));

  updateFourWheelLoads({
    wheels: car.wheels,
    massKg: rules.massKg,
    frontDownforceN: aero.frontDownforceN,
    rearDownforceN: aero.rearDownforceN,
    longAccelMs2: estLongAccel,
    latAccelMs2: estLatAccel,
    wheelbaseM: rules.wheelbaseM,
    trackWidthM: rules.trackWidthM,
    antiRollStiffness: setup.antiRollStiffness,
  });

  // Classify surface & profiled curb lift independently for each of the 4 wheel contact patches [FL, FR, RL, RR]
  const designSample = ctx.track.design ? getDesignSampleAtS(ctx.track, car.s) : undefined;
  const centerSurface = classifyWheelSurface(
    car.lateralOffsetM,
    ctx.weather,
    curv,
    car.s,
    designSample,
    ctx.biome
  );
  const trackHeading = Math.atan2(_tan.x, _tan.z);
  const headingErrRad = normalizeAngle(car.heading - trackHeading);
  const halfWb = rules.wheelbaseM * 0.5;
  const halfTrack = rules.trackWidthM * 0.5;

  let anyWheelOnCurb = false;
  let offTrackWheelCount = 0;
  let pitCorridorWheels = 0;
  let totalCurbLiftM = 0;
  let leftCurbLiftM = 0;
  let rightCurbLiftM = 0;
  let frontCurbLiftM = 0;
  let rearCurbLiftM = 0;

  // Speed-sensitive front lock keeps straights calm and medium corners linear while delivering full high-speed authority
  const sNorm = Math.abs(vLong) / hTuning.speedSteerRefMs;
  const speedSteerTaper =
    1 / (1 + sNorm * hTuning.speedSteerTaperLinear + sNorm * sNorm * hTuning.speedSteerTaperQuad);
  const steerAngleRad =
    (steerInput * hTuning.steerMaxRad * rules.steerGain * speedSteerTaper) + car.damage.suspensionBend;

  const absSpeed = Math.max(2.5, Math.abs(vLong));
  const frontSlipAngle =
    steerAngleRad - Math.atan2(vLat + car.yawRateRadS * halfWb, absSpeed);
  const rearSlipAngle = -Math.atan2(vLat - car.yawRateRadS * halfWb, absSpeed);

  // Longitudinal slip ratio derived from powertrain torque vs driven axle normal load (FWD/AWD/RWD)
  const brakeBiasFront = setup.brakeBiasPct / 100;
  const absEnabled = ctx.absEnabled ?? true;
  const lockupPenalty =
    !absEnabled && effectiveBrake > 0.72 && vLong > 14
      ? ((effectiveBrake - 0.72) / 0.28) * 0.28
      : 0;
  const driveFrontSplit = rules.driveLayout === 'FWD' ? 1.0 : rules.driveLayout === 'AWD' ? 0.34 : 0.0;
  const driveRearSplit = 1.0 - driveFrontSplit;
  const frontAxleLoad = car.wheels[0].normalLoadN + car.wheels[1].normalLoadN;
  const rearAxleLoad = car.wheels[2].normalLoadN + car.wheels[3].normalLoadN;
  const tcCap = resolveTcCap(hTuning, ctx.tractionControl ?? ctx.stabilityAssist);
  const frontDriveDemand =
    pt.driveForceN > 0 && driveFrontSplit > 0
      ? Math.min(tcCap, (pt.driveForceN * driveFrontSplit) / (Math.max(2200, frontAxleLoad) * 1.32))
      : 0;
  const rearDriveDemand =
    pt.driveForceN > 0 && driveRearSplit > 0
      ? Math.min(tcCap, (pt.driveForceN * driveRearSplit) / (Math.max(2500, rearAxleLoad) * 1.38))
      : 0;
  const frontLongCmd =
    frontDriveDemand - effectiveBrake * brakeBiasFront * 0.52 - lockupPenalty * brakeBiasFront;
  const rearLongCmd =
    rearDriveDemand -
    effectiveBrake * (1 - brakeBiasFront) * 0.52 -
    lockupPenalty * (1 - brakeBiasFront) -
    (cmd.handbrake ? 0.55 : 0);

  let totalFx = 0;
  let totalBrakeFxN = 0;
  let totalFyFront = 0;
  let totalFyRear = 0;
  let avgTemp = 0;
  let wearAccum = 0;
  let maxAqua = 0;
  let peakBrakeTempC = 0;
  let brakeEffAccum = 0;
  let loadSum = 0;

  for (let w = 0; w < 4; w++) {
    const wp = car.wheels[w];
    const isFront = w < 2;
    const isRight = w === 1 || w === 3;
    evaluateWheelCornerSurface({
      track: ctx.track,
      carS: car.s,
      carLateralOffsetM: car.lateralOffsetM,
      headingErrRad,
      localOffsetForwardM: isFront ? halfWb : -halfWb,
      localOffsetRightM: isRight ? halfTrack : -halfTrack,
      weather: ctx.weather,
      curvature: curv,
      biome: ctx.biome,
      out: _wheelCornerScratch,
    });

    wp.surface = _wheelCornerScratch.surface;
    wp.bumpOffsetM = _wheelCornerScratch.curbLiftM;
    totalCurbLiftM += _wheelCornerScratch.curbLiftM;
    if (isRight) rightCurbLiftM += _wheelCornerScratch.curbLiftM * 0.5;
    else leftCurbLiftM += _wheelCornerScratch.curbLiftM * 0.5;
    if (isFront) frontCurbLiftM += _wheelCornerScratch.curbLiftM * 0.5;
    else rearCurbLiftM += _wheelCornerScratch.curbLiftM * 0.5;

    if (wp.surface === 'curb') anyWheelOnCurb = true;
    if (
      wp.surface === 'gravel' ||
      wp.surface === 'sand' ||
      wp.surface === 'grass' ||
      wp.surface === 'dirt' ||
      wp.surface === 'runoff'
    ) {
      offTrackWheelCount++;
    }
    if (_wheelCornerScratch.inPitCorridor) pitCorridorWheels++;

    wp.slipAngleRad = isFront ? frontSlipAngle : rearSlipAngle;
    wp.slipRatio = isFront ? frontLongCmd : rearLongCmd;
    const brakeScale = ctx.brakeForceScale ?? 1;
    const wheelBrakeCmd =
      effectiveBrake > 0.01
        ? effectiveBrake * brakeScale * (isFront ? brakeBiasFront * 1.45 : (1 - brakeBiasFront) * 1.45)
        : 0;

    const tireWearScale = ctx.tireWearScale ?? 1.0;
    const tireRes = evaluateTirePatch(
      car.tireCompound,
      car.eraId,
      ctx.weather,
      wp.surface,
      wp.tempC,
      wp.wear,
      wp.normalLoadN,
      wp.slipAngleRad,
      wp.slipRatio,
      Math.abs(vLong),
      ctx.trackRubberLevel,
      !isFront && car.damage.punctureActive,
      dt,
      {
        relaxedSlipAngleRad: wp.relaxedSlipAngleRad,
        relaxedSlipRatio: wp.relaxedSlipRatio,
        brakeTempC: wp.brakeTempC,
        brakeCmd: wheelBrakeCmd,
        tirePeakGripScale: hTuning.tirePeakGripScale,
        innerTempC: wp.innerTempC,
        midTempC: wp.midTempC,
        outerTempC: wp.outerTempC,
        isRightWheel: isRight,
      }
    );

    wp.tempC = tireRes.nextTempC;
    wp.innerTempC = tireRes.nextInnerTempC;
    wp.midTempC = tireRes.nextMidTempC;
    wp.outerTempC = tireRes.nextOuterTempC;
    wp.aquaplaningNorm = tireRes.aquaplaningNorm;
    if (tireRes.aquaplaningNorm > maxAqua) maxAqua = tireRes.aquaplaningNorm;
    wp.wear = Math.max(0.05, wp.wear - tireRes.wearDelta * tireWearScale);
    wp.relaxedSlipAngleRad = tireRes.relaxedSlipAngleRad;
    wp.relaxedSlipRatio = tireRes.relaxedSlipRatio;
    wp.brakeTempC = tireRes.nextBrakeTempC;
    const gripScale = ctx.mechanicalGripScale ?? 1;
    wp.lateralForceN = tireRes.combinedFyN * gripScale;
    wp.longitudinalForceN = tireRes.combinedFxN * gripScale;

    const baseOmega = vLong / Math.max(0.28, isFront ? eraSpec.wheelRadiusFront : eraSpec.wheelRadiusRear);
    if (effectiveBrake > 0.72 && vLong > 14) {
      wp.wheelOmega = absEnabled
        ? baseOmega * (0.88 + 0.06 * Math.sin(car.totalDistance * 1.4 + w))
        : baseOmega * 0.28;
    } else {
      wp.wheelOmega = baseOmega;
    }

    if (wp.brakeTempC > peakBrakeTempC) peakBrakeTempC = wp.brakeTempC;
    brakeEffAccum += tireRes.brakeEfficiency * 0.25;
    loadSum += wp.normalLoadN;
    avgTemp += wp.tempC * 0.25;
    wearAccum += wp.wear * 0.25;
    if (wp.longitudinalForceN < 0) {
      totalBrakeFxN += -wp.longitudinalForceN;
    }
    if (isFront) {
      totalFyFront += wp.lateralForceN;
      if (driveFrontSplit > 0) totalFx += wp.longitudinalForceN * driveFrontSplit;
    } else {
      totalFyRear += wp.lateralForceN;
      if (driveRearSplit > 0) totalFx += wp.longitudinalForceN * driveRearSplit;
    }
  }
  car.aquaplaningNorm = maxAqua;

  car.surface = pitCorridorWheels >= 2 ? 'asphalt' : centerSurface;
  car.onCurb = anyWheelOnCurb || centerSurface === 'curb';
  const offEdgeBound = designSample
    ? (car.lateralOffsetM < 0 ? designSample.halfWidthLeftM : designSample.halfWidthRightM) + 0.65
    : TRACK_HALF_WIDTH_M + 0.65;
  car.offTrack =
    !car.inPitLane &&
    pitCorridorWheels < 2 &&
    (Math.abs(car.lateralOffsetM) > offEdgeBound || offTrackWheelCount >= 3);

  const meanLoad = Math.max(1, loadSum * 0.25);
  let loadSqDiff = 0;
  for (let w = 0; w < 4; w++) {
    const diff = car.wheels[w].normalLoadN - meanLoad;
    loadSqDiff += diff * diff;
  }
  car.normLoadVariance = Math.round((Math.sqrt(loadSqDiff * 0.25) / meanLoad) * 1000) / 10;
  car.peakBrakeTempC = Math.round(peakBrakeTempC);
  car.tireTempC = avgTemp;
  car.tireWear = Math.max(0.05, wearAccum);

  // Combine drivetrain + wheel-grip-limited carbon braking + aero drag + rolling resistance
  const caliperTorqueCapN = effectiveBrake * 26500 * brakeEffAccum;
  const brakeForceN =
    pt.gear === -1
      ? effectiveThrottle > 0.1 && vLong < -0.25
        ? -effectiveThrottle * 14500
        : 0
      : vLong > 0.3
        ? Math.min(caliperTorqueCapN, totalBrakeFxN * brakeEffAccum)
        : vLong < -0.3
          ? -effectiveThrottle * 14500
          : 0;
  const s0 = car.wheels[0].surface;
  const s2 = car.wheels[2].surface;
  const worstOffSurface =
    s0 === 'sand' || s2 === 'sand'
      ? 'sand'
      : s0 === 'gravel' || s2 === 'gravel'
        ? 'gravel'
        : s0 === 'dirt' || s2 === 'dirt'
          ? 'dirt'
          : s0 === 'grass' || s2 === 'grass'
            ? 'grass'
            : car.surface;
  const offDragN =
    worstOffSurface === 'sand'
      ? 3100
      : worstOffSurface === 'gravel'
        ? 2500
        : worstOffSurface === 'dirt'
          ? 1350
          : worstOffSurface === 'grass'
            ? 1250
            : 140;
  const rollingResistN = vLong * 18 + Math.sign(vLong) * offDragN;
  const gradeGravityN = -rules.massKg * 9.81 * grade * hTuning.gradeGravityFactor;

  // Traction-clamped drive force respects tire grip ceiling without bogging out of corners or reverse
  const tractionCeiling = Math.max(
    hTuning.tractionFloorN,
    Math.abs(totalFx) * hTuning.tractionFxMult + hTuning.tractionHeadroomN
  );
  const tractionLimitedDrive =
    pt.driveForceN < 0
      ? -Math.min(-pt.driveForceN, tractionCeiling)
      : Math.min(pt.driveForceN, tractionCeiling);
  const netLongForceN =
    tractionLimitedDrive - pt.engineBrakeForceN - brakeForceN - aero.totalDragForceN - rollingResistN + gradeGravityN;

  // Stability assist damps sideways drift and ONLY excess yaw beyond steering demand (so steady cornering stays crisp)
  const stabDamping = resolveStabDamping(hTuning, ctx.stabilityAssist);
  const latDriftDamp =
    (stabDamping * hTuning.lateralDamperStabMult + hTuning.lateralDamperBaseline) * rules.massKg;
  const netLatForceN = totalFyFront + totalFyRear - vLat * latDriftDamp;

  const rearLeverage = 1.03 + (setup.diffLockPct - 60) * 0.002;
  const yawTorqueNm =
    (totalFyFront * halfWb - totalFyRear * halfWb * rearLeverage) * hTuning.yawTorqueScale;
  const yawInertia = rules.massKg * 1.62;
  const maxGripYaw = hTuning.maxGripYawFactor / Math.max(10, Math.abs(vLong));
  const rawSteerYaw = (vLong * Math.tan(steerAngleRad)) / Math.max(2.4, rules.wheelbaseM);
  const desiredYawRate = Math.max(-maxGripYaw, Math.min(maxGripYaw, rawSteerYaw));
  const excessYaw = car.yawRateRadS - desiredYawRate;
  const baseYawDamp =
    (hTuning.baseYawDamp + stabDamping * hTuning.stabYawDampMult + (Math.abs(vLong) < 8 ? 2.5 : 0)) *
    car.yawRateRadS;
  const excessYawDamp =
    (hTuning.excessYawDampBase + stabDamping * hTuning.excessYawDampStabMult) *
    hTuning.kinematicYawTargetWeight *
    excessYaw;
  car.yawRateRadS += (yawTorqueNm / yawInertia - baseYawDamp - excessYawDamp) * dt;
  car.yawRateRadS = Math.max(-3.2, Math.min(3.2, car.yawRateRadS));

  // Integrate local velocities -> rotate into world XZ -> advance position
  let nextVLong = vLong + (netLongForceN / rules.massKg) * dt;
  let nextVLat = vLat + (netLatForceN / rules.massKg) * dt;

  // Low-speed numerical stability & stop clamping (do not clamp when reverse gear is engaged)
  if (pt.gear !== -1 && Math.abs(nextVLong) < 0.08 && effectiveThrottle < 0.02 && effectiveBrake > 0.1) {
    nextVLong = 0;
  }
  if (Math.abs(nextVLong) < 0.25) {
    nextVLat *= 0.85;
  }
  nextVLong = Math.max(-16, Math.min(speedCapMs, nextVLong));
  if (car.pitLimiterActive && nextVLong > ctx.pitSpeedLimitMs) {
    nextVLong = Math.max(ctx.pitSpeedLimitMs, nextVLong - 18 * dt);
  }

  car.heading = normalizeAngle(car.heading + car.yawRateRadS * dt);
  const newFwdX = Math.sin(car.heading);
  const newFwdZ = Math.cos(car.heading);
  const newLatX = Math.cos(car.heading);
  const newLatZ = -Math.sin(car.heading);

  car.vx = newFwdX * nextVLong + newLatX * nextVLat;
  car.vz = newFwdZ * nextVLong + newLatZ * nextVLat;
  car.forwardSpeedMs = nextVLong;
  car.lateralSpeedMs = nextVLat;

  car.x += car.vx * dt;
  car.z += car.vz * dt;

  // Project onto Spatial Index with bridge-deck continuity hintS
  ctx.spatialIndex.projectWorldPosition(car.x, car.y, car.z, car.s, _proj);
  const prevS = car.s;
  car.s = _proj.s;
  car.progressT = _proj.progressT;
  car.lateralOffsetM = _proj.lateralOffsetM;
  const avgCurbLiftM = totalCurbLiftM * 0.25;
  // surfaceY already includes banking and kerb lift. A small clearance keeps
  // the tyre contact patch on top of the crowned asphalt instead of in it.
  const CONTACT_CLEARANCE_M = 0.06;
  car.y = _proj.surfaceY + CONTACT_CLEARANCE_M;

  // Track cumulative forward distance deterministically
  let ds = car.s - prevS;
  if (ds < -ctx.track.totalLength * 0.5) ds += ctx.track.totalLength;
  if (ds > ctx.track.totalLength * 0.5) ds -= ctx.track.totalLength;
  car.totalDistance += ds;

  // Chassis visual pitch & roll combine inertial load transfer + asymmetrical kerb ride-over angle
  const curbPitch = (rearCurbLiftM - frontCurbLiftM) * 0.16;
  const curbRoll = (rightCurbLiftM - leftCurbLiftM) * 0.22;
  const targetPitch = Math.max(-0.028, Math.min(0.028, -estLongAccel * 0.0009 + curbPitch));
  const targetRoll = Math.max(-0.042, Math.min(0.042, estLatAccel * 0.0011 + curbRoll));
  car.pitch = car.pitch + (targetPitch - car.pitch) * Math.min(1, dt * 14);
  car.roll = car.roll + (targetRoll - car.roll) * Math.min(1, dt * 14);

  // Resolve barrier collisions using the post-step track frame & TrackDesign barrier offset + pit-lane corridor widening
  const postCurv = interpolateTrackSample(ctx.track, car.s, _pos, _tan, _right);
  const postDesign = ctx.track.design ? getDesignSampleAtS(ctx.track, car.s) : undefined;
  let barrierLimit = postDesign
    ? car.lateralOffsetM < 0
      ? postDesign.barrierLeftOffsetM
      : postDesign.barrierRightOffsetM
    : undefined;

  if (ctx.track.design) {
    const pitEnv = resolvePitCorridorEnvelope(
      ctx.track.design,
      car.s,
      ctx.track.totalLength,
      car.lateralOffsetM
    );
    if (pitEnv.inPitWindow && car.lateralOffsetM * ctx.track.design.pitSide > 0) {
      barrierLimit = Math.max(barrierLimit ?? 12, pitEnv.pitOuterBarrierOffsetM);
    }
  }

  const collision = resolveBarrierCollision(
    car,
    _right.x,
    _right.z,
    _pos.x,
    _pos.z,
    postCurv,
    _tan.x,
    _tan.z,
    barrierLimit
  );
  if (collision !== null) {
    car.y = _pos.y + car.lateralOffsetM * _right.y + 0.06;
  }
  return collision;
}

/**
 * Computes interpolated world render transform between previous fixed step and current fixed step.
 */
export function getInterpolatedPose(
  car: VehicleAuthoritativeState,
  alpha: number,
  out: { x: number; y: number; z: number; heading: number }
): void {
  const t = Math.max(0, Math.min(1, alpha));
  out.x = car.prevX + (car.x - car.prevX) * t;
  out.y = car.prevY + (car.y - car.prevY) * t;
  out.z = car.prevZ + (car.z - car.prevZ) * t;
  const dh = normalizeAngle(car.heading - car.prevHeading);
  out.heading = car.prevHeading + dh * t;
}
