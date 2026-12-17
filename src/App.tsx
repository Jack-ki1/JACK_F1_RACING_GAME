import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { AppShell } from './app/AppShell';
import { buildQuickRacePreset, saveOnboardingState } from './app/onboardingStore';
import { HomePage } from './components/HomePage';
import { CIRCUITS, LIVERIES } from './data/circuits';
import { RaceEngine } from './engine/RaceEngine';
import { getHudSnapshot } from './ui/hudStore';
import {
  ChampionshipSeason,
  createChampionshipSeason,
  QualiSessionResult,
  recordChampionshipRound,
  simulateQualifyingGrid,
} from './domain/championship';
import {
  buildDailyChallengeConfig,
  parseDailyQueryParam,
  todayUtcYmd,
} from './domain/dailyChallenge';
import type { P2pRaceRoomHandle, P2pRoomStatus, RemotePeerPose } from './input/p2pRaceRoom';
import type { HostBridgeHandle } from './input/webrtcHostBridge';
import type { WebGpuSpikeReport } from './rendering/webgpuSpike';
import { usePWA } from './pwa/usePWA';
import { hydrateLapStoreFromIndexedDb } from './persistence/lapStore';
import { awardRaceCredits } from './persistence/garageStore';
import {
  hydrateSeasonStoreFromIndexedDb,
  loadActiveSeason,
  saveActiveSeason,
} from './persistence/seasonStore';
import {
  loadRaceConfig,
  loadSettings,
  saveRaceConfig,
  saveSettings,
} from './persistence/settingsStore';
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
  TireCompound,
  TrackData,
} from './types/racing';

const LazyMenuOverlay = lazy(() =>
  import('./components/MenuOverlay').then((m) => ({ default: m.MenuOverlay }))
);
const LazyRacingHud = lazy(() =>
  import('./components/RacingHud').then((m) => ({ default: m.RacingHud }))
);
const LazyPerfOverlay = lazy(() =>
  import('./ui/PerfOverlay').then((m) => ({ default: m.PerfOverlay }))
);
const LazySettingsModal = lazy(() =>
  import('./components/SettingsModal').then((m) => ({ default: m.SettingsModal }))
);
const LazyRaceResultsModal = lazy(() =>
  import('./components/RaceResultsModal').then((m) => ({ default: m.RaceResultsModal }))
);
const LazyHandlingLabOverlay = lazy(() =>
  import('./ui/HandlingLabOverlay').then((m) => ({ default: m.HandlingLabOverlay }))
);
const LazyPhoneControllerView = lazy(() =>
  import('./ui/PhoneControllerView').then((m) => ({ default: m.PhoneControllerView }))
);
const LazyMultiplayerRoomModal = lazy(() =>
  import('./ui/MultiplayerRoomModal').then((m) => ({ default: m.MultiplayerRoomModal }))
);

const IS_PHONE_PAD =
  typeof window !== 'undefined' && window.location.pathname.replace(/\/+$/, '') === '/pad';

const LAB_ENABLED =
  typeof window !== 'undefined' &&
  new URLSearchParams(window.location.search).get('lab') === '1';

const PERF_ENABLED =
  typeof window !== 'undefined' &&
  new URLSearchParams(window.location.search).get('perf') === '1';

const GPU_SPIKE_ENABLED =
  typeof window !== 'undefined' &&
  new URLSearchParams(window.location.search).get('gpu') === '1';

const INITIAL_DAILY_KEY =
  typeof window !== 'undefined' ? parseDailyQueryParam(window.location.search) : null;

const INITIAL_P2P_CODE =
  typeof window !== 'undefined'
    ? (new URLSearchParams(window.location.search).get('p2p') ?? '').trim().toUpperCase().slice(0, 6)
    : '';

const INITIAL_MONZA = CIRCUITS.find((c) => c.id === 'it-1922') ?? CIRCUITS[0];

const INITIAL_TELEMETRY: HudTelemetry = {
  speedKmh: 0,
  topSpeedKmh: 0,
  gear: 0,
  rpmRatio: 0.2,
  lapNumber: 0,
  totalLaps: 3,
  isOutLap: true,
  currentLapMs: 0,
  lastLapMs: null,
  bestLapMs: null,
  lapDeltaMs: null,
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
  paused: false,
  ghostEnabled: false,
  muted: false,
  hudHidden: false,
  raceMode: 'grandprix',
  carEra: '2026',
  startLightsCount: -1,
  raceStarted: true,
  reactionTimeMs: null,
  jumpStart: false,
  playerPosition: 1,
  totalCars: 11,
  standings: [],
  ersEnergy: 100,
  ersActive: false,
  ersAllowed: true,
  ersLabel: 'ERS',
  drsAvailable: false,
  drsOpen: false,
  drsAllowed: true,
  tireCompound: 'Soft',
  tireWear: 100,
  pitting: false,
  pitLimiterActive: false,
  pitSpeedKmh: 80,
  pitTimerSec: 0,
  pitStopCount: 0,
  overtakesCount: 0,
  canPitHere: false,
  steerVisualDeg: 0,
  gamepadConnected: false,
  flagState: 'GREEN',
  blueFlagWarning: false,
  trackLimitWarnings: 0,
  penaltySeconds: 0,
  damagePct: 0,
  punctureRisk: false,
  performanceMode: false,
  trackStatus: 'ready',
  criticalAlert: null,
  lapEventSeq: 0,
  lapEventKind: null,
  lapEventTitle: null,
  lapEventSub: null,
  liveTelemetry: {
    tireTempC: 86,
    tirePeakWindowPct: 92,
    dirtyAirLossPct: 0,
    slipstreamGainKmh: 0,
    trackRubberPct: 8,
    grooveGripBonusPct: 0.4,
    surfaceDrynessPct: 100,
  },
};

