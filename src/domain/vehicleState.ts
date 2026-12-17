import { CarEraId, TireCompound } from '../types/racing';

export type SurfaceMaterial =
  | 'groove'
  | 'asphalt'
  | 'rubber'
  | 'curb'
  | 'runoff'
  | 'grass'
  | 'gravel'
  | 'sand'
  | 'dirt'
  | 'wet_line'
  | 'puddle';

export interface WheelPatchState {
  id: 'FL' | 'FR' | 'RL' | 'RR';
  normalLoadN: number;
  suspensionCompressionM: number; // 0..0.055
  bumpOffsetM?: number; // vertical curb/surface travel in meters (0..0.095)
  slipAngleRad: number;
  slipRatio: number;
  relaxedSlipAngleRad: number;
  relaxedSlipRatio: number;
  brakeTempC: number;
  surface: SurfaceMaterial;
  tempC: number;
  innerTempC?: number;
  midTempC?: number;
  outerTempC?: number;
  aquaplaningNorm?: number;
  wear: number; // 0..1 (1 = fresh)
  lateralForceN: number;
  longitudinalForceN: number;
  wheelOmega: number; // rad/s
}

export interface DamageState {
  frontWingLoss: number; // 0..0.45
  floorLoss: number; // 0..0.35
  suspensionBend: number; // -0.04..0.04 steer pull
  punctureActive: boolean;
  totalDamagePct: number; // 0..100
}

export interface VehiclePose {
  x: number;
  y: number;
  z: number;
  heading: number;
  pitch: number;
  roll: number;
}

export interface DriverControlCommand {
  steer: number; // -1..1
  throttle: number; // 0..1
  brake: number; // 0..1
  handbrake: boolean;
  ersDeploy: boolean;
  drsRequest: boolean;
  pitRequest: boolean;
  gearShift?: -1 | 0 | 1;
  boost?: boolean;
}

export interface VehicleAuthoritativeState {
  id: string;
  name: string;
  color: string;
  isPlayer: boolean;
  eraId: CarEraId;
  // Pose & Kinematics
  x: number;
  y: number;
  z: number;
  prevX: number;
  prevY: number;
  prevZ: number;
  heading: number;
  prevHeading: number;
  pitch: number;
  roll: number;
  vx: number; // world or local longitudinal velocity stored explicitly
  vz: number;
  forwardSpeedMs: number;
  lateralSpeedMs: number;
  yawRateRadS: number;
  // Spline & Timing projection
  s: number;
  progressT: number;
  lateralOffsetM: number;
  lapNumber: number;
  totalDistance: number;
  // Drivetrain & Systems
  gear: number;
  reverseHoldSec?: number;
  rpmRatio: number;
  clutchEngagement: number;
  ersEnergy: number; // 0..eraMax
  ersActive: boolean;
  drsAvailable: boolean;
  drsOpen: boolean;
  // Tires & Surface
  tireCompound: TireCompound;
  tireWear: number; // 0..1
  tireTempC: number;
  wheels: [WheelPatchState, WheelPatchState, WheelPatchState, WheelPatchState];
  surface: SurfaceMaterial;
  onCurb: boolean;
  offTrack: boolean;
  // Aero, Brakes & Damage
  activeAeroMode?: 'Z' | 'X';
  aquaplaningNorm?: number;
  dirtyAirLossPct: number;
  slipstreamGainKmh: number;
  rideHeightMm: number;
  aeroBalancePct: number;
  floorStallFactor: number;
  peakBrakeTempC: number;
  normLoadVariance: number;
  damage: DamageState;
  // Pit & Race Control
  pitting: boolean;
  inPitLane: boolean;
  pitTimerSec: number;
  pitStopCount: number;
  pitLimiterActive: boolean;
  finished: boolean;
  finishTimeMs: number | null;
  lastCollisionCooldown: number;
}

export function createInitialWheels(): [WheelPatchState, WheelPatchState, WheelPatchState, WheelPatchState] {
  return [
    { id: 'FL', normalLoadN: 1850, suspensionCompressionM: 0.02, bumpOffsetM: 0, slipAngleRad: 0, slipRatio: 0, relaxedSlipAngleRad: 0, relaxedSlipRatio: 0, brakeTempC: 260, surface: 'asphalt', tempC: 72, innerTempC: 73, midTempC: 72, outerTempC: 71, aquaplaningNorm: 0, wear: 1, lateralForceN: 0, longitudinalForceN: 0, wheelOmega: 0 },
    { id: 'FR', normalLoadN: 1850, suspensionCompressionM: 0.02, bumpOffsetM: 0, slipAngleRad: 0, slipRatio: 0, relaxedSlipAngleRad: 0, relaxedSlipRatio: 0, brakeTempC: 260, surface: 'asphalt', tempC: 72, innerTempC: 73, midTempC: 72, outerTempC: 71, aquaplaningNorm: 0, wear: 1, lateralForceN: 0, longitudinalForceN: 0, wheelOmega: 0 },
    { id: 'RL', normalLoadN: 2150, suspensionCompressionM: 0.024, bumpOffsetM: 0, slipAngleRad: 0, slipRatio: 0, relaxedSlipAngleRad: 0, relaxedSlipRatio: 0, brakeTempC: 250, surface: 'asphalt', tempC: 74, innerTempC: 75, midTempC: 74, outerTempC: 73, aquaplaningNorm: 0, wear: 1, lateralForceN: 0, longitudinalForceN: 0, wheelOmega: 0 },
    { id: 'RR', normalLoadN: 2150, suspensionCompressionM: 0.024, bumpOffsetM: 0, slipAngleRad: 0, slipRatio: 0, relaxedSlipAngleRad: 0, relaxedSlipRatio: 0, brakeTempC: 250, surface: 'asphalt', tempC: 74, innerTempC: 75, midTempC: 74, outerTempC: 73, aquaplaningNorm: 0, wear: 1, lateralForceN: 0, longitudinalForceN: 0, wheelOmega: 0 },
  ];
}

export function createInitialDamage(): DamageState {
  return {
    frontWingLoss: 0,
    floorLoss: 0,
    suspensionBend: 0,
    punctureActive: false,
    totalDamagePct: 0,
  };
}

export function cloneVehicleState(v: VehicleAuthoritativeState): VehicleAuthoritativeState {
  return {
    ...v,
    wheels: [
      { ...v.wheels[0] },
      { ...v.wheels[1] },
      { ...v.wheels[2] },
      { ...v.wheels[3] },
    ],
    damage: { ...v.damage },
  };
}
