import { VehicleAuthoritativeState } from '../domain/vehicleState';
import { hashDeterministicFloat } from './Rng';
import { CollisionEvent } from './CollisionWorld';
import { RaceFlagState, WeatherMode } from '../types/racing';

export interface RadioMessage {
  seq: number;
  sender: 'ENGINEER' | 'DRIVER' | 'RACE_CONTROL';
  text: string;
  severity: 'info' | 'warning' | 'danger';
  simTimeMs: number;
}

export interface RaceDirectorSnapshot {
  flagState: RaceFlagState;
  pitLaneOpen: boolean;
  scDeploying: boolean;
  scTimerSec: number;
  vscTimerSec: number;
  collisionFaultCount: number;
  driveThroughPending: boolean;
  causingCollisionPenaltySec: number;
  lastRadio: RadioMessage | null;
}

export class RaceDirector {
  private seed = 2026;
  private stationaryTimerByCar = new Map<string, number>();
  private lastRadioByCategory = new Map<string, number>();
  private radioSeq = 0;

  public flagState: RaceFlagState = 'GREEN';
  public pitLaneOpen = true;
  public scTimerSec = 0;
  public vscTimerSec = 0;
  public scPitCloseTimerSec = 0;
  public collisionFaultCount = 0;
  public driveThroughPending = false;
  public causingCollisionPenaltySec = 0;
  public lastRadio: RadioMessage | null = null;
  public lastTireWarnFired = false;
  public lastWeather: WeatherMode = 'Dry';

  public reset(seed = 2026, initialWeather: WeatherMode = 'Dry'): void {
    this.seed = seed;
    this.stationaryTimerByCar.clear();
    this.lastRadioByCategory.clear();
    this.radioSeq = 0;
    this.flagState = 'GREEN';
    this.pitLaneOpen = true;
    this.scTimerSec = 0;
    this.vscTimerSec = 0;
    this.scPitCloseTimerSec = 0;
    this.collisionFaultCount = 0;
    this.driveThroughPending = false;
    this.causingCollisionPenaltySec = 0;
    this.lastRadio = null;
    this.lastTireWarnFired = false;
    this.lastWeather = initialWeather;
  }

  private emitRadio(
    category: string,
    sender: RadioMessage['sender'],
    text: string,
    severity: RadioMessage['severity'],
    simTimeMs: number,
    minCooldownMs = 4500
  ): RadioMessage | null {
    const prevMs = this.lastRadioByCategory.get(category) ?? -Infinity;
    if (simTimeMs - prevMs < minCooldownMs) return null;
    this.lastRadioByCategory.set(category, simTimeMs);
    this.radioSeq++;
    const msg: RadioMessage = {
      seq: this.radioSeq,
      sender,
      text,
      severity,
      simTimeMs,
    };
    this.lastRadio = msg;
    return msg;
  }

