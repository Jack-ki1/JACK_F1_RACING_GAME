import assert from 'node:assert/strict';
import test from 'node:test';
import { CIRCUITS } from '../src/data/circuits';
import { DEFAULT_CAR_SETUP, DEFAULT_RACE_CONFIG } from '../src/persistence/schema';
import { planRacingLine } from '../src/rivals/RacingLinePlanner';
import {
  ASSIST_LADDER_ORDER,
  getAssistPresetSpec,
} from '../src/simulation/HandlingTuning';
import { FIXED_DT } from '../src/simulation/SimulationClock';
import { createVehicleState, stepVehicleDynamics } from '../src/simulation/VehicleModel';
import { loadValidatedTrack } from '../src/track/TrackLoader';
import { TrackSpatialIndex } from '../src/track/TrackSpatialIndex';
import { AssistPresetId } from '../src/types/racing';
import { buildCircularTrackData } from './helpers';

test('P2-3 default assist preset is Rookie and Sim yields higher trail-brake yaw rotation than Rookie', () => {
  assert.equal(DEFAULT_RACE_CONFIG.assistPreset, 'Rookie');

  const { track, spatialIndex } = buildCircularTrackData(360, 260);
  const measureTrailBrakePeakYaw = (presetId: AssistPresetId): number => {
    const spec = getAssistPresetSpec(presetId);
    const car = createVehicleState({
      id: `tb-${presetId}`,
      name: presetId,
      color: '#ef4444',
      isPlayer: true,
      eraId: '2026',
      compound: 'Soft',
      track,
      startS: 0,
      startLateralOffsetM: 0,
    });
    car.forwardSpeedMs = 66;
    car.vx = Math.sin(car.heading) * 66;
    car.vz = Math.cos(car.heading) * 66;
    car.gear = 6;
    car.rpmRatio = 0.72;

    let maxAbsYaw = 0;
    for (let step = 0; step < 96; step++) {
      // Trail brake + turn in over 0.8 s
      stepVehicleDynamics(
        car,
        {
          steer: 0.78,
          throttle: 0.0,
          brake: 0.58,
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
          stabilityAssist: spec.stabilityAssist,
          trackRubberLevel: 0.3,
          flagState: 'GREEN',
          raceStarted: true,
          leadGapM: Infinity,
          leadLateralDeltaM: 0,
          inDrsZone: false,
          drsEligible: false,
          pitSpeedLimitMs: 80 / 3.6,
          handlingTuning: spec.tuning,
        },
        FIXED_DT
      );
      if (Math.abs(car.yawRateRadS) > maxAbsYaw) {
        maxAbsYaw = Math.abs(car.yawRateRadS);
      }
    }
    return maxAbsYaw;
  };

  const rookieYaw = measureTrailBrakePeakYaw('Rookie');
  const simYaw = measureTrailBrakePeakYaw('Sim');
  assert.ok(
    simYaw > rookieYaw + 0.04,
    `Expected Sim trail-brake yaw (${simYaw.toFixed(3)} rad/s) > Rookie (${rookieYaw.toFixed(3)} rad/s)`
  );
});

test('P2-3 Monza regression lap completes across all four assist ladder presets without spins on Rookie', async () => {
  const monza = CIRCUITS.find((c) => c.id === 'it-1922');
  assert.ok(monza, 'Monza must exist');
  const track = await loadValidatedTrack(monza);
  const spatialIndex = new TrackSpatialIndex(track);

  for (const presetId of ASSIST_LADDER_ORDER) {
    const spec = getAssistPresetSpec(presetId);
    const car = createVehicleState({
      id: `bot-${presetId}`,
      name: presetId,
      color: '#ffffff',
      isPlayer: true,
      eraId: '2026',
      compound: 'Soft',
      track,
      startS: track.totalLength - 40,
      startLateralOffsetM: 0,
    });
    car.forwardSpeedMs = 66;
    car.vx = Math.sin(car.heading) * 66;
    car.vz = Math.cos(car.heading) * 66;
    car.gear = 6;

    const maxSteps = Math.ceil(180 / FIXED_DT);
    let lapStarted = false;
    let lapDone = false;
    let prevProgressT = car.progressT;
    let maxYaw = 0;

    for (let s = 0; s < maxSteps; s++) {
      const line = planRacingLine({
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

      const lookAheadM = Math.max(18, Math.min(44, Math.abs(car.forwardSpeedMs) * 0.65));
      const aimIdx = Math.floor((((car.s + lookAheadM) % track.totalLength) / track.totalLength) * track.samples.length) % track.samples.length;
      const aimSp = track.samples[aimIdx];
      const aimX = aimSp.position.x + aimSp.right.x * line.targetLateralM;
      const aimZ = aimSp.position.z + aimSp.right.z * line.targetLateralM;
      let err = Math.atan2(aimX - car.x, aimZ - car.z) - car.heading;
      while (err > Math.PI) err -= Math.PI * 2;
      while (err < -Math.PI) err += Math.PI * 2;

      const speedErr = line.targetSpeedMs - car.forwardSpeedMs;
      const throttle = speedErr >= -1.5 ? Math.max(0.15, Math.min(1, 0.55 + speedErr * 0.25)) : 0;
      const brake = speedErr < -2.2 ? Math.min(1, (-speedErr - 1.5) / 14) : 0;

      stepVehicleDynamics(
        car,
        {
          steer: Math.max(-1, Math.min(1, err * 2.4 - car.yawRateRadS * 0.12)),
          throttle,
          brake,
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
          stabilityAssist: spec.stabilityAssist,
          trackRubberLevel: 0.25,
          flagState: 'GREEN',
          raceStarted: true,
          leadGapM: Infinity,
          leadLateralDeltaM: 0,
          inDrsZone: false,
          drsEligible: false,
          pitSpeedLimitMs: 80 / 3.6,
          handlingTuning: spec.tuning,
        },
        FIXED_DT
      );
      if (Math.abs(car.yawRateRadS) > maxYaw) maxYaw = Math.abs(car.yawRateRadS);
      if (prevProgressT > 0.85 && car.progressT < 0.15) {
        if (!lapStarted) {
          lapStarted = true;
        } else {
          lapDone = true;
          break;
        }
      }
      prevProgressT = car.progressT;
    }

    assert.ok(lapDone, `Preset ${presetId} did not finish Monza lap in time`);
    assert.ok(maxYaw < 2.2, `Preset ${presetId} spun out (maxYaw=${maxYaw.toFixed(2)})`);
  }
});
