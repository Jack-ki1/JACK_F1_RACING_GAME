import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CarFront,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  CircleDot,
  Cog,
  Disc,
  Layers,
  Paintbrush,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  Volume2,
  Wind,
  Wrench,
} from 'lucide-react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { CAR_ERAS, getCarEraSpec, getCarVariantSpec } from '../data/cars';
import { LIVERIES } from '../data/circuits';
import { getVisibleCarEras } from '../domain/featureFlags';
import { ProceduralAudioEngine } from '../engine/audioEngine';
import {
  getDeviceProfile,
  getRecommendedPixelRatio,
  shouldEnableShadows,
  shouldUseAntialias,
} from '../engine/deviceProfile';
import {
  createGarageCarModel,
  GarageCarHandle,
  GarageStudioStyling,
} from '../engine/garageCarBuilder';
import { preloadVisibleGarageCars, registerGlbRenderer } from '../engine/glbCarRig';
import { createProceduralTextures, ProceduralTexturePack } from '../engine/proceduralTextures';
import {
  CarUpgradeDept,
  CarUpgradeLevels,
  GARAGE_PARTS,
  GARAGE_UPGRADE_DEPTS,
  getAverageCarConditionPct,
  getUpgradeCost,
  loadCareerCredits,
  loadCarUpgrades,
  loadGarageCondition,
  purchaseCarUpgrade,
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

type WorkshopCategory =
  | 'aero'
  | 'wing'
  | 'wheels'
  | 'paint'
  | 'suspension'
  | 'powertrain'
  | 'brakes'
  | 'diagnostics';

interface RimFinishOption {
  id: string;
  name: string;
  note: string;
  colorHex: number;
  swatch: string;
  metalness: number;
  roughness: number;
  costCr: number;
}

interface CaliperOption {
  id: string;
  name: string;
  colorHex: number;
  swatch: string;
}

const RIM_FINISHES: RimFinishOption[] = [
  {
    id: 'gold-forged',
    name: 'Forged Motorsport Gold',
    note: 'Deep-dish bronze-gold alloy lip with brushed satin clearcoat.',
    colorHex: 0xc89232,
    swatch: '#c89232',
    metalness: 0.88,
    roughness: 0.22,
    costCr: 0,
  },
  {
    id: 'bronze-satin',
    name: 'Satin Race Bronze',
    note: 'Anodized endurance bronze finish engineered for thermal stability.',
    colorHex: 0x8f6b43,
    swatch: '#8f6b43',
    metalness: 0.82,
    roughness: 0.30,
    costCr: 0,
  },
  {
    id: 'silver-chrome',
    name: 'Machined Silver Alloy',
    note: 'Diamond-cut silver metallic alloy with mirror lip highlight.',
    colorHex: 0xdce2ea,
    swatch: '#dce2ea',
    metalness: 0.92,
    roughness: 0.16,
    costCr: 0,
  },
  {
    id: 'stealth-graphite',
    name: 'Graphite Forged Black',
    note: 'Low-glare matte anthracite magnesium center-lock finish.',
    colorHex: 0x262b34,
    swatch: '#262b34',
    metalness: 0.65,
    roughness: 0.36,
    costCr: 0,
  },
];

const CALIPER_OPTIONS: CaliperOption[] = [
  { id: 'cal-gold', name: 'Brembo Gold', colorHex: 0xd99b26, swatch: '#d99b26' },
  { id: 'cal-red', name: 'Corsa Red', colorHex: 0xdc2626, swatch: '#dc2626' },
  { id: 'cal-sky', name: 'Cobalt Sky', colorHex: 0x0284c7, swatch: '#0284c7' },
  { id: 'cal-dark', name: 'Carbon Graphite', colorHex: 0x334155, swatch: '#334155' },
];

const DEFAULT_CAM_POS = new THREE.Vector3(2.22, 0.84, 3.08);
const DEFAULT_CAM_TARGET = new THREE.Vector3(0.02, 0.44, 0.04);

function createStudioTileTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#3c434f';
    ctx.fillRect(0, 0, size, size);

    const tile = size / 4;
    for (let r = 0; r < 4; r++) {
      for (let c = 0; c < 4; c++) {
        const shade = (r + c) % 2 === 0 ? '#49515f' : '#353b47';
        ctx.fillStyle = shade;
        ctx.fillRect(c * tile + 2, r * tile + 2, tile - 4, tile - 4);

        const grad = ctx.createLinearGradient(
          c * tile,
          r * tile,
          (c + 1) * tile,
          (r + 1) * tile
        );
        grad.addColorStop(0, 'rgba(255,255,255,0.08)');
        grad.addColorStop(1, 'rgba(0,0,0,0.12)');
        ctx.fillStyle = grad;
        ctx.fillRect(c * tile + 2, r * tile + 2, tile - 4, tile - 4);
      }
    }

    ctx.strokeStyle = 'rgba(18, 22, 28, 0.65)';
    ctx.lineWidth = 2;
    for (let i = 0; i <= 4; i++) {
      const p = i * tile;
      ctx.beginPath();
      ctx.moveTo(p, 0);
      ctx.lineTo(p, size);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, p);
      ctx.lineTo(size, p);
      ctx.stroke();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(9, 9);
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}

function getConditionTone(pct: number): {
  badge: string;
  text: string;
  statusLabel: string;
} {
  if (pct >= 85) {
    return {
      badge: 'bg-emerald-500/15 text-emerald-800 border-emerald-600/35',
      text: 'text-emerald-700',
      statusLabel: 'Optimal',
    };
  }
  if (pct >= 60) {
    return {
      badge: 'bg-amber-500/15 text-amber-800 border-amber-600/35',
      text: 'text-amber-700',
      statusLabel: 'Worn',
    };
  }
  return {
    badge: 'bg-rose-500/15 text-rose-800 border-rose-600/40',
    text: 'text-rose-700',
    statusLabel: 'Critical',
  };
}

