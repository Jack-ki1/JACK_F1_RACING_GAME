import React from 'react';
import { AlertOctagon, AlertTriangle, Flag, Info, Wrench } from 'lucide-react';
import { HudTelemetry } from '../types/racing';

interface RaceAlertsProps {
  telemetry: HudTelemetry;
  showLapBanner: boolean;
}

function alertStyle(severity: 'info' | 'warning' | 'danger') {
  switch (severity) {
    case 'danger':
      return {
        cls: 'bg-red-700/95 border-red-300 text-white',
        Icon: AlertOctagon,
      };
    case 'warning':
      return {
        cls: 'bg-amber-400/95 border-amber-200 text-[#111827]',
        Icon: AlertTriangle,
      };
    default:
      return {
        cls: 'bg-sky-600/95 border-sky-200 text-white',
        Icon: Info,
      };
  }
}

export const RaceAlerts: React.FC<RaceAlertsProps> = ({
  telemetry,
  showLapBanner,
}) => {
  const alert = telemetry.criticalAlert;
  const alertMeta = alert ? alertStyle(alert.severity) : null;

  return (
    <div className="flex flex-col items-center gap-1.5 pointer-events-none">
      {/* 5-Light Start Sequence */}
      {!telemetry.raceStarted && telemetry.startLightsCount >= 1 && (
        <div className="flex flex-col items-center gap-1.5 mt-0.5">
          <div className="rounded-lg bg-[#0a0e16]/92 border border-white/15 border-t-amber-400/60 px-3.5 py-0.5 sm:py-1 text-[10.5px] sm:text-[12px] font-semibold tracking-wide text-white text-center">
            Grid P{telemetry.playerPosition} of {telemetry.totalCars} — wait for lights out
          </div>
          <div className="bg-[#0a0e16]/95 rounded-2xl px-4 sm:px-5 py-2 sm:py-3 flex items-center gap-2 sm:gap-3.5 shadow-2xl border border-white/15">
            {Array.from({ length: 5 }).map((_, i) => {
              const lit = i < telemetry.startLightsCount;
              return (
                <div
                  key={i}
                  aria-label={lit ? 'Start light red' : 'Start light off'}
                  className={`w-6 h-6 sm:w-8 sm:h-8 rounded-full border ${
                    lit
                      ? 'bg-red-500 border-red-200 shadow-[0_0_18px_rgba(239,68,68,0.9)]'
                      : 'bg-[#1f2430] border-white/10'
                  }`}
                />
              );
            })}
          </div>
        </div>
      )}

      {/* Lap / Start Transition Banner */}
      {showLapBanner && (
        <div
          className={`mt-1 px-5 py-2 rounded-xl border shadow-2xl text-center ${
            telemetry.lapEventKind === 'start'
              ? 'bg-emerald-600/95 border-emerald-300/80 text-white'
              : telemetry.lapEventKind === 'final'
                ? 'bg-amber-400/95 border-amber-200 text-[#0a0e16]'
                : 'bg-[#0a0e16]/94 border-white/18 border-t-amber-400/70 text-white'
          }`}
        >
          <div className="font-display text-[14px] sm:text-[16px] font-bold tracking-[0.10em] uppercase">
            {telemetry.lapEventTitle}
          </div>
          {telemetry.lapEventSub && (
            <div
              className={`text-[11px] font-medium font-mono-tabular ${
                telemetry.lapEventKind === 'final' ? 'text-[#0a0e16]/85' : 'text-white/80'
              }`}
            >
              {telemetry.lapEventSub}
            </div>
          )}
        </div>
      )}

      {/* Pit Stop Service Box */}
      {telemetry.pitting && (
        <div className="inline-flex items-center gap-2 bg-amber-400 text-[#0a0e16] border border-amber-200 rounded-lg px-3.5 py-1 text-[12px] font-bold shadow-xl font-mono-tabular">
          <Wrench className="w-3.5 h-3.5" />
          <span>
            IN PIT BOX · SERVICE ({telemetry.pitTimerSec.toFixed(1)}s)
          </span>
        </div>
      )}

      {/* Track Limits Warning */}
      {telemetry.lapInvalid && telemetry.raceMode !== 'grandprix' && (
        <div className="inline-flex items-center gap-1.5 bg-red-700/95 border border-red-300 text-white rounded-lg px-3.5 py-1 text-[11.5px] font-semibold shadow-lg">
          <Flag className="w-3.5 h-3.5" />
          <span>Track limits exceeded — lap invalidated</span>
        </div>
      )}

      {/* Single Prioritized Critical Alert (Always color + icon + text) */}
      {alert && alertMeta && (
        <div
          role="status"
          className={`inline-flex items-center gap-2 rounded-lg border px-3.5 py-1 text-[11.5px] font-bold shadow-lg ${alertMeta.cls}`}
        >
          <alertMeta.Icon className="w-3.5 h-3.5 shrink-0" />
          <span>{alert.label}</span>
        </div>
      )}
    </div>
  );
};
