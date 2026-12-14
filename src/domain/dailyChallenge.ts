import { CIRCUITS } from '../data/circuits';
import { createSeededRng, hashSeedString } from '../simulation/Rng';
import { CircuitMeta, RaceConfig, TimePreset, TireCompound, WeatherMode } from '../types/racing';
import { getVisibleCircuits } from './featureFlags';
import { DEFAULT_RACE_CONFIG } from '../persistence/schema';

export interface DailyChallengeDescriptor {
  dateKey: string;
  seed: number;
  circuit: CircuitMeta;
  raceConfig: RaceConfig;
  shareUrlPath: string;
}

const DAILY_WEATHERS: readonly WeatherMode[] = ['Dry', 'Overcast', 'Drizzle', 'Wet', 'PostRain'];
const DAILY_TIRES: readonly TireCompound[] = ['Soft', 'Medium', 'Hard'];
const DAILY_TIMES: readonly TimePreset[] = ['Day', 'Morning', 'GoldenRain', 'Sunset', 'Dusk', 'Night'];
const DAILY_LAPS: readonly number[] = [3, 5];

export function todayUtcYmd(now = new Date()): string {
  const y = now.getUTCFullYear();
  const m = String(now.getUTCMonth() + 1).padStart(2, '0');
  const d = String(now.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function isValidDailyKey(raw: string | null | undefined): raw is string {
  if (!raw || !/^\d{4}-\d{2}-\d{2}$/.test(raw)) return false;
  const parsed = Date.parse(`${raw}T00:00:00Z`);
  return Number.isFinite(parsed);
}

export function parseDailyQueryParam(search: string): string | null {
  try {
    const params = new URLSearchParams(search);
    const val = params.get('daily');
    if (val === 'today' || val === '1') return todayUtcYmd();
    return isValidDailyKey(val) ? val : null;
  } catch {
    return null;
  }
}

export function buildDailyChallengeConfig(dateKey = todayUtcYmd()): DailyChallengeDescriptor {
  const safeKey = isValidDailyKey(dateKey) ? dateKey : todayUtcYmd();
  const seed = hashSeedString(`jack-race-daily:${safeKey}`, 2026);
  const rng = createSeededRng(seed);

  const visible = getVisibleCircuits(CIRCUITS);
  const pool = visible.length > 0 ? visible : CIRCUITS;
  const circuit = rng.pick(pool);
  const weather = rng.pick(DAILY_WEATHERS);
  const tireCompound = rng.pick(DAILY_TIRES);
  const totalLaps = rng.pick(DAILY_LAPS);
  const timePreset = rng.pick(DAILY_TIMES);

  const raceConfig: RaceConfig = {
    ...DEFAULT_RACE_CONFIG,
    mode: 'grandprix',
    totalLaps,
    difficulty: 'Pro',
    weather,
    tireCompound,
    assistPreset: 'Club',
    qualifyingEnabled: false,
    championshipRounds: undefined,
    championshipId: undefined,
    timePreset,
    seed,
  };

  return {
    dateKey: safeKey,
    seed,
    circuit,
    raceConfig,
    shareUrlPath: `/?daily=${safeKey}`,
  };
}