export default function App() {
  if (IS_PHONE_PAD) {
    return (
      <Suspense fallback={null}>
        <LazyPhoneControllerView />
      </Suspense>
    );
  }
  return <MainGameApp />;
}

function getInitialSettingsWithOsPref(): GameSettings {
  const s = loadSettings();
  if (typeof window !== 'undefined') {
    const hasSaved = Boolean(window.localStorage?.getItem('jackrace_settings_v2'));
    if (!hasSaved && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      return { ...s, reducedMotion: true };
    }
  }
  return s;
}

function MainGameApp() {
  const initialDaily = INITIAL_DAILY_KEY ? buildDailyChallengeConfig(INITIAL_DAILY_KEY) : null;
  const todayDailyKey = todayUtcYmd();

  const canvasMountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<RaceEngine | null>(null);
  const padHostRef = useRef<HostBridgeHandle | null>(null);
  const p2pRoomRef = useRef<P2pRaceRoomHandle | null>(null);

  const [phase, setPhase] = useState<GamePhase>(
    initialDaily || /^[A-Z0-9]{6}$/.test(INITIAL_P2P_CODE) ? 'menu' : 'home'
  );
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [controlsModalOpen, setControlsModalOpen] = useState(false);
  const [p2pModalOpen, setP2pModalOpen] = useState(() => /^[A-Z0-9]{6}$/.test(INITIAL_P2P_CODE));
  const [p2pDriverTag, setP2pDriverTag] = useState('JACK');
  const [p2pRoomCode, setP2pRoomCode] = useState<string | null>(null);
  const [p2pRole, setP2pRole] = useState<'host' | 'guest' | null>(null);
  const [p2pStatus, setP2pStatus] = useState<P2pRoomStatus | null>(null);
  const [p2pDetail, setP2pDetail] = useState<string | null>(null);
  const [remotePeer, setRemotePeer] = useState<RemotePeerPose | null>(null);
  const [quickRaceBusy, setQuickRaceBusy] = useState(false);
  const [selectedCircuit, setSelectedCircuit] = useState<CircuitMeta>(
    initialDaily?.circuit ?? INITIAL_MONZA
  );
  const [loadedTrack, setLoadedTrack] = useState<TrackData | null>(null);
  const [trackLoading, setTrackLoading] = useState(true);
  const [trackError, setTrackError] = useState<string | null>(null);
  const [steeringSensitivity, setSteeringSensitivity] = useState<SteeringSensitivity>(3);
  const [cameraMode, setCameraMode] = useState<CameraMode>('Chase');
  const [selectedLivery, setSelectedLivery] = useState<LiveryOption>(LIVERIES[0]);
  const [settings, setSettings] = useState<GameSettings>(() => getInitialSettingsWithOsPref());
  const [raceConfig, setRaceConfig] = useState<RaceConfig>(() =>
    initialDaily?.raceConfig ?? loadRaceConfig()
  );
  const [activeDailyKey, setActiveDailyKey] = useState<string | null>(INITIAL_DAILY_KEY);
  const [padRoomCode, setPadRoomCode] = useState<string | null>(null);
  const [padStatus, setPadStatus] = useState<'waiting' | 'connecting' | 'connected' | 'closed' | null>(null);
  const [tvBannerDismissed, setTvBannerDismissed] = useState(false);

  const telemetryRef = useRef<HudTelemetry>(INITIAL_TELEMETRY);
  const [finishData, setFinishData] = useState<RaceResultsSummary | null>(null);
  const [qualifyingResult, setQualifyingResult] = useState<QualiSessionResult | null>(null);
  const [activeSeason, setActiveSeason] = useState<ChampionshipSeason | null>(() => loadActiveSeason());
  const weekendStageRef = useRef<'qualifying' | 'race'>('race');
  const raceConfigRef = useRef<RaceConfig>(raceConfig);
  raceConfigRef.current = raceConfig;
  const loadedTrackRef = useRef<TrackData | null>(loadedTrack);
  loadedTrackRef.current = loadedTrack;
  const selectedCircuitRef = useRef<CircuitMeta>(selectedCircuit);
  selectedCircuitRef.current = selectedCircuit;
  const selectedLiveryRef = useRef<LiveryOption>(selectedLivery);
  selectedLiveryRef.current = selectedLivery;
  const qualifyingPosRef = useRef<number | undefined>(undefined);
  const [contextLost, setContextLost] = useState(false);
  const [isPortrait, setIsPortrait] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth < window.innerHeight : false
  );
  const [showTvSuggest, setShowTvSuggest] = useState(false);
  const [gpuReport, setGpuReport] = useState<WebGpuSpikeReport | null>(null);
  const [gpuDismissed, setGpuDismissed] = useState(false);

  const pwaControls = usePWA({ racing: phase === 'racing' });

  useEffect(() => {
    if (!GPU_SPIKE_ENABLED) return;
    let active = true;
    void import('./rendering/webgpuSpike').then(({ runWebGpuSpike }) =>
      runWebGpuSpike().then((report) => {
        if (active) setGpuReport(report);
      })
    );
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    void hydrateLapStoreFromIndexedDb();
    void hydrateSeasonStoreFromIndexedDb().then((season) => {
      if (season) setActiveSeason(season);
    });
    return () => {
      padHostRef.current?.close();
      padHostRef.current = null;
      p2pRoomRef.current?.close();
      p2pRoomRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const coarse = window.matchMedia?.('(pointer: coarse)').matches ?? false;
    setShowTvSuggest(!coarse && window.innerWidth >= 1440 && !settings.tvMode && !tvBannerDismissed);
  }, [settings.tvMode, tvBannerDismissed]);

  useEffect(() => {
    const updateOrientation = () => {
      const w = window.visualViewport?.width ?? window.innerWidth;
      const h = window.visualViewport?.height ?? window.innerHeight;
      setIsPortrait(w < h);
    };
    updateOrientation();
    window.addEventListener('resize', updateOrientation);
    window.addEventListener('orientationchange', updateOrientation);
    window.visualViewport?.addEventListener('resize', updateOrientation);
    return () => {
      window.removeEventListener('resize', updateOrientation);
      window.removeEventListener('orientationchange', updateOrientation);
      window.visualViewport?.removeEventListener('resize', updateOrientation);
    };
  }, []);

  useEffect(() => {
    if (phase === 'racing' && isPortrait && engineRef.current) {
      engineRef.current.setPaused(true);
    }
  }, [phase, isPortrait]);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const viewportMeta = document.querySelector('meta[name="viewport"]');
    if (!viewportMeta) return;
    viewportMeta.setAttribute(
      'content',
      phase === 'racing'
        ? 'width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no, viewport-fit=cover'
        : 'width=device-width, initial-scale=1.0, viewport-fit=cover'
    );
  }, [phase]);

  useEffect(() => {
    const mount = canvasMountRef.current;
    if (!mount) return;

    const initialSettings = getInitialSettingsWithOsPref();
    const initialRaceCfg = initialDaily?.raceConfig ?? loadRaceConfig();

    const engine = new RaceEngine(mount, {
      onTelemetry: (t) => {
        telemetryRef.current = t;
      },
      onTrackLoaded: (track) => {
        setLoadedTrack(track);
        setTrackLoading(false);
        setTrackError(null);
      },
      onTrackLoadState: (loading, error) => {
        setTrackLoading(loading);
        setTrackError(error);
      },
      onRaceFinished: (summary) => {
        const cfg = raceConfigRef.current;
        const trk = loadedTrackRef.current;
        if (weekendStageRef.current === 'qualifying') {
          const qRes = simulateQualifyingGrid({
            circuitId: trk?.circuit.id ?? selectedCircuitRef.current.id,
            trackLengthM: trk?.totalLength ?? selectedCircuitRef.current.lengthKm * 1000,
            difficulty: cfg.difficulty,
            weather: cfg.weather,
            sessionSeed: cfg.seed ?? 2026,
            playerBestQualiMs: summary.lapTimeMs,
            playerColor: selectedLiveryRef.current.primary,
          });
          qualifyingPosRef.current = qRes.playerPosition;
          setQualifyingResult(qRes);
          setFinishData({ ...summary, qualifyingPosition: qRes.playerPosition });
          setPhase('results');
          return;
        }

        if (cfg.mode === 'grandprix' && cfg.championshipRounds) {
          setActiveSeason((prev) => {
            const season =
              prev && !prev.completed && prev.totalRounds === cfg.championshipRounds
                ? prev
                : createChampionshipSeason({
                    rounds: cfg.championshipRounds!,
                    seed: cfg.seed ?? 2026,
                    carEra: cfg.carEra,
                    difficulty: cfg.difficulty,
                    weather: cfg.weather,
                    assistPreset: cfg.assistPreset,
                    playerColor: selectedLiveryRef.current.primary,
                  });
            const updated = recordChampionshipRound(season, summary.standings, {
              qualifyingPosition: qualifyingPosRef.current,
            });
            saveActiveSeason(updated);
            return updated;
          });
        }

        const playerStanding = summary.standings.find((s) => s.isPlayer);
        const sessionBest = getHudSnapshot().bestLapMs ?? telemetryRef.current.bestLapMs;
        const creditAward = awardRaceCredits({
          position: playerStanding?.position ?? 1,
          totalCars: Math.max(1, summary.standings.length || 1),
          fastestLap: Boolean(summary.lapTimeMs && sessionBest && summary.lapTimeMs <= sessionBest),
          overtakes: summary.overtakes ?? 0,
          cleanRace: (summary.penaltySeconds ?? 0) === 0 && (summary.damagePct ?? 0) < 10,
          isGrandPrix: cfg.mode === 'grandprix',
        });

        setQualifyingResult(null);
        setFinishData({
          ...summary,
          qualifyingPosition: qualifyingPosRef.current,
          creditsEarned: creditAward.breakdown.total,
          creditsBreakdown: {
            base: creditAward.breakdown.finishBonus,
            positionBonus: creditAward.breakdown.overtakesBonus,
            fastestLapBonus: creditAward.breakdown.fastestLapBonus,
            cleanRaceBonus: creditAward.breakdown.cleanBonus,
          },
        });
        saveOnboardingState({ hasCompletedSession: true });
        setPhase('results');
      },
      onSettingsSync: (patch) => {
        if (patch.cameraMode !== undefined) setCameraMode(patch.cameraMode);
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
    if (initialDaily?.circuit && engine.getCurrentCircuitId() !== initialDaily.circuit.id) {
      void engine.selectCircuit(initialDaily.circuit);
    }
    if (initialDaily) {
      engine.setDailyChallengeActive(true);
      engine.openMenu();
    }
    engineRef.current = engine;

    return () => {
      engine.dispose();
      engineRef.current = null;
    };
  }, []);

  useEffect(() => {
    engineRef.current?.setDailyChallengeActive(Boolean(activeDailyKey));
  }, [activeDailyKey]);

  const handleSelectCircuit = useCallback((circuit: CircuitMeta) => {
    setActiveDailyKey(null);
    setSelectedCircuit(circuit);
    setTrackLoading(true);
    setTrackError(null);
    void engineRef.current?.selectCircuit(circuit);
  }, []);

  const handleApplyDailyChallenge = useCallback(() => {
    const desc = buildDailyChallengeConfig(todayDailyKey);
    setActiveDailyKey(desc.dateKey);
    setRaceConfig(desc.raceConfig);
    saveRaceConfig(desc.raceConfig);
    engineRef.current?.applyRaceConfig(desc.raceConfig);
    if (selectedCircuitRef.current.id !== desc.circuit.id) {
      setSelectedCircuit(desc.circuit);
      setTrackLoading(true);
      setTrackError(null);
      void engineRef.current?.selectCircuit(desc.circuit);
    }
  }, [todayDailyKey]);

  const handleStartPadHost = useCallback(() => {
    padHostRef.current?.close();
    setPadStatus('waiting');
    void import('./input/webrtcHostBridge').then(({ createWebRtcHostBridge }) => {
      const bridge = createWebRtcHostBridge({
        onStatus: (st) => setPadStatus(st),
        onPacket: (pkt) => {
          engineRef.current?.setAnalogInput({
            active: Math.abs(pkt.steer) > 0.01 || pkt.throttle > 0.01 || pkt.brake > 0.01,
            steer: pkt.steer,
            throttle: pkt.throttle,
            brake: pkt.brake,
            ersBoost: pkt.ersBoost,
            drsToggle: pkt.drsToggle,
          });
        },
      });
      padHostRef.current = bridge;
      setPadRoomCode(bridge.roomCode);
    });
  }, []);

  const handleStopPadHost = useCallback(() => {
    padHostRef.current?.close();
    padHostRef.current = null;
    setPadRoomCode(null);
    setPadStatus(null);
  }, []);

  const handleOpenP2pRoom = useCallback(
    (mode: 'host' | 'join', code?: string) => {
      p2pRoomRef.current?.close();
      setP2pStatus('waiting');
      setP2pDetail(null);
      setRemotePeer(null);
      const tag = p2pDriverTag.trim() || 'JACK';
      void import('./input/p2pRaceRoom').then(({ createP2pRaceRoom }) => {
        const room = createP2pRaceRoom({
          mode,
          roomCode: code,
          circuitId: selectedCircuitRef.current.id,
          driverTag: tag,
          onStatus: (st, detail) => {
            setP2pStatus(st);
            setP2pDetail(detail ?? null);
          },
          onRemotePose: (pose) => setRemotePeer(pose),
          onRoomMeta: (meta) => {
            if (mode === 'join' && meta.circuitId && meta.circuitId !== selectedCircuitRef.current.id) {
              const target = CIRCUITS.find((c) => c.id === meta.circuitId);
              if (target) handleSelectCircuit(target);
            }
          },
        });
        p2pRoomRef.current = room;
        setP2pRoomCode(room.roomCode);
        setP2pRole(room.role);
      });
    },
    [handleSelectCircuit, p2pDriverTag]
  );

  const handleLeaveP2pRoom = useCallback(() => {
    p2pRoomRef.current?.close();
    p2pRoomRef.current = null;
    setP2pRoomCode(null);
    setP2pRole(null);
    setP2pStatus(null);
    setP2pDetail(null);
    setRemotePeer(null);
  }, []);

  useEffect(() => {
    if (p2pStatus !== 'connected' || phase !== 'racing') return;
    const id = window.setInterval(() => {
      const t = telemetryRef.current;
      p2pRoomRef.current?.sendPose({
        driverTag: p2pDriverTag.trim() || 'JACK',
        progressT: t.progressT,
        speedKmh: t.speedKmh,
        lapNumber: t.lapNumber,
        carEra: raceConfigRef.current.carEra,
        circuitId: selectedCircuitRef.current.id,
      });
    }, 66);
    return () => window.clearInterval(id);
  }, [p2pStatus, phase, p2pDriverTag]);

  const handleRetryTrack = useCallback(() => {
    setTrackLoading(true);
    setTrackError(null);
    void engineRef.current?.retryCurrentCircuit();
  }, []);

  const requestLandscapeLock = useCallback(() => {
    try {
      const ori = window.screen?.orientation as
        | (ScreenOrientation & { lock?: (orientation: string) => Promise<void> })
        | undefined;
      void ori?.lock?.('landscape')?.catch(() => {});
    } catch {
      // Orientation lock is best-effort in browsers/iframes
    }
  }, []);

  const launchSessionForCircuit = useCallback(
    (cfg: RaceConfig, forceRaceStage = false) => {
      const engine = engineRef.current;
      if (!engine) return;
      requestLandscapeLock();
      setFinishData(null);
      setQualifyingResult(null);
      setSettingsOpen(false);
      setControlsModalOpen(false);
      saveOnboardingState({ lastPlayedCircuitId: selectedCircuitRef.current.id });

      if (!forceRaceStage && cfg.mode === 'grandprix' && cfg.qualifyingEnabled) {
        weekendStageRef.current = 'qualifying';
        qualifyingPosRef.current = undefined;
        engine.applyRaceConfig({ ...cfg, mode: 'timetrial', totalLaps: 3 });
        engine.setQualifiedGridSlot(0);
        engine.startRace();
      } else {
        weekendStageRef.current = 'race';
        engine.applyRaceConfig(cfg);
        if (!forceRaceStage) {
          qualifyingPosRef.current = undefined;
          engine.setQualifiedGridSlot(0);
        }
        engine.startRace();
      }
    },
    [requestLandscapeLock]
  );

  const handleStartRace = useCallback(() => {
    const engine = engineRef.current;
    if (!engine) return;
    if (raceConfig.mode === 'grandprix' && raceConfig.championshipRounds) {
      let season = activeSeason;
      if (!season || season.completed || season.totalRounds !== raceConfig.championshipRounds) {
        season = createChampionshipSeason({
          rounds: raceConfig.championshipRounds,
          seed: raceConfig.seed ?? 2026,
          carEra: raceConfig.carEra,
          difficulty: raceConfig.difficulty,
          weather: raceConfig.weather,
          assistPreset: raceConfig.assistPreset,
          playerColor: selectedLivery.primary,
        });
        setActiveSeason(season);
        saveActiveSeason(season);
      }
      const roundCircuitId = season.circuitIds[season.currentRoundIndex] ?? selectedCircuit.id;
      const roundCircuit = CIRCUITS.find((c) => c.id === roundCircuitId);
      if (roundCircuit && engine.getCurrentCircuitId() !== roundCircuit.id) {
        setSelectedCircuit(roundCircuit);
        setTrackLoading(true);
        void engine.selectCircuit(roundCircuit).then(() => {
          launchSessionForCircuit(raceConfig, false);
        });
        return;
      }
    }
    launchSessionForCircuit(raceConfig, false);
  }, [activeSeason, launchSessionForCircuit, raceConfig, selectedCircuit.id, selectedLivery.primary]);

  const handleStartGridFromQuali = useCallback(() => {
    const engine = engineRef.current;
    if (!engine || !qualifyingResult) return;
    engine.setQualifiedGridSlot(qualifyingResult.playerGridSlot);
    engine.setQualifyingOrder(qualifyingResult.entries.filter((entry) => !entry.isPlayer).map((entry) => entry.id));
    launchSessionForCircuit(raceConfig, true);
  }, [launchSessionForCircuit, qualifyingResult, raceConfig]);

  const handleNextSeasonRound = useCallback(async () => {
    const engine = engineRef.current;
    if (!engine || !activeSeason || activeSeason.completed) return;
    const nextId = activeSeason.circuitIds[activeSeason.currentRoundIndex];
    const nextCircuit = CIRCUITS.find((c) => c.id === nextId);
    if (!nextCircuit) return;
    setSelectedCircuit(nextCircuit);
    setTrackLoading(true);
    setTrackError(null);
    await engine.selectCircuit(nextCircuit);
    launchSessionForCircuit(raceConfig, false);
  }, [activeSeason, launchSessionForCircuit, raceConfig]);

  const handleQuickRace = useCallback(async () => {
    const engine = engineRef.current;
    if (!engine || quickRaceBusy) return;
    requestLandscapeLock();
    weekendStageRef.current = 'race';
    qualifyingPosRef.current = undefined;
    setQualifyingResult(null);
    setQuickRaceBusy(true);
    try {
      const preset = buildQuickRacePreset(settings);
      const nextSettings: GameSettings = {
        ...settings,
        ...preset.settingsPatch,
      };
      setSelectedCircuit(preset.circuit);
      setSelectedLivery(preset.livery);
      setRaceConfig(preset.raceConfig);
      setSettings(nextSettings);
      saveRaceConfig(preset.raceConfig);
      saveSettings(nextSettings);
      saveOnboardingState({
        hasLaunchedQuickRace: true,
        lastPlayedCircuitId: preset.circuit.id,
      });

      engine.setLivery(preset.livery);
      engine.applySettings(nextSettings);
      engine.applyRaceConfig(preset.raceConfig);
      engine.setQualifiedGridSlot(0);

      if (engine.getCurrentCircuitId() !== preset.circuit.id || !loadedTrack) {
        await engine.selectCircuit(preset.circuit);
      }

      setFinishData(null);
      setSettingsOpen(false);
      setControlsModalOpen(false);
      engine.startRace();
    } finally {
      setQuickRaceBusy(false);
    }
  }, [loadedTrack, quickRaceBusy, requestLandscapeLock, settings]);

  const handleOpenMenu = useCallback(() => {
    setFinishData(null);
    setSettingsOpen(false);
    setControlsModalOpen(false);
    engineRef.current?.openMenu();
  }, []);

  const handleOpenHome = useCallback(() => {
    setFinishData(null);
    setSettingsOpen(false);
    setControlsModalOpen(false);
    engineRef.current?.openHome();
  }, []);

  const handleUpdateSettings = useCallback((next: GameSettings) => {
    setSettings(next);
    saveSettings(next);
    engineRef.current?.applySettings(next);
  }, []);

  const handleChangeRaceConfig = useCallback((cfg: RaceConfig) => {
    setActiveDailyKey(null);
    setRaceConfig(cfg);
    saveRaceConfig(cfg);
    engineRef.current?.applyRaceConfig(cfg);
  }, []);

  const handleApplyImportedBundle = useCallback((nextSettings: GameSettings, nextRaceCfg: RaceConfig) => {
    setSettings(nextSettings);
    setRaceConfig(nextRaceCfg);
    saveSettings(nextSettings);
    saveRaceConfig(nextRaceCfg);
    engineRef.current?.applySettings(nextSettings);
    engineRef.current?.applyRaceConfig(nextRaceCfg);
  }, []);

  const handleChangeSteering = useCallback((s: SteeringSensitivity) => {
    setSteeringSensitivity(s);
    engineRef.current?.setSteeringSensitivity(s);
  }, []);

  const handleChangeCamera = useCallback((c: CameraMode) => {
    setCameraMode(c);
    engineRef.current?.setCameraMode(c);
  }, []);

  const handleCycleCamera = useCallback(() => {
    const order: CameraMode[] = ['Chase', 'Nose', 'Deep', 'Overhead'];
    const next = order[(order.indexOf(cameraMode) + 1) % order.length];
    handleChangeCamera(next);
  }, [cameraMode, handleChangeCamera]);

  const handleChangeLivery = useCallback((l: LiveryOption) => {
    setSelectedLivery(l);
    engineRef.current?.setLivery(l);
  }, []);

  const handlePitStop = useCallback(() => {
    engineRef.current?.triggerPitStop();
  }, []);

  const handleFlashback = useCallback(() => {
    engineRef.current?.triggerFlashback(4);
  }, []);

  const handleSelectPitCompound = useCallback((compound: TireCompound) => {
    engineRef.current?.setNextPitCompound(compound);
  }, []);

  const handleToggleMute = useCallback(() => {
    engineRef.current?.toggleMute();
  }, []);

  const handleRestoreHud = useCallback(() => {
    engineRef.current?.setHudHidden(false);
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

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code === 'Enter' && phase === 'menu' && !settingsOpen && !controlsModalOpen) {
        if (document.activeElement?.tagName === 'BUTTON') return;
        if (trackLoading || trackError) return;
        e.preventDefault();
        handleStartRace();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [phase, settingsOpen, controlsModalOpen, trackLoading, trackError, handleStartRace]);

  const replayRec = engineRef.current?.getReplayRecorder();

  return (
    <AppShell
      reducedMotion={settings.reducedMotion}
      highContrastHud={settings.highContrastHud}
      isPortrait={isPortrait}
      isOnline={pwaControls.isOnline}
      swUpdateReady={pwaControls.updateReady}
      onApplySwUpdate={pwaControls.applySwUpdate}
      contextLost={contextLost}
      onRetryContext={() => window.location.reload()}
    >
      {/* Isolated WebGL Canvas Mount */}
      <div ref={canvasMountRef} className="absolute inset-0 w-full h-full" />

      {/* Optional ?perf=1 Live Render & Sim Telemetry Overlay */}
      {PERF_ENABLED && (
        <Suspense fallback={null}>
          <LazyPerfOverlay />
        </Suspense>
      )}

      {/* Optional ?lab=1 Live Handling Lab Overlay */}
      {LAB_ENABLED && (
        <Suspense fallback={null}>
          <LazyHandlingLabOverlay engine={engineRef.current} />
        </Suspense>
      )}

      {/* Optional ?gpu=1 WebGPU vs WebGL2 Diagnostic */}
      {GPU_SPIKE_ENABLED && gpuReport && !gpuDismissed && (
        <div className="fixed bottom-3 left-3 z-40 max-w-sm rounded-xl bg-black/85 text-white p-3 text-[11px] leading-snug shadow-xl border border-white/15 pointer-events-auto">
          <div className="flex items-center justify-between gap-2 mb-1 font-semibold">
            <span>WebGPU Diagnostic</span>
            <button
              type="button"
              onClick={() => setGpuDismissed(true)}
              className="px-1.5 py-0.5 rounded bg-white/15 hover:bg-white/25 cursor-pointer"
            >
              ×
            </button>
          </div>
          <div>
            WebGPU: {gpuReport.webgpuSupported ? `${gpuReport.adapterDescription} (${String(gpuReport.webgpuMiniPassMs)} ms)` : 'Unavailable'} · WebGL2: {gpuReport.webgl2Supported ? `${String(gpuReport.webgl2MiniPassMs)} ms` : 'Unavailable'}
          </div>
          <div className="mt-1 text-white/75">{gpuReport.recommendation}</div>
        </div>
      )}

      {/* Large-Screen Couch / TV Suggestion Banner (Paddock only) */}
      {showTvSuggest && phase === 'menu' && !settingsOpen && !controlsModalOpen && (
        <div className="fixed bottom-4 right-4 z-30 gorace-glass-lite rounded-xl px-3.5 py-2 flex items-center gap-2.5 text-[12px] text-[#0f172a] shadow-xl pointer-events-auto">
          <span className="font-medium text-[#334155]">Large display</span>
          <button
            type="button"
            onClick={() => {
              const next: GameSettings = {
                ...settings,
                tvMode: true,
                hudLayout: {
                  ...settings.hudLayout,
                  tvSafeMarginPct: Math.max(4, settings.hudLayout.tvSafeMarginPct),
                  hudScale: 1.1,
                },
              };
              handleUpdateSettings(next);
              setTvBannerDismissed(true);
            }}
            className="min-h-[34px] px-3 py-1 rounded-lg bg-[#0f172a] text-white font-semibold text-[11.5px] cursor-pointer hover:bg-slate-800"
          >
            TV Mode
          </button>
          <button
            type="button"
            onClick={() => {
              handleStartPadHost();
              setTvBannerDismissed(true);
            }}
            className="min-h-[34px] px-3 py-1 rounded-lg bg-white/80 hover:bg-white border border-slate-900/12 text-[#0f172a] font-medium text-[11.5px] cursor-pointer"
          >
            Pair Phone
          </button>
          <button
            type="button"
            aria-label="Dismiss large screen prompt"
            onClick={() => setTvBannerDismissed(true)}
            className="min-w-[32px] min-h-[32px] rounded-lg hover:bg-white/70 text-[#475569] hover:text-[#0f172a] font-semibold cursor-pointer"
          >
            ×
          </button>
        </div>
      )}

      {/* Introductory Home Showcase Page */}
      {phase === 'home' && (
        <HomePage
          onQuickRace={() => void handleQuickRace()}
          onEnterPaddock={handleOpenMenu}
          onOrbitDrag={(dx) => engineRef.current?.nudgeHomeOrbit(-dx * 0.008)}
          quickRaceBusy={quickRaceBusy}
        />
      )}

      {/* Paddock Overlay */}
      {phase === 'menu' && (
        <Suspense fallback={null}>
          <LazyMenuOverlay
            selectedCircuit={selectedCircuit}
            loadedTrack={loadedTrack}
            trackLoading={trackLoading}
            trackError={trackError}
            cameraMode={cameraMode}
            selectedLivery={selectedLivery}
            raceConfig={raceConfig}
            tvMode={settings.tvMode}
            spatialNavEnabled={!settingsOpen && !controlsModalOpen && !p2pModalOpen}
            dailyDateKey={todayDailyKey}
            dailyActive={Boolean(activeDailyKey)}
            onApplyDaily={handleApplyDailyChallenge}
            onSelectCircuit={handleSelectCircuit}
            onRetryTrack={handleRetryTrack}
            onStartRace={handleStartRace}
            onOpenHome={handleOpenHome}
            onOpenControls={() => setControlsModalOpen(true)}
            onOpenMultiplayer={() => setP2pModalOpen(true)}
            p2pConnected={p2pStatus === 'connected'}
            onChangeRaceConfig={handleChangeRaceConfig}
            onChangeCamera={handleChangeCamera}
            onChangeLivery={handleChangeLivery}
            onGarageOpenChange={(open) => engineRef.current?.setExternalPause(open)}
          />
        </Suspense>
      )}

      {/* In-Game Racing HUD */}
      {phase === 'racing' && (
        <Suspense fallback={null}>
          <LazyRacingHud
            circuit={selectedCircuit}
            loadedTrack={loadedTrack}
            livery={selectedLivery}
            cameraMode={cameraMode}
            weather={raceConfig.weather}
            settings={settings}
            onTogglePause={handleTogglePause}
            onCycleCamera={handleCycleCamera}
            onToggleMute={handleToggleMute}
            onRestoreHud={handleRestoreHud}
            onPitStop={handlePitStop}
            onFlashback={handleFlashback}
            onSelectPitCompound={handleSelectPitCompound}
            onTouchInput={handleTouchInput}
            onAnalogInput={handleAnalogInput}
            remotePeer={p2pStatus === 'connected' ? remotePeer : null}
          />
        </Suspense>
      )}

      {/* Lazy-Loaded Race Results / Replay Scrubber Modal */}
      {phase === 'results' && finishData && (
        <Suspense fallback={null}>
          <LazyRaceResultsModal
            circuit={selectedCircuit}
            loadedTrack={loadedTrack}
            mode={raceConfig.mode}
            carEra={raceConfig.carEra}
            weather={raceConfig.weather}
            dailyDateKey={activeDailyKey}
            summary={finishData}
            bestLapMs={getHudSnapshot().bestLapMs ?? telemetryRef.current.bestLapMs}
            replayFrames={replayRec?.frames}
            replayIncidents={replayRec?.incidents}
            replayBookmarks={replayRec?.bookmarks}
            replayMetadata={replayRec?.metadata}
            qualifyingResult={qualifyingResult}
            championshipSeason={
              raceConfig.mode === 'grandprix' && raceConfig.championshipRounds ? activeSeason : null
            }
            onStartGridFromQuali={handleStartGridFromQuali}
            onNextRound={() => void handleNextSeasonRound()}
            onRaceAgain={() => launchSessionForCircuit(raceConfig, true)}
            onBackToPaddock={handleOpenMenu}
          />
        </Suspense>
      )}

      {/* Lazy-Loaded Pause / Controls Modal (accessible in Race OR from Home/Paddock Controls button) */}
      {((phase === 'racing' && settingsOpen) || ((phase === 'home' || phase === 'menu') && controlsModalOpen)) && (
        <Suspense fallback={null}>
          <LazySettingsModal
            settings={settings}
            circuit={selectedCircuit}
            raceConfig={raceConfig}
            cameraMode={cameraMode}
            steeringSensitivity={steeringSensitivity}
            inRace={phase === 'racing'}
            performanceMode={getHudSnapshot().performanceMode ?? telemetryRef.current.performanceMode}
            pwaControls={pwaControls}
            padRoomCode={padRoomCode}
            padStatus={padStatus}
            onStartPadHost={handleStartPadHost}
            onStopPadHost={handleStopPadHost}
            onUpdateSettings={handleUpdateSettings}
            onApplyImportedBundle={handleApplyImportedBundle}
            onChangeCamera={handleChangeCamera}
            onChangeSteering={handleChangeSteering}
            onRestartRace={handleRestartRace}
            onBackToPaddock={handleOpenMenu}
            onContinue={() => {
              if (phase === 'racing') {
                handleContinueRace();
              } else {
                setControlsModalOpen(false);
              }
            }}
          />
        </Suspense>
      )}

      {/* Lazy-Loaded 6-Char P2P Multiplayer Room Modal */}
      {p2pModalOpen && (
        <Suspense fallback={null}>
          <LazyMultiplayerRoomModal
            circuitName={selectedCircuit.name}
            driverTag={p2pDriverTag}
            roomCode={p2pRoomCode}
            role={p2pRole}
            status={p2pStatus}
            statusDetail={p2pDetail}
            remotePeer={remotePeer}
            initialJoinCode={INITIAL_P2P_CODE}
            onChangeDriverTag={setP2pDriverTag}
            onHostRoom={() => handleOpenP2pRoom('host')}
            onJoinRoom={(code) => handleOpenP2pRoom('join', code)}
            onLeaveRoom={handleLeaveP2pRoom}
            onClose={() => setP2pModalOpen(false)}
          />
        </Suspense>
      )}
    </AppShell>
  );
}