  public step(params: {
    dt: number;
    simTimeMs: number;
    raceStarted: boolean;
    player: VehicleAuthoritativeState;
    allCars: readonly VehicleAuthoritativeState[];
    collisions: readonly CollisionEvent[];
    weather: WeatherMode;
    trackLengthM: number;
  }): {
    flagState: RaceFlagState;
    newPenaltySec: number;
    driveThroughIssued: boolean;
    radioFired: RadioMessage | null;
    incidentLabel: string | null;
  } {
    const { dt, simTimeMs, raceStarted, player, allCars, collisions, weather, trackLengthM } = params;
    let newPenaltySec = 0;
    let driveThroughIssued = false;
    let radioFired: RadioMessage | null = null;
    let incidentLabel: string | null = null;

    if (!raceStarted) {
      return {
        flagState: this.flagState,
        newPenaltySec: 0,
        driveThroughIssued: false,
        radioFired: null,
        incidentLabel: null,
      };
    }

    // 1. Detect stopped cars on circuit (not pitting / finished) -> Yellow / SC
    let stoppedCarDetected = false;
    for (let i = 0; i < allCars.length; i++) {
      const c = allCars[i];
      if (c.pitting || c.finished) {
        this.stationaryTimerByCar.set(c.id, 0);
        continue;
      }
      if (Math.abs(c.forwardSpeedMs) < 1.8) {
        const nextT = (this.stationaryTimerByCar.get(c.id) ?? 0) + dt;
        this.stationaryTimerByCar.set(c.id, nextT);
        if (nextT >= 2.8) {
          stoppedCarDetected = true;
        }
      } else {
        this.stationaryTimerByCar.set(c.id, 0);
      }
    }

    // 2. Active Safety Car / VSC countdown and bunching cap + restart
    if (this.scPitCloseTimerSec > 0) {
      this.scPitCloseTimerSec = Math.max(0, this.scPitCloseTimerSec - dt);
      if (this.scPitCloseTimerSec === 0 && !this.pitLaneOpen) {
        this.pitLaneOpen = true;
        radioFired = this.emitRadio(
          'pit_open',
          'RACE_CONTROL',
          'Pit lane is now OPEN under Safety Car.',
          'info',
          simTimeMs,
          3000
        );
      }
    }

    if (this.scTimerSec > 0) {
      this.scTimerSec = Math.max(0, this.scTimerSec - dt);
      // Deterministically tighten excessive spread (>220m) mildly toward car ahead to preserve bunching
      if (this.scTimerSec === 0) {
        this.flagState = 'GREEN';
        this.pitLaneOpen = true;
        radioFired =
          this.emitRadio(
            'flag_green',
            'ENGINEER',
            'Safety Car in this lap — Green Flag, push now!',
            'info',
            simTimeMs,
            2500
          ) ?? radioFired;
      }
    } else if (this.vscTimerSec > 0) {
      this.vscTimerSec = Math.max(0, this.vscTimerSec - dt);
      if (this.vscTimerSec === 0) {
        this.flagState = 'GREEN';
        radioFired =
          this.emitRadio(
            'flag_green',
            'ENGINEER',
            'Track clear — VSC ending, back to full pace.',
            'info',
            simTimeMs,
            2500
          ) ?? radioFired;
      }
    }

    // 3. Evaluate collision severity & steward penalties
    let worstSeverity: CollisionEvent['severity'] | null = null;
    for (let i = 0; i < collisions.length; i++) {
      const ev = collisions[i];
      if (ev.severity === 'severe') worstSeverity = 'severe';
      else if (ev.severity === 'moderate' && worstSeverity !== 'severe') worstSeverity = 'moderate';
      else if (!worstSeverity) worstSeverity = ev.severity;

      if ((ev.carId === 'player' || ev.otherId === 'player') && ev.severity !== 'minor') {
        const faultRoll = hashDeterministicFloat(this.seed + Math.round(simTimeMs) + i * 19);
        if (ev.carId === 'player' || faultRoll > 0.35) {
          this.collisionFaultCount += 1;
          if (this.collisionFaultCount === 1) {
            newPenaltySec += 5;
            this.causingCollisionPenaltySec += 5;
            incidentLabel = 'Stewards: +5s Causing a Collision';
            radioFired =
              this.emitRadio(
                'stewards',
                'RACE_CONTROL',
                'Stewards note: +5s time penalty for causing a collision.',
                'warning',
                simTimeMs,
                4000
              ) ?? radioFired;
          } else if (this.collisionFaultCount >= 2 && !this.driveThroughPending) {
            this.driveThroughPending = true;
            driveThroughIssued = true;
            incidentLabel = 'Stewards: Drive-Through Penalty';
            radioFired =
              this.emitRadio(
                'stewards',
                'RACE_CONTROL',
                'Repeat offence — Drive-Through penalty issued. Box this lap.',
                'danger',
                simTimeMs,
                4000
              ) ?? radioFired;
          }
        }
      }
    }

    if (this.scTimerSec <= 0 && (worstSeverity === 'severe' || stoppedCarDetected)) {
      this.flagState = 'SC';
      this.scTimerSec = 10.0;
      this.pitLaneOpen = false;
      this.scPitCloseTimerSec = 2.5;
      incidentLabel = incidentLabel ?? 'Safety Car Deployed';
      radioFired =
        this.emitRadio(
          'flag_sc',
          'ENGINEER',
          'Safety Car deployed — Pit lane closed temporarily. Hold delta speed.',
          'danger',
          simTimeMs,
          4000
        ) ?? radioFired;
    } else if (this.scTimerSec <= 0 && this.vscTimerSec <= 0 && worstSeverity === 'moderate') {
      this.flagState = 'VSC';
      this.vscTimerSec = 5.5;
      incidentLabel = incidentLabel ?? 'Virtual Safety Car';
      radioFired =
        this.emitRadio(
          'flag_vsc',
          'ENGINEER',
          'Virtual Safety Car — watch your delta.',
          'warning',
          simTimeMs,
          4500
        ) ?? radioFired;
    } else if (this.flagState === 'GREEN' && worstSeverity === 'minor') {
      this.flagState = 'YELLOW';
      this.vscTimerSec = 2.6;
      radioFired =
        this.emitRadio(
          'flag_yellow',
          'ENGINEER',
          'Yellow flag ahead — stay sharp.',
          'warning',
          simTimeMs,
          6000
        ) ?? radioFired;
    }

    // 4. Clear Drive-Through when serving pit entry
    if (this.driveThroughPending && player.pitting) {
      this.driveThroughPending = false;
      radioFired =
        this.emitRadio(
          'dt_served',
          'RACE_CONTROL',
          'Drive-Through penalty served cleanly.',
          'info',
          simTimeMs,
          3000
        ) ?? radioFired;
    }

    // 5. Engineer tyre wear, weather & gap callouts (rate-limited)
    if (!this.lastTireWarnFired && player.tireWear <= 0.35 && !player.pitting) {
      this.lastTireWarnFired = true;
      radioFired =
        this.emitRadio(
          'tyre_wear',
          'ENGINEER',
          `Rear tyres dropping off (${Math.round(player.tireWear * 100)}%). Box window open.`,
          'warning',
          simTimeMs,
          14000
        ) ?? radioFired;
    } else if (player.tireWear > 0.7) {
      this.lastTireWarnFired = false;
    }

    if (weather !== this.lastWeather) {
      this.lastWeather = weather;
      radioFired =
        this.emitRadio(
          'weather',
          'ENGINEER',
          `Weather update: conditions shifting to ${weather}.`,
          'info',
          simTimeMs,
          8000
        ) ?? radioFired;
    }

    // Check close rival battle ahead (<0.9s)
    if (this.flagState === 'GREEN' && simTimeMs > 6000) {
      const refSpd = Math.max(25, Math.abs(player.forwardSpeedMs));
      let minAheadSec = Infinity;
      let aheadName = '';
      for (let i = 0; i < allCars.length; i++) {
        const c = allCars[i];
        if (c.isPlayer || c.pitting || c.finished) continue;
        let ds = c.s - player.s;
        if (ds < -trackLengthM * 0.5) ds += trackLengthM;
        if (ds > trackLengthM * 0.5) ds -= trackLengthM;
        if (ds > 2 && ds / refSpd < minAheadSec) {
          minAheadSec = ds / refSpd;
          aheadName = c.name;
        }
      }
      if (minAheadSec < 0.9 && aheadName) {
        radioFired =
          this.emitRadio(
            'gap_attack',
            'ENGINEER',
            `Within ${minAheadSec.toFixed(1)}s of ${aheadName} — ERS & DRS window open!`,
            'info',
            simTimeMs,
            18000
          ) ?? radioFired;
      }
    }

    return {
      flagState: this.flagState,
      newPenaltySec,
      driveThroughIssued,
      radioFired,
      incidentLabel,
    };
  }

