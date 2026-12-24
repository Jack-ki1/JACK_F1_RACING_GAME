import { getEraRuleset } from '../domain/rulesets';
import { VehicleAuthoritativeState } from '../domain/vehicleState';
import { getSafeBarrierOffset, TRACK_BARRIER_HALF_WIDTH_M } from '../track/TrackAssetSchema';
import { CarEraId } from '../types/racing';

export type CollisionContactKind = 'wall' | 'body' | 'wheel_side' | 'wheel_top';
export type CollisionSeverity = 'minor' | 'moderate' | 'severe';

export interface CollisionEvent {
  type: 'wall' | 'car';
  contactKind?: CollisionContactKind;
  severity?: CollisionSeverity;
  carId: string;
  otherId?: string;
  impactSpeedMs: number;
  damageAddedPct: number;
}

interface CollisionEnvelope {
  halfW: number;
  halfL: number;
  wheelHalfTrack: number;
  wheelFrontZ: number;
  wheelRearZ: number;
  wheelRadius: number;
}

const F1_ENVELOPE: CollisionEnvelope = {
  halfW: 0.95, // 1.90 m overall width
  halfL: 2.60, // 5.20 m overall length
  wheelHalfTrack: 0.82,
  wheelFrontZ: 1.72,
  wheelRearZ: -1.68,
  wheelRadius: 0.36,
};

const SPORT_ENVELOPE: CollisionEnvelope = {
  halfW: 0.96,
  halfL: 2.35,
  wheelHalfTrack: 0.80,
  wheelFrontZ: 1.42,
  wheelRearZ: -1.36,
  wheelRadius: 0.34,
};

function getEnvelopeForEra(eraId: CarEraId): CollisionEnvelope {
  if (eraId === '2026') {
    return F1_ENVELOPE;
  }
  return SPORT_ENVELOPE;
}

function classifySeverity(impactSpeedMs: number): CollisionSeverity {
  if (impactSpeedMs >= 14) return 'severe';
  if (impactSpeedMs >= 6.5) return 'moderate';
  return 'minor';
}

// Pre-allocated fixed-step scratch buffers (zero heap allocations during physics tick)
const MAX_COLLISION_CARS = 64;
const _sortedOrder = new Int32Array(MAX_COLLISION_CARS);
const _carS = new Float64Array(MAX_COLLISION_CARS);
const _fwdX = new Float64Array(MAX_COLLISION_CARS);
const _fwdZ = new Float64Array(MAX_COLLISION_CARS);
const _rightX = new Float64Array(MAX_COLLISION_CARS);
const _rightZ = new Float64Array(MAX_COLLISION_CARS);
const _halfW = new Float64Array(MAX_COLLISION_CARS);
const _halfL = new Float64Array(MAX_COLLISION_CARS);
const _wheelWorldX = new Float64Array(MAX_COLLISION_CARS * 4);
const _wheelWorldZ = new Float64Array(MAX_COLLISION_CARS * 4);

const _satAxesX = new Float64Array(4);
const _satAxesZ = new Float64Array(4);

/**
 * Resolves physical barrier wall collisions and car-to-car 2D collision impulses
 * using mass ratios, restitution, tangential friction, and aero/suspension damage.
 */
