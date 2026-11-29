import { DriverStanding, GameMode, TireCompound, WeatherMode } from '../../types/racing';

/**
 * Pillar 4: AI Race Engineer & Pit Wall Strategy Forecaster + Radio NLP
 * Uses sliding-window tire wear trend regression to forecast exact laps-to-cliff,
 * evaluates pit windows against traffic gaps, and answers natural-language driver queries.
 */

export interface EngineerSnapshot {
  lapNumber: number;
  totalLaps: number;
  raceMode: GameMode;
  tireCompound: TireCompound;
  tireWear: number; // 100 -> 0
  tireTempC: number;
  weather: WeatherMode;
  ersEnergy: number;
  drsAvailable: boolean;
  playerPosition: number;
  standings: DriverStanding[];
  trackRubberPct: number;
  grooveBonusPct: number;
  surfaceDrynessPct: number;
  dirtyAirLossPct: number;
  slipstreamGainKmh: number;
  coachTip: string;
}

export class RaceEngineerSystem {
  private lastWearSample = 100;
  private lastSampleDistM = 0;
  private estimatedWearPerLap = 6.5;

  public reset(compound: TireCompound): void {
    this.lastWearSample = 100;
    this.lastSampleDistM = 0;
    this.estimatedWearPerLap = compound === 'Soft' ? 8.5 : compound === 'Medium' ? 5.2 : 3.2;
  }

  public updateWearForecast(totalDistanceM: number, trackLengthM: number, tireWear: number): void {
    const deltaDist = totalDistanceM - this.lastSampleDistM;
    if (deltaDist >= 250 && trackLengthM > 100) {
      const wearDrop = Math.max(0, this.lastWearSample - tireWear);
      const instantPerLap = (wearDrop / deltaDist) * trackLengthM;
      if (instantPerLap > 0.4) {
        this.estimatedWearPerLap = this.estimatedWearPerLap * 0.72 + instantPerLap * 0.28;
      }
      this.lastWearSample = tireWear;
      this.lastSampleDistM = totalDistanceM;
    }
  }

  public computeLapsToCliff(tireWear: number): number {
    const remainingAboveCliff = Math.max(0, tireWear - 32);
    return Math.round((remainingAboveCliff / Math.max(1.5, this.estimatedWearPerLap)) * 10) / 10;
  }

  public computePitWindowLabel(snap: EngineerSnapshot): string {
    if (snap.raceMode !== 'grandprix') return 'Quali / TT';
    const lapsToCliff = this.computeLapsToCliff(snap.tireWear);
    const openLap = Math.max(1, Math.min(snap.totalLaps, Math.floor(snap.lapNumber + Math.max(0, lapsToCliff - 1.2))));
    const closeLap = Math.max(openLap, Math.min(snap.totalLaps, Math.ceil(snap.lapNumber + lapsToCliff)));
    if (snap.tireWear <= 36) return 'BOX NOW';
    if (openLap >= snap.totalLaps) return 'No Stop Needed';
    return `Laps ${openLap}–${closeLap}`;
  }

  public generateLiveBrief(snap: EngineerSnapshot): string {
    const lapsToCliff = this.computeLapsToCliff(snap.tireWear);
    const idx = snap.standings.findIndex((s) => s.isPlayer);
    const ahead = idx > 0 ? snap.standings[idx - 1] : null;
    const player = idx >= 0 ? snap.standings[idx] : null;
    const gapAheadS = ahead && player ? Math.max(0, player.gapSeconds - ahead.gapSeconds) : null;

    if (snap.raceMode === 'grandprix' && snap.tireWear <= 35 && snap.lapNumber < snap.totalLaps) {
      const recCompound = snap.weather === 'Wet' ? 'Hards' : snap.totalLaps - snap.lapNumber <= 3 ? 'Softs' : 'Mediums';
      return `Box this lap for ${recCompound} — rubber approaching 32% cliff.`;
    }
    if (snap.tireTempC > 109) {
      return `Rear thermals hot (${Math.round(snap.tireTempC)}°C) — smooth steering exits.`;
    }
    if (snap.dirtyAirLossPct >= 9 && gapAheadS !== null && gapAheadS < 1.2) {
      return `High wake loss (-${snap.dirtyAirLossPct}% DF) behind ${ahead!.name} — deploy ERS on straight.`;
    }
    if (snap.slipstreamGainKmh >= 6 && snap.drsAvailable) {
      return `Tow + DRS active (+${snap.slipstreamGainKmh} km/h) — overtake window open.`;
    }
    if (snap.weather === 'Wet' && snap.surfaceDrynessPct > 45) {
      return `Racing groove drying (${snap.surfaceDrynessPct}% dry) — stay tightly on the line.`;
    }
    if (gapAheadS !== null && gapAheadS < 2.2) {
      return `Gap to ${ahead!.name} is ${gapAheadS.toFixed(1)}s · Tire cliff in ${lapsToCliff.toFixed(1)} laps.`;
    }
    return `Groove grip +${snap.grooveBonusPct.toFixed(1)}% · Tires ${Math.round(snap.tireTempC)}°C (cliff ~${lapsToCliff.toFixed(1)}L).`;
  }

