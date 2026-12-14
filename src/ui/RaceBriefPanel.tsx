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
      <div className="flex items-start justify-between gap-2">
        <div>
          <h1 className="text-[38px] font-light tracking-[-0.03em] leading-none text-[#1a1d20]">
            jack race
          </h1>
          <p className="mt-1.5 text-[12px] leading-[1.4] text-[#4c5258]">
            Choose a circuit, car, and session format — or hit Drive immediately.
          </p>
        </div>
        <button
          type="button"
          onClick={onOpenHome}
          title="Home Showcase"
          aria-label="Return to Home Showcase"
          className="min-w-[44px] min-h-[44px] rounded-full bg-black/[0.06] hover:bg-black/[0.12] text-[#1a1d20] inline-flex items-center justify-center transition-colors cursor-pointer shrink-0"
        >
          <Home className="w-4 h-4" />
        </button>
      </div>

      <div className="mt-4 pt-3 border-t border-black/10">
        <div className="text-[11px] font-medium tracking-[0.12em] uppercase text-[#5b6269]">
          {selectedCircuit.gpName}
        </div>
        <h2 className="mt-0.5 text-[27px] font-light tracking-[-0.02em] leading-[1.15] text-[#1a1d20]">
          {selectedCircuit.name}
        </h2>

        {/* Plain inline metadata separated cleanly without static pills */}
        <div className="mt-2 text-[12px] text-[#3c4147] leading-relaxed tabular-nums">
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

        {selectedCircuit.criticReport && (
          <div className="mt-2 text-[11px] font-medium text-[#2c3136] bg-black/[0.05] rounded-xl px-2.5 py-1.5 tabular-nums">
            Circuit Score {selectedCircuit.criticReport.overallScore}/100 ·{' '}
            {selectedCircuit.criticReport.brakingZones} Brake Zones ·{' '}
            {selectedCircuit.criticReport.overtakeStraights} DRS Straights
            {selectedCircuit.criticReport.hasOverpass ? ' · 3D Overpass' : ''}
          </div>
        )}

        <div className="mt-2 text-[12px] text-[#5b6269] font-mono-tabular">
          {personalBestMs !== null ? `Personal Best: ${formatLapTime(personalBestMs)}` : 'No lap set yet'}
        </div>
      </div>
    </div>
  );
};