export function resolveBarrierCollision(
  car: VehicleAuthoritativeState,
  trackRightX: number,
  trackRightZ: number,
  trackCenterX: number,
  trackCenterZ: number,
  curvature = 0,
  trackTanX = 0,
  trackTanZ = 0,
  barrierOffsetOverrideM?: number
): CollisionEvent | null {
  const sign = Math.sign(car.lateralOffsetM) || 1;
  const baseBarrier = barrierOffsetOverrideM ?? TRACK_BARRIER_HALF_WIDTH_M;
  const maxLat = car.inPitLane
    ? Math.max(baseBarrier, TRACK_BARRIER_HALF_WIDTH_M) + 4.5
    : Math.abs(getSafeBarrierOffset(sign, curvature, baseBarrier));
  const env = getEnvelopeForEra(car.eraId);
  // Project rotated chassis half-extent onto the track lateral axis so an angled nose or tail cannot clip through the barrier
  let lateralHalfExtent = env.halfW;
  if (trackTanX !== 0 || trackTanZ !== 0) {
    const wallHeading = Math.atan2(trackTanX, trackTanZ);
    let dH = car.heading - wallHeading;
    while (dH > Math.PI) dH -= Math.PI * 2;
    while (dH < -Math.PI) dH += Math.PI * 2;
    lateralHalfExtent = Math.min(
      env.halfL,
      env.halfW * Math.abs(Math.cos(dH)) + env.halfL * Math.abs(Math.sin(dH))
    );
  }
  // Stop the chassis cleanly short of the solid barrier face with safety margin
  const wallFace = Math.max(2.6, maxLat - lateralHalfExtent - 0.28);
  if (Math.abs(car.lateralOffsetM) <= wallFace) {
    return null;
  }

  const excess = Math.abs(car.lateralOffsetM) - wallFace;
  car.lateralOffsetM = sign * wallFace;

  // Hard-clamp world coordinates strictly inside the barrier envelope
  car.x = trackCenterX + trackRightX * car.lateralOffsetM;
  car.z = trackCenterZ + trackRightZ * car.lateralOffsetM;

  // Inward normal in XZ is -sign * trackRight
  const nx = -sign * trackRightX;
  const nz = -sign * trackRightZ;
  const vn = car.vx * nx + car.vz * nz;
  let impactSpeed = 0;

  if (vn < 0) {
    impactSpeed = -vn;
    const restitution = 0.42;
    const impulse = -(1 + restitution) * vn;
    car.vx += nx * impulse;
    car.vz += nz * impulse;

    // Guarantee strictly non-outward velocity after bounce
    const postVn = car.vx * nx + car.vz * nz;
    if (postVn < 0) {
      car.vx -= nx * postVn;
      car.vz -= nz * postVn;
    }

    // Tangential wall scrub speed loss
    car.vx *= 0.88;
    car.vz *= 0.88;

    // Deflect heading parallel to barrier so car glides smoothly along the solid wall
    if (trackTanX !== 0 || trackTanZ !== 0) {
      const wallHeading = Math.atan2(trackTanX, trackTanZ);
      let dH = wallHeading - car.heading;
      while (dH > Math.PI) dH -= Math.PI * 2;
      while (dH < -Math.PI) dH += Math.PI * 2;
      if (Math.abs(dH) < Math.PI * 0.72) {
        const alignBlend = Math.min(0.62, 0.22 + (impactSpeed / 26) * 0.36);
        car.heading += dH * alignBlend;
      }
    }
    car.yawRateRadS *= 0.32;

    const fwdX = Math.sin(car.heading);
    const fwdZ = Math.cos(car.heading);
    const latX = Math.cos(car.heading);
    const latZ = -Math.sin(car.heading);
    car.forwardSpeedMs = car.vx * fwdX + car.vz * fwdZ;
    car.lateralSpeedMs = (car.vx * latX + car.vz * latZ) * 0.2;
  } else {
    car.lateralSpeedMs *= 0.15;
    car.yawRateRadS *= 0.65;
  }

  let damageAddedPct = 0;
  if (impactSpeed > 1.6 && car.lastCollisionCooldown <= 0) {
    const severityVal = Math.min(1, (impactSpeed - 1.6) / 22);
    car.damage.frontWingLoss = Math.min(0.42, car.damage.frontWingLoss + severityVal * 0.14);
    car.damage.floorLoss = Math.min(0.32, car.damage.floorLoss + severityVal * 0.08);
    if (impactSpeed > 18) {
      car.damage.suspensionBend = Math.max(
        -0.035,
        Math.min(0.035, car.damage.suspensionBend - sign * severityVal * 0.014)
      );
    }
    if (impactSpeed > 26 && excess > 0.3) {
      car.damage.punctureActive = true;
    }
    damageAddedPct = Math.round(severityVal * 24);
    car.damage.totalDamagePct = Math.min(
      100,
      Math.round((car.damage.frontWingLoss / 0.42) * 45 + (car.damage.floorLoss / 0.32) * 35 + (car.damage.punctureActive ? 20 : 0))
    );
    car.lastCollisionCooldown = 0.35;
    return {
      type: 'wall',
      contactKind: 'wall',
      severity: classifySeverity(impactSpeed),
      carId: car.id,
      impactSpeedMs: impactSpeed,
      damageAddedPct,
    };
  }

  return null;
}

/**
 * Resolves deck-aware pairwise car-to-car contacts using s-ordered broad-phase pruning,
 * oriented-bounding-box SAT (1.9m x 5.2m open-wheel), and 4 wheel circle contact classification
 * with zero per-step heap allocations.
 */
