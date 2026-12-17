import { createInitialRaceControl, RaceControlState } from '../domain/raceState';
import { VehicleAuthoritativeState } from '../domain/vehicleState';
import { isSInDrsZone, TRACK_HALF_WIDTH_M } from '../track/TrackAssetSchema';
import { getDesignSampleAtS } from '../track/TrackDesign';
import { GameMode, RaceConfig, TrackData } from '../types/racing';
import { CollisionEvent } from './CollisionWorld';
import { resolvePitCorridorEnvelope } from './WheelContact';

export interface RaceControlStepResult {
  startLightTick: number | null; // 1..5 on new light, 0 on lights out
  jumpStartTriggered: boolean;
  newPenaltySec: number;
  pitEntered: boolean;
  pitExited: boolean;
  pitBoxComplete: boolean;
}

/**
 * Authoritative Race Control governing:
 * - Standing 5-light start sequence with deterministic seed & jump-start false start penalty
 * - Track-limits warnings (3 warnings -> +5s time penalty)
 * - Yellow flag / Safety Car / VSC neutralizations on incidents
 * - Pit lane entry/exit & pit crew timer + pit speed limiter violation penalty
 * - 1.0-second DRS zone eligibility
 */
export class RaceControl {
  public state: RaceControlState;
  private lightElapsedSec = 0;
  private lightsOutHoldSec: number;
  private offTrackViolationActive = false;
  private pitViolationCooldownSec = 0;

  constructor(config: RaceConfig, pitSpeedLimitKmh = 80) {
    this.state = createInitialRaceControl(config.mode, pitSpeedLimitKmh);
    const seed = config.seed ?? 2026;
    // Deterministic 0.7..1.4s hold after 5th red light
    const rand = Math.sin(seed * 91.7) * 43758.5453;
    const frac = rand - Math.floor(rand);
    this.lightsOutHoldSec = 0.75 + frac * 0.75;
  }

  public reset(mode: GameMode, seed = 2026): void {
    this.state = createInitialRaceControl(mode, 80);
    this.lightElapsedSec = 0;
    const rand = Math.sin(seed * 91.7) * 43758.5453;
    const frac = rand - Math.floor(rand);
    this.lightsOutHoldSec = 0.75 + frac * 0.75;
    this.offTrackViolationActive = false;
    this.pitViolationCooldownSec = 0;
  }

  public getFlashbackSnapshot(): {
    state: RaceControlState;
    lightElapsedSec: number;
    offTrackViolationActive: boolean;
    pitViolationCooldownSec: number;
  } {
    return {
      state: { ...this.state },
      lightElapsedSec: this.lightElapsedSec,
      offTrackViolationActive: this.offTrackViolationActive,
      pitViolationCooldownSec: this.pitViolationCooldownSec,
    };
  }

  public restoreFlashbackSnapshot(snap: {
    state: RaceControlState;
    lightElapsedSec: number;
    offTrackViolationActive: boolean;
    pitViolationCooldownSec: number;
  }): void {
    this.state = { ...snap.state };
    this.lightElapsedSec = snap.lightElapsedSec;
    this.offTrackViolationActive = snap.offTrackViolationActive;
    this.pitViolationCooldownSec = snap.pitViolationCooldownSec;
  }

