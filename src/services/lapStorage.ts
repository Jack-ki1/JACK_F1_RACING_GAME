import { GhostFrame, LapRecord } from '../types/racing';

const BEST_PREFIX = 'gorace_best_v1_';

export function loadLapRecord(circuitId: string): LapRecord {
  try {
    const raw = localStorage.getItem(`${BEST_PREFIX}${circuitId}`);
    if (!raw) {
      return { bestLapMs: null, bestSectorsMs: [null, null, null], ghostFrames: null };
    }
    const parsed = JSON.parse(raw) as Partial<LapRecord>;
    return {
      bestLapMs: typeof parsed.bestLapMs === 'number' ? parsed.bestLapMs : null,
      bestSectorsMs:
        Array.isArray(parsed.bestSectorsMs) && parsed.bestSectorsMs.length === 3
          ? [parsed.bestSectorsMs[0] ?? null, parsed.bestSectorsMs[1] ?? null, parsed.bestSectorsMs[2] ?? null]
          : [null, null, null],
      ghostFrames: Array.isArray(parsed.ghostFrames) ? parsed.ghostFrames : null,
    };
  } catch {
    return { bestLapMs: null, bestSectorsMs: [null, null, null], ghostFrames: null };
  }
}

export function saveLapRecord(circuitId: string, record: LapRecord): void {
  try {
    // Round ghost floats slightly to keep localStorage compact
    const compactGhost: GhostFrame[] | null = record.ghostFrames
      ? record.ghostFrames.map((f) => ({
          t: +f.t.toFixed(3),
          x: +f.x.toFixed(2),
          y: +f.y.toFixed(2),
          z: +f.z.toFixed(2),
          qx: +f.qx.toFixed(4),
          qy: +f.qy.toFixed(4),
          qz: +f.qz.toFixed(4),
          qw: +f.qw.toFixed(4),
          wheelSpin: +f.wheelSpin.toFixed(2),
          steerAngle: +f.steerAngle.toFixed(3),
        }))
      : null;

    localStorage.setItem(
      `${BEST_PREFIX}${circuitId}`,
      JSON.stringify({
        bestLapMs: record.bestLapMs,
        bestSectorsMs: record.bestSectorsMs,
        ghostFrames: compactGhost,
      })
    );
  } catch {
    // Ignore quota errors cleanly
  }
}

export function formatLapTime(ms: number | null): string {
  if (ms === null || !Number.isFinite(ms) || ms < 0) return '–';
  const totalMs = Math.round(ms);
  const minutes = Math.floor(totalMs / 60000);
  const seconds = Math.floor((totalMs % 60000) / 1000);
  const millis = totalMs % 1000;
  return `${minutes}:${String(seconds).padStart(2, '0')}.${String(millis).padStart(3, '0')}`;
}

export function formatSectorTime(ms: number | null): string {
  if (ms === null || !Number.isFinite(ms) || ms < 0) return '–';
  return (ms / 1000).toFixed(2);
}
