import assert from 'node:assert/strict';
import test from 'node:test';
import {
  getAverageCarConditionPct,
  loadGarageCondition,
  recordSessionWear,
  repairAllCarParts,
  repairCarPart,
  simulateCarWearForDiagnostic,
} from '../src/persistence/garageStore';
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
  rec.addBookmark(300, 'Apex Pass', 'T-Cam');

  assert.equal(rec.frames.length, 11);
  assert.equal(rec.incidents.length, 1);
  assert.equal(rec.bookmarks.length, 1);

  const midFrame = rec.getFrameAtTime(240);
  assert.ok(midFrame !== null && midFrame.simTimeMs >= 200 && midFrame.simTimeMs <= 250);

  const ghost = rec.exportGhostFrames('player', 100);
  assert.ok(ghost.length >= 8);
  assert.equal(ghost[0].t, 0);
});

test('Schema migration upgrades legacy qualifying/eras, clamps out-of-range fields, and survives corrupt inputs', () => {
  const migratedCfg = migrateRaceConfig({
    difficulty: 'F1 Ace',
    totalLaps: 999,
    carVariantId: 'jr26-corsa',
    mode: 'qualifying',
    carEra: '2004',
    timePreset: 'Dusk',
  });
  assert.equal(migratedCfg.difficulty, 'Ace');
  assert.equal(migratedCfg.totalLaps, 78);
  assert.equal(migratedCfg.carVariantId, 'jr26-studio');
  assert.equal(migratedCfg.mode, 'free');
  assert.equal(migratedCfg.carEra, '2026');
  assert.equal(migratedCfg.carId, '2026');
  assert.equal(migratedCfg.rulesetId, 'f1-2026');
  assert.equal(migratedCfg.timePreset, 'Dusk');

  const invalidTimeCfg = migrateRaceConfig({ timePreset: 'InvalidTime' });
  assert.equal(invalidTimeCfg.timePreset, 'Day');

  const migratedRoadCar = migrateRaceConfig({
    carEra: 'porsche',
    carVariantId: 'porsche-gt3rs',
    totalLaps: 5,
  });
  assert.equal(migratedRoadCar.carEra, 'porsche');
  assert.equal(migratedRoadCar.carId, 'porsche');
  assert.equal(migratedRoadCar.rulesetId, 'gt3-na');
  assert.equal(migratedRoadCar.carVariantId, 'porsche-gt3rs');

  const migratedMissingMesh = migrateRaceConfig({ carEra: 'valkyrie', totalLaps: 5 });
  assert.equal(migratedMissingMesh.carEra, '2026');
  assert.equal(migratedMissingMesh.carId, '2026');
  assert.ok(PERSISTENCE_SCHEMA_VERSION >= 3);

  const migratedSettings = migrateSettings({
    audioEnabled: false,
    steeringDeadzone: -1,
    hudTextScale: 9.9,
    colorBlindFlags: true,
    hapticsEnabled: false,
    spotterCallouts: false,
    radioSpeechEnabled: true,
    hudTier: 'Minimal',
    ghostEnabled: false,
    graphicsQuality: 'Low',
    hudLayout: { showKeybinds: false, showTiming: false },
  });
  assert.equal(migratedSettings.audioEnabled, false);
  assert.equal(migratedSettings.masterVolume, 0);
  assert.equal(migratedSettings.steeringDeadzone, 0);
  assert.equal(migratedSettings.hudTextScale, 1.0);
  assert.equal(migratedSettings.colorBlindFlags, false);
  assert.equal(migratedSettings.hapticsEnabled, false);
  assert.equal(migratedSettings.spotterCallouts, false);
  assert.equal(migratedSettings.radioSpeechEnabled, true);
  assert.equal(migratedSettings.hudTier, 'Broadcast');
  assert.equal(migratedSettings.ghostEnabled, true);
  assert.equal(migratedSettings.graphicsQuality, 'High');
  assert.equal(migratedSettings.hudLayout.showKeybinds, true);
  assert.equal(migratedSettings.hudLayout.showTiming, DEFAULT_SETTINGS.hudLayout.showTiming);

  const migratedLap = migrateLapRecord('it-1922', {
    bestLapMs: 78500,
    bestSectorsMs: [25000, 'corrupt', 27000],
    ghostFrames: [{ t: 0, x: 1, y: 0, z: 2 }, { t: 'bad' }],
  });
  assert.equal(migratedLap.schemaVersion, PERSISTENCE_SCHEMA_VERSION);
  assert.deepEqual(migratedLap.bestSectorsMs, [25000, null, 27000]);
  assert.equal(migratedLap.ghostFrames?.length, 1);
});

test('Garage store tracks part wear and supports repairing individual or all parts cleanly', () => {
  const worn = simulateCarWearForDiagnostic('ferrari');
  assert.ok(getAverageCarConditionPct(worn) < 85);

  const afterPartFix = repairCarPart('ferrari', 'frontAero');
  assert.equal(afterPartFix.frontAero, 100);
  assert.ok(afterPartFix.tires < 100);

  const afterFixAll = repairAllCarParts('ferrari');
  assert.equal(getAverageCarConditionPct(afterFixAll), 100);

  const afterRace = recordSessionWear('ferrari', {
    damagePct: 18,
    remainingTireWearPct: 68,
    peakBrakeTempC: 840,
    distanceKm: 12,
  });
  assert.ok(afterRace.frontAero < 100 && afterRace.tires < 100 && afterRace.brakes < 100);
  assert.deepEqual(loadGarageCondition('ferrari'), afterRace);
});
