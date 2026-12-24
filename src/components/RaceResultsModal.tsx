import React, { useEffect, useRef } from 'react';
import { formatLapTime } from '../persistence/lapStore';
import {
  ChampionshipSeason,
  getPointsForPosition,
  QualiSessionResult,
} from '../domain/championship';
import { CircuitMeta, GameMode, RaceResultsSummary } from '../types/racing';
import { ModalShell } from '../ui/ModalShell';
import { useSpatialNavigation } from '../ui/spatialNav';

interface RaceResultsModalProps {
  circuit: CircuitMeta;
  mode: GameMode;
  summary: RaceResultsSummary;
  bestLapMs: number | null;
  qualifyingResult?: QualiSessionResult | null;
  championshipSeason?: ChampionshipSeason | null;
  onStartGridFromQuali?: () => void;
  onNextRound?: () => void;
  onRaceAgain: () => void;
  onBackToPaddock: () => void;
}

export const RaceResultsModal: React.FC<RaceResultsModalProps> = ({
  circuit,
  mode,
  summary,
  bestLapMs,
  qualifyingResult = null,
  championshipSeason = null,
  onStartGridFromQuali,
  onNextRound,
  onRaceAgain,
  onBackToPaddock,
}) => {
  const { standings, lapTimeMs } = summary;
  const player = standings.find((s) => s.isPlayer);
  const pos = player?.position ?? 1;
  const modalBodyRef = useRef<HTMLDivElement | null>(null);

  useSpatialNavigation({
    containerRef: modalBodyRef,
    enabled: true,
    onBack: onBackToPaddock,
  });

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Enter') return;
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'BUTTON' || target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) {
        return;
      }
      e.preventDefault();
      if (qualifyingResult && onStartGridFromQuali) {
        onStartGridFromQuali();
      } else if (!qualifyingResult && championshipSeason && !championshipSeason.completed && onNextRound) {
        onNextRound();
      } else {
        onRaceAgain();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [qualifyingResult, championshipSeason, onStartGridFromQuali, onNextRound, onRaceAgain]);

  const kpis = [
    { label: 'Position', val: mode === 'grandprix' ? `P${pos}` : '—' },
    {
      label: 'Top Speed',
      val: (
        <>
          {summary.topSpeedKmh}{' '}
          <span className="text-[11px] font-normal text-[#475569]">km/h</span>
        </>
      ),
    },
    { label: 'Overtakes', val: mode === 'grandprix' ? `+${summary.overtakes}` : '—' },
    { label: 'Tire Life', val: `${summary.remainingTireWear}%` },
  ];

  const showStandings = !qualifyingResult && standings.length > 0;
  const displayStandings = standings.slice(0, 11);

  return (
    <ModalShell
      titleId="results-modal-title"
      maxWidthClass="max-w-[680px]"
      backdropClass="bg-slate-900/35 backdrop-blur-[3px]"
      onClose={onBackToPaddock}
    >
      <div ref={modalBodyRef} className="p-5 sm:p-7 overflow-y-auto gorace-scroll text-[#0f172a]">
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <div className="text-[11px] font-semibold tracking-[0.14em] uppercase text-[#475569]">
              {circuit.gpName} ·{' '}
              {mode === 'free'
                ? 'Free Practice'
                : mode === 'timetrial'
                  ? 'Time Trial'
                  : 'Race Classification'}
            </div>
            <h2
              id="results-modal-title"
              className="mt-1 font-display text-[26px] sm:text-[34px] font-semibold tracking-[-0.02em] leading-tight text-[#0f172a]"
            >
              {mode === 'free'
                ? 'Session Complete'
                : mode === 'timetrial'
                  ? 'Time Trial Complete'
                  : pos === 1
                    ? 'Grand Prix Winner'
                    : `Finished P${pos}`}
            </h2>
            <p className="mt-1 text-[13px] text-[#334155]">
              {circuit.name} · {circuit.country} · {circuit.lengthKm.toFixed(2)} km
            </p>
          </div>

          <div className="text-right font-mono-tabular shrink-0">
            <div className="text-[10.5px] uppercase tracking-wider text-[#475569]">Fastest Lap</div>
            <div className="text-[20px] font-semibold text-[#0f172a]">
              {formatLapTime(bestLapMs ?? lapTimeMs)}
            </div>
            <div className="text-[11.5px] text-[#475569] mt-0.5">
              Total {formatLapTime(summary.totalRaceMs)}
            </div>
          </div>
        </div>

        {/* Minimal KPI Row */}
        <div className="mt-5 grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          {kpis.map((item) => (
            <div key={item.label} className="rounded-xl gorace-card p-3">
              <div className="text-[10.5px] uppercase tracking-wider text-[#475569]">{item.label}</div>
              <div className="text-[18px] font-semibold font-mono-tabular text-[#0f172a] mt-0.5">
                {item.val}
              </div>
            </div>
          ))}
        </div>

        {/* Qualifying Classification */}
        {qualifyingResult && (
          <div className="mt-4 rounded-xl gorace-card overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-900/10 flex items-center justify-between gap-2">
              <div>
                <div className="text-[10.5px] uppercase tracking-[0.14em] text-[#475569] font-semibold">
                  Qualifying Classification
                </div>
                <div className="text-[14px] font-semibold text-[#0f172a]">
                  Grid Slot P{qualifyingResult.playerPosition} · {formatLapTime(qualifyingResult.playerLapMs)}
                </div>
              </div>
            </div>
            <div className="divide-y divide-slate-900/10">
              {qualifyingResult.entries.slice(0, 11).map((entry) => (
                <div
                  key={entry.id}
                  className={`px-4 py-2 flex items-center justify-between text-[13px] ${
                    entry.isPlayer ? 'bg-slate-900/[0.08] text-[#0f172a] font-semibold' : 'text-[#334155]'
                  }`}
                >
                  <div className="flex items-center gap-3">
                    <span className="w-7 text-right font-mono-tabular text-[#475569]">P{entry.position}</span>
                    <span className="w-1.5 h-4 rounded-xs" style={{ backgroundColor: entry.color }} />
                    <span>{entry.name}</span>
                  </div>
                  <span className="min-w-[68px] text-right font-mono-tabular text-[12.5px] text-[#0f172a]">
                    {entry.position === 1 ? formatLapTime(entry.bestLapMs) : `+${(entry.gapMs / 1000).toFixed(3)}s`}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Race Classification (P1–P11) */}
        {showStandings && (
          <div className="mt-4 rounded-xl gorace-card overflow-hidden">
            <div className="px-4 py-2.5 border-b border-slate-900/10 flex items-center justify-between text-[10.5px] uppercase tracking-[0.14em] font-semibold text-[#475569]">
              <span>Standings (P1–P{displayStandings.length})</span>
              <span>Time / Gap</span>
            </div>
            <div className="divide-y divide-slate-900/10">
              {displayStandings.map((row) => {
                const pts = mode === 'grandprix' ? getPointsForPosition(row.position) : 0;
                return (
                  <div
                    key={row.id}
                    className={`px-4 py-2 flex items-center justify-between text-[13px] ${
                      row.isPlayer ? 'bg-slate-900/[0.08] text-[#0f172a] font-semibold' : 'text-[#334155]'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="w-7 text-right font-mono-tabular text-[#475569]">
                        P{row.position}
                      </span>
                      <span
                        className="w-1.5 h-4 rounded-xs shrink-0"
                        style={{ backgroundColor: row.color }}
                      />
                      <span className="truncate">{row.name}</span>
                    </div>
                    <div className="flex items-center gap-3 font-mono-tabular text-[12.5px] text-[#0f172a] shrink-0">
                      {pts > 0 && (
                        <span className="px-1.5 py-0.5 rounded bg-slate-900/[0.08] text-[#0f172a] text-[10.5px] font-semibold">
                          +{pts}
                        </span>
                      )}
                      <span className="min-w-[68px] text-right">
                        {row.position === 1
                          ? row.finishTimeMs
                            ? formatLapTime(row.finishTimeMs)
                            : 'Leader'
                          : `+${row.gapSeconds.toFixed(2)}s`}
                        {row.penaltySeconds && row.penaltySeconds > 0 ? ` (+${row.penaltySeconds}s)` : ''}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Championship Standings (when active) */}
        {!qualifyingResult && championshipSeason && (
          <div className="mt-4 rounded-xl gorace-card overflow-hidden">
            <div className="px-4 py-2.5 border-b border-slate-900/10 flex items-center justify-between">
              <span className="text-[10.5px] uppercase tracking-[0.14em] font-semibold text-[#475569]">
                {championshipSeason.title} · Round{' '}
                {Math.min(championshipSeason.currentRoundIndex, championshipSeason.totalRounds)} /{' '}
                {championshipSeason.totalRounds}
              </span>
              <span className="text-[11px] font-semibold text-[#0f172a]">
                {championshipSeason.completed ? 'Final Standings' : 'Drivers'}
              </span>
            </div>
            <div className="divide-y divide-slate-900/10 max-h-[200px] overflow-y-auto gorace-scroll">
              {championshipSeason.standings.slice(0, 11).map((drv, i) => {
                const leaderPts = championshipSeason.standings[0]?.points ?? 0;
                const gapPts = leaderPts - drv.points;
                return (
                  <div
                    key={drv.id}
                    className={`px-4 py-1.5 flex items-center justify-between text-[12.5px] ${
                      drv.isPlayer ? 'bg-slate-900/[0.08] text-[#0f172a] font-semibold' : 'text-[#334155]'
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <span className="w-7 text-right font-mono-tabular text-[#475569]">P{i + 1}</span>
                      <span className="w-1.5 h-3.5 rounded-xs" style={{ backgroundColor: drv.color }} />
                      <span>{drv.name}</span>
                    </div>
                    <span className="min-w-[76px] text-right font-mono-tabular text-[12px] text-[#0f172a]">
                      {drv.points} pts {i > 0 ? `(-${gapPts})` : ''}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        <div className="mt-6 flex items-center justify-end gap-3">
          <button
            type="button"
            onClick={onBackToPaddock}
            className="px-5 min-h-[44px] rounded-xl bg-white/80 hover:bg-white border border-slate-900/12 text-[#0f172a] text-[13.5px] font-medium transition-colors cursor-pointer"
          >
            Back to Paddock
          </button>
          {qualifyingResult && onStartGridFromQuali ? (
            <button
              type="button"
              onClick={onStartGridFromQuali}
              className="px-6 min-h-[44px] rounded-xl bg-[#e11d48] hover:bg-[#be123c] text-white text-[13.5px] font-semibold transition-colors cursor-pointer"
            >
              Start Grid P{qualifyingResult.playerPosition} ↵
            </button>
          ) : !qualifyingResult && championshipSeason && !championshipSeason.completed && onNextRound ? (
            <button
              type="button"
              onClick={onNextRound}
              className="px-6 min-h-[44px] rounded-xl bg-[#e11d48] hover:bg-[#be123c] text-white text-[13.5px] font-semibold transition-colors cursor-pointer"
            >
              Next Round ↵
            </button>
          ) : (
            <button
              type="button"
              onClick={onRaceAgain}
              className="px-6 min-h-[44px] rounded-xl bg-[#e11d48] hover:bg-[#be123c] text-white text-[13.5px] font-semibold transition-colors cursor-pointer"
            >
              Race Again ↵
            </button>
          )}
        </div>
      </div>
    </ModalShell>
  );
};
