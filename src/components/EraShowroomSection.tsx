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

export const EraShowroomSection: React.FC<EraShowroomSectionProps> = ({
  selectedEra,
  selectedVariantId,
  selectedLivery,
  onSelectEraAndCar,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const carHandleRef = useRef<ExplorerCarHandle | null>(null);

  const [aeroMode, setAeroMode] = useState<'Z' | 'X'>('Z');
  const [showAirflow, setShowAirflow] = useState(true);
  const [showEnergy, setShowEnergy] = useState(false);
  const [momBoost, setMomBoost] = useState(false);
  const [lapSim, setLapSim] = useState(false);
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

  const [liveStats, setLiveStats] = useState({
    speed: 112,
    gear: 3,
    mode: 'Z',
    iceKw: 180,
    mgukKw: 90,
    dfIdx: 100,
    dragIdx: 100,
  });

  // Mutable live refs read by the rAF loop without tearing down WebGL context
  const stateRef = useRef({
    aeroMode,
    showAirflow,
    showEnergy,
    momBoost,
    lapSim,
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
    stateRef.current.aeroMode = aeroMode;
    stateRef.current.showAirflow = showAirflow;
    stateRef.current.showEnergy = showEnergy;
    stateRef.current.momBoost = momBoost;
    stateRef.current.lapSim = lapSim;
    stateRef.current.explodePct = explodePct;
    stateRef.current.isolate = isolate;
    stateRef.current.layers = layers;
    stateRef.current.selectedPartKey = selectedPartKey;
  }, [aeroMode, showAirflow, showEnergy, momBoost, lapSim, explodePct, isolate, layers, selectedPartKey]);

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
    return getAllExplorerPartKeys();
  }, []);

  const sceneRef = useRef<THREE.Scene | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);

  return (
    <ExplorerCanvasWrapper
      mountRef={mountRef}
      sceneRef={sceneRef}
      cameraRef={cameraRef}
      controlsRef={controlsRef}
      carHandleRef={carHandleRef}
      stateRef={stateRef}
      selectedEra={selectedEra}
      selectedLivery={selectedLivery}
      setSelectedPartKey={setSelectedPartKey}
      setHoverInfo={setHoverInfo}
      setLiveStats={setLiveStats}
      eraSpec={eraSpec}
      activeVariant={activeVariant}
      inspectedPart={inspectedPart}
      partKeys={partKeys}
      aeroMode={aeroMode}
      setAeroMode={setAeroMode}
      showAirflow={showAirflow}
      setShowAirflow={setShowAirflow}
      showEnergy={showEnergy}
      setShowEnergy={setShowEnergy}
      momBoost={momBoost}
      setMomBoost={setMomBoost}
      lapSim={lapSim}
      setLapSim={setLapSim}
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
  cameraRef: React.MutableRefObject<THREE.PerspectiveCamera | null>;
  controlsRef: React.MutableRefObject<OrbitControls | null>;
  carHandleRef: React.MutableRefObject<ExplorerCarHandle | null>;
  stateRef: React.MutableRefObject<{
    aeroMode: 'Z' | 'X';
    showAirflow: boolean;
    showEnergy: boolean;
    momBoost: boolean;
    lapSim: boolean;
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
  setLiveStats: React.Dispatch<
    React.SetStateAction<{
      speed: number;
      gear: number;
      mode: string;
      iceKw: number;
      mgukKw: number;
      dfIdx: number;
      dragIdx: number;
    }>
  >;
  eraSpec: ReturnType<typeof getCarEraSpec>;
  activeVariant: CarVariantSpec;
  inspectedPart: ReturnType<typeof getExplorerPartInfo> | null;
  partKeys: string[];
  aeroMode: 'Z' | 'X';
  setAeroMode: (m: 'Z' | 'X') => void;
  showAirflow: boolean;
  setShowAirflow: React.Dispatch<React.SetStateAction<boolean>>;
  showEnergy: boolean;
  setShowEnergy: React.Dispatch<React.SetStateAction<boolean>>;
  momBoost: boolean;
  setMomBoost: React.Dispatch<React.SetStateAction<boolean>>;
  lapSim: boolean;
  setLapSim: React.Dispatch<React.SetStateAction<boolean>>;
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
    mode: string;
    iceKw: number;
    mgukKw: number;
    dfIdx: number;
    dragIdx: number;
  };
  onSelectEraAndCar: (eraId: CarEraId, variant: CarVariantSpec, livery: LiveryOption) => void;
}> = ({
  mountRef,
  sceneRef,
  cameraRef,
  controlsRef,
  carHandleRef,
  stateRef,
  selectedEra,
  selectedLivery,
  setSelectedPartKey,
  setHoverInfo,
  setLiveStats,
  eraSpec,
  activeVariant,
  inspectedPart,
  partKeys,
  aeroMode,
  setAeroMode,
  showAirflow,
  setShowAirflow,
  showEnergy,
  setShowEnergy,
  momBoost,
  setMomBoost,
  lapSim,
  setLapSim,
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

  // Initialize single WebGL viewport once
  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;
    // Clear any stale canvases if remounted
    mount.innerHTML = '';

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;
    renderer.setSize(mount.clientWidth || 800, mount.clientHeight || 460);
    mount.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    sceneRef.current = scene;

    const pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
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
    let aeroBlend = 0;
    let explodeBlend = 0;
    let speedSim = 112;
    let frameCount = 0;
    let lastTime = performance.now();

    const loop = () => {
      if (disposed) return;
      frameId = requestAnimationFrame(loop);

      const now = performance.now();
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;
      simTime += dt;

      const st = stateRef.current;
      let targetX = st.aeroMode === 'X' ? 1 : 0;
      if (st.lapSim) {
        targetX = simTime % 10 < 3.5 || simTime % 10 > 7 ? 1 : 0;
      }
      aeroBlend += (targetX - aeroBlend) * Math.min(1, dt * 4.5);
      explodeBlend += (st.explodePct / 100 - explodeBlend) * Math.min(1, dt * 6);

      if (carHandleRef.current) {
        st.pickables = carHandleRef.current.updateAnimation({
          t: simTime,
          dt,
          explode: explodeBlend,
          iso: st.isolate,
          layers: st.layers,
          aeroXRatio: aeroBlend,
          showAirflow: st.showAirflow,
          showEnergy: st.showEnergy,
          momBoost: st.momBoost,
          selectedKey: st.selectedPartKey,
          hoveredKey: st.hoveredKey,
        });
      }

      if (st.focusTarget) {
        controls.target.lerp(st.focusTarget, 0.09);
        const dir = camera.position.clone().sub(controls.target);
        const nextLen = THREE.MathUtils.lerp(dir.length(), st.focusDist, 0.09);
        dir.setLength(nextLen);
        camera.position.copy(controls.target).add(dir);
      }

      if (++frameCount % 6 === 0) {
        const currentEra = getCarEraSpec(eraRef.current);
        const top = currentEra.topSpeedKmh;
        const targetSpd = 108 + (top - 135) * aeroBlend + (st.momBoost ? 10 : 0);
        speedSim += (targetSpd - speedSim) * 0.14;
        const iceKw = Math.round(currentEra.icePowerKw * (0.35 + 0.65 * aeroBlend));
        const mgukKw =
          currentEra.mguKPowerKw === 0
            ? 0
            : Math.round(
                st.momBoost
                  ? currentEra.mguKPowerKw * Math.max(0.4, aeroBlend)
                  : currentEra.mguKPowerKw * 0.8 * aeroBlend + 25
              );
        setLiveStats({
          speed: Math.round(speedSim),
          gear: Math.max(2, Math.min(8, Math.round(speedSim / 42))),
          mode: aeroBlend > 0.5 ? 'X' : 'Z',
          iceKw,
          mgukKw,
          dfIdx: Math.round(100 - 48 * aeroBlend),
          dragIdx: Math.round(100 - 42 * aeroBlend),
        });
      }

      controls.update();
      renderer.render(scene, camera);
    };

    loop();

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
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

  // Rebuild explorer 3D car whenever selectedEra or selectedLivery changes
  useEffect(() => {
    const scene = sceneRef.current;
    if (!scene) return;

    if (carHandleRef.current) {
      scene.remove(carHandleRef.current.root);
      carHandleRef.current.dispose();
      carHandleRef.current = null;
    }

    const nextCar = createExplorerCar(selectedEra, selectedLivery);
    scene.add(nextCar.root);
    carHandleRef.current = nextCar;
    setSelectedPartKey(null);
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
    <section className="gorace-glass rounded-[22px] p-5 md:p-6 text-[#1a1d20] space-y-5">
      {/* Era & Car Variant Picker Header */}
      <div className="flex flex-col xl:flex-row xl:items-end justify-between gap-4 border-b border-black/[0.08] pb-4">
        <div>
          <div className="text-[11px] font-semibold tracking-[0.14em] uppercase text-[#5b6269]">
            SECTION 3 · ERA GARAGE & 3D ENGINEERING EXPLORER
          </div>
          <h2 className="mt-1 text-[26px] font-light tracking-[-0.02em] leading-tight">
            {eraSpec.code} {eraSpec.name} — {activeVariant.name}
          </h2>
          <p className="mt-1 text-[12.5px] text-[#4c5258] max-w-3xl">
            {eraSpec.summary}
          </p>
        </div>

        {/* 5 Era Tabs */}
        <div className="flex items-center gap-1.5 p-1 rounded-[14px] bg-black/[0.07] shrink-0 self-start max-w-full overflow-x-auto no-scrollbar">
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
                className={`px-3.5 py-1.5 rounded-[10px] text-[12.5px] font-medium transition-all cursor-pointer tabular-nums shrink-0 ${
                  active ? 'bg-[#1a1d20] text-white shadow-xs' : 'text-[#4c5258] hover:text-[#1a1d20]'
                }`}
              >
                {era.id}
              </button>
            );
          })}
        </div>
      </div>

      {/* Car Variants Row + Key Era Specs */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
        <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          {eraSpec.variants.map((variant) => {
            const isSelected = variant.id === activeVariant.id;
            const varLivery = LIVERIES.find((l) => l.id === variant.liveryId) ?? LIVERIES[0];
            return (
              <button
                key={variant.id}
                type="button"
                onClick={() => onSelectEraAndCar(selectedEra, variant, varLivery)}
                className={`text-left rounded-[14px] p-3.5 transition-all cursor-pointer border flex flex-col justify-between ${
                  isSelected
                    ? 'bg-white/95 border-[#1a1d20] shadow-xs'
                    : 'bg-black/[0.045] border-transparent hover:bg-white/60'
                }`}
              >
                <div>
                  <div className="flex items-center justify-between">
                    <span className="font-mono-tabular text-[12px] font-semibold text-[#5b6269]">
                      #{variant.number}
                    </span>
                    <span
                      className="w-3.5 h-3.5 rounded-full border border-black/15"
                      style={{ backgroundColor: varLivery.primary }}
                    />
                  </div>
                  <div className="mt-1 text-[14px] font-semibold text-[#1a1d20] leading-snug">
                    {variant.name}
                  </div>
                  <div className="text-[11px] font-medium text-[#0f766e] mt-0.5">
                    {variant.trimFocus}
                  </div>
                </div>
                <p className="mt-2 text-[11px] leading-[1.4] text-[#555c62]">{variant.notes}</p>
              </button>
            );
          })}
        </div>

        {/* Era Engineering Aspects Summary */}
        <div className="lg:col-span-5 rounded-[14px] bg-white/65 border border-black/[0.06] p-3.5 grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-[12px]">
          <div>
            <div className="text-[10px] uppercase tracking-wider text-[#646c74]">Dimensions</div>
            <div className="font-mono-tabular font-semibold mt-0.5">
              {eraSpec.wheelbaseMm} × {eraSpec.widthMm} mm
            </div>
          </div>
          <div>
            <div className="text-[10px] uppercase tracking-wider text-[#646c74]">Min. Mass</div>
            <div className="font-mono-tabular font-semibold mt-0.5">{eraSpec.massKg} kg</div>
          </div>
          <div>
            <div className="text-[10px] uppercase tracking-wider text-[#646c74]">Peak Speed</div>
            <div className="font-mono-tabular font-semibold mt-0.5">
              {eraSpec.topSpeedKmh + activeVariant.speedBonusKmh} km/h
            </div>
          </div>
          <div>
            <div className="text-[10px] uppercase tracking-wider text-[#646c74]">Power Unit</div>
            <div className="font-mono-tabular font-semibold mt-0.5">{eraSpec.powertrain}</div>
          </div>
          <div>
            <div className="text-[10px] uppercase tracking-wider text-[#646c74]">Aero Spec</div>
            <div className="font-semibold mt-0.5 truncate">{eraSpec.aeroReg}</div>
          </div>
          <div>
            <div className="text-[10px] uppercase tracking-wider text-[#646c74]">Tires</div>
            <div className="font-semibold mt-0.5 truncate">{eraSpec.tireSpec}</div>
          </div>
        </div>
      </div>

      {/* Interactive 3D Engineering Explorer Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
        {/* Left Explorer Controls Panel */}
        <div className="lg:col-span-3 rounded-[16px] bg-white/65 border border-black/[0.07] p-3.5 space-y-3.5 text-[12px]">
          {/* Active Aero */}
          <div>
            <div className="text-[10px] font-semibold uppercase tracking-[0.12em] text-[#5b6269] mb-1.5">
              Active Aero Mode
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setLapSim(false);
                  setAeroMode('Z');
                }}
                className={`py-1.5 px-2 rounded-lg font-semibold cursor-pointer border transition-colors ${
                  aeroMode === 'Z' && !lapSim
                    ? 'bg-[#dc2626] text-white border-[#dc2626]'
                    : 'bg-white/70 border-black/10 text-[#1a1d20]'
                }`}
              >
                Z-MODE
                <span className="block text-[10px] font-normal opacity-80">Cornering</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setLapSim(false);
                  setAeroMode('X');
                }}
                className={`py-1.5 px-2 rounded-lg font-semibold cursor-pointer border transition-colors ${
                  aeroMode === 'X' && !lapSim
                    ? 'bg-[#dc2626] text-white border-[#dc2626]'
                    : 'bg-white/70 border-black/10 text-[#1a1d20]'
                }`}
              >
                X-MODE
                <span className="block text-[10px] font-normal opacity-80">Straight-line</span>
              </button>
            </div>
            <div className="mt-2 grid grid-cols-2 gap-1.5 text-[11px]">
              <button
                type="button"
                onClick={() => setShowAirflow((v) => !v)}
                className={`py-1 px-2 rounded-lg border cursor-pointer ${
                  showAirflow ? 'bg-[#0891b2] text-white border-[#0891b2]' : 'bg-white/60 border-black/10'
                }`}
              >
                Airflow
              </button>
              <button
                type="button"
                onClick={() => setShowEnergy((v) => !v)}
                className={`py-1 px-2 rounded-lg border cursor-pointer ${
                  showEnergy ? 'bg-[#0891b2] text-white border-[#0891b2]' : 'bg-white/60 border-black/10'
                }`}
              >
                Energy Flow
              </button>
              <button
                type="button"
                onClick={() => setMomBoost((v) => !v)}
                className={`py-1 px-2 rounded-lg border cursor-pointer ${
                  momBoost ? 'bg-[#16a34a] text-white border-[#16a34a]' : 'bg-white/60 border-black/10'
                }`}
              >
                MOM Boost
              </button>
              <button
                type="button"
                onClick={() => setLapSim((v) => !v)}
                className={`py-1 px-2 rounded-lg border cursor-pointer ${
                  lapSim ? 'bg-[#1a1d20] text-white border-[#1a1d20]' : 'bg-white/60 border-black/10'
                }`}
              >
                Auto Cycle
              </button>
            </div>
          </div>

          {/* Explode Slider */}
          <div>
            <div className="flex items-center justify-between text-[10px] font-semibold uppercase tracking-[0.12em] text-[#5b6269] mb-1">
              <span>Exploded View</span>
              <span className="font-mono-tabular text-[#1a1d20]">{explodePct}%</span>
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
            <div className="text-[10px] font-semibold uppercase tracking-[0.12em] text-[#5b6269] mb-1.5">
              Layers & X-Ray
            </div>
            <div className="grid grid-cols-2 gap-1.5 text-[11px]">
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
                    className={`py-1 px-2 rounded-lg border text-left cursor-pointer truncate ${
                      mode > 0 ? 'bg-[#1a1d20] text-white border-[#1a1d20]' : 'bg-white/70 border-black/10'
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
              className="mt-1.5 w-full py-1.5 rounded-lg bg-black/[0.06] hover:bg-black/[0.12] text-[11.5px] font-medium cursor-pointer"
            >
              Toggle X-Ray Body Shell
            </button>
          </div>

          {/* Isolate Subsystems */}
          <div>
            <div className="text-[10px] font-semibold uppercase tracking-[0.12em] text-[#5b6269] mb-1.5">
              Isolate Assembly
            </div>
            <div className="grid grid-cols-3 gap-1 text-[11px]">
              <button
                type="button"
                onClick={() => handleIsolate('pu')}
                className={`py-1.5 px-1 rounded-lg border cursor-pointer ${
                  isolate === 'pu' ? 'bg-[#dc2626] text-white border-[#dc2626]' : 'bg-white/70 border-black/10'
                }`}
              >
                Power Unit
              </button>
              <button
                type="button"
                onClick={() => handleIsolate('co')}
                className={`py-1.5 px-1 rounded-lg border cursor-pointer ${
                  isolate === 'co' ? 'bg-[#dc2626] text-white border-[#dc2626]' : 'bg-white/70 border-black/10'
                }`}
              >
                Wheel Corner
              </button>
              <button
                type="button"
                onClick={() => handleIsolate(null)}
                className={`py-1.5 px-1 rounded-lg border cursor-pointer ${
                  isolate === null ? 'bg-[#1a1d20] text-white border-[#1a1d20]' : 'bg-white/70 border-black/10'
                }`}
              >
                Full Car
              </button>
            </div>
          </div>

          {/* 42-Part Component Inspector Dropdown */}
          <div>
            <label
              htmlFor="explorer-component-select"
              className="block text-[10px] font-semibold uppercase tracking-[0.12em] text-[#5b6269] mb-1.5"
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
              className="w-full rounded-lg border border-black/15 bg-white/90 px-2.5 py-2 text-[12px] font-medium text-[#1a1d20] cursor-pointer focus:outline-none focus:ring-2 focus:ring-[#1a1d20]"
            >
              <option value="">Select component...</option>
              {partKeys.map((k) => {
                const info = getExplorerPartInfo(k, selectedEra);
                return (
                  <option key={k} value={k}>
                    {info.name}
                  </option>
                );
              })}
            </select>
          </div>
        </div>

        {/* Center/Right Interactive 3D Viewport + Part Inspector */}
        <div className="lg:col-span-9 flex flex-col gap-3">
          <div className="relative h-[300px] sm:h-[420px] md:h-[480px] rounded-[18px] overflow-hidden border border-black/[0.1] bg-[radial-gradient(110%_90%_at_50%_38%,#dce3eb_0%,#b8c3d0_100%)]">
            <div ref={mountRef} className="w-full h-full" />

            {/* Top-left subtle Orbit & Click hint */}
            <div className="absolute top-3 left-3 right-3 sm:right-auto pointer-events-none bg-white/80 px-3 py-1 rounded-full text-[10.5px] sm:text-[11px] font-medium text-[#1a1d20] truncate">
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
                { k: 'AERO', v: `${liveStats.mode}-Mode` },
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