  public step(params: {
    dt: number;
    simTimeMs: number;
    player: VehicleAuthoritativeState;
    allCars: VehicleAuthoritativeState[];
    playerThrottle: number;
    track: TrackData;
    collisions: CollisionEvent[];
    mode: GameMode;
  }): RaceControlStepResult {
    const { dt, simTimeMs, player, allCars, playerThrottle, track, collisions, mode } = params;
    const out: RaceControlStepResult = {
      startLightTick: null,
      jumpStartTriggered: false,
      newPenaltySec: 0,
      pitEntered: false,
      pitExited: false,
      pitBoxComplete: false,
    };

    if (this.pitViolationCooldownSec > 0) {
      this.pitViolationCooldownSec = Math.max(0, this.pitViolationCooldownSec - dt);
    }

    // 1. Standing 5-light start procedure
    if (!this.state.raceStarted) {
      this.lightElapsedSec += dt;

      // Detect jump-start movement before lights out
      if (
        mode === 'grandprix' &&
        !this.state.jumpStart &&
        (player.forwardSpeedMs > 2.2 || (this.state.startLightsCount >= 2 && playerThrottle > 0.92 && player.forwardSpeedMs > 1.2))
      ) {
        this.state.jumpStart = true;
        this.state.penaltySeconds += 5;
        out.jumpStartTriggered = true;
        out.newPenaltySec = 5;
      }

      if (this.state.startLightsCount < 5) {
        const expectedLights = Math.min(5, Math.floor(this.lightElapsedSec / 0.85) + 1);
        if (expectedLights > this.state.startLightsCount) {
          this.state.startLightsCount = expectedLights;
          out.startLightTick = expectedLights;
        }
      } else {
        const holdElapsed = this.lightElapsedSec - 4 * 0.85;
        if (holdElapsed >= this.lightsOutHoldSec) {
          this.state.raceStarted = true;
          this.state.startLightsCount = 0;
          this.state.lightsOutSimMs = simTimeMs;
          out.startLightTick = 0;
        }
      }
    } else if (
      this.state.reactionTimeMs === null &&
      this.state.lightsOutSimMs !== null &&
      playerThrottle > 0.25 &&
      !this.state.jumpStart
    ) {
      this.state.reactionTimeMs = Math.max(0, Math.round(simTimeMs - this.state.lightsOutSimMs));
    }

    // 2. Track limits warning & +5s penalty system driven by single-truth TrackDesign legal edges
    if (this.state.raceStarted && !player.inPitLane && !player.pitting) {
      const dsgn = track.design ? getDesignSampleAtS(track, player.s) : null;
      const pitEnv = resolvePitCorridorEnvelope(track.design, player.s, track.totalLength, player.lateralOffsetM);
      const legalBound = dsgn
        ? player.lateralOffsetM < 0
          ? dsgn.legalLeftM
          : dsgn.legalRightM
        : TRACK_HALF_WIDTH_M + 1.1;
      const outsideLimits = !pitEnv.isInsidePitCorridor && Math.abs(player.lateralOffsetM) > legalBound;
      if (outsideLimits && !this.offTrackViolationActive && player.forwardSpeedMs > 12) {
        this.offTrackViolationActive = true;
        this.state.trackLimitWarnings += 1;
        if (mode === 'grandprix' && this.state.trackLimitWarnings > 3) {
          this.state.penaltySeconds += 5;
          out.newPenaltySec = 5;
        }
      } else if (!outsideLimits) {
        this.offTrackViolationActive = false;
      }
    }

    // 3. Pit lane entry, limiter, and box service timers for all cars (TrackDesign.pitPath physical corridor + pit button)
    const pitRange = track.pitLaneRange ?? {
      entryS: track.totalLength * 0.935,
      boxS: track.totalLength * 0.985,
      exitS: track.totalLength * 0.045,
      speedLimitKmh: 80,
    };

    for (let i = 0; i < allCars.length; i++) {
      const car = allCars[i];
      const pitEnv = resolvePitCorridorEnvelope(track.design, car.s, track.totalLength, car.lateralOffsetM);
      const trackSideEdge = track.design
        ? car.lateralOffsetM < 0
          ? getDesignSampleAtS(track, car.s).halfWidthLeftM
          : getDesignSampleAtS(track, car.s).halfWidthRightM
        : TRACK_HALF_WIDTH_M;

      // Auto-engage pit lane when physically driving off main straight into TrackDesign pit corridor
      if (
        this.state.raceStarted &&
        !car.inPitLane &&
        !car.pitting &&
        pitEnv.isInsidePitCorridor &&
        Math.abs(car.lateralOffsetM) > trackSideEdge + 1.2 &&
        car.forwardSpeedMs > 3
      ) {
        car.inPitLane = true;
        if (car.isPlayer) out.pitEntered = true;
      }

      if (car.pitting) {
        car.pitTimerSec = Math.max(0, car.pitTimerSec - dt);
        if (car.pitTimerSec <= 0) {
          car.pitting = false;
          car.tireWear = 1.0;
          car.tireTempC = 76;
          for (let w = 0; w < 4; w++) {
            car.wheels[w].wear = 1.0;
            car.wheels[w].tempC = 76;
          }
          car.damage.frontWingLoss = 0;
          car.damage.floorLoss = 0;
          car.damage.suspensionBend = 0;
          car.damage.punctureActive = false;
          car.damage.totalDamagePct = 0;
          car.pitStopCount += 1;
          if (car.isPlayer) out.pitBoxComplete = true;
        }
      } else if (
        car.inPitLane &&
        pitEnv.isAtPitBox &&
        Math.abs(car.forwardSpeedMs) < 16 &&
        car.pitTimerSec <= 0 &&
        car.lapNumber >= 1
      ) {
        // Trigger physical box stop if player drove into pit lane and slowed at pit box
        if (car.isPlayer && Math.abs(car.forwardSpeedMs) < 8) {
          car.pitting = true;
          car.pitTimerSec = 2.4;
        }
      }

      if (car.inPitLane) {
        const pitLimitMs = pitRange.speedLimitKmh / 3.6;
        if (
          car.isPlayer &&
          mode === 'grandprix' &&
          !car.pitting &&
          Math.abs(car.forwardSpeedMs) > pitLimitMs + 3.5 &&
          this.pitViolationCooldownSec <= 0
        ) {
          this.state.penaltySeconds += 5;
          out.newPenaltySec = 5;
          this.pitViolationCooldownSec = 10;
        }
        // Check pit exit (either crossing pit exit S line or cleanly returning onto main straight after exit)
        const pastExit =
          (car.s > pitRange.exitS && car.s < pitRange.entryS * 0.5) ||
          (!pitEnv.inPitWindow && Math.abs(car.lateralOffsetM) <= trackSideEdge + 0.8);
        if (pastExit && !car.pitting) {
          car.inPitLane = false;
          if (car.isPlayer) out.pitExited = true;
        }
      }
    }

    // 4. Incident flags (Yellow / VSC / SC)
    if (this.state.safetyCarTimerSec > 0) {
      this.state.safetyCarTimerSec = Math.max(0, this.state.safetyCarTimerSec - dt);
      if (this.state.safetyCarTimerSec === 0) {
        this.state.flagState = 'GREEN';
      }
    } else if (this.state.vscTimerSec > 0) {
      this.state.vscTimerSec = Math.max(0, this.state.vscTimerSec - dt);
      if (this.state.vscTimerSec === 0) {
        this.state.flagState = 'GREEN';
        this.state.yellowZoneS = null;
      }
    } else if (collisions.length > 0 && this.state.raceStarted) {
      const majorCrash = collisions.find((c) => c.impactSpeedMs > 19);
      if (majorCrash) {
        this.state.flagState = majorCrash.impactSpeedMs > 28 ? 'SC' : 'VSC';
        if (this.state.flagState === 'SC') {
          this.state.safetyCarTimerSec = 9.0;
        } else {
          this.state.vscTimerSec = 5.5;
        }
      } else {
        const minor = collisions[0];
        if (minor && minor.impactSpeedMs > 9) {
          this.state.flagState = 'YELLOW';
          this.state.vscTimerSec = 3.0;
        }
      }
    }

    // 5. Blue flag detection for player if lapped car behind is within 20m
    this.state.blueFlagWarning = false;
    for (let i = 0; i < allCars.length; i++) {
      const rival = allCars[i];
      if (rival.isPlayer) continue;
      if (rival.totalDistance > player.totalDistance + track.totalLength * 0.75) {
        let gap = player.s - rival.s;
        if (gap < 0) gap += track.totalLength;
        if (gap < 24) {
          this.state.blueFlagWarning = true;
          break;
        }
      }
    }

    return out;
  }

