import { useCallback, useEffect, useRef, useState } from 'react';
import { HomePage } from './components/HomePage';
import { MenuOverlay } from './components/MenuOverlay';
import { RaceResultsModal } from './components/RaceResultsModal';
import { RacingHud } from './components/RacingHud';
import { SettingsModal } from './components/SettingsModal';
import { CIRCUITS, LIVERIES } from './data/circuits';
import { buildTrackAiAnalysisReport } from './engine/ai/trackLearningAnalyzer';
import { RaceEngine } from './engine/RaceEngine';
import {
  DEFAULT_AI_TUNING,
  DEFAULT_CAR_SETUP,
  loadRaceConfig,
  loadSettings,
  saveRaceConfig,
  saveSettings,
} from './services/settingsStorage';
import {
  CameraMode,
  CircuitMeta,
  GamePhase,
  GameSettings,
  HudTelemetry,
  LiveryOption,
  RaceConfig,
  RaceResultsSummary,
  SteeringSensitivity,
  TimePreset,
  TrackData,
} from './types/racing';

const INITIAL_MONZA = CIRCUITS.find((c) => c.id === 'it-1922') ?? CIRCUITS[0];

const INITIAL_TELEMETRY: HudTelemetry = {
  speedKmh: 0,
  topSpeedKmh: 0,
  gear: 0,
  rpmRatio: 0.2,
  lapNumber: 0,
  totalLaps: 5,
  isOutLap: true,
  currentLapMs: 0,
  lastLapMs: null,
  bestLapMs: null,
  lapInvalid: false,
  sectors: [
    { timeMs: null, delta: 'neutral' },
    { timeMs: null, delta: 'neutral' },
    { timeMs: null, delta: 'neutral' },
  ],
  progressT: 0,
  ghostProgressT: null,
  currentElevationM: 0,
  currentGradePct: 0,
  offTrack: false,
  autopilot: true,
  paused: false,
  ghostEnabled: true,
  muted: false,
  hudHidden: false,
  raceMode: 'grandprix',
  carEra: '2026',
  startLightsCount: -1,
  raceStarted: true,
  playerPosition: 1,
  totalCars: 11,
  standings: [],
  ersEnergy: 100,
  ersActive: false,
  drsAvailable: false,
  drsOpen: false,
  tireCompound: 'Soft',
  tireWear: 100,
  pitting: false,
  pitTimerSec: 0,
  pitStopCount: 0,
  overtakesCount: 0,
  canPitHere: false,
  steerVisualDeg: 0,
  gamepadConnected: false,
  copilotActive: false,
  lapEventSeq: 0,
  lapEventKind: null,
  lapEventTitle: null,
  lapEventSub: null,
  aiLearnedKm: 0,
  aiTelemetry: {
    tireTempC: 86,
    tirePeakWindowPct: 92,
    dirtyAirLossPct: 0,
    slipstreamGainKmh: 0,
    trackRubberPct: 8,
    grooveGripBonusPct: 0.4,
    surfaceDrynessPct: 100,
    lapsToCliff: 8.5,
    pitWindowLabel: 'Laps 3–5',
    engineerBrief: 'Systems green. Build tire temperature smoothly on lap 1.',
    driverSkillScore: 73,
    coachTip: 'Hit clean apexes and unwind steering smoothly.',
    copilotInterventionPct: 0,
    aiInferenceMs: 0.08,
  },
};

