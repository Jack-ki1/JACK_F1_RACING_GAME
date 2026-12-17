import assert from 'node:assert/strict';
import test from 'node:test';
import leaderboardHandler, { resetLeaderboardStateForTests } from '../api/leaderboard';
import { CIRCUITS } from '../src/data/circuits';
import { cloneTimingState, createInitialTimingState } from '../src/domain/timing';
import { cloneVehicleState } from '../src/domain/vehicleState';
import { resolveDynamicWeatherAtProgress } from '../src/domain/weather';
import { validateLeaderboardPost } from '../src/input/signalingContract';
import {
  awardRaceCredits,
  calculateRaceCredits,
  getCarUpgradeModifiers,
  loadCareerCredits,
  loadCarUpgrades,
  purchaseCarUpgrade,
} from '../src/persistence/garageStore';
import { DEFAULT_CAR_SETUP, DEFAULT_RACE_CONFIG } from '../src/persistence/schema';
import { resolveVehicleCollisions } from '../src/simulation/CollisionWorld';
import { RaceControl } from '../src/simulation/RaceControl';
import { RaceDirector } from '../src/simulation/RaceDirector';
import { ReplayRecorder } from '../src/simulation/ReplayRecorder';
import { SimulationClock } from '../src/simulation/SimulationClock';
import { createVehicleState, stepVehicleDynamics } from '../src/simulation/VehicleModel';
import { resolvePitCorridorEnvelope } from '../src/simulation/WheelContact';
import { ensureTrackDesign } from '../src/track/TrackDesign';
import { buildCircularTrackData } from './helpers';

test('Pit speed limiter clamps speed inside pit corridor and RaceControl penalizes speeding', () => {
  const { track, spatialIndex } = buildCircularTrackData(400, 360);
  const design = ensureTrackDesign(track);
  const boxNode = design.pitPath.find((n) => n.isBox) ?? design.pitPath[Math.floor(design.pitPath.length * 0.5)];
  const startS = boxNode.sRatio * track.totalLength;
  const pitEnv = resolvePitCorridorEnvelope(design, startS, track.totalLength, boxNode.lateralOffsetM);
  assert.equal(pitEnv.inPitWindow, true);
  assert.equal(pitEnv.isInsidePitCorridor, true);

  const player = createVehicleState({
    id: 'player',
    name: 'Player',
    color: '#ef4444',
    isPlayer: true,
    eraId: '2026',
    compound: 'Soft',
    track,
    startS,
    startLateralOffsetM: pitEnv.pitCenterLatM,
  });
  player.inPitLane = true;
  player.forwardSpeedMs = 36; // 129.6 km/h -> speeding above 80 km/h (22.22 m/s)
  player.vx = Math.sin(player.heading) * 36;
  player.vz = Math.cos(player.heading) * 36;

  const rc = new RaceControl({ ...DEFAULT_RACE_CONFIG, mode: 'grandprix', seed: 101 }, 80);
  rc.state.raceStarted = true;

  const stepRes = rc.step({
    dt: 1 / 120,
    simTimeMs: 5000,
    player,
    allCars: [player],
    playerThrottle: 1,
    track,
    collisions: [],
    mode: 'grandprix',
  });
  assert.equal(stepRes.newPenaltySec, 5);
  assert.equal(rc.state.penaltySeconds, 5);

  // Step VehicleModel with pitLimiter active -> forwardSpeedMs must decelerate down to <= pitSpeedLimitMs
  const pitLimitMs = 80 / 3.6;
  for (let i = 0; i < 180; i++) {
    stepVehicleDynamics(
      player,
      {
        steer: 0,
        throttle: 1,
        brake: 0,
        handbrake: false,
        ersDeploy: false,
        drsRequest: false,
        pitRequest: false,
      },
      {
        track,
        spatialIndex,
        weather: 'Dry',
        setup: { ...DEFAULT_CAR_SETUP },
        stabilityAssist: 'Low',
        trackRubberLevel: 0.4,
        flagState: 'GREEN',
        raceStarted: true,
        leadGapM: Infinity,
        leadLateralDeltaM: 0,
        inDrsZone: false,
        drsEligible: false,
        pitSpeedLimitMs: pitLimitMs,
      },
      1 / 120
    );
  }
  assert.equal(player.pitLimiterActive, true);
  assert.ok(
    player.forwardSpeedMs <= pitLimitMs + 0.05,
    `Expected pit limiter to hold <= ${pitLimitMs.toFixed(2)} m/s, got ${player.forwardSpeedMs.toFixed(2)} m/s`
  );
});

