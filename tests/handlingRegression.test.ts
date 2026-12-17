import assert from 'node:assert/strict';
import test from 'node:test';
import { CIRCUITS } from '../src/data/circuits';
import { DEFAULT_CAR_SETUP } from '../src/persistence/schema';
import { planRacingLine } from '../src/rivals/RacingLinePlanner';
import { DEFAULT_HANDLING_TUNING, HandlingTuning } from '../src/simulation/HandlingTuning';
import { FIXED_DT } from '../src/simulation/SimulationClock';
import { createVehicleState, stepVehicleDynamics } from '../src/simulation/VehicleModel';
import { interpolateTrackSample } from '../src/track/TrackAssetSchema';
import { loadValidatedTrack } from '../src/track/TrackLoader';
import { TrackSpatialIndex } from '../src/track/TrackSpatialIndex';
import type { AssistLevel } from '../src/types/racing';

const _pos = { x: 0, y: 0, z: 0 };
const _tan = { x: 0, y: 0, z: 1 };
const _right = { x: 1, y: 0, z: 0 };

function normalizeAngle(rad: number): number {
  let a = rad;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

export async function runScriptedBotLap(
  circuitId: string,
  options?: {
    handlingTuning?: HandlingTuning;
    stabilityAssist?: AssistLevel;
  }
) {
  const circuit = CIRCUITS.find((c) => c.id === circuitId);
  assert.ok(circuit, `Circuit "${circuitId}" must exist`);
  const track = await loadValidatedTrack(circuit);
  const spatialIndex = new TrackSpatialIndex(track);

  const car = createVehicleState({
    id: 'bot-regression',
    name: 'Regression Bot',
    color: '#06b6d4',
    isPlayer: true,
    eraId: '2026',
    compound: 'Soft',
    track,
    startS: track.totalLength - 40,
    startLateralOffsetM: 0,
  });

  // Start at rolling race pace 40 m before S/F line so timing measures one full flying lap
  car.forwardSpeedMs = 68;
  car.vx = Math.sin(car.heading) * 68;
  car.vz = Math.cos(car.heading) * 68;
  car.gear = 6;

  let simSeconds = 0;
  let lapStarted = false;
  let lapStartTime = 0;
  let lapDurationSec = 0;
  let maxHeadingErrRad = 0;
  let maxAbsSlipRad = 0;
  let minTempC = 999;
  let maxTempC = 0;
  let prevProgressT = car.progressT;

  const maxSimSec = 175;
  const maxSteps = Math.ceil(maxSimSec / FIXED_DT);

  for (let step = 0; step < maxSteps; step++) {
    const plan = planRacingLine({
      track,
      s: car.s,
      lateralOffsetM: car.lateralOffsetM,
      forwardSpeedMs: car.forwardSpeedMs,
      tireWear: car.tireWear,
      wetGripFactor: 1.0,
      paceScale: 0.94,
      brakingSafetyMargin: 1.08,
      apexAdherence: 0.98,
    });

    const lookaheadM = Math.max(18, Math.min(44, car.forwardSpeedMs * 0.65));
    interpolateTrackSample(track, car.s + lookaheadM, _pos, _tan, _right);
    const tx = _pos.x + _right.x * plan.targetLateralM;
    const tz = _pos.z + _right.z * plan.targetLateralM;
    const desiredHeading = Math.atan2(tx - car.x, tz - car.z);
    const steerErr = normalizeAngle(desiredHeading - car.heading);
    const steer = Math.max(-1, Math.min(1, steerErr * 2.4 - car.yawRateRadS * 0.12));

    const speedDiff = plan.targetSpeedMs - car.forwardSpeedMs;
    const throttle = speedDiff >= -1.5 ? Math.max(0.15, Math.min(1, 0.55 + speedDiff * 0.25)) : 0;
    const brake = speedDiff < -2.2 ? Math.min(1, (-speedDiff - 1.5) / 14) : 0;

    stepVehicleDynamics(
      car,
      {
        steer,
        throttle,
        brake,
        handbrake: false,
        ersDeploy: speedDiff > 2 && car.ersEnergy > 25,
        drsRequest: brake < 0.05 && Math.abs(steer) < 0.12,
        pitRequest: false,
      },
      {
        track,
        spatialIndex,
        weather: 'Dry',
        setup: DEFAULT_CAR_SETUP,
        stabilityAssist: options?.stabilityAssist ?? 'Low',
        trackRubberLevel: 0.25,
        flagState: 'GREEN',
        raceStarted: true,
        leadGapM: Infinity,
        leadLateralDeltaM: 0,
        inDrsZone: true,
        drsEligible: true,
        pitSpeedLimitMs: 80 / 3.6,
        handlingTuning: options?.handlingTuning ?? DEFAULT_HANDLING_TUNING,
      },
      FIXED_DT
    );

    simSeconds += FIXED_DT;

    // Track spin / slip / thermal windows once flying lap has begun
    if (lapStarted) {
      interpolateTrackSample(track, car.s, _pos, _tan, _right);
      const trackHeading = Math.atan2(_tan.x, _tan.z);
      const hErr = Math.abs(normalizeAngle(car.heading - trackHeading));
      if (hErr > maxHeadingErrRad) maxHeadingErrRad = hErr;

      for (let w = 0; w < 4; w++) {
        const slip = Math.abs(car.wheels[w].slipAngleRad);
        if (slip > maxAbsSlipRad) maxAbsSlipRad = slip;
      }
      if (car.tireTempC < minTempC) minTempC = car.tireTempC;
      if (car.tireTempC > maxTempC) maxTempC = car.tireTempC;
    }

    if (prevProgressT > 0.85 && car.progressT < 0.15) {
      if (!lapStarted) {
        lapStarted = true;
        lapStartTime = simSeconds;
      } else {
        lapDurationSec = simSeconds - lapStartTime;
        break;
      }
    }
    prevProgressT = car.progressT;
  }

  return {
    circuitId,
    lapTimeMs: Math.round(lapDurationSec * 1000),
    maxHeadingErrRad,
    maxAbsSlipRad,
    minTempC,
    maxTempC,
    completed: lapDurationSec > 10,
  };
}

// Recorded deterministic scripted-bot baseline lap times (ms) for default JR-26 Low assist.
// Fails on >1% drift until real-world F1 pole targets are calibrated in P2-3.
const BASELINE_LAP_MS: Record<string, number> = {
  'it-1922': 131342,
  'be-1925': 159842,
  'gb-1948': 147592,
};

test('Handling regression harness laps Monza, Spa, and Silverstone cleanly without spins or thermal faults', async () => {
  for (const circuitId of ['it-1922', 'be-1925', 'gb-1948'] as const) {
    const res = await runScriptedBotLap(circuitId);
    assert.equal(res.completed, true, `${circuitId} must complete flying lap within budget`);
    assert.ok(res.maxHeadingErrRad < 1.35, `${circuitId} heading error stayed spin-free (${res.maxHeadingErrRad.toFixed(2)})`);
    assert.ok(res.maxAbsSlipRad < 0.9, `${circuitId} peak slip angle stayed bounded (${res.maxAbsSlipRad.toFixed(2)} rad)`);
    assert.ok(res.minTempC >= 45 && res.maxTempC <= 135, `${circuitId} tire temp in sane window [${res.minTempC.toFixed(1)}, ${res.maxTempC.toFixed(1)}]`);

    const expected = BASELINE_LAP_MS[circuitId];
    const drift = Math.abs(res.lapTimeMs - expected) / expected;
    assert.ok(drift <= 0.01, `${circuitId} lap time ${res.lapTimeMs}ms drifted ${(drift * 100).toFixed(2)}% from ${expected}ms`);
  }
});
