import { VehicleAuthoritativeState } from '../domain/vehicleState';
import { getSafeBarrierOffset, TRACK_BARRIER_HALF_WIDTH_M } from '../track/TrackAssetSchema';

export interface CollisionEvent {
  type: 'wall' | 'car';
  carId: string;
  otherId?: string;
  impactSpeedMs: number;
  damageAddedPct: number;
}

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
  if (Math.abs(car.lateralOffsetM) <= maxLat) {
    return null;
  }

  const excess = Math.abs(car.lateralOffsetM) - maxLat;
  car.lateralOffsetM = sign * maxLat;

  // Push world coordinates cleanly inside barrier envelope
  car.x = trackCenterX + trackRightX * car.lateralOffsetM;
  car.z = trackCenterZ + trackRightZ * car.lateralOffsetM;

  // Inward normal in XZ is -sign * trackRight
  const nx = -sign * trackRightX;
  const nz = -sign * trackRightZ;
  const vn = car.vx * nx + car.vz * nz;
  let impactSpeed = 0;

  if (vn < 0) {
    impactSpeed = -vn;
    const restitution = 0.22;
    const impulse = -(1 + restitution) * vn;
    car.vx += nx * impulse;
    car.vz += nz * impulse;

    // Tangential wall scrub speed loss
    car.vx *= 0.9;
    car.vz *= 0.9;

    // Gently deflect heading parallel to barrier so car glides along wall instead of digging nose in
    if (trackTanX !== 0 || trackTanZ !== 0) {
      const wallHeading = Math.atan2(trackTanX, trackTanZ);
      let dH = wallHeading - car.heading;
      while (dH > Math.PI) dH -= Math.PI * 2;
      while (dH < -Math.PI) dH += Math.PI * 2;
      if (Math.abs(dH) < Math.PI * 0.65) {
        const alignBlend = Math.min(0.45, 0.14 + (impactSpeed / 30) * 0.3);
        car.heading += dH * alignBlend;
      }
    }
    car.yawRateRadS *= 0.4;

    const fwdX = Math.sin(car.heading);
    const fwdZ = Math.cos(car.heading);
    const latX = Math.cos(car.heading);
    const latZ = -Math.sin(car.heading);
    car.forwardSpeedMs = car.vx * fwdX + car.vz * fwdZ;
    car.lateralSpeedMs = (car.vx * latX + car.vz * latZ) * 0.25;
  } else {
    car.lateralSpeedMs *= 0.2;
    car.yawRateRadS *= 0.7;
  }

  let damageAddedPct = 0;
  if (impactSpeed > 4.5 && car.lastCollisionCooldown <= 0) {
    const severity = Math.min(1, (impactSpeed - 4.5) / 28);
    car.damage.frontWingLoss = Math.min(0.42, car.damage.frontWingLoss + severity * 0.14);
    car.damage.floorLoss = Math.min(0.32, car.damage.floorLoss + severity * 0.08);
    if (impactSpeed > 18) {
      car.damage.suspensionBend = Math.max(
        -0.035,
        Math.min(0.035, car.damage.suspensionBend - sign * severity * 0.014)
      );
    }
    if (impactSpeed > 26 && excess > 0.3) {
      car.damage.punctureActive = true;
    }
    damageAddedPct = Math.round(severity * 24);
    car.damage.totalDamagePct = Math.min(
      100,
      Math.round((car.damage.frontWingLoss / 0.42) * 45 + (car.damage.floorLoss / 0.32) * 35 + (car.damage.punctureActive ? 20 : 0))
    );
    car.lastCollisionCooldown = 0.35;
    return {
      type: 'wall',
      carId: car.id,
      impactSpeedMs: impactSpeed,
      damageAddedPct,
    };
  }

  return null;
}

/**
 * Resolves deck-aware pairwise car-to-car contacts with symmetric impulse transfer.
 */
export function resolveVehicleCollisions(
  cars: VehicleAuthoritativeState[],
  eventsOut: CollisionEvent[]
): void {
  const radiusSum = 2.05; // ~1.9m wide x 5.2m open-wheel collision envelope radius
  const radiusSq = radiusSum * radiusSum;

  for (let i = 0; i < cars.length; i++) {
    const a = cars[i];
    if (a.pitting || a.finished) continue;

    for (let j = i + 1; j < cars.length; j++) {
      const b = cars[j];
      if (b.pitting || b.finished) continue;

      // Skip across overpasses/underpasses vertically separated
      if (Math.abs(a.y - b.y) > 2.4) continue;

      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const distSq = dx * dx + dz * dz;
      if (distSq >= radiusSq || distSq < 1e-6) continue;

      const dist = Math.sqrt(distSq);
      const nx = dx / dist;
      const nz = dz / dist;
      const overlap = radiusSum - dist;

      // Separate positions symmetrically
      a.x -= nx * overlap * 0.5;
      a.z -= nz * overlap * 0.5;
      b.x += nx * overlap * 0.5;
      b.z += nz * overlap * 0.5;

      const rvx = b.vx - a.vx;
      const rvz = b.vz - a.vz;
      const velAlongNormal = rvx * nx + rvz * nz;

      if (velAlongNormal < 0) {
        const impact = -velAlongNormal;
        const restitution = 0.35;
        const jImp = ((1 + restitution) * impact) * 0.5;
        a.vx -= jImp * nx;
        a.vz -= jImp * nz;
        b.vx += jImp * nx;
        b.vz += jImp * nz;

        if (impact > 5.0 && (a.lastCollisionCooldown <= 0 || b.lastCollisionCooldown <= 0)) {
          const sev = Math.min(1, (impact - 5.0) / 26);
          a.damage.frontWingLoss = Math.min(0.42, a.damage.frontWingLoss + sev * 0.08);
          b.damage.frontWingLoss = Math.min(0.42, b.damage.frontWingLoss + sev * 0.08);
          a.damage.totalDamagePct = Math.min(100, a.damage.totalDamagePct + Math.round(sev * 12));
          b.damage.totalDamagePct = Math.min(100, b.damage.totalDamagePct + Math.round(sev * 12));
          a.lastCollisionCooldown = 0.35;
          b.lastCollisionCooldown = 0.35;

          eventsOut.push({
            type: 'car',
            carId: a.id,
            otherId: b.id,
            impactSpeedMs: impact,
            damageAddedPct: Math.round(sev * 12),
          });
        }
      }
    }
  }
}
