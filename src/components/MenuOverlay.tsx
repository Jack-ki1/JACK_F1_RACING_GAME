import React, { lazy, Suspense, useMemo, useState } from 'react';
import { Box, Flag, SlidersHorizontal } from 'lucide-react';
import { loadLapRecord } from '../persistence/lapStore';
import {
  CameraMode,
  CircuitMeta,
  GameSettings,
  LiveryOption,
  RaceConfig,
  SteeringSensitivity,
  TimePreset,
  TrackData,
} from '../types/racing';
import { LaunchBar } from '../ui/LaunchBar';
import { RaceBriefPanel } from '../ui/RaceBriefPanel';
import { RaceSetupPanel } from '../ui/RaceSetupPanel';
import { TrackPicker } from '../ui/TrackPicker';

const LazyEraShowroomSection = lazy(() =>
  import('./EraShowroomSection').then((m) => ({ default: m.EraShowroomSection }))
);
const LazyTuneAiSection = lazy(() =>
  import('./TuneAiSection').then((m) => ({ default: m.TuneAiSection }))
);

interface MenuOverlayProps {
  selectedCircuit: CircuitMeta;
  loadedTrack: TrackData | null;
  trackLoading: boolean;
  trackError: string | null;
  steeringSensitivity: SteeringSensitivity;
  timePreset: TimePreset;
  cameraMode: CameraMode;
  selectedLivery: LiveryOption;
  raceConfig: RaceConfig;
  settings: GameSettings;
  driverSkillScore: number;
  analysisVersion: number;
  tvMode: boolean;
  onSelectCircuit: (circuit: CircuitMeta) => void;
  onRetryTrack: () => void;
  onStartRace: () => void;
  onOpenHome: () => void;
  onChangeRaceConfig: (cfg: RaceConfig) => void;
  onUpdateSettings: (next: GameSettings) => void;
  onChangeSteering: (s: SteeringSensitivity) => void;
  onChangeTime: (t: TimePreset) => void;
  onChangeCamera: (c: CameraMode) => void;
  onChangeLivery: (l: LiveryOption) => void;
}

type PaddockTab = 'setup' | 'showroom' | 'strategy';