  public getSnapshot(): RaceDirectorSnapshot {
    return {
      flagState: this.flagState,
      pitLaneOpen: this.pitLaneOpen,
      scDeploying: this.flagState === 'SC',
      scTimerSec: this.scTimerSec,
      vscTimerSec: this.vscTimerSec,
      collisionFaultCount: this.collisionFaultCount,
      driveThroughPending: this.driveThroughPending,
      causingCollisionPenaltySec: this.causingCollisionPenaltySec,
      lastRadio: this.lastRadio,
    };
  }

  public getFlashbackSnapshot() {
    return {
      flagState: this.flagState,
      pitLaneOpen: this.pitLaneOpen,
      scTimerSec: this.scTimerSec,
      vscTimerSec: this.vscTimerSec,
      scPitCloseTimerSec: this.scPitCloseTimerSec,
      collisionFaultCount: this.collisionFaultCount,
      driveThroughPending: this.driveThroughPending,
      causingCollisionPenaltySec: this.causingCollisionPenaltySec,
      lastRadio: this.lastRadio ? { ...this.lastRadio } : null,
      lastTireWarnFired: this.lastTireWarnFired,
      lastWeather: this.lastWeather,
      radioSeq: this.radioSeq,
      stationaryTimers: Array.from(this.stationaryTimerByCar.entries()),
      radioCooldowns: Array.from(this.lastRadioByCategory.entries()),
    };
  }

  public restoreFlashbackSnapshot(snap: ReturnType<RaceDirector['getFlashbackSnapshot']>): void {
    this.flagState = snap.flagState;
    this.pitLaneOpen = snap.pitLaneOpen;
    this.scTimerSec = snap.scTimerSec;
    this.vscTimerSec = snap.vscTimerSec;
    this.scPitCloseTimerSec = snap.scPitCloseTimerSec;
    this.collisionFaultCount = snap.collisionFaultCount;
    this.driveThroughPending = snap.driveThroughPending;
    this.causingCollisionPenaltySec = snap.causingCollisionPenaltySec;
    this.lastRadio = snap.lastRadio ? { ...snap.lastRadio } : null;
    this.lastTireWarnFired = snap.lastTireWarnFired;
    this.lastWeather = snap.lastWeather;
    this.radioSeq = snap.radioSeq;
    this.stationaryTimerByCar = new Map(snap.stationaryTimers);
    this.lastRadioByCategory = new Map(snap.radioCooldowns);
  }
}