function buildRadarPoints(values: readonly number[], cx: number, cy: number, radius: number): string {
  return values
    .map((val, idx) => {
      const angle = -Math.PI / 2 + (idx * Math.PI * 2) / values.length;
      const r = (Math.max(12, Math.min(100, val)) / 100) * radius;
      const x = cx + Math.cos(angle) * r;
      const y = cy + Math.sin(angle) * r;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');
}

export const GarageSection: React.FC<GarageSectionProps> = ({
  selectedEra,
  selectedVariantId,
  selectedLivery,
  onSelectEraAndCar,
}) => {
  const device = useDeviceProfile();
  const isMobile = device.isMobileOrTablet;
  const isCompactWidth = device.viewportWidth < 1024;

  const [condition, setCondition] = useState<GarageCarCondition>(() =>
    loadGarageCondition(selectedEra)
  );
  const [credits, setCredits] = useState<number>(() => loadCareerCredits());
  const [upgrades, setUpgrades] = useState<CarUpgradeLevels>(() => loadCarUpgrades(selectedEra));
  const [category, setCategory] = useState<WorkshopCategory>('aero');
  const [dockCollapsed, setDockCollapsed] = useState(false);
  const [selectedPart, setSelectedPart] = useState<GaragePartId | null>(null);
  const [hoveredPart, setHoveredPart] = useState<GaragePartId | null>(null);
  const [exploded, setExploded] = useState(false);
  const [rimFinishId, setRimFinishId] = useState<string>('gold-forged');
  const [caliperId, setCaliperId] = useState<string>('cal-gold');
  const [loweredStance, setLoweredStance] = useState<boolean>(true);
  const [repairFlash, setRepairFlash] = useState<string | null>(null);
  const [revActive, setRevActive] = useState<boolean>(false);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const carouselRef = useRef<HTMLDivElement | null>(null);
  const carHandleRef = useRef<GarageCarHandle | null>(null);
  const sceneRef = useRef<THREE.Scene | null>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const texturesRef = useRef<ProceduralTexturePack | null>(null);
  const garageAudioRef = useRef<ProceduralAudioEngine | null>(null);
  const revRafRef = useRef<number | null>(null);
  const maxAnisoRef = useRef<number>(4);
  const isSoftwareGlRef = useRef<boolean>(false);
  const carLoadSeqRef = useRef<number>(0);
  const studioMountedRef = useRef<boolean>(false);
  const selectedLiveryRef = useRef<LiveryOption>(selectedLivery);
  selectedLiveryRef.current = selectedLivery;
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);
  const cameraTweenRef = useRef({
    active: false,
    pos: DEFAULT_CAM_POS.clone(),
    target: DEFAULT_CAM_TARGET.clone(),
  });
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

  const stopEngineRev = () => {
    if (revRafRef.current !== null) {
      cancelAnimationFrame(revRafRef.current);
      revRafRef.current = null;
    }
    garageAudioRef.current?.update(0, 0, 0, 0, false, false, false);
    setRevActive(false);
  };

  useEffect(() => {
    setCondition(loadGarageCondition(selectedEra));
    setCredits(loadCareerCredits());
    setUpgrades({ ...loadCarUpgrades(selectedEra) });
    stopEngineRev();
    garageAudioRef.current?.setVoice(getCarEraSpec(selectedEra).audioVoice);
  }, [selectedEra]);

  useEffect(() => {
    return () => {
      if (revRafRef.current !== null) {
        cancelAnimationFrame(revRafRef.current);
        revRafRef.current = null;
      }
      garageAudioRef.current?.dispose();
      garageAudioRef.current = null;
    };
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'h' || e.key === 'H') {
        if (document.activeElement?.tagName === 'INPUT') return;
        setDockCollapsed((v) => !v);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const studioStyling = useMemo<GarageStudioStyling>(() => {
    const rim = RIM_FINISHES.find((r) => r.id === rimFinishId) ?? RIM_FINISHES[0];
    const cal = CALIPER_OPTIONS.find((c) => c.id === caliperId) ?? CALIPER_OPTIONS[0];
    return {
      rimColorHex: rim.colorHex,
      rimMetalness: rim.metalness,
      rimRoughness: rim.roughness,
      caliperColorHex: cal.colorHex,
      stanceDropM: loweredStance ? -0.016 : 0,
    };
  }, [rimFinishId, caliperId, loweredStance]);

  const studioStylingRef = useRef<GarageStudioStyling>(studioStyling);
  studioStylingRef.current = studioStyling;

  useEffect(() => {
    carHandleRef.current?.setStudioStyling(studioStyling);
  }, [studioStyling]);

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
    isSoftwareGlRef.current = isSoftwareGl;

    const renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: shouldUseAntialias(isSoftwareGl, dev),
      alpha: false,
      powerPreference: 'high-performance',
    });
    rendererRef.current = renderer;
    registerGlbRenderer(renderer);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.AgXToneMapping;
    renderer.toneMappingExposure = 1.16;
    renderer.setPixelRatio(getRecommendedPixelRatio('High', isSoftwareGl, dev));
    renderer.shadowMap.enabled = shouldEnableShadows('High', isSoftwareGl, dev);
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const w = Math.max(1, container.clientWidth || window.innerWidth);
    const h = Math.max(1, container.clientHeight || window.innerHeight);
    renderer.setSize(w, h, false);

    // Bright cool-silver architectural studio cyclorama matching reference showroom
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0xd2dae3);
    scene.fog = new THREE.Fog(0xd2dae3, 13, 30);
    sceneRef.current = scene;

    const pmrem = new THREE.PMREMGenerator(renderer);
    const roomEnv = new RoomEnvironment();
    const envTarget = pmrem.fromScene(roomEnv, 0.04);
    scene.environment = envTarget.texture;
    roomEnv.dispose();
    pmrem.dispose();

    const camera = new THREE.PerspectiveCamera(30, w / h, 0.08, 45);
    camera.position.copy(DEFAULT_CAM_POS);
    cameraRef.current = camera;

    const controls = new OrbitControls(camera, canvas);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.08;
    controls.target.copy(DEFAULT_CAM_TARGET);
    controls.minDistance = 1.45;
    controls.maxDistance = 6.2;
    controls.maxPolarAngle = Math.PI * 0.485;
    controls.minPolarAngle = 0.14;
    controls.enablePan = false;
    controlsRef.current = controls;

    const cancelTweenOnUserInput = () => {
      cameraTweenRef.current.active = false;
    };
    controls.addEventListener('start', cancelTweenOnUserInput);

    // 3-point automotive studio lighting + GPU softbox panels
    const hemi = new THREE.HemisphereLight(0xffffff, 0x4b5563, 0.95);
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xfffdf7, 2.25);
    keyLight.position.set(5.2, 7.6, 4.8);
    keyLight.castShadow = shouldEnableShadows('High', isSoftwareGl, dev);
    keyLight.shadow.mapSize.set(dev.isMobilePhone ? 1024 : 2048, dev.isMobilePhone ? 1024 : 2048);
    keyLight.shadow.camera.near = 1;
    keyLight.shadow.camera.far = 20;
    keyLight.shadow.camera.left = -4;
    keyLight.shadow.camera.right = 4;
    keyLight.shadow.camera.top = 4;
    keyLight.shadow.camera.bottom = -4;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.02;
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0xe0f2fe, 1.35);
    rimLight.position.set(-5.0, 3.8, -4.5);
    scene.add(rimLight);

    const warmFill = new THREE.DirectionalLight(0xfef3c7, 0.55);
    warmFill.position.set(3.2, 2.0, -5.0);
    scene.add(warmFill);

    const frontSoftFill = new THREE.DirectionalLight(0xf8fafc, 0.95);
    frontSoftFill.position.set(2.2, 3.2, 5.4);
    scene.add(frontSoftFill);

    // Overhead studio light-box strips for crisp automotive reflections
    const softboxGeo = new THREE.PlaneGeometry(6.8, 1.1);
    softboxGeo.rotateX(Math.PI / 2);
    const softboxMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const topStripA = new THREE.Mesh(softboxGeo, softboxMat);
    topStripA.position.set(0, 4.3, 0.9);
    const topStripB = new THREE.Mesh(softboxGeo, softboxMat);
    topStripB.position.set(0, 4.1, -1.6);
    scene.add(topStripA, topStripB);

    // Curved cyclorama studio wall
    const cycGeo = new THREE.CylinderGeometry(14, 14, 10, 48, 1, true, Math.PI * 0.4, Math.PI * 1.2);
    const cycMat = new THREE.MeshStandardMaterial({
      color: 0xd9e1ea,
      roughness: 0.88,
      metalness: 0.04,
      side: THREE.BackSide,
    });
    const cycMesh = new THREE.Mesh(cycGeo, cycMat);
    cycMesh.position.y = 4.6;
    scene.add(cycMesh);

    // Glossy reflective slate & silver tiled showroom floor
    const maxAniso = renderer.capabilities.getMaxAnisotropy();
    maxAnisoRef.current = maxAniso;
    const floorTileTex = createStudioTileTexture(maxAniso);
    const floorGeo = new THREE.CircleGeometry(15, 72);
    floorGeo.rotateX(-Math.PI / 2);
    const floorMat = new THREE.MeshPhysicalMaterial({
      map: floorTileTex,
      color: 0xcbd4df,
      roughness: 0.22,
      metalness: 0.36,
      clearcoat: 0.94,
      clearcoatRoughness: 0.12,
      envMapIntensity: 1.45,
    });
    const floorMesh = new THREE.Mesh(floorGeo, floorMat);
    floorMesh.receiveShadow = true;
    scene.add(floorMesh);

    const ringGeo = new THREE.RingGeometry(2.48, 2.52, 72);
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xf59e0b,
      transparent: true,
      opacity: 0.42,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });
    const ringMesh = new THREE.Mesh(ringGeo, ringMat);
    ringMesh.position.y = 0.005;
    scene.add(ringMesh);

    const textures = createProceduralTextures(maxAniso);
    texturesRef.current = textures;
    studioMountedRef.current = true;
    if (!dev.isMobileOrTablet) {
      preloadVisibleGarageCars(selectedEra);
    }

    const raycaster = new THREE.Raycaster();
    const pointerNdc = new THREE.Vector2();
    let pickables: THREE.Mesh[] = [];
    let pointerDownXY: { x: number; y: number } | null = null;
    let lastHoverCheck = 0;

    const getHitPart = (clientX: number, clientY: number): GaragePartId | null => {
      const handle = carHandleRef.current;
      if (!handle) return null;
      const rect = canvas.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return null;
      pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointerNdc, camera);
      const hits = raycaster.intersectObjects(pickables, false);
      if (hits.length === 0) return null;
      return handle.resolvePartFromObject(hits[0].object);
    };

    const handlePointerDown = (e: PointerEvent) => {
      pointerDownXY = { x: e.clientX, y: e.clientY };
    };

    const handlePointerMove = (e: PointerEvent) => {
      const now = performance.now();
      if (now - lastHoverCheck < 45) return;
      lastHoverCheck = now;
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
      if (dx * dx + dy * dy > 36) return;
      const part = getHitPart(e.clientX, e.clientY);
      if (part) {
        setSelectedPart(part);
      }
    };

    canvas.addEventListener('pointerdown', handlePointerDown);
    canvas.addEventListener('pointermove', handlePointerMove);
    canvas.addEventListener('pointerup', handlePointerUp);

    const resizeObserver = new ResizeObserver((entries) => {
      if (!studioMountedRef.current) return;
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
    let prevNow = t0;
    const animate = (now: number) => {
      if (!studioMountedRef.current) return;
      const dt = Math.min(0.05, Math.max(0.001, (now - prevNow) * 0.001));
      prevNow = now;
      const t = (now - t0) * 0.001;
      const s = stateRef.current;

      const activeHandle = carHandleRef.current;
      if (activeHandle) {
        pickables = activeHandle.updateVisualState({
          t,
          dt,
          condition: s.condition,
          selectedPart: s.selectedPart,
          hoveredPart: s.hoveredPart,
          exploded: s.exploded,
        });
      } else {
        pickables = [];
      }

      const tween = cameraTweenRef.current;
      if (tween.active) {
        controls.target.x = THREE.MathUtils.damp(controls.target.x, tween.target.x, 7.5, dt);
        controls.target.y = THREE.MathUtils.damp(controls.target.y, tween.target.y, 7.5, dt);
        controls.target.z = THREE.MathUtils.damp(controls.target.z, tween.target.z, 7.5, dt);
        camera.position.x = THREE.MathUtils.damp(camera.position.x, tween.pos.x, 7.5, dt);
        camera.position.y = THREE.MathUtils.damp(camera.position.y, tween.pos.y, 7.5, dt);
        camera.position.z = THREE.MathUtils.damp(camera.position.z, tween.pos.z, 7.5, dt);
        if (
          camera.position.distanceToSquared(tween.pos) < 0.0004 &&
          controls.target.distanceToSquared(tween.target) < 0.0004
        ) {
          camera.position.copy(tween.pos);
          controls.target.copy(tween.target);
          tween.active = false;
        }
      }

      controls.update();
      renderer.render(scene, camera);
      rafId = requestAnimationFrame(animate);
    };
    rafId = requestAnimationFrame(animate);

    return () => {
      studioMountedRef.current = false;
      ++carLoadSeqRef.current;
      cancelAnimationFrame(rafId);
      resizeObserver.disconnect();
      controls.removeEventListener('start', cancelTweenOnUserInput);
      canvas.removeEventListener('pointerdown', handlePointerDown);
      canvas.removeEventListener('pointermove', handlePointerMove);
      canvas.removeEventListener('pointerup', handlePointerUp);
      controls.dispose();
      const prevHandle = carHandleRef.current;
      carHandleRef.current = null;
      if (prevHandle) {
        scene.remove(prevHandle.root);
        prevHandle.dispose();
      }
      sceneRef.current = null;
      rendererRef.current = null;
      texturesRef.current = null;
      cameraRef.current = null;
      controlsRef.current = null;
      textures.dispose();
      floorTileTex.dispose();
      softboxGeo.dispose();
      softboxMat.dispose();
      cycGeo.dispose();
      cycMat.dispose();
      floorGeo.dispose();
      floorMat.dispose();
      ringGeo.dispose();
      ringMat.dispose();
      envTarget.dispose();
      renderer.dispose();
    };
  }, []);

  // Swap only the active car handle inside the persistent showroom studio
  useEffect(() => {
    const scene = sceneRef.current;
    const textures = texturesRef.current;
    const renderer = rendererRef.current;
    const camera = cameraRef.current;
    if (!scene || !textures || !studioMountedRef.current) return;

    const seq = ++carLoadSeqRef.current;
    const prevHandle = carHandleRef.current;
    if (prevHandle) {
      scene.remove(prevHandle.root);
      prevHandle.dispose();
      carHandleRef.current = null;
    }

    const carHandle = createGarageCarModel(
      selectedEra,
      selectedLiveryRef.current,
      textures,
      activeVariant.number
    );
    carHandle.root.rotation.y = Math.PI * 0.14;
    carHandle.setStudioStyling(studioStylingRef.current);
    scene.add(carHandle.root);
    carHandleRef.current = carHandle;
    setHoveredPart(null);

    if (renderer && camera && !isSoftwareGlRef.current) {
      renderer.compile(scene, camera);
    }

    let cancelled = false;
    if (carHandle.upgradeGlbModel) {
      void carHandle
        .upgradeGlbModel(maxAnisoRef.current, () => cancelled || !studioMountedRef.current || seq !== carLoadSeqRef.current)
        .then((ok) => {
          if (ok && !cancelled && studioMountedRef.current && seq === carLoadSeqRef.current) {
            carHandle.setLivery(selectedLiveryRef.current);
            carHandle.setStudioStyling(studioStylingRef.current);
          }
        });
    }

    return () => {
      cancelled = true;
      ++carLoadSeqRef.current;
      if (carHandleRef.current === carHandle) {
        scene.remove(carHandle.root);
        carHandle.dispose();
        carHandleRef.current = null;
      }
    };
  }, [selectedEra, activeVariant.number]);

  // Apply livery changes instantaneously without tearing down WebGL or re-cloning the car GLB
  useEffect(() => {
    carHandleRef.current?.setLivery(selectedLivery);
    carHandleRef.current?.setStudioStyling(studioStylingRef.current);
  }, [selectedLivery]);

  const focusCameraOnPart = (partId: GaragePartId) => {
    const handle = carHandleRef.current;
    const camera = cameraRef.current;
    if (!handle || !camera) return;

    const localCenter = handle.getPartLocalCenter(partId);
    const worldTarget = localCenter.applyMatrix4(handle.root.matrixWorld);
    const dir = new THREE.Vector3().subVectors(camera.position, worldTarget).normalize();
    if (dir.lengthSq() < 0.01) dir.set(0.6, 0.35, 0.7).normalize();
    cameraTweenRef.current.target.copy(worldTarget);
    cameraTweenRef.current.pos.copy(worldTarget).addScaledVector(dir, 2.25);
    cameraTweenRef.current.active = true;
  };

  const resetView = () => {
    cameraTweenRef.current.target.copy(DEFAULT_CAM_TARGET);
    cameraTweenRef.current.pos.copy(DEFAULT_CAM_POS);
    cameraTweenRef.current.active = true;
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

  const handlePurchaseUpgrade = (dept: CarUpgradeDept) => {
    const res = purchaseCarUpgrade(selectedEra, dept);
    if (!res.success) return;
    setCredits(res.credits);
    setUpgrades({ ...res.upgrades });
    const meta = GARAGE_UPGRADE_DEPTS.find((d) => d.dept === dept);
    triggerFlash(`${meta?.shortLabel ?? dept} upgraded to Level ${res.upgrades[dept]}`);
  };

  const handleToggleEngineRev = () => {
    if (revActive) {
      stopEngineRev();
      return;
    }

    if (!garageAudioRef.current) {
      garageAudioRef.current = new ProceduralAudioEngine();
    }
    const audio = garageAudioRef.current;
    audio.setVoice(activeCar.audioVoice);
    audio.setMuted(false);
    audio.setVolumes(0.85, 0.95, 0.65, 0.25);
    audio.unlock();

    const voiceId = activeCar.audioVoice;
    const isHybrid = voiceId === 'v6_hybrid' || voiceId === 'v10_hybrid';
    const startMs = performance.now();
    let shifted = false;
    let popped = false;
    setRevActive(true);

    const tick = (nowMs: number) => {
      const elapsedSec = (nowMs - startMs) * 0.001;
      if (elapsedSec >= 3.6) {
        stopEngineRev();
        return;
      }

      let rpm = 0.14;
      let throttle = 0.08;
      let ers = false;

      if (elapsedSec < 0.32) {
        rpm = 0.14 + Math.sin(elapsedSec * 14) * 0.012;
        throttle = 0.08;
      } else if (elapsedSec < 1.52) {
        const u = (elapsedSec - 0.32) / 1.2;
        rpm = 0.14 + 0.82 * Math.pow(u, 0.82);
        throttle = 0.96;
        ers = isHybrid && u > 0.35;
      } else if (elapsedSec < 2.52) {
        if (!shifted) {
          shifted = true;
          audio.playGearShift(true);
        }
        const u = (elapsedSec - 1.52) / 1.0;
        rpm = 0.62 + 0.36 * Math.pow(u, 0.88);
        throttle = 1.0;
        ers = isHybrid;
      } else {
        if (!popped) {
          popped = true;
          audio.playExhaustBackfire(0.88);
        }
        const u = (elapsedSec - 2.52) / 1.08;
        rpm = Math.max(0.14, 0.95 * (1 - Math.pow(u, 0.72) * 0.82));
        throttle = 0.0;
      }

      audio.update(rpm, throttle, 0, 0, false, ers, true, {
        cameraMode: 'Chase',
        surface: 'asphalt',
      });
      revRafRef.current = requestAnimationFrame(tick);
    };

    revRafRef.current = requestAnimationFrame(tick);
  };

  // Compute 5-axis Stock vs Tuned performance radar values
  const stockStats = useMemo(() => {
    const torque = Math.round(Math.min(92, Math.max(38, (activeCar.icePowerKw / 760) * 85)));
    const weight = Math.round(Math.min(92, Math.max(36, ((1750 - activeCar.massKg) / 1050) * 85)));
    const grip = Math.round(Math.min(92, Math.max(40, activeCar.physics.downforceScale * 78)));
    const braking = Math.round(Math.min(92, Math.max(45, activeCar.physics.steerGain * 70)));
    const speed = Math.round(Math.min(92, Math.max(42, ((activeCar.topSpeedKmh - 170) / 205) * 85)));
    return [torque, weight, grip, braking, speed];
  }, [activeCar]);

  const tunedStats = useMemo(() => {
    const pwrGain = (upgrades.powertrain ?? 0) * 3.5;
    const aeroGain = (upgrades.aero ?? 0) * 3.5;
    const tireGain = (upgrades.tires ?? 0) * 3.8;
    const brakeGain = (upgrades.brakes ?? 0) * 3.8;
    const weightGain = (upgrades.aero ?? 0) * 1.8 + (upgrades.tires ?? 0) * 1.6;
    const stanceBonus = loweredStance ? 3 : 0;
    const condFactor = avgConditionPct / 100;
    return [
      Math.min(100, Math.round((stockStats[0] + pwrGain) * (0.85 + 0.15 * condFactor))),
      Math.min(100, Math.round(stockStats[1] + weightGain)),
      Math.min(100, Math.round((stockStats[2] + aeroGain + tireGain * 0.5 + stanceBonus) * (0.85 + 0.15 * condFactor))),
      Math.min(100, Math.round((stockStats[3] + brakeGain + stanceBonus) * (0.85 + 0.15 * condFactor))),
      Math.min(100, Math.round((stockStats[4] + pwrGain * 0.85) * (0.85 + 0.15 * condFactor))),
    ];
  }, [stockStats, upgrades, loweredStance, avgConditionPct]);

  const categoryTiles: {
    id: WorkshopCategory;
    label: string;
    Icon: React.FC<{ className?: string }>;
    partFocus?: GaragePartId;
  }[] = [
    { id: 'aero', label: 'Body & Trim', Icon: CarFront, partFocus: 'frontAero' },
    { id: 'wing', label: 'Rear Wing', Icon: Wind, partFocus: 'rearWing' },
    { id: 'wheels', label: 'Wheels', Icon: CircleDot, partFocus: 'tires' },
    { id: 'paint', label: 'Paint', Icon: Paintbrush, partFocus: 'chassis' },
    { id: 'suspension', label: 'Stance', Icon: SlidersHorizontal, partFocus: 'suspension' },
    { id: 'powertrain', label: 'Engine', Icon: Cog, partFocus: 'powertrain' },
    { id: 'brakes', label: 'Brakes', Icon: Disc, partFocus: 'brakes' },
    { id: 'diagnostics', label: 'Service', Icon: Wrench, partFocus: 'chassis' },
  ];

  const selectedPct = condition[selectedPartMeta.id];
  const selectedTone = getConditionTone(selectedPct);
  const activeRim = RIM_FINISHES.find((r) => r.id === rimFinishId) ?? RIM_FINISHES[0];
  const activeCal = CALIPER_OPTIONS.find((c) => c.id === caliperId) ?? CALIPER_OPTIONS[0];

  const renderDetailCard = () => {
    if (category === 'aero') {
      return (
        <>
          <div className="flex items-center justify-between gap-2">
            <span className="font-display text-[14px] font-semibold text-[#0f172a] truncate">
              {activeVariant.name}
            </span>
            <span className="text-[11px] font-mono-tabular font-semibold text-amber-700 shrink-0">
              #{activeVariant.number}
            </span>
          </div>
          <p className="mt-1 text-[11.5px] leading-snug text-[#475569] line-clamp-2">
            {activeVariant.notes}
          </p>
          <div className="mt-2.5 flex items-center gap-2">
            <button
              type="button"
              disabled={condition.frontAero >= 100}
              onClick={() => handleFixPart('frontAero')}
              className="flex-1 min-h-[38px] px-3 rounded-lg bg-[#0f172a] hover:bg-slate-800 text-white disabled:opacity-45 text-[12px] font-semibold cursor-pointer transition-colors"
            >
              {condition.frontAero >= 100 ? 'Front Aero 100%' : `Repair Aero (${condition.frontAero}%)`}
            </button>
          </div>
        </>
      );
    }

    if (category === 'wheels') {
      return (
        <>
          <div className="flex items-center justify-between gap-2">
            <span className="font-display text-[14px] font-semibold text-[#0f172a] truncate">
              {activeRim.name}
            </span>
            <span className="text-[11px] font-mono-tabular font-semibold text-amber-700 shrink-0">
              Equipped
            </span>
          </div>
          <p className="mt-1 text-[11.5px] leading-snug text-[#475569] line-clamp-2">
            {activeRim.note}
          </p>
          <div className="mt-2.5 flex items-center gap-2">
            <button
              type="button"
              disabled={condition.tires >= 100}
              onClick={() => handleFixPart('tires')}
              className="flex-1 min-h-[38px] px-3 rounded-lg bg-[#0f172a] hover:bg-slate-800 text-white disabled:opacity-45 text-[12px] font-semibold cursor-pointer transition-colors"
            >
              {condition.tires >= 100 ? 'Tires Fresh (100%)' : `Fresh Slicks (${condition.tires}%)`}
            </button>
          </div>
        </>
      );
    }

    if (category === 'paint') {
      return (
        <>
          <div className="flex items-center justify-between gap-2">
            <span className="font-display text-[14px] font-semibold text-[#0f172a] truncate">
              {selectedLivery.name}
            </span>
            <span
              className="w-4 h-4 rounded-sm border border-slate-900/25 shrink-0"
              style={{ backgroundColor: selectedLivery.primary }}
            />
          </div>
          <p className="mt-1 text-[11.5px] leading-snug text-[#475569] line-clamp-2">
            Studio multi-layer metallic clearcoat finish calibrated for direct showroom reflections.
          </p>
          <div className="mt-2.5 flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                const silver = LIVERIES.find((l) => l.id === 'silver') ?? LIVERIES[0];
                onSelectEraAndCar(selectedEra, activeVariant, silver);
              }}
              className="flex-1 min-h-[38px] px-3 rounded-lg bg-[#0f172a] hover:bg-slate-800 text-white text-[12px] font-semibold cursor-pointer transition-colors"
            >
              Apply GT Silver
            </button>
          </div>
        </>
      );
    }

    if (category === 'suspension') {
      const susLvl = upgrades.tires ?? 0;
      const susCost = getUpgradeCost('tires', susLvl);
      const isMax = susLvl >= 5;
      return (
        <>
          <div className="flex items-center justify-between gap-2">
            <span className="font-display text-[14px] font-semibold text-[#0f172a] truncate">
              {loweredStance ? 'Track Coilover Drop (-16mm)' : 'Standard Street Ride'}
            </span>
            <span className="text-[11px] font-mono-tabular font-semibold text-amber-700 shrink-0">
              Lvl {susLvl}/5
            </span>
          </div>
          <p className="mt-1 text-[11.5px] leading-snug text-[#475569] line-clamp-2">
            Lowers center of gravity and tightens arch clearance over front and rear tires.
          </p>
          <div className="mt-2.5 flex items-center gap-2">
            <button
              type="button"
              onClick={() => setLoweredStance((v) => !v)}
              className="flex-1 min-h-[38px] px-3 rounded-lg bg-[#0f172a] hover:bg-slate-800 text-white text-[12px] font-semibold cursor-pointer transition-colors"
            >
              {loweredStance ? 'Raise to Stock' : 'Drop Stance'}
            </button>
            <button
              type="button"
              disabled={isMax || credits < susCost}
              onClick={() => handlePurchaseUpgrade('tires')}
              className="min-h-[38px] px-3 rounded-lg bg-[#f59e0b] hover:bg-[#fbbf24] text-[#0f172a] disabled:opacity-45 text-[11.5px] font-mono-tabular font-semibold cursor-pointer transition-colors"
            >
              {isMax ? 'MAX' : `${susCost} CR`}
            </button>
          </div>
        </>
      );
    }

    if (category === 'brakes') {
      const brakeLvl = upgrades.brakes ?? 0;
      const brakeCost = getUpgradeCost('brakes', brakeLvl);
      const isMax = brakeLvl >= 5;
      return (
        <>
          <div className="flex items-center justify-between gap-2">
            <span className="font-display text-[14px] font-semibold text-[#0f172a] truncate">
              {activeCal.name} Calipers
            </span>
            <span className="text-[11px] font-mono-tabular font-semibold text-amber-700 shrink-0">
              {condition.brakes}%
            </span>
          </div>
          <p className="mt-1 text-[11.5px] leading-snug text-[#475569] line-clamp-2">
            Six-piston monoblock calipers with carbon-ceramic rotors and high-temp fade control.
          </p>
          <div className="mt-2.5 flex items-center gap-2">
            <button
              type="button"
              disabled={condition.brakes >= 100}
              onClick={() => handleFixPart('brakes')}
              className="flex-1 min-h-[38px] px-3 rounded-lg bg-[#0f172a] hover:bg-slate-800 text-white disabled:opacity-45 text-[12px] font-semibold cursor-pointer transition-colors"
            >
              {condition.brakes >= 100 ? 'Brakes 100%' : 'Service Brakes'}
            </button>
            <button
              type="button"
              disabled={isMax || credits < brakeCost}
              onClick={() => handlePurchaseUpgrade('brakes')}
              className="min-h-[38px] px-3 rounded-lg bg-[#f59e0b] hover:bg-[#fbbf24] text-[#0f172a] disabled:opacity-45 text-[11.5px] font-mono-tabular font-semibold cursor-pointer transition-colors"
            >
              {isMax ? 'MAX' : `${brakeCost} CR`}
            </button>
          </div>
        </>
      );
    }

    if (category === 'powertrain' || category === 'wing') {
      const dept: CarUpgradeDept = category === 'powertrain' ? 'powertrain' : 'aero';
      const meta = GARAGE_UPGRADE_DEPTS.find((d) => d.dept === dept)!;
      const lvl = upgrades[dept] ?? 0;
      const cost = getUpgradeCost(dept, lvl);
      const isMax = lvl >= meta.maxLevel;
      const partId: GaragePartId = category === 'powertrain' ? 'powertrain' : 'rearWing';
      return (
        <>
          <div className="flex items-center justify-between gap-2">
            <span className="font-display text-[14px] font-semibold text-[#0f172a] truncate">
              {meta.shortLabel} Spec
            </span>
            <span className="text-[11px] font-mono-tabular font-semibold text-amber-700 shrink-0">
              Lvl {lvl}/{meta.maxLevel}
            </span>
          </div>
          <p className="mt-1 text-[11.5px] leading-snug text-[#475569] line-clamp-2">
            {meta.effectLabel} · System health {condition[partId]}%.
          </p>
          <div className="mt-2.5 flex items-center gap-2">
            <button
              type="button"
              disabled={isMax || credits < cost}
              onClick={() => handlePurchaseUpgrade(dept)}
              className="flex-1 min-h-[38px] px-3 rounded-lg bg-[#0f172a] hover:bg-slate-800 text-white disabled:opacity-45 text-[12px] font-semibold cursor-pointer transition-colors"
            >
              {isMax ? 'Max Level' : `Upgrade (${cost} CR)`}
            </button>
            {category === 'powertrain' && (
              <button
                type="button"
                aria-pressed={revActive}
                onClick={handleToggleEngineRev}
                title={`Rev ${activeCar.shortLabel} exhaust`}
                className={`min-h-[38px] px-3 rounded-lg text-[12px] font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors border ${
                  revActive
                    ? 'bg-[#f59e0b] hover:bg-[#fbbf24] border-[#f59e0b] text-[#0f172a]'
                    : 'bg-white/80 hover:bg-white border-slate-900/12 text-[#0f172a]'
                }`}
              >
                <Volume2 className="w-3.5 h-3.5 shrink-0" />
                <span>{revActive ? 'Stop' : 'Rev'}</span>
              </button>
            )}
          </div>
        </>
      );
    }

    return (
      <>
        <div className="flex items-center justify-between gap-2">
          <span className="font-display text-[14px] font-semibold text-[#0f172a] truncate">
            {selectedPartMeta.label}
          </span>
          <span className={`text-[11px] font-mono-tabular font-semibold ${selectedTone.text}`}>
            {selectedPct}%
          </span>
        </div>
        <p className="mt-1 text-[11.5px] leading-snug text-[#475569] line-clamp-2">
          {selectedPartMeta.description}
        </p>
        <div className="mt-2.5 flex items-center gap-2">
          <button
            type="button"
            disabled={needsRepairCount === 0}
            onClick={handleFixAll}
            className="flex-1 min-h-[38px] px-3 rounded-lg bg-[#0f172a] hover:bg-slate-800 text-white disabled:opacity-45 text-[12px] font-semibold cursor-pointer transition-colors"
          >
            {needsRepairCount === 0 ? 'All Systems 100%' : `Fix All (${needsRepairCount})`}
          </button>
          <button
            type="button"
            onClick={handleSimulateWear}
            title="Apply track wear"
            className="min-h-[38px] px-3 rounded-lg bg-white/80 hover:bg-white border border-slate-900/12 text-[#0f172a] text-[11.5px] font-semibold cursor-pointer"
          >
            Wear
          </button>
        </div>
      </>
    );
  };

  const renderCarouselItems = () => {
    if (category === 'wheels') {
      return RIM_FINISHES.map((rim) => {
        const active = rimFinishId === rim.id;
        return (
          <button
            key={rim.id}
            type="button"
            onClick={() => setRimFinishId(rim.id)}
            className={`shrink-0 w-[132px] rounded-xl p-2 text-left transition-colors cursor-pointer border backdrop-blur-md ${
              active
                ? 'bg-white/95 border-[#d97706] ring-1 ring-[#d97706] text-[#0f172a] shadow-md'
                : 'bg-[#e6ebf1]/82 border-white/70 text-[#334155] hover:bg-white/90 shadow-sm'
            }`}
          >
            <div className="h-9 rounded-lg bg-slate-900/[0.08] flex items-center justify-center mb-1.5 border border-slate-900/10">
              <span
                className="w-6 h-6 rounded-full border-2 border-white shadow-sm"
                style={{ backgroundColor: rim.swatch }}
              />
            </div>
            <div className="text-[11px] font-semibold truncate text-[#0f172a]">{rim.name}</div>
          </button>
        );
      });
    }

    if (category === 'paint') {
      return LIVERIES.map((liv) => {
        const active = selectedLivery.id === liv.id;
        return (
          <button
            key={liv.id}
            type="button"
            onClick={() => onSelectEraAndCar(selectedEra, activeVariant, liv)}
            className={`shrink-0 w-[124px] rounded-xl p-2 text-left transition-colors cursor-pointer border backdrop-blur-md ${
              active
                ? 'bg-white/95 border-[#d97706] ring-1 ring-[#d97706] text-[#0f172a] shadow-md'
                : 'bg-[#e6ebf1]/82 border-white/70 text-[#334155] hover:bg-white/90 shadow-sm'
            }`}
          >
            <div
              className="h-9 rounded-lg mb-1.5 border border-slate-900/15"
              style={{
                background: `linear-gradient(135deg, ${liv.primary} 0%, ${liv.secondary} 100%)`,
              }}
            />
            <div className="text-[11px] font-semibold truncate text-[#0f172a]">{liv.name}</div>
          </button>
        );
      });
    }

    if (category === 'brakes') {
      return CALIPER_OPTIONS.map((cal) => {
        const active = caliperId === cal.id;
        return (
          <button
            key={cal.id}
            type="button"
            onClick={() => setCaliperId(cal.id)}
            className={`shrink-0 w-[128px] rounded-xl p-2 text-left transition-colors cursor-pointer border backdrop-blur-md ${
              active
                ? 'bg-white/95 border-[#d97706] ring-1 ring-[#d97706] text-[#0f172a] shadow-md'
                : 'bg-[#e6ebf1]/82 border-white/70 text-[#334155] hover:bg-white/90 shadow-sm'
            }`}
          >
            <div className="h-9 rounded-lg bg-slate-900/[0.08] flex items-center justify-center mb-1.5">
              <span
                className="w-7 h-3.5 rounded-sm border border-slate-900/20"
                style={{ backgroundColor: cal.swatch }}
              />
            </div>
            <div className="text-[11px] font-semibold truncate text-[#0f172a]">{cal.name}</div>
          </button>
        );
      });
    }

    if (category === 'aero') {
      return activeCar.variants.map((variant) => {
        const active = variant.id === activeVariant.id;
        const liv = LIVERIES.find((l) => l.id === variant.liveryId) ?? selectedLivery;
        return (
          <button
            key={variant.id}
            type="button"
            onClick={() => onSelectEraAndCar(selectedEra, variant, liv)}
            className={`shrink-0 w-[148px] rounded-xl p-2 text-left transition-colors cursor-pointer border backdrop-blur-md ${
              active
                ? 'bg-white/95 border-[#d97706] ring-1 ring-[#d97706] text-[#0f172a] shadow-md'
                : 'bg-[#e6ebf1]/82 border-white/70 text-[#334155] hover:bg-white/90 shadow-sm'
            }`}
          >
            <div className="flex items-center justify-between mb-1">
              <span className="text-[10px] font-mono-tabular font-semibold text-amber-700">
                #{variant.number}
              </span>
              <span
                className="w-3 h-3 rounded-sm border border-slate-900/25"
                style={{ backgroundColor: liv.primary }}
              />
            </div>
            <div className="text-[11.5px] font-semibold truncate text-[#0f172a]">{variant.name}</div>
            <div className="text-[10px] text-[#475569] truncate mt-0.5">{variant.trimFocus}</div>
          </button>
        );
      });
    }

    return GARAGE_PARTS.map((part) => {
      const pct = condition[part.id];
      const active = selectedPartMeta.id === part.id;
      const tone = getConditionTone(pct);
      return (
        <button
          key={part.id}
          type="button"
          onClick={() => {
            setSelectedPart(part.id);
            focusCameraOnPart(part.id);
          }}
          className={`shrink-0 w-[134px] rounded-xl p-2 text-left transition-colors cursor-pointer border backdrop-blur-md ${
            active
              ? 'bg-white/95 border-[#d97706] ring-1 ring-[#d97706] text-[#0f172a] shadow-md'
              : 'bg-[#e6ebf1]/82 border-white/70 text-[#334155] hover:bg-white/90 shadow-sm'
          }`}
        >
          <div className="flex items-center justify-between text-[10px] text-[#475569]">
            <span className="truncate">{part.system}</span>
            <span className={`font-mono-tabular font-bold ${tone.text}`}>{pct}%</span>
          </div>
          <div className="text-[11.5px] font-semibold truncate text-[#0f172a] mt-1">
            {part.label.split('&')[0].trim()}
          </div>
          <div className="mt-1.5 h-1 rounded-sm bg-slate-900/12 overflow-hidden">
            <div
              className={`h-full ${pct >= 85 ? 'bg-emerald-600' : pct >= 60 ? 'bg-amber-500' : 'bg-rose-600'}`}
              style={{ width: `${pct}%` }}
            />
          </div>
        </button>
      );
    });
  };

  const scrollCarousel = (dir: -1 | 1) => {
    carouselRef.current?.scrollBy({ left: dir * 240, behavior: 'smooth' });
  };

  const radarSize = 166;
  const radarMid = radarSize / 2;
  const radarR = 56;
  const radarAxes = [
    { label: 'Torque', x: radarMid, y: 12 },
    { label: 'Weight', x: radarSize - 18, y: 58 },
    { label: 'Grip', x: radarSize - 26, y: radarSize - 10 },
    { label: 'Braking', x: 26, y: radarSize - 10 },
    { label: 'Speed', x: 18, y: 58 },
  ];

  return (
    <div
      ref={containerRef}
      className="relative w-full h-full min-h-0 rounded-2xl overflow-hidden bg-[#d2dae3] border border-white/60 shadow-xl select-none"
    >
      <canvas ref={canvasRef} className="w-full h-full block touch-none" />

      {/* Top Studio Header Bar */}
      <div className="pointer-events-none absolute top-3 left-3 right-3 flex flex-wrap items-center justify-between gap-2">
        <div className="pointer-events-auto flex flex-wrap items-center gap-2">
          <div className="gorace-glass-lite flex items-center gap-2 px-3 py-1.5 rounded-xl text-[#0f172a]">
            <Wrench className="w-4 h-4 text-[#d97706]" />
            <span className="font-display text-[13.5px] font-semibold whitespace-nowrap">
              Workshop
            </span>
          </div>

          <div className="gorace-glass-lite flex flex-wrap items-center gap-1 p-1 rounded-xl">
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
                  className={`min-h-[34px] px-2.5 py-1 rounded-lg text-[11.5px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                    active
                      ? 'bg-[#0f172a] text-white font-semibold'
                      : 'text-[#334155] hover:text-[#0f172a] hover:bg-white/70'
                  }`}
                >
                  {car.shortLabel}
                </button>
              );
            })}
          </div>
        </div>

        <div className="pointer-events-auto flex items-center gap-1.5">
          {isMobile && (
            <button
              type="button"
              aria-pressed={revActive}
              onClick={handleToggleEngineRev}
              title={`Rev ${activeCar.shortLabel} exhaust`}
              className={`min-h-[38px] px-2.5 rounded-xl text-[11.5px] font-semibold inline-flex items-center gap-1 cursor-pointer transition-colors border ${
                revActive
                  ? 'bg-[#f59e0b] border-[#f59e0b] text-[#0f172a]'
                  : 'gorace-glass-lite text-[#0f172a]'
              }`}
            >
              <Volume2 className="w-3.5 h-3.5 shrink-0" />
              <span>{revActive ? 'Stop' : 'Rev'}</span>
            </button>
          )}
          <div className="gorace-glass-lite px-3 min-h-[38px] rounded-xl text-[#0f172a] flex items-center gap-2 text-[12px] font-mono-tabular font-semibold">
            <span className="text-[#b45309]">{credits.toLocaleString()} CR</span>
          </div>

          <button
            type="button"
            onClick={() => setDockCollapsed((v) => !v)}
            aria-expanded={!dockCollapsed}
            title="Toggle studio HUD (H)"
            className="gorace-glass-lite min-h-[38px] px-3 rounded-xl hover:bg-white text-[#0f172a] text-[11.5px] font-medium inline-flex items-center gap-1.5 cursor-pointer"
          >
            {dockCollapsed ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            <span>{dockCollapsed ? 'Show UI' : 'Hide UI'}</span>
          </button>
        </div>
      </div>

      {/* Transient Confirmation Banner */}
      {repairFlash && (
        <div className="pointer-events-none absolute top-16 left-1/2 -translate-x-1/2 gorace-glass text-[#0f172a] px-4 py-2 rounded-xl text-[12px] font-semibold flex items-center gap-2 shadow-xl">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          <span>{repairFlash}</span>
        </div>
      )}

      {/* Left Workshop Grid + Active Part Card */}
      {!dockCollapsed && !isMobile && (
        <div className="pointer-events-auto absolute top-16 left-3 bottom-3 w-[256px] sm:w-[272px] flex flex-col justify-between gap-2.5 overflow-y-auto no-scrollbar">
          <div>
            <div className="mb-1.5 px-3 py-1.5 rounded-lg gorace-glass-lite flex items-center justify-between text-[#0f172a]">
              <span className="text-[11.5px] font-semibold tracking-wide">Custom Parts</span>
              <span className="text-[10.5px] font-mono-tabular font-semibold text-[#475569]">
                {avgConditionPct}% Health
              </span>
            </div>

            <div className="grid grid-cols-4 gap-1.5">
              {categoryTiles.map(({ id, label, Icon, partFocus }) => {
                const active = category === id;
                return (
                  <button
                    key={id}
                    type="button"
                    title={label}
                    aria-pressed={active}
                    onClick={() => {
                      setCategory(id);
                      if (partFocus) {
                        setSelectedPart(partFocus);
                      }
                    }}
                    className={`h-[56px] rounded-xl flex flex-col items-center justify-center gap-1 px-1 transition-colors cursor-pointer border shadow-sm backdrop-blur-md ${
                      active
                        ? 'bg-[#fef3c7] border-[#d97706] ring-2 ring-[#d97706] text-[#0f172a]'
                        : 'bg-[#edf1f6]/88 border-white/75 text-[#1e293b] hover:bg-white'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span className="text-[9.5px] font-semibold leading-none truncate max-w-full">
                      {label.split(' ')[0]}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="rounded-xl gorace-glass-lite p-3 text-[#0f172a] shadow-xl">
            {renderDetailCard()}
          </div>
        </div>
      )}

      {/* Right 5-Axis Performance Pentagon Radar Chart */}
      {!dockCollapsed && !isCompactWidth && (
        <div className="pointer-events-none absolute top-16 right-3 w-[196px] flex flex-col items-center gap-2">
          <div className="pointer-events-auto w-full rounded-xl gorace-glass-lite p-2.5 text-[#0f172a] shadow-lg">
            <svg
              viewBox={`0 0 ${radarSize} ${radarSize}`}
              className="w-full h-auto"
              role="img"
              aria-label="Vehicle performance radar comparison"
            >
              {[1, 0.75, 0.5, 0.25].map((scale) => (
                <polygon
                  key={scale}
                  points={buildRadarPoints([100 * scale, 100 * scale, 100 * scale, 100 * scale, 100 * scale], radarMid, radarMid, radarR)}
                  fill={scale === 1 ? 'rgba(15,23,42,0.05)' : 'none'}
                  stroke="rgba(15,23,42,0.2)"
                  strokeWidth="1"
                />
              ))}
              {radarAxes.map((_, idx) => {
                const a = -Math.PI / 2 + (idx * Math.PI * 2) / 5;
                return (
                  <line
                    key={idx}
                    x1={radarMid}
                    y1={radarMid}
                    x2={radarMid + Math.cos(a) * radarR}
                    y2={radarMid + Math.sin(a) * radarR}
                    stroke="rgba(15,23,42,0.16)"
                    strokeWidth="1"
                  />
                );
              })}
              {/* Stock baseline */}
              <polygon
                points={buildRadarPoints(stockStats, radarMid, radarMid, radarR)}
                fill="rgba(2,132,199,0.18)"
                stroke="#0284c7"
                strokeWidth="1.6"
              />
              {/* Tuned / Current polygon */}
              <polygon
                points={buildRadarPoints(tunedStats, radarMid, radarMid, radarR)}
                fill="rgba(217,119,6,0.26)"
                stroke="#d97706"
                strokeWidth="1.8"
              />
              {radarAxes.map((ax) => (
                <text
                  key={ax.label}
                  x={ax.x}
                  y={ax.y}
                  textAnchor="middle"
                  fill="#0f172a"
                  fontSize="9"
                  fontWeight="600"
                >
                  {ax.label}
                </text>
              ))}
            </svg>

            <div className="mt-1 flex items-center justify-center gap-3 text-[10.5px] font-semibold text-[#334155]">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-[#0284c7]" />
                <span>Stock</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-[#d97706]" />
                <span>Tuned</span>
              </span>
            </div>
          </div>

          <div className="pointer-events-auto flex items-center gap-2">
            <button
              type="button"
              onClick={resetView}
              title="Reset studio camera"
              className="gorace-glass-lite w-10 h-10 rounded-xl hover:bg-white text-[#0f172a] flex items-center justify-center cursor-pointer shadow-md"
            >
              <RotateCcw className="w-4 h-4" />
            </button>
            <button
              type="button"
              aria-pressed={exploded}
              onClick={() => setExploded((v) => !v)}
              title="Toggle exploded assembly"
              className={`w-10 h-10 rounded-xl border flex items-center justify-center cursor-pointer shadow-md transition-colors ${
                exploded
                  ? 'bg-[#0f172a] border-[#0f172a] text-white'
                  : 'gorace-glass-lite hover:bg-white text-[#0f172a]'
              }`}
            >
              <Layers className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={handleSimulateWear}
              title="Inspect track wear"
              className="gorace-glass-lite w-10 h-10 rounded-xl hover:bg-white text-[#d97706] flex items-center justify-center cursor-pointer shadow-md"
            >
              <Sparkles className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Bottom Horizontal Variant / Part / Finish Carousel */}
      {!dockCollapsed && (
        <div
          className={`pointer-events-auto absolute bottom-[max(10px,env(safe-area-inset-bottom))] ${
            isMobile
              ? 'left-3 right-3'
              : 'left-[296px] right-3 max-w-[740px] mx-auto'
          } flex flex-col gap-1.5`}
        >
          {isMobile && (
            <div className="flex items-center gap-1 overflow-x-auto no-scrollbar pb-0.5">
              {categoryTiles.map(({ id, label, Icon, partFocus }) => {
                const active = category === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => {
                      setCategory(id);
                      if (partFocus) setSelectedPart(partFocus);
                    }}
                    className={`min-h-[36px] px-2.5 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1.5 shrink-0 cursor-pointer border backdrop-blur-md ${
                      active
                        ? 'bg-[#0f172a] border-[#0f172a] text-white'
                        : 'bg-[#e6ebf1]/88 border-white/70 text-[#0f172a]'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    <span>{label}</span>
                  </button>
                );
              })}
            </div>
          )}

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => scrollCarousel(-1)}
              aria-label="Previous options"
              className="gorace-glass-lite min-w-[34px] h-[64px] rounded-xl hover:bg-white text-[#0f172a] flex items-center justify-center cursor-pointer shrink-0 shadow-md"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>

            <div
              ref={carouselRef}
              className="flex-1 flex items-stretch gap-2 overflow-x-auto no-scrollbar py-0.5"
            >
              {renderCarouselItems()}
            </div>

            <button
              type="button"
              onClick={() => scrollCarousel(1)}
              aria-label="Next options"
              className="gorace-glass-lite min-w-[34px] h-[64px] rounded-xl hover:bg-white text-[#0f172a] flex items-center justify-center cursor-pointer shrink-0 shadow-md"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
