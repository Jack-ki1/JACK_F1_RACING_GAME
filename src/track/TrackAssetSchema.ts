import { TrackData, TrackSample, TrackZone } from '../types/racing';

export const TRACK_HALF_WIDTH_M = 7.2;
export const TRACK_CURB_WIDTH_M = 1.15;
export const TRACK_RUNOFF_WIDTH_M = 4.6;
export const TRACK_BARRIER_HALF_WIDTH_M = 11.95;

export function getSafeBarrierOffset(sideSign: number, curvature: number, baseHalfWidth = TRACK_BARRIER_HALF_WIDTH_M): number {
  const offset = sideSign * baseHalfWidth;
  if (offset * curvature < -0.72) {
    const maxSafe = Math.max(TRACK_HALF_WIDTH_M + 0.8, 0.72 / Math.max(0.001, Math.abs(curvature)));
    return sideSign * Math.min(baseHalfWidth, maxSafe);
  }
  return offset;
}

export const DEFAULT_PIT_RANGE = {
  entryS: 0,
  boxS: 0,
  exitS: 0,
  speedLimitKmh: 80,
};

export function sampleTrackAtS(track: TrackData, s: number): TrackSample {
  const n = track.samples.length;
  const wrapped = ((s % track.totalLength) + track.totalLength) % track.totalLength;
  const exactIdx = (wrapped / track.totalLength) * n;
  const idx = Math.floor(exactIdx) % n;
  return track.samples[idx];
}

export function interpolateTrackSample(
  track: TrackData,
  s: number,
  outPos: { x: number; y: number; z: number },
  outTan: { x: number; y: number; z: number },
  outRight: { x: number; y: number; z: number }
): number {
  const n = track.samples.length;
  const wrapped = ((s % track.totalLength) + track.totalLength) % track.totalLength;
  const f = (wrapped / track.totalLength) * n;
  const i0 = Math.floor(f) % n;
  const i1 = (i0 + 1) % n;
  const alpha = f - Math.floor(f);
  const a = track.samples[i0];
  const b = track.samples[i1];

  outPos.x = a.position.x + (b.position.x - a.position.x) * alpha;
  outPos.y = a.position.y + (b.position.y - a.position.y) * alpha;
  outPos.z = a.position.z + (b.position.z - a.position.z) * alpha;

  let tx = a.tangent.x + (b.tangent.x - a.tangent.x) * alpha;
  let ty = a.tangent.y + (b.tangent.y - a.tangent.y) * alpha;
  let tz = a.tangent.z + (b.tangent.z - a.tangent.z) * alpha;
  const tLen = Math.hypot(tx, ty, tz) || 1;
  tx /= tLen;
  ty /= tLen;
  tz /= tLen;
  outTan.x = tx;
  outTan.y = ty;
  outTan.z = tz;

  let rx = a.right.x + (b.right.x - a.right.x) * alpha;
  let ry = a.right.y + (b.right.y - a.right.y) * alpha;
  let rz = a.right.z + (b.right.z - a.right.z) * alpha;
  const rLen = Math.hypot(rx, ry, rz) || 1;
  rx /= rLen;
  ry /= rLen;
  rz /= rLen;
  outRight.x = rx;
  outRight.y = ry;
  outRight.z = rz;

  return a.curvature + (b.curvature - a.curvature) * alpha;
}

/**
 * Derive up to 2 deterministic DRS activation zones from the longest low-curvature straights.
 */
export function deriveTrackDrsZones(samples: TrackSample[], totalLength: number): TrackZone[] {
  const n = samples.length;
  if (n < 20 || totalLength <= 400) return [];

  const ds = totalLength / n;
  const runs: { startIdx: number; endIdx: number; lenM: number }[] = [];
  let inRun = false;
  let runStart = 0;

  for (let i = 0; i < n; i++) {
    const isStraight = Math.abs(samples[i].curvature) < 0.0022;
    if (isStraight && !inRun) {
      inRun = true;
      runStart = i;
    } else if (!isStraight && inRun) {
      inRun = false;
      const lenM = (i - runStart) * ds;
      if (lenM >= 220) {
        runs.push({ startIdx: runStart, endIdx: i, lenM });
      }
    }
  }
  if (inRun) {
    const lenM = (n - runStart) * ds;
    if (lenM >= 220) {
      runs.push({ startIdx: runStart, endIdx: n - 1, lenM });
    }
  }

  if (runs.length === 0) {
    // Default pit-straight DRS zone (first 11% of lap)
    return [
      {
        startS: totalLength * 0.02,
        endS: totalLength * 0.13,
        detectionS: totalLength * 0.96,
        label: 'Main Straight DRS',
      },
    ];
  }

  runs.sort((a, b) => b.lenM - a.lenM);
  return runs.slice(0, 2).map((r, idx) => {
    const startS = ((r.startIdx / n) * totalLength + 35) % totalLength;
    const endS = Math.max(startS + 80, (r.endIdx / n) * totalLength - 28);
    const detectionS = (((startS - 95) % totalLength) + totalLength) % totalLength;
    return {
      startS,
      endS: Math.min(totalLength - 5, endS),
      detectionS,
      label: idx === 0 ? 'DRS Zone 1' : 'DRS Zone 2',
    };
  });
}

export function derivePitLaneRange(totalLength: number) {
  return {
    entryS: totalLength * 0.935,
    boxS: totalLength * 0.985,
    exitS: totalLength * 0.045,
    speedLimitKmh: 80,
  };
}

export function isSInDrsZone(s: number, zones: TrackZone[] | undefined, totalLength: number): boolean {
  if (!zones || zones.length === 0 || totalLength <= 0) return false;
  const wrapped = ((s % totalLength) + totalLength) % totalLength;
  for (let i = 0; i < zones.length; i++) {
    const z = zones[i];
    if (z.startS <= z.endS) {
      if (wrapped >= z.startS && wrapped <= z.endS) return true;
    } else if (wrapped >= z.startS || wrapped <= z.endS) {
      return true;
    }
  }
  return false;
}
