import { GhostFrame, LapRecord } from '../types/racing';
import { migrateLapRecord, PERSISTENCE_SCHEMA_VERSION, VersionedLapRecord } from './schema';

const DB_NAME = 'jackrace_db_v2';
const DB_VERSION = 1;
const STORE_LAPS = 'lapRecords';
const LEGACY_BEST_PREFIX = 'gorace_best_v1_';
const V2_BEST_PREFIX = 'jackrace_best_v2_';

const memoryCache = new Map<string, VersionedLapRecord>();
let lastQuotaError: string | null = null;

function compactGhostFrames(frames: GhostFrame[] | null): GhostFrame[] | null {
  if (!frames || frames.length === 0) return null;
  return frames.map((f) => ({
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
  }));
}

function openDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_LAPS)) {
          db.createObjectStore(STORE_LAPS, { keyPath: 'circuitId' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function persistRecordToIdb(rec: VersionedLapRecord): Promise<void> {
  const db = await openDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_LAPS, 'readwrite');
      tx.objectStore(STORE_LAPS).put(rec);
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

export async function hydrateLapStoreFromIndexedDb(): Promise<void> {
  const db = await openDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_LAPS, 'readonly');
      const req = tx.objectStore(STORE_LAPS).getAll();
      req.onsuccess = () => {
        const rows = Array.isArray(req.result) ? req.result : [];
        for (const row of rows) {
          if (row && typeof row.circuitId === 'string') {
            memoryCache.set(row.circuitId, migrateLapRecord(row.circuitId, row));
          }
        }
        db.close();
        resolve();
      };
      req.onerror = () => {
        db.close();
        resolve();
      };
    } catch {
      db.close();
      resolve();
    }
  });
}

export function getLastPersistenceWarning(): string | null {
  return lastQuotaError;
}

export function loadLapRecord(circuitId: string): LapRecord {
  const mem = memoryCache.get(circuitId);
  if (mem) {
    return {
      bestLapMs: mem.bestLapMs,
      bestSectorsMs: [...mem.bestSectorsMs],
      ghostFrames: mem.ghostFrames,
    };
  }

  try {
    if (typeof localStorage !== 'undefined') {
      const raw =
        localStorage.getItem(`${V2_BEST_PREFIX}${circuitId}`) ??
        localStorage.getItem(`${LEGACY_BEST_PREFIX}${circuitId}`);
      if (raw) {
        const migrated = migrateLapRecord(circuitId, JSON.parse(raw));
        memoryCache.set(circuitId, migrated);
        return {
          bestLapMs: migrated.bestLapMs,
          bestSectorsMs: [...migrated.bestSectorsMs],
          ghostFrames: migrated.ghostFrames,
        };
      }
    }
  } catch {
    // Fall through to empty record
  }
  return { bestLapMs: null, bestSectorsMs: [null, null, null], ghostFrames: null };
}

export function saveLapRecord(circuitId: string, record: LapRecord): void {
  const compactGhost = compactGhostFrames(record.ghostFrames);
  const fullRecord: VersionedLapRecord = {
    schemaVersion: PERSISTENCE_SCHEMA_VERSION,
    circuitId,
    updatedAt: Date.now(),
    bestLapMs: record.bestLapMs,
    bestSectorsMs: [...record.bestSectorsMs],
    ghostFrames: compactGhost,
  };
  memoryCache.set(circuitId, fullRecord);
  lastQuotaError = null;

  // Store full record (including large ghost array) in IndexedDB asynchronously
  void persistRecordToIdb(fullRecord);

  // Mirror compact summary in localStorage for instant synchronous startup; trim ghost if quota exceeded
  if (typeof localStorage !== 'undefined') {
    const key = `${V2_BEST_PREFIX}${circuitId}`;
    try {
      localStorage.setItem(key, JSON.stringify(fullRecord));
    } catch {
      try {
        localStorage.setItem(
          key,
          JSON.stringify({
            ...fullRecord,
            ghostFrames: null,
          })
        );
        lastQuotaError = 'Browser storage tight — ghost data saved to IndexedDB only.';
      } catch {
        lastQuotaError = 'Browser storage quota reached — personal best kept in IndexedDB/session.';
      }
    }
  }
}

export function listAllLapRecords(): VersionedLapRecord[] {
  const map = new Map<string, VersionedLapRecord>(memoryCache);
  if (typeof localStorage !== 'undefined') {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k) continue;
      if (k.startsWith(V2_BEST_PREFIX) || k.startsWith(LEGACY_BEST_PREFIX)) {
        const id = k.replace(V2_BEST_PREFIX, '').replace(LEGACY_BEST_PREFIX, '');
        if (!map.has(id)) {
          map.set(id, migrateLapRecord(id, JSON.parse(localStorage.getItem(k) || 'null')));
        }
      }
    }
  }
  return Array.from(map.values());
}

export type ClearDataScope = 'records' | 'ghosts' | 'trackCache' | 'all';

export async function clearStoredData(scope: ClearDataScope): Promise<void> {
  if (scope === 'trackCache' || scope === 'all') {
    if (typeof localStorage !== 'undefined') {
      const keysToDelete: string[] = [];
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && (k.startsWith('gorace_geo_') || k.startsWith('gorace_elev_'))) {
          keysToDelete.push(k);
        }
      }
      keysToDelete.forEach((k) => localStorage.removeItem(k));
    }
  }

  if (scope === 'ghosts') {
    for (const [id, rec] of memoryCache.entries()) {
      const stripped = { ...rec, ghostFrames: null, updatedAt: Date.now() };
      memoryCache.set(id, stripped);
      void persistRecordToIdb(stripped);
      if (typeof localStorage !== 'undefined') {
        try {
          localStorage.setItem(`${V2_BEST_PREFIX}${id}`, JSON.stringify(stripped));
        } catch {
          // ignore
        }
      }
    }
  }

  if (scope === 'records' || scope === 'all') {
    memoryCache.clear();
    if (typeof localStorage !== 'undefined') {
      const keysToDelete: string[] = [];
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (
          k &&
          (k.startsWith(V2_BEST_PREFIX) ||
            k.startsWith(LEGACY_BEST_PREFIX) ||
            (scope === 'all' &&
              (k.startsWith('jackrace_settings_') ||
                k.startsWith('jackrace_racecfg_') ||
                k.startsWith('gorace_ai_learn'))))
        ) {
          keysToDelete.push(k);
        }
      }
      keysToDelete.forEach((k) => localStorage.removeItem(k));
    }
    const db = await openDb();
    if (db) {
      await new Promise<void>((resolve) => {
        try {
          const tx = db.transaction(STORE_LAPS, 'readwrite');
          tx.objectStore(STORE_LAPS).clear();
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
