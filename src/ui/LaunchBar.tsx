import React from 'react';
import { Play } from 'lucide-react';
import { getCarEraSpec, getCarVariantSpec } from '../data/cars';
import { getEraRuleset } from '../domain/rulesets';
import { CircuitMeta, RaceConfig } from '../types/racing';
import { useDeviceProfile } from './useDeviceProfile';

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
  const device = useDeviceProfile();
  const compactBar = device.isCompactHeight || device.isMobilePhone;
  const activeCar = getCarEraSpec(raceConfig.carEra);
  const activeVariant = getCarVariantSpec(raceConfig.carEra, raceConfig.carVariantId);
  const ruleset = getEraRuleset(raceConfig.carEra);

  const startLabel =
    trackLoading
      ? 'Preparing…'
      : trackUnavailable
        ? 'Unavailable'
        : compactBar
          ? 'Drive'
          : raceConfig.mode === 'grandprix'
            ? 'Drive — Start Grand Prix'
            : raceConfig.mode === 'qualifying'
              ? 'Drive — Start Qualifying'
              : 'Drive — Start Time Trial';

  return (
    <div
      className={`gorace-glass rounded-[18px] sm:rounded-[22px] flex items-center justify-between gap-3 shrink-0 ${
        compactBar ? 'px-3.5 py-2.5' : 'p-4 sm:p-5'
      }`}
    >
      <div className="min-w-0">
        {!compactBar && (
          <div className="text-[11px] font-semibold tracking-[0.14em] uppercase text-[#5b6269]">
            Pre-Grid Summary
          </div>
        )}
        <div className="text-[13.5px] sm:text-[15.5px] font-medium text-[#1a1d20] truncate">
          {selectedCircuit.name} · {activeCar.code} {activeVariant.name} #{activeVariant.number}
          {ruleset.isGameFiction && !compactBar ? ' · Game Spec' : ''}
        </div>
        <div className="text-[11px] sm:text-[12px] text-[#4c5258] tabular-nums truncate">
          {raceConfig.mode === 'grandprix'
            ? `${raceConfig.totalLaps}L GP · ${raceConfig.difficulty}`
            : raceConfig.mode === 'qualifying'
              ? 'Qualifying'
              : 'Time Trial'}{' '}
          · {raceConfig.weather} · {raceConfig.tireCompound}
        </div>
      </div>

      <button
        type="button"
        disabled={trackLoading || trackUnavailable}
        onClick={onStartRace}
        className={`min-h-[44px] sm:min-h-[46px] rounded-full ${
          compactBar ? 'px-5 py-2 text-[14px]' : 'px-7 py-3 text-[15px]'
        } font-semibold inline-flex items-center justify-center gap-2 transition-all whitespace-nowrap shrink-0 shadow-lg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#dc2626] ${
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
