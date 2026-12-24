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
    : 'bg-[#0a0e16]/90 border border-white/15 border-t-amber-400/60 text-white';

  const deltaLabel =
    telemetry.lapDeltaMs === null
      ? '--'
      : `${telemetry.lapDeltaMs >= 0 ? '+' : ''}${(telemetry.lapDeltaMs / 1000).toFixed(2)}s`;
  const deltaCls =
    telemetry.lapDeltaMs === null
      ? 'text-white/55'
      : telemetry.lapDeltaMs <= 0
        ? 'text-emerald-400'
        : 'text-amber-300';

  const rpmSegments = 14;
  const activeRpmSegs = Math.round(Math.max(0, Math.min(1, telemetry.rpmRatio)) * rpmSegments);
  const rpmSegColor = (idx: number): string => {
    if (idx < 6) return '#10b981';
    if (idx < 10) return '#f59e0b';
    if (idx < 12) return '#ef4444';
    return '#38bdf8';
  };

  if (compact) {
    return (
      <div
        className={`pointer-events-none rounded-xl px-2.5 py-1.5 shadow-xl flex items-center justify-center gap-2 whitespace-nowrap ${containerCls}`}
      >
        {layout.showTiming && (
          <div className="flex items-center gap-1.5 font-mono-tabular text-[11.5px]">
            {telemetry.raceMode === 'grandprix' && (
              <span className="font-bold text-white">
                P{telemetry.playerPosition}
                <span className="text-[9.5px] font-normal text-white/55">/{telemetry.totalCars}</span>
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
          <span className="w-px h-3.5 bg-white/15 shrink-0" aria-hidden="true" />
        )}

        {layout.showTelemetry && (
          <div className="flex items-center gap-2 font-mono-tabular">
            <div className="flex items-baseline gap-0.5">
              <span className="min-w-[2.9ch] text-right font-display text-[17px] font-bold italic leading-none tracking-tight tabular-nums">
                {displaySpeed}
              </span>
              <span className="text-[9px] text-white/60">
                {settings.speedUnit === 'mph' ? 'mph' : 'km/h'}
              </span>
            </div>
            <div className="flex flex-col items-center">
              <span className="min-w-[1.2ch] text-center text-[12px] font-bold text-amber-300 leading-none">
                {telemetry.gear < 0 ? 'R' : telemetry.gear === 0 ? 'N' : telemetry.gear}
              </span>
              <div className="flex items-center gap-[1.5px] mt-0.5" aria-hidden="true">
                {Array.from({ length: 8 }).map((_, i) => {
                  const lit = telemetry.rpmRatio >= (i + 1) / 8.2;
                  const col = i < 4 ? '#10b981' : i < 6 ? '#f59e0b' : '#ef4444';
                  return (
                    <span
                      key={i}
                      className="w-[3px] h-[3.5px] rounded-[1px]"
                      style={{ backgroundColor: lit ? col : 'rgba(255,255,255,0.14)' }}
                    />
                  );
                })}
              </div>
            </div>
            <span className="text-[10.5px] text-white/85 hidden min-[390px]:inline-flex items-center gap-1 min-w-[3.4ch] justify-end">
              <span>{Math.round(telemetry.tireWear)}%</span>
            </span>
            {telemetry.pitLimiterActive && (
              <span className="px-1.5 py-0.5 rounded bg-amber-400 text-[#0a0e16] text-[9.5px] font-bold">
                LIM {settings.speedUnit === 'mph' ? Math.round(telemetry.pitSpeedKmh * 0.621371) : telemetry.pitSpeedKmh}
              </span>
            )}
            {telemetry.flagState !== 'GREEN' && (
              <span className="px-1.5 py-0.5 rounded bg-amber-400 text-[#0a0e16] text-[9.5px] font-bold">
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
      className={`pointer-events-none max-w-full rounded-xl overflow-hidden shadow-2xl flex flex-col items-stretch ${containerCls}`}
    >
      {/* Top Broadcast Timing Row */}
      {layout.showTiming && (
        <div className="flex items-center justify-center gap-3.5 px-4 py-1 bg-white/[0.03] border-b border-white/10 font-mono-tabular">
          {telemetry.raceMode === 'grandprix' && (
            <div className="flex items-baseline gap-1">
              <span className="text-[10px] font-bold uppercase tracking-[0.12em] text-amber-400">POS</span>
              <span className="text-[15px] font-bold leading-none text-white">
                P{telemetry.playerPosition}
                <span className="text-[11px] font-normal text-white/55">/{telemetry.totalCars}</span>
              </span>
            </div>
          )}
          {telemetry.raceMode === 'grandprix' && (
            <span className="w-px h-3 bg-white/15" aria-hidden="true" />
          )}
          <div className="flex items-baseline gap-1">
            <span className="text-[10px] font-bold uppercase tracking-[0.12em] text-white/55">LAP</span>
            <span className="text-[14px] font-bold leading-none">
              {telemetry.isOutLap
                ? 'OUT'
                : telemetry.raceMode === 'grandprix'
                  ? `${Math.max(1, telemetry.lapNumber)}/${telemetry.totalLaps}`
                  : telemetry.lapNumber}
            </span>
          </div>
          <span className="w-px h-3 bg-white/15" aria-hidden="true" />
          <div className="flex items-baseline gap-2">
            <span
              className={`text-[14px] font-bold leading-none ${
                telemetry.lapInvalid ? 'text-red-400' : 'text-white'
              }`}
            >
              {telemetry.isOutLap ? '0:00.000' : formatLapTime(telemetry.currentLapMs)}
            </span>
            <span className={`min-w-[6.2ch] text-right text-[11px] font-semibold leading-none ${deltaCls}`}>{deltaLabel}</span>
          </div>
        </div>
      )}

      {/* Main Live Telemetry Row */}
      {layout.showTelemetry && (
        <div className="flex flex-wrap items-center justify-center gap-x-3.5 gap-y-1.5 px-3.5 py-1.5">
          {/* Speed */}
          <div className="flex items-baseline gap-1 font-mono-tabular">
            <span className="min-w-[3ch] text-right font-display text-[26px] font-bold italic leading-none tracking-tight text-white tabular-nums">
              {displaySpeed}
            </span>
            <span className="text-[10px] font-semibold uppercase tracking-wide text-white/60">
              {settings.speedUnit === 'mph' ? 'mph' : 'km/h'}
            </span>
          </div>

          {/* Gear */}
          <div
            className="min-w-[30px] h-[30px] rounded-lg bg-white/[0.06] border border-white/15 flex items-center justify-center font-mono-tabular"
            title="Current gear"
          >
            <span className="text-[17px] font-bold leading-none text-white">
              {telemetry.gear < 0 ? 'R' : telemetry.gear === 0 ? 'N' : telemetry.gear}
            </span>
          </div>

          {/* 14-Segment LED RPM Shift Bar */}
          <div className="flex flex-col gap-0.5" title="Engine RPM">
            <div className="flex items-center justify-between text-[9px] font-bold tracking-[0.12em] text-white/50">
              <span>RPM</span>
              <span className="min-w-[3.6ch] text-right font-mono-tabular text-white/75">
                {Math.round(Math.max(0, Math.min(1, telemetry.rpmRatio)) * 100)}%
              </span>
            </div>
            <div className="flex items-center gap-[2px]">
              {Array.from({ length: rpmSegments }).map((_, idx) => {
                const lit = idx < activeRpmSegs;
                return (
                  <span
                    key={idx}
                    className="w-[4.5px] h-[11px] rounded-[1.5px] transition-colors duration-75"
                    style={{
                      backgroundColor: lit ? rpmSegColor(idx) : 'rgba(255,255,255,0.12)',
                    }}
                  />
                );
              })}
            </div>
          </div>

          <span className="w-px h-6 bg-white/12 hidden sm:inline-block" aria-hidden="true" />

          {/* Tyre Wear & Temp */}
          <div className="flex flex-col leading-tight text-[10.5px] font-mono-tabular">
            <span className="font-bold text-white">{Math.round(telemetry.tireWear)}%</span>
            <span className="text-white/60">{telemetry.liveTelemetry.tireTempC}°C</span>
          </div>

          {/* Era-Gated ERS / KERS */}
          {telemetry.ersAllowed && (
            <div
              className={`px-2 py-1 rounded-lg text-[10.5px] font-bold font-mono-tabular inline-flex items-center gap-1.5 border ${
                telemetry.ersActive
                  ? 'bg-amber-400 text-[#0a0e16] border-amber-200'
                  : 'bg-white/[0.05] text-white border-white/12'
              }`}
              title={`${telemetry.ersLabel} Charge`}
            >
              <Zap className={`w-3.5 h-3.5 shrink-0 ${telemetry.ersActive ? 'text-[#0a0e16]' : 'text-amber-400'}`} />
              <div className="flex flex-col leading-tight">
                <div className="flex items-center gap-1">
                  <span className="text-[9px] uppercase tracking-wider opacity-80">{telemetry.ersLabel}</span>
                  <span>{Math.round(telemetry.ersEnergy)}%</span>
                </div>
                <div className={`w-10 h-[3px] rounded-full mt-0.5 overflow-hidden ${telemetry.ersActive ? 'bg-black/25' : 'bg-white/15'}`}>
                  <div
                    className="h-full rounded-full"
                    style={{
                      width: `${Math.round(Math.max(0, Math.min(100, telemetry.ersEnergy)))}%`,
                      backgroundColor: telemetry.ersActive ? '#0a0e16' : '#f59e0b',
                    }}
                  />
                </div>
              </div>
            </div>
          )}

          {/* DRS State Badge */}
          {telemetry.drsAllowed && (
            <span
              className={`px-2.5 py-1 rounded-lg text-[10.5px] font-bold font-mono-tabular tracking-wider border whitespace-nowrap ${
                telemetry.drsOpen
                  ? 'bg-emerald-500 text-white border-emerald-300 shadow-[0_0_12px_rgba(16,185,129,0.45)]'
                  : telemetry.drsAvailable
                    ? 'bg-emerald-500/25 text-emerald-300 border-emerald-400/75'
                    : 'bg-white/[0.05] text-white/45 border-white/12'
              }`}
            >
              {telemetry.drsOpen ? 'DRS ON' : 'DRS'}
            </span>
          )}

          {telemetry.activeAeroMode && (
            <span
              title="2026 Active Z/X Aerodynamics"
              className={`px-2 py-1 rounded-lg text-[10px] font-bold font-mono-tabular border whitespace-nowrap ${
                telemetry.activeAeroMode === 'X'
                  ? 'bg-sky-500/85 text-white border-sky-300'
                  : 'bg-white/[0.06] text-white/85 border-white/15'
              }`}
            >
              {telemetry.activeAeroMode}-AERO
            </span>
          )}

          {telemetry.mouseSteerActive && (
            <span
              title="Mouse steering armed (press V to toggle)"
              className="px-2 py-0.5 rounded-md bg-cyan-500/20 text-cyan-200 border border-cyan-400/50 text-[10px] font-semibold font-mono-tabular"
            >
              MOUSE (V)
            </span>
          )}

          {telemetry.pitLimiterActive && (
            <span className="px-2 py-0.5 rounded-md bg-amber-400 text-[#0a0e16] text-[10.5px] font-bold font-mono-tabular">
              PIT LIMITER ·{' '}
              {settings.speedUnit === 'mph'
                ? `${Math.round(telemetry.pitSpeedKmh * 0.621371)} mph`
                : `${telemetry.pitSpeedKmh} km/h`}
            </span>
          )}

          {telemetry.flagState !== 'GREEN' && (
            <span className="px-2 py-0.5 rounded-md bg-amber-400 text-[#0a0e16] text-[10.5px] font-bold inline-flex items-center gap-1">
              <Flag className="w-3 h-3" />
              <span>{telemetry.flagState}</span>
            </span>
          )}

          {telemetry.performanceMode && (
            <span
              title="Display frame pacing adjusted to preserve deterministic simulation step"
              className="px-2 py-0.5 rounded-md bg-white/10 text-white/75 text-[10px] font-medium"
            >
              Perf Mode
            </span>
          )}

          {telemetry.pedals && (
            <div
              aria-label="Live pedal and steering trace"
              className="hidden lg:flex items-center gap-2 pl-2.5 border-l border-white/12 text-[9.5px] font-mono-tabular text-white/75"
            >
              <div className="flex items-center gap-1" title="Throttle">
                <span className="text-white/45">T</span>
                <div className="w-7 h-1.5 rounded-[1px] bg-white/12 overflow-hidden">
                  <div
                    className="h-full bg-emerald-400"
                    style={{ width: `${Math.round(Math.max(0, Math.min(1, telemetry.pedals.throttle)) * 100)}%` }}
                  />
                </div>
              </div>
              <div className="flex items-center gap-1" title="Brake">
                <span className="text-white/45">B</span>
                <div className="w-7 h-1.5 rounded-[1px] bg-white/12 overflow-hidden">
                  <div
                    className="h-full bg-rose-500"
                    style={{ width: `${Math.round(Math.max(0, Math.min(1, telemetry.pedals.brake)) * 100)}%` }}
                  />
                </div>
              </div>
              <div className="flex items-center gap-1" title="Steering input">
                <div className="w-9 h-1.5 rounded-[1px] bg-white/12 relative overflow-hidden">
                  <span className="absolute left-1/2 top-0 bottom-0 w-px bg-white/35" />
                  <div
                    className="absolute top-0 bottom-0 w-1.5 rounded-[1px]"
                    style={{
                      left: `calc(${Math.round(50 - Math.max(-1, Math.min(1, telemetry.pedals.steer)) * 44)}% - 3px)`,
                      backgroundColor: livery.primary,
                    }}
                  />
                </div>
              </div>
              <span className="text-white/60 w-7 text-right">
                {Math.abs(telemetry.pedals.latG).toFixed(1)}G
              </span>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