test('resolveDynamicWeatherAtProgress produces deterministic multi-phase weather across seeds', () => {
  // Pattern 0 (seed % 3 === 0): Overcast -> Drizzle -> Wet -> PostRain
  assert.equal(resolveDynamicWeatherAtProgress(300, 0.1), 'Overcast');
  assert.equal(resolveDynamicWeatherAtProgress(300, 0.3), 'Drizzle');
  assert.equal(resolveDynamicWeatherAtProgress(300, 0.6), 'Wet');
  assert.equal(resolveDynamicWeatherAtProgress(300, 0.9), 'PostRain');

  // Pattern 1 (seed % 3 === 1): Dry -> Overcast -> Drizzle -> HeavyRain -> PostRain
  assert.equal(resolveDynamicWeatherAtProgress(301, 0.1), 'Dry');
  assert.equal(resolveDynamicWeatherAtProgress(301, 0.25), 'Overcast');
  assert.equal(resolveDynamicWeatherAtProgress(301, 0.45), 'Drizzle');
  assert.equal(resolveDynamicWeatherAtProgress(301, 0.65), 'HeavyRain');
  assert.equal(resolveDynamicWeatherAtProgress(301, 0.9), 'PostRain');

  // Pattern 2 (seed % 3 === 2): Dry -> Overcast -> Drizzle -> Wet
  assert.equal(resolveDynamicWeatherAtProgress(302, 0.2), 'Dry');
  assert.equal(resolveDynamicWeatherAtProgress(302, 0.5), 'Overcast');
  assert.equal(resolveDynamicWeatherAtProgress(302, 0.75), 'Drizzle');
  assert.equal(resolveDynamicWeatherAtProgress(302, 0.95), 'Wet');

  // Deterministic across repeated calls and clamped outside [0, 1]
  assert.equal(resolveDynamicWeatherAtProgress(301, -2), resolveDynamicWeatherAtProgress(301, 0));
  assert.equal(resolveDynamicWeatherAtProgress(301, 5), resolveDynamicWeatherAtProgress(301, 1));
});

test('CollisionWorld transfers greater momentum to lighter chassis (JR-26 vs heavier Ferrari F40)', () => {
  const { track } = buildCircularTrackData(400, 360);
  const f1Car = createVehicleState({
    id: 'light-2026',
    name: 'JR-26',
    color: '#ef4444',
    isPlayer: true,
    eraId: '2026', // 768 kg
    compound: 'Soft',
    track,
    startS: 100,
    startLateralOffsetM: 0,
  });
  const heavyCar = createVehicleState({
    id: 'heavy-ferrari',
    name: 'F40',
    color: '#dc2626',
    isPlayer: false,
    eraId: 'ferrari', // 1560 kg
    compound: 'Soft',
    track,
    startS: 100,
    startLateralOffsetM: 0,
  });

  // Side-by-side overlap along X axis with opposite lateral closing speeds
  f1Car.x = 0;
  f1Car.z = 0;
  f1Car.heading = 0;
  f1Car.vx = 14;
  f1Car.vz = 0;

  heavyCar.x = 1.1;
  heavyCar.z = 0;
  heavyCar.heading = 0;
  heavyCar.vx = -14;
  heavyCar.vz = 0;

  const events: Parameters<typeof resolveVehicleCollisions>[1] = [];
  resolveVehicleCollisions([f1Car, heavyCar], events);

  assert.equal(events.length, 1);
  const dvLight = Math.abs(f1Car.vx - 14);
  const dvHeavy = Math.abs(heavyCar.vx - -14);
  assert.ok(
    dvLight > dvHeavy * 1.5,
    `Expected lighter 768kg chassis Δv (${dvLight.toFixed(2)}) > 1.5x heavier 1560kg chassis Δv (${dvHeavy.toFixed(2)})`
  );
});

