import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Layers,
  RotateCcw,
  Sparkles,
  Wrench,
} from 'lucide-react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { CAR_ERAS, getCarEraSpec, getCarVariantSpec } from '../data/cars';
import { LIVERIES } from '../data/circuits';
import { getVisibleCarEras } from '../domain/featureFlags';
import { getDeviceProfile, getRecommendedPixelRatio } from '../engine/deviceProfile';
import {
  createGarageCarModel,
  GarageCarHandle,
} from '../engine/garageCarBuilder';
import { registerGlbRenderer } from '../engine/glbCarRig';
import { createProceduralTextures } from '../engine/proceduralTextures';
import {
  GARAGE_PARTS,
  getAverageCarConditionPct,
  loadGarageCondition,
  repairAllCarParts,
  repairCarPart,
  simulateCarWearForDiagnostic,
} from '../persistence/garageStore';
import {
  CarEraId,
  CarVariantSpec,
  GarageCarCondition,
  GaragePartId,
  LiveryOption,
} from '../types/racing';
import { useDeviceProfile } from '../ui/useDeviceProfile';

interface GarageSectionProps {
  selectedEra: CarEraId;
  selectedVariantId?: string;
  selectedLivery: LiveryOption;
  onSelectEraAndCar: (era: CarEraId, variant: CarVariantSpec, livery: LiveryOption) => void;
}

function getConditionTone(pct: number): {
  badge: string;
  bar: string;
  text: string;
  statusLabel: string;
} {
  if (pct >= 85) {
    return {
      badge: 'bg-emerald-500/15 text-emerald-700 border-emerald-500/30',
      bar: 'bg-emerald-500',
      text: 'text-emerald-700',
      statusLabel: 'Optimal',
    };
  }
  if (pct >= 60) {
    return {
      badge: 'bg-amber-500/15 text-amber-800 border-amber-500/30',
      bar: 'bg-amber-500',
      text: 'text-amber-700',
      statusLabel: 'Worn',
    };
  }
  return {
    badge: 'bg-rose-500/15 text-rose-700 border-rose-500/30',
    bar: 'bg-rose-500',
    text: 'text-rose-700',
    statusLabel: 'Critical',
  };
}

