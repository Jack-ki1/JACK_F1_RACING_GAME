import { GameSettings, RaceConfig } from '../types/racing';
import {
  migrateLapRecord,
  migrateRaceConfig,
  migrateSettings,
  PERSISTENCE_SCHEMA_VERSION,
  VersionedLapRecord,
} from './schema';
import { listAllLapRecords, saveLapRecord } from './lapStore';
import { loadRaceConfig, loadSettings, saveRaceConfig, saveSettings } from './settingsStore';
import { ReplayFrame, ReplayIncidentMarker, ReplayMetadata } from '../simulation/ReplayRecorder';

export interface JackRaceProfileExport {
  format: 'jackrace-profile-v2';
  schemaVersion: number;
  exportedAt: number;
  settings: GameSettings;
  raceConfig: RaceConfig;
  lapRecords: VersionedLapRecord[];
}

export interface JackRaceReplayExport {
  format: 'jackrace-replay-v2';
  schemaVersion: number;
  metadata: ReplayMetadata;
  incidents: ReplayIncidentMarker[];
  frames: ReplayFrame[];
}

export function exportProfileBundle(): JackRaceProfileExport {
  return {
    format: 'jackrace-profile-v2',
    schemaVersion: PERSISTENCE_SCHEMA_VERSION,
    exportedAt: Date.now(),
    settings: loadSettings(),
    raceConfig: loadRaceConfig(),
    lapRecords: listAllLapRecords(),
  };
}

export function importProfileBundle(jsonText: string): {
  ok: boolean;
  importedRecords: number;
  settings: GameSettings;
  raceConfig: RaceConfig;
  error?: string;
} {
  try {
    const parsed = JSON.parse(jsonText) as Partial<JackRaceProfileExport>;
    if (!parsed || typeof parsed !== 'object') {
      return {
        ok: false,
        importedRecords: 0,
        settings: loadSettings(),
        raceConfig: loadRaceConfig(),
        error: 'Invalid JSON profile payload.',
      };
    }

    const settings = migrateSettings(parsed.settings ?? parsed);
    const raceConfig = migrateRaceConfig(parsed.raceConfig);
    saveSettings(settings);
    saveRaceConfig(raceConfig);

    let importedRecords = 0;
    if (Array.isArray(parsed.lapRecords)) {
      for (const item of parsed.lapRecords) {
        if (item && typeof item.circuitId === 'string') {
          const rec = migrateLapRecord(item.circuitId, item);
          saveLapRecord(item.circuitId, {
            bestLapMs: rec.bestLapMs,
            bestSectorsMs: rec.bestSectorsMs,
            ghostFrames: rec.ghostFrames,
          });
          importedRecords++;
        }
      }
    }

    return { ok: true, importedRecords, settings, raceConfig };
  } catch (err) {
    return {
      ok: false,
      importedRecords: 0,
      settings: loadSettings(),
      raceConfig: loadRaceConfig(),
      error: err instanceof Error ? err.message : 'Unable to parse profile JSON.',
    };
  }
}

export function exportReplayBundle(
  metadata: ReplayMetadata,
  incidents: ReplayIncidentMarker[],
  frames: ReplayFrame[]
): JackRaceReplayExport {
  return {
    format: 'jackrace-replay-v2',
    schemaVersion: PERSISTENCE_SCHEMA_VERSION,
    metadata,
    incidents,
    frames,
  };
}

export function triggerJsonDownload(filename: string, payload: unknown): void {
  if (typeof document === 'undefined' || typeof Blob === 'undefined') return;
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
