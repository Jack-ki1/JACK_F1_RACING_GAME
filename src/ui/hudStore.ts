import { useSyncExternalStore } from 'react';
import { HudTelemetry } from '../types/racing';

type Listener = () => void;

export const INITIAL_HUD_TELEMETRY: HudTelemetry = {
  speedKmh: 0,
  topSpeedKmh: 0,
  gear: 0,
  rpmRatio: 0.2,
  lapNumber: 0,
  totalLaps: 3,
  isOutLap: true,
  currentLapMs: 0,
  lastLapMs: null,
  bestLapMs: null,
  lapDeltaMs: null,
  lapInvalid: false,
  sectors: [
    { timeMs: null, delta: 'neutral' },
    { timeMs: null, delta: 'neutral' },
    { timeMs: null, delta: 'neutral' },
  ],
  progressT: 0,
  ghostProgressT: null,
  currentElevationM: 0,
  currentGradePct: 0,
  offTrack: false,
  paused: false,
  ghostEnabled: false,
  muted: false,
  hudHidden: false,
  raceMode: 'grandprix',
  carEra: '2026',
  startLightsCount: -1,
  raceStarted: true,
  reactionTimeMs: null,
  jumpStart: false,
  playerPosition: 1,
  totalCars: 11,
  standings: [],
  ersEnergy: 100,
  ersActive: false,
  ersAllowed: true,
  ersLabel: 'ERS',
  drsAvailable: false,
  drsOpen: false,
  drsAllowed: true,
  tireCompound: 'Soft',
  tireWear: 100,
  pitting: false,
  pitLimiterActive: false,
  pitSpeedKmh: 80,
  pitTimerSec: 0,
  pitStopCount: 0,
  overtakesCount: 0,
  canPitHere: false,
  steerVisualDeg: 0,
  gamepadConnected: false,
  flagState: 'GREEN',
  blueFlagWarning: false,
  trackLimitWarnings: 0,
  penaltySeconds: 0,
  damagePct: 0,
  punctureRisk: false,
  performanceMode: false,
  trackStatus: 'ready',
  criticalAlert: null,
  lapEventSeq: 0,
  lapEventKind: null,
  lapEventTitle: null,
  lapEventSub: null,
  liveTelemetry: {
    tireTempC: 86,
    tirePeakWindowPct: 92,
    dirtyAirLossPct: 0,
    slipstreamGainKmh: 0,
    trackRubberPct: 8,
    grooveGripBonusPct: 0.4,
    surfaceDrynessPct: 100,
  },
  radioMessage: null,
  battleRival: null,
  pitLaneOpen: true,
  driveThroughPending: false,
  overallBestSectorsMs: [null, null, null],
  nextPitCompound: 'Medium',
  flashbackAvailable: false,
  activeWeather: 'Dry',
};

let currentSnapshot: HudTelemetry = INITIAL_HUD_TELEMETRY;
let lastPublishTimeMs = 0;
const listeners = new Set<Listener>();
export const HUD_MIN_PUBLISH_INTERVAL_MS = 34; // <= 29.4 Hz hard throttle

export function subscribeHudStore(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getHudSnapshot(): HudTelemetry {
  return currentSnapshot;
}

export function publishHudTelemetry(snapshot: HudTelemetry, immediate = false, nowMs = Date.now()): boolean {
  if (!immediate && nowMs - lastPublishTimeMs < HUD_MIN_PUBLISH_INTERVAL_MS) {
    return false;
  }
  lastPublishTimeMs = nowMs;
  currentSnapshot = snapshot;
  listeners.forEach((l) => l());
  return true;
}

export function resetHudTelemetry(): void {
  currentSnapshot = INITIAL_HUD_TELEMETRY;
  lastPublishTimeMs = 0;
  listeners.forEach((l) => l());
}

export function useHudSelector<T>(selector: (t: HudTelemetry) => T): T {
  return useSyncExternalStore(
    subscribeHudStore,
    () => selector(currentSnapshot),
    () => selector(INITIAL_HUD_TELEMETRY)
  );
}
