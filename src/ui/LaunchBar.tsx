import React from 'react';
import { Play } from 'lucide-react';
import { getCarEraSpec, getCarVariantSpec } from '../data/cars';
import { getEraRuleset } from '../domain/rulesets';
import { CircuitMeta, RaceConfig } from '../types/racing';

interface LaunchBarProps {
  selectedCircuit: CircuitMeta;
  raceConfig: RaceConfig;
  trackLoading: boolean;
  trackUnavailable: boolean;
  onStartRace: () => void;
}

export const LaunchBar: React.FC<LaunchBarProps> = ({
  selectedCircuit,
  raceConfig,
  trackLoading,
  trackUnavailable,
  onStartRace,
}) => {
  const activeCar = getCarEraSpec(raceConfig.carEra);
  const activeVariant = getCarVariantSpec(raceConfig.carEra, raceConfig.carVariantId);
  const ruleset = getEraRuleset(raceConfig.carEra);

  const startLabel =
    trackLoading
      ? 'Preparing Track…'
      : trackUnavailable
        ? 'Circuit Unavailable'
        : raceConfig.mode === 'grandprix'
          ? 'Drive — Start Grand Prix'
          : raceConfig.mode === 'qualifying'
            ? 'Drive — Start Qualifying'
            : 'Drive — Start Time Trial';

  return (
    <div className="gorace-glass rounded-[22px] p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3.5 shrink-0">
      <div className="min-w-0">
        <div className="text-[11px] font-semibold tracking-[0.14em] uppercase text-[#5b6269]">
          Pre-Grid Summary
        </div>
        <div className="mt-0.5 text-[15.5px] font-medium text-[#1a1d20] truncate">
          {selectedCircuit.name} · {activeCar.code} {activeVariant.name} #{activeVariant.number}
          {ruleset.isGameFiction ? ' · Game Spec' : ''}
        </div>
        <div className="text-[12px] text-[#4c5258] tabular-nums">
          {raceConfig.mode === 'grandprix'
            ? `${raceConfig.totalLaps} Laps Grand Prix · ${raceConfig.difficulty} Rivals`
            : raceConfig.mode === 'qualifying'
              ? 'Qualifying Flying Shootout'
              : 'Time Trial · Ghost Enabled'}{' '}
          · {raceConfig.weather} · {raceConfig.tireCompound} Tires
        </div>
      </div>

      <button
        type="button"
        disabled={trackLoading || trackUnavailable}
        onClick={onStartRace}
        className={`min-h-[46px] rounded-full px-7 py-3 text-[15px] font-semibold inline-flex items-center justify-center gap-2.5 transition-all whitespace-nowrap shrink-0 shadow-lg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#dc2626] ${
          trackLoading || trackUnavailable
            ? 'bg-slate-400 text-white cursor-not-allowed'
            : 'bg-[#dc2626] hover:bg-[#b91c1c] active:scale-[0.98] text-white cursor-pointer'
        }`}
      >
        <Play className="w-4 h-4 fill-current" />
        <span>{startLabel}</span>
      </button>
    </div>
  );
};
