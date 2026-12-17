import React, { useMemo } from 'react';
import { MapPin, Trophy } from 'lucide-react';
import { getCircuitSvgOutline } from '../data/fallbackOutlines';
import { resolveWeatherProfile } from '../domain/weather';
import { formatLapTime } from '../persistence/lapStore';
import { CircuitMeta, TrackData, WeatherMode } from '../types/racing';

interface RaceBriefPanelProps {
  selectedCircuit: CircuitMeta;
  loadedTrack: TrackData | null;
  personalBestMs: number | null;
  weather?: WeatherMode;
  onSwitchCircuit?: () => void;
}

export const RaceBriefPanel: React.FC<RaceBriefPanelProps> = ({
  selectedCircuit,
  loadedTrack,
  personalBestMs,
  weather = 'Dry',
  onSwitchCircuit,
}) => {
  const elevationDisplayM =
    loadedTrack && loadedTrack.circuit.id === selectedCircuit.id
      ? Math.max(selectedCircuit.elevationDeltaM, loadedTrack.elevationDeltaM)
      : selectedCircuit.elevationDeltaM;
  const wp = resolveWeatherProfile(weather);

  const outline = useMemo(
    () => getCircuitSvgOutline(selectedCircuit.id, undefined, selectedCircuit),
    [selectedCircuit]
  );

  return (
    <div className="gorace-card rounded-xl p-3.5 sm:p-4 shrink-0">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3.5 min-w-0">
          <div className="hidden sm:flex w-14 h-14 rounded-xl bg-slate-900/[0.06] border border-slate-900/10 items-center justify-center p-1.5 shrink-0">
            <svg viewBox="0 0 100 100" className="w-full h-full overflow-visible" aria-hidden="true">
              <path
                d={outline.pathD}
                fill="none"
                stroke="#0f172a"
                strokeWidth="3.2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <circle cx={outline.startX} cy={outline.startY} r="4.2" fill="#e11d48" />
            </svg>
          </div>

          <div className="min-w-0">
            <div className="text-[10.5px] font-semibold tracking-[0.14em] uppercase text-[#475569] truncate">
              {selectedCircuit.gpName}
            </div>
            <h2 className="mt-0.5 font-display text-[19px] sm:text-[22px] font-semibold tracking-[-0.02em] leading-tight text-[#0f172a] truncate">
              {selectedCircuit.name}
            </h2>
            <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11.5px] text-[#334155] tabular-nums">
              <span>
                {selectedCircuit.country} ({selectedCircuit.city})
              </span>
              <span className="text-[#94a3b8]">·</span>
              <span className="font-mono-tabular font-medium">{selectedCircuit.lengthKm.toFixed(3)} km</span>
              <span className="text-[#94a3b8]">·</span>
              <span>{selectedCircuit.direction}</span>
              <span className="text-[#94a3b8]">·</span>
              <span className="font-mono-tabular font-medium">↕ {elevationDisplayM} m</span>
              <span className="text-[#94a3b8]">·</span>
              <span>
                {selectedCircuit.isCustom
                  ? 'Procedural Multi-Level'
                  : `Seasons ${selectedCircuit.seasonsLabel}`}
              </span>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 shrink-0">
          <div className="text-left sm:text-right text-[11.5px] tabular-nums">
            <div className="text-[#475569]">
              {wp.label} · Grip{' '}
              <strong className="text-[#0f172a] font-mono-tabular">
                {Math.round(wp.gripMultiplier * 100)}%
              </strong>
              {wp.isWet ? ` · ${Math.round(wp.wetness * 100)}% wet` : ` · ${wp.ambientTempC}°C`}
            </div>
            <div className="mt-0.5 inline-flex items-center gap-1.5 font-mono-tabular font-semibold text-[#0f172a]">
              <Trophy className="w-3.5 h-3.5 text-[#d97706]" />
              <span>
                {personalBestMs !== null ? `PB ${formatLapTime(personalBestMs)}` : 'No lap set'}
              </span>
            </div>
          </div>

          {onSwitchCircuit && (
            <button
              type="button"
              onClick={onSwitchCircuit}
              className="min-h-[40px] px-3.5 rounded-lg bg-white/80 hover:bg-white border border-slate-900/12 text-[#0f172a] text-[12px] font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer shrink-0 shadow-xs"
            >
              <MapPin className="w-3.5 h-3.5 text-[#0284c7]" />
              <span>Browse Circuits</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
