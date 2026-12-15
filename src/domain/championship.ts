import { CIRCUITS } from '../data/circuits';
import { buildSeededRivalProfile } from '../rivals/PitStrategyPlanner';
import { hashSeedString, mulberry32 } from '../simulation/Rng';
import {
  AssistPresetId,
  CarEraId,
  DriverStanding,
  RivalDifficulty,
  WeatherMode,
} from '../types/racing';

export const F1_POINTS_TABLE: readonly number[] = [25, 18, 15, 12, 10, 8, 6, 4, 2, 1];

export type ChampionshipRoundCount = 3 | 5 | 8;

export const CHAMPIONSHIP_AUTHORED_CIRCUITS: readonly string[] = [
  'it-1922', // Monza (baked flagship)
  'be-1925', // Spa-Francorchamps (baked flagship)
  'gb-1948', // Silverstone (baked flagship)
  'mc-1929', // Monaco
  'jp-1962', // Suzuka
  'at-1969', // Spielberg
  'br-1940', // Interlagos
  'sg-2008', // Marina Bay
];

export const CHAMPIONSHIP_RIVAL_ROSTER = [
  { id: 'alder', name: 'Alder', color: '#047857' },
  { id: 'brandt', name: 'Brandt', color: '#18181b' },
  { id: 'castell', name: 'Castell', color: '#f1f5f9' },
  { id: 'dumont', name: 'Dumont', color: '#312e81' },
  { id: 'ekholm', name: 'Ekholm', color: '#64748b' },
  { id: 'ferro', name: 'Ferro', color: '#ea580c' },
  { id: 'garnier', name: 'Garnier', color: '#45322e' },
  { id: 'halvor', name: 'Halvor', color: '#701a75' },
  { id: 'ishii', name: 'Ishii', color: '#1e293b' },
  { id: 'juarez', name: 'Juarez', color: '#334155' },
] as const;

export interface QualiGridEntry {
  id: string;
  name: string;
  color: string;
  isPlayer: boolean;
  position: number;
  bestLapMs: number;
  gapMs: number;
}

export interface QualiSessionResult {
  circuitId: string;
  entries: QualiGridEntry[];
  playerGridSlot: number; // 0-indexed for RaceSession
  playerPosition: number;
  playerLapMs: number;
  poleLapMs: number;
}

export interface ChampionshipDriverStanding {
  id: string;
  name: string;
  color: string;
  isPlayer: boolean;
  points: number;
  wins: number;
  podiums: number;
  bestPos: number;
  lastPointsAwarded: number;
  dnfs: number;
}

export interface ChampionshipRoundResult {
  roundIndex: number;
  circuitId: string;
  circuitName: string;
  qualifyingPosition: number;
  playerFinishPosition: number;
  playerPoints: number;
  winnerName: string;
  playerDnf: boolean;
  classified: {
    id: string;
    name: string;
    position: number;
    points: number;
    dnf: boolean;
    penaltySeconds: number;
    finishTimeMs: number | null;
  }[];
}

export interface ChampionshipSeason {
  schemaVersion: number;
  id: string;
  title: string;
  seed: number;
  totalRounds: ChampionshipRoundCount;
  currentRoundIndex: number;
  circuitIds: string[];
  standings: ChampionshipDriverStanding[];
  history: ChampionshipRoundResult[];
  carEra: CarEraId;
  difficulty: RivalDifficulty;
  weather: WeatherMode;
  assistPreset: AssistPresetId;
  completed: boolean;
  createdAt: number;
  updatedAt: number;
}

export function getPointsForPosition(position: number, isDnf = false): number {
  if (isDnf || position < 1 || position > F1_POINTS_TABLE.length) return 0;
  return F1_POINTS_TABLE[position - 1] ?? 0;
}

