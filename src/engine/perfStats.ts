import { PerfOverlayStats } from '../types/racing';

export function isPerfOverlayEnabled(): boolean {
  try {
    if (typeof window === 'undefined') return false;
    return new URLSearchParams(window.location.search).get('perf') === '1';
  } catch {
    return false;
  }
}

export class PerfStatsSampler {
  private readonly ring = new Float32Array(60);
  private readonly sortScratch = new Float32Array(60);
  private head = 0;
  private count = 0;
  private sumMs = 0;
  private lastSimSteps = 0;

  public readonly stats: PerfOverlayStats = {
    fps: 0,
    avgFrameMs: 0,
    p95FrameMs: 0,
    simStepsPerFrame: 0,
    performanceMode: false,
    drawCalls: 0,
    triangles: 0,
    geometries: 0,
    textures: 0,
  };

  public recordFrame(frameMs: number, simSteps: number): void {
    const clampedMs = Math.max(0.1, Math.min(500, frameMs));
    if (this.count === this.ring.length) {
      this.sumMs -= this.ring[this.head];
    } else {
      this.count++;
    }
    this.ring[this.head] = clampedMs;
    this.sumMs += clampedMs;
    this.head = (this.head + 1) % this.ring.length;
    this.lastSimSteps = simSteps;
  }

  public snapshot(
    performanceMode: boolean,
    renderCalls: number,
    triangles: number,
    geometries: number,
    textures: number
  ): PerfOverlayStats {
    const n = this.count;
    let avgMs = 0;
    let p95Ms = 0;

    if (n > 0) {
      avgMs = this.sumMs / n;
      for (let i = 0; i < n; i++) {
        this.sortScratch[i] = this.ring[i];
      }
      this.sortScratch.subarray(0, n).sort();
      const p95Idx = Math.min(n - 1, Math.floor(n * 0.95));
      p95Ms = this.sortScratch[p95Idx];
    }

    this.stats.fps = avgMs > 0 ? Math.round(1000 / avgMs) : 0;
    this.stats.avgFrameMs = avgMs;
    this.stats.p95FrameMs = p95Ms;
    this.stats.simStepsPerFrame = this.lastSimSteps;
    this.stats.performanceMode = performanceMode;
    this.stats.drawCalls = renderCalls;
    this.stats.triangles = triangles;
    this.stats.geometries = geometries;
    this.stats.textures = textures;
    return this.stats;
  }
}
