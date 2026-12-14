import { hashSeedString, mulberry32 } from '../simulation/Rng';
import { isWetWeather } from '../domain/weather';
import { TireCompound, WeatherMode } from '../types/racing';

export interface RivalDriverTraits {
  driverId: string;
  teamId: string;
  aggression: number; // 0..1: attack eagerness & closing tolerance
  tyreManagement: number; // 0..1: extends stint life
  wetSkill: number; // 0..1: rain confidence
  consistency: number; // 0..1: resistance to mistakes under pressure
  startSkill: number; // 0..1: reaction off the grid
  teamPaceDelta: number; // ±0.015 (±1.5% team pace pecking order)
}

export interface PitStrategyInput {
  currentLap: number;
  totalLaps: number;
  tireWear: number;
  currentCompound: TireCompound;
  pitStopCount: number;
  weather: WeatherMode;
  trackTempC: number;
  damagePuncture: boolean;
  gapAheadSec: number;
  traits: RivalDriverTraits;
  seed: number;
  hasMandatoryStop: boolean;
}

export interface PitStrategyDecision {
  shouldPitNow: boolean;
  nextCompound: TireCompound;
  plannedPitLap: number;
  reason: 'puncture' | 'weather_switch' | 'wear_cliff' | 'undercut' | 'mandatory' | 'hold';
}

const FICTIONAL_TEAMS = ['Apexia', 'Veloce', 'Korsakov', 'Nordic', 'Helios'] as const;

export function buildSeededRivalProfile(
  driverId: string,
  driverIndex: number,
  raceSeed: number
): RivalDriverTraits {
  const teamId = FICTIONAL_TEAMS[Math.floor(driverIndex / 2) % FICTIONAL_TEAMS.length];
  const teamRng = mulberry32(hashSeedString(`${raceSeed}:team:${teamId}`));
  const teamPaceDelta = (teamRng() * 2 - 1) * 0.015; // strict ±1.5%

  const drvRng = mulberry32(hashSeedString(`${raceSeed}:driver:${driverId}:${driverIndex}`));
  return {
    driverId,
    teamId,
    aggression: 0.28 + drvRng() * 0.68,
    tyreManagement: 0.25 + drvRng() * 0.70,
    wetSkill: 0.30 + drvRng() * 0.65,
    consistency: 0.35 + drvRng() * 0.60,
    startSkill: 0.30 + drvRng() * 0.68,
    teamPaceDelta,
  };
}

export function chooseSeededStartCompound(
  driverIndex: number,
  totalLaps: number,
  weather: WeatherMode,
  trackTempC: number,
  seed: number
): TireCompound {
  if (isWetWeather(weather)) {
    return 'Soft';
  }
  const rng = mulberry32(hashSeedString(`${seed}:startCompound:${driverIndex}:${weather}`));
  const roll = rng();
  if (totalLaps <= 3) {
    return roll < 0.78 ? 'Soft' : 'Medium';
  }
  if (trackTempC > 34 || totalLaps >= 12) {
    if (roll < 0.32) return 'Soft';
    if (roll < 0.80) return 'Medium';
    return 'Hard';
  }
  if (roll < 0.55) return 'Soft';
  if (roll < 0.90) return 'Medium';
  return 'Hard';
}

export function evaluatePitStrategy(input: PitStrategyInput): PitStrategyDecision {
  const {
    currentLap,
    totalLaps,
    tireWear,
    currentCompound,
    pitStopCount,
    weather,
    trackTempC,
    damagePuncture,
    gapAheadSec,
    traits,
    seed,
    hasMandatoryStop,
  } = input;

  const remainingLaps = Math.max(0, totalLaps - currentLap);
  const wet = isWetWeather(weather);

  const pickNextDryCompound = (): TireCompound => {
    if (remainingLaps <= 4) return 'Soft';
    if (remainingLaps >= 9 || trackTempC > 33) {
      return currentCompound === 'Hard' ? 'Medium' : 'Hard';
    }
    return currentCompound === 'Soft' ? 'Medium' : 'Soft';
  };

  if (damagePuncture && remainingLaps >= 1) {
    return {
      shouldPitNow: true,
      nextCompound: wet ? 'Soft' : pickNextDryCompound(),
      plannedPitLap: currentLap,
      reason: 'puncture',
    };
  }

  // Seeded optimal pit window lap
  const rng = mulberry32(hashSeedString(`${seed}:window:${traits.driverId}:${totalLaps}`));
  const nominalFraction = 0.42 + (1 - traits.tyreManagement) * -0.06 + (rng() - 0.5) * 0.14;
  const plannedPitLap = Math.max(2, Math.min(Math.max(2, totalLaps - 1), Math.round(totalLaps * nominalFraction)));

  const wearCliff = 0.28 + (1 - traits.tyreManagement) * 0.08;
  if (remainingLaps >= 1 && tireWear <= wearCliff) {
    return {
      shouldPitNow: true,
      nextCompound: wet ? 'Soft' : pickNextDryCompound(),
      plannedPitLap,
      reason: 'wear_cliff',
    };
  }

  // Aggressive undercut if stuck behind slower car near pit window
  if (
    totalLaps >= 4 &&
    remainingLaps >= 2 &&
    pitStopCount === 0 &&
    gapAheadSec < 1.1 &&
    tireWear < 0.62 &&
    traits.aggression > 0.62 &&
    currentLap >= Math.max(2, plannedPitLap - 1)
  ) {
    return {
      shouldPitNow: true,
      nextCompound: wet ? 'Soft' : pickNextDryCompound(),
      plannedPitLap,
      reason: 'undercut',
    };
  }

  // Mandatory stop rule in races >= 5 laps
  if (hasMandatoryStop && totalLaps >= 5 && pitStopCount === 0 && currentLap >= plannedPitLap && remainingLaps >= 1) {
    return {
      shouldPitNow: true,
      nextCompound: wet ? 'Soft' : pickNextDryCompound(),
      plannedPitLap,
      reason: 'mandatory',
    };
  }

  // Wet/dry compound switch guard
  if (wet && currentCompound === 'Hard' && remainingLaps >= 1) {
    return {
      shouldPitNow: true,
      nextCompound: 'Soft',
      plannedPitLap: currentLap,
      reason: 'weather_switch',
    };
  }

  return {
    shouldPitNow: false,
    nextCompound: currentCompound,
    plannedPitLap,
    reason: 'hold',
  };
}