export const GarageSection: React.FC<GarageSectionProps> = ({
  selectedEra,
  selectedVariantId,
  selectedLivery,
  onSelectEraAndCar,
}) => {
  const device = useDeviceProfile();
  const isMobile = device.isMobileOrTablet;

  const [condition, setCondition] = useState<GarageCarCondition>(() =>
    loadGarageCondition(selectedEra)
  );
  const [selectedPart, setSelectedPart] = useState<GaragePartId | null>('frontAero');
  const [hoveredPart, setHoveredPart] = useState<GaragePartId | null>(null);
  const [exploded, setExploded] = useState(false);
  const [repairFlash, setRepairFlash] = useState<string | null>(null);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const carHandleRef = useRef<GarageCarHandle | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);
  const stateRef = useRef({
    condition,
    selectedPart,
    hoveredPart,
    exploded,
  });

  stateRef.current = {
    condition,
    selectedPart,
    hoveredPart,
    exploded,
  };

  useEffect(() => {
    setCondition(loadGarageCondition(selectedEra));
  }, [selectedEra]);

  const activeCar = useMemo(() => getCarEraSpec(selectedEra), [selectedEra]);
  const activeVariant = useMemo(
    () => getCarVariantSpec(selectedEra, selectedVariantId),
    [selectedEra, selectedVariantId]
  );
  const avgConditionPct = useMemo(
    () => getAverageCarConditionPct(condition),
    [condition]
  );
  const needsRepairCount = useMemo(
    () => GARAGE_PARTS.filter((p) => condition[p.id] < 100).length,
    [condition]
  );
  const selectedPartMeta = useMemo(
    () => GARAGE_PARTS.find((p) => p.id === selectedPart) ?? GARAGE_PARTS[0],
    [selectedPart]
  );

  // Studio Three.js scene mount & per-car/livery rebuild
  useEffect(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;

    const dev = getDeviceProfile();
    const isSoftwareGl = (() => {
      try {
        const gl = document.createElement('canvas').getContext('webgl2');
        if (!gl) return true;
        const ext = gl.getExtension('WEBGL_debug_renderer_info');
        const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
        const gpu = String(gl.getParameter(param));
        gl.getExtension('WEBGL_lose_context')?.loseContext();
        return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
      } catch {
        return true;
      }
    })();

    const renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: !isSoftwareGl && !dev.isMobilePhone,
      alpha: false,
      powerPreference: 'high-performance',
    });
    registerGlbRenderer(renderer);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.AgXToneMapping;
    renderer.toneMappingExposure = 1.06;
    renderer.setPixelRatio(getRecommendedPixelRatio('Auto', isSoftwareGl, dev));
    renderer.shadowMap.enabled = !isSoftwareGl && !dev.isMobilePhone;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const w = Math.max(1, container.clientWidth || window.innerWidth);
    const h = Math.max(1, container.clientHeight || window.innerHeight);
    renderer.setSize(w, h, false);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0xdbe3ea);
    scene.fog = new THREE.Fog(0xdbe3ea, 14, 34);

    const pmrem = new THREE.PMREMGenerator(renderer);
    const roomEnv = new RoomEnvironment();
    const envTarget = pmrem.fromScene(roomEnv, 0.04);
    scene.environment = envTarget.texture;
    roomEnv.dispose();
    pmrem.dispose();

    const camera = new THREE.PerspectiveCamera(38, w / h, 0.1, 80);
    camera.position.set(3.9, 1.85, 4.1);
    cameraRef.current = camera;

    const controls = new OrbitControls(camera, canvas);
    controls.enableDamping = true;
    controls.dampingFactor = 0.075;
    controls.target.set(0, 0.45, 0);
    controls.minDistance = 2.0;
    controls.maxDistance = 8.6;
    controls.maxPolarAngle = Math.PI * 0.48;
    controls.minPolarAngle = 0.15;
    controls.enablePan = false;
    controlsRef.current = controls;

    // Key, fill, rim studio bay lighting
    const hemi = new THREE.HemisphereLight(0xf8fafc, 0x94a3b8, 0.95);
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xfffbeb, 2.2);
    keyLight.position.set(5.5, 7.5, 4.5);
    keyLight.castShadow = !isSoftwareGl && !dev.isMobilePhone;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.near = 1;
    keyLight.shadow.camera.far = 20;
    keyLight.shadow.camera.left = -4;
    keyLight.shadow.camera.right = 4;
    keyLight.shadow.camera.top = 4;
    keyLight.shadow.camera.bottom = -4;
    keyLight.shadow.bias = -0.0005;
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0xdbeafe, 1.05);
    rimLight.position.set(-5.0, 3.8, -4.5);
    scene.add(rimLight);

    // Subtle studio floor turntable & contact plinth
    const floorGeo = new THREE.CircleGeometry(14, 64);
    floorGeo.rotateX(-Math.PI / 2);
    const floorMat = new THREE.MeshStandardMaterial({
      color: 0xcad3dc,
      roughness: 0.72,
      metalness: 0.08,
    });
    const floorMesh = new THREE.Mesh(floorGeo, floorMat);
    floorMesh.receiveShadow = true;
    scene.add(floorMesh);

    const ringGeo = new THREE.RingGeometry(2.38, 2.44, 72);
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0x06b6d4,
      transparent: true,
      opacity: 0.38,
    });
    const ringMesh = new THREE.Mesh(ringGeo, ringMat);
    ringMesh.position.y = 0.004;
    scene.add(ringMesh);

    const textures = createProceduralTextures(renderer.capabilities.getMaxAnisotropy());
    const carHandle = createGarageCarModel(
      selectedEra,
      selectedLivery,
      textures,
      activeVariant.number
    );
    carHandle.root.rotation.y = Math.PI * 0.16;
    scene.add(carHandle.root);
    carHandleRef.current = carHandle;

    let disposed = false;
    if (carHandle.upgradeGlbModel) {
      void carHandle.upgradeGlbModel(
        renderer.capabilities.getMaxAnisotropy(),
        () => disposed
      );
    }

    // Pointer raycasting for clicking / hovering parts on the 3D vehicle
    const raycaster = new THREE.Raycaster();
    const pointerNdc = new THREE.Vector2();
    let pickables: THREE.Mesh[] = [];
    let pointerDownXY: { x: number; y: number } | null = null;

    const getHitPart = (clientX: number, clientY: number): GaragePartId | null => {
      const rect = canvas.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return null;
      pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointerNdc, camera);
      const hits = raycaster.intersectObjects(pickables, false);
      if (hits.length === 0) return null;
      return carHandle.resolvePartFromObject(hits[0].object);
    };

    const handlePointerDown = (e: PointerEvent) => {
      pointerDownXY = { x: e.clientX, y: e.clientY };
    };

    const handlePointerMove = (e: PointerEvent) => {
      const part = getHitPart(e.clientX, e.clientY);
      canvas.style.cursor = part ? 'pointer' : 'grab';
      if (stateRef.current.hoveredPart !== part) {
        setHoveredPart(part);
      }
    };

    const handlePointerUp = (e: PointerEvent) => {
      if (!pointerDownXY) return;
      const dx = e.clientX - pointerDownXY.x;
      const dy = e.clientY - pointerDownXY.y;
      pointerDownXY = null;
      if (dx * dx + dy * dy > 36) return; // Dragged camera orbit; ignore click
      const part = getHitPart(e.clientX, e.clientY);
      if (part) {
        setSelectedPart(part);
      }
    };

    canvas.addEventListener('pointerdown', handlePointerDown);
    canvas.addEventListener('pointermove', handlePointerMove);
    canvas.addEventListener('pointerup', handlePointerUp);

    const resizeObserver = new ResizeObserver((entries) => {
      if (disposed) return;
      const entry = entries[0];
      if (!entry) return;
      const nw = Math.max(1, Math.round(entry.contentRect.width));
      const nh = Math.max(1, Math.round(entry.contentRect.height));
      camera.aspect = nw / nh;
      camera.updateProjectionMatrix();
      renderer.setSize(nw, nh, false);
    });
    resizeObserver.observe(container);

    let rafId = 0;
    const t0 = performance.now();
    const animate = () => {
      if (disposed) return;
      const t = (performance.now() - t0) * 0.001;
      const s = stateRef.current;
      pickables = carHandle.updateVisualState({
        t,
        condition: s.condition,
        selectedPart: s.selectedPart,
        hoveredPart: s.hoveredPart,
        exploded: s.exploded,
      });
      controls.update();
      renderer.render(scene, camera);
      rafId = requestAnimationFrame(animate);
    };
    rafId = requestAnimationFrame(animate);

    return () => {
      disposed = true;
      cancelAnimationFrame(rafId);
      resizeObserver.disconnect();
      canvas.removeEventListener('pointerdown', handlePointerDown);
      canvas.removeEventListener('pointermove', handlePointerMove);
      canvas.removeEventListener('pointerup', handlePointerUp);
      controls.dispose();
      carHandleRef.current = null;
      cameraRef.current = null;
      controlsRef.current = null;
      carHandle.dispose();
      textures.dispose();
      floorGeo.dispose();
      floorMat.dispose();
      ringGeo.dispose();
      ringMat.dispose();
      envTarget.dispose();
      renderer.dispose();
    };
  }, [selectedEra, selectedLivery, activeVariant.number]);

  const focusCameraOnPart = (partId: GaragePartId) => {
    const handle = carHandleRef.current;
    const camera = cameraRef.current;
    const controls = controlsRef.current;
    if (!handle || !camera || !controls) return;

    const localCenter = handle.getPartLocalCenter(partId);
    const worldTarget = localCenter.applyMatrix4(handle.root.matrixWorld);
    controls.target.copy(worldTarget);
    const dir = new THREE.Vector3()
      .subVectors(camera.position, worldTarget)
      .normalize();
    if (dir.lengthSq() < 0.01) dir.set(0.6, 0.35, 0.7).normalize();
    camera.position.copy(worldTarget).addScaledVector(dir, 3.1);
    controls.update();
  };

  const resetView = () => {
    const camera = cameraRef.current;
    const controls = controlsRef.current;
    if (!camera || !controls) return;
    controls.target.set(0, 0.45, 0);
    camera.position.set(3.9, 1.85, 4.1);
    controls.update();
  };

  const triggerFlash = (msg: string) => {
    setRepairFlash(msg);
    window.setTimeout(() => {
      setRepairFlash((cur) => (cur === msg ? null : cur));
    }, 1800);
  };

  const handleFixPart = (partId: GaragePartId) => {
    const next = repairCarPart(selectedEra, partId);
    setCondition({ ...next });
    const meta = GARAGE_PARTS.find((p) => p.id === partId);
    triggerFlash(`${meta?.label ?? 'Component'} restored to 100%`);
  };

  const handleFixAll = () => {
    const next = repairAllCarParts(selectedEra);
    setCondition({ ...next });
    triggerFlash(`All 7 ${activeCar.shortLabel} systems restored to 100%`);
  };

  const handleSimulateWear = () => {
    const next = simulateCarWearForDiagnostic(selectedEra);
    setCondition({ ...next });
    triggerFlash('Track wear inspection loaded — click glowing parts to repair');
  };

  const selectedPct = condition[selectedPartMeta.id];
  const selectedTone = getConditionTone(selectedPct);

  return (
    <div
      ref={containerRef}
      className="relative w-full h-full min-h-[460px] rounded-[22px] overflow-hidden bg-[#dbe3ea] border border-black/10 shadow-sm select-none"
    >
      <canvas ref={canvasRef} className="w-full h-full block touch-none" />

      {/* Top Garage Selector & Studio Controls */}
      <div className="pointer-events-none absolute top-3 left-3 right-3 flex flex-wrap items-start justify-between gap-2">
        {/* Car Switcher */}
        <div className="pointer-events-auto gorace-glass-lite rounded-[16px] p-1.5 flex flex-wrap items-center gap-1 max-w-full">
          {getVisibleCarEras(CAR_ERAS).map((car) => {
            const active = car.id === selectedEra;
            return (
              <button
                key={car.id}
                type="button"
                aria-pressed={active}
                onClick={() => {
                  const defaultVariant = car.variants[0];
                  const defaultLiv =
                    LIVERIES.find((l) => l.id === defaultVariant.liveryId) ?? selectedLivery;
                  onSelectEraAndCar(car.id, defaultVariant, defaultLiv);
                }}
                className={`min-h-[36px] px-3 py-1 rounded-[11px] text-[12px] font-medium transition-all cursor-pointer ${
                  active
                    ? 'bg-[#1a1d20] text-white shadow-xs'
                    : 'text-[#3d4349] hover:bg-black/[0.06]'
                }`}
              >
                {car.shortLabel}
              </button>
            );
          })}
        </div>

        {/* Studio Utility Actions */}
        <div className="pointer-events-auto flex flex-wrap items-center gap-1.5">
          {/* Livery Quick Swatches */}
          <div className="gorace-glass-lite rounded-full px-2 py-1 flex items-center gap-1">
            {LIVERIES.slice(0, 6).map((liv) => {
              const active = liv.id === selectedLivery.id;
              return (
                <button
                  key={liv.id}
                  type="button"
                  title={liv.name}
                  aria-label={`Paint ${liv.name}`}
                  onClick={() => onSelectEraAndCar(selectedEra, activeVariant, liv)}
                  className="w-6 h-6 flex items-center justify-center rounded-full cursor-pointer"
                >
                  <span
                    className={`w-4 h-4 rounded-full border border-black/20 transition-transform ${
                      active ? 'ring-2 ring-[#1a1d20] ring-offset-1 scale-110' : 'hover:scale-110'
                    }`}
                    style={{ backgroundColor: liv.primary }}
                  />
                </button>
              );
            })}
          </div>

          <button
            type="button"
            aria-pressed={exploded}
            onClick={() => setExploded((v) => !v)}
            className={`min-h-[36px] px-3 rounded-full text-[11.5px] font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
              exploded
                ? 'bg-[#0891b2] text-white shadow-xs'
                : 'gorace-glass-lite text-[#1a1d20] hover:bg-white/95'
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            <span>{exploded ? 'Assemble' : 'Explode'}</span>
          </button>

          <button
            type="button"
            onClick={handleSimulateWear}
            title="Apply track wear to test repair workflow"
            className="min-h-[36px] px-3 rounded-full text-[11.5px] font-medium gorace-glass-lite text-[#1a1d20] hover:bg-white/95 inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Sparkles className="w-3.5 h-3.5 text-amber-600" />
            <span>Test Wear</span>
          </button>

          <button
            type="button"
            onClick={resetView}
            className="min-h-[36px] px-2.5 rounded-full text-[11.5px] font-medium gorace-glass-lite text-[#1a1d20] hover:bg-white/95 inline-flex items-center gap-1 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            {!isMobile && <span>Reset</span>}
          </button>
        </div>
      </div>

      {/* Transient Confirmation Banner */}
      {repairFlash && (
        <div className="pointer-events-none absolute top-16 left-1/2 -translate-x-1/2 bg-[#14171a] text-white px-4 py-1.5 rounded-full text-[12px] font-medium flex items-center gap-1.5 shadow-lg">
          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
          <span>{repairFlash}</span>
        </div>
      )}

      {/* Bottom Interactive 3D Repair & Inspection Dock */}
      <div className="pointer-events-none absolute bottom-3 left-3 right-3 flex flex-col gap-2">
        {/* Selected Component Repair Card + Car Summary */}
        <div className="pointer-events-auto gorace-glass rounded-[18px] p-3 sm:p-3.5 flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#555b62]">
                {activeCar.name} · {activeCar.powertrain}
              </span>
              <span
                className={`text-[11px] font-semibold px-2 py-0.5 rounded-full border ${
                  getConditionTone(avgConditionPct).badge
                }`}
              >
                Overall {avgConditionPct}%
              </span>
            </div>

            <div className="mt-1 flex flex-wrap items-center gap-2">
              <h3 className="text-[14.5px] sm:text-[15.5px] font-semibold text-[#15181b]">
                {selectedPartMeta.label}
              </h3>
              <span
                className={`text-[11px] font-semibold px-2 py-0.5 rounded-full border tabular-nums ${selectedTone.badge}`}
              >
                {selectedPct}% · {selectedTone.statusLabel}
              </span>
            </div>

            <p className="mt-0.5 text-[11.5px] text-[#4c5258] line-clamp-2">
              {selectedPartMeta.description} Click any component directly on the 3D car or below to inspect and service.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={selectedPct >= 100}
              onClick={() => handleFixPart(selectedPartMeta.id)}
              className="min-h-[40px] px-4 py-2 rounded-full text-[12.5px] font-semibold bg-[#1a1d20] text-white hover:bg-[#2c3137] disabled:opacity-45 disabled:cursor-default inline-flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <Wrench className="w-3.5 h-3.5" />
              <span>
                {selectedPct >= 100 ? 'Component 100%' : selectedPartMeta.repairActionLabel}
              </span>
            </button>

            <button
              type="button"
              disabled={needsRepairCount === 0}
              onClick={handleFixAll}
              className="min-h-[40px] px-4 py-2 rounded-full text-[12.5px] font-semibold bg-[#dc2626] text-white hover:bg-[#b91c1c] disabled:bg-emerald-600 disabled:opacity-85 disabled:cursor-default inline-flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>
                {needsRepairCount === 0
                  ? 'Garage Ready (100%)'
                  : `Fix All (${needsRepairCount})`}
              </span>
            </button>
          </div>
        </div>

        {/* 7-Part Quick Inspection Strip */}
        <div className="pointer-events-auto grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-1.5">
          {GARAGE_PARTS.map((part) => {
            const pct = condition[part.id];
            const active = selectedPartMeta.id === part.id;
            const tone = getConditionTone(pct);
            return (
              <button
                key={part.id}
                type="button"
                aria-pressed={active}
                onClick={() => {
                  setSelectedPart(part.id);
                  focusCameraOnPart(part.id);
                }}
                className={`rounded-[13px] px-2.5 py-2 text-left transition-all cursor-pointer border ${
                  active
                    ? 'bg-white text-[#14171a] border-[#0891b2] ring-1 ring-[#0891b2] shadow-sm'
                    : 'gorace-glass-lite text-[#22262a] border-black/10 hover:bg-white/90'
                }`}
              >
                <div className="flex items-center justify-between gap-1 text-[10.5px] text-[#555b62]">
                  <span className="truncate font-medium">{part.system}</span>
                  <span className={`font-bold tabular-nums ${tone.text}`}>{pct}%</span>
                </div>
                <div className="mt-0.5 text-[11.5px] font-semibold truncate text-[#14171a]">
                  {part.label.split('&')[0].trim()}
                </div>
                <div className="mt-1.5 h-1.5 w-full rounded-full bg-black/10 overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all ${tone.bar}`}
                    style={{ width: `${pct}%` }}
                  />
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};