  public isCarDrsEligible(
    car: VehicleAuthoritativeState,
    allCars: readonly VehicleAuthoritativeState[],
    track: TrackData,
    mode: GameMode
  ): { inZone: boolean; eligible: boolean } {
    const inZone = isSInDrsZone(car.s, track.drsZones, track.totalLength);
    if (!inZone) return { inZone: false, eligible: false };
    if (this.state.flagState !== 'GREEN') return { inZone, eligible: false };
    if (mode !== 'grandprix') {
      // Qualifying & Time Trial allow unrestricted DRS inside DRS zones
      return { inZone, eligible: true };
    }
    if (car.lapNumber < 2) {
      // Modern GP rule: DRS enabled from Lap 2 onward
      return { inZone, eligible: false };
    }
    // Check 1-second detection gap (~65 m) to a car directly ahead on track
    for (let i = 0; i < allCars.length; i++) {
      const other = allCars[i];
      if (other.id === car.id || other.pitting) continue;
      let ds = other.s - car.s;
      if (ds < 0) ds += track.totalLength;
      const gapSec = ds / Math.max(25, car.forwardSpeedMs);
      if (ds > 1 && gapSec <= 1.05) {
        return { inZone, eligible: true };
      }
    }
    return { inZone, eligible: false };
  }
}
