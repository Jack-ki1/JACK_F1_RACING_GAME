export const FIXED_HZ = 120;
export const FIXED_DT = 1 / FIXED_HZ;
export const MAX_ACCUM_SEC = 0.25;
export const MAX_CATCHUP_STEPS = 8;

export interface SimulationTickStats {
  stepsExecuted: number;
  alpha: number;
  simTimeMs: number;
  stepCount: number;
  performanceMode: boolean;
}

/**
 * Deterministic fixed-120 Hz simulation clock with bounded catch-up accumulator
 * and slow-device cadence detection.
 */
export class SimulationClock {
  private accumulator = 0;
  private stepCount = 0;
  private simTimeMs = 0;
  private slowFrameStreak = 0;
  private fastFrameStreak = 0;
  private performanceMode = false;

  public reset(initialSimTimeMs = 0): void {
    this.accumulator = 0;
    this.stepCount = 0;
    this.simTimeMs = initialSimTimeMs;
    this.slowFrameStreak = 0;
    this.fastFrameStreak = 0;
    this.performanceMode = false;
  }

  public getSimTimeMs(): number {
    return this.simTimeMs;
  }

  public getStepCount(): number {
    return this.stepCount;
  }

  public isPerformanceMode(): boolean {
    return this.performanceMode;
  }

  public rewindTo(stepCount: number, simTimeMs: number): void {
    this.accumulator = 0;
    this.stepCount = Math.max(0, Math.round(stepCount));
    this.simTimeMs = Math.max(0, simTimeMs);
  }

  /**
   * Advances simulation in exact FIXED_DT steps for the given wall-clock delta.
   * Identical input sequences across 30 / 60 / 120 Hz frame rates step through the
   * exact same fixed-timestep grid.
   */
  public advance(
    frameDeltaSec: number,
    stepCallback: (dt: number, stepIndex: number, simTimeMs: number) => void
  ): SimulationTickStats {
    const safeDelta = Number.isFinite(frameDeltaSec) && frameDeltaSec > 0 ? frameDeltaSec : 0;

    if (safeDelta > 0.045) {
      this.slowFrameStreak++;
      this.fastFrameStreak = 0;
      if (this.slowFrameStreak >= 18) {
        this.performanceMode = true;
      }
    } else {
      this.fastFrameStreak++;
      if (this.fastFrameStreak >= 90) {
        this.slowFrameStreak = 0;
        this.performanceMode = false;
      }
    }

    this.accumulator = Math.min(MAX_ACCUM_SEC, this.accumulator + safeDelta);

    let stepsExecuted = 0;
    while (this.accumulator >= FIXED_DT && stepsExecuted < MAX_CATCHUP_STEPS) {
      this.stepCount += 1;
      this.simTimeMs = (this.stepCount * 1000) / FIXED_HZ;
      stepCallback(FIXED_DT, this.stepCount, this.simTimeMs);
      this.accumulator -= FIXED_DT;
      stepsExecuted++;
    }

    // Drop excess backlog beyond bounded window rather than spiraling
    if (stepsExecuted >= MAX_CATCHUP_STEPS && this.accumulator > FIXED_DT) {
      this.accumulator = FIXED_DT * 0.5;
      this.performanceMode = true;
    }

    return {
      stepsExecuted,
      alpha: Math.max(0, Math.min(1, this.accumulator / FIXED_DT)),
      simTimeMs: this.simTimeMs,
      stepCount: this.stepCount,
      performanceMode: this.performanceMode,
    };
  }
}