export function resolveVehicleCollisions(
  cars: VehicleAuthoritativeState[],
  eventsOut: CollisionEvent[],
  trackLengthM = 0
): void {
  const count = Math.min(cars.length, MAX_COLLISION_CARS);
  if (count <= 1) return;

  for (let i = 0; i < count; i++) {
    const car = cars[i];
    const env = getEnvelopeForEra(car.eraId);
    const fx = Math.sin(car.heading);
    const fz = Math.cos(car.heading);
    // Lateral right vector consistent with vehicle model: (cos(h), -sin(h))
    const rx = Math.cos(car.heading);
    const rz = -Math.sin(car.heading);

    _sortedOrder[i] = i;
    _carS[i] = car.s;
    _fwdX[i] = fx;
    _fwdZ[i] = fz;
    _rightX[i] = rx;
    _rightZ[i] = rz;
    _halfW[i] = env.halfW;
    _halfL[i] = env.halfL;

    // 4 wheel world coordinates: FL, FR, RL, RR
    const wBase = i * 4;
    _wheelWorldX[wBase + 0] = car.x + fx * env.wheelFrontZ - rx * env.wheelHalfTrack;
    _wheelWorldZ[wBase + 0] = car.z + fz * env.wheelFrontZ - rz * env.wheelHalfTrack;
    _wheelWorldX[wBase + 1] = car.x + fx * env.wheelFrontZ + rx * env.wheelHalfTrack;
    _wheelWorldZ[wBase + 1] = car.z + fz * env.wheelFrontZ + rz * env.wheelHalfTrack;
    _wheelWorldX[wBase + 2] = car.x + fx * env.wheelRearZ - rx * env.wheelHalfTrack;
    _wheelWorldZ[wBase + 2] = car.z + fz * env.wheelRearZ - rz * env.wheelHalfTrack;
    _wheelWorldX[wBase + 3] = car.x + fx * env.wheelRearZ + rx * env.wheelHalfTrack;
    _wheelWorldZ[wBase + 3] = car.z + fz * env.wheelRearZ + rz * env.wheelHalfTrack;
  }

  // Zero-alloc insertion sort by longitudinal distance s (or lapDistanceM)
  for (let i = 1; i < count; i++) {
    const keyIdx = _sortedOrder[i];
    const keyS = _carS[keyIdx];
    let k = i - 1;
    while (k >= 0 && _carS[_sortedOrder[k]] > keyS) {
      _sortedOrder[k + 1] = _sortedOrder[k];
      k--;
    }
    _sortedOrder[k + 1] = keyIdx;
  }

  const maxLinearBroadDistSq = 38.0; // (2.6 * 2 + 1.0)^2 generous circle pre-screen
  const longBroadWindow = 10.5;
  const wheelContactDist = 0.72; // 0.36 * 2
  const wheelContactDistSq = wheelContactDist * wheelContactDist;

  for (let oi = 0; oi < count; oi++) {
    const aIdx = _sortedOrder[oi];
    const a = cars[aIdx];
    if (a.pitting || a.finished) continue;

    for (let oj = oi + 1; oj < count; oj++) {
      const bIdx = _sortedOrder[oj];
      const b = cars[bIdx];
      if (b.pitting || b.finished) continue;

      const rawDs = _carS[bIdx] - _carS[aIdx];
      const isWrapNeighbor = trackLengthM > 30 && rawDs > trackLengthM - longBroadWindow;
      // Since indices are sorted by s, once outside direct window and not near wrap seam, test stops early
      if (rawDs > longBroadWindow && !isWrapNeighbor) {
        // Also check euclidean guard only if no wrap seam; sorted s makes break safe when not wrapping
        if (trackLengthM <= 0 || _carS[aIdx] > longBroadWindow) {
          break;
        }
      }

      if (Math.abs(a.y - b.y) > 2.4) continue;

      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const distSq = dx * dx + dz * dz;
      if (distSq >= maxLinearBroadDistSq) continue;

      // Narrow-phase 1: Oriented Bounding Box SAT along 4 box axes
      _satAxesX[0] = _rightX[aIdx];
      _satAxesZ[0] = _rightZ[aIdx];
      _satAxesX[1] = _fwdX[aIdx];
      _satAxesZ[1] = _fwdZ[aIdx];
      _satAxesX[2] = _rightX[bIdx];
      _satAxesZ[2] = _rightZ[bIdx];
      _satAxesX[3] = _fwdX[bIdx];
      _satAxesZ[3] = _fwdZ[bIdx];

      let minOverlap = Infinity;
      let mtvX = 0;
      let mtvZ = 0;
      let separated = false;

      for (let ax = 0; ax < 4; ax++) {
        const ux = _satAxesX[ax];
        const uz = _satAxesZ[ax];

        const projA =
          _halfW[aIdx] * Math.abs(ux * _rightX[aIdx] + uz * _rightZ[aIdx]) +
          _halfL[aIdx] * Math.abs(ux * _fwdX[aIdx] + uz * _fwdZ[aIdx]);
        const projB =
          _halfW[bIdx] * Math.abs(ux * _rightX[bIdx] + uz * _rightZ[bIdx]) +
          _halfL[bIdx] * Math.abs(ux * _fwdX[bIdx] + uz * _fwdZ[bIdx]);
        const centerDist = dx * ux + dz * uz;
        const absCenter = Math.abs(centerDist);
        const overlap = projA + projB - absCenter;

        if (overlap <= 0) {
          separated = true;
          break;
        }
        if (overlap < minOverlap) {
          minOverlap = overlap;
          const dir = centerDist >= 0 ? 1 : -1;
          mtvX = ux * dir;
          mtvZ = uz * dir;
        }
      }

      // Narrow-phase 2: 4 open-wheel circles check (captures exposed corner wheels slightly outside chassis corners)
      let wheelTouchCount = 0;
      let bestWheelOverlap = 0;
      let wheelMtvX = mtvX;
      let wheelMtvZ = mtvZ;
      let wheelContactX = (a.x + b.x) * 0.5;
      let wheelContactZ = (a.z + b.z) * 0.5;

      const waBase = aIdx * 4;
      const wbBase = bIdx * 4;
      for (let wi = 0; wi < 4; wi++) {
        const axW = _wheelWorldX[waBase + wi];
        const azW = _wheelWorldZ[waBase + wi];
        for (let wj = 0; wj < 4; wj++) {
          const wdx = _wheelWorldX[wbBase + wj] - axW;
          const wdz = _wheelWorldZ[wbBase + wj] - azW;
          const wdSq = wdx * wdx + wdz * wdz;
          if (wdSq < wheelContactDistSq && wdSq > 1e-8) {
            wheelTouchCount++;
            const wd = Math.sqrt(wdSq);
            const wOv = wheelContactDist - wd;
            if (wOv > bestWheelOverlap) {
              bestWheelOverlap = wOv;
              wheelMtvX = wdx / wd;
              wheelMtvZ = wdz / wd;
              wheelContactX = (axW + _wheelWorldX[wbBase + wj]) * 0.5;
              wheelContactZ = (azW + _wheelWorldZ[wbBase + wj]) * 0.5;
            }
          }
        }
      }

      if (separated && wheelTouchCount === 0) continue;

      const nx = !separated ? mtvX : wheelMtvX;
      const nz = !separated ? mtvZ : wheelMtvZ;
      const overlap = !separated ? Math.min(minOverlap, 1.4) : Math.min(bestWheelOverlap, 0.7);

      // Classify contact kind deterministically
      const latAlign = Math.abs(nx * _rightX[aIdx] + nz * _rightZ[aIdx]);
      const longAlign = Math.abs(nx * _fwdX[aIdx] + nz * _fwdZ[aIdx]);
      let contactKind: CollisionContactKind = 'body';
      if (wheelTouchCount > 0) {
        if (longAlign > 0.58 && bestWheelOverlap > 0.08) {
          contactKind = 'wheel_top';
        } else if (latAlign >= 0.45) {
          contactKind = 'wheel_side';
        }
      }

      // Mass-weighted separation & impulse exchange (lighter car deflects proportionally more)
      const invMassA = 1 / Math.max(400, getEraRuleset(a.eraId).massKg);
      const invMassB = 1 / Math.max(400, getEraRuleset(b.eraId).massKg);
      const invSum = invMassA + invMassB;
      const ratioA = invMassA / invSum;
      const ratioB = invMassB / invSum;

      a.x -= nx * (overlap * ratioA);
      a.z -= nz * (overlap * ratioA);
      b.x += nx * (overlap * ratioB);
      b.z += nz * (overlap * ratioB);

      const rvx = b.vx - a.vx;
      const rvz = b.vz - a.vz;
      const velAlongNormal = rvx * nx + rvz * nz;

      if (velAlongNormal < 0) {
        const impact = -velAlongNormal;
        const restitution = contactKind === 'wheel_top' ? 0.46 : contactKind === 'wheel_side' ? 0.28 : 0.34;
        const jImp = Math.min(26, (1 + restitution) * impact * 0.5);
        const dvA = jImp * 2 * ratioA;
        const dvB = jImp * 2 * ratioB;

        a.vx -= dvA * nx;
        a.vz -= dvA * nz;
        b.vx += dvB * nx;
        b.vz += dvB * nz;

        // Tangential wheel scrub damping on wheel-to-wheel touch
        if (contactKind === 'wheel_side' || contactKind === 'wheel_top') {
          const tx = -nz;
          const tz = nx;
          const relTan = rvx * tx + rvz * tz;
          const scrub = Math.max(-2.5, Math.min(2.5, relTan * 0.14));
          a.vx += tx * scrub;
          a.vz += tz * scrub;
          b.vx -= tx * scrub;
          b.vz -= tz * scrub;
        }

        // Deterministic yaw impulse from contact lever arm
        const cPosX = wheelTouchCount > 0 ? wheelContactX : (a.x + b.x) * 0.5;
        const cPosZ = wheelTouchCount > 0 ? wheelContactZ : (a.z + b.z) * 0.5;
        const rax = cPosX - a.x;
        const raz = cPosZ - a.z;
        const rbx = cPosX - b.x;
        const rbz = cPosZ - b.z;
        const torqueA = rax * (-jImp * nz) - raz * (-jImp * nx);
        const torqueB = rbx * (jImp * nz) - rbz * (jImp * nx);
        a.yawRateRadS += Math.max(-1.6, Math.min(1.6, torqueA * 0.018));
        b.yawRateRadS += Math.max(-1.6, Math.min(1.6, torqueB * 0.018));

        if (contactKind === 'wheel_top') {
          a.pitch = Math.max(-0.08, Math.min(0.08, a.pitch - 0.028));
          b.pitch = Math.max(-0.08, Math.min(0.08, b.pitch + 0.022));
        }

        // Sync derived forward/lateral speed scalars cleanly
        a.forwardSpeedMs = a.vx * _fwdX[aIdx] + a.vz * _fwdZ[aIdx];
        a.lateralSpeedMs = a.vx * _rightX[aIdx] + a.vz * _rightZ[aIdx];
        b.forwardSpeedMs = b.vx * _fwdX[bIdx] + b.vz * _fwdZ[bIdx];
        b.lateralSpeedMs = b.vx * _rightX[bIdx] + b.vz * _rightZ[bIdx];

        const minReportImpact = contactKind === 'wheel_top' ? 3.2 : 5.0;
        if (impact > minReportImpact && (a.lastCollisionCooldown <= 0 || b.lastCollisionCooldown <= 0)) {
          const sev = Math.min(1, (impact - minReportImpact) / 26);
          const damageScale = contactKind === 'wheel_top' ? 1.35 : contactKind === 'wheel_side' ? 0.9 : 1.0;

          if (contactKind === 'body') {
            a.damage.frontWingLoss = Math.min(0.42, a.damage.frontWingLoss + sev * 0.085);
            b.damage.frontWingLoss = Math.min(0.42, b.damage.frontWingLoss + sev * 0.085);
            if (sev > 0.45) {
              a.damage.floorLoss = Math.min(0.32, a.damage.floorLoss + sev * 0.05);
              b.damage.floorLoss = Math.min(0.32, b.damage.floorLoss + sev * 0.05);
            }
          } else {
            // Wheel contact risks suspension bend & puncture on hard hits
            const bendDir = (a.x * nx + a.z * nz) >= 0 ? 1 : -1;
            a.damage.suspensionBend = Math.max(-0.035, Math.min(0.035, a.damage.suspensionBend + bendDir * sev * 0.01));
            b.damage.suspensionBend = Math.max(-0.035, Math.min(0.035, b.damage.suspensionBend - bendDir * sev * 0.01));
            if (impact > 11.5) {
              a.damage.punctureActive = true;
            }
            if (impact > 13.0) {
              b.damage.punctureActive = true;
            }
          }

          const pct = Math.max(1, Math.round(sev * 12 * damageScale));
          a.damage.totalDamagePct = Math.min(100, a.damage.totalDamagePct + pct);
          b.damage.totalDamagePct = Math.min(100, b.damage.totalDamagePct + pct);
          a.lastCollisionCooldown = 0.35;
          b.lastCollisionCooldown = 0.35;

          eventsOut.push({
            type: 'car',
            contactKind,
            severity: classifySeverity(impact),
            carId: a.id,
            otherId: b.id,
            impactSpeedMs: impact,
            damageAddedPct: pct,
          });
        }
      }
    }
  }
}
