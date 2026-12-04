import { DriverStanding, GameMode, RaceConfig, RaceFlagState } from '../types/racing';

export interface RaceControlState {
  flagState: RaceFlagState;
  startLightsCount: number; // 0..5
  raceStarted: boolean;
  lightsOutSimMs: number | null;
  reactionTimeMs: number | null;
  jumpStart: boolean;
  vscTimerSec: number;
  safetyCarTimerSec: number;
  yellowZoneS: number | null;
  trackLimitWarnings: number;
  penaltySeconds: number;
  blueFlagWarning: boolean;
  pitSpeedLimitKmh: number;
}

export interface AuthoritativeRaceState {
  simTimeMs: number;
  stepCount: number;
  seed: number;
  config: RaceConfig;
  mode: GameMode;
  paused: boolean;
  finished: boolean;
  performanceMode: boolean;
  trackRubberLevel: number; // 0..1
  surfaceWetness: number; // 0..1
  raceControl: RaceControlState;
  standings: DriverStanding[];
}

export function createInitialRaceControl(mode: GameMode, pitSpeedLimitKmh = 80): RaceControlState {
  const rollingOrTimeTrial = mode !== 'grandprix';
  return {
    flagState: 'GREEN',
    startLightsCount: rollingOrTimeTrial ? 0 : 1,
    raceStarted: rollingOrTimeTrial,
    lightsOutSimMs: rollingOrTimeTrial ? 0 : null,
    reactionTimeMs: null,
    jumpStart: false,
    vscTimerSec: 0,
    safetyCarTimerSec: 0,
    yellowZoneS: null,
    trackLimitWarnings: 0,
    penaltySeconds: 0,
    blueFlagWarning: false,
    pitSpeedLimitKmh,
  };
}
