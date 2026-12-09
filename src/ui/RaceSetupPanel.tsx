import React from 'react';
import { ChevronRight } from 'lucide-react';
import { CAR_ERAS, getCarEraSpec, getCarVariantSpec } from '../data/cars';
import { LIVERIES } from '../data/circuits';
import { getEraRuleset } from '../domain/rulesets';
import { WEATHER_OPTIONS_ORDERED } from '../domain/weather';
import {
  CameraMode,
  GameMode,
  LiveryOption,
  RaceConfig,
  RivalDifficulty,
  TireCompound,
} from '../types/racing';

interface RaceSetupPanelProps {
  raceConfig: RaceConfig;
  cameraMode: CameraMode;
  selectedLivery: LiveryOption;
  onChangeRaceConfig: (cfg: RaceConfig) => void;
  onChangeCamera: (c: CameraMode) => void;
  onChangeLivery: (l: LiveryOption) => void;
  onOpenGarage: () => void;
}

const CAMERA_OPTIONS: CameraMode[] = ['Chase', 'T-Cam', 'Cockpit', 'Hood'];
const MODE_OPTIONS: { id: GameMode; label: string }[] = [
  { id: 'grandprix', label: 'Grand Prix' },
  { id: 'timetrial', label: 'Time Trial' },
  { id: 'free', label: 'Free Mode' },
];
const TIRE_OPTIONS: TireCompound[] = ['Soft', 'Medium', 'Hard'];
const DIFFICULTY_OPTIONS: RivalDifficulty[] = ['Rookie', 'Pro', 'Ace'];
const LAP_OPTIONS = [1, 3, 5, 10, 20];

export const RaceSetupPanel: React.FC<RaceSetupPanelProps> = ({
  raceConfig,
  cameraMode,
  selectedLivery,
  onChangeRaceConfig,
  onChangeCamera,
  onChangeLivery,
  onOpenGarage,
}) => {
  const activeCar = getCarEraSpec(raceConfig.carEra);
  const activeVariant = getCarVariantSpec(raceConfig.carEra, raceConfig.carVariantId);
  const ruleset = getEraRuleset(raceConfig.carEra);

  return (
    <div className="mt-4 space-y-2.5">
      <div>
        <div className="flex items-center gap-3">
          <span className="w-[62px] shrink-0 text-[12px] text-[#555b62]">Car</span>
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
                className={`min-h-[40px] px-1 py-1.5 text-[11px] rounded-[9px] transition-all cursor-pointer truncate ${
                  raceConfig.carEra === car.id
                    ? 'bg-white/95 text-[#1a1d20] font-semibold shadow-xs'
                    : 'text-[#4c5258] hover:text-[#1a1d20]'
                }`}
              >
                {car.shortLabel}
              </button>
            ))}
          </div>
        </div>
        <div className="pl-[74px] pt-1 flex items-center justify-between gap-2 text-[11px] text-[#5b6269]">
          <span className="truncate font-medium text-[#2c3137]">
            {activeCar.name} · {activeVariant.name}
          </span>
          <button
            type="button"
            onClick={onOpenGarage}
            className="min-h-[36px] inline-flex items-center gap-0.5 text-[#1a1d20] font-semibold hover:underline shrink-0 cursor-pointer"
          >
            <span>3D Garage</span>
            <ChevronRight className="w-3 h-3" />
          </button>
        </div>
        <div className="pl-[74px] text-[10.5px] text-[#5b6269] leading-snug">
          {activeCar.powertrain}
          {' · '}
          {ruleset.hasDrsZones ? 'DRS Aero' : 'Fixed Aero'}
          {' · '}
          {activeCar.massKg} kg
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
            <div className="flex-1 grid grid-cols-5 p-1 rounded-[12px] bg-black/[0.07]">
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
        <div className="flex-1 grid grid-cols-3 gap-1 p-1 rounded-[12px] bg-black/[0.07]">
          {WEATHER_OPTIONS_ORDERED.map((w) => (
            <button
              key={w.id}
              type="button"
              title={w.label}
              aria-pressed={raceConfig.weather === w.id}
              onClick={() => onChangeRaceConfig({ ...raceConfig, weather: w.id })}
              className={`min-h-[36px] py-1 text-[11px] rounded-[9px] transition-all cursor-pointer whitespace-nowrap ${
                raceConfig.weather === w.id
                  ? 'bg-white/95 text-[#1a1d20] font-medium shadow-xs'
                  : 'text-[#4c5258] hover:text-[#1a1d20]'
              }`}
            >
              {w.shortLabel}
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
        <span className="w-[62px] shrink-0 text-[12px] text-[#555b62]">Camera</span>
        <div className="flex-1 grid grid-cols-4 gap-1 p-1 rounded-[12px] bg-black/[0.07]">
          {CAMERA_OPTIONS.map((mode) => (
            <button
              key={mode}
              type="button"
              aria-pressed={cameraMode === mode}
              onClick={() => onChangeCamera(mode)}
              className={`min-h-[38px] px-1.5 py-1.5 text-[11px] rounded-[8px] transition-all cursor-pointer whitespace-nowrap ${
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
