import React from 'react';
import { ChevronRight } from 'lucide-react';
import { CAR_ERAS, getCarEraSpec, getCarVariantSpec } from '../data/cars';
import { LIVERIES } from '../data/circuits';
import { getVisibleCarEras } from '../domain/featureFlags';
import { getEraRuleset } from '../domain/rulesets';
import { ASSIST_LADDER_ORDER } from '../simulation/HandlingTuning';
import {
  formatTimePresetLabel,
  TIME_PRESETS_ORDERED,
  WEATHER_OPTIONS_ORDERED,
} from '../domain/weather';
import {
  AssistPresetId,
  CameraMode,
  GameMode,
  LiveryOption,
  RaceConfig,
  RivalDifficulty,
  TimePreset,
  TireCompound,
} from '../types/racing';

interface RaceSetupPanelProps {
  raceConfig: RaceConfig;
  cameraMode: CameraMode;
  selectedLivery: LiveryOption;
  dailyDateKey?: string;
  dailyActive?: boolean;
  onApplyDaily?: () => void;
  onChangeRaceConfig: (cfg: RaceConfig) => void;
  onChangeCamera: (c: CameraMode) => void;
  onChangeLivery: (l: LiveryOption) => void;
  onOpenGarage: () => void;
}

const CAMERA_OPTIONS: CameraMode[] = ['Chase', 'Nose', 'Deep', 'Overhead'];
const MODE_OPTIONS: { id: GameMode; label: string }[] = [
  { id: 'grandprix', label: 'Grand Prix' },
  { id: 'timetrial', label: 'Time Trial' },
  { id: 'free', label: 'Free Mode' },
];
const TIRE_OPTIONS: TireCompound[] = ['Soft', 'Medium', 'Hard'];
const DIFFICULTY_OPTIONS: RivalDifficulty[] = ['Rookie', 'Pro', 'Ace'];
const LAP_OPTIONS = [1, 3, 5, 10, 20];

const segBtnCls = (active: boolean, extra = 'min-h-[32px] py-1 text-[11px] rounded-[8px] whitespace-nowrap') =>
  `${extra} transition-all cursor-pointer ${
    active ? 'bg-white/95 text-[#1a1d20] font-medium shadow-xs' : 'text-[#4c5258] hover:text-[#1a1d20]'
  }`;

const SetupRow: React.FC<{ label: string; cols?: string; children: React.ReactNode }> = ({
  label,
  cols,
  children,
}) => (
  <div className="flex items-center gap-3">
    <span className="w-[62px] shrink-0 text-[12px] text-[#555b62]">{label}</span>
    {cols ? <div className={`flex-1 grid ${cols} p-1 rounded-[12px] bg-black/[0.07]`}>{children}</div> : children}
  </div>
);

