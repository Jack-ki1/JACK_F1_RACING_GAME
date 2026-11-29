import React, { useMemo, useRef, useState } from 'react';
import { ChevronDown, Home, Play, SlidersHorizontal } from 'lucide-react';
import { CAR_ERAS, getCarEraSpec, getCarVariantSpec } from '../data/cars';
import { CIRCUITS, LIVERIES, SEASONS_LIST } from '../data/circuits';
import { getCircuitSvgOutline } from '../data/fallbackOutlines';
import { formatLapTime, loadLapRecord } from '../services/lapStorage';
import {
  AiDifficulty,
  CameraMode,
  CircuitMeta,
  GameMode,
  GameSettings,
  LiveryOption,
  RaceConfig,
  SteeringSensitivity,
  TimePreset,
  TireCompound,
  TrackData,
  WeatherMode,
} from '../types/racing';
import { EraShowroomSection } from './EraShowroomSection';
import { TuneAiSection } from './TuneAiSection';

interface MenuOverlayProps {
  selectedCircuit: CircuitMeta;
  loadedTrack: TrackData | null;
  steeringSensitivity: SteeringSensitivity;
  timePreset: TimePreset;
  cameraMode: CameraMode;
  selectedLivery: LiveryOption;
  raceConfig: RaceConfig;
  settings: GameSettings;
  driverSkillScore: number;
  analysisVersion: number;
  tvMode: boolean;
  onSelectCircuit: (circuit: CircuitMeta) => void;
  onStartRace: () => void;
  onOpenHome: () => void;
  onChangeRaceConfig: (cfg: RaceConfig) => void;
  onUpdateSettings: (next: GameSettings) => void;
  onChangeSteering: (s: SteeringSensitivity) => void;
  onChangeTime: (t: TimePreset) => void;
  onChangeCamera: (c: CameraMode) => void;
  onChangeLivery: (l: LiveryOption) => void;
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

const CIRCUIT_OUTLINES = new Map(
  CIRCUITS.map((c) => [c.id, getCircuitSvgOutline(c.id, undefined, c)])
);

const CircuitGridCard = React.memo<{
  circuit: CircuitMeta;
  isSelected: boolean;
  onSelect: (circuit: CircuitMeta) => void;
}>(({ circuit, isSelected, onSelect }) => {
  const outline = CIRCUIT_OUTLINES.get(circuit.id) ?? getCircuitSvgOutline(circuit.id, undefined, circuit);
  return (
    <button
      type="button"
      onClick={() => onSelect(circuit)}
      className={`group text-left rounded-[16px] p-3.5 transition-all cursor-pointer flex flex-col justify-between min-h-[186px] focus-visible:ring-2 focus-visible:ring-[#1a1d20] ${
        isSelected
          ? 'bg-white/90 border-[1.5px] border-[#1a1d20] shadow-sm'
          : 'bg-black/[0.055] hover:bg-white/55 border border-transparent'
      }`}
    >
      <div className="w-full h-[96px] flex items-center justify-center">
        <svg viewBox="0 0 100 100" className="w-[90px] h-[90px] overflow-visible" aria-hidden="true">
          <path
            d={outline.pathD}
            fill="none"
            stroke="#2d3238"
            strokeWidth="2.4"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <circle cx={outline.startX} cy={outline.startY} r="3.4" fill="#ef4444" />
        </svg>
      </div>

      <div className="mt-2">
        <div className="text-[13.5px] font-semibold text-[#1a1d20] leading-snug truncate">
          {circuit.name}
        </div>
        <div className="text-[11.5px] text-[#555c63] leading-snug truncate tabular-nums">
          {circuit.country} · {circuit.lengthKm.toFixed(3)} km
        </div>
        <div className="text-[11px] text-[#6b727a] leading-snug truncate mt-0.5">
          {circuit.seasonsLabel}
        </div>
      </div>
    </button>
  );
});

export const MenuOverlay: React.FC<MenuOverlayProps> = ({
  selectedCircuit,
  loadedTrack,
  steeringSensitivity,
  timePreset,
  cameraMode,
  selectedLivery,
  raceConfig,
  settings,
  driverSkillScore,
  analysisVersion,
  tvMode,
  onSelectCircuit,
  onStartRace,
  onOpenHome,
  onChangeRaceConfig,
  onUpdateSettings,
  onChangeSteering,
  onChangeTime,
  onChangeCamera,
  onChangeLivery,
}) => {
  const [seasonFilter, setSeasonFilter] = useState<number | 'All' | 'Custom'>('All');
  const eraSectionRef = useRef<HTMLDivElement | null>(null);
  const tuneAiSectionRef = useRef<HTMLDivElement | null>(null);
  const activeCar = getCarEraSpec(raceConfig.carEra);
  const activeVariant = getCarVariantSpec(raceConfig.carEra, raceConfig.carVariantId);

  const filteredCircuits = useMemo(() => {
    if (seasonFilter === 'All') return CIRCUITS;
    if (seasonFilter === 'Custom') return CIRCUITS.filter((c) => c.isCustom);
    return CIRCUITS.filter((c) => c.seasons.includes(seasonFilter));
  }, [seasonFilter]);

  const personalBestMs = useMemo(() => {
    return loadLapRecord(selectedCircuit.id).bestLapMs;
  }, [selectedCircuit.id]);

  const elevationDisplayM =
    loadedTrack && loadedTrack.circuit.id === selectedCircuit.id
      ? Math.max(selectedCircuit.elevationDeltaM, loadedTrack.elevationDeltaM)
      : selectedCircuit.elevationDeltaM;

  const startLabel =
    raceConfig.mode === 'grandprix'
      ? 'Drive — Start Grand Prix'
      : raceConfig.mode === 'qualifying'
        ? 'Drive — Start Qualifying'
        : 'Drive';

  return (
    <div
      className={`fixed inset-0 z-20 overflow-y-auto gorace-scroll pointer-events-auto ${
        tvMode ? 'p-8 md:p-12' : 'p-3 sm:p-4 md:p-7'
      }`}
    >
      <div className="w-full max-w-[1560px] mx-auto flex flex-col gap-5 sm:gap-6 pb-[max(28px,env(safe-area-inset-bottom))]">
        {/* Top Two Sections: Left Controls Card + Right 2024-2026 & Custom Circuit Catalog */}
        <div className="w-full lg:h-[min(810px,calc(100dvh_-_56px))] flex flex-col lg:flex-row gap-5">
          {/* Section 1: Left Control & Circuit Detail Card (No Settings/Docs Icons, Drive Moved to Bottom) */}
          <aside className="gorace-glass rounded-[22px] p-6 md:p-7 w-full lg:w-[390px] xl:w-[416px] shrink-0 flex flex-col justify-between overflow-y-auto gorace-scroll">
            <div>
              {/* Brand Title */}
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h1 className="text-[42px] font-light tracking-[-0.03em] leading-none text-[#1a1d20]">
                    jack race
                  </h1>
                  <p className="mt-2 text-[12.5px] leading-[1.4] text-[#4c5258]">
                    2024–2026 Grand Prix & Custom circuits. Pick a track, inspect your chassis below, then drive.
                  </p>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={onOpenHome}
                    title="Home Showcase"
                    aria-label="Return to Home Showcase"
                    className="p-2 rounded-full bg-black/[0.06] hover:bg-black/[0.12] text-[#1a1d20] transition-colors cursor-pointer"
                  >
                    <Home className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Selected Circuit Details */}
              <div className="mt-5">
                <div className="text-[11px] font-medium tracking-[0.12em] uppercase text-[#5b6269]">
                  {selectedCircuit.gpName}
                </div>
                <h2 className="mt-0.5 text-[30px] font-light tracking-[-0.02em] leading-[1.15] text-[#1a1d20]">
                  {selectedCircuit.name}
                </h2>

                <div className="mt-2.5 flex flex-wrap gap-1.5">
                  <span className="px-2.5 py-0.5 rounded-full bg-black/[0.06] text-[11.5px] text-[#3c4147] whitespace-nowrap">
                    {selectedCircuit.country} · {selectedCircuit.city}
                  </span>
                  <span className="px-2.5 py-0.5 rounded-full bg-black/[0.06] text-[11.5px] text-[#3c4147] whitespace-nowrap tabular-nums">
                    {selectedCircuit.lengthKm.toFixed(3)} km
                  </span>
                  <span className="px-2.5 py-0.5 rounded-full bg-black/[0.06] text-[11.5px] text-[#3c4147] whitespace-nowrap">
                    {selectedCircuit.direction}
                  </span>
                  <span className="px-2.5 py-0.5 rounded-full bg-black/[0.06] text-[11.5px] text-[#3c4147] whitespace-nowrap">
                    {selectedCircuit.isCustom
                      ? 'Custom Multi-Level Circuit'
                      : `${selectedCircuit.seasons.length} ${
                          selectedCircuit.seasons.length === 1 ? 'season' : 'seasons'
                        }: ${selectedCircuit.seasonsLabel}`}
                  </span>
                  <span className="px-2.5 py-0.5 rounded-full bg-black/[0.06] text-[11.5px] text-[#3c4147] whitespace-nowrap tabular-nums">
                    ↕ {elevationDisplayM} m
                  </span>
                </div>

                {selectedCircuit.criticReport && (
                  <div className="mt-2.5 text-[11px] font-medium text-[#2c3136] bg-black/[0.06] rounded-xl px-2.5 py-1.5 tabular-nums">
                    FIA AI Critic: {selectedCircuit.criticReport.overallScore}/100 ·{' '}
                    {selectedCircuit.criticReport.brakingZones} Braking Zones ·{' '}
                    {selectedCircuit.criticReport.overtakeStraights} DRS Straights
                    {selectedCircuit.criticReport.hasOverpass ? ' · 3D Overpass' : ''}
                  </div>
                )}

                <div className="mt-3 text-[12px] text-[#5b6269] font-mono-tabular">
                  {personalBestMs !== null ? `Personal Best: ${formatLapTime(personalBestMs)}` : 'No lap set yet'}
                </div>
              </div>
            </div>

            {/* Session & Car Controls */}
            <div className="mt-5 space-y-2">
              {/* Car Era */}
              <div>
                <div className="flex items-center gap-3">
                  <span className="w-[62px] shrink-0 text-[12px] text-[#555b62]">Car Era</span>
                  <div className="flex-1 grid grid-cols-5 p-1 rounded-[12px] bg-black/[0.07]">
                    {CAR_ERAS.map((car) => (
                      <button
                        key={car.id}
                        type="button"
                        onClick={() =>
                          onChangeRaceConfig({
                            ...raceConfig,
                            carEra: car.id,
                            carVariantId: car.variants[0].id,
                          })
                        }
                        className={`py-1 text-[11.5px] rounded-[9px] transition-all cursor-pointer tabular-nums ${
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
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      eraSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
                    }
                    className="inline-flex items-center gap-0.5 text-[#1a1d20] font-medium hover:underline shrink-0 cursor-pointer"
                  >
                    <span>3D Explorer</span>
                    <ChevronDown className="w-3 h-3" />
                  </button>
                </div>
              </div>

              {/* Session Mode */}
              <div className="flex items-center gap-3">
                <span className="w-[62px] shrink-0 text-[12px] text-[#555b62]">Mode</span>
                <div className="flex-1 grid grid-cols-3 p-1 rounded-[12px] bg-black/[0.07]">
                  {MODE_OPTIONS.map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => onChangeRaceConfig({ ...raceConfig, mode: m.id })}
                      className={`py-1.5 text-[11.5px] rounded-[9px] transition-all cursor-pointer whitespace-nowrap ${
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

              {/* Grand Prix Laps & AI */}
              {raceConfig.mode === 'grandprix' && (
                <>
                  <div className="flex items-center gap-3">
                    <span className="w-[62px] shrink-0 text-[12px] text-[#555b62]">Laps</span>
                    <div className="flex-1 grid grid-cols-4 p-1 rounded-[12px] bg-black/[0.07]">
                      {LAP_OPTIONS.map((laps) => (
                        <button
                          key={laps}
                          type="button"
                          onClick={() => onChangeRaceConfig({ ...raceConfig, totalLaps: laps })}
                          className={`py-1 text-[11.5px] rounded-[9px] transition-all cursor-pointer tabular-nums ${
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
                          onClick={() => onChangeRaceConfig({ ...raceConfig, difficulty: diff })}
                          className={`py-1 text-[11.5px] rounded-[9px] transition-all cursor-pointer whitespace-nowrap ${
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

              {/* Weather & Tire Compound */}
              <div className="flex items-center gap-3">
                <span className="w-[62px] shrink-0 text-[12px] text-[#555b62]">Weather</span>
                <div className="flex-1 grid grid-cols-3 p-1 rounded-[12px] bg-black/[0.07]">
                  {WEATHER_OPTIONS.map((w) => (
                    <button
                      key={w}
                      type="button"
                      onClick={() => onChangeRaceConfig({ ...raceConfig, weather: w })}
                      className={`py-1 text-[11.5px] rounded-[9px] transition-all cursor-pointer ${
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
                      onClick={() => onChangeRaceConfig({ ...raceConfig, tireCompound: comp })}
                      className={`py-1 text-[11.5px] rounded-[9px] transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
                        raceConfig.tireCompound === comp
                          ? 'bg-white/95 text-[#1a1d20] font-medium shadow-xs'
                          : 'text-[#4c5258] hover:text-[#1a1d20]'
                      }`}
                    >
                      <span
                        className="w-2 h-2 rounded-full"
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

              {/* Steering */}
              <div className="flex items-center gap-3">
                <span className="w-[62px] shrink-0 text-[12px] text-[#555b62]">Steering</span>
                <div className="flex-1 grid grid-cols-5 p-1 rounded-[12px] bg-black/[0.07]">
                  {STEERING_OPTIONS.map((val) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => onChangeSteering(val)}
                      className={`py-1 text-[11.5px] rounded-[9px] transition-all cursor-pointer tabular-nums ${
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

              {/* Time */}
              <div className="flex items-center gap-3">
                <span className="w-[62px] shrink-0 text-[12px] text-[#555b62]">Time</span>
                <div className="flex-1 grid grid-cols-5 p-1 rounded-[12px] bg-black/[0.07]">
                  {TIME_OPTIONS.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => onChangeTime(preset)}
                      className={`py-1 text-[11px] rounded-[9px] transition-all cursor-pointer whitespace-nowrap ${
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

              {/* Camera */}
              <div className="flex items-center gap-3">
                <span className="w-[62px] shrink-0 text-[12px] text-[#555b62]">Camera</span>
                <div className="flex-1 flex items-center gap-1 p-1 rounded-[12px] bg-black/[0.07] overflow-x-auto no-scrollbar">
                  {CAMERA_OPTIONS.map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => onChangeCamera(mode)}
                      className={`px-2 py-1 text-[11px] rounded-[8px] transition-all cursor-pointer whitespace-nowrap shrink-0 ${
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

              {/* Livery Swatches */}
              <div className="flex items-center gap-3 pt-1">
                <span className="w-[62px] shrink-0 text-[12px] text-[#555b62]">Livery</span>
                <div className="flex-1 flex items-center justify-between gap-1.5">
                  {LIVERIES.map((liv) => {
                    const active = selectedLivery.id === liv.id;
                    return (
                      <button
                        key={liv.id}
                        type="button"
                        title={liv.name}
                        aria-label={liv.name}
                        onClick={() => onChangeLivery(liv)}
                        className={`w-6 h-6 rounded-full transition-transform cursor-pointer border border-black/15 ${
                          active
                            ? 'ring-2 ring-[#1a1d20] ring-offset-2 ring-offset-[#e5e8ea] scale-105'
                            : 'hover:scale-110'
                        }`}
                        style={{ backgroundColor: liv.primary }}
                      />
                    );
                  })}
                </div>
              </div>
            </div>
          </aside>

          {/* Right Circuit Catalog Grid Card */}
          <section className="gorace-glass rounded-[22px] p-5 md:p-6 flex-1 min-w-0 flex flex-col overflow-hidden">
            <div className="flex items-center justify-between gap-4 pb-4 shrink-0">
              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar py-0.5 pr-2">
                <button
                  type="button"
                  onClick={() => setSeasonFilter('All')}
                  className={`px-3.5 py-1.5 rounded-full text-[12px] font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    seasonFilter === 'All'
                      ? 'bg-[#1a1d20] text-white'
                      : 'bg-black/[0.06] text-[#3d4349] hover:bg-black/[0.11]'
                  }`}
                >
                  All
                </button>
                {SEASONS_LIST.map((year) => (
                  <button
                    key={year}
                    type="button"
                    onClick={() => setSeasonFilter(year)}
                    className={`px-3 py-1.5 rounded-full text-[12px] font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer tabular-nums ${
                      seasonFilter === year
                        ? 'bg-[#1a1d20] text-white'
                        : 'bg-black/[0.06] text-[#3d4349] hover:bg-black/[0.11]'
                    }`}
                  >
                    {year}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => setSeasonFilter('Custom')}
                  className={`px-3 py-1.5 rounded-full text-[12px] font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    seasonFilter === 'Custom'
                      ? 'bg-[#1a1d20] text-white'
                      : 'bg-black/[0.06] text-[#3d4349] hover:bg-black/[0.11]'
                  }`}
                >
                  Custom
                </button>
                <button
                  type="button"
                  onClick={() =>
                    tuneAiSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
                  }
                  className="px-3 py-1.5 rounded-full text-[12px] font-medium bg-[#1a1d20] hover:bg-black text-white inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
                >
                  <SlidersHorizontal className="w-3.5 h-3.5" />
                  <span>Tune AI</span>
                </button>
              </div>

              <div className="text-[12.5px] text-[#5b6269] whitespace-nowrap shrink-0 tabular-nums">
                {filteredCircuits.length} circuits · 2024–2026 & Custom
              </div>
            </div>

            <div className="flex-1 max-h-[420px] lg:max-h-none overflow-y-auto gorace-scroll pr-1 sm:pr-2 grid grid-cols-2 md:grid-cols-3 xl:grid-cols-4 gap-3 sm:gap-3.5 content-start">
              {filteredCircuits.map((circuit) => (
                <CircuitGridCard
                  key={circuit.id}
                  circuit={circuit}
                  isSelected={circuit.id === selectedCircuit.id}
                  onSelect={onSelectCircuit}
                />
              ))}
            </div>

            <footer className="pt-3.5 mt-1 text-[11px] leading-[1.45] text-[#5b6269] shrink-0">
              Track geometry:{' '}
              <a
                href="https://github.com/bacinger/f1-circuits"
                target="_blank"
                rel="noreferrer"
                className="underline hover:text-[#1a1d20]"
              >
                bacinger/f1-circuits
              </a>{' '}
              (MIT) and ©{' '}
              <a
                href="https://www.openstreetmap.org/copyright"
                target="_blank"
                rel="noreferrer"
                className="underline hover:text-[#1a1d20]"
              >
                OpenStreetMap
              </a>{' '}
              contributors. Elevation: Copernicus DEM GLO-90 via{' '}
              <a
                href="https://open-meteo.com/"
                target="_blank"
                rel="noreferrer"
                className="underline hover:text-[#1a1d20]"
              >
                Open-Meteo
              </a>{' '}
              (CC BY 4.0). Independent open-wheel simulator — not affiliated with any championship or constructor.
            </footer>
          </section>
        </div>

        {/* Row 2: Left Tune AI Panel (Compact Width) + Right 3D Engineering Explorer (Wide Space, Equal Height) */}
        <div className="w-full lg:h-[clamp(720px,calc(100dvh_-_56px),810px)] flex flex-col lg:flex-row lg:items-stretch gap-5">
          <div
            ref={tuneAiSectionRef}
            className="w-full lg:w-[390px] xl:w-[416px] shrink-0 flex"
          >
            <TuneAiSection
              circuit={selectedCircuit}
              loadedTrack={loadedTrack}
              raceConfig={raceConfig}
              settings={settings}
              driverSkillScore={driverSkillScore}
              analysisVersion={analysisVersion}
              onUpdateSettings={onUpdateSettings}
              onChangeRaceConfig={onChangeRaceConfig}
            />
          </div>

          <div
            ref={eraSectionRef}
            className="flex-1 min-w-0 flex"
          >
            <EraShowroomSection
              selectedEra={raceConfig.carEra}
              selectedVariantId={raceConfig.carVariantId}
              selectedLivery={selectedLivery}
              onSelectEraAndCar={(carEra, variant, livery) => {
                onChangeRaceConfig({
                  ...raceConfig,
                  carEra,
                  carVariantId: variant.id,
                });
                onChangeLivery(livery);
              }}
            />
          </div>
        </div>

        {/* Bottom Primary Drive Launch Bar (Positioned at the Very Bottom of Everything) */}
        <div className="gorace-glass rounded-[22px] p-5 md:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <div className="text-[11px] font-semibold tracking-[0.14em] uppercase text-[#5b6269]">
              Ready on the Grid
            </div>
            <div className="mt-1 text-[16px] font-medium text-[#1a1d20]">
              {selectedCircuit.name} · {activeCar.code} {activeVariant.name} #{activeVariant.number}
            </div>
            <div className="text-[12.5px] text-[#4c5258] tabular-nums">
              {raceConfig.mode === 'grandprix'
                ? `${raceConfig.totalLaps} Laps Grand Prix · ${raceConfig.difficulty} Rivals`
                : raceConfig.mode === 'qualifying'
                  ? 'Qualifying Flying Shootout'
                  : 'Time Trial · Ghost Enabled'}{' '}
              · {raceConfig.weather} · {raceConfig.tireCompound} Tyres
            </div>
          </div>

          <button
            type="button"
            onClick={onStartRace}
            className="bg-[#dc2626] hover:bg-[#b91c1c] active:scale-[0.98] text-white rounded-full px-8 py-3.5 text-[15px] font-semibold inline-flex items-center justify-center gap-2.5 transition-all cursor-pointer shadow-lg whitespace-nowrap shrink-0 focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-[#dc2626]"
          >
            <Play className="w-4 h-4 fill-current" />
            <span>{startLabel}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
