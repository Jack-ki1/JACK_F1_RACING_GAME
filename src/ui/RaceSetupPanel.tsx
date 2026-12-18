import React from 'react';
import { Calendar, ChevronRight, Copy, Check, Wrench } from 'lucide-react';
import { CAR_ERAS, getCarEraSpec, getCarVariantSpec } from '../data/cars';
import { LIVERIES } from '../data/circuits';
import { getVisibleCarEras } from '../domain/featureFlags';
import { getEraRuleset } from '../domain/rulesets';
import {
  formatTimePresetLabel,
  TIME_PRESETS_ORDERED,
  WEATHER_OPTIONS_ORDERED,
} from '../domain/weather';
import {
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

const CAMERA_OPTIONS: CameraMode[] = ['Chase', 'Nose', 'Deep', 'In-Vehicle'];
const MODE_OPTIONS: { id: GameMode; label: string }[] = [
  { id: 'grandprix', label: 'Grand Prix' },
  { id: 'timetrial', label: 'Time Trial' },
  { id: 'free', label: 'Free Mode' },
];
const TIRE_OPTIONS: TireCompound[] = ['Soft', 'Medium', 'Hard'];
const DIFFICULTY_OPTIONS: RivalDifficulty[] = ['Rookie', 'Pro', 'Ace'];
const LAP_OPTIONS = [1, 3, 5, 10, 20];

const segBtnCls = (
  active: boolean,
  extra = 'min-h-[38px] px-2 py-1.5 text-[11.5px] rounded-lg whitespace-nowrap'
) =>
  `${extra} transition-colors cursor-pointer ${
    active
      ? 'bg-[#0f172a] text-white font-semibold shadow-xs'
      : 'text-[#334155] hover:text-[#0f172a] hover:bg-white/65'
  }`;

const SetupField: React.FC<{ label: string; cols?: string; children: React.ReactNode }> = ({
  label,
  cols,
  children,
}) => (
  <div className="flex flex-col gap-1.5">
    <span className="text-[10.5px] font-semibold uppercase tracking-[0.12em] text-[#475569]">
      {label}
    </span>
    {cols ? (
      <div className={`grid ${cols} gap-1 p-1 rounded-xl bg-slate-900/[0.08] border border-slate-900/12`}>
        {children}
      </div>
    ) : (
      children
    )}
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

  const statTopSpeed = Math.round(
    Math.min(100, Math.max(30, ((activeCar.topSpeedKmh - 180) / 185) * 100))
  );
  const statAccel = Math.round(
    Math.min(100, Math.max(30, ((activeCar.physics.accelScale - 0.6) / 0.52) * 100))
  );
  const statAero = Math.round(
    Math.min(100, Math.max(20, (activeCar.physics.downforceScale / 1.05) * 100))
  );
  const statAgility = Math.round(
    Math.min(100, Math.max(30, ((1750 - activeCar.massKg) / 1000) * 100))
  );

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-3.5 items-stretch">
      {/* Column 1: Machine, Chassis, Telemetry & Livery */}
      <div className="lg:col-span-5 gorace-card rounded-xl p-4 flex flex-col justify-between gap-3.5">
        <div className="flex flex-col gap-3">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="text-[10.5px] font-semibold uppercase tracking-[0.12em] text-[#475569]">
                Machine &amp; Chassis
              </div>
              <div className="font-display text-[17px] font-semibold text-[#0f172a] leading-tight mt-0.5 truncate">
                {activeCar.name} · #{activeVariant.number}
              </div>
              <div className="text-[11.5px] text-[#475569] mt-0.5 truncate">
                {activeCar.powertrain} · {activeCar.summary}
              </div>
            </div>

            <button
              type="button"
              onClick={onOpenGarage}
              className="min-h-[38px] px-3 rounded-lg bg-[#e11d48]/12 hover:bg-[#e11d48]/22 border border-[#e11d48]/35 text-[#be123c] text-[11.5px] font-semibold inline-flex items-center gap-1.5 cursor-pointer shrink-0 transition-colors"
            >
              <Wrench className="w-3.5 h-3.5 text-[#e11d48]" />
              <span>3D Garage</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-slate-900/[0.08] border border-slate-900/12">
            {visibleCars.map((car) => {
              const active = raceConfig.carEra === car.id;
              return (
                <button
                  key={car.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => {
                    const defaultVar = car.variants[0];
                    onChangeRaceConfig({
                      ...raceConfig,
                      carEra: car.id,
                      carVariantId: defaultVar.id,
                    });
                  }}
                  className={segBtnCls(
                    active,
                    'min-h-[38px] px-2 py-1 text-[11.5px] rounded-lg truncate'
                  )}
                >
                  {car.shortLabel}
                </button>
              );
            })}
          </div>

          {/* Spec Variant Trim Selector */}
          {activeCar.variants.length > 1 && (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-1 p-1 rounded-xl bg-slate-900/[0.08] border border-slate-900/12">
              {activeCar.variants.map((variant) => {
                const active = activeVariant.id === variant.id;
                return (
                  <button
                    key={variant.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() =>
                      onChangeRaceConfig({
                        ...raceConfig,
                        carVariantId: variant.id,
                      })
                    }
                    className={segBtnCls(
                      active,
                      'min-h-[36px] px-2 py-1 text-[11px] rounded-lg truncate'
                    )}
                  >
                    #{variant.number} {variant.name}
                  </button>
                );
              })}
            </div>
          )}

          {/* Telemetry Performance Bars */}
          <div className="grid grid-cols-2 gap-x-3.5 gap-y-2.5 pt-1">
            {[
              { label: 'Top Speed', value: `${activeCar.topSpeedKmh} km/h`, pct: statTopSpeed },
              {
                label: 'Downforce',
                value: ruleset.hasZXActiveAero
                  ? 'Active Z/X'
                  : ruleset.hasDrsZones
                    ? 'Active DRS'
                    : ruleset.driveLayout === 'FWD'
                      ? 'FWD Cup'
                      : 'Fixed Aero',
                pct: statAero,
              },
              { label: 'Accel', value: activeCar.powertrain.split('+')[0].trim(), pct: statAccel },
              { label: 'Chassis Mass', value: `${activeCar.massKg} kg`, pct: statAgility },
            ].map((stat) => (
              <div key={stat.label}>
                <div className="flex items-center justify-between text-[11px] tabular-nums">
                  <span className="text-[#475569]">{stat.label}</span>
                  <span className="text-[#0f172a] font-mono-tabular font-semibold truncate ml-1">
                    {stat.value}
                  </span>
                </div>
                <div className="mt-1 h-1.5 rounded-sm bg-slate-900/10 overflow-hidden">
                  <div
                    className="h-full rounded-sm bg-[#0284c7] transition-[width] duration-200"
                    style={{ width: `${stat.pct}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Livery Swatches */}
        <div className="pt-2.5 border-t border-slate-900/10 flex flex-wrap items-center justify-between gap-2">
          <span className="text-[11.5px] font-medium text-[#475569] shrink-0">
            Livery · <strong className="text-[#0f172a] font-semibold">{selectedLivery.name}</strong>
          </span>
          <div className="flex flex-wrap items-center justify-end gap-1">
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
                  className="min-w-[32px] min-h-[32px] flex items-center justify-center rounded-md hover:bg-white/60 cursor-pointer"
                >
                  <span
                    className={`w-5 h-5 rounded-full transition-transform border border-slate-900/25 ${
                      active
                        ? 'ring-2 ring-[#0f172a] ring-offset-2 ring-offset-[#e6ebf1] scale-110'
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

      {/* Column 2: Session Format, Rules & Daily Challenge */}
      <div className="lg:col-span-4 gorace-card rounded-xl p-4 flex flex-col justify-between gap-3.5">
        <div className="flex flex-col gap-3.5">
          {onApplyDaily && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                aria-pressed={dailyActive}
                onClick={onApplyDaily}
                className={`flex-1 min-h-[40px] px-3 rounded-lg text-[12px] font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer border ${
                  dailyActive
                    ? 'bg-[#e11d48] border-[#e11d48] text-white'
                    : 'bg-white/75 border-slate-900/12 text-[#0f172a] hover:bg-white'
                }`}
              >
                <Calendar className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">
                  Daily Challenge {dailyDateKey ? `· ${dailyDateKey}` : ''}
                </span>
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
                  aria-label="Copy daily challenge link"
                  className="min-h-[40px] px-3 rounded-lg bg-white/75 hover:bg-white border border-slate-900/12 text-[#0f172a] text-[11.5px] font-medium inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  {copiedDaily ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedDaily ? 'Copied' : 'Share'}</span>
                </button>
              )}
            </div>
          )}

          <SetupField label="Session Mode" cols="grid-cols-3">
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
          </SetupField>

          {raceConfig.mode === 'grandprix' ? (
            <div className="flex flex-col gap-3">
              <SetupField label="Race Distance (Laps)" cols="grid-cols-5">
                {LAP_OPTIONS.map((laps) => (
                  <button
                    key={laps}
                    type="button"
                    aria-pressed={raceConfig.totalLaps === laps}
                    onClick={() => onChangeRaceConfig({ ...raceConfig, totalLaps: laps })}
                    className={segBtnCls(
                      raceConfig.totalLaps === laps,
                      'min-h-[38px] py-1 text-[11.5px] rounded-lg tabular-nums'
                    )}
                  >
                    {laps}
                  </button>
                ))}
              </SetupField>

              <SetupField label="Rival Pace" cols="grid-cols-3">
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
              </SetupField>

              <SetupField label="Qualifying Format" cols="grid-cols-2">
                {([false, true] as const).map((enabled) => {
                  const active = Boolean(raceConfig.qualifyingEnabled) === enabled;
                  return (
                    <button
                      key={enabled ? 'q-on' : 'q-off'}
                      type="button"
                      aria-pressed={active}
                      onClick={() => onChangeRaceConfig({ ...raceConfig, qualifyingEnabled: enabled })}
                      className={segBtnCls(active)}
                    >
                      {enabled ? '3-Lap Grid' : 'Direct Grid'}
                    </button>
                  );
                })}
              </SetupField>

              <SetupField label="Championship" cols="grid-cols-4">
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
                      className={segBtnCls(active)}
                    >
                      {rds ? `${rds} Rds` : 'Single'}
                    </button>
                  );
                })}
              </SetupField>
            </div>
          ) : (
            <div className="rounded-xl bg-slate-900/[0.06] border border-slate-900/10 p-3.5 text-[12px] text-[#334155] leading-relaxed">
              {raceConfig.mode === 'timetrial'
                ? 'Solo hotlap session with ghost lap delta comparison, clean sector timing, and persistent personal best leaderboard tracking.'
                : 'Open track test session with full pit lane service access, live telemetry, and unrestricted lap count.'}
            </div>
          )}
        </div>

        <div className="pt-2.5 border-t border-slate-900/10 flex items-center justify-between text-[11.5px] text-[#475569] tabular-nums">
          <span>Active Ruleset</span>
          <strong className="font-mono-tabular text-[#0f172a]">
            {ruleset.driveLayout} · {ruleset.hasHybridErs ? 'Hybrid ERS' : ruleset.hasKersOnly ? 'KERS' : 'Pure ICE'}
          </strong>
        </div>
      </div>

      {/* Column 3: Weather Conditions, Time of Day, Compound & Camera */}
      <div className="lg:col-span-3 gorace-card rounded-xl p-4 flex flex-col justify-between gap-3.5">
        <SetupField label="Weather Conditions" cols="grid-cols-4 lg:grid-cols-3">
          {WEATHER_OPTIONS_ORDERED.map((w) => (
            <button
              key={w.id}
              type="button"
              title={w.label}
              aria-pressed={raceConfig.weather === w.id}
              onClick={() => onChangeRaceConfig({ ...raceConfig, weather: w.id })}
              className={segBtnCls(
                raceConfig.weather === w.id,
                'min-h-[36px] px-1.5 py-1 text-[11px] rounded-lg whitespace-nowrap'
              )}
            >
              {w.shortLabel}
            </button>
          ))}
        </SetupField>

        <SetupField label="Time of Day">
          <select
            aria-label="Time of Day Preset"
            value={raceConfig.timePreset ?? 'Auto'}
            onChange={(e) =>
              onChangeRaceConfig({
                ...raceConfig,
                timePreset: e.target.value as TimePreset,
              })
            }
            className="w-full min-h-[42px] px-3 rounded-xl bg-white/80 border border-slate-900/12 text-[12px] font-medium text-[#0f172a] cursor-pointer"
          >
            {TIME_PRESETS_ORDERED.map((tp) => (
              <option key={tp} value={tp} className="bg-white text-[#0f172a]">
                {formatTimePresetLabel(tp)}
              </option>
            ))}
          </select>
        </SetupField>

        <SetupField label="Starting Compound" cols="grid-cols-3">
          {TIRE_OPTIONS.map((comp) => (
            <button
              key={comp}
              type="button"
              aria-pressed={raceConfig.tireCompound === comp}
              onClick={() => onChangeRaceConfig({ ...raceConfig, tireCompound: comp })}
              title={
                comp === 'Soft'
                  ? 'Highest grip, wears fast, loses the most in the wet'
                  : comp === 'Medium'
                    ? 'Balanced grip and life'
                    : 'Lowest peak grip, lasts longest, steadier in the wet'
              }
              className={segBtnCls(
                raceConfig.tireCompound === comp,
                'min-h-[38px] py-1 text-[11.5px] rounded-lg flex items-center justify-center gap-1.5'
              )}
            >
              <span
                className="w-2.5 h-2.5 rounded-full border border-slate-900/35 shrink-0"
                style={{
                  backgroundColor:
                    comp === 'Soft' ? '#ef4444' : comp === 'Medium' ? '#eab308' : '#f8fafc',
                }}
              />
              <span>{comp}</span>
            </button>
          ))}
        </SetupField>

        <SetupField label="Cockpit &amp; Chase Camera" cols="grid-cols-2 sm:grid-cols-4 lg:grid-cols-2">
          {CAMERA_OPTIONS.map((mode) => (
            <button
              key={mode}
              type="button"
              aria-pressed={cameraMode === mode}
              onClick={() => onChangeCamera(mode)}
              className={segBtnCls(cameraMode === mode)}
            >
              {mode}
            </button>
          ))}
        </SetupField>
      </div>
    </div>
  );
};
