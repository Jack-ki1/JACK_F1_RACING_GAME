import React from 'react';
import { Send, X } from 'lucide-react';
import { formatLapTime, formatSectorTime } from '../persistence/lapStore';
import {
  CircuitMeta,
  GameSettings,
  HudTelemetry,
  LiveryOption,
  SectorDeltaColor,
} from '../types/racing';

export type MeasurePanelId = 'telemetry' | 'standings' | 'engineer';

interface RaceSecondaryPanelsProps {
  activePanel: MeasurePanelId | null;
  circuit: CircuitMeta;
  telemetry: HudTelemetry;
  livery: LiveryOption;
  settings: GameSettings;
  radioQuery: string;
  radioReply: string | null;
  onChangeRadioQuery: (v: string) => void;
  onSubmitPitQuery: (q: string) => void;
  onToggleCopilot: () => void;
  onClosePanel: () => void;
}

function sectorBadgeClass(delta: SectorDeltaColor): string {
  switch (delta) {
    case 'purple':
      return 'bg-[#9333ea] text-white';
    case 'green':
      return 'bg-[#16a34a] text-white';
    case 'yellow':
      return 'bg-[#eab308] text-[#111827]';
    default:
      return 'bg-white/10 text-white/70';
  }
}

export const RaceSecondaryPanels: React.FC<RaceSecondaryPanelsProps> = ({
  activePanel,
  circuit,
  telemetry,
  livery,
  settings,
  radioQuery,
  radioReply,
  onChangeRadioQuery,
  onSubmitPitQuery,
  onToggleCopilot,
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
        <div className="pointer-events-auto rounded-2xl bg-[#0f172a]/92 border border-white/18 p-3.5 w-[274px] text-white shadow-xl">
          <div className="flex items-center justify-between mb-1.5">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-white/75 truncate">
              {circuit.name} · JR-{telemetry.carEra.slice(-2)}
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
                G{telemetry.gear === 0 ? 'N' : telemetry.gear}
              </span>
            </div>
          </div>

          <div className="w-full h-[5px] rounded-full bg-white/15 overflow-hidden mt-2">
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

            <div className="grid grid-cols-3 gap-1.5">
              {(['S1', 'S2', 'S3'] as const).map((label, idx) => {
                const sec = telemetry.sectors[idx];
                return (
                  <div
                    key={label}
                    className={`rounded-md py-1 px-1.5 text-center text-[10.5px] font-medium font-mono-tabular ${sectorBadgeClass(
                      sec.delta
                    )}`}
                  >
                    {sec.timeMs !== null ? formatSectorTime(sec.timeMs) : label}
                  </div>
                );
              })}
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

          <div className="mt-2 pt-2 border-t border-white/10 flex items-center justify-between text-[10.5px] font-mono-tabular text-white/75">
            <span>
              Tires {telemetry.aiTelemetry.tireTempC}°C · Dmg {Math.round(telemetry.damagePct)}%
            </span>
            <span>
              {telemetry.aiTelemetry.slipstreamGainKmh > 0
                ? `Tow +${telemetry.aiTelemetry.slipstreamGainKmh} km/h`
                : telemetry.aiTelemetry.dirtyAirLossPct > 0
                  ? `Wake -${telemetry.aiTelemetry.dirtyAirLossPct}% DF`
                  : `Groove +${telemetry.aiTelemetry.grooveGripBonusPct.toFixed(1)}%`}
            </span>
          </div>
        </div>
      )}

      {activePanel === 'standings' &&
        settings.hudLayout.showLeaderboard &&
        telemetry.standings.length > 0 && (
          <div className="pointer-events-auto rounded-2xl bg-[#0f172a]/92 border border-white/18 p-3 w-[244px] text-white shadow-xl">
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

      {activePanel === 'engineer' && (
        <div className="pointer-events-auto rounded-2xl bg-[#0f172a]/92 border border-white/18 p-3.5 w-[294px] text-white shadow-xl text-[11.5px] space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-white/75">
              Pit Wall Strategy · {telemetry.aiTelemetry.pitWindowLabel}
            </span>
            <button
              type="button"
              onClick={onClosePanel}
              aria-label="Close Pit Wall Strategy panel"
              className="p-1.5 text-white/70 hover:text-white cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="rounded-xl bg-white/8 p-2.5 text-[11.5px] leading-snug text-white/95 border border-white/10">
            {radioReply ?? telemetry.aiTelemetry.engineerBrief}
          </div>

          <div className="grid grid-cols-4 gap-1">
            {(['Tire cliff?', 'Pit strategy?', 'Track grip?', 'Gap ahead?'] as const).map((q) => (
              <button
                key={q}
                type="button"
                onClick={() => onSubmitPitQuery(q)}
                className="px-1.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-[10px] font-medium truncate cursor-pointer"
              >
                {q.replace('?', '')}
              </button>
            ))}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              onSubmitPitQuery(radioQuery);
            }}
            className="flex items-center gap-1.5"
          >
            <input
              type="text"
              value={radioQuery}
              onChange={(e) => onChangeRadioQuery(e.target.value)}
              placeholder="Ask race engineer…"
              className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg bg-white/10 border border-white/15 text-[11.5px] text-white placeholder:text-white/45 focus:outline-none focus:border-white/40"
            />
            <button
              type="submit"
              title="Send Radio Message"
              aria-label="Send Radio Message"
              className="min-w-[34px] min-h-[34px] p-1.5 rounded-lg bg-sky-500 hover:bg-sky-400 text-white inline-flex items-center justify-center cursor-pointer"
            >
              <Send className="w-3.5 h-3.5" />
            </button>
          </form>

          <div className="pt-1.5 border-t border-white/10 space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-[10.5px] uppercase tracking-wider text-white/65">
                Driver Coach · Skill {telemetry.aiTelemetry.driverSkillScore}/100
              </span>
              <button
                type="button"
                aria-pressed={telemetry.copilotActive}
                onClick={onToggleCopilot}
                className={`px-2 py-0.5 rounded-full text-[10px] font-semibold cursor-pointer ${
                  telemetry.copilotActive
                    ? 'bg-emerald-500 text-white'
                    : 'bg-white/12 text-white/80 hover:bg-white/20'
                }`}
              >
                Co-Pilot {telemetry.copilotActive ? `ON (${telemetry.aiTelemetry.copilotInterventionPct}%)` : 'OFF'}
              </button>
            </div>
            <p className="text-[11px] text-white/80 leading-snug">{telemetry.aiTelemetry.coachTip}</p>
          </div>

          <div className="pt-1.5 border-t border-white/10 grid grid-cols-3 gap-1.5 text-[10px] font-mono-tabular text-white/75">
            <span>Rubber {telemetry.aiTelemetry.trackRubberPct}%</span>
            <span>Dry {telemetry.aiTelemetry.surfaceDrynessPct}%</span>
            <span>Penalties +{telemetry.penaltySeconds}s</span>
          </div>
        </div>
      )}

      {/* Optional AI Driver Debug Overlay */}
      {settings.showAiDebugOverlay && telemetry.aiDebugOverlays && telemetry.aiDebugOverlays.length > 0 && (
        <div className="pointer-events-auto rounded-2xl bg-[#0f172a]/92 border border-sky-400/40 p-2.5 w-[274px] text-white shadow-xl text-[10.5px] font-mono-tabular">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-sky-300 mb-1">
            AI Shared-Dynamics Debug ({telemetry.aiDebugOverlays.length} rivals)
          </div>
          <div className="space-y-1 max-h-[160px] overflow-y-auto no-scrollbar">
            {telemetry.aiDebugOverlays.slice(0, 6).map((ov) => (
              <div key={ov.id} className="flex items-center justify-between gap-2 bg-white/5 px-2 py-1 rounded">
                <span className="truncate font-semibold">{ov.name}</span>
                <span className="uppercase text-sky-200">{ov.riskState}</span>
                <span>{ov.speedKmh}</span>
                <span className="text-white/65 truncate max-w-[78px]">{ov.intentReason}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </>
  );
};
