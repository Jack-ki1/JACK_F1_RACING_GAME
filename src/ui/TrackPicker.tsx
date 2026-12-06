import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Cpu,
  HardDrive,
  RefreshCw,
  Shuffle,
  SlidersHorizontal,
} from 'lucide-react';
import { CIRCUITS, SEASONS_LIST } from '../data/circuits';
import { getCircuitSvgOutline } from '../data/fallbackOutlines';
import { generateAiCircuit } from '../engine/ai/proceduralCircuitGen';
import {
  CircuitMeta,
  CustomTrackTheme,
  TrackData,
  TrackSourceStatus,
} from '../types/racing';

interface TrackPickerProps {
  selectedCircuit: CircuitMeta;
  loadedTrack: TrackData | null;
  trackLoading: boolean;
  trackError: string | null;
  onSelectCircuit: (circuit: CircuitMeta) => void;
  onRetryTrack: () => void;
  onOpenTuneAi: () => void;
}

const CIRCUIT_OUTLINES = new Map(
  CIRCUITS.map((c) => [c.id, getCircuitSvgOutline(c.id, undefined, c)])
);

function getStatusBadge(status: TrackSourceStatus | undefined, loading: boolean) {
  if (loading) {
    return {
      icon: RefreshCw,
      label: 'Loading track geometry…',
      cls: 'text-sky-900 bg-sky-100 border-sky-300',
      spin: true,
    };
  }
  switch (status) {
    case 'ready':
      return {
        icon: CheckCircle2,
        label: 'Live Geometry Ready',
        cls: 'text-emerald-900 bg-emerald-100 border-emerald-300',
        spin: false,
      };
    case 'cached':
      return {
        icon: HardDrive,
        label: 'Offline Cached Outline',
        cls: 'text-slate-800 bg-slate-200/80 border-slate-300',
        spin: false,
      };
    case 'procedural':
      return {
        icon: Cpu,
        label: 'Procedural / Embedded',
        cls: 'text-indigo-900 bg-indigo-100 border-indigo-300',
        spin: false,
      };
    case 'unavailable':
      return {
        icon: AlertTriangle,
        label: 'Track Unavailable',
        cls: 'text-red-900 bg-red-100 border-red-300',
        spin: false,
      };
    default:
      return {
        icon: HardDrive,
        label: 'Preparing…',
        cls: 'text-slate-800 bg-slate-100 border-slate-300',
        spin: false,
      };
  }
}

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
      aria-pressed={isSelected}
      className={`group text-left rounded-[16px] p-3 sm:p-3.5 transition-all cursor-pointer flex flex-col justify-between min-h-[154px] sm:min-h-[178px] focus-visible:outline-2 focus-visible:outline-[#1a1d20] ${
        isSelected
          ? 'bg-white/95 border-[1.5px] border-[#1a1d20] shadow-sm'
          : 'bg-black/[0.055] hover:bg-white/60 border border-transparent'
      }`}
    >
      <div className="w-full h-[72px] sm:h-[88px] flex items-center justify-center">
        <svg viewBox="0 0 100 100" className="w-[84px] h-[84px] overflow-visible" aria-hidden="true">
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

