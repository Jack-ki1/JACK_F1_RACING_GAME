import * as THREE from 'three';
import { SurfaceMaterial } from '../domain/vehicleState';
import { RaceParticleSystem } from '../engine/particleSystem';
import { WeatherMode } from '../types/racing';

export function emitRaceEffects(params: {
  particles: RaceParticleSystem;
  pos: THREE.Vector3;
  forward: THREE.Vector3;
  speedMs: number;
  slipAmount: number;
  onCurb: boolean;
  impactStrength: number;
  weather: WeatherMode;
  surface?: SurfaceMaterial;
  rideHeightMm?: number;
  floorStallActive?: boolean;
}): void {
  const {
    particles,
    pos,
    forward,
    speedMs,
    slipAmount,
    onCurb,
    impactStrength,
    weather,
    surface,
    rideHeightMm = 28,
    floorStallActive = false,
  } = params;
  const rightX = -forward.z;
  const rightZ = forward.x;

  // Barrier / car-to-car contact sparks
  if (impactStrength > 0.1) {
    for (let i = 0; i < 6; i++) {
      particles.spawnBurst(
        pos.x,
        pos.y + 0.35,
        pos.z,
        (Math.random() - 0.5) * 9,
        1.5 + Math.random() * 4,
        (Math.random() - 0.5) * 9,
        1.0,
        0.65,
        0.15,
        0.35
      );
    }
  }

  // Skid-block titanium sparks over curbs OR genuine aero plank bottoming (low rideHeightMm / floor stall)
  const speedKmh = Math.abs(speedMs) * 3.6;
  const curbSparks = onCurb && speedKmh > 175 && Math.random() < 0.48;
  const bottomingSparks = (rideHeightMm < 14 || floorStallActive) && speedKmh > 215 && Math.random() < 0.55;
  if (curbSparks || bottomingSparks) {
    const burstCount = bottomingSparks ? 4 : 3;
    for (let i = 0; i < burstCount; i++) {
      particles.spawnBurst(
        pos.x - forward.x * 1.35 + (Math.random() - 0.5) * 0.46,
        pos.y + 0.06,
        pos.z - forward.z * 1.35 + (Math.random() - 0.5) * 0.46,
        -forward.x * 7.5 + (Math.random() - 0.5) * 2.8,
        0.65 + Math.random() * 2.1,
        -forward.z * 7.5 + (Math.random() - 0.5) * 2.8,
        1.0,
        0.8,
        0.28,
        0.24
      );
    }
  }

  // Gravel / grass dust plumes when sliding off-track
  if ((surface === 'gravel' || surface === 'grass') && Math.abs(speedMs) > 10 && Math.random() < 0.65) {
    const isGravel = surface === 'gravel';
    for (const side of [-0.85, 0.85]) {
      particles.spawnBurst(
        pos.x - forward.x * 1.35 + rightX * side,
        pos.y + 0.14,
        pos.z - forward.z * 1.35 + rightZ * side,
        -forward.x * 3.5 + (Math.random() - 0.5) * 2.0,
        1.1 + Math.random() * 1.4,
        -forward.z * 3.5 + (Math.random() - 0.5) * 2.0,
        isGravel ? 0.68 : 0.42,
        isGravel ? 0.62 : 0.48,
        isGravel ? 0.52 : 0.34,
        0.48
      );
    }
  }

  // Wet wheel wake spray & diffuser mist (stronger over standing puddles)
  if (weather === 'Wet' && speedMs > 18) {
    const puddleBoost = surface === 'puddle' ? 1.55 : 1.0;
    if (Math.random() < Math.min(0.95, 0.45 * puddleBoost + speedMs * 0.004)) {
      for (const side of [-0.78, 0.78]) {
        particles.spawnBurst(
          pos.x - forward.x * 1.65 + rightX * side,
          pos.y + 0.24,
          pos.z - forward.z * 1.65 + rightZ * side,
          -forward.x * (speedMs * 0.14) + rightX * side * 0.8 + (Math.random() - 0.5) * 1.1,
          1.45 * puddleBoost + Math.random() * 1.2,
          -forward.z * (speedMs * 0.14) + rightZ * side * 0.8 + (Math.random() - 0.5) * 1.1,
          0.86,
          0.92,
          0.98,
          0.42
        );
      }
      // Central rear diffuser mist cone
      particles.spawnBurst(
        pos.x - forward.x * 2.25,
        pos.y + 0.38,
        pos.z - forward.z * 2.25,
        -forward.x * (speedMs * 0.18) + (Math.random() - 0.5) * 0.9,
        1.9 * puddleBoost,
        -forward.z * (speedMs * 0.18) + (Math.random() - 0.5) * 0.9,
        0.84,
        0.9,
        0.96,
        0.46
      );
    }
    return;
  }

  // Dry lockup / over-slip tire smoke
  if (slipAmount > 0.36 && Math.random() < 0.6) {
    particles.spawnBurst(
      pos.x - forward.x * 1.5 + (Math.random() - 0.5) * 1.2,
      pos.y + 0.2,
      pos.z - forward.z * 1.5 + (Math.random() - 0.5) * 1.2,
      (Math.random() - 0.5) * 2.0,
      0.85,
      (Math.random() - 0.5) * 2.0,
      0.9,
      0.91,
      0.93,
      0.58
    );
  }
}
