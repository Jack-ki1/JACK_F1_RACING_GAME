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
  hideTrackDetails?: boolean;
  onStartRace: () => void;
}

export const LaunchBar: React.FC<LaunchBarProps> = ({
  selectedCircuit,
  raceConfig,
  trackLoading,
  trackUnavailable,
  hideTrackDetails = false,
  onStartRace,
}) => {
  const device = useDeviceProfile();
  const compactBar = device.isCompactHeight || device.isMobilePhone;
  const activeCar = getCarEraSpec(raceConfig.carEra);
  const activeVariant = getCarVariantSpec(raceConfig.carEra, raceConfig.carVariantId);
  const ruleset = getEraRuleset(raceConfig.carEra);

  const startLabel =
    trackLoading
      ? 'Preparing Grid…'
      : trackUnavailable
        ? 'Circuit Unavailable'
        : compactBar
          ? 'Drive'
          : raceConfig.mode === 'grandprix'
            ? 'Drive — Start Grand Prix'
            : raceConfig.mode === 'free'
              ? 'Drive — Start Free Mode'
              : 'Drive — Start Time Trial';

  return (
    <div
      className={`gorace-glass rounded-2xl flex items-center justify-between gap-3 shrink-0 ${
        compactBar ? 'px-3.5 py-2.5' : 'px-5 py-3.5'
      }`}
    >
      <div className="min-w-0">
        {!compactBar && (
          <div className="text-[10.5px] font-semibold tracking-[0.14em] uppercase text-[#475569]">
            Pre-Grid Briefing
          </div>
        )}
        <div className="font-display text-[14.5px] sm:text-[16.5px] font-semibold text-[#0f172a] truncate">
          {hideTrackDetails ? '' : `${selectedCircuit.name} · `}
          {activeCar.code} {activeVariant.name} #{activeVariant.number}
          {ruleset.isGameFiction && !compactBar ? ' · Game Spec' : ''}
        </div>
        <div className="text-[11.5px] sm:text-[12px] text-[#475569] tabular-nums truncate">
          {raceConfig.mode === 'grandprix'
            ? `${raceConfig.totalLaps} Laps GP · ${raceConfig.difficulty}`
            : raceConfig.mode === 'free'
              ? 'Free Practice'
              : 'Time Trial'}{' '}
          · {raceConfig.weather} · {raceConfig.tireCompound} Compound
        </div>
      </div>

      <button
        type="button"
        disabled={trackLoading || trackUnavailable}
        onClick={onStartRace}
        className={`min-h-[44px] sm:min-h-[48px] rounded-xl ${
          compactBar ? 'px-5 py-2 text-[14px]' : 'px-7 py-3 text-[15px]'
        } font-semibold inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0 shadow-lg ${
          trackLoading || trackUnavailable
            ? 'bg-slate-400 text-white cursor-not-allowed'
            : 'bg-[#e11d48] hover:bg-[#be123c] active:scale-[0.99] text-white cursor-pointer'
        }`}
      >
        <Play className="w-4 h-4 fill-current" />
        <span>{startLabel}</span>
      </button>
    </div>
  );
};