export const RaceSetupPanel: React.FC<RaceSetupPanelProps> = ({
  raceConfig,
  cameraMode,
  selectedLivery,
  dailyDateKey,
  dailyActive = false,
  onApplyDaily,
  onChangeRaceConfig,
  onChangeCamera,
  onChangeLivery,
  onOpenGarage,
}) => {
  const visibleCars = getVisibleCarEras(CAR_ERAS);
  const activeCar = getCarEraSpec(raceConfig.carEra);
  const activeVariant = getCarVariantSpec(raceConfig.carEra, raceConfig.carVariantId);
  const ruleset = getEraRuleset(raceConfig.carEra);
  const [copiedDaily, setCopiedDaily] = React.useState(false);

  return (
    <div className="mt-1.5 grid grid-cols-2 gap-x-3 gap-y-1 items-start">
      {onApplyDaily && (
        <div className="col-span-2">
        <SetupRow label="Daily">
          <div className="flex-1 flex items-center gap-1.5">
            <button
              type="button"
              aria-pressed={dailyActive}
              onClick={onApplyDaily}
              className={`flex-1 min-h-[32px] px-3 py-1 rounded-[10px] text-[11px] font-medium transition-colors cursor-pointer ${
                dailyActive
                  ? 'bg-[#1a1d20] text-white'
                  : 'bg-black/[0.07] text-[#1a1d20] hover:bg-black/[0.12]'
              }`}
            >
              Daily Seed {dailyDateKey ? `(${dailyDateKey})` : ''}
            </button>
            {dailyDateKey && (
              <button
                type="button"
                onClick={() => {
                  const url = `${window.location.origin}/?daily=${dailyDateKey}`;
                  void navigator.clipboard?.writeText(url).catch(() => {});
                  setCopiedDaily(true);
                  window.setTimeout(() => setCopiedDaily(false), 1800);
                }}
                className="min-h-[32px] px-2.5 py-1 rounded-[10px] bg-black/[0.07] hover:bg-black/[0.12] text-[11px] font-medium text-[#1a1d20] cursor-pointer whitespace-nowrap"
              >
                {copiedDaily ? 'Copied' : 'Copy Link'}
              </button>
            )}
          </div>
        </SetupRow>
        </div>
      )}
      <div className="col-span-2">
        <SetupRow
          label="Car"
          cols={
            visibleCars.length <= 1
              ? 'grid-cols-1'
              : visibleCars.length === 2
                ? 'grid-cols-2'
                : visibleCars.length === 3
                  ? 'grid-cols-3'
                  : 'grid-cols-3 sm:grid-cols-6'
          }
        >
          {visibleCars.map((car) => (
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
              className={`${segBtnCls(raceConfig.carEra === car.id, 'min-h-[32px] px-1 py-1 text-[11px] rounded-[8px] truncate')}${
                raceConfig.carEra === car.id ? ' font-semibold' : ''
              }`}
            >
              {car.shortLabel}
            </button>
          ))}
        </SetupRow>
        <div className="pl-[74px] pt-0.5 flex items-center justify-between gap-2 text-[11px] text-[#5b6269]">
          <span className="truncate font-medium text-[#2c3137]">
            {activeVariant.name}
            {' · '}
            {ruleset.hasDrsZones ? 'DRS' : 'Fixed aero'}
            {' · '}
            {activeCar.massKg} kg
          </span>
          <button
            type="button"
            onClick={onOpenGarage}
            className="min-h-[28px] inline-flex items-center gap-0.5 text-[#1a1d20] font-semibold hover:underline shrink-0 cursor-pointer"
          >
            <span>Garage</span>
            <ChevronRight className="w-3 h-3" />
          </button>
        </div>
      </div>

      <SetupRow label="Mode" cols="grid-cols-3">
        {MODE_OPTIONS.map((m) => (
          <button
            key={m.id}
            type="button"
            aria-pressed={raceConfig.mode === m.id}
            onClick={() => onChangeRaceConfig({ ...raceConfig, mode: m.id })}
            className={segBtnCls(raceConfig.mode === m.id)}
          >
            {m.label}
          </button>
        ))}
      </SetupRow>

      {raceConfig.mode === 'grandprix' && (
        <>
          <SetupRow label="Laps" cols="grid-cols-5">
            {LAP_OPTIONS.map((laps) => (
              <button
                key={laps}
                type="button"
                aria-pressed={raceConfig.totalLaps === laps}
                onClick={() => onChangeRaceConfig({ ...raceConfig, totalLaps: laps })}
                className={segBtnCls(raceConfig.totalLaps === laps, 'min-h-[32px] py-1 text-[11px] rounded-[8px] tabular-nums')}
              >
                {laps}
              </button>
            ))}
          </SetupRow>

          <SetupRow label="Rivals" cols="grid-cols-3">
            {DIFFICULTY_OPTIONS.map((diff) => (
              <button
                key={diff}
                type="button"
                aria-pressed={raceConfig.difficulty === diff}
                onClick={() => onChangeRaceConfig({ ...raceConfig, difficulty: diff })}
                className={segBtnCls(raceConfig.difficulty === diff)}
              >
                {diff}
              </button>
            ))}
          </SetupRow>

          <SetupRow label="Quali" cols="grid-cols-2">
            {([false, true] as const).map((enabled) => {
              const active = Boolean(raceConfig.qualifyingEnabled) === enabled;
              return (
                <button
                  key={enabled ? 'q-on' : 'q-off'}
                  type="button"
                  aria-pressed={active}
                  onClick={() => onChangeRaceConfig({ ...raceConfig, qualifyingEnabled: enabled })}
                  className={segBtnCls(active, 'min-h-[32px] py-1 text-[11px] rounded-[8px] whitespace-nowrap')}
                >
                  {enabled ? '3-Lap Grid' : 'Direct Grid'}
                </button>
              );
            })}
          </SetupRow>

          <SetupRow label="Season" cols="grid-cols-4">
            {([undefined, 3, 5, 8] as const).map((rds) => {
              const active = raceConfig.championshipRounds === rds;
              return (
                <button
                  key={rds ?? 'single'}
                  type="button"
                  aria-pressed={active}
                  onClick={() =>
                    onChangeRaceConfig({
                      ...raceConfig,
                      championshipRounds: rds,
                      championshipId: rds ? `champ-${rds}` : undefined,
                    })
                  }
                  className={segBtnCls(active, 'min-h-[32px] py-1 text-[11px] rounded-[8px] whitespace-nowrap')}
                >
                  {rds ? `${rds} Rds` : 'Single'}
                </button>
              );
            })}
          </SetupRow>
        </>
      )}

      <SetupRow label="Handling" cols="grid-cols-4">
        {ASSIST_LADDER_ORDER.map((preset: AssistPresetId) => {
          const active = (raceConfig.assistPreset ?? 'Rookie') === preset;
          return (
            <button
              key={preset}
              type="button"
              aria-pressed={active}
              onClick={() => onChangeRaceConfig({ ...raceConfig, assistPreset: preset })}
              className={segBtnCls(active)}
            >
              {preset}
            </button>
          );
        })}
      </SetupRow>

      <div className="col-span-2">
      <SetupRow label="Weather" cols="grid-cols-6 gap-1">
        {WEATHER_OPTIONS_ORDERED.map((w) => (
          <button
            key={w.id}
            type="button"
            title={w.label}
            aria-pressed={raceConfig.weather === w.id}
            onClick={() => onChangeRaceConfig({ ...raceConfig, weather: w.id })}
            className={segBtnCls(raceConfig.weather === w.id, 'min-h-[32px] py-1 text-[10.5px] rounded-[8px] whitespace-nowrap')}
          >
            {w.shortLabel}
          </button>
        ))}
      </SetupRow>
      </div>

      <SetupRow label="Time">
        <select
          aria-label="Time of Day Preset"
          value={raceConfig.timePreset ?? 'Auto'}
          onChange={(e) =>
            onChangeRaceConfig({
              ...raceConfig,
              timePreset: e.target.value as TimePreset,
            })
          }
          className="flex-1 min-h-[32px] px-3 rounded-[11px] bg-black/[0.07] text-[12px] font-medium text-[#1a1d20] cursor-pointer"
        >
          {TIME_PRESETS_ORDERED.map((tp) => (
            <option key={tp} value={tp}>
              {formatTimePresetLabel(tp)}
            </option>
          ))}
        </select>
      </SetupRow>

      <SetupRow label="Tires" cols="grid-cols-3">
        {TIRE_OPTIONS.map((comp) => (
          <button
            key={comp}
            type="button"
            aria-pressed={raceConfig.tireCompound === comp}
            onClick={() => onChangeRaceConfig({ ...raceConfig, tireCompound: comp })}
            title={comp === 'Soft' ? 'Highest grip, wears fast, loses the most in the wet' : comp === 'Medium' ? 'Balanced grip and life' : 'Lowest peak grip, lasts longest, steadier in the wet'}
            className={segBtnCls(raceConfig.tireCompound === comp, 'min-h-[32px] py-1 text-[11px] rounded-[8px] flex items-center justify-center gap-1')}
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
      </SetupRow>

      <div className="col-span-2">
      <SetupRow label="Camera" cols="grid-cols-4 gap-1">
        {CAMERA_OPTIONS.map((mode) => (
          <button
            key={mode}
            type="button"
            aria-pressed={cameraMode === mode}
            onClick={() => onChangeCamera(mode)}
            className={segBtnCls(cameraMode === mode, 'min-h-[32px] px-1 py-1 text-[11px] rounded-[8px] whitespace-nowrap')}
          >
            {mode}
          </button>
        ))}
      </SetupRow>
      </div>

      <div className="col-span-2 flex items-center gap-2 pt-0.5">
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
                className="min-w-[36px] min-h-[32px] flex items-center justify-center rounded-full cursor-pointer"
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
