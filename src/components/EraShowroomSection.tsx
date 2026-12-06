import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { CAR_ERAS, getCarEraSpec } from '../data/cars';
import { LIVERIES } from '../data/circuits';
import {
  createExplorerCar,
  ExplorerCarHandle,
  ExplorerIsolateMode,
  ExplorerLayerId,
  ExplorerLayerMode,
  ExplorerPartMeta,
  getAllExplorerPartKeys,
  getExplorerPartInfo,
} from '../engine/explorerCarBuilder';
import { getDeviceProfile, getRecommendedAnisotropy, getRecommendedPixelRatio, shouldUseAntialias } from '../engine/deviceProfile';
import { createGlbExplorerCar } from '../engine/glbCarRig';
import { CarEraId, CarVariantSpec, LiveryOption } from '../types/racing';

interface EraShowroomSectionProps {
  selectedEra: CarEraId;
  selectedVariantId?: string;
  selectedLivery: LiveryOption;
  onSelectEraAndCar: (eraId: CarEraId, variant: CarVariantSpec, livery: LiveryOption) => void;
}

const LAYER_LABELS: Record<ExplorerLayerId, string> = {
  aero: 'Wings',
  body: 'Body',
  run: 'Wheels',
  pu: 'Power Unit',
};
const MODE_NAMES = ['Solid', 'Ghost', 'Hidden'] as const;

const GLB_PART_KEYS = [
  'fw',
  'rw',
  'rwf',
  'tub',
  'pod',
  'whl',
  'lt',
  'tyF',
  'tyR',
  'rim',
  'disc',
  'cal',
  'wb',
  'pr',
  'ice',
  'mgu',
  'es',
  'exh',
];

export const EraShowroomSection: React.FC<EraShowroomSectionProps> = ({
  selectedEra,
  selectedVariantId,
  selectedLivery,
  onSelectEraAndCar,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const carHandleRef = useRef<ExplorerCarHandle | null>(null);

  const [showAirflow, setShowAirflow] = useState(true);
  const [showEnergy, setShowEnergy] = useState(false);
  const [explodePct, setExplodePct] = useState(0);
  const [isolate, setIsolate] = useState<ExplorerIsolateMode>(null);
  const [layers, setLayers] = useState<Record<ExplorerLayerId, ExplorerLayerMode>>({
    aero: 0,
    body: 0,
    run: 0,
    pu: 0,
  });
  const [selectedPartKey, setSelectedPartKey] = useState<string | null>(null);
  const [hoverInfo, setHoverInfo] = useState<{ label: string; x: number; y: number } | null>(null);

  // Mutable live refs read by the rAF loop without tearing down WebGL context
  const stateRef = useRef({
    showAirflow,
    showEnergy,
    explodePct,
    isolate,
    layers,
    selectedPartKey,
    hoveredKey: null as string | null,
    focusTarget: null as THREE.Vector3 | null,
    focusDist: 6.2,
    pickables: [] as THREE.Mesh[],
  });

  useEffect(() => {
    stateRef.current.showAirflow = showAirflow;
    stateRef.current.showEnergy = showEnergy;
    stateRef.current.explodePct = explodePct;
    stateRef.current.isolate = isolate;
    stateRef.current.layers = layers;
    stateRef.current.selectedPartKey = selectedPartKey;
  }, [showAirflow, showEnergy, explodePct, isolate, layers, selectedPartKey]);

  const eraSpec = useMemo(() => getCarEraSpec(selectedEra), [selectedEra]);
  const activeVariant = useMemo(
    () => eraSpec.variants.find((v) => v.id === selectedVariantId) ?? eraSpec.variants[0],
    [eraSpec, selectedVariantId]
  );

  const inspectedPart = useMemo(
    () => (selectedPartKey ? getExplorerPartInfo(selectedPartKey, selectedEra) : null),
    [selectedPartKey, selectedEra]
  );

  const partKeys = useMemo(() => {
    return selectedEra === '2026' ? GLB_PART_KEYS : getAllExplorerPartKeys();
  }, [selectedEra]);

  const liveStats = useMemo(() => {
    const spd = Math.round(eraSpec.topSpeedKmh * 0.78);
    return {
      speed: spd,
      gear: Math.max(5, Math.min(8, Math.round(spd / 42))),
      iceKw: eraSpec.icePowerKw,
      mgukKw: eraSpec.mguKPowerKw,
      dfIdx: Math.round(eraSpec.physics.downforceScale * 100),
      dragIdx: Math.round((eraSpec.physics.dragCoeff / 0.0005) * 100),
    };
  }, [eraSpec]);

  const sceneRef = useRef<THREE.Scene | null>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);

  return (
    <ExplorerCanvasWrapper
      mountRef={mountRef}
      sceneRef={sceneRef}
      rendererRef={rendererRef}
      cameraRef={cameraRef}
      controlsRef={controlsRef}
      carHandleRef={carHandleRef}
      stateRef={stateRef}
      selectedEra={selectedEra}
      selectedLivery={selectedLivery}
      setSelectedPartKey={setSelectedPartKey}
      setHoverInfo={setHoverInfo}
      eraSpec={eraSpec}
      activeVariant={activeVariant}
      inspectedPart={inspectedPart}
      partKeys={partKeys}
      showAirflow={showAirflow}
      setShowAirflow={setShowAirflow}
      showEnergy={showEnergy}
      setShowEnergy={setShowEnergy}
      explodePct={explodePct}
      setExplodePct={setExplodePct}
      isolate={isolate}
      setIsolate={setIsolate}
      layers={layers}
      setLayers={setLayers}
      selectedPartKey={selectedPartKey}
      hoverInfo={hoverInfo}
      liveStats={liveStats}
      onSelectEraAndCar={onSelectEraAndCar}
    />
  );
};