export default function App() {
  const canvasMountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<RaceEngine | null>(null);

  const [phase, setPhase] = useState<GamePhase>('home');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [selectedCircuit, setSelectedCircuit] = useState<CircuitMeta>(INITIAL_MONZA);
  const [loadedTrack, setLoadedTrack] = useState<TrackData | null>(null);
  const [steeringSensitivity, setSteeringSensitivity] = useState<SteeringSensitivity>(3);
  const [timePreset, setTimePreset] = useState<TimePreset>('Auto');
  const [cameraMode, setCameraMode] = useState<CameraMode>('Chase');
  const [selectedLivery, setSelectedLivery] = useState<LiveryOption>(LIVERIES[0]);
  const [settings, setSettings] = useState<GameSettings>(() => loadSettings());
  const [raceConfig, setRaceConfig] = useState<RaceConfig>(() => loadRaceConfig());
  const [telemetry, setTelemetry] = useState<HudTelemetry>(INITIAL_TELEMETRY);
  const [finishData, setFinishData] = useState<RaceResultsSummary | null>(null);
  const [analysisVersion, setAnalysisVersion] = useState(0);
  const [contextLost, setContextLost] = useState(false);
  const lastAutoApplyKeyRef = useRef<string>('');
  const driverSkillRef = useRef<number>(telemetry.aiTelemetry.driverSkillScore);
  driverSkillRef.current = telemetry.aiTelemetry.driverSkillScore;

  useEffect(() => {
    const mount = canvasMountRef.current;
    if (!mount) return;

    const initialSettings = loadSettings();
    const initialRaceCfg = loadRaceConfig();

    const engine = new RaceEngine(mount, {
      onTelemetry: (t) => setTelemetry(t),
      onTrackLoaded: (track) => setLoadedTrack(track),
      onRaceFinished: (summary) => {
        setFinishData(summary);
        setAnalysisVersion((v) => v + 1);
        setPhase('results');
      },
      onSettingsSync: (patch) => {
        if (patch.cameraMode !== undefined) setCameraMode(patch.cameraMode);
        if (patch.timePreset !== undefined) setTimePreset(patch.timePreset);
        if (patch.steeringSensitivity !== undefined) {
          setSteeringSensitivity(patch.steeringSensitivity);
        }
        if (patch.phase !== undefined) setPhase(patch.phase);
        if (patch.paused !== undefined) setSettingsOpen(patch.paused);
      },
      onContextLost: (lost) => setContextLost(lost),
    });

    engine.applySettings(initialSettings);
    engine.applyRaceConfig(initialRaceCfg);
    engineRef.current = engine;

    return () => {
      engine.dispose();
      engineRef.current = null;
    };
  }, []);

  const handleSelectCircuit = useCallback((circuit: CircuitMeta) => {
    setSelectedCircuit(circuit);
    void engineRef.current?.selectCircuit(circuit);
  }, []);

  const handleStartRace = useCallback(() => {
    setFinishData(null);
    setSettingsOpen(false);
    engineRef.current?.startRace();
  }, []);

  const handleOpenMenu = useCallback(() => {
    setFinishData(null);
    setSettingsOpen(false);
    engineRef.current?.openMenu();
    setAnalysisVersion((v) => v + 1);
  }, []);

  const handleOpenHome = useCallback(() => {
    setFinishData(null);
    setSettingsOpen(false);
    engineRef.current?.openHome();
  }, []);

  const handleUpdateSettings = useCallback((next: GameSettings) => {
    setSettings(next);
    saveSettings(next);
    engineRef.current?.applySettings(next);
  }, []);

  const handleChangeRaceConfig = useCallback((cfg: RaceConfig) => {
    setRaceConfig(cfg);
    saveRaceConfig(cfg);
    engineRef.current?.applyRaceConfig(cfg);
  }, []);

  const handleChangeSteering = useCallback((s: SteeringSensitivity) => {
    setSteeringSensitivity(s);
    engineRef.current?.setSteeringSensitivity(s);
  }, []);

  const handleChangeTime = useCallback((t: TimePreset) => {
    setTimePreset(t);
    engineRef.current?.setTimePreset(t);
  }, []);

  const handleChangeCamera = useCallback((c: CameraMode) => {
    setCameraMode(c);
    engineRef.current?.setCameraMode(c);
  }, []);

  const handleCycleTime = useCallback(() => {
    const order: TimePreset[] = ['Auto', 'Dawn', 'Day', 'Dusk', 'Night'];
    const next = order[(order.indexOf(timePreset) + 1) % order.length];
    handleChangeTime(next);
  }, [timePreset, handleChangeTime]);

  const handleChangeLivery = useCallback((l: LiveryOption) => {
    setSelectedLivery(l);
    engineRef.current?.setLivery(l);
  }, []);

  const handlePitStop = useCallback(() => {
    engineRef.current?.triggerPitStop();
  }, []);

  const handleToggleMute = useCallback(() => {
    engineRef.current?.toggleMute();
  }, []);

  const handleToggleAutopilot = useCallback(() => {
    engineRef.current?.toggleAutopilot();
  }, []);

  const handleToggleGhost = useCallback(() => {
    engineRef.current?.toggleGhost();
  }, []);

  const handleToggleCopilot = useCallback(() => {
    setSettings((prev) => {
      const next = { ...prev, copilotAssist: !prev.copilotAssist };
      saveSettings(next);
      engineRef.current?.applySettings(next);
      return next;
    });
  }, []);

  const handleAskPitWall = useCallback((query: string) => {
    return engineRef.current?.askPitWall(query) ?? 'Pit wall telemetry offline.';
  }, []);

  const handleTogglePause = useCallback(() => {
    engineRef.current?.togglePause();
  }, []);

  const handleContinueRace = useCallback(() => {
    setSettingsOpen(false);
    engineRef.current?.setPaused(false);
  }, []);

  const handleRestartRace = useCallback(() => {
    setSettingsOpen(false);
    engineRef.current?.setPaused(false);
    engineRef.current?.resetCar();
  }, []);

  const handleTouchInput = useCallback(
    (patch: {
      throttle?: boolean;
      brake?: boolean;
      steerLeft?: boolean;
      steerRight?: boolean;
      ersBoost?: boolean;
      drsToggle?: boolean;
    }) => {
      engineRef.current?.setTouchInput(patch);
    },
    []
  );

  const handleAnalogInput = useCallback(
    (patch: {
      active?: boolean;
      steer?: number;
      throttle?: number;
      brake?: number;
      ersBoost?: boolean;
      drsToggle?: boolean;
    }) => {
      engineRef.current?.setAnalogInput(patch);
    },
    []
  );

  // Hybrid AI Auto-Apply: automatically implement optimal AI & setup when enabled
  useEffect(() => {
    if (!settings.autoApplyAiRecommendations) {
      lastAutoApplyKeyRef.current = '';
      return;
    }
    const track = loadedTrack && loadedTrack.circuit.id === selectedCircuit.id ? loadedTrack : null;
    if (!track) return;

    const applyKey = `${selectedCircuit.id}:${raceConfig.weather}:${raceConfig.totalLaps}:${raceConfig.mode}:${analysisVersion}`;
    if (lastAutoApplyKeyRef.current === applyKey) return;
    lastAutoApplyKeyRef.current = applyKey;

    const report = buildTrackAiAnalysisReport(
      selectedCircuit,
      track,
      raceConfig,
      settings.carSetup,
      settings.aiTuning,
      driverSkillRef.current
    );

    const nextSettings: GameSettings = {
      ...settings,
      carSetup: { ...DEFAULT_CAR_SETUP, ...report.recommendedSetup },
      aiTuning: { ...DEFAULT_AI_TUNING, ...report.recommendedAiTuning },
    };
    setSettings(nextSettings);
    saveSettings(nextSettings);
    engineRef.current?.applySettings(nextSettings);

    if (raceConfig.tireCompound !== report.predictedBestCompound) {
      const nextCfg: RaceConfig = {
        ...raceConfig,
        tireCompound: report.predictedBestCompound,
      };
      setRaceConfig(nextCfg);
      saveRaceConfig(nextCfg);
      engineRef.current?.applyRaceConfig(nextCfg);
    }
  }, [
    settings,
    selectedCircuit,
    loadedTrack,
    raceConfig,
    analysisVersion,
  ]);

  // Enter key starts race from Menu
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code === 'Enter' && phase === 'menu' && !settingsOpen) {
        if (document.activeElement?.tagName === 'BUTTON') return;
        e.preventDefault();
        handleStartRace();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [phase, settingsOpen, handleStartRace]);

  return (
    <main className="relative w-screen h-dvh overflow-hidden bg-[#c8d6e2]">
      {/* Isolated WebGL Canvas Mount */}
      <div ref={canvasMountRef} className="absolute inset-0 w-full h-full" />

      {/* Graceful WebGL context fallback */}
      {contextLost && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#d8dde1]/95 text-[#1a1d20] p-6">
          <div className="max-w-md text-center">
            <h2 className="text-2xl font-light">WebGL Context Paused</h2>
            <p className="mt-2 text-sm text-[#555b62]">
              Graphics context was interrupted by the browser. Waiting for restoration or refresh to resume.
            </p>
          </div>
        </div>
      )}

      {/* Introductory Home Showcase Page */}
      {phase === 'home' && (
        <HomePage
          onEnterPaddock={handleOpenMenu}
          onOrbitDrag={(dx) => engineRef.current?.nudgeHomeOrbit(-dx * 0.008)}
        />
      )}

      {/* Paddock Overlay */}
      {phase === 'menu' && (
        <MenuOverlay
          selectedCircuit={selectedCircuit}
          loadedTrack={loadedTrack}
          steeringSensitivity={steeringSensitivity}
          timePreset={timePreset}
          cameraMode={cameraMode}
          selectedLivery={selectedLivery}
          raceConfig={raceConfig}
          settings={settings}
          driverSkillScore={telemetry.aiTelemetry.driverSkillScore}
          analysisVersion={analysisVersion}
          tvMode={settings.tvMode}
          onSelectCircuit={handleSelectCircuit}
          onStartRace={handleStartRace}
          onOpenHome={handleOpenHome}
          onChangeRaceConfig={handleChangeRaceConfig}
          onUpdateSettings={handleUpdateSettings}
          onChangeSteering={handleChangeSteering}
          onChangeTime={handleChangeTime}
          onChangeCamera={handleChangeCamera}
          onChangeLivery={handleChangeLivery}
        />
      )}

      {/* In-Game Racing HUD */}
      {phase === 'racing' && (
        <RacingHud
          circuit={selectedCircuit}
          loadedTrack={loadedTrack}
          telemetry={telemetry}
          livery={selectedLivery}
          cameraMode={cameraMode}
          timePreset={timePreset}
          settings={settings}
          onTogglePause={handleTogglePause}
          onCycleTime={handleCycleTime}
          onToggleMute={handleToggleMute}
          onToggleAutopilot={handleToggleAutopilot}
          onToggleGhost={handleToggleGhost}
          onToggleCopilot={handleToggleCopilot}
          onAskPitWall={handleAskPitWall}
          onPitStop={handlePitStop}
          onTouchInput={handleTouchInput}
          onAnalogInput={handleAnalogInput}
        />
      )}

      {/* Race Results / Checkered Flag Modal */}
      {phase === 'results' && finishData && (
        <RaceResultsModal
          circuit={selectedCircuit}
          mode={raceConfig.mode}
          summary={finishData}
          bestLapMs={telemetry.bestLapMs}
          onRaceAgain={() => {
            if (raceConfig.mode === 'qualifying') {
              const nextCfg: RaceConfig = { ...raceConfig, mode: 'grandprix' };
              handleChangeRaceConfig(nextCfg);
            }
            handleStartRace();
          }}
          onBackToPaddock={handleOpenMenu}
        />
      )}

      {/* Pause + Car Tuning & Settings Modal (Accessible via Pause Icon / Esc in Race) */}
      {phase === 'racing' && settingsOpen && (
        <SettingsModal
          settings={settings}
          circuit={selectedCircuit}
          loadedTrack={loadedTrack}
          raceConfig={raceConfig}
          cameraMode={cameraMode}
          steeringSensitivity={steeringSensitivity}
          onUpdateSettings={handleUpdateSettings}
          onChangeCamera={handleChangeCamera}
          onChangeSteering={handleChangeSteering}
          onRestartRace={handleRestartRace}
          onBackToPaddock={handleOpenMenu}
          onContinue={handleContinueRace}
        />
      )}
    </main>
  );
}
