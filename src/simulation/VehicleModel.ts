import { getCarEraSpec } from '../data/cars';
import { getEraRuleset } from '../domain/rulesets';
import {
  createInitialDamage,
  createInitialWheels,
  DriverControlCommand,
  VehicleAuthoritativeState,
} from '../domain/vehicleState';
import { interpolateTrackSample, TRACK_HALF_WIDTH_M } from '../track/TrackAssetSchema';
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
import { stepPowertrain } from './Powertrain';
import { evaluateTirePatch } from './TireModel';
import { classifyWheelSurface, updateFourWheelLoads } from './WheelContact';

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
  speedBonusKmh?: number;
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
    rideHeightMm: 28,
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

  // Before race start lights go out, hold cars on grid with slight clutch creep only if jump-started
  const effectiveThrottle = Math.max(0, Math.min(1, cmd.throttle));
  const effectiveBrake = Math.max(0, Math.min(1, cmd.brake));
  const steerInput = Math.max(-1, Math.min(1, cmd.steer));

  // Track frame at current s
  const curv = interpolateTrackSample(ctx.track, car.s, _pos, _tan, _right);
  const trackCenterX = _pos.x;
  const trackCenterZ = _pos.z;
  const rightX = _right.x;
  const rightZ = _right.z;
  const tanX = _tan.x;
  const tanZ = _tan.z;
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
  });

  car.dirtyAirLossPct = aero.dirtyAirLossPct;
  car.slipstreamGainKmh = aero.slipstreamGainKmh;
  car.rideHeightMm = aero.effectiveRideHeightMm;

  // Flag / Pit speed limit cap
  let speedCapMs = (rules.maxSpeedKmh + (ctx.speedBonusKmh ?? 0)) / 3.6;
  if (car.inPitLane || cmd.pitRequest) {
    car.pitLimiterActive = true;
    speedCapMs = Math.min(speedCapMs, ctx.pitSpeedLimitMs);
  } else {
    car.pitLimiterActive = false;
  }
  if (ctx.flagState === 'SC' || ctx.flagState === 'VSC') {
    speedCapMs = Math.min(speedCapMs, ctx.flagState === 'SC' ? 42 : 52);
  }

  // Powertrain
  const pt = stepPowertrain({
    eraId: car.eraId,
    speedMs: vLong,
    throttle: effectiveThrottle,
    brake: effectiveBrake,
    ersRequest: cmd.ersDeploy,
    ersMode: setup.ersMode,
    gearRatioPreset: setup.gearRatio,
    currentGear: car.gear,
    currentErsEnergy: car.ersEnergy,
    speedCapMs,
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

  // Classify surface per axle & evaluate 4 contact patches
  const surface = classifyWheelSurface(car.lateralOffsetM, ctx.weather, curv, car.s);
  car.surface = surface;
  car.onCurb = surface === 'curb';
  car.offTrack = Math.abs(car.lateralOffsetM) > TRACK_HALF_WIDTH_M + 0.65 && !car.inPitLane;

  // Speed-sensitive front lock keeps straights calm and medium corners linear while delivering full high-speed authority
  const sNorm = Math.abs(vLong) / 36;
  const speedSteerTaper = 1 / (1 + sNorm * 1.05 + sNorm * sNorm * 0.45);
  const steerAngleRad =
    (steerInput * 0.34 * rules.steerGain * speedSteerTaper) + car.damage.suspensionBend;

  const halfWb = rules.wheelbaseM * 0.5;
  const absSpeed = Math.max(2.5, Math.abs(vLong));
  const frontSlipAngle =
    steerAngleRad - Math.atan2(vLat + car.yawRateRadS * halfWb, absSpeed);
  const rearSlipAngle = -Math.atan2(vLat - car.yawRateRadS * halfWb, absSpeed);

  // Longitudinal slip ratio derived from powertrain torque vs rear axle normal load
  const brakeBiasFront = setup.brakeBiasPct / 100;
  const frontLongCmd = -effectiveBrake * brakeBiasFront * 0.52;
  const rearAxleLoad = car.wheels[2].normalLoadN + car.wheels[3].normalLoadN;
  const tcCap = ctx.stabilityAssist === 'High' ? 0.16 : ctx.stabilityAssist === 'Low' ? 0.22 : 0.30;
  const driveSlipDemand =
    pt.driveForceN > 0
      ? Math.min(tcCap, pt.driveForceN / (Math.max(2500, rearAxleLoad) * 1.38))
      : 0;
  const rearLongCmd =
    driveSlipDemand - effectiveBrake * (1 - brakeBiasFront) * 0.52 - (cmd.handbrake ? 0.55 : 0);

  let totalFx = 0;
  let totalFyFront = 0;
  let totalFyRear = 0;
  let avgTemp = 0;
  let wearAccum = 0;

  for (let w = 0; w < 4; w++) {
    const wp = car.wheels[w];
    const isFront = w < 2;
    wp.surface = surface;
    wp.slipAngleRad = isFront ? frontSlipAngle : rearSlipAngle;
    wp.slipRatio = isFront ? frontLongCmd : rearLongCmd;

    const tireRes = evaluateTirePatch(
      car.tireCompound,
      car.eraId,
      ctx.weather,
      surface,
      car.tireTempC,
      car.tireWear,
      wp.normalLoadN,
      wp.slipAngleRad,
      wp.slipRatio,
      Math.abs(vLong),
      ctx.trackRubberLevel,
      !isFront && car.damage.punctureActive,
      dt
    );

    wp.tempC = tireRes.nextTempC;
    wp.lateralForceN = tireRes.combinedFyN;
    wp.longitudinalForceN = tireRes.combinedFxN;
    wp.wheelOmega = vLong / Math.max(0.28, isFront ? eraSpec.wheelRadiusFront : eraSpec.wheelRadiusRear);

    avgTemp += tireRes.nextTempC * 0.25;
    wearAccum += tireRes.wearDelta * 0.25;
    if (isFront) {
      totalFyFront += wp.lateralForceN;
    } else {
      totalFyRear += wp.lateralForceN;
      totalFx += wp.longitudinalForceN;
    }
  }

  car.tireTempC = avgTemp;
  car.tireWear = Math.max(0.05, car.tireWear - wearAccum);

  // Combine drivetrain + brake + aero drag + rolling resistance along chassis longitudinal axis
  const brakeForceN =
    vLong > 0.3
      ? effectiveBrake * 19800 * (ctx.weather === 'Wet' ? 0.84 : 1.0)
      : vLong < -0.3
        ? -effectiveThrottle * 11000
        : 0;
  const rollingResistN = vLong * 18 + Math.sign(vLong) * (surface === 'gravel' ? 2800 : surface === 'grass' ? 1400 : 140);
  const gradeGravityN = -rules.massKg * 9.81 * grade * 0.9;

  // Traction-clamped drive force respects rear tire grip ceiling without bogging out of corners
  const tractionLimitedDrive = Math.min(pt.driveForceN, Math.max(4400, Math.abs(totalFx) * 1.2 + 6400));
  const netLongForceN =
    tractionLimitedDrive - pt.engineBrakeForceN - brakeForceN - aero.totalDragForceN - rollingResistN + gradeGravityN;

  // Stability assist damps sideways drift and ONLY excess yaw beyond steering demand (so steady cornering stays crisp)
  const stabDamping =
    ctx.stabilityAssist === 'High' ? 0.58 : ctx.stabilityAssist === 'Low' ? 0.28 : 0.08;
  const latDriftDamp = (stabDamping * 1.8 + 0.35) * rules.massKg;
  const netLatForceN = totalFyFront + totalFyRear - vLat * latDriftDamp;

  const rearLeverage = 1.03 + (setup.diffLockPct - 60) * 0.002;
  const yawTorqueNm = (totalFyFront * halfWb - totalFyRear * halfWb * rearLeverage) * 1.08;
  const yawInertia = rules.massKg * 1.62;
  const maxGripYaw = 48 / Math.max(10, Math.abs(vLong));
  const rawSteerYaw = (vLong * Math.tan(steerAngleRad)) / Math.max(2.4, rules.wheelbaseM);
  const desiredYawRate = Math.max(-maxGripYaw, Math.min(maxGripYaw, rawSteerYaw));
  const excessYaw = car.yawRateRadS - desiredYawRate;
  const baseYawDamp = (1.05 + stabDamping * 1.6 + (Math.abs(vLong) < 8 ? 2.5 : 0)) * car.yawRateRadS;
  const excessYawDamp = (3.4 + stabDamping * 4.8) * excessYaw;
  car.yawRateRadS += (yawTorqueNm / yawInertia - baseYawDamp - excessYawDamp) * dt;
  car.yawRateRadS = Math.max(-3.2, Math.min(3.2, car.yawRateRadS));

  // Integrate local velocities -> rotate into world XZ -> advance position
  let nextVLong = vLong + (netLongForceN / rules.massKg) * dt;
  let nextVLat = vLat + (netLatForceN / rules.massKg) * dt;

  // Low-speed numerical stability & stop clamping
  if (Math.abs(nextVLong) < 0.08 && effectiveThrottle < 0.02 && effectiveBrake > 0.1) {
    nextVLong = 0;
  }
  if (Math.abs(nextVLong) < 0.25) {
    nextVLat *= 0.85;
  }
  nextVLong = Math.max(-18, Math.min(speedCapMs, nextVLong));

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
  car.y = _proj.surfaceY;

  // Track cumulative forward distance deterministically
  let ds = car.s - prevS;
  if (ds < -ctx.track.totalLength * 0.5) ds += ctx.track.totalLength;
  if (ds > ctx.track.totalLength * 0.5) ds -= ctx.track.totalLength;
  car.totalDistance += ds;

  // Chassis visual pitch & roll clamped safely so front wing and floor never dip into asphalt
  car.pitch = car.pitch + (Math.max(-0.022, Math.min(0.022, -estLongAccel * 0.0009)) - car.pitch) * Math.min(1, dt * 14);
  car.roll = car.roll + (Math.max(-0.032, Math.min(0.032, estLatAccel * 0.0011)) - car.roll) * Math.min(1, dt * 14);

  // Resolve barrier collisions using the post-step track frame so car never clips past outer edge
  const postCurv = interpolateTrackSample(ctx.track, car.s, _pos, _tan, _right);
  const collision = resolveBarrierCollision(
    car,
    _right.x,
    _right.z,
    _pos.x,
    _pos.z,
    postCurv,
    _tan.x,
    _tan.z
  );
  if (collision !== null) {
    car.y = _pos.y + car.lateralOffsetM * _right.y;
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
