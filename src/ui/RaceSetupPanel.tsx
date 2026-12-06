import React from 'react';
import { ChevronRight } from 'lucide-react';
import { CAR_ERAS, getCarEraSpec, getCarVariantSpec } from '../data/cars';
import { LIVERIES } from '../data/circuits';
import { getEraRuleset } from '../domain/rulesets';
import {
  AiDifficulty,
  CameraMode,
  GameMode,
  LiveryOption,
  RaceConfig,
  SteeringSensitivity,
  TimePreset,
  TireCompound,
  WeatherMode,
} from '../types/racing';

interface RaceSetupPanelProps {
  raceConfig: RaceConfig;
  steeringSensitivity: SteeringSensitivity;
  timePreset: TimePreset;
  cameraMode: CameraMode;
  selectedLivery: LiveryOption;
  onChangeRaceConfig: (cfg: RaceConfig) => void;
  onChangeSteering: (s: SteeringSensitivity) => void;
  onChangeTime: (t: TimePreset) => void;
  onChangeCamera: (c: CameraMode) => void;
  onChangeLivery: (l: LiveryOption) => void;
  onOpenShowroom: () => void;
}

const STEERING_OPTIONS: SteeringSensitivity[] = [1, 2, 3, 4, 5];
const TIME_OPTIONS: TimePreset[] = ['Auto', 'Dawn', 'Day', 'Dusk', 'Night'];
const CAMERA_OPTIONS: CameraMode[] = ['Chase', 'T-cam', 'Cockpit', 'Hood', 'TV Pod', 'Top', 'Map'];
const MODE_OPTIONS: { id: GameMode; label: string }[] = [
  { id: 'grandprix', label: 'Grand Prix' },
  { id: 'timetrial', label: 'Time Trial' },
  { id: 'qualifying', label: 'Qualifying' },
];
const WEATHER_OPTIONS: WeatherMode[] = ['Dry', 'Overcast', 'Wet'];
const TIRE_OPTIONS: TireCompound[] = ['Soft', 'Medium', 'Hard'];
const DIFFICULTY_OPTIONS: AiDifficulty[] = ['Rookie', 'Pro', 'Ace'];
const LAP_OPTIONS = [3, 5, 10, 20];

