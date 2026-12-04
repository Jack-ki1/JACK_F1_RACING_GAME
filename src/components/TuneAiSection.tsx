import React, { useMemo, useState } from 'react';
import { Check, RotateCcw, SlidersHorizontal, Sparkles, Undo2 } from 'lucide-react';
import { buildTrackAiAnalysisReport } from '../engine/ai/trackLearningAnalyzer';
import { DEFAULT_AI_TUNING, DEFAULT_CAR_SETUP } from '../services/settingsStorage';
import {
  AiRecommendationItem,
  AiRecommendationPatch,
  AiTuningCapabilities,
  CarTuningSetup,
  CircuitMeta,
  GameSettings,
  RaceConfig,
  TireCompound,
  TrackData,
} from '../types/racing';

interface TuneAiSectionProps {
  circuit: CircuitMeta;
  loadedTrack: TrackData | null;
  raceConfig: RaceConfig;
  settings: GameSettings;
  driverSkillScore: number;
  analysisVersion: number;
  onUpdateSettings: (next: GameSettings) => void;
  onChangeRaceConfig: (cfg: RaceConfig) => void;
}

interface AiSliderDef {
  key: keyof AiTuningCapabilities;
  label: string;
  hint: string;
  min: number;
  max: number;
  step: number;
  format: (v: number) => string;
}

const AI_SLIDERS: AiSliderDef[] = [
  {
    key: 'aggression',
    label: 'Overtake & Pack Aggression',
    hint: 'Slipstream pull-out timing & braking dives',
    min: 0.5,
    max: 1.5,
    step: 0.05,
    format: (v) => `${Math.round(v * 100)}%`,
  },
  {
    key: 'brakingPrecision',
    label: 'Threshold Braking Precision',
    hint: 'Late-braking decel vs lockup margin',
    min: 0.5,
    max: 1.5,
    step: 0.05,
    format: (v) => `${Math.round(v * 100)}%`,
  },
  {
    key: 'apexAdherence',
    label: 'Apex & Groove Adherence',
    hint: 'Tightness to dark rubbered racing line',
    min: 0.5,
    max: 1.5,
    step: 0.05,
    format: (v) => `${Math.round(v * 100)}%`,
  },
  {
    key: 'tireConservation',
    label: 'Thermal & Tire Conservation',
    hint: 'Scrub modulation below 104°C cliff',
    min: 0.5,
    max: 1.5,
    step: 0.05,
    format: (v) => `${Math.round(v * 100)}%`,
  },
  {
    key: 'ersStrategy',
    label: 'MGU-K & ERS Deployment',
    hint: 'Straight overtake boost vs harvest',
    min: 0.5,
    max: 1.5,
    step: 0.05,
    format: (v) => `${Math.round(v * 100)}%`,
  },
  {
    key: 'neuralPaceScale',
    label: 'Target Pace Ceiling',
    hint: 'Global speed & corner-load authority',
    min: 0.75,
    max: 1.25,
    step: 0.02,
    format: (v) => `${v.toFixed(2)}x`,
  },
];

const AI_PROFILES: { id: string; label: string; tuning: AiTuningCapabilities }[] = [
  {
    id: 'balanced',
    label: 'Balanced',
    tuning: { ...DEFAULT_AI_TUNING },
  },
  {
    id: 'conservative',
    label: 'Conserve',
    tuning: {
      aggression: 0.75,
      brakingPrecision: 0.9,
      apexAdherence: 1.15,
      tireConservation: 1.35,
      ersStrategy: 0.85,
      neuralPaceScale: 0.94,
    },
  },
  {
    id: 'max-attack',
    label: 'Max Attack',
    tuning: {
      aggression: 1.4,
      brakingPrecision: 1.35,
      apexAdherence: 1.3,
      tireConservation: 0.8,
      ersStrategy: 1.4,
      neuralPaceScale: 1.18,
    },
  },
];

function priorityStyle(priority: AiRecommendationItem['priority']): string {
  switch (priority) {
    case 'Critical':
      return 'text-[#b91c1c] font-semibold';
    case 'High':
      return 'text-[#b45309] font-semibold';
    default:
      return 'text-[#3c4147] font-medium';
  }
}

type TuneViewMode = 'sliders' | 'insights';