  public answerPitWallQuery(query: string, snap: EngineerSnapshot): string {
    const q = query.toLowerCase();
    const lapsToCliff = this.computeLapsToCliff(snap.tireWear);
    const windowLbl = this.computePitWindowLabel(snap);
    const idx = snap.standings.findIndex((s) => s.isPlayer);
    const ahead = idx > 0 ? snap.standings[idx - 1] : null;
    const behind = idx >= 0 && idx < snap.standings.length - 1 ? snap.standings[idx + 1] : null;
    const player = idx >= 0 ? snap.standings[idx] : null;

    if (q.includes('tire') || q.includes('tyre') || q.includes('temp') || q.includes('wear') || q.includes('cliff')) {
      return `${snap.tireCompound}s at ${Math.round(snap.tireWear)}% life, ${Math.round(snap.tireTempC)}°C. Forecasting ~${lapsToCliff.toFixed(1)} laps until the 32% grip cliff.`;
    }
    if (q.includes('pit') || q.includes('box') || q.includes('strat') || q.includes('undercut') || q.includes('overcut')) {
      if (snap.raceMode !== 'grandprix') {
        return `Running ${snap.raceMode === 'qualifying' ? 'Qualifying' : 'Time Trial'} push mode — no pit stop required.`;
      }
      const nextComp = snap.totalLaps - snap.lapNumber <= 2 ? 'Softs' : 'Mediums';
      return `Pit window: ${windowLbl}. Recommended switch: ${nextComp}. ${ahead ? `Undercut watch on ${ahead.name}.` : 'Holding clean track lead.'}`;
    }
    if (q.includes('track') || q.includes('grip') || q.includes('weather') || q.includes('dry') || q.includes('wet') || q.includes('rubber')) {
      return `Track ${snap.weather}: groove rubber at ${snap.trackRubberPct}% (+${snap.grooveBonusPct.toFixed(1)}% grip), surface dryness ${snap.surfaceDrynessPct}%. Avoid off-line marbles.`;
    }
    if (q.includes('gap') || q.includes('ahead') || q.includes('behind') || q.includes('pace') || q.includes('position')) {
      if (!player || snap.raceMode !== 'grandprix') {
        return `Solo lap push mode — focus on apex speed. ${snap.coachTip}`;
      }
      const aheadStr = ahead ? `${(player.gapSeconds - ahead.gapSeconds).toFixed(1)}s behind ${ahead.name}` : 'leading the field';
      const behindStr = behind ? `${(behind.gapSeconds - player.gapSeconds).toFixed(1)}s clear of ${behind.name}` : 'last car on track';
      return `P${snap.playerPosition}: ${aheadStr}, ${behindStr}.`;
    }
    if (q.includes('ers') || q.includes('drs') || q.includes('aero') || q.includes('wake') || q.includes('tow')) {
      return `ERS ${Math.round(snap.ersEnergy)}%, ${snap.drsAvailable ? 'DRS available' : 'DRS armed for straight'}. Current wake loss: ${snap.dirtyAirLossPct}%, tow boost: +${snap.slipstreamGainKmh} km/h.`;
    }
    if (q.includes('coach') || q.includes('mistake') || q.includes('corner') || q.includes('help')) {
      return `Driver Coach: ${snap.coachTip}`;
    }

    return this.generateLiveBrief(snap);
  }
}