export const TrackPicker: React.FC<TrackPickerProps> = ({
  selectedCircuit,
  loadedTrack,
  trackLoading,
  trackError,
  onSelectCircuit,
  onRetryTrack,
  onOpenTuneAi,
}) => {
  const [seasonFilter, setSeasonFilter] = useState<number | 'All' | 'Custom'>('All');
  const [customSeedInput, setCustomSeedInput] = useState<string>('2026');
  const [generatedCustomList, setGeneratedCustomList] = useState<CircuitMeta[]>([]);

  const allCircuits = useMemo(
    () => [...CIRCUITS, ...generatedCustomList],
    [generatedCustomList]
  );

  const filteredCircuits = useMemo(() => {
    if (seasonFilter === 'All') return allCircuits;
    if (seasonFilter === 'Custom') return allCircuits.filter((c) => c.isCustom);
    return allCircuits.filter((c) => c.seasons.includes(seasonFilter));
  }, [seasonFilter, allCircuits]);

  const activeStatus: TrackSourceStatus | undefined = trackError
    ? 'unavailable'
    : loadedTrack && loadedTrack.circuit.id === selectedCircuit.id
      ? loadedTrack.sourceStatus
      : undefined;

  const badge = getStatusBadge(activeStatus, trackLoading);
  const BadgeIcon = badge.icon;
  const validation =
    loadedTrack && loadedTrack.circuit.id === selectedCircuit.id ? loadedTrack.validation : undefined;

  const handleGenerateCustom = () => {
    const parsedSeed = Number.parseInt(customSeedInput, 10);
    const seed = Number.isFinite(parsedSeed) && parsedSeed > 0 ? parsedSeed : Date.now() & 0xffffff;
    const themes: CustomTrackTheme[] = ['orbital', 'caldera', 'canyon', 'glacier', 'quantum'];
    const gen = generateAiCircuit(seed, themes[seed % themes.length]);
    setGeneratedCustomList((prev) => {
      const next = [gen, ...prev.filter((c) => c.id !== gen.id)].slice(0, 4);
      return next;
    });
    setSeasonFilter('Custom');
    onSelectCircuit(gen);
  };

  return (
    <section className="gorace-glass rounded-[22px] p-3.5 sm:p-5 md:p-6 flex-1 min-w-0 min-h-0 flex flex-col overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2.5 pb-3 shrink-0">
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar touch-pan-x py-0.5 pr-1">
          <button
            type="button"
            onClick={() => setSeasonFilter('All')}
            aria-pressed={seasonFilter === 'All'}
            className={`min-h-[38px] px-3.5 py-1.5 rounded-full text-[12px] font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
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
              aria-pressed={seasonFilter === year}
              className={`min-h-[38px] px-3 py-1.5 rounded-full text-[12px] font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer tabular-nums ${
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
            aria-pressed={seasonFilter === 'Custom'}
            className={`min-h-[38px] px-3 py-1.5 rounded-full text-[12px] font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              seasonFilter === 'Custom'
                ? 'bg-[#1a1d20] text-white'
                : 'bg-black/[0.06] text-[#3d4349] hover:bg-black/[0.11]'
            }`}
          >
            Custom
          </button>
          <button
            type="button"
            onClick={onOpenTuneAi}
            className="min-h-[38px] px-3 py-1.5 rounded-full text-[12px] font-medium bg-[#1a1d20] hover:bg-black text-white inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span>AI Strategy</span>
          </button>
        </div>

        <div className="flex items-center gap-2 shrink-0 flex-wrap">
          <span
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[11px] font-medium ${badge.cls}`}
          >
            <BadgeIcon className={`w-3.5 h-3.5 ${badge.spin ? 'animate-spin' : ''}`} />
            <span>{badge.label}</span>
          </span>
          {validation && (
            <span className="text-[11px] text-[#555c63] font-mono-tabular">
              {validation.valid ? 'Validated' : `${validation.issues.length} notice(s)`} · minR{' '}
              {validation.minRadiusM}m
            </span>
          )}
          {trackError && (
            <button
              type="button"
              onClick={onRetryTrack}
              className="min-h-[32px] px-2.5 py-1 rounded-lg bg-red-600 hover:bg-red-700 text-white text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
            >
              <RefreshCw className="w-3 h-3" />
              <span>Retry</span>
            </button>
          )}
        </div>
      </div>

      {trackError && (
        <div
          role="alert"
          className="mb-3 rounded-xl bg-red-50 border border-red-200 px-3.5 py-2.5 text-[12px] text-red-900 flex items-center justify-between gap-2 shrink-0"
        >
          <span>{trackError}</span>
          <button
            type="button"
            onClick={onRetryTrack}
            className="px-3 py-1 rounded-lg bg-red-600 text-white font-semibold text-[11.5px] cursor-pointer shrink-0"
          >
            Retry Load
          </button>
        </div>
      )}

      {seasonFilter === 'Custom' && (
        <div className="mb-3 rounded-xl bg-black/[0.045] px-3 py-2 flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="text-[11.5px] text-[#3c4147]">
            Procedural Circuit Seed: generate validated figure-8 or GP loops deterministically.
          </div>
          <div className="flex items-center gap-1.5">
            <input
              type="number"
              aria-label="Procedural circuit seed"
              value={customSeedInput}
              onChange={(e) => setCustomSeedInput(e.target.value)}
              className="w-[88px] px-2.5 py-1 rounded-lg bg-white border border-black/15 text-[12px] font-mono-tabular"
            />
            <button
              type="button"
              onClick={handleGenerateCustom}
              className="min-h-[34px] px-3 py-1 rounded-lg bg-[#1a1d20] hover:bg-black text-white text-[11.5px] font-medium inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Shuffle className="w-3.5 h-3.5" />
              <span>Generate</span>
            </button>
          </div>
        </div>
      )}

      <div className="flex-1 min-h-0 overflow-y-auto gorace-scroll pr-1 sm:pr-2 grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-2.5 sm:gap-3.5 content-start">
        {filteredCircuits.map((circuit) => (
          <CircuitGridCard
            key={circuit.id}
            circuit={circuit}
            isSelected={circuit.id === selectedCircuit.id}
            onSelect={onSelectCircuit}
          />
        ))}
      </div>

      <footer className="pt-3 mt-1 text-[11px] leading-[1.45] text-[#5b6269] shrink-0 flex flex-wrap items-center justify-between gap-2">
        <span>
          Outlines:{' '}
          <a
            href="https://github.com/bacinger/f1-circuits"
            target="_blank"
            rel="noreferrer"
            className="underline hover:text-[#1a1d20]"
          >
            bacinger/f1-circuits
          </a>{' '}
          (MIT) · © OpenStreetMap (ODbL) · Elevation: Copernicus DEM via Open-Meteo (CC BY 4.0).
        </span>
        <span className="font-mono-tabular">{filteredCircuits.length} circuits shown</span>
      </footer>
    </section>
  );
};