export function simulateQualifyingGrid(params: {
  circuitId: string;
  trackLengthM: number;
  difficulty: RivalDifficulty;
  weather: WeatherMode;
  sessionSeed: number;
  playerBestQualiMs: number | null;
  playerColor?: string;
}): QualiSessionResult {
  const {
    circuitId,
    trackLengthM,
    difficulty,
    weather,
    sessionSeed,
    playerBestQualiMs,
    playerColor = '#e11d48',
  } = params;

  const isWet = weather === 'Drizzle' || weather === 'Wet' || weather === 'Rain' || weather === 'HeavyRain';
  const baseSpeedMs =
    difficulty === 'Ace' ? 67.5 : difficulty === 'Pro' ? 63.2 : 57.5;
  const wetScale = isWet ? 1.11 : 1.0;
  const baselineMs = (Math.max(2800, trackLengthM) / baseSpeedMs) * 1000 * wetScale;

  const entries: Omit<QualiGridEntry, 'position' | 'gapMs'>[] = CHAMPIONSHIP_RIVAL_ROSTER.map(
    (spec, idx) => {
      const traits = buildSeededRivalProfile(spec.id, idx, sessionSeed);
      const rng = mulberry32(hashSeedString(`${sessionSeed}:quali:${circuitId}:${spec.id}`));
      const skillGain = (idx - 4.5) * 0.0028;
      const teamFactor = 1 - traits.teamPaceDelta;
      const variance = 1 + (rng() * 2 - 1) * (0.009 - traits.consistency * 0.005);
      const bestLapMs = Math.round(baselineMs * (1 + skillGain) * teamFactor * variance);
      return {
        id: spec.id,
        name: spec.name,
        color: spec.color,
        isPlayer: false,
        bestLapMs,
      };
    }
  );

  // If the player skips or sets no valid time, use a seeded midfield estimate
  const fallbackPlayerMs = Math.round(baselineMs * 1.004);
  const resolvedPlayerMs =
    playerBestQualiMs && Number.isFinite(playerBestQualiMs) && playerBestQualiMs > 15000
      ? Math.round(playerBestQualiMs)
      : fallbackPlayerMs;

  entries.push({
    id: 'player',
    name: 'You',
    color: playerColor,
    isPlayer: true,
    bestLapMs: resolvedPlayerMs,
  });

  entries.sort((a, b) => a.bestLapMs - b.bestLapMs);
  const poleLapMs = entries[0]?.bestLapMs ?? resolvedPlayerMs;

  const full: QualiGridEntry[] = entries.map((e, i) => ({
    ...e,
    position: i + 1,
    gapMs: Math.max(0, e.bestLapMs - poleLapMs),
  }));

  const playerEntry = full.find((e) => e.isPlayer) ?? full[0];
  return {
    circuitId,
    entries: full,
    playerGridSlot: Math.max(0, playerEntry.position - 1),
    playerPosition: playerEntry.position,
    playerLapMs: playerEntry.bestLapMs,
    poleLapMs,
  };
}

export function createChampionshipSeason(params: {
  rounds: ChampionshipRoundCount;
  seed?: number;
  carEra?: CarEraId;
  difficulty?: RivalDifficulty;
  weather?: WeatherMode;
  assistPreset?: AssistPresetId;
  playerColor?: string;
}): ChampionshipSeason {
  const {
    rounds,
    seed = 2026,
    carEra = '2026',
    difficulty = 'Pro',
    weather = 'Dry',
    assistPreset = 'Rookie',
    playerColor = '#e11d48',
  } = params;

  const available = CHAMPIONSHIP_AUTHORED_CIRCUITS.filter((id) =>
    CIRCUITS.some((c) => c.id === id)
  );
  const circuitIds = available.slice(0, rounds);

  const standings: ChampionshipDriverStanding[] = [
    {
      id: 'player',
      name: 'You',
      color: playerColor,
      isPlayer: true,
      points: 0,
      wins: 0,
      podiums: 0,
      bestPos: 99,
      lastPointsAwarded: 0,
      dnfs: 0,
    },
    ...CHAMPIONSHIP_RIVAL_ROSTER.map((r) => ({
      id: r.id,
      name: r.name,
      color: r.color,
      isPlayer: false,
      points: 0,
      wins: 0,
      podiums: 0,
      bestPos: 99,
      lastPointsAwarded: 0,
      dnfs: 0,
    })),
  ];

  const now = Date.now();
  return {
    schemaVersion: 4,
    id: `champ-${seed}-${rounds}`,
    title: `${rounds}-Round Championship`,
    seed,
    totalRounds: rounds,
    currentRoundIndex: 0,
    circuitIds,
    standings,
    history: [],
    carEra,
    difficulty,
    weather,
    assistPreset,
    completed: false,
    createdAt: now,
    updatedAt: now,
  };
}

