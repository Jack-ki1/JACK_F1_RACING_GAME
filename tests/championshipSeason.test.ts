import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createChampionshipSeason,
  F1_POINTS_TABLE,
  getPointsForPosition,
  recordChampionshipRound,
  simulateQualifyingGrid,
} from '../src/domain/championship';
import { exportProfileBundle, importProfileBundle } from '../src/persistence/exportImport';
import { PERSISTENCE_SCHEMA_VERSION } from '../src/persistence/schema';
import {
  clearActiveSeasonMemoryCache,
  loadActiveSeason,
  migrateSeason,
  saveActiveSeason,
} from '../src/persistence/seasonStore';
import { DriverStanding } from '../src/types/racing';

test('P2-4 F1 points table, penalty classification, and qualifying grid ordering', () => {
  assert.deepEqual(F1_POINTS_TABLE, [25, 18, 15, 12, 10, 8, 6, 4, 2, 1]);
  assert.equal(getPointsForPosition(1), 25);
  assert.equal(getPointsForPosition(10), 1);
  assert.equal(getPointsForPosition(11), 0);
  assert.equal(getPointsForPosition(1, true), 0);

  const fastQuali = simulateQualifyingGrid({
    circuitId: 'it-1922',
    trackLengthM: 5793,
    difficulty: 'Pro',
    weather: 'Dry',
    sessionSeed: 2026,
    playerBestQualiMs: 74_200,
  });
  assert.equal(fastQuali.entries.length, 11);
  assert.equal(fastQuali.playerPosition, 1);
  assert.equal(fastQuali.playerGridSlot, 0);

  const slowQuali = simulateQualifyingGrid({
    circuitId: 'it-1922',
    trackLengthM: 5793,
    difficulty: 'Ace',
    weather: 'Dry',
    sessionSeed: 2026,
    playerBestQualiMs: 120_000,
  });
  assert.equal(slowQuali.playerPosition, 11);
  assert.equal(slowQuali.playerGridSlot, 10);
});

test('P2-4 full 3-round championship season persists mid-season, applies penalties/DNFs, and export/imports', () => {
  assert.ok(PERSISTENCE_SCHEMA_VERSION >= 4);

  let season = createChampionshipSeason({
    rounds: 3,
    seed: 9090,
    difficulty: 'Pro',
    weather: 'Dry',
  });
  assert.equal(season.circuitIds.length, 3);
  assert.equal(season.completed, false);

  const buildStandings = (playerFinishMs: number, playerPenalty = 0): DriverStanding[] => [
    {
      id: 'player',
      name: 'You',
      color: '#e11d48',
      isPlayer: true,
      position: 1,
      lap: 3,
      progressT: 1,
      totalDistance: 17000,
      gapSeconds: 0,
      finished: true,
      finishTimeMs: playerFinishMs,
      pitting: false,
      penaltySeconds: playerPenalty,
    },
    {
      id: 'alder',
      name: 'Alder',
      color: '#047857',
      isPlayer: false,
      position: 2,
      lap: 3,
      progressT: 1,
      totalDistance: 16950,
      gapSeconds: 1.5,
      finished: true,
      finishTimeMs: 242_000,
      pitting: false,
      penaltySeconds: 0,
    },
    {
      id: 'brandt',
      name: 'Brandt',
      color: '#18181b',
      isPlayer: false,
      position: 3,
      lap: 3,
      progressT: 1,
      totalDistance: 16900,
      gapSeconds: 3.0,
      finished: true,
      finishTimeMs: 244_000,
      pitting: false,
      penaltySeconds: 0,
    },
  ];

  // Round 1: player finishes first on road (240s) + 5s penalty -> drops behind Alder (242s) & Brandt (244s) -> P3 (15 pts)
  season = recordChampionshipRound(season, buildStandings(240_000, 5), { qualifyingPosition: 2 });
  assert.equal(season.currentRoundIndex, 1);
  assert.equal(season.history[0].playerFinishPosition, 3);
  assert.equal(season.history[0].playerPoints, 15);

  // Mid-season save + export/import + cache wipe simulation
  saveActiveSeason(season);
  const exported = exportProfileBundle();
  assert.equal(exported.activeSeason?.id, season.id);
  clearActiveSeasonMemoryCache();

  // JSON export/import round-trip must restore season cleanly
  const imported = importProfileBundle(JSON.stringify(exported));
  assert.equal(imported.ok, true);
  assert.equal(imported.activeSeason?.currentRoundIndex, 1);
  const resumed = loadActiveSeason();
  assert.ok(resumed);
  assert.equal(resumed.history.length, 1);

  // Round 2: player DNF -> 0 pts
  let next = recordChampionshipRound(resumed, buildStandings(240_000, 0), {
    dnfIds: ['player'],
    qualifyingPosition: 1,
  });
  assert.equal(next.history[1].playerPoints, 0);
  assert.equal(next.history[1].playerDnf, true);

  // Round 3: clean win -> +25 pts -> total 40 pts, season completed
  next = recordChampionshipRound(next, buildStandings(238_000, 0), { qualifyingPosition: 1 });
  assert.equal(next.completed, true);
  assert.equal(next.currentRoundIndex, 3);
  const playerRow = next.standings.find((s) => s.isPlayer);
  assert.equal(playerRow?.points, 40);
  assert.equal(playerRow?.wins, 1);
  assert.equal(playerRow?.dnfs, 1);

  // Corrupt payload safely rejected
  assert.equal(migrateSeason({ invalid: true }), null);
});