interface BaselineSnapshot {
  carSetup: CarTuningSetup;
  aiTuning: AiTuningCapabilities;
  copilotAssist: boolean;
  tireCompound: TireCompound;
}

function isPatchApplied(
  patch: AiRecommendationPatch | undefined,
  settings: GameSettings,
  raceConfig: RaceConfig
): boolean {
  if (!patch) return false;
  if (patch.tireCompound && raceConfig.tireCompound !== patch.tireCompound) return false;
  if (patch.copilotAssist !== undefined && settings.copilotAssist !== patch.copilotAssist) {
    return false;
  }
  if (patch.carSetup) {
    for (const [k, v] of Object.entries(patch.carSetup)) {
      if (settings.carSetup[k as keyof CarTuningSetup] !== v) return false;
    }
  }
  if (patch.aiTuning) {
    for (const [k, v] of Object.entries(patch.aiTuning)) {
      if (typeof v === 'number') {
        const cur = settings.aiTuning[k as keyof AiTuningCapabilities];
        if (Math.abs(cur - v) >= 0.015) return false;
      }
    }
  }
  return true;
}

export const TuneAiSection: React.FC<TuneAiSectionProps> = ({
  circuit,
  loadedTrack,
  raceConfig,
  settings,
  driverSkillScore,
  analysisVersion,
  onUpdateSettings,
  onChangeRaceConfig,
}) => {
  const [viewMode, setViewMode] = useState<TuneViewMode>('sliders');
  const [previousBaseline, setPreviousBaseline] = useState<BaselineSnapshot | null>(null);

  const report = useMemo(
    () =>
      buildTrackAiAnalysisReport(
        circuit,
        loadedTrack,
        raceConfig,
        settings.carSetup,
        settings.aiTuning,
        driverSkillScore
      ),
    [
      circuit,
      loadedTrack,
      raceConfig,
      settings.carSetup,
      settings.aiTuning,
      driverSkillScore,
      analysisVersion,
    ]
  );

  const captureBaseline = () => {
    setPreviousBaseline({
      carSetup: { ...settings.carSetup },
      aiTuning: { ...settings.aiTuning },
      copilotAssist: settings.copilotAssist,
      tireCompound: raceConfig.tireCompound,
    });
  };

  const patchAiTuning = (patch: Partial<AiTuningCapabilities>) => {
    onUpdateSettings({
      ...settings,
      aiTuning: {
        ...settings.aiTuning,
        ...patch,
      },
    });
  };

  const applyRecommendedAll = () => {
    captureBaseline();
    onUpdateSettings({
      ...settings,
      carSetup: { ...DEFAULT_CAR_SETUP, ...report.recommendedSetup },
      aiTuning: { ...DEFAULT_AI_TUNING, ...report.recommendedAiTuning },
    });
    if (raceConfig.tireCompound !== report.predictedBestCompound) {
      onChangeRaceConfig({
        ...raceConfig,
        tireCompound: report.predictedBestCompound,
      });
    }
  };

  const applyRecommendationPatch = (patch: AiRecommendationPatch) => {
    captureBaseline();
    const nextSettings: GameSettings = {
      ...settings,
      carSetup: patch.carSetup ? { ...settings.carSetup, ...patch.carSetup } : settings.carSetup,
      aiTuning: patch.aiTuning ? { ...settings.aiTuning, ...patch.aiTuning } : settings.aiTuning,
      copilotAssist:
        patch.copilotAssist !== undefined ? patch.copilotAssist : settings.copilotAssist,
    };
    onUpdateSettings(nextSettings);
    if (patch.tireCompound && raceConfig.tireCompound !== patch.tireCompound) {
      onChangeRaceConfig({
        ...raceConfig,
        tireCompound: patch.tireCompound,
      });
    }
  };

  const undoLastBaseline = () => {
    if (!previousBaseline) return;
    onUpdateSettings({
      ...settings,
      carSetup: previousBaseline.carSetup,
      aiTuning: previousBaseline.aiTuning,
      copilotAssist: previousBaseline.copilotAssist,
    });
    if (raceConfig.tireCompound !== previousBaseline.tireCompound) {
      onChangeRaceConfig({
        ...raceConfig,
        tireCompound: previousBaseline.tireCompound,
      });
    }
    setPreviousBaseline(null);
  };

  const resetAiTuning = () => {
    captureBaseline();
    onUpdateSettings({
      ...settings,
      aiTuning: { ...DEFAULT_AI_TUNING },
    });
  };

  const toggleAutoApply = () => {
    const nextAuto = !settings.autoApplyAiRecommendations;
    onUpdateSettings({
      ...settings,
      autoApplyAiRecommendations: nextAuto,
    });
  };

  const matchesRecommended =
    Math.abs(settings.aiTuning.aggression - report.recommendedAiTuning.aggression) < 0.03 &&
    Math.abs(settings.aiTuning.brakingPrecision - report.recommendedAiTuning.brakingPrecision) < 0.03 &&
    Math.abs(settings.aiTuning.apexAdherence - report.recommendedAiTuning.apexAdherence) < 0.03 &&
    settings.carSetup.frontWing === report.recommendedSetup.frontWing &&
    settings.carSetup.rearWing === report.recommendedSetup.rearWing &&
    raceConfig.tireCompound === report.predictedBestCompound;

  return (
    <section
      id="tune-ai-section"
      className="gorace-glass rounded-[22px] p-5 md:p-6 text-[#1a1d20] w-full lg:h-full flex flex-col overflow-hidden"
    >
      {/* Compact Header */}
      <div className="shrink-0 pb-3.5 border-b border-black/10">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="text-[10.5px] font-semibold tracking-[0.13em] uppercase text-[#5b6269]">
              Driver Calibration &amp; Track Analysis
            </div>
            <h2 className="mt-0.5 text-[24px] font-light tracking-[-0.02em] leading-tight truncate">
              AI Strategy · {report.circuitName}
            </h2>
          </div>
          <button
            type="button"
            onClick={resetAiTuning}
            title="Reset AI Tuning"
            aria-label="Reset AI Tuning"
            className="p-2 rounded-full bg-black/[0.06] hover:bg-black/[0.12] text-[#1a1d20] transition-colors shrink-0 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Telemetry Summary Strip */}
        <div className="mt-2.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] text-[#4c5258] tabular-nums">
          <span>{report.archetypeLabel}</span>
          <span aria-hidden="true">·</span>
          <span>
            AI {report.aiDrivenKm.toFixed(1)} km ({report.aiLapsCompleted}L)
          </span>
          <span aria-hidden="true">·</span>
          <span>{report.heavyBrakingZones} Brake Zones</span>
          <span aria-hidden="true">·</span>
          <span>
            {report.predictedBestCompound} ({report.predictedPitWindow})
          </span>
        </div>

        {report.lastRaceHeadline && (
          <div className="mt-1.5 text-[11px] font-medium text-[#1a1d20] tabular-nums">
            {report.lastRaceHeadline}
          </div>
        )}

        {/* Primary Optimal Apply + Auto-Implement Toggle + View Filter */}
        <div className="mt-3 flex flex-col gap-2">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={applyRecommendedAll}
              className={`flex-1 min-w-0 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-full text-[12px] font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                matchesRecommended
                  ? 'bg-[#15803d] text-white'
                  : 'bg-[#1a1d20] hover:bg-black text-white'
              }`}
            >
              {matchesRecommended ? (
                <Check className="w-3.5 h-3.5 shrink-0" />
              ) : (
                <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" />
              )}
              <span className="truncate">
                {matchesRecommended ? 'Optimal AI & Setup Applied' : 'Apply Optimal AI & Setup'}
              </span>
            </button>
            {previousBaseline && (
              <button
                type="button"
                onClick={undoLastBaseline}
                title="Undo last applied AI change"
                aria-label="Undo last applied AI change"
                className="px-2.5 py-2 rounded-full bg-black/[0.08] hover:bg-black/[0.14] text-[#1a1d20] inline-flex items-center gap-1 text-[11px] font-semibold transition-colors shrink-0 cursor-pointer"
              >
                <Undo2 className="w-3.5 h-3.5" />
                <span>Undo</span>
              </button>
            )}
          </div>

          <button
            type="button"
            role="switch"
            aria-checked={settings.autoApplyAiRecommendations}
            onClick={toggleAutoApply}
            className={`w-full flex items-center justify-between gap-2 px-3 py-1.5 rounded-[11px] border text-left transition-colors cursor-pointer ${
              settings.autoApplyAiRecommendations
                ? 'bg-[#15803d]/10 border-[#15803d]/35 text-[#14532d]'
                : 'bg-black/[0.045] border-black/8 text-[#3c4147] hover:bg-black/[0.075]'
            }`}
          >
            <div className="flex items-center gap-1.5 min-w-0">
              <Sparkles className="w-3.5 h-3.5 shrink-0" />
              <div className="min-w-0">
                <div className="text-[11px] font-semibold leading-tight truncate">
                  Auto-Apply After Races
                </div>
                <div className="text-[10px] opacity-80 leading-tight truncate">
                  {settings.autoApplyAiRecommendations
                    ? 'AI updates setup & sliders automatically'
                    : 'Hybrid review — tap Apply per recommendation'}
                </div>
              </div>
            </div>
            <span
              className={`w-8 h-4.5 rounded-full p-0.5 transition-colors shrink-0 flex items-center ${
                settings.autoApplyAiRecommendations ? 'bg-[#15803d] justify-end' : 'bg-black/25 justify-start'
              }`}
            >
              <span className="w-3.5 h-3.5 rounded-full bg-white shadow-xs" />
            </span>
          </button>

          <div className="grid grid-cols-2 p-1 rounded-[11px] bg-black/[0.07] text-[11px]">
            {[
              { id: 'sliders', label: 'AI Sliders' },
              { id: 'insights', label: `Analysis (${report.recommendations.length})` },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setViewMode(tab.id as TuneViewMode)}
                className={`py-1 rounded-[8px] transition-all cursor-pointer whitespace-nowrap ${
                  viewMode === tab.id
                    ? 'bg-white/95 text-[#1a1d20] font-semibold shadow-xs'
                    : 'text-[#4c5258] hover:text-[#1a1d20]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Scrollable Inner Area matching Paddock left card proportions */}
      <div className="flex-1 min-h-0 overflow-y-auto gorace-scroll pr-1 pt-3.5 space-y-5">
        {/* AI Capabilities Block */}
        {viewMode === 'sliders' && (
          <div>
            <div className="grid grid-cols-3 gap-1 p-1 rounded-[11px] bg-black/[0.06]">
              {AI_PROFILES.map((profile) => {
                const active =
                  Math.abs(settings.aiTuning.aggression - profile.tuning.aggression) < 0.03 &&
                  Math.abs(settings.aiTuning.neuralPaceScale - profile.tuning.neuralPaceScale) < 0.03;
                return (
                  <button
                    key={profile.id}
                    type="button"
                    onClick={() => onUpdateSettings({ ...settings, aiTuning: { ...profile.tuning } })}
                    className={`py-1 text-[11px] rounded-[8px] transition-all cursor-pointer whitespace-nowrap ${
                      active
                        ? 'bg-white/95 text-[#1a1d20] font-semibold shadow-xs'
                        : 'text-[#4c5258] hover:text-[#1a1d20]'
                    }`}
                  >
                    {profile.label}
                  </button>
                );
              })}
            </div>

            <div className="mt-3.5 space-y-3">
              {AI_SLIDERS.map((s) => {
                const val = settings.aiTuning[s.key];
                const rec = report.recommendedAiTuning[s.key];
                return (
                  <div key={s.key}>
                    <div className="flex items-baseline justify-between gap-2">
                      <label
                        htmlFor={`ai-slider-${s.key}`}
                        className="text-[12px] font-medium text-[#1a1d20] truncate"
                      >
                        {s.label}
                      </label>
                      <div className="flex items-center gap-1.5 font-mono-tabular text-[11px] shrink-0">
                        <span className="text-[#5b6269]">Rec {s.format(rec)}</span>
                        <span className="font-semibold text-[#1a1d20] w-[40px] text-right">
                          {s.format(val)}
                        </span>
                      </div>
                    </div>
                    <input
                      id={`ai-slider-${s.key}`}
                      type="range"
                      min={s.min}
                      max={s.max}
                      step={s.step}
                      value={val}
                      onChange={(e) => patchAiTuning({ [s.key]: parseFloat(e.target.value) })}
                      className="mt-1 w-full accent-[#1a1d20] cursor-pointer"
                    />
                    <div className="text-[10.5px] text-[#5b6269] leading-snug">{s.hint}</div>
                  </div>
                );
              })}
            </div>

            {/* Target Car Setup Snapshot */}
            <div className="mt-4 pt-3 border-t border-black/10">
              <div className="text-[10.5px] font-semibold uppercase tracking-wider text-[#5b6269]">
                Target Car Setup
              </div>
              <div className="mt-1.5 grid grid-cols-2 gap-x-3 gap-y-1 text-[11.5px] font-mono-tabular">
                <div className="flex justify-between">
                  <span className="text-[#5b6269]">Wings F/R</span>
                  <span className="font-semibold">
                    {report.recommendedSetup.frontWing}/{report.recommendedSetup.rearWing}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#5b6269]">Height</span>
                  <span className="font-semibold">{report.recommendedSetup.rideHeightMm} mm</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#5b6269]">Brake Bias</span>
                  <span className="font-semibold">{report.recommendedSetup.brakeBiasPct}%</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#5b6269]">Diff Lock</span>
                  <span className="font-semibold">{report.recommendedSetup.diffLockPct}%</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#5b6269]">Gearbox</span>
                  <span className="font-semibold">{report.recommendedSetup.gearRatio}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#5b6269]">ERS Map</span>
                  <span className="font-semibold">{report.recommendedSetup.ersMode}</span>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Long List of 12 AI Engineering Recommendations */}
        {viewMode === 'insights' && (
          <div>
            <div className="text-[11px] font-semibold uppercase tracking-wider text-[#5b6269]">
              Track Analysis & Recommendations ({report.recommendations.length})
            </div>
            <p className="mt-0.5 text-[11px] text-[#5b6269] leading-snug">
              {report.hasLiveAiDrive
                ? `Calibrated from ${report.aiDrivenKm.toFixed(2)} km of live Robot AI driving.`
                : 'Spline geometry scan active — run Robot AI on track for live refinement.'}
            </p>

            <div className="mt-2 divide-y divide-black/10">
              {report.recommendations.map((item, idx) => {
                const applied = isPatchApplied(item.actionPatch, settings, raceConfig);
                return (
                  <article key={item.id} className="py-3 first:pt-1.5 last:pb-1">
                    <div className="flex flex-wrap items-baseline justify-between gap-1.5">
                      <div className="flex items-baseline gap-1.5 min-w-0">
                        <span className="text-[10.5px] font-mono-tabular text-[#6b727a]">
                          {String(idx + 1).padStart(2, '0')}
                        </span>
                        <span className="text-[10.5px] font-semibold uppercase tracking-wider text-[#4c5258]">
                          {item.category}
                        </span>
                        <span className={`text-[10.5px] uppercase tracking-wider ${priorityStyle(item.priority)}`}>
                          · {item.priority}
                        </span>
                      </div>
                      <span className="text-[11px] font-mono-tabular font-semibold text-[#1a1d20] whitespace-nowrap">
                        {item.targetDelta}
                      </span>
                    </div>
                    <h4 className="mt-0.5 text-[13px] font-semibold text-[#1a1d20] leading-snug">
                      {item.title}
                    </h4>
                    <p className="mt-1 text-[11.5px] text-[#4c5258] leading-relaxed">{item.finding}</p>
                    <p className="mt-1 text-[11.5px] text-[#1a1d20] leading-relaxed">
                      <span className="font-semibold">Action:</span> {item.recommendation}
                    </p>
                    {item.actionPatch && (
                      <div className="mt-2 flex justify-end">
                        <button
                          type="button"
                          disabled={applied}
                          onClick={() => item.actionPatch && applyRecommendationPatch(item.actionPatch)}
                          className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold transition-colors ${
                            applied
                              ? 'bg-[#15803d]/15 text-[#15803d] cursor-default'
                              : 'bg-[#1a1d20] hover:bg-black text-white cursor-pointer'
                          }`}
                        >
                          {applied && <Check className="w-3 h-3" />}
                          <span>{applied ? 'Applied' : item.actionPatch.actionLabel}</span>
                        </button>
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </section>
  );
};
