import { RaceFlagState, WeatherMode } from '../types/racing';
import { resolveWeatherProfile } from './weather';

export interface RaceSignalState {
  marshalHex: number;
  marshalEmissive: number;
  marshalBlinkOn: boolean;
  drsHex: number;
  drsEmissive: number;
  rainLightBlink: boolean;
  wetnessFactor: number;
}

/**
 * Unified deterministic Race Control signal resolver consumed by marshal boards,
 * gantry DRS accents, car rear rain/ERS lights, and environmental cues.
 */
export function resolveRaceSignals(params: {
  flagState: RaceFlagState;
  weather: WeatherMode;
  drsActive: boolean;
  timeSec: number;
}): RaceSignalState {
  const { flagState, weather, drsActive, timeSec } = params;
  const blinkHalfCycle = Math.floor(Math.max(0, timeSec) * 4.5) % 2 === 0;
  const slowPulse = Math.floor(Math.max(0, timeSec) * 2.4) % 2 === 0;

  let marshalHex = 0x34d399;
  let marshalEmissive = 0.85;
  let marshalBlinkOn = true;

  switch (flagState) {
    case 'RED':
      marshalHex = 0xef4444;
      marshalBlinkOn = blinkHalfCycle;
      marshalEmissive = marshalBlinkOn ? 2.45 : 0.28;
      break;
    case 'YELLOW':
    case 'VSC':
    case 'SC':
      marshalHex = 0xfacc15;
      marshalBlinkOn = slowPulse;
      marshalEmissive = marshalBlinkOn ? 2.25 : 0.35;
      break;
    case 'BLUE':
      marshalHex = 0x3b82f6;
      marshalBlinkOn = blinkHalfCycle;
      marshalEmissive = marshalBlinkOn ? 2.2 : 0.32;
      break;
    case 'CHEQUERED':
      marshalHex = 0xf8fafc;
      marshalBlinkOn = slowPulse;
      marshalEmissive = marshalBlinkOn ? 1.85 : 0.75;
      break;
    default:
      marshalHex = 0x34d399;
      marshalEmissive = 0.85;
      marshalBlinkOn = true;
      break;
  }

  const weatherProfile = resolveWeatherProfile(weather);

  return {
    marshalHex,
    marshalEmissive,
    marshalBlinkOn,
    drsHex: drsActive ? 0x22c55e : 0x0ea5e9,
    drsEmissive: drsActive ? 1.7 : 0.65,
    rainLightBlink: weatherProfile.isWet && (weatherProfile.isRaining || weatherProfile.wetness > 0.5) && blinkHalfCycle,
    wetnessFactor: weatherProfile.wetness,
  };
}
