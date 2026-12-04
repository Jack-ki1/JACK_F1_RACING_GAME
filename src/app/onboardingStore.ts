import { CIRCUITS, LIVERIES } from '../data/circuits';
import { CircuitMeta, GameSettings, LiveryOption, RaceConfig } from '../types/racing';
import { DEFAULT_RACE_CONFIG } from '../persistence/schema';

const ONBOARDING_KEY = 'jackrace_onboarding_v1';

export interface OnboardingState {
  hasLaunchedQuickRace: boolean;
  hasCompletedSession: boolean;
  lastPlayedCircuitId: string | null;
}

export interface QuickRacePreset {
  circuit: CircuitMeta;
  raceConfig: RaceConfig;
  livery: LiveryOption;
  settingsPatch: Partial<GameSettings>;
}

export function loadOnboardingState(): OnboardingState {
  try {
    if (typeof localStorage === 'undefined') {
      return { hasLaunchedQuickRace: false, hasCompletedSession: false, lastPlayedCircuitId: null };
    }
    const raw = localStorage.getItem(ONBOARDING_KEY);
    if (!raw) {
      return { hasLaunchedQuickRace: false, hasCompletedSession: false, lastPlayedCircuitId: null };
    }
    const parsed = JSON.parse(raw) as Partial<OnboardingState>;
    return {
      hasLaunchedQuickRace: Boolean(parsed.hasLaunchedQuickRace),
      hasCompletedSession: Boolean(parsed.hasCompletedSession),
      lastPlayedCircuitId: typeof parsed.lastPlayedCircuitId === 'string' ? parsed.lastPlayedCircuitId : null,
    };
  } catch {
    return { hasLaunchedQuickRace: false, hasCompletedSession: false, lastPlayedCircuitId: null };
  }
}

export function saveOnboardingState(patch: Partial<OnboardingState>): void {
  try {
    if (typeof localStorage === 'undefined') return;
    const prev = loadOnboardingState();
    localStorage.setItem(ONBOARDING_KEY, JSON.stringify({ ...prev, ...patch }));
  } catch {
    // ignore storage limits
  }
}

export function buildQuickRacePreset(currentSettings: GameSettings): QuickRacePreset {
  const monza = CIRCUITS.find((c) => c.id === 'it-1922') ?? CIRCUITS[0];
  const livery = LIVERIES[0];
  return {
    circuit: monza,
    livery,
    raceConfig: {
      ...DEFAULT_RACE_CONFIG,
      mode: 'grandprix',
      totalLaps: 3,
      difficulty: 'Rookie',
      weather: 'Dry',
      tireCompound: 'Soft',
      carEra: '2026',
      carVariantId: 'jr26-studio',
    },
    settingsPatch: {
      stabilityAssist: currentSettings.stabilityAssist === 'Off' ? 'Low' : currentSettings.stabilityAssist,
      brakingAssist: currentSettings.brakingAssist,
    },
  };
}