export const MenuOverlay: React.FC<MenuOverlayProps> = ({
  selectedCircuit,
  loadedTrack,
  trackLoading,
  trackError,
  steeringSensitivity,
  timePreset,
  cameraMode,
  selectedLivery,
  raceConfig,
  settings,
  driverSkillScore,
  analysisVersion,
  tvMode,
  onSelectCircuit,
  onRetryTrack,
  onStartRace,
  onOpenHome,
  onChangeRaceConfig,
  onUpdateSettings,
  onChangeSteering,
  onChangeTime,
  onChangeCamera,
  onChangeLivery,
}) => {
  const [activeTab, setActiveTab] = useState<PaddockTab>('setup');

  const personalBestMs = useMemo(() => {
    return loadLapRecord(selectedCircuit.id).bestLapMs;
  }, [selectedCircuit.id]);

  const trackUnavailable = Boolean(trackError) && loadedTrack?.circuit.id !== selectedCircuit.id;

  return (
    <div
      className={`fixed inset-0 z-20 overflow-y-auto gorace-scroll pointer-events-auto ${
        tvMode ? 'p-8 md:p-12' : 'p-3 sm:p-4 md:p-6'
      }`}
    >
      <div className="w-full max-w-[1560px] min-h-full mx-auto flex flex-col justify-between gap-4 pb-[max(20px,env(safe-area-inset-bottom))]">
        {/* Top Paddock Navigation Tabs (Keeps first screen focused and defers 3D Showroom/AI Strategy bundle) */}
        <div className="flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="gorace-glass-lite rounded-full p-1 inline-flex items-center gap-1">
            {(
              [
                { id: 'setup', label: 'Race Setup & Circuits', Icon: Flag },
                { id: 'showroom', label: '3D Car Showroom', Icon: Box },
                { id: 'strategy', label: 'AI Strategy & Engineer', Icon: SlidersHorizontal },
              ] as const
            ).map(({ id, label, Icon }) => {
              const active = activeTab === id;
              return (
                <button
                  key={id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setActiveTab(id)}
                  className={`min-h-[40px] px-4 py-1.5 rounded-full text-[12.5px] font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                    active
                      ? 'bg-[#1a1d20] text-white shadow-xs'
                      : 'text-[#3d4349] hover:bg-black/[0.06]'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Tab 1: Focused Race Brief + Setup + Track Picker */}
        {activeTab === 'setup' && (
          <div className="w-full lg:h-[min(740px,calc(100dvh_-_205px))] flex flex-col lg:flex-row gap-4">
            <aside className="gorace-glass rounded-[22px] p-5 md:p-6 w-full lg:w-[390px] xl:w-[416px] shrink-0 flex flex-col justify-between overflow-y-auto gorace-scroll">
              <RaceBriefPanel
                selectedCircuit={selectedCircuit}
                loadedTrack={loadedTrack}
                personalBestMs={personalBestMs}
                onOpenHome={onOpenHome}
              />

              <RaceSetupPanel
                raceConfig={raceConfig}
                steeringSensitivity={steeringSensitivity}
                timePreset={timePreset}
                cameraMode={cameraMode}
                selectedLivery={selectedLivery}
                onChangeRaceConfig={onChangeRaceConfig}
                onChangeSteering={onChangeSteering}
                onChangeTime={onChangeTime}
                onChangeCamera={onChangeCamera}
                onChangeLivery={onChangeLivery}
                onOpenShowroom={() => setActiveTab('showroom')}
              />
            </aside>

            <TrackPicker
              selectedCircuit={selectedCircuit}
              loadedTrack={loadedTrack}
              trackLoading={trackLoading}
              trackError={trackError}
              onSelectCircuit={onSelectCircuit}
              onRetryTrack={onRetryTrack}
              onOpenTuneAi={() => setActiveTab('strategy')}
            />
          </div>
        )}

        {/* Tab 2: Lazy-Loaded 3D Engineering Showroom */}
        {activeTab === 'showroom' && (
          <div className="w-full lg:h-[min(740px,calc(100dvh_-_205px))] flex">
            <Suspense
              fallback={
                <div className="gorace-glass rounded-[22px] p-8 w-full flex items-center justify-center text-sm text-[#4c5258]">
                  Loading 3D Car Engineering Showroom…
                </div>
              }
            >
              <LazyEraShowroomSection
                selectedEra={raceConfig.carEra}
                selectedVariantId={raceConfig.carVariantId}
                selectedLivery={selectedLivery}
                onSelectEraAndCar={(carEra, variant, livery) => {
                  onChangeRaceConfig({
                    ...raceConfig,
                    carEra,
                    carVariantId: variant.id,
                  });
                  onChangeLivery(livery);
                }}
              />
            </Suspense>
          </div>
        )}

        {/* Tab 3: Lazy-Loaded AI Strategy & Engineer Analysis */}
        {activeTab === 'strategy' && (
          <div className="w-full lg:h-[min(740px,calc(100dvh_-_205px))] flex">
            <Suspense
              fallback={
                <div className="gorace-glass rounded-[22px] p-8 w-full flex items-center justify-center text-sm text-[#4c5258]">
                  Loading AI Strategy &amp; Telemetry Analysis…
                </div>
              }
            >
              <LazyTuneAiSection
                circuit={selectedCircuit}
                loadedTrack={loadedTrack}
                raceConfig={raceConfig}
                settings={settings}
                driverSkillScore={driverSkillScore}
                analysisVersion={analysisVersion}
                onUpdateSettings={onUpdateSettings}
                onChangeRaceConfig={onChangeRaceConfig}
              />
            </Suspense>
          </div>
        )}

        {/* Sticky Pre-Grid Launch Bar */}
        <LaunchBar
          selectedCircuit={selectedCircuit}
          raceConfig={raceConfig}
          trackLoading={trackLoading}
          trackUnavailable={trackUnavailable}
          onStartRace={onStartRace}
        />
      </div>
    </div>
  );
};
