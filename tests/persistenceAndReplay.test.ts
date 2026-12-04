import assert from 'node:assert/strict';
import test from 'node:test';
import { exportProfileBundle, importProfileBundle } from '../src/persistence/exportImport';
import {
  DEFAULT_SETTINGS,
  migrateLapRecord,
  migrateRaceConfig,
  migrateSettings,
  PERSISTENCE_SCHEMA_VERSION,
} from '../src/persistence/schema';
import { ReplayRecorder } from '../src/simulation/ReplayRecorder';

test('ReplayRecorder captures keyframes, locates frames via binary search, and exports GhostFrames', () => {
  const rec = new ReplayRecorder('it-1922', 2026, 60, 20);
  for (let ms = 0; ms <= 500; ms += 50) {
    rec.capture(ms, 'GREEN', [
      { id: 'player', x: ms * 0.05, y: 0, z: 0, heading: 0, speedKmh: 220, gear: 6 },
    ]);
  }
  rec.addIncident(250, 'Minor lockup', 'warning');
  rec.addBookmark(300, 'Apex Pass', 'T-cam');

  assert.equal(rec.frames.length, 11);
  assert.equal(rec.incidents.length, 1);
  assert.equal(rec.bookmarks.length, 1);

  const midFrame = rec.getFrameAtTime(240);
  assert.ok(midFrame !== null && midFrame.simTimeMs >= 200 && midFrame.simTimeMs <= 250);

  const ghost = rec.exportGhostFrames('player', 100);
  assert.ok(ghost.length >= 8);
  assert.equal(ghost[0].t, 0);
});

test('Schema v1 -> v2 migration upgrades legacy F1 Ace, clamps out-of-range fields, and survives corrupt inputs', () => {
  const migratedCfg = migrateRaceConfig({
    difficulty: 'F1 Ace',
    totalLaps: 999,
    carVariantId: 'jr26-corsa',
  });
  assert.equal(migratedCfg.difficulty, 'Ace');
  assert.equal(migratedCfg.totalLaps, 78);
  assert.equal(migratedCfg.carVariantId, 'jr26-studio');

  const migratedSettings = migrateSettings({
    masterVolume: 4.5,
    steeringDeadzone: -1,
    hudLayout: { showKeybinds: false },
  });
  assert.equal(migratedSettings.masterVolume, 1);
  assert.equal(migratedSettings.steeringDeadzone, 0);
  assert.equal(migratedSettings.hudLayout.showKeybinds, false);
  assert.equal(migratedSettings.hudLayout.showTiming, DEFAULT_SETTINGS.hudLayout.showTiming);

  const migratedLap = migrateLapRecord('it-1922', {
    bestLapMs: 78500,
    bestSectorsMs: [25000, 'corrupt', 27000],
    ghostFrames: [{ t: 0, x: 1, y: 0, z: 2 }, { t: 'bad' }],
  });
  assert.equal(migratedLap.schemaVersion, PERSISTENCE_SCHEMA_VERSION);
  assert.deepEqual(migratedLap.bestSectorsMs, [25000, null, 27000]);
  assert.equal(migratedLap.ghostFrames?.length, 1);

  const invalidImport = importProfileBundle('{ not valid json');
  assert.equal(invalidImport.ok, false);
  assert.ok(typeof invalidImport.error === 'string');

  const bundle = exportProfileBundle();
  assert.equal(bundle.format, 'jackrace-profile-v2');
  assert.equal(bundle.schemaVersion, PERSISTENCE_SCHEMA_VERSION);
});
