import { TimePreset, WeatherMode } from '../types/racing';

export interface ResolvedWeatherProfile {
  id: WeatherMode;
  label: string;
  isWet: boolean;
  isRaining: boolean;
  wetness: number; // 0 (bone dry) .. 1 (soaked)
  rainIntensity: number; // 0 .. 1 falling precipitation density
  puddleCoverage: number; // 0 .. 1 standing water puddle presence
  dryingLineContrast: number; // 0 .. 1 how much faster the racing groove dries
  cloudCover: number; // 0 .. 1
  fogMultiplier: number; // multiplier on biome base fog density
  sprayStrength: number; // 0 .. 1 tire spray plume density
  ambientTempC: number;
  gripMultiplier: number; // baseline asphalt weather grip scalar
  rippleSpeed: number;
  windStrength: number;
}

export const WEATHER_OPTIONS_ORDERED: { id: WeatherMode; label: string; shortLabel: string }[] = [
  { id: 'Dry', label: 'Clear Dry', shortLabel: 'Clear' },
  { id: 'Overcast', label: 'Overcast Dry', shortLabel: 'Overcast' },
  { id: 'Drizzle', label: 'Light Drizzle', shortLabel: 'Drizzle' },
  { id: 'Wet', label: 'Moderate Rain', shortLabel: 'Rain' },
  { id: 'HeavyRain', label: 'Heavy Rain', shortLabel: 'Heavy' },
  { id: 'PostRain', label: 'Post-Rain Drying', shortLabel: 'Post-Rain' },
  { id: 'Dynamic', label: 'Dynamic Changing', shortLabel: 'Dynamic' },
];

export const TIME_PRESETS_ORDERED: TimePreset[] = [
  'Auto',
  'Dawn',
  'Morning',
  'Day',
  'Overcast',
  'GoldenRain',
  'Sunset',
  'Dusk',
  'Night',
];

export function formatTimePresetLabel(preset: TimePreset): string {
  switch (preset) {
    case 'Day':
      return 'Midday';
    case 'GoldenRain':
      return 'Golden';
    default:
      return preset;
  }
}

export function normalizeWeatherMode(weather: WeatherMode | string | undefined): WeatherMode {
  switch (weather) {
    case 'Clear':
    case 'Dry':
      return 'Dry';
    case 'Overcast':
      return 'Overcast';
    case 'Drizzle':
      return 'Drizzle';
    case 'Rain':
    case 'Wet':
      return 'Wet';
    case 'HeavyRain':
      return 'HeavyRain';
    case 'PostRain':
      return 'PostRain';
    case 'Dynamic':
      return 'Dynamic';
    default:
      return 'Dry';
  }
}

export function resolveDynamicWeatherAtProgress(seed: number, progress01: number): WeatherMode {
  const p = Math.max(0, Math.min(1, progress01));
  const pattern = Math.abs(Math.floor(seed)) % 3;
  if (pattern === 0) {
    // Classic silverstone-style changing race: Overcast -> Drizzle -> Wet -> Drying groove
    if (p < 0.22) return 'Overcast';
    if (p < 0.44) return 'Drizzle';
    if (p < 0.72) return 'Wet';
    return 'PostRain';
  }
  if (pattern === 1) {
    // Dry start interrupted by mid-race storm & drying finish
    if (p < 0.18) return 'Dry';
    if (p < 0.36) return 'Overcast';
    if (p < 0.54) return 'Drizzle';
    if (p < 0.76) return 'HeavyRain';
    return 'PostRain';
  }
  // Clear start into late cloud & drizzle
  if (p < 0.42) return 'Dry';
  if (p < 0.65) return 'Overcast';
  if (p < 0.85) return 'Drizzle';
  return 'Wet';
}

export function resolveWeatherProfile(weather: WeatherMode | string | undefined): ResolvedWeatherProfile {
  const normalized = normalizeWeatherMode(weather);
  const id = normalized === 'Dynamic' ? 'Overcast' : normalized;
  switch (id) {
    case 'Overcast':
      return {
        id: 'Overcast',
        label: 'Overcast Dry',
        isWet: false,
        isRaining: false,
        wetness: 0.08,
        rainIntensity: 0,
        puddleCoverage: 0,
        dryingLineContrast: 0.1,
        cloudCover: 0.92,
        fogMultiplier: 1.45,
        sprayStrength: 0,
        ambientTempC: 18,
        gripMultiplier: 0.93,
        rippleSpeed: 0,
        windStrength: 0.45,
      };
    case 'Drizzle':
      return {
        id: 'Drizzle',
        label: 'Light Drizzle',
        isWet: true,
        isRaining: true,
        wetness: 0.52,
        rainIntensity: 0.34,
        puddleCoverage: 0.28,
        dryingLineContrast: 0.42,
        cloudCover: 0.84,
        fogMultiplier: 1.42,
        sprayStrength: 0.48,
        ambientTempC: 21,
        gripMultiplier: 0.74,
        rippleSpeed: 0.75,
        windStrength: 0.55,
      };
    case 'Wet':
      return {
        id: 'Wet',
        label: 'Moderate Rain',
        isWet: true,
        isRaining: true,
        wetness: 0.82,
        rainIntensity: 0.72,
        puddleCoverage: 0.68,
        dryingLineContrast: 0.26,
        cloudCover: 0.92,
        fogMultiplier: 1.72,
        sprayStrength: 0.82,
        ambientTempC: 19,
        gripMultiplier: 0.6,
        rippleSpeed: 1.05,
        windStrength: 0.72,
      };
    case 'HeavyRain':
      return {
        id: 'HeavyRain',
        label: 'Heavy Rain',
        isWet: true,
        isRaining: true,
        wetness: 1.0,
        rainIntensity: 1.0,
        puddleCoverage: 1.0,
        dryingLineContrast: 0.12,
        cloudCover: 0.98,
        fogMultiplier: 2.8,
        sprayStrength: 1.0,
        ambientTempC: 14,
        gripMultiplier: 0.46,
        rippleSpeed: 1.45,
        windStrength: 0.95,
      };
    case 'PostRain':
      return {
        id: 'PostRain',
        label: 'Post-Rain Drying',
        isWet: true,
        isRaining: false,
        wetness: 0.66,
        rainIntensity: 0.04,
        puddleCoverage: 0.64,
        dryingLineContrast: 0.85,
        cloudCover: 0.58,
        fogMultiplier: 1.32,
        sprayStrength: 0.56,
        ambientTempC: 22,
        gripMultiplier: 0.82,
        rippleSpeed: 0.35,
        windStrength: 0.42,
      };
    case 'Dry':
    default:
      return {
        id: 'Dry',
        label: 'Clear Dry',
        isWet: false,
        isRaining: false,
        wetness: 0,
        rainIntensity: 0,
        puddleCoverage: 0,
        dryingLineContrast: 0,
        cloudCover: 0.08,
        fogMultiplier: 0.72,
        sprayStrength: 0,
        ambientTempC: 28,
        gripMultiplier: 1.0,
        rippleSpeed: 0,
        windStrength: 0.25,
      };
  }
}

export function isWetWeather(weather: WeatherMode | string | undefined): boolean {
  return resolveWeatherProfile(weather).isWet;
}
