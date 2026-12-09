import { LapTracePoint } from '../types/racing';

/**
 * Computes exact distance-aligned elapsed time (ms) on a reference lap trace
 * at normalized track distance progressT (0..1), matching Fast-F1 / OpenF1 distance deltas.
 */
export function interpolateTraceElapsedMs(
  trace: readonly LapTracePoint[] | null | undefined,
  progressT: number
): number | null {
  if (!trace || trace.length < 2) return null;
  const clampedT = Math.max(0, Math.min(1, progressT));

  if (clampedT <= trace[0].tNorm) {
    if (trace[0].tNorm <= 0.0001) return trace[0].elapsedMs;
    return (clampedT / trace[0].tNorm) * trace[0].elapsedMs;
  }

  const last = trace[trace.length - 1];
  if (clampedT >= last.tNorm) {
    return last.elapsedMs;
  }

  let lo = 0;
  let hi = trace.length - 1;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (trace[mid].tNorm <= clampedT) lo = mid;
    else hi = mid;
  }

  const a = trace[lo];
  const b = trace[hi];
  const span = Math.max(1e-6, b.tNorm - a.tNorm);
  const alpha = (clampedT - a.tNorm) / span;
  return a.elapsedMs + (b.elapsedMs - a.elapsedMs) * alpha;
}

/**
 * Resamples raw lap telemetry points onto a uniform normalized-distance grid
 * for compact storage and direct Fast-F1-style trace overlay charts.
 */
export function resampleLapTrace(
  raw: readonly LapTracePoint[],
  bins = 120
): LapTracePoint[] {
  if (raw.length === 0) return [];
  const sorted = [...raw].sort((a, b) => a.tNorm - b.tNorm);
  if (sorted.length === 1 || bins < 2) return sorted;

  const out: LapTracePoint[] = [];
  let cursor = 0;

  for (let i = 0; i < bins; i++) {
    const tNorm = i / (bins - 1);
    while (cursor < sorted.length - 2 && sorted[cursor + 1].tNorm < tNorm) {
      cursor++;
    }
    const a = sorted[cursor];
    const b = sorted[Math.min(sorted.length - 1, cursor + 1)];
    const span = b.tNorm - a.tNorm;
    const alpha = span > 1e-6 ? Math.max(0, Math.min(1, (tNorm - a.tNorm) / span)) : 0;

    out.push({
      tNorm: Number(tNorm.toFixed(4)),
      elapsedMs: Math.round(a.elapsedMs + (b.elapsedMs - a.elapsedMs) * alpha),
      speedKmh: Math.round(a.speedKmh + (b.speedKmh - a.speedKmh) * alpha),
      throttle: Number((a.throttle + (b.throttle - a.throttle) * alpha).toFixed(2)),
      brake: Number((a.brake + (b.brake - a.brake) * alpha).toFixed(2)),
      gear: alpha < 0.5 ? a.gear : b.gear,
      ersActive: alpha < 0.5 ? a.ersActive : b.ersActive,
      drsOpen: alpha < 0.5 ? a.drsOpen : b.drsOpen,
    });
  }

  return out;
}
