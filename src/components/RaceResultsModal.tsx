import React, { useEffect, useMemo, useState } from 'react';
import { Download, FastForward, Flag, Pause, Play, Rewind } from 'lucide-react';
import {
  exportProfileBundle,
  exportReplayBundle,
  triggerJsonDownload,
} from '../persistence/exportImport';
import { formatLapTime, formatSectorTime } from '../persistence/lapStore';
import {
  ReplayBookmark,
  ReplayFrame,
  ReplayIncidentMarker,
  ReplayMetadata,
} from '../simulation/ReplayRecorder';
import { CircuitMeta, GameMode, RaceResultsSummary } from '../types/racing';
import { ModalShell } from '../ui/ModalShell';

interface RaceResultsModalProps {
  circuit: CircuitMeta;
  mode: GameMode;
  summary: RaceResultsSummary;
  bestLapMs: number | null;
  replayFrames?: ReplayFrame[];
  replayIncidents?: ReplayIncidentMarker[];
  replayBookmarks?: ReplayBookmark[];
  replayMetadata?: ReplayMetadata;
  onRaceAgain: () => void;
  onBackToPaddock: () => void;
}

export const RaceResultsModal: React.FC<RaceResultsModalProps> = ({
  circuit,
  mode,
  summary,
  bestLapMs,
  replayFrames = [],
  replayIncidents = [],
  replayBookmarks = [],
  replayMetadata,
  onRaceAgain,
  onBackToPaddock,
}) => {
  const { standings, lastLapMs } = { standings: summary.standings, lastLapMs: summary.lapTimeMs };
  const player = standings.find((s) => s.isPlayer);
  const pos = player?.position ?? 1;

  const [replayIdx, setReplayIdx] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speedMult, setSpeedMult] = useState<0.5 | 1 | 2>(1);

  useEffect(() => {
    setReplayIdx(0);
    setPlaying(false);
  }, [replayFrames]);

  useEffect(() => {
    if (!playing || replayFrames.length <= 1) return;
    const intervalMs = Math.max(20, Math.round(40 / speedMult));
    const id = window.setInterval(() => {
      setReplayIdx((prev) => {
        if (prev >= replayFrames.length - 1) {
          setPlaying(false);
          return prev;
        }
        return prev + 1;
      });
    }, intervalMs);
    return () => window.clearInterval(id);
  }, [playing, replayFrames.length, speedMult]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code === 'Enter' && document.activeElement?.tagName !== 'BUTTON') {
        e.preventDefault();
        onRaceAgain();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onRaceAgain]);

  const scrubbedFrame = replayFrames.length > 0 ? replayFrames[Math.min(replayIdx, replayFrames.length - 1)] : null;
  const maxSimMs = replayFrames.length > 0 ? replayFrames[replayFrames.length - 1].simTimeMs : 0;

  const jumpToSimMs = (targetMs: number) => {
    if (replayFrames.length === 0) return;
    let bestI = 0;
    let bestDiff = Infinity;
    for (let i = 0; i < replayFrames.length; i++) {
      const diff = Math.abs(replayFrames[i].simTimeMs - targetMs);
      if (diff < bestDiff) {
        bestDiff = diff;
        bestI = i;
      }
    }
    setReplayIdx(bestI);
    setPlaying(false);
  };

  const sortedReplayCars = useMemo(() => {
    if (!scrubbedFrame) return [];
    return [...scrubbedFrame.cars].sort((a, b) => (a.id === 'player' ? -1 : b.id === 'player' ? 1 : b.speedKmh - a.speedKmh));
  }, [scrubbedFrame]);

  return (
    <ModalShell
      titleId="results-modal-title"
      maxWidthClass="max-w-[820px]"
      backdropClass="bg-black/55"
      onClose={onBackToPaddock}
    >
      <div className="p-5 sm:p-7 overflow-y-auto gorace-scroll">
        <div className="flex items-start justify-between gap-4">
          <div>
            <div className="text-[11px] font-medium tracking-[0.12em] uppercase text-[#5b6269]">
              {circuit.gpName} · {mode === 'qualifying' ? 'QUALIFYING RESULT' : 'CHECKERED FLAG — RACE END'}
            </div>
            <h2 id="results-modal-title" className="mt-1 text-[30px] sm:text-[36px] font-light tracking-[-0.02em] leading-tight">
              {mode === 'qualifying'
                ? `Qualified P${pos}`
                : pos === 1
                  ? 'Grand Prix Winner'
                  : `Finished P${pos}`}
            </h2>
            <p className="mt-1 text-[13px] text-[#4c5258]">
              {circuit.name} · {circuit.country} · {circuit.lengthKm.toFixed(2)} km
            </p>
          </div>

          <div className="text-right font-mono-tabular shrink-0">
            <div className="text-[11px] uppercase tracking-wider text-[#5b6269]">Fastest Lap</div>
            <div className="text-[20px] font-semibold">
              {formatLapTime(bestLapMs ?? lastLapMs)}
            </div>
            <div className="text-[11.5px] text-[#4c5258] mt-0.5">
              Total {formatLapTime(summary.totalRaceMs)}
            </div>
          </div>
        </div>

        {/* Session Telemetry Breakdown */}
        <div className="mt-5 grid grid-cols-2 sm:grid-cols-6 gap-2.5">
          <div className="rounded-[14px] bg-white/60 p-3">
            <div className="text-[10.5px] uppercase tracking-wider text-[#5b6269]">Top Speed</div>
            <div className="text-[17px] font-semibold font-mono-tabular mt-0.5">
              {summary.topSpeedKmh} <span className="text-[11px] font-normal">km/h</span>
            </div>
          </div>
          <div className="rounded-[14px] bg-white/60 p-3">
            <div className="text-[10.5px] uppercase tracking-wider text-[#5b6269]">Overtakes</div>
            <div className="text-[17px] font-semibold font-mono-tabular mt-0.5">
              +{summary.overtakes}
            </div>
          </div>
          <div className="rounded-[14px] bg-white/60 p-3">
            <div className="text-[10.5px] uppercase tracking-wider text-[#5b6269]">Pit Stops</div>
            <div className="text-[17px] font-semibold font-mono-tabular mt-0.5">
              {summary.pitStops}
            </div>
          </div>
          <div className="rounded-[14px] bg-white/60 p-3">
            <div className="text-[10.5px] uppercase tracking-wider text-[#5b6269]">Tire Life</div>
            <div className="text-[17px] font-semibold font-mono-tabular mt-0.5">
              {summary.remainingTireWear}%
            </div>
          </div>
          <div className="rounded-[14px] bg-white/60 p-3">
            <div className="text-[10.5px] uppercase tracking-wider text-[#5b6269]">Penalties</div>
            <div className="text-[17px] font-semibold font-mono-tabular mt-0.5">
              +{summary.penaltySeconds ?? 0}s
            </div>
          </div>
          <div className="rounded-[14px] bg-white/60 p-3">
            <div className="text-[10.5px] uppercase tracking-wider text-[#5b6269]">Skill Score</div>
            <div className="text-[17px] font-semibold font-mono-tabular mt-0.5">
              {summary.driverSkillScore}/100
            </div>
          </div>
        </div>

        {/* Reaction, Limits & Theoretical Best Row */}
        <div className="mt-3 flex flex-wrap items-center gap-3 text-[11.5px] text-[#4c5258] font-mono-tabular">
          {summary.reactionTimeMs !== null && summary.reactionTimeMs !== undefined && (
            <span>
              Start Reaction: <strong className="text-[#1a1d20]">{Math.round(summary.reactionTimeMs)} ms</strong>
              {summary.jumpStart ? ' (Jump Start +5s)' : ''}
            </span>
          )}
          {summary.theoreticalBestMs ? (
            <span>
              · Theoretical Best: <strong className="text-[#1a1d20]">{formatLapTime(summary.theoreticalBestMs)}</strong>
            </span>
          ) : null}
          {typeof summary.trackLimitWarnings === 'number' && (
            <span>· Track Warnings: {summary.trackLimitWarnings}</span>
          )}
          {typeof summary.damagePct === 'number' && (
            <span>· Chassis Damage: {Math.round(summary.damagePct)}%</span>
          )}
        </div>

        {/* Best Sectors + Engineer Debrief */}
        <div className="mt-3.5 rounded-[14px] bg-white/55 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="text-[12px] text-[#3c4147] leading-snug">
            <span className="font-semibold text-[#1a1d20]">Race Engineer Debrief: </span>
            {summary.engineerDebrief}
          </div>
          <div className="flex items-center gap-1.5 shrink-0 font-mono-tabular text-[11px]">
            {summary.bestSectorsMs.map((ms, idx) => (
              <span key={idx} className="px-2 py-1 rounded-lg bg-black/[0.07]">
                S{idx + 1} {ms ? formatSectorTime(ms) : '–'}
              </span>
            ))}
          </div>
        </div>

        {/* Replay Telemetry Scrubber & Export */}
        {replayFrames.length > 0 && scrubbedFrame && (
          <div className="mt-4 rounded-[14px] bg-white/60 p-3.5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-[12px] font-semibold">
                Replay Telemetry ({formatLapTime(scrubbedFrame.simTimeMs)} / {formatLapTime(maxSimMs)})
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => jumpToSimMs(Math.max(0, scrubbedFrame.simTimeMs - 5000))}
                  aria-label="Rewind 5 seconds"
                  className="p-2 min-h-[34px] rounded-lg bg-black/[0.07] hover:bg-black/[0.13] cursor-pointer"
                >
                  <Rewind className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setPlaying((p) => !p)}
                  aria-label={playing ? 'Pause replay' : 'Play replay'}
                  className="px-3 min-h-[34px] rounded-lg bg-[#1a1d20] text-white text-[11.5px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                >
                  {playing ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                  <span>{playing ? 'Pause' : 'Play'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => jumpToSimMs(Math.min(maxSimMs, scrubbedFrame.simTimeMs + 5000))}
                  aria-label="Fast forward 5 seconds"
                  className="p-2 min-h-[34px] rounded-lg bg-black/[0.07] hover:bg-black/[0.13] cursor-pointer"
                >
                  <FastForward className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setSpeedMult((s) => (s === 1 ? 2 : s === 2 ? 0.5 : 1))}
                  className="px-2.5 min-h-[34px] rounded-lg bg-black/[0.07] text-[11px] font-mono-tabular font-semibold cursor-pointer"
                >
                  {speedMult}x
                </button>
                <span className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-black/[0.08] text-[10.5px] font-semibold">
                  <Flag className="w-3 h-3" />
                  {scrubbedFrame.flagState}
                </span>
              </div>
            </div>

            <input
              type="range"
              aria-label="Replay timeline scrubber"
              min={0}
              max={Math.max(0, replayFrames.length - 1)}
              step={1}
              value={replayIdx}
              onChange={(e) => {
                setPlaying(false);
                setReplayIdx(+e.target.value);
              }}
              className="w-full accent-[#1a1d20] cursor-pointer"
            />

            <div className="flex flex-wrap gap-2 text-[11px] font-mono-tabular">
              {sortedReplayCars.slice(0, 5).map((car) => (
                <span
                  key={car.id}
                  className={`px-2 py-0.5 rounded-md ${
                    car.id === 'player' ? 'bg-[#dc2626] text-white font-semibold' : 'bg-black/[0.06] text-[#1a1d20]'
                  }`}
                >
                  {car.id === 'player' ? 'YOU' : car.id.toUpperCase()} · {car.speedKmh} km/h · G{car.gear}
                </span>
              ))}
            </div>

            {(replayIncidents.length > 0 || replayBookmarks.length > 0) && (
              <div className="flex flex-wrap items-center gap-1.5 pt-1">
                {replayIncidents.slice(0, 6).map((inc, i) => (
                  <button
                    key={`inc-${i}`}
                    type="button"
                    onClick={() => jumpToSimMs(inc.simTimeMs)}
                    className="px-2 py-1 rounded-lg bg-amber-100 hover:bg-amber-200 text-amber-950 text-[10.5px] font-medium cursor-pointer"
                  >
                    {formatLapTime(inc.simTimeMs)} · {inc.label}
                  </button>
                ))}
                {replayBookmarks.slice(0, 4).map((bm, i) => (
                  <button
                    key={`bm-${i}`}
                    type="button"
                    onClick={() => jumpToSimMs(bm.simTimeMs)}
                    className="px-2 py-1 rounded-lg bg-sky-100 hover:bg-sky-200 text-sky-950 text-[10.5px] font-medium cursor-pointer"
                  >
                    {bm.label} ({bm.cameraMode})
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {mode === 'grandprix' && standings.length > 0 && (
          <div className="mt-4 max-h-[220px] overflow-y-auto gorace-scroll rounded-[14px] bg-white/55 divide-y divide-black/[0.06]">
            {standings.map((row) => (
              <div
                key={row.id}
                className={`px-4 py-2 flex items-center justify-between text-[13px] ${
                  row.isPlayer ? 'bg-white font-semibold' : ''
                }`}
              >
                <div className="flex items-center gap-3">
                  <span className="w-6 text-right font-mono-tabular text-[#5b6269]">
                    {row.position}
                  </span>
                  <span
                    className="w-1.5 h-4 rounded-full"
                    style={{ backgroundColor: row.color }}
                  />
                  <span>{row.name}</span>
                </div>
                <span className="font-mono-tabular text-[12px] text-[#4c5258]">
                  {row.position === 1
                    ? row.finishTimeMs
                      ? formatLapTime(row.finishTimeMs)
                      : 'Leader'
                    : `+${row.gapSeconds.toFixed(2)}s`}
                  {row.penaltySeconds && row.penaltySeconds > 0 ? ` (+${row.penaltySeconds}s)` : ''}
                </span>
              </div>
            ))}
          </div>
        )}

        <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            {replayFrames.length > 0 && replayMetadata && (
              <button
                type="button"
                onClick={() =>
                  triggerJsonDownload(
                    `jack-race-replay-${circuit.id}.json`,
                    exportReplayBundle(replayMetadata, replayIncidents, replayFrames)
                  )
                }
                className="px-4 min-h-[42px] rounded-full bg-black/[0.07] hover:bg-black/[0.13] text-[12px] font-medium inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Export Replay</span>
              </button>
            )}
            <button
              type="button"
              onClick={() =>
                triggerJsonDownload('jack-race-profile.json', exportProfileBundle())
              }
              className="px-4 min-h-[42px] rounded-full bg-black/[0.07] hover:bg-black/[0.13] text-[12px] font-medium inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export Profile</span>
            </button>
          </div>

          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onBackToPaddock}
              className="px-5 min-h-[44px] rounded-full bg-black/[0.08] hover:bg-black/[0.14] text-[13.5px] font-medium transition-colors cursor-pointer"
            >
              Back to Paddock
            </button>
            <button
              type="button"
              onClick={onRaceAgain}
              className="px-6 min-h-[44px] rounded-full bg-[#dc2626] hover:bg-[#b91c1c] text-white text-[13.5px] font-semibold transition-colors cursor-pointer"
            >
              {mode === 'qualifying' ? 'Start Grand Prix ↵' : 'Race Again ↵'}
            </button>
          </div>
        </div>
      </div>
    </ModalShell>
  );
};