export const RaceSetupPanel: React.FC<RaceSetupPanelProps> = ({
  raceConfig,
  steeringSensitivity,
  timePreset,
  cameraMode,
  selectedLivery,
  onChangeRaceConfig,
  onChangeSteering,
  onChangeTime,
  onChangeCamera,
  onChangeLivery,
  onOpenShowroom,
}) => {
  const activeCar = getCarEraSpec(raceConfig.carEra);
  const activeVariant = getCarVariantSpec(raceConfig.carEra, raceConfig.carVariantId);
  const ruleset = getEraRuleset(raceConfig.carEra);

  return (
    <div className="mt-4 space-y-2.5">
      <div>
        <div className="flex items-center gap-3">
          <span className="w-[62px] shrink-0 text-[12px] text-[#555b62]">Car Era</span>
          <div className="flex-1 grid grid-cols-5 p-1 rounded-[12px] bg-black/[0.07]">
            {CAR_ERAS.map((car) => (
              <button
                key={car.id}
                type="button"
                aria-pressed={raceConfig.carEra === car.id}
                onClick={() =>
                  onChangeRaceConfig({
                    ...raceConfig,
                    carEra: car.id,
                    carVariantId: car.variants[0].id,
                  })
                }
                className={`min-h-[40px] py-1.5 text-[11.5px] rounded-[9px] transition-all cursor-pointer tabular-nums ${
                  raceConfig.carEra === car.id
                    ? 'bg-white/95 text-[#1a1d20] font-semibold shadow-xs'
                    : 'text-[#4c5258] hover:text-[#1a1d20]'
                }`}
              >
                {car.id}
              </button>
            ))}
          </div>
        </div>
        <div className="pl-[74px] pt-1 flex items-center justify-between gap-2 text-[11px] text-[#5b6269]">
          <span className="truncate">
            {activeCar.code} {activeVariant.name}
            {ruleset.isGameFiction ? ' (Game Spec)' : ''}
          </span>
          <button
            type="button"
            onClick={onOpenShowroom}
            className="min-h-[36px] inline-flex items-center gap-0.5 text-[#1a1d20] font-medium hover:underline shrink-0 cursor-pointer"
          >
            <span>3D Showroom</span>
            <ChevronRight className="w-3 h-3" />
          </button>
        </div>
        <div className="pl-[74px] text-[10.5px] text-[#5b6269] leading-snug">
          {ruleset.hasHybridErs ? 'Hybrid ERS + DRS' : ruleset.hasKersOnly ? 'KERS only (No DRS)' : 'Pure V10 (No ERS/DRS)'}
          {' · '}
          {ruleset.hasGroovedTires ? 'Grooved Tires' : 'Slick Tires'}
        </div>
      </div>

      <div className="flex items-center gap-3">
        <span className="w-[62px] shrink-0 text-[12px] text-[#555b62]">Mode</span>
        <div className="flex-1 grid grid-cols-3 p-1 rounded-[12px] bg-black/[0.07]">
          {MODE_OPTIONS.map((m) => (
            <button
              key={m.id}
              type="button"
              aria-pressed={raceConfig.mode === m.id}
              onClick={() => onChangeRaceConfig({ ...raceConfig, mode: m.id })}
              className={`min-h-[40px] py-1.5 text-[11.5px] rounded-[9px] transition-all cursor-pointer whitespace-nowrap ${
                raceConfig.mode === m.id
                  ? 'bg-white/95 text-[#1a1d20] font-medium shadow-xs'
                  : 'text-[#4c5258] hover:text-[#1a1d20]'
              }`}
            >
              {m.label}
            </button>
          ))}
        </div>
      </div>

      {raceConfig.mode === 'grandprix' && (
        <>
          <div className="flex items-center gap-3">
            <span className="w-[62px] shrink-0 text-[12px] text-[#555b62]">Laps</span>
            <div className="flex-1 grid grid-cols-4 p-1 rounded-[12px] bg-black/[0.07]">
              {LAP_OPTIONS.map((laps) => (
                <button
                  key={laps}
                  type="button"
                  aria-pressed={raceConfig.totalLaps === laps}
                  onClick={() => onChangeRaceConfig({ ...raceConfig, totalLaps: laps })}
                  className={`min-h-[40px] py-1.5 text-[11.5px] rounded-[9px] transition-all cursor-pointer tabular-nums ${
                    raceConfig.totalLaps === laps
                      ? 'bg-white/95 text-[#1a1d20] font-medium shadow-xs'
                      : 'text-[#4c5258] hover:text-[#1a1d20]'
                  }`}
                >
                  {laps}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center gap-3">
            <span className="w-[62px] shrink-0 text-[12px] text-[#555b62]">Rivals</span>
            <div className="flex-1 grid grid-cols-3 p-1 rounded-[12px] bg-black/[0.07]">
              {DIFFICULTY_OPTIONS.map((diff) => (
                <button
                  key={diff}
                  type="button"
                  aria-pressed={raceConfig.difficulty === diff}
                  onClick={() => onChangeRaceConfig({ ...raceConfig, difficulty: diff })}
                  className={`min-h-[40px] py-1.5 text-[11.5px] rounded-[9px] transition-all cursor-pointer whitespace-nowrap ${
                    raceConfig.difficulty === diff
                      ? 'bg-white/95 text-[#1a1d20] font-medium shadow-xs'
                      : 'text-[#4c5258] hover:text-[#1a1d20]'
                  }`}
                >
                  {diff}
                </button>
              ))}
            </div>
          </div>
        </>
      )}

      <div className="flex items-center gap-3">
        <span className="w-[62px] shrink-0 text-[12px] text-[#555b62]">Weather</span>
        <div className="flex-1 grid grid-cols-3 p-1 rounded-[12px] bg-black/[0.07]">
          {WEATHER_OPTIONS.map((w) => (
            <button
              key={w}
              type="button"
              aria-pressed={raceConfig.weather === w}
              onClick={() => onChangeRaceConfig({ ...raceConfig, weather: w })}
              className={`min-h-[40px] py-1.5 text-[11.5px] rounded-[9px] transition-all cursor-pointer ${
                raceConfig.weather === w
                  ? 'bg-white/95 text-[#1a1d20] font-medium shadow-xs'
                  : 'text-[#4c5258] hover:text-[#1a1d20]'
              }`}
            >
              {w}
            </button>
          ))}
        </div>
      </div>

      <div className="flex items-center gap-3">
        <span className="w-[62px] shrink-0 text-[12px] text-[#555b62]">Tires</span>
        <div className="flex-1 grid grid-cols-3 p-1 rounded-[12px] bg-black/[0.07]">
          {TIRE_OPTIONS.map((comp) => (
            <button
              key={comp}
              type="button"
              aria-pressed={raceConfig.tireCompound === comp}
              onClick={() => onChangeRaceConfig({ ...raceConfig, tireCompound: comp })}
              className={`min-h-[40px] py-1.5 text-[11.5px] rounded-[9px] transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
                raceConfig.tireCompound === comp
                  ? 'bg-white/95 text-[#1a1d20] font-medium shadow-xs'
                  : 'text-[#4c5258] hover:text-[#1a1d20]'
              }`}
            >
              <span
                className="w-2 h-2 rounded-full border border-black/25"
                style={{
                  backgroundColor:
                    comp === 'Soft' ? '#ef4444' : comp === 'Medium' ? '#eab308' : '#f8fafc',
                }}
              />
              <span>{comp}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="flex items-center gap-3">
        <span className="w-[62px] shrink-0 text-[12px] text-[#555b62]">Steering</span>
        <div className="flex-1 grid grid-cols-5 p-1 rounded-[12px] bg-black/[0.07]">
          {STEERING_OPTIONS.map((val) => (
            <button
              key={val}
              type="button"
              aria-pressed={steeringSensitivity === val}
              onClick={() => onChangeSteering(val)}
              className={`min-h-[40px] py-1.5 text-[11.5px] rounded-[9px] transition-all cursor-pointer tabular-nums ${
                steeringSensitivity === val
                  ? 'bg-white/95 text-[#1a1d20] font-medium shadow-xs'
                  : 'text-[#4c5258] hover:text-[#1a1d20]'
              }`}
            >
              {val}
            </button>
          ))}
        </div>
      </div>

      <div className="flex items-center gap-3">
        <span className="w-[62px] shrink-0 text-[12px] text-[#555b62]">Time</span>
        <div className="flex-1 grid grid-cols-5 p-1 rounded-[12px] bg-black/[0.07]">
          {TIME_OPTIONS.map((preset) => (
            <button
              key={preset}
              type="button"
              aria-pressed={timePreset === preset}
              onClick={() => onChangeTime(preset)}
              className={`min-h-[40px] py-1.5 text-[11px] rounded-[9px] transition-all cursor-pointer whitespace-nowrap ${
                timePreset === preset
                  ? 'bg-white/95 text-[#1a1d20] font-medium shadow-xs'
                  : 'text-[#4c5258] hover:text-[#1a1d20]'
              }`}
            >
              {preset}
            </button>
          ))}
        </div>
      </div>

      <div className="flex items-center gap-3">
        <span className="w-[62px] shrink-0 text-[12px] text-[#555b62]">Camera</span>
        <div className="flex-1 flex items-center gap-1 p-1 rounded-[12px] bg-black/[0.07] overflow-x-auto no-scrollbar touch-pan-x">
          {CAMERA_OPTIONS.map((mode) => (
            <button
              key={mode}
              type="button"
              aria-pressed={cameraMode === mode}
              onClick={() => onChangeCamera(mode)}
              className={`min-h-[38px] px-2.5 py-1.5 text-[11px] rounded-[8px] transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                cameraMode === mode
                  ? 'bg-white/95 text-[#1a1d20] font-medium shadow-xs'
                  : 'text-[#4c5258] hover:text-[#1a1d20]'
              }`}
            >
              {mode}
            </button>
          ))}
        </div>
      </div>

      <div className="flex items-center gap-2 pt-0.5">
        <span className="w-[62px] shrink-0 text-[12px] text-[#555b62]">Livery</span>
        <div className="flex-1 flex flex-wrap items-center justify-between gap-0.5">
          {LIVERIES.map((liv) => {
            const active = selectedLivery.id === liv.id;
            return (
              <button
                key={liv.id}
                type="button"
                title={liv.name}
                aria-label={liv.name}
                aria-pressed={active}
                onClick={() => onChangeLivery(liv)}
                className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full cursor-pointer"
              >
                <span
                  className={`w-6 h-6 rounded-full transition-transform border border-black/15 ${
                    active
                      ? 'ring-2 ring-[#1a1d20] ring-offset-2 ring-offset-[#e5e8ea] scale-110'
                      : 'hover:scale-110'
                  }`}
                  style={{ backgroundColor: liv.primary }}
                />
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};