test('Career Credits and R&D upgrades compute rewards, deduct credits, and scale car modifiers', () => {
  const breakdown = calculateRaceCredits({
    position: 1,
    totalCars: 10,
    fastestLap: true,
    overtakes: 4,
    cleanRace: true,
    isGrandPrix: true,
  });
  assert.equal(breakdown.finishBonus, 1000);
  assert.equal(breakdown.fastestLapBonus, 220);
  assert.equal(breakdown.overtakesBonus, 180);
  assert.equal(breakdown.cleanBonus, 180);
  assert.equal(breakdown.total, 1580);

  const beforeCredits = loadCareerCredits();
  const awarded = awardRaceCredits({
    position: 2,
    totalCars: 10,
    fastestLap: false,
    overtakes: 2,
    cleanRace: false,
    isGrandPrix: true,
  });
  assert.equal(awarded.breakdown.total, 760 + 90);
  assert.equal(awarded.balance, beforeCredits + awarded.breakdown.total);

  const era = '2026';
  const prevUpgrades = { ...loadCarUpgrades(era) };
  const modsBefore = { ...getCarUpgradeModifiers(era) };
  const purchase = purchaseCarUpgrade(era, 'aero');
  assert.equal(purchase.success, true);
  assert.equal(purchase.upgrades.aero, prevUpgrades.aero + 1);
  assert.ok(purchase.credits < awarded.balance);

  const modsAfter = getCarUpgradeModifiers(era);
  assert.ok(modsAfter.aeroDownforceMul > modsBefore.aeroDownforceMul);
  assert.ok(modsAfter.aeroDragMul < modsBefore.aeroDragMul);
});

test('Flashback snapshot utilities isolate state and rewind Clock, Replay, RaceControl, and RaceDirector', () => {
  const { track } = buildCircularTrackData(400, 360);
  const orig = createVehicleState({
    id: 'player',
    name: 'Player',
    color: '#ef4444',
    isPlayer: true,
    eraId: '2026',
    compound: 'Soft',
    track,
    startS: 50,
    startLateralOffsetM: 0,
  });
  orig.damage.frontWingLoss = 0.1;
  orig.wheels[0].wear = 0.85;
  const cloned = cloneVehicleState(orig);
  cloned.damage.frontWingLoss = 0.4;
  cloned.wheels[0].wear = 0.2;
  assert.equal(orig.damage.frontWingLoss, 0.1);
  assert.equal(orig.wheels[0].wear, 0.85);

  const timing = createInitialTimingState();
  timing.currentLapMs = 14250;
  timing.currentSectorsMs = [4100, 5200, null];
  const timingSnap = cloneTimingState(timing);
  timing.currentLapMs = 29000;
  timing.currentSectorsMs[0] = 9999;
  assert.equal(timingSnap.currentLapMs, 14250);
  assert.equal(timingSnap.currentSectorsMs[0], 4100);

  const clock = new SimulationClock();
  clock.advance(0.1, () => {});
  const savedSteps = clock.getStepCount();
  const savedTimeMs = clock.getSimTimeMs();
  clock.advance(0.1, () => {});
  assert.ok(clock.getStepCount() > savedSteps);
  clock.rewindTo(savedSteps, savedTimeMs);
  assert.equal(clock.getStepCount(), savedSteps);
  assert.equal(clock.getSimTimeMs(), savedTimeMs);

  const replay = new ReplayRecorder('it-1922', 2026);
  replay.capture(0, 'GREEN', [{ id: 'player', x: 0, y: 0, z: 0, heading: 0, speedKmh: 0, gear: 1 }]);
  replay.capture(100, 'GREEN', [{ id: 'player', x: 1, y: 0, z: 0, heading: 0, speedKmh: 50, gear: 2 }]);
  replay.capture(250, 'SC', [{ id: 'player', x: 3, y: 0, z: 0, heading: 0, speedKmh: 90, gear: 3 }]);
  replay.addIncident(220, 'Crash', 'incident');
  replay.truncateAfter(120);
  assert.equal(replay.frames.length, 2);
  assert.equal(replay.incidents.length, 0);

  const rc = new RaceControl({ ...DEFAULT_RACE_CONFIG, mode: 'grandprix', seed: 11 }, 80);
  rc.state.raceStarted = true;
  rc.state.penaltySeconds = 0;
  const rcSnap = rc.getFlashbackSnapshot();
  rc.state.penaltySeconds = 10;
  rc.state.trackLimitWarnings = 4;
  rc.restoreFlashbackSnapshot(rcSnap);
  assert.equal(rc.state.penaltySeconds, 0);
  assert.equal(rc.state.trackLimitWarnings, 0);

  const rd = new RaceDirector();
  rd.reset(11, 'Dry');
  const rdSnap = rd.getFlashbackSnapshot();
  rd.flagState = 'SC';
  rd.collisionFaultCount = 2;
  rd.driveThroughPending = true;
  rd.restoreFlashbackSnapshot(rdSnap);
  assert.equal(rd.flagState, 'GREEN');
  assert.equal(rd.collisionFaultCount, 0);
  assert.equal(rd.driveThroughPending, false);
});

