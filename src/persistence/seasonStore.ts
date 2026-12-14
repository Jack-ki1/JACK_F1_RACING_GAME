import {
  ChampionshipSeason,
  ChampionshipRoundCount,
} from '../domain/championship';

const SEASON_DB_NAME = 'jackrace_season_db_v4';
const SEASON_STORE = 'seasons';
const ACTIVE_KEY = 'active_season';
const LS_SEASON_KEY = 'jackrace_active_season_v4';

let cachedSeason: ChampionshipSeason | null = null;

function openSeasonDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(SEASON_DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(SEASON_STORE)) {
          db.createObjectStore(SEASON_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function persistSeasonIdb(season: ChampionshipSeason | null): Promise<void> {
  const db = await openSeasonDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(SEASON_STORE, 'readwrite');
      const store = tx.objectStore(SEASON_STORE);
      if (season) {
        store.put(season, ACTIVE_KEY);
      } else {
        store.delete(ACTIVE_KEY);
      }
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    } catch {
      db.close();
      resolve();
    }
  });
}

export function migrateSeason(raw: unknown): ChampionshipSeason | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Partial<ChampionshipSeason>;
  if (
    typeof obj.id !== 'string' ||
    !Array.isArray(obj.circuitIds) ||
    obj.circuitIds.length === 0 ||
    !Array.isArray(obj.standings)
  ) {
    return null;
  }
  const rounds: ChampionshipRoundCount =
    obj.totalRounds === 5 || obj.totalRounds === 8 ? obj.totalRounds : 3;
  return {
    schemaVersion: 4,
    id: obj.id,
    title: typeof obj.title === 'string' ? obj.title : `${rounds}-Round Championship`,
    seed: typeof obj.seed === 'number' && Number.isFinite(obj.seed) ? obj.seed : 2026,
    totalRounds: rounds,
    currentRoundIndex:
      typeof obj.currentRoundIndex === 'number' && Number.isFinite(obj.currentRoundIndex)
        ? Math.max(0, Math.min(rounds, Math.floor(obj.currentRoundIndex)))
        : 0,
    circuitIds: obj.circuitIds.filter((c): c is string => typeof c === 'string'),
    standings: obj.standings.map((s) => ({
      id: String(s.id ?? ''),
      name: String(s.name ?? 'Driver'),
      color: String(s.color ?? '#94a3b8'),
      isPlayer: Boolean(s.isPlayer),
      points: typeof s.points === 'number' && Number.isFinite(s.points) ? s.points : 0,
      wins: typeof s.wins === 'number' && Number.isFinite(s.wins) ? s.wins : 0,
      podiums: typeof s.podiums === 'number' && Number.isFinite(s.podiums) ? s.podiums : 0,
      bestPos: typeof s.bestPos === 'number' && Number.isFinite(s.bestPos) ? s.bestPos : 99,
      lastPointsAwarded:
        typeof s.lastPointsAwarded === 'number' && Number.isFinite(s.lastPointsAwarded)
          ? s.lastPointsAwarded
          : 0,
      dnfs: typeof s.dnfs === 'number' && Number.isFinite(s.dnfs) ? s.dnfs : 0,
    })),
    history: Array.isArray(obj.history) ? obj.history : [],
    carEra: obj.carEra === '2026' ? '2026' : '2026',
    difficulty: obj.difficulty === 'Rookie' || obj.difficulty === 'Ace' ? obj.difficulty : 'Pro',
    weather: obj.weather ?? 'Dry',
    assistPreset:
      obj.assistPreset === 'Club' || obj.assistPreset === 'Pro' || obj.assistPreset === 'Sim'
        ? obj.assistPreset
        : 'Rookie',
    completed: Boolean(obj.completed),
    createdAt: typeof obj.createdAt === 'number' ? obj.createdAt : Date.now(),
    updatedAt: typeof obj.updatedAt === 'number' ? obj.updatedAt : Date.now(),
  };
}

export async function hydrateSeasonStoreFromIndexedDb(): Promise<ChampionshipSeason | null> {
  const db = await openSeasonDb();
  if (!db) return loadActiveSeason();
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(SEASON_STORE, 'readonly');
      const req = tx.objectStore(SEASON_STORE).get(ACTIVE_KEY);
      req.onsuccess = () => {
        const migrated = migrateSeason(req.result);
        if (migrated) {
          cachedSeason = migrated;
        }
        db.close();
        resolve(migrated ?? loadActiveSeason());
      };
      req.onerror = () => {
        db.close();
        resolve(loadActiveSeason());
      };
    } catch {
      db.close();
      resolve(loadActiveSeason());
    }
  });
}

export function loadActiveSeason(): ChampionshipSeason | null {
  if (cachedSeason) return cachedSeason;
  try {
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(LS_SEASON_KEY);
      if (raw) {
        cachedSeason = migrateSeason(JSON.parse(raw));
        return cachedSeason;
      }
    }
  } catch {
    // ignore corrupt storage
  }
  return null;
}

export function saveActiveSeason(season: ChampionshipSeason | null): void {
  cachedSeason = season ? migrateSeason(season) : null;
  void persistSeasonIdb(cachedSeason);
  if (typeof localStorage !== 'undefined') {
    try {
      if (cachedSeason) {
        localStorage.setItem(LS_SEASON_KEY, JSON.stringify(cachedSeason));
      } else {
        localStorage.removeItem(LS_SEASON_KEY);
      }
    } catch {
      // ignore storage quota errors; IndexedDB retains full record
    }
  }
}

export function clearActiveSeasonMemoryCache(): void {
  cachedSeason = null;
}
