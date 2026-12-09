import React from 'react';
import { Flag, Zap } from 'lucide-react';
import { formatLapTime } from '../persistence/lapStore';
import { GameSettings, HudTelemetry, LiveryOption } from '../types/racing';

interface RacePrimaryHudProps {
  telemetry: HudTelemetry;
  livery: LiveryOption;
  settings: GameSettings;
  highContrast: boolean;
  compact?: boolean;
}

export const RacePrimaryHud: React.FC<RacePrimaryHudProps> = ({
  telemetry,
  livery,
  settings,
  highContrast,
  compact = false,
}) => {
  const layout = settings.hudLayout;
  if (!layout.showTelemetry && !layout.showTiming) return null;

  const displaySpeed =
    settings.speedUnit === 'mph' ? Math.round(telemetry.speedKmh * 0.621371) : telemetry.speedKmh;

  const containerCls = highContrast
    ? 'bg-black/95 border-2 border-white text-white'
    : 'bg-[#0f172a]/85 border border-white/18 text-white';

  const deltaLabel =
    telemetry.lapDeltaMs === null
      ? '--'
      : `${telemetry.lapDeltaMs >= 0 ? '+' : ''}${(telemetry.lapDeltaMs / 1000).toFixed(2)}s`;
  const deltaCls =
    telemetry.lapDeltaMs === null
      ? 'text-white/65'
      : telemetry.lapDeltaMs <= 0
        ? 'text-emerald-400'
        : 'text-amber-300';

  if (compact) {
    return (
      <div
        className={`pointer-events-none rounded-xl px-2.5 py-1.5 shadow-lg flex items-center justify-center gap-2.5 whitespace-nowrap ${containerCls}`}
      >
        {layout.showTiming && (
          <div className="flex items-center gap-2 font-mono-tabular text-[12px]">
            {telemetry.raceMode === 'grandprix' && (
              <span className="font-bold">
                P{telemetry.playerPosition}
                <span className="text-[10px] font-normal text-white/60">/{telemetry.totalCars}</span>
              </span>
            )}
            <span className="text-white/85 font-semibold">
              L{telemetry.isOutLap ? '0' : Math.max(1, telemetry.lapNumber)}
              {telemetry.raceMode === 'grandprix' ? `/${telemetry.totalLaps}` : ''}
            </span>
            <span className={telemetry.lapInvalid ? 'text-red-400 font-semibold' : 'font-semibold'}>
              {telemetry.isOutLap ? '0:00.0' : formatLapTime(telemetry.currentLapMs).slice(0, -1)}
            </span>
          </div>
        )}

        {layout.showTiming && layout.showTelemetry && (
          <span className="w-px h-3.5 bg-white/20 shrink-0" aria-hidden="true" />
        )}

        {layout.showTelemetry && (
          <div className="flex items-center gap-2 font-mono-tabular">
            <div className="flex items-baseline gap-0.5">
              <span className="text-[17px] font-bold italic leading-none tracking-tight">
                {displaySpeed}
              </span>
              <span className="text-[9px] text-white/65">
                {settings.speedUnit === 'mph' ? 'mph' : 'kmh'}
              </span>
            </div>
            <div className="flex flex-col items-center">
              <span className="text-[12px] font-bold text-sky-400 leading-none">
                G{telemetry.gear === 0 ? 'N' : telemetry.gear}
              </span>
              <div className="w-[34px] h-[3px] rounded-full bg-white/15 overflow-hidden mt-0.5">
                <div
                  className="h-full rounded-full"
                  style={{
                    width: `${Math.round(telemetry.rpmRatio * 100)}%`,
                    backgroundColor:
                      telemetry.rpmRatio > 0.88
                        ? '#ef4444'
                        : telemetry.rpmRatio > 0.72
                          ? '#f59e0b'
                          : livery.primary,
                  }}
                />
              </div>
            </div>
            <span className="text-[10.5px] text-white/85 hidden xs:inline">
              {Math.round(telemetry.tireWear)}%
            </span>
            {telemetry.flagState !== 'GREEN' && (
              <span className="px-1.5 py-0.5 rounded bg-amber-400 text-[#111827] text-[9.5px] font-bold">
                {telemetry.flagState}
              </span>
            )}
          </div>
        )}
      </div>
    );
  }

  return (
    <div
      className={`pointer-events-none rounded-2xl px-3.5 py-2 shadow-xl flex flex-wrap items-center justify-center gap-x-4 gap-y-1.5 ${containerCls}`}
    >
      {/* Position & Lap */}
      {layout.showTiming && (
        <div className="flex items-center gap-3 font-mono-tabular">
          {telemetry.raceMode === 'grandprix' && (
            <div className="flex items-baseline gap-1">
              <span className="text-[10px] uppercase tracking-wider text-white/65">POS</span>
              <span className="text-[16px] font-bold">
                P{telemetry.playerPosition}
                <span className="text-[11px] font-normal text-white/65">/{telemetry.totalCars}</span>
              </span>
            </div>
          )}
          <div className="flex items-baseline gap-1">
            <span className="text-[10px] uppercase tracking-wider text-white/65">LAP</span>
            <span className="text-[15px] font-semibold">
              {telemetry.isOutLap
                ? 'OUT'
                : telemetry.raceMode === 'grandprix'
                  ? `${Math.max(1, telemetry.lapNumber)}/${telemetry.totalLaps}`
                  : telemetry.lapNumber}
            </span>
          </div>
          <div className="flex items-baseline gap-1.5">
            <span
              className={`text-[15px] font-semibold ${
                telemetry.lapInvalid ? 'text-red-400' : 'text-white'
              }`}
            >
              {telemetry.isOutLap ? '0:00.000' : formatLapTime(telemetry.currentLapMs)}
            </span>
            <span className={`text-[11.5px] font-semibold ${deltaCls}`}>{deltaLabel}</span>
          </div>
        </div>
      )}

      {/* Speed, Gear & RPM Bar */}
      {layout.showTelemetry && (
        <div className="flex items-center gap-3">
          <div className="flex items-baseline gap-1 font-mono-tabular">
            <span className="text-[22px] font-bold italic leading-none tracking-tight">
              {displaySpeed}
            </span>
            <span className="text-[10px] text-white/70">
              {settings.speedUnit === 'mph' ? 'mph' : 'km/h'}
            </span>
          </div>
          <div className="flex flex-col items-center">
            <span className="text-[14px] font-bold font-mono-tabular text-sky-400 leading-none">
              G{telemetry.gear === 0 ? 'N' : telemetry.gear}
            </span>
            <div className="w-[52px] h-[4px] rounded-full bg-white/15 overflow-hidden mt-1">
              <div
                className="h-full rounded-full"
                style={{
                  width: `${Math.round(telemetry.rpmRatio * 100)}%`,
                  backgroundColor:
                    telemetry.rpmRatio > 0.88
                      ? '#ef4444'
                      : telemetry.rpmRatio > 0.72
                        ? '#f59e0b'
                        : livery.primary,
                }}
              />
            </div>
          </div>

          {/* Tire Wear + Temp */}
          <div className="flex items-center gap-1.5 text-[11px] font-mono-tabular">
            <span
              className="w-2.5 h-2.5 rounded-full border border-white/40"
              aria-hidden="true"
              style={{
                backgroundColor:
                  telemetry.tireCompound === 'Soft'
                    ? '#ef4444'
                    : telemetry.tireCompound === 'Medium'
                      ? '#eab308'
                      : '#f8fafc',
              }}
            />
            <span>{Math.round(telemetry.tireWear)}%</span>
            <span className="text-white/65">{telemetry.liveTelemetry.tireTempC}°C</span>
          </div>

          {/* Era-Gated ERS / KERS + DRS */}
          {telemetry.ersAllowed && (
            <span
              className={`px-2 py-0.5 rounded-md text-[10.5px] font-semibold font-mono-tabular inline-flex items-center gap-1 ${
                telemetry.ersActive ? 'bg-amber-400 text-[#111827]' : 'bg-white/12 text-white'
              }`}
            >
              <Zap className="w-3 h-3" />
              <span>
                {telemetry.ersLabel} {Math.round(telemetry.ersEnergy)}%
              </span>
            </span>
          )}

          {telemetry.drsAllowed && (
            <span
              className={`px-2 py-0.5 rounded-md text-[10.5px] font-semibold font-mono-tabular ${
                telemetry.drsOpen
                  ? 'bg-emerald-500 text-white'
                  : telemetry.drsAvailable
                    ? 'bg-emerald-500/35 text-emerald-200 border border-emerald-400/70'
                    : 'bg-white/10 text-white/55'
              }`}
            >
              DRS
            </span>
          )}

          {telemetry.flagState !== 'GREEN' && (
            <span className="px-2 py-0.5 rounded-md bg-amber-400 text-[#111827] text-[10.5px] font-bold inline-flex items-center gap-1">
              <Flag className="w-3 h-3" />
              <span>{telemetry.flagState}</span>
            </span>
          )}

          {telemetry.performanceMode && (
            <span
              title="Display frame pacing adjusted to preserve deterministic simulation step"
              className="px-2 py-0.5 rounded-md bg-white/10 text-white/80 text-[10px] font-medium"
            >
              Perf Mode
            </span>
          )}
        </div>
      )}
    </div>
  );
};
