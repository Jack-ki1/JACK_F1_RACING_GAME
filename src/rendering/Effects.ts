import * as THREE from 'three';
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
}): void {
  const { particles, pos, forward, speedMs, slipAmount, onCurb, impactStrength, weather } = params;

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

  if (onCurb && Math.abs(speedMs) * 3.6 > 205 && Math.random() < 0.45) {
    for (let i = 0; i < 3; i++) {
      particles.spawnBurst(
        pos.x - forward.x * 1.4 + (Math.random() - 0.5) * 0.5,
        pos.y + 0.08,
        pos.z - forward.z * 1.4 + (Math.random() - 0.5) * 0.5,
        -forward.x * 6 + (Math.random() - 0.5) * 2.5,
        0.7 + Math.random() * 1.9,
        -forward.z * 6 + (Math.random() - 0.5) * 2.5,
        1.0,
        0.78,
        0.25,
        0.22
      );
    }
  }

  if ((slipAmount > 0.35 || (weather === 'Wet' && speedMs > 28)) && Math.random() < 0.6) {
    const isSpray = weather === 'Wet';
    particles.spawnBurst(
      pos.x - forward.x * 1.5 + (Math.random() - 0.5) * 1.4,
      pos.y + 0.2,
      pos.z - forward.z * 1.5 + (Math.random() - 0.5) * 1.4,
      (Math.random() - 0.5) * 2.2,
      isSpray ? 1.8 : 0.9,
      (Math.random() - 0.5) * 2.2,
      isSpray ? 0.85 : 0.9,
      isSpray ? 0.9 : 0.9,
      isSpray ? 0.96 : 0.9,
      isSpray ? 0.35 : 0.6
    );
  }
}
