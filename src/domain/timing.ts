import { SectorDeltaColor, SectorState } from '../types/racing';

export interface LapTimingState {
  lapNumber: number;
  isOutLap: boolean;
  lapStartSimMs: number;
  currentLapMs: number;
  lastLapMs: number | null;
  bestLapMs: number | null;
  bestSectorsMs: [number | null, number | null, number | null];
  currentSectorsMs: [number | null, number | null, number | null];
  sectors: [SectorState, SectorState, SectorState];
  sectorMask: number; // bitmask of passed sectors in current lap: bit 0=S1, bit 1=S2
  lapInvalid: boolean;
  lastProgressT: number;
  theoreticalBestMs: number | null;
}

export function createInitialTimingState(
  existingBestLapMs: number | null = null,
  existingBestSectorsMs: [number | null, number | null, number | null] = [null, null, null],
  startWithOutLap = false
): LapTimingState {
  return {
    lapNumber: startWithOutLap ? 0 : 1,
    isOutLap: startWithOutLap,
    lapStartSimMs: 0,
    currentLapMs: 0,
    lastLapMs: null,
    bestLapMs: existingBestLapMs,
    bestSectorsMs: [...existingBestSectorsMs] as [number | null, number | null, number | null],
    currentSectorsMs: [null, null, null],
    sectors: [
      { timeMs: null, delta: 'neutral' },
      { timeMs: null, delta: 'neutral' },
      { timeMs: null, delta: 'neutral' },
    ],
    sectorMask: 0,
    lapInvalid: false,
    lastProgressT: 0,
    theoreticalBestMs: computeTheoreticalBestMs(existingBestSectorsMs),
  };
}

export function computeTheoreticalBestMs(
  sectors: [number | null, number | null, number | null]
): number | null {
  if (sectors[0] !== null && sectors[1] !== null && sectors[2] !== null) {
    return Math.round(sectors[0] + sectors[1] + sectors[2]);
  }
  return null;
}

function getSectorColor(timeMs: number, prevBestMs: number | null): SectorDeltaColor {
  if (prevBestMs === null) return 'purple';
  if (timeMs <= prevBestMs) return 'green';
  return 'yellow';
}

export interface TimingTickResult {
  lapCompleted: boolean;
  completedLapMs: number | null;
  newPersonalBest: boolean;
  sectorCompleted: 1 | 2 | 3 | null;
}

/**
 * Deterministic lap and 3-sector crossing evaluator.
 * Handles progress wrap across start/finish (prevT > 0.72 && currT < 0.28)
 * as well as small reverse movement near start line without false triggers.
 */
export function advanceLapTiming(
  state: LapTimingState,
  simTimeMs: number,
  prevProgressT: number,
  currProgressT: number,
  forwardSpeedMs: number,
  requireTimedSectorsForValidLap = true
): TimingTickResult {
  const result: TimingTickResult = {
    lapCompleted: false,
    completedLapMs: null,
    newPersonalBest: false,
    sectorCompleted: null,
  };

  if (!state.isOutLap) {
    state.currentLapMs = Math.max(0, simTimeMs - state.lapStartSimMs);
  }

  // Sector 1 boundary at T = 0.3333
  if (!state.isOutLap && prevProgressT < 1 / 3 && currProgressT >= 1 / 3 && (state.sectorMask & 1) === 0) {
    const s1 = Math.max(100, simTimeMs - state.lapStartSimMs);
    state.currentSectorsMs[0] = s1;
    state.sectorMask |= 1;
    const prevBest = state.bestSectorsMs[0];
    const color = getSectorColor(s1, prevBest);
    state.sectors[0] = { timeMs: s1, delta: color };
    if (!state.lapInvalid && (prevBest === null || s1 < prevBest)) {
      state.bestSectorsMs[0] = s1;
    }
    state.theoreticalBestMs = computeTheoreticalBestMs(state.bestSectorsMs);
    result.sectorCompleted = 1;
  }

  // Sector 2 boundary at T = 0.6667
  if (!state.isOutLap && prevProgressT < 2 / 3 && currProgressT >= 2 / 3 && (state.sectorMask & 2) === 0) {
    const s1 = state.currentSectorsMs[0] ?? (simTimeMs - state.lapStartSimMs) * 0.5;
    const s2 = Math.max(100, simTimeMs - state.lapStartSimMs - s1);
    state.currentSectorsMs[1] = s2;
    state.sectorMask |= 2;
    const prevBest = state.bestSectorsMs[1];
    const color = getSectorColor(s2, prevBest);
    state.sectors[1] = { timeMs: s2, delta: color };
    if (!state.lapInvalid && (prevBest === null || s2 < prevBest)) {
      state.bestSectorsMs[1] = s2;
    }
    state.theoreticalBestMs = computeTheoreticalBestMs(state.bestSectorsMs);
    result.sectorCompleted = 2;
  }

  // Start/finish line crossing forward wrap
  const crossedFinish = prevProgressT > 0.72 && currProgressT < 0.28 && forwardSpeedMs >= -2;
  if (crossedFinish) {
    if (state.isOutLap) {
      state.isOutLap = false;
      state.lapNumber = Math.max(1, state.lapNumber + 1);
      state.lapStartSimMs = simTimeMs;
      state.currentLapMs = 0;
      state.sectorMask = 0;
      state.lapInvalid = false;
      state.currentSectorsMs = [null, null, null];
      state.sectors = [
        { timeMs: null, delta: 'neutral' },
        { timeMs: null, delta: 'neutral' },
        { timeMs: null, delta: 'neutral' },
      ];
    } else {
      const lapElapsed = Math.max(1000, simTimeMs - state.lapStartSimMs);
      const hasEnoughSectors = !requireTimedSectorsForValidLap || state.sectorMask === 3;
      const s1 = state.currentSectorsMs[0] ?? lapElapsed / 3;
      const s2 = state.currentSectorsMs[1] ?? lapElapsed / 3;
      const s3 = Math.max(100, lapElapsed - s1 - s2);
      state.currentSectorsMs[2] = s3;

      const prevBestS3 = state.bestSectorsMs[2];
      state.sectors[2] = { timeMs: s3, delta: getSectorColor(s3, prevBestS3) };
      if (!state.lapInvalid && hasEnoughSectors && (prevBestS3 === null || s3 < prevBestS3)) {
        state.bestSectorsMs[2] = s3;
      }

      state.lastLapMs = lapElapsed;
      if (!state.lapInvalid && hasEnoughSectors && (state.bestLapMs === null || lapElapsed < state.bestLapMs)) {
        state.bestLapMs = lapElapsed;
        result.newPersonalBest = true;
      }

      state.theoreticalBestMs = computeTheoreticalBestMs(state.bestSectorsMs);
      result.lapCompleted = true;
      result.completedLapMs = lapElapsed;
      result.sectorCompleted = 3;

      state.lapNumber += 1;
      state.lapStartSimMs = simTimeMs;
      state.currentLapMs = 0;
      state.sectorMask = 0;
      state.lapInvalid = false;
      state.currentSectorsMs = [null, null, null];
    }
  }

  state.lastProgressT = currProgressT;
  return result;
}

export function cloneTimingState(t: LapTimingState): LapTimingState {
  return {
    ...t,
    bestSectorsMs: [...t.bestSectorsMs] as [number | null, number | null, number | null],
    currentSectorsMs: [...t.currentSectorsMs] as [number | null, number | null, number | null],
    sectors: [{ ...t.sectors[0] }, { ...t.sectors[1] }, { ...t.sectors[2] }],
  };
}
