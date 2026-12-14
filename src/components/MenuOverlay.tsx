import React, { lazy, Suspense, useMemo, useRef, useState } from 'react';
import { Flag, MapPin, Wrench } from 'lucide-react';
import { loadLapRecord } from '../persistence/lapStore';
import {
  CameraMode,
  CircuitMeta,
  LiveryOption,
  RaceConfig,
  TrackData,
} from '../types/racing';
import { LaunchBar } from '../ui/LaunchBar';
import { RaceBriefPanel } from '../ui/RaceBriefPanel';
import { RaceSetupPanel } from '../ui/RaceSetupPanel';
import {
  ControllerPromptBar,
  useControllerBrand,
  useSpatialNavigation,
} from '../ui/spatialNav';
import { TrackPicker } from '../ui/TrackPicker';
import { useDeviceProfile } from '../ui/useDeviceProfile';

const LazyGarageSection = lazy(() =>
  import('./GarageSection').then((m) => ({ default: m.GarageSection }))
);

interface MenuOverlayProps {
  selectedCircuit: CircuitMeta;
  loadedTrack: TrackData | null;
  trackLoading: boolean;
  trackError: string | null;
  cameraMode: CameraMode;
  selectedLivery: LiveryOption;
  raceConfig: RaceConfig;
  tvMode: boolean;
  spatialNavEnabled?: boolean;
  dailyDateKey?: string;
  dailyActive?: boolean;
  onApplyDaily?: () => void;
  onSelectCircuit: (circuit: CircuitMeta) => void;
  onRetryTrack: () => void;
  onStartRace: () => void;
  onOpenHome: () => void;
  onChangeRaceConfig: (cfg: RaceConfig) => void;
  onChangeCamera: (c: CameraMode) => void;
  onChangeLivery: (l: LiveryOption) => void;
}

type PaddockTab = 'setup' | 'circuits' | 'garage';

export const MenuOverlay: React.FC<MenuOverlayProps> = ({
  selectedCircuit,
  loadedTrack,
  trackLoading,
  trackError,
  cameraMode,
  selectedLivery,
  raceConfig,
  tvMode,
  spatialNavEnabled = true,
  dailyDateKey,
  dailyActive = false,
  onApplyDaily,
  onSelectCircuit,
  onRetryTrack,
  onStartRace,
  onOpenHome,
  onChangeRaceConfig,
  onChangeCamera,
  onChangeLivery,
}) => {
  const device = useDeviceProfile();
  const isStackedCompact = device.viewportWidth < 1024 || device.isCompactHeight;
  const [activeTab, setActiveTab] = useState<PaddockTab>(isStackedCompact ? 'circuits' : 'setup');
  const containerRef = useRef<HTMLDivElement | null>(null);
  const controllerBrand = useControllerBrand();

  useSpatialNavigation({
    containerRef,
    enabled: spatialNavEnabled,
    onBack: activeTab === 'garage' ? () => setActiveTab('setup') : onOpenHome,
  });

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
        { id: 'garage', label: 'Garage', Icon: Wrench },
      ] as const)
    : ([
        { id: 'setup', label: 'Race Setup & Circuits', Icon: Flag },
        { id: 'garage', label: '3D Garage', Icon: Wrench },
      ] as const);

  return (
    <div
      ref={containerRef}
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
          {(controllerBrand !== 'keyboard' || tvMode) && (
            <div className="hidden md:flex gorace-glass-lite rounded-full px-3.5 py-1.5 shrink-0">
              <ControllerPromptBar brand={controllerBrand} />
            </div>
          )}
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
                  weather={raceConfig.weather}
                  onOpenHome={onOpenHome}
                />

                <RaceSetupPanel
                  raceConfig={raceConfig}
                  cameraMode={cameraMode}
                  selectedLivery={selectedLivery}
                  dailyDateKey={dailyDateKey}
                  dailyActive={dailyActive}
                  onApplyDaily={onApplyDaily}
                  onChangeRaceConfig={onChangeRaceConfig}
                  onChangeCamera={onChangeCamera}
                  onChangeLivery={onChangeLivery}
                  onOpenGarage={() => setActiveTab('garage')}
                />
              </aside>

              <TrackPicker
                selectedCircuit={selectedCircuit}
                loadedTrack={loadedTrack}
                trackLoading={trackLoading}
                trackError={trackError}
                onSelectCircuit={onSelectCircuit}
                onRetryTrack={onRetryTrack}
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
              />
            </div>
          )}

          {isStackedCompact && effectiveDesktopTab === 'setup' && (
            <div className="gorace-glass rounded-[20px] p-4 sm:p-5 w-full h-full overflow-y-auto gorace-scroll">
              <RaceBriefPanel
                selectedCircuit={selectedCircuit}
                loadedTrack={loadedTrack}
                personalBestMs={personalBestMs}
                weather={raceConfig.weather}
                onOpenHome={onOpenHome}
              />

              <RaceSetupPanel
                raceConfig={raceConfig}
                cameraMode={cameraMode}
                selectedLivery={selectedLivery}
                dailyDateKey={dailyDateKey}
                dailyActive={dailyActive}
                onApplyDaily={onApplyDaily}
                onChangeRaceConfig={onChangeRaceConfig}
                onChangeCamera={onChangeCamera}
                onChangeLivery={onChangeLivery}
                onOpenGarage={() => setActiveTab('garage')}
              />
            </div>
          )}

          {effectiveDesktopTab === 'garage' && (
            <div className="w-full h-full flex min-h-0 overflow-y-auto gorace-scroll">
              <Suspense
                fallback={
                  <div className="gorace-glass rounded-[22px] p-8 w-full flex items-center justify-center text-sm text-[#4c5258]">
                    Loading 3D Repair Garage…
                  </div>
                }
              >
                <LazyGarageSection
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
