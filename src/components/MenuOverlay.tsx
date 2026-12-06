import React, { lazy, Suspense, useMemo, useState } from 'react';
import { Box, Flag, MapPin, SlidersHorizontal } from 'lucide-react';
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
import { useDeviceProfile } from '../ui/useDeviceProfile';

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

type PaddockTab = 'setup' | 'circuits' | 'showroom' | 'strategy';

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
  const device = useDeviceProfile();
  const isStackedCompact = device.viewportWidth < 1024 || device.isCompactHeight;
  const [activeTab, setActiveTab] = useState<PaddockTab>(isStackedCompact ? 'circuits' : 'setup');

  // On desktop two-column view, treat 'circuits' identically to 'setup'
  const effectiveDesktopTab = !isStackedCompact && activeTab === 'circuits' ? 'setup' : activeTab;

  const personalBestMs = useMemo(() => {
    return loadLapRecord(selectedCircuit.id).bestLapMs;
  }, [selectedCircuit.id]);

  const trackUnavailable = Boolean(trackError) && loadedTrack?.circuit.id !== selectedCircuit.id;

  const navTabs = isStackedCompact
    ? ([
        { id: 'circuits', label: 'Circuits', Icon: MapPin },
        { id: 'setup', label: 'Race Setup', Icon: Flag },
        { id: 'showroom', label: '3D Car', Icon: Box },
        { id: 'strategy', label: 'AI Engineer', Icon: SlidersHorizontal },
      ] as const)
    : ([
        { id: 'setup', label: 'Race Setup & Circuits', Icon: Flag },
        { id: 'showroom', label: '3D Car Showroom', Icon: Box },
        { id: 'strategy', label: 'AI Strategy & Engineer', Icon: SlidersHorizontal },
      ] as const);

  return (
    <div
      className={`fixed inset-0 z-20 flex flex-col overflow-hidden pointer-events-auto ${
        tvMode
          ? 'p-6 md:p-10'
          : 'px-[max(10px,env(safe-area-inset-left))] pr-[max(10px,env(safe-area-inset-right))] pt-[max(10px,env(safe-area-inset-top))] pb-[max(10px,env(safe-area-inset-bottom))] sm:p-4 md:p-5'
      }`}
    >
      <div className="w-full max-w-[1560px] h-full mx-auto flex flex-col gap-2.5 sm:gap-3.5 min-h-0">
        {/* Top Paddock Navigation Tabs */}
        <div className="flex items-center justify-between gap-2 shrink-0 overflow-x-auto no-scrollbar">
          <div className="gorace-glass-lite rounded-full p-1 inline-flex items-center gap-1">
            {navTabs.map(({ id, label, Icon }) => {
              const active = effectiveDesktopTab === id;
              return (
                <button
                  key={id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setActiveTab(id)}
                  className={`min-h-[40px] px-3.5 sm:px-4 py-1.5 rounded-full text-[12px] sm:text-[12.5px] font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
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

        {/* Workspace Area: Side-by-side on Desktop; Clean Focused Tab View on Phones/Tablets */}
        <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
          {!isStackedCompact && effectiveDesktopTab === 'setup' && (
            <div className="w-full h-full flex flex-row gap-4 min-h-0">
              <aside className="gorace-glass rounded-[22px] p-5 md:p-6 w-[390px] xl:w-[416px] shrink-0 flex flex-col justify-between overflow-y-auto gorace-scroll">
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

          {isStackedCompact && effectiveDesktopTab === 'circuits' && (
            <div className="w-full h-full flex flex-col min-h-0">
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

          {isStackedCompact && effectiveDesktopTab === 'setup' && (
            <div className="gorace-glass rounded-[20px] p-4 sm:p-5 w-full h-full overflow-y-auto gorace-scroll">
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
            </div>
          )}

          {effectiveDesktopTab === 'showroom' && (
            <div className="w-full h-full flex min-h-0 overflow-y-auto gorace-scroll">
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

          {effectiveDesktopTab === 'strategy' && (
            <div className="w-full h-full flex min-h-0 overflow-y-auto gorace-scroll">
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
        </div>

        {/* Always Pinned Sticky Pre-Grid Launch Bar */}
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
