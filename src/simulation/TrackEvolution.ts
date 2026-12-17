import { resolveWeatherProfile } from '../domain/weather';
import { WeatherMode } from '../types/racing';

/**
 * Dynamic Track Surface Evolution Field
 * Tracks 256 closed-loop spatial bins around the circuit for:
 *  - Racing-groove rubbering-in (0..1 -> +5.5% mechanical grip)
 *  - Off-line rubber marbles (0..1 -> -7% wide-line grip penalty)
 *  - Wet-to-dry racing-line water displacement over laps
 */

export const EVOLUTION_BINS = 256;

export interface SurfaceGripQuery {
  gripMultiplier: number;
  rubberPct: number;
  grooveBonusPct: number;
  drynessPct: number;
}

export class TrackEvolutionField {
  private rubber = new Float32Array(EVOLUTION_BINS);
  private marbles = new Float32Array(EVOLUTION_BINS);
  private wetness = new Float32Array(EVOLUTION_BINS);
  private weather: WeatherMode = 'Dry';
  private avgRubber = 0.08;
  private avgDryness = 1.0;
  private summaryAccum = 0;

  public reset(weather: WeatherMode): void {
    this.weather = weather;
    const wp = resolveWeatherProfile(weather);
    const initialWet = weather === 'Wet' || weather === 'HeavyRain' ? 1.0 : wp.wetness;
    const initialRubber = wp.isWet ? 0.03 + (1 - wp.wetness) * 0.05 : 0.08;
    for (let i = 0; i < EVOLUTION_BINS; i++) {
      this.rubber[i] = initialRubber;
      this.marbles[i] = 0.02;
      this.wetness[i] = initialWet;
    }
    this.avgRubber = initialRubber;
    this.avgDryness = 1 - initialWet;
    this.summaryAccum = 0;
  }

  public setWeather(weather: WeatherMode): void {
    this.weather = weather;
  }

  public recordCarPass(
    progressT: number,
    lateralOffsetM: number,
    speedMs: number,
    slipAmount: number,
    dt: number
  ): void {
    if (speedMs < 8) return;
    const idx = Math.floor(((progressT % 1) + 1) % 1 * EVOLUTION_BINS) % EVOLUTION_BINS;
    const absLat = Math.abs(lateralOffsetM);

    const wp = resolveWeatherProfile(this.weather);

    if (absLat < 4.4) {
      // Racing groove builds rubber and displaces surface moisture
      const rubberScale = wp.isRaining ? 0.14 : wp.isWet ? 0.55 : 1.0;
      const rubberGain = (0.004 + slipAmount * 0.01) * dt * rubberScale;
      this.rubber[idx] = Math.min(1.0, this.rubber[idx] + rubberGain);

      if (wp.isRaining && this.wetness[idx] < wp.wetness * 0.85) {
        this.wetness[idx] = Math.min(wp.wetness, this.wetness[idx] + wp.rainIntensity * 0.045 * dt);
      } else if (this.wetness[idx] > 0) {
        const rainReplenish = wp.rainIntensity * 0.009 * dt;
        const dryRate = (0.012 + (speedMs / 90) * 0.018) * dt * (0.2 + wp.dryingLineContrast * 0.9);
        const minWetFloor = wp.isRaining ? 0.14 + wp.rainIntensity * 0.32 : 0.04;
        this.wetness[idx] = Math.max(
          minWetFloor,
          Math.min(1.0, this.wetness[idx] - dryRate + rainReplenish * 0.35)
        );
      }

      // Deposit shed marbles slightly off-line
      this.marbles[idx] = Math.min(1.0, this.marbles[idx] + 0.0022 * (1 + slipAmount) * dt);
    } else if (absLat < 7.2) {
      // Wide off-line sweep scatters marbles slightly
      this.marbles[idx] = Math.max(0, this.marbles[idx] - 0.005 * dt);
    }

    this.summaryAccum += dt;
    if (this.summaryAccum >= 0.4) {
      this.summaryAccum = 0;
      let sumR = 0;
      let sumW = 0;
      for (let i = 0; i < EVOLUTION_BINS; i++) {
        sumR += this.rubber[i];
        sumW += this.wetness[i];
      }
      this.avgRubber = sumR / EVOLUTION_BINS;
      this.avgDryness = 1 - sumW / EVOLUTION_BINS;
    }
  }

  public sampleSurface(progressT: number, lateralOffsetM: number, out: SurfaceGripQuery): SurfaceGripQuery {
    const idx = Math.floor(((progressT % 1) + 1) % 1 * EVOLUTION_BINS) % EVOLUTION_BINS;
    const absLat = Math.abs(lateralOffsetM);
    const onGroove = absLat < 4.2;

    const rub = this.rubber[idx];
    const mar = this.marbles[idx];
    const wet = this.wetness[idx];

    let gripMult = 1.0;
    const wp = resolveWeatherProfile(this.weather);
    if (onGroove) {
      // Rubbered groove gives up to +5.5% grip in dry, plus wet-to-dry groove recovery
      const grooveBonus = rub * 0.055;
      const dryGrooveRecovery = wp.isWet ? (1 - wet) * (0.04 + wp.dryingLineContrast * 0.06) : 0;
      gripMult += grooveBonus + dryGrooveRecovery;
    } else if (absLat <= 7.2) {
      // Off-line marble penalty
      gripMult -= mar * 0.065;
    }

    out.gripMultiplier = Math.max(0.86, Math.min(1.12, gripMult));
    out.rubberPct = Math.round(this.avgRubber * 100);
    out.grooveBonusPct = Math.round(rub * 5.5 * 10) / 10;
    out.drynessPct = Math.round(this.avgDryness * 100);
    return out;
  }

  public getGlobalRubberPct(): number {
    return Math.round(this.avgRubber * 100);
  }
}