test('Leaderboard validation and /api/leaderboard reject invalid traces, unknown circuits, impossible speeds, and rate bursts', () => {
  resetLeaderboardStateForTests();
  const monza = CIRCUITS.find((c) => c.id === 'it-1922') ?? CIRCUITS[0];
  const minPlausibleMs = Math.round((monza.lengthKm / 420) * 3_600_000);

  // Contract rejects malformed or out-of-range trace samples
  const badTrace = validateLeaderboardPost({
    circuitId: monza.id,
    driverTag: 'MAX',
    lapTimeMs: minPlausibleMs + 15000,
    carEra: '2026',
    weather: 'Dry',
    trace: [{ t: 1.5, s: 250 }],
  });
  assert.equal(badTrace.ok, false);

  const badSpeedTrace = validateLeaderboardPost({
    circuitId: monza.id,
    driverTag: 'MAX',
    lapTimeMs: minPlausibleMs + 15000,
    carEra: '2026',
    weather: 'Dry',
    trace: [{ t: 0.5, s: 999 }],
  });
  assert.equal(badSpeedTrace.ok, false);

  const invoke = (method: 'GET' | 'POST', body?: unknown, ip = '198.51.100.10') => {
    let statusCode = 0;
    let payload: Record<string, unknown> = {};
    const headers: Record<string, string> = {};
    leaderboardHandler(
      {
        method,
        url: `/api/leaderboard?circuitId=${monza.id}`,
        body,
        headers: { 'x-forwarded-for': ip },
      },
      {
        status(code) {
          statusCode = code;
          return this;
        },
        setHeader(k, v) {
          headers[k.toLowerCase()] = v;
        },
        json(data) {
          payload = data as Record<string, unknown>;
        },
      }
    );
    return { statusCode, payload, headers };
  };

  // Unknown circuitId -> 400
  const unknownCircuit = invoke('POST', {
    circuitId: 'mars-gp-2099',
    driverTag: 'DRV',
    lapTimeMs: 75_000,
    carEra: '2026',
    weather: 'Dry',
  });
  assert.equal(unknownCircuit.statusCode, 400);
  assert.equal(unknownCircuit.headers['x-content-type-options'], 'nosniff');

  // Implausibly fast lap (> 420 km/h average) -> 400
  const tooFast = invoke('POST', {
    circuitId: monza.id,
    driverTag: 'BOT',
    lapTimeMs: Math.max(25_500, minPlausibleMs - 4000),
    carEra: '2026',
    weather: 'Dry',
  });
  assert.equal(tooFast.statusCode, 400);

  // Valid submission -> 200
  const valid = invoke('POST', {
    circuitId: monza.id,
    driverTag: 'JACK',
    lapTimeMs: minPlausibleMs + 22_000,
    carEra: '2026',
    weather: 'Dry',
    trace: [
      { t: 0.0, s: 120 },
      { t: 0.5, s: 312 },
      { t: 1.0, s: 295 },
    ],
  });
  assert.equal(valid.statusCode, 200);
  assert.equal(valid.payload.ok, true);

  // Rate limit kicks in after 8 POSTs within window -> 429 + Retry-After: 60
  let hit429 = false;
  for (let i = 0; i < 12; i++) {
    const res = invoke(
      'POST',
      {
        circuitId: monza.id,
        driverTag: `D${i}`,
        lapTimeMs: minPlausibleMs + 24_000 + i * 100,
        carEra: '2026',
        weather: 'Dry',
      },
      '203.0.113.42'
    );
    if (res.statusCode === 429) {
      hit429 = true;
      assert.equal(res.headers['retry-after'], '60');
      break;
    }
  }
  assert.equal(hit429, true);
});
