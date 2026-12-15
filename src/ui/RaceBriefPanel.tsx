import React from 'react';
import { Home } from 'lucide-react';
import { resolveWeatherProfile } from '../domain/weather';
import { formatLapTime } from '../persistence/lapStore';
import { CircuitMeta, TrackData, WeatherMode } from '../types/racing';

interface RaceBriefPanelProps {
  selectedCircuit: CircuitMeta;
  loadedTrack: TrackData | null;
  personalBestMs: number | null;
  weather?: WeatherMode;
  onOpenHome: () => void;
}

export const RaceBriefPanel: React.FC<RaceBriefPanelProps> = ({
  selectedCircuit,
  loadedTrack,
  personalBestMs,
  weather = 'Dry',
  onOpenHome,
}) => {
  const elevationDisplayM =
    loadedTrack && loadedTrack.circuit.id === selectedCircuit.id
      ? Math.max(selectedCircuit.elevationDeltaM, loadedTrack.elevationDeltaM)
      : selectedCircuit.elevationDeltaM;
  const wp = resolveWeatherProfile(weather);

  return (
    <div>
      <div className="flex items-center justify-between gap-2">
        <h1 className="text-[18px] font-light tracking-[-0.03em] leading-none text-[#1a1d20]">
          jack race
        </h1>
        <button
          type="button"
          onClick={onOpenHome}
          title="Home Showcase"
          aria-label="Return to Home Showcase"
          className="min-w-[36px] min-h-[36px] rounded-full bg-black/[0.06] hover:bg-black/[0.12] text-[#1a1d20] inline-flex items-center justify-center transition-colors cursor-pointer shrink-0"
        >
          <Home className="w-4 h-4" />
        </button>
      </div>

      <div className="mt-2 pt-2 border-t border-black/10">
        <div className="text-[10px] font-medium tracking-[0.12em] uppercase text-[#5b6269] truncate">
          {selectedCircuit.gpName}
        </div>
        <h2 className="mt-0.5 text-[16px] font-light tracking-[-0.02em] leading-[1.1] text-[#1a1d20] truncate">
          {selectedCircuit.name}
        </h2>

        <div className="mt-1 text-[11.5px] text-[#3c4147] leading-snug tabular-nums">
          <span>
            {selectedCircuit.country} ({selectedCircuit.city})
          </span>
          <span className="mx-1.5 text-[#7a828a]">·</span>
          <span>{selectedCircuit.lengthKm.toFixed(3)} km</span>
          <span className="mx-1.5 text-[#7a828a]">·</span>
          <span>{selectedCircuit.direction}</span>
          <span className="mx-1.5 text-[#7a828a]">·</span>
          <span>↕ {elevationDisplayM} m</span>
          <span className="mx-1.5 text-[#7a828a]">·</span>
          <span>
            {selectedCircuit.isCustom
              ? 'Procedural Multi-Level'
              : `Seasons ${selectedCircuit.seasonsLabel}`}
          </span>
        </div>

        <div className="mt-1.5 text-[11.5px] text-[#4c5258] tabular-nums">
          Forecast: {wp.label} · Track Grip {Math.round(wp.gripMultiplier * 100)}%
          {wp.isWet ? ` · Surface ${Math.round(wp.wetness * 100)}% wet` : ` · ${wp.ambientTempC}°C`}
        </div>

        <div className="mt-1 text-[11.5px] text-[#5b6269] font-mono-tabular">
          {personalBestMs !== null ? `Personal Best: ${formatLapTime(personalBestMs)}` : 'No lap set yet'}
        </div>
      </div>
    </div>
  );
};