// Internal modular presenter keeping the WebGL scene ref cleanly synchronized with React state
const ExplorerCanvasWrapper: React.FC<{
  mountRef: React.RefObject<HTMLDivElement | null>;
  sceneRef: React.MutableRefObject<THREE.Scene | null>;
  rendererRef: React.MutableRefObject<THREE.WebGLRenderer | null>;
  cameraRef: React.MutableRefObject<THREE.PerspectiveCamera | null>;
  controlsRef: React.MutableRefObject<OrbitControls | null>;
  carHandleRef: React.MutableRefObject<ExplorerCarHandle | null>;
  stateRef: React.MutableRefObject<{
    showAirflow: boolean;
    showEnergy: boolean;
    explodePct: number;
    isolate: ExplorerIsolateMode;
    layers: Record<ExplorerLayerId, ExplorerLayerMode>;
    selectedPartKey: string | null;
    hoveredKey: string | null;
    focusTarget: THREE.Vector3 | null;
    focusDist: number;
    pickables: THREE.Mesh[];
  }>;
  selectedEra: CarEraId;
  selectedLivery: LiveryOption;
  setSelectedPartKey: (k: string | null) => void;
  setHoverInfo: (info: { label: string; x: number; y: number } | null) => void;
  eraSpec: ReturnType<typeof getCarEraSpec>;
  activeVariant: CarVariantSpec;
  inspectedPart: ReturnType<typeof getExplorerPartInfo> | null;
  partKeys: string[];
  showAirflow: boolean;
  setShowAirflow: React.Dispatch<React.SetStateAction<boolean>>;
  showEnergy: boolean;
  setShowEnergy: React.Dispatch<React.SetStateAction<boolean>>;
  explodePct: number;
  setExplodePct: (n: number) => void;
  isolate: ExplorerIsolateMode;
  setIsolate: (m: ExplorerIsolateMode) => void;
  layers: Record<ExplorerLayerId, ExplorerLayerMode>;
  setLayers: React.Dispatch<React.SetStateAction<Record<ExplorerLayerId, ExplorerLayerMode>>>;
  selectedPartKey: string | null;
  hoverInfo: { label: string; x: number; y: number } | null;
  liveStats: {
    speed: number;
    gear: number;
    iceKw: number;
    mgukKw: number;
    dfIdx: number;
    dragIdx: number;
  };
  onSelectEraAndCar: (eraId: CarEraId, variant: CarVariantSpec, livery: LiveryOption) => void;
}> = ({
  mountRef,
  sceneRef,
  rendererRef,
  cameraRef,
  controlsRef,
  carHandleRef,
  stateRef,
  selectedEra,
  selectedLivery,
  setSelectedPartKey,
  setHoverInfo,
  eraSpec,
  activeVariant,
  inspectedPart,
  partKeys,
  showAirflow,
  setShowAirflow,
  showEnergy,
  setShowEnergy,
  explodePct,
  setExplodePct,
  isolate,
  setIsolate,
  layers,
  setLayers,
  selectedPartKey,
  hoverInfo,
  liveStats,
  onSelectEraAndCar,
}) => {
  const eraRef = useRef(selectedEra);
  eraRef.current = selectedEra;
  const loadSeqRef = useRef(0);

  // Initialize single WebGL viewport once
  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;
    // Clear any stale canvases if remounted
    mount.innerHTML = '';

    const device = getDeviceProfile();
    const renderer = new THREE.WebGLRenderer({
      antialias: shouldUseAntialias(false, device),
      alpha: true,
      powerPreference: 'high-performance',
    });
    renderer.setPixelRatio(getRecommendedPixelRatio('Auto', false, device));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;
    renderer.setSize(mount.clientWidth || 800, mount.clientHeight || 460);
    mount.appendChild(renderer.domElement);
    rendererRef.current = renderer;

    const scene = new THREE.Scene();
    sceneRef.current = scene;

    const pmrem = new THREE.PMREMGenerator(renderer);
    const roomEnv = new RoomEnvironment();
    scene.environment = pmrem.fromScene(roomEnv, 0.04).texture;
    roomEnv.dispose();
    pmrem.dispose();

    const aspect = (mount.clientWidth || 800) / Math.max(1, mount.clientHeight || 460);
    const camera = new THREE.PerspectiveCamera(35, aspect, 0.1, 100);
    camera.position.set(5.4, 2.5, 4.8);
    cameraRef.current = camera;

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.target.set(0, 0.35, 0);
    controls.maxPolarAngle = 1.54;
    controls.minDistance = 0.65;
    controls.maxDistance = 14;
    controlsRef.current = controls;

    scene.add(new THREE.HemisphereLight(0xffffff, 0x3b4859, 0.55));
    const dirLight = new THREE.DirectionalLight(0xffffff, 1.15);
    dirLight.position.set(4, 6, 3);
    scene.add(dirLight);

    const grid = new THREE.GridHelper(14, 28, 0xdc2626, 0x64748b);
    (grid.material as THREE.Material).transparent = true;
    (grid.material as THREE.Material).opacity = 0.22;
    scene.add(grid);

    const raycaster = new THREE.Raycaster();
    const ndc = new THREE.Vector2();
    let downPos: [number, number] | null = null;

    const findPartGroup = (obj: THREE.Object3D | null): THREE.Group | null => {
      let cur: THREE.Object3D | null = obj;
      while (cur && !(cur.userData?.meta as ExplorerPartMeta | undefined)) {
        cur = cur.parent;
      }
      return cur instanceof THREE.Group ? cur : null;
    };

    const raycastEvent = (e: PointerEvent): THREE.Group | null => {
      const rect = renderer.domElement.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return null;
      ndc.set(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
      raycaster.setFromCamera(ndc, camera);
      const hit = raycaster.intersectObjects(stateRef.current.pickables, false)[0];
      return hit ? findPartGroup(hit.object) : null;
    };

    const onPointerDown = (e: PointerEvent) => {
      downPos = [e.clientX, e.clientY];
    };

    const onPointerUp = (e: PointerEvent) => {
      if (!downPos) return;
      if (Math.hypot(e.clientX - downPos[0], e.clientY - downPos[1]) < 6) {
        const hitGroup = raycastEvent(e);
        if (hitGroup) {
          const meta = hitGroup.userData.meta as ExplorerPartMeta;
          setSelectedPartKey(meta.key);
          const box = new THREE.Box3().setFromObject(hitGroup);
          stateRef.current.focusTarget = box.getCenter(new THREE.Vector3());
          stateRef.current.focusDist = Math.max(1.2, box.getSize(new THREE.Vector3()).length() * 2.4);
        } else {
          setSelectedPartKey(null);
        }
      }
      downPos = null;
    };

    const onPointerMove = (e: PointerEvent) => {
      if (e.buttons) {
        setHoverInfo(null);
        return;
      }
      const hitGroup = raycastEvent(e);
      if (hitGroup) {
        const meta = hitGroup.userData.meta as ExplorerPartMeta;
        stateRef.current.hoveredKey = meta.key;
        renderer.domElement.style.cursor = 'pointer';
        const info = getExplorerPartInfo(meta.key, eraRef.current);
        setHoverInfo({ label: info.name, x: e.clientX, y: e.clientY });
      } else {
        stateRef.current.hoveredKey = null;
        renderer.domElement.style.cursor = 'grab';
        setHoverInfo(null);
      }
    };

    const onControlStart = () => {
      stateRef.current.focusTarget = null;
    };

    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointerup', onPointerUp);
    renderer.domElement.addEventListener('pointermove', onPointerMove);
    controls.addEventListener('start', onControlStart);

    const onResize = () => {
      const w = mount.clientWidth || 800;
      const h = Math.max(1, mount.clientHeight || 460);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    const ro = new ResizeObserver(onResize);
    ro.observe(mount);

    let disposed = false;
    let frameId = 0;
    let simTime = 0;
    let explodeBlend = 0;
    let lastTime = performance.now();
    let isVisibleInViewport = true;
    let isTabVisible = typeof document !== 'undefined' ? !document.hidden : true;
    let isLoopRunning = false;
    const focusDir = new THREE.Vector3();

    const loop = () => {
      if (disposed || !isVisibleInViewport || !isTabVisible) {
        isLoopRunning = false;
        return;
      }
      frameId = requestAnimationFrame(loop);

      const now = performance.now();
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;
      simTime += dt;

      const st = stateRef.current;
      explodeBlend += (st.explodePct / 100 - explodeBlend) * Math.min(1, dt * 6);

      if (carHandleRef.current) {
        st.pickables = carHandleRef.current.updateAnimation({
          t: simTime,
          dt,
          explode: explodeBlend,
          iso: st.isolate,
          layers: st.layers,
          aeroXRatio: 0.25,
          showAirflow: st.showAirflow,
          showEnergy: st.showEnergy,
          momBoost: false,
          selectedKey: st.selectedPartKey,
          hoveredKey: st.hoveredKey,
        });
      }

      if (st.focusTarget) {
        controls.target.lerp(st.focusTarget, 0.09);
        focusDir.copy(camera.position).sub(controls.target);
        const nextLen = THREE.MathUtils.lerp(focusDir.length(), st.focusDist, 0.09);
        if (focusDir.lengthSq() > 1e-6) {
          focusDir.setLength(nextLen);
          camera.position.copy(controls.target).add(focusDir);
        }
      }

      controls.update();
      renderer.render(scene, camera);
    };

    const startLoop = () => {
      if (disposed || isLoopRunning || !isVisibleInViewport || !isTabVisible) return;
      isLoopRunning = true;
      lastTime = performance.now();
      frameId = requestAnimationFrame(loop);
    };

    const pauseLoop = () => {
      if (!isLoopRunning) return;
      isLoopRunning = false;
      cancelAnimationFrame(frameId);
      frameId = 0;
    };

    const io =
      typeof IntersectionObserver !== 'undefined'
        ? new IntersectionObserver(
            (entries) => {
              const visible = entries.some((entry) => entry.isIntersecting);
              isVisibleInViewport = visible;
              if (visible) {
                startLoop();
              } else {
                pauseLoop();
              }
            },
            { threshold: 0.04 }
          )
        : null;
    io?.observe(mount);

    const onVisibilityChange = () => {
      isTabVisible = !document.hidden;
      if (isTabVisible) {
        startLoop();
      } else {
        pauseLoop();
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);

    startLoop();

    return () => {
      disposed = true;
      pauseLoop();
      io?.disconnect();
      document.removeEventListener('visibilitychange', onVisibilityChange);
      ro.disconnect();
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      renderer.domElement.removeEventListener('pointermove', onPointerMove);
      controls.removeEventListener('start', onControlStart);
      controls.dispose();
      renderer.dispose();
      if (carHandleRef.current) {
        carHandleRef.current.dispose();
        carHandleRef.current = null;
      }
      if (renderer.domElement.parentElement === mount) {
        mount.removeChild(renderer.domElement);
      }
    };
  }, []); // Mount once

  const partOptions = useMemo(
    () =>
      partKeys.map((k) => ({
        key: k,
        name: getExplorerPartInfo(k, selectedEra).name,
      })),
    [partKeys, selectedEra]
  );

  // Rebuild explorer 3D car whenever selectedEra or selectedLivery changes
  useEffect(() => {
    const scene = sceneRef.current;
    if (!scene) return;
    const seq = ++loadSeqRef.current;

    if (carHandleRef.current) {
      scene.remove(carHandleRef.current.root);
      carHandleRef.current.dispose();
      carHandleRef.current = null;
    }

    setSelectedPartKey(null);

    if (selectedEra === '2026') {
      const device = getDeviceProfile();
      const aniso = getRecommendedAnisotropy(
        rendererRef.current?.capabilities.getMaxAnisotropy() ?? 4,
        device
      );
      void createGlbExplorerCar(selectedLivery, aniso).then((glbHandle) => {
        if (seq !== loadSeqRef.current || !sceneRef.current) {
          glbHandle.dispose();
          return;
        }
        sceneRef.current.add(glbHandle.root);
        carHandleRef.current = glbHandle;
      });
    } else {
      const nextCar = createExplorerCar(selectedEra, selectedLivery);
      scene.add(nextCar.root);
      carHandleRef.current = nextCar;
    }
  }, [selectedEra, selectedLivery]);

  const handleSelectPartFromChip = (key: string) => {
    setSelectedPartKey(key);
    const handle = carHandleRef.current;
    if (!handle) return;
    const partGroup = handle.getPartByKey(key);
    if (!partGroup) return;

    const meta = partGroup.userData.meta as ExplorerPartMeta;
    if (isolate && meta.visibilityState === 2) {
      setIsolate(null);
    }
    if (meta.layer === 'pu' && !isolate) {
      setLayers({ aero: 1, body: 1, run: 1, pu: 0 });
    } else if (!isolate && layers[meta.layer] === 2) {
      setLayers((prev) => ({ ...prev, [meta.layer]: 1 }));
    }

    const box = new THREE.Box3().setFromObject(partGroup);
    stateRef.current.focusTarget = box.getCenter(new THREE.Vector3());
    stateRef.current.focusDist = Math.max(1.2, box.getSize(new THREE.Vector3()).length() * 2.4);
  };

  const handleIsolate = (mode: ExplorerIsolateMode) => {
    setIsolate(mode);
    if (mode === 'pu') {
      setExplodePct(65);
      setShowEnergy(true);
    } else if (mode === 'co') {
      setExplodePct(52);
    } else {
      setExplodePct(0);
      setLayers({ aero: 0, body: 0, run: 0, pu: 0 });
    }
    setSelectedPartKey(null);
    stateRef.current.focusTarget = new THREE.Vector3(0, 0.35, 0);
    stateRef.current.focusDist = mode ? 3.2 : 6.6;
  };

  return (
    <section className="gorace-glass rounded-[22px] p-3.5 sm:p-5 md:p-6 text-[#1a1d20] w-full flex-1 min-h-0 lg:h-full flex flex-col gap-3 sm:gap-4 overflow-y-auto lg:overflow-hidden gorace-scroll">
      {/* Compact Header + Row of Years */}
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-2.5 sm:gap-3 border-b border-black/[0.08] pb-3 shrink-0">
        <div className="min-w-0">
          <div className="text-[10.5px] sm:text-[11px] font-semibold tracking-[0.14em] uppercase text-[#5b6269]">
            3D Engineering Showroom
          </div>
          <h2 className="mt-0.5 text-[18px] sm:text-[24px] font-light tracking-[-0.02em] leading-tight truncate">
            {eraSpec.code} {eraSpec.name} · {eraSpec.massKg} kg · {eraSpec.topSpeedKmh + activeVariant.speedBonusKmh} km/h
          </h2>
        </div>

        {/* Row of Years */}
        <div className="flex items-center gap-1.5 p-1 rounded-[14px] bg-black/[0.07] shrink-0 self-start max-w-full overflow-x-auto no-scrollbar touch-pan-x">
          {CAR_ERAS.map((era) => {
            const active = era.id === selectedEra;
            return (
              <button
                key={era.id}
                type="button"
                onClick={() => {
                  const firstVar = era.variants[0];
                  const liv = LIVERIES.find((l) => l.id === firstVar.liveryId) ?? selectedLivery;
                  onSelectEraAndCar(era.id, firstVar, liv);
                }}
                className={`min-h-[38px] px-3.5 sm:px-4 py-1.5 rounded-[10px] text-[12.5px] sm:text-[13px] font-medium transition-all cursor-pointer tabular-nums shrink-0 ${
                  active ? 'bg-[#1a1d20] text-white shadow-xs' : 'text-[#4c5258] hover:text-[#1a1d20]'
                }`}
              >
                {era.id}
              </button>
            );
          })}
        </div>
      </div>

      {/* Interactive 3D Engineering Explorer Grid */}
      <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 gap-3.5 sm:gap-4 items-stretch">
        {/* Left Telemetry & Explorer Controls Panel */}
        <div className="order-2 lg:order-1 lg:col-span-4 lg:h-full lg:overflow-y-auto gorace-scroll rounded-[16px] bg-white/65 border border-black/[0.07] p-3.5 sm:p-4 space-y-3.5 text-[12.5px]">
          {/* Visualization Flows */}
          <div>
            <div className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#5b6269] mb-2">
              Telemetry Overlays
            </div>
            <div className="grid grid-cols-2 gap-2 text-[12px]">
              <button
                type="button"
                onClick={() => setShowAirflow((v) => !v)}
                className={`min-h-[40px] py-2 px-2.5 rounded-lg border cursor-pointer font-medium transition-colors ${
                  showAirflow ? 'bg-[#0891b2] text-white border-[#0891b2]' : 'bg-white/65 border-black/10 hover:bg-white'
                }`}
              >
                Airflow
              </button>
              <button
                type="button"
                onClick={() => setShowEnergy((v) => !v)}
                className={`min-h-[40px] py-2 px-2.5 rounded-lg border cursor-pointer font-medium transition-colors ${
                  showEnergy ? 'bg-[#0891b2] text-white border-[#0891b2]' : 'bg-white/65 border-black/10 hover:bg-white'
                }`}
              >
                Energy Flow
              </button>
            </div>
          </div>

          {/* Explode Slider */}
          <div>
            <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-[0.12em] text-[#5b6269] mb-1.5">
              <span>Exploded View</span>
              <span className="font-mono-tabular text-[12px] text-[#1a1d20]">{explodePct}%</span>
            </div>
            <input
              type="range"
              min={0}
              max={100}
              value={explodePct}
              onChange={(e) => setExplodePct(+e.target.value)}
              className="w-full accent-[#dc2626] cursor-pointer"
            />
          </div>

          {/* Layers & X-Ray */}
          <div>
            <div className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#5b6269] mb-2">
              Layers & X-Ray
            </div>
            <div className="grid grid-cols-2 gap-2 text-[11.5px]">
              {(Object.keys(LAYER_LABELS) as ExplorerLayerId[]).map((lid) => {
                const mode = layers[lid];
                return (
                  <button
                    key={lid}
                    type="button"
                    onClick={() => {
                      setIsolate(null);
                      setLayers((prev) => ({
                        ...prev,
                        [lid]: ((prev[lid] + 1) % 3) as ExplorerLayerMode,
                      }));
                    }}
                    className={`min-h-[38px] py-1.5 px-2.5 rounded-lg border text-left cursor-pointer truncate transition-colors ${
                      mode > 0 ? 'bg-[#1a1d20] text-white border-[#1a1d20]' : 'bg-white/75 border-black/10 hover:bg-white'
                    }`}
                  >
                    {LAYER_LABELS[lid]}: {MODE_NAMES[mode]}
                  </button>
                );
              })}
            </div>
            <button
              type="button"
              onClick={() => {
                setIsolate(null);
                const toGhost = layers.body === 0;
                setLayers({
                  aero: toGhost ? 1 : 0,
                  body: toGhost ? 1 : 0,
                  run: toGhost ? 1 : 0,
                  pu: 0,
                });
                if (toGhost) setShowEnergy(true);
              }}
              className="mt-2 w-full min-h-[40px] py-2 rounded-lg bg-black/[0.06] hover:bg-black/[0.12] text-[12px] font-medium cursor-pointer transition-colors"
            >
              Toggle X-Ray Body Shell
            </button>
          </div>

          {/* Isolate Subsystems */}
          <div>
            <div className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#5b6269] mb-2">
              Isolate Assembly
            </div>
            <div className="grid grid-cols-3 gap-1.5 text-[11.5px]">
              <button
                type="button"
                onClick={() => handleIsolate('pu')}
                className={`min-h-[40px] py-2 px-1.5 rounded-lg border cursor-pointer transition-colors ${
                  isolate === 'pu' ? 'bg-[#dc2626] text-white border-[#dc2626]' : 'bg-white/75 border-black/10 hover:bg-white'
                }`}
              >
                Power Unit
              </button>
              <button
                type="button"
                onClick={() => handleIsolate('co')}
                className={`min-h-[40px] py-2 px-1.5 rounded-lg border cursor-pointer transition-colors ${
                  isolate === 'co' ? 'bg-[#dc2626] text-white border-[#dc2626]' : 'bg-white/75 border-black/10 hover:bg-white'
                }`}
              >
                Wheel Corner
              </button>
              <button
                type="button"
                onClick={() => handleIsolate(null)}
                className={`min-h-[40px] py-2 px-1.5 rounded-lg border cursor-pointer transition-colors ${
                  isolate === null ? 'bg-[#1a1d20] text-white border-[#1a1d20]' : 'bg-white/75 border-black/10 hover:bg-white'
                }`}
              >
                Full Car
              </button>
            </div>
          </div>

          {/* Component Inspector Dropdown */}
          <div>
            <label
              htmlFor="explorer-component-select"
              className="block text-[11px] font-semibold uppercase tracking-[0.12em] text-[#5b6269] mb-1.5"
            >
              Inspect Component ({partKeys.length})
            </label>
            <select
              id="explorer-component-select"
              value={selectedPartKey ?? ''}
              onChange={(e) => {
                const val = e.target.value;
                if (!val) {
                  setSelectedPartKey(null);
                  return;
                }
                handleSelectPartFromChip(val);
              }}
              className="w-full min-h-[42px] rounded-lg border border-black/15 bg-white/95 px-3 py-2 text-[12.5px] font-medium text-[#1a1d20] cursor-pointer focus:outline-none focus:ring-2 focus:ring-[#1a1d20]"
            >
              <option value="">Select component...</option>
              {partOptions.map((opt) => (
                <option key={opt.key} value={opt.key}>
                  {opt.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Center/Right Interactive 3D Viewport + Part Inspector */}
        <div className="order-1 lg:order-2 lg:col-span-8 flex flex-col gap-3 min-h-0 lg:h-full">
          <div className="relative h-[235px] sm:h-[340px] lg:h-auto lg:flex-1 lg:min-h-[340px] rounded-[18px] overflow-hidden border border-black/[0.1] bg-[radial-gradient(110%_90%_at_50%_38%,#dce3eb_0%,#b8c3d0_100%)]">
            <div ref={mountRef} className="w-full h-full touch-none" />

            {/* Top-left subtle Orbit & Click hint */}
            <div className="absolute top-2.5 left-2.5 right-2.5 sm:right-auto pointer-events-none bg-white/80 px-3 py-1 rounded-full text-[10.5px] sm:text-[11px] font-medium text-[#1a1d20] truncate">
              Drag to orbit · Pinch/scroll to zoom · Tap any 3D part
            </div>

            {/* Selected Part Inspector Drawer (Overlay on sm+, docked below on mobile) */}
            {inspectedPart && (
              <div className="hidden sm:block absolute top-3 right-3 w-[290px] max-h-[calc(100%-86px)] overflow-y-auto gorace-scroll bg-white/92 border border-black/10 rounded-[14px] p-4 shadow-xl text-[#1a1d20]">
                <div className="flex items-start justify-between gap-2">
                  <span className="inline-block bg-[#dc2626] text-white rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider">
                    {inspectedPart.system}
                  </span>
                  <button
                    type="button"
                    onClick={() => setSelectedPartKey(null)}
                    className="text-[12px] px-2 py-0.5 rounded bg-black/[0.06] hover:bg-black/[0.12] cursor-pointer"
                  >
                    ✕
                  </button>
                </div>
                <h3 className="mt-2 text-[16px] font-semibold leading-snug">{inspectedPart.name}</h3>
                <dl className="mt-2.5 space-y-2 text-[11.5px]">
                  <div>
                    <dt className="text-[10px] uppercase tracking-wider text-[#0f766e] font-semibold">
                      {selectedEra} Specification
                    </dt>
                    <dd className="text-[#343a40] mt-0.5">{inspectedPart.eraSpec}</dd>
                  </div>
                  <div>
                    <dt className="text-[10px] uppercase tracking-wider text-[#0f766e] font-semibold">
                      Materials & Envelope
                    </dt>
                    <dd className="text-[#343a40] mt-0.5">{inspectedPart.materials}</dd>
                  </div>
                  <div>
                    <dt className="text-[10px] uppercase tracking-wider text-[#0f766e] font-semibold">
                      Function
                    </dt>
                    <dd className="text-[#343a40] mt-0.5">{inspectedPart.functionNotes}</dd>
                  </div>
                </dl>
              </div>
            )}

            {/* Bottom Live Telemetry Strip */}
            <div className="absolute inset-x-2 sm:inset-x-3 bottom-2.5 sm:bottom-3 flex flex-wrap items-center justify-center gap-1.5 sm:gap-2 pointer-events-none">
              {[
                { k: 'SPEED', v: `${liveStats.speed} km/h` },
                { k: 'GEAR', v: String(liveStats.gear) },
                { k: 'ICE', v: `${liveStats.iceKw} kW` },
                { k: 'MGU-K', v: `${liveStats.mgukKw} kW` },
                { k: 'DOWNFORCE', v: `${liveStats.dfIdx}` },
                { k: 'DRAG', v: `${liveStats.dragIdx}` },
              ].map((m) => (
                <div
                  key={m.k}
                  className="bg-white/88 border border-black/10 rounded-[9px] sm:rounded-[10px] px-2 sm:px-3 py-1 sm:py-1.5 text-center min-w-[60px] sm:min-w-[78px]"
                >
                  <div className="text-[8px] sm:text-[9px] font-semibold tracking-wider text-[#5b6269]">{m.k}</div>
                  <div className="text-[11px] sm:text-[13px] font-bold font-mono-tabular text-[#1a1d20]">{m.v}</div>
                </div>
              ))}
            </div>
          </div>

          {/* Mobile Docked Part Inspector Drawer */}
          {inspectedPart && (
            <div className="sm:hidden bg-white/92 border border-black/10 rounded-[14px] p-4 shadow-md text-[#1a1d20]">
              <div className="flex items-start justify-between gap-2">
                <span className="inline-block bg-[#dc2626] text-white rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider">
                  {inspectedPart.system}
                </span>
                <button
                  type="button"
                  onClick={() => setSelectedPartKey(null)}
                  className="text-[12px] px-2.5 py-1 rounded bg-black/[0.06] cursor-pointer"
                >
                  ✕
                </button>
              </div>
              <h3 className="mt-2 text-[15px] font-semibold leading-snug">{inspectedPart.name}</h3>
              <dl className="mt-2 space-y-1.5 text-[11.5px]">
                <div>
                  <dt className="text-[10px] uppercase tracking-wider text-[#0f766e] font-semibold">
                    {selectedEra} Specification
                  </dt>
                  <dd className="text-[#343a40] mt-0.5">{inspectedPart.eraSpec}</dd>
                </div>
                <div>
                  <dt className="text-[10px] uppercase tracking-wider text-[#0f766e] font-semibold">
                    Materials & Envelope
                  </dt>
                  <dd className="text-[#343a40] mt-0.5">{inspectedPart.materials}</dd>
                </div>
                <div>
                  <dt className="text-[10px] uppercase tracking-wider text-[#0f766e] font-semibold">
                    Function
                  </dt>
                  <dd className="text-[#343a40] mt-0.5">{inspectedPart.functionNotes}</dd>
                </div>
              </dl>
            </div>
          )}
        </div>
      </div>

      {/* Pointer Hover Tooltip */}
      {hoverInfo && (
        <div
          className="fixed z-50 pointer-events-none bg-white/95 border border-[#0891b2] rounded-md px-2.5 py-1 text-[11.5px] font-semibold text-[#1a1d20] shadow-md"
          style={{ left: hoverInfo.x + 14, top: hoverInfo.y + 14 }}
        >
          {hoverInfo.label}
        </div>
      )}
    </section>
  );
};
