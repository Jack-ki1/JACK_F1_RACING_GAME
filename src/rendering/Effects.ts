import * as THREE from 'three';
import { SurfaceMaterial } from '../domain/vehicleState';
import { resolveWeatherProfile } from '../domain/weather';
import { RaceParticleSystem } from '../engine/particleSystem';
import { WeatherMode } from '../types/racing';

export interface SpraySkyTint {
  r: number;
  g: number;
  b: number;
}

export function emitExhaustBackfire(params: {
  particles: RaceParticleSystem;
  pos: THREE.Vector3;
  forward: THREE.Vector3;
  speedMs: number;
}): void {
  const { particles, pos, forward, speedMs } = params;
  const tailX = pos.x - forward.x * 2.18;
  const tailY = pos.y + 0.34;
  const tailZ = pos.z - forward.z * 2.18;
  const jetSpeed = 7.5 + Math.abs(speedMs) * 0.08;

  // Inner blue-white hot core
  particles.spawnBurst(
    tailX,
    tailY,
    tailZ,
    -forward.x * jetSpeed,
    0.25 + (Math.random() - 0.5) * 0.5,
    -forward.z * jetSpeed,
    0.62,
    0.84,
    1.0,
    0.11
  );

  // Orange-amber overrun flame embers
  for (let i = 0; i < 3; i++) {
    particles.spawnBurst(
      tailX + (Math.random() - 0.5) * 0.14,
      tailY + (Math.random() - 0.5) * 0.08,
      tailZ + (Math.random() - 0.5) * 0.14,
      -forward.x * (jetSpeed + Math.random() * 4.5) + (Math.random() - 0.5) * 1.4,
      0.35 + Math.random() * 0.75,
      -forward.z * (jetSpeed + Math.random() * 4.5) + (Math.random() - 0.5) * 1.4,
      1.0,
      0.56 + Math.random() * 0.24,
      0.14,
      0.14 + Math.random() * 0.04
    );
  }
}

export function emitRivalWetSpray(params: {
  particles: RaceParticleSystem;
  pos: THREE.Vector3;
  forward: THREE.Vector3;
  speedMs: number;
  sprayStrength?: number;
  skyTint?: SpraySkyTint;
}): void {
  const { particles, pos, forward, speedMs, sprayStrength = 0.8, skyTint } = params;
  if (sprayStrength <= 0.05 || Math.abs(speedMs) < 18 || Math.random() > 0.44 * sprayStrength) return;
  const mr = skyTint ? 0.55 * 0.85 + 0.45 * skyTint.r : 0.85;
  const mg = skyTint ? 0.55 * 0.9 + 0.45 * skyTint.g : 0.9;
  const mb = skyTint ? 0.55 * 0.96 + 0.45 * skyTint.b : 0.96;

  particles.spawnBurst(
    pos.x - forward.x * 2.15 + (Math.random() - 0.5) * 0.65,
    pos.y + 0.34,
    pos.z - forward.z * 2.15 + (Math.random() - 0.5) * 0.65,
    -forward.x * (speedMs * 0.16) + (Math.random() - 0.5) * 1.0,
    (1.25 + sprayStrength * 0.75) + Math.random() * 1.0,
    -forward.z * (speedMs * 0.16) + (Math.random() - 0.5) * 1.0,
    mr,
    mg,
    mb,
    0.34 + sprayStrength * 0.14
  );
}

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
  skyTint?: SpraySkyTint;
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
    skyTint,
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

  // Gravel / sand / dirt / grass dust plumes when sliding off-track
  if ((surface === 'gravel' || surface === 'grass' || surface === 'sand' || surface === 'dirt') && Math.abs(speedMs) > 9 && Math.random() < 0.72) {
    const isSand = surface === 'sand';
    const isDirt = surface === 'dirt';
    const isGravel = surface === 'gravel';
    const pr = isSand ? 0.88 : isDirt ? 0.56 : isGravel ? 0.68 : 0.42;
    const pg = isSand ? 0.76 : isDirt ? 0.46 : isGravel ? 0.62 : 0.48;
    const pb = isSand ? 0.55 : isDirt ? 0.34 : isGravel ? 0.52 : 0.34;
    for (const side of [-0.85, 0.85]) {
      particles.spawnBurst(
        pos.x - forward.x * 1.35 + rightX * side,
        pos.y + 0.14,
        pos.z - forward.z * 1.35 + rightZ * side,
        -forward.x * 3.5 + (Math.random() - 0.5) * 2.1,
        (isSand ? 1.35 : 1.1) + Math.random() * 1.5,
        -forward.z * 3.5 + (Math.random() - 0.5) * 2.1,
        pr,
        pg,
        pb,
        isSand ? 0.62 : 0.48
      );
    }
  }

  // Wet wheel wake spray & diffuser mist (stronger over standing puddles, scaled across Drizzle/Wet/HeavyRain/PostRain)
  const wp = resolveWeatherProfile(weather);
  const sprayLevel = Math.max(wp.sprayStrength, surface === 'puddle' ? 0.85 : 0);
  if (sprayLevel > 0.05 && speedMs > 16) {
    const puddleBoost = surface === 'puddle' ? 1.55 : surface === 'wet_line' ? 0.82 : 1.0;
    const mr = skyTint ? 0.55 * 0.85 + 0.45 * skyTint.r : 0.85;
    const mg = skyTint ? 0.55 * 0.91 + 0.45 * skyTint.g : 0.91;
    const mb = skyTint ? 0.55 * 0.97 + 0.45 * skyTint.b : 0.97;

    if (Math.random() < Math.min(0.96, (0.38 * sprayLevel * puddleBoost) + speedMs * 0.0042)) {
      for (const side of [-0.78, 0.78]) {
        particles.spawnBurst(
          pos.x - forward.x * 1.65 + rightX * side,
          pos.y + 0.24,
          pos.z - forward.z * 1.65 + rightZ * side,
          -forward.x * (speedMs * 0.14) + rightX * side * 0.85 + (Math.random() - 0.5) * 1.1,
          (0.95 + sprayLevel * 0.8) * puddleBoost + Math.random() * 1.1,
          -forward.z * (speedMs * 0.14) + rightZ * side * 0.85 + (Math.random() - 0.5) * 1.1,
          mr,
          mg,
          mb,
          0.32 + sprayLevel * 0.16
        );
      }
      // Central rear diffuser mist cone
      particles.spawnBurst(
        pos.x - forward.x * 2.25,
        pos.y + 0.38,
        pos.z - forward.z * 2.25,
        -forward.x * (speedMs * 0.18) + (Math.random() - 0.5) * 0.9,
        (1.25 + sprayLevel * 0.95) * puddleBoost,
        -forward.z * (speedMs * 0.18) + (Math.random() - 0.5) * 0.9,
        mr,
        mg,
        mb,
        0.36 + sprayLevel * 0.16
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
