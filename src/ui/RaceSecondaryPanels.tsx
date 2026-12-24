import React from 'react';
import { X } from 'lucide-react';
import { getCarEraSpec } from '../data/cars';
import { formatLapTime } from '../persistence/lapStore';
import {
  CircuitMeta,
  GameSettings,
  HudTelemetry,
  LiveryOption,
} from '../types/racing';

export type MeasurePanelId = 'telemetry' | 'standings';

interface RaceSecondaryPanelsProps {
  activePanel: MeasurePanelId | null;
  circuit: CircuitMeta;
  telemetry: HudTelemetry;
  livery: LiveryOption;
  settings: GameSettings;
  onClosePanel: () => void;
}

export const RaceSecondaryPanels: React.FC<RaceSecondaryPanelsProps> = ({
  activePanel,
  circuit,
  telemetry,
  livery,
  settings,
  onClosePanel,
}) => {
  const displaySpeed =
    settings.speedUnit === 'mph' ? Math.round(telemetry.speedKmh * 0.621371) : telemetry.speedKmh;

  const showStandings =
    activePanel === 'standings' ||
    (activePanel === null && settings.hudLayout.showLeaderboard && telemetry.raceMode === 'grandprix' && telemetry.standings.length > 0 && telemetry.raceStarted && false);
  // Note: activePanel controls popup panels; showLeaderboard controls leaderboard visibility in RacingHud button/auto-panel cleanly.
  void showStandings;

  return (
    <>
      {activePanel === 'telemetry' && (
        <div className="pointer-events-auto rounded-xl bg-[#0a0e16]/94 border border-white/15 border-t-amber-400/65 p-3.5 w-[274px] text-white shadow-2xl">
          <div className="flex items-center justify-between mb-1.5">
            <span className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-white/75 truncate">
              <span className="w-1 h-3 rounded-[1px] shrink-0" style={{ backgroundColor: livery.primary }} />
              <span className="truncate">{circuit.name} · {getCarEraSpec(telemetry.carEra).code}</span>
            </span>
            <button
              type="button"
              onClick={onClosePanel}
              aria-label="Close telemetry and lap timing"
              className="p-1.5 text-white/70 hover:text-white cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="flex items-baseline justify-between gap-2">
            <div className="flex items-baseline gap-1.5">
              <span className="text-[34px] font-light italic tracking-[-0.03em] leading-none font-mono-tabular">
                {displaySpeed}
              </span>
              <span className="text-[11px] text-white/70">
                {settings.speedUnit === 'mph' ? 'mph' : 'km/h'}
              </span>
            </div>
            <div className="flex items-baseline gap-2.5">
              <span className="text-[13px] font-medium text-white/80 font-mono-tabular">
                {telemetry.raceMode === 'grandprix'
                  ? `P${telemetry.playerPosition}/${telemetry.totalCars}`
                  : telemetry.isOutLap
                    ? 'Out'
                    : `L${telemetry.lapNumber}`}
              </span>
              <span className="text-[22px] font-bold font-mono-tabular text-sky-400">
                {telemetry.gear < 0 ? 'R' : telemetry.gear === 0 ? 'N' : `G${telemetry.gear}`}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-[2px] mt-2" aria-hidden="true">
            {Array.from({ length: 14 }).map((_, idx) => {
              const lit = telemetry.rpmRatio >= (idx + 1) / 14.3;
              const col = idx < 6 ? '#10b981' : idx < 10 ? '#f59e0b' : idx < 12 ? '#ef4444' : '#38bdf8';
              return (
                <span
                  key={idx}
                  className="flex-1 h-[6px] rounded-[1.5px]"
                  style={{ backgroundColor: lit ? col : 'rgba(255,255,255,0.12)' }}
                />
              );
            })}
          </div>

          <div className="mt-2.5 grid grid-cols-3 gap-1.5 text-[11px] font-semibold font-mono-tabular text-center">
            <span
              className={`px-2 py-1 rounded-lg ${
                !telemetry.ersAllowed
                  ? 'bg-white/5 text-white/40'
                  : telemetry.ersActive
                    ? 'bg-amber-400 text-[#111827]'
                    : 'bg-white/10 text-white'
              }`}
            >
              {telemetry.ersAllowed ? `${telemetry.ersLabel} ${Math.round(telemetry.ersEnergy)}%` : 'No Hybrid'}
            </span>
            <span
              className={`px-2 py-1 rounded-lg ${
                !telemetry.drsAllowed
                  ? 'bg-white/5 text-white/40'
                  : telemetry.drsOpen
                    ? 'bg-emerald-500 text-white'
                    : telemetry.drsAvailable
                      ? 'bg-emerald-500/35 text-emerald-200 border border-emerald-400/60'
                      : 'bg-white/10 text-white/55'
              }`}
            >
              {telemetry.drsAllowed ? 'DRS' : 'No DRS'}
            </span>
            <span className="px-2 py-1 rounded-lg bg-white/10 text-white flex items-center justify-center gap-1">
              <span
                className="w-2 h-2 rounded-full"
                style={{
                  backgroundColor:
                    telemetry.tireCompound === 'Soft'
                      ? '#ef4444'
                      : telemetry.tireCompound === 'Medium'
                        ? '#eab308'
                        : '#f8fafc',
                }}
              />
              {Math.round(telemetry.tireWear)}%
            </span>
          </div>

          <div className="mt-2.5 pt-2.5 border-t border-white/12 space-y-1.5">
            <div className="flex items-center justify-between text-[12px]">
              <span className="text-white/70">
                {telemetry.raceMode === 'grandprix'
                  ? `Lap ${Math.max(1, telemetry.lapNumber)}/${telemetry.totalLaps}`
                  : telemetry.isOutLap
                    ? 'Out lap'
                    : `Lap ${telemetry.lapNumber}`}
              </span>
              <span
                className={`font-mono-tabular text-[15px] font-semibold ${
                  telemetry.lapInvalid ? 'text-red-400' : 'text-white'
                }`}
              >
                {telemetry.isOutLap ? '0:00.000' : formatLapTime(telemetry.currentLapMs)}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2 text-[11px] pt-0.5 font-mono-tabular">
              <div className="flex items-center justify-between text-white/70">
                <span>Last</span>
                <span className="text-white">{formatLapTime(telemetry.lastLapMs)}</span>
              </div>
              <div className="flex items-center justify-between text-white/70">
                <span>Best</span>
                <span className="text-white font-semibold">{formatLapTime(telemetry.bestLapMs)}</span>
              </div>
            </div>
          </div>

          <div className="mt-2 pt-2 border-t border-white/10 space-y-1 text-[10.5px] font-mono-tabular text-white/75">
            <div className="flex items-center justify-between">
              <span>
                Tires {telemetry.liveTelemetry.tireTempC}°C · Dmg {Math.round(telemetry.damagePct)}%
              </span>
              <span>
                {telemetry.liveTelemetry.slipstreamGainKmh > 0
                  ? `Tow +${telemetry.liveTelemetry.slipstreamGainKmh} km/h`
                  : telemetry.liveTelemetry.dirtyAirLossPct > 0
                    ? `Wake -${telemetry.liveTelemetry.dirtyAirLossPct}% DF`
                    : `Groove +${telemetry.liveTelemetry.grooveGripBonusPct.toFixed(1)}%`}
              </span>
            </div>
            {(telemetry.liveTelemetry.tireBands || (telemetry.liveTelemetry.aquaplaningNorm ?? 0) > 0.05) && (
              <div className="flex items-center justify-between text-[10px] text-white/65">
                {telemetry.liveTelemetry.tireBands && (
                  <span>
                    I/M/O F:{telemetry.liveTelemetry.tireBands.frontAvg.join('/')}° R:{telemetry.liveTelemetry.tireBands.rearAvg.join('/')}°
                  </span>
                )}
                {(telemetry.liveTelemetry.aquaplaningNorm ?? 0) > 0.05 && (
                  <span className="text-amber-300 font-semibold">
                    Aqua {Math.round((telemetry.liveTelemetry.aquaplaningNorm ?? 0) * 100)}%
                  </span>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {activePanel === 'standings' &&
        settings.hudLayout.showLeaderboard &&
        telemetry.standings.length > 0 && (
          <div className="pointer-events-auto rounded-xl bg-[#0a0e16]/94 border border-white/15 border-t-amber-400/65 p-3 w-[244px] text-white shadow-2xl">
            <div className="flex items-center justify-between mb-1.5">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-white/75">
                Race Classification
              </span>
              <button
                type="button"
                onClick={onClosePanel}
                aria-label="Close standings panel"
                className="p-1.5 text-white/70 hover:text-white cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="space-y-0.5 max-h-[240px] overflow-y-auto no-scrollbar">
              {telemetry.standings.map((driver) => (
                <div
                  key={driver.id}
                  className={`flex items-center justify-between px-2 py-1 rounded-lg text-[11.5px] ${
                    driver.isPlayer ? 'bg-white/15 font-semibold' : ''
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="w-4 text-right font-mono-tabular text-white/65">
                      {driver.position}
                    </span>
                    <span
                      className="w-1 h-3 rounded-full shrink-0"
                      style={{ backgroundColor: driver.color }}
                    />
                    <span className="truncate">{driver.name}</span>
                  </div>
                  <span className="font-mono-tabular text-[10.5px] text-white/75 shrink-0">
                    {driver.position === 1 ? 'INT' : `+${driver.gapSeconds.toFixed(1)}`}
                    {driver.penaltySeconds && driver.penaltySeconds > 0 ? ` (+${driver.penaltySeconds}s)` : ''}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

    </>
  );
};
