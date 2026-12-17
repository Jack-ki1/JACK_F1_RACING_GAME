import { GhostFrame, RaceFlagState } from '../types/racing';

export interface ReplayCarSnapshot {
  id: string;
  x: number;
  y: number;
  z: number;
  heading: number;
  speedKmh: number;
  gear: number;
  throttle?: number;
  brake?: number;
  progressT?: number;
  drsOpen?: boolean;
  ersActive?: boolean;
}

export interface ReplayIncidentMarker {
  simTimeMs: number;
  label: string;
  severity: 'info' | 'warning' | 'incident';
}

export interface ReplayBookmark {
  simTimeMs: number;
  label: string;
  cameraMode: string;
}

export interface ReplayFrame {
  simTimeMs: number;
  flagState: RaceFlagState;
  cars: ReplayCarSnapshot[];
}

export interface ReplayMetadata {
  circuitId: string;
  seed: number;
  createdAt: number;
  fixedHz: number;
}

/**
 * Fixed-rate replay buffer capturing car transforms, flags, incidents,
 * camera bookmarks, rewind/FF playback lookup, and GhostFrame extraction.
 */
export class ReplayRecorder {
  public readonly metadata: ReplayMetadata;
  public frames: ReplayFrame[] = [];
  public incidents: ReplayIncidentMarker[] = [];
  public bookmarks: ReplayBookmark[] = [];
  private maxFrames: number;
  private sampleIntervalMs: number;
  private lastSampleSimMs = -1000;

  constructor(circuitId: string, seed = 2026, maxDurationSec = 300, sampleHz = 25) {
    this.metadata = {
      circuitId,
      seed,
      createdAt: Date.now(),
      fixedHz: 120,
    };
    this.sampleIntervalMs = 1000 / sampleHz;
    this.maxFrames = Math.max(250, Math.round(maxDurationSec * sampleHz));
  }

  public reset(circuitId: string, seed = 2026): void {
    this.metadata.circuitId = circuitId;
    this.metadata.seed = seed;
    this.metadata.createdAt = Date.now();
    this.frames = [];
    this.incidents = [];
    this.bookmarks = [];
    this.lastSampleSimMs = -1000;
  }

  public capture(simTimeMs: number, flagState: RaceFlagState, cars: ReplayCarSnapshot[]): void {
    if (simTimeMs - this.lastSampleSimMs < this.sampleIntervalMs) return;
    this.lastSampleSimMs = simTimeMs;
    if (this.frames.length >= this.maxFrames) {
      this.frames.shift();
    }
    this.frames.push({
      simTimeMs,
      flagState,
      cars: cars.map((c) => ({ ...c })),
    });
  }

  public addIncident(simTimeMs: number, label: string, severity: 'info' | 'warning' | 'incident' = 'incident'): void {
    this.incidents.push({ simTimeMs, label, severity });
  }

  public addBookmark(simTimeMs: number, label: string, cameraMode: string): void {
    this.bookmarks.push({ simTimeMs, label, cameraMode });
  }

  public truncateAfter(simTimeMs: number): void {
    this.frames = this.frames.filter((f) => f.simTimeMs <= simTimeMs);
    this.incidents = this.incidents.filter((inc) => inc.simTimeMs <= simTimeMs);
    this.bookmarks = this.bookmarks.filter((bm) => bm.simTimeMs <= simTimeMs);
    this.lastSampleSimMs =
      this.frames.length > 0 ? this.frames[this.frames.length - 1].simTimeMs : -1000;
  }

  public getFrameAtTime(simTimeMs: number): ReplayFrame | null {
    if (this.frames.length === 0) return null;
    if (simTimeMs <= this.frames[0].simTimeMs) return this.frames[0];
    const last = this.frames[this.frames.length - 1];
    if (simTimeMs >= last.simTimeMs) return last;

    let lo = 0;
    let hi = this.frames.length - 1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      const t = this.frames[mid].simTimeMs;
      if (t < simTimeMs) lo = mid + 1;
      else if (t > simTimeMs) hi = mid - 1;
      else return this.frames[mid];
    }
    return this.frames[Math.max(0, Math.min(this.frames.length - 1, lo))];
  }

  /**
   * Extracts GhostFrames for a specific car ID (typically the player) over the recorded replay.
   */
  public exportGhostFrames(carId: string, startSimMs = 0): GhostFrame[] {
    const out: GhostFrame[] = [];
    for (let i = 0; i < this.frames.length; i++) {
      const f = this.frames[i];
      if (f.simTimeMs < startSimMs) continue;
      const c = f.cars.find((item) => item.id === carId);
      if (!c) continue;
      const halfY = c.heading * 0.5;
      out.push({
        t: (f.simTimeMs - startSimMs) / 1000,
        x: c.x,
        y: c.y,
        z: c.z,
        qx: 0,
        qy: Math.sin(halfY),
        qz: 0,
        qw: Math.cos(halfY),
        wheelSpin: (c.speedKmh / 3.6) * 0.25,
        steerAngle: 0,
      });
    }
    return out;
  }
}