export function recordChampionshipRound(
  season: ChampionshipSeason,
  standings: readonly DriverStanding[],
  options?: {
    dnfIds?: readonly string[];
    qualifyingPosition?: number;
  }
): ChampionshipSeason {
  const dnfSet = new Set(options?.dnfIds ?? []);
  const roundIdx = Math.min(season.currentRoundIndex, Math.max(0, season.circuitIds.length - 1));
  const circuitId = season.circuitIds[roundIdx] ?? 'it-1922';
  const circuitName = CIRCUITS.find((c) => c.id === circuitId)?.name ?? circuitId;

  // Apply penalties & DNFs to final race classification
  const sorted = [...standings].sort((a, b) => {
    const aDnf = dnfSet.has(a.id);
    const bDnf = dnfSet.has(b.id);
    if (aDnf !== bDnf) return aDnf ? 1 : -1;
    if (a.finished && b.finished) {
      const ta = (a.finishTimeMs ?? 0) + (a.penaltySeconds ?? 0) * 1000;
      const tb = (b.finishTimeMs ?? 0) + (b.penaltySeconds ?? 0) * 1000;
      return ta - tb;
    }
    if (a.finished !== b.finished) return a.finished ? -1 : 1;
    return b.totalDistance - a.totalDistance;
  });

  const classified = sorted.map((row, idx) => {
    const position = idx + 1;
    const dnf = dnfSet.has(row.id);
    const points = getPointsForPosition(position, dnf);
    return {
      id: row.id,
      name: row.name,
      position,
      points,
      dnf,
      penaltySeconds: row.penaltySeconds ?? 0,
      finishTimeMs: row.finishTimeMs,
    };
  });

  const nextStandings: ChampionshipDriverStanding[] = season.standings.map((drv) => {
    const c = classified.find((x) => x.id === drv.id);
    if (!c) {
      return { ...drv, lastPointsAwarded: 0 };
    }
    return {
      ...drv,
      points: drv.points + c.points,
      wins: drv.wins + (c.position === 1 && !c.dnf ? 1 : 0),
      podiums: drv.podiums + (c.position <= 3 && !c.dnf ? 1 : 0),
      bestPos: Math.min(drv.bestPos, c.position),
      lastPointsAwarded: c.points,
      dnfs: drv.dnfs + (c.dnf ? 1 : 0),
    };
  });

  nextStandings.sort((a, b) => {
    if (b.points !== a.points) return b.points - a.points;
    if (b.wins !== a.wins) return b.wins - a.wins;
    return a.bestPos - b.bestPos;
  });

  const playerRes = classified.find((c) => c.id === 'player');
  const winner = classified[0];
  const roundEntry: ChampionshipRoundResult = {
    roundIndex: roundIdx,
    circuitId,
    circuitName,
    qualifyingPosition: options?.qualifyingPosition ?? (playerRes?.position ?? 1),
    playerFinishPosition: playerRes?.position ?? 1,
    playerPoints: playerRes?.points ?? 0,
    winnerName: winner?.name ?? 'Leader',
    playerDnf: playerRes?.dnf ?? false,
    classified,
  };

  const nextRoundIdx = season.currentRoundIndex + 1;
  const completed = nextRoundIdx >= season.totalRounds;

  return {
    ...season,
    currentRoundIndex: Math.min(nextRoundIdx, season.totalRounds),
    standings: nextStandings,
    history: [...season.history, roundEntry],
    completed,
    updatedAt: Date.now(),
  };
}
