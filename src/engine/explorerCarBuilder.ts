import * as THREE from 'three';
import { getCarEraSpec } from '../data/cars';
import { CarEraId, LiveryOption } from '../types/racing';

export type ExplorerLayerId = 'aero' | 'body' | 'run' | 'pu';
export type ExplorerLayerMode = 0 | 1 | 2; // 0 = solid, 1 = ghost, 2 = hidden
export type ExplorerIsolateMode = null | 'pu' | 'co';

export interface ExplorerPartInfo {
  key: string;
  name: string;
  system: string;
  eraSpec: string;
  materials: string;
  functionNotes: string;
}

export interface ExplorerPartMeta {
  key: string;
  layer: ExplorerLayerId;
  isolate?: 'pu' | 'co';
  isFront?: boolean;
  side?: number;
  explodeVec: THREE.Vector3;
  basePos: THREE.Vector3;
  center: THREE.Vector3;
  visibilityState: ExplorerLayerMode;
}

export interface ExplorerCarHandle {
  root: THREE.Group;
  parts: THREE.Group[];
  activeFlaps: { mesh: THREE.Mesh; zAngle: number; xAngle: number }[];
  leaderLines: THREE.LineSegments;
  airflowLines: THREE.LineSegments;
  exhaustParticles: THREE.Points;
  hvParticles: THREE.Points;
  updateAnimation: (params: {
    t: number;
    dt: number;
    explode: number;
    iso: ExplorerIsolateMode;
    layers: Record<ExplorerLayerId, ExplorerLayerMode>;
    aeroXRatio: number;
    showAirflow: boolean;
    showEnergy: boolean;
    momBoost: boolean;
    selectedKey: string | null;
    hoveredKey: string | null;
  }) => THREE.Mesh[];
  getPartByKey: (key: string) => THREE.Group | undefined;
  dispose: () => void;
}

const RAW_PART_SPECS: Record<string, [string, string, string, string, string]> = {
  nose: [
    'Nose Cone & Front Crash Structure',
    'Safety',
    'Two-stage carbon crush nose carrying twin front-wing pylons; front impact structure',
    'Carbon / aramid honeycomb sandwich; absorbs tens of kN crash loads',
    'Progressively crushes in frontal impacts to protect the survival cell.',
  ],
  tub: [
    'Carbon-Kevlar Monocoque Survival Cell',
    'Safety / Chassis',
    'Rigid structural backbone carrying suspension rockers, fuel bladder, and power unit',
    'Carbon-fiber / Kevlar composite, ≤120 °C near powertrain bay',
    'Protects the cockpit while tying front suspension kinematics directly to rear powertrain.',
  ],
  halo: [
    'Grade 5 Titanium Halo',
    'Safety',
    'Three-point titanium loop mounted into forward and upper roll-hoop survival structure',
    'Ti-6Al-4V forged titanium, ~7 kg',
    'Deflects wheel assemblies and track debris away from the driver helmet.',
  ],
  air: [
    'Airbox & Roll-Hoop Camera Pod',
    'Powertrain / Safety',
    'Ram-air intake plenum ducting overhead air into the engine cylinders',
    'Pre-preg carbon-fiber, ambient to ~90 °C',
    'Feeds dense pressurized intake air while providing primary roll-over protection.',
  ],
  cover: [
    'Engine Cover & Spine Fin',
    'Bodywork',
    'Coke-bottle tapered rear cowl with stabilizing dorsal spine fin',
    'Painted carbon-fiber composite, ≤150 °C internal bay',
    'Directs smooth energized airflow onto the rear beam wing and mainplane.',
  ],
  pod: [
    'Undercut Sidepods & Louvres',
    'Cooling / Aero',
    'Deeply undercut sidepod shells housing angled radiator cores and top exhaust gills',
    'Carbon shell, brazed alloy coolers; coolant ~110 °C',
    'Separates front tire wake from rear diffuser flow while rejecting engine & inverter heat.',
  ],
  floor: [
    'Floor & Reference Plank',
    'Aero',
    'Sculpted carbon underfloor with Venturi strakes and central skid plank',
    'Carbon-fiber floor, resin-impregnated composite plank',
    'Generates ground-effect suction beneath the chassis without inducing upper-wing drag.',
  ],
  diff: [
    'Up-swept Rear Diffuser',
    'Aero',
    'Multi-fence expanding rear tunnel behind the rear axle centerline',
    'High-modulus carbon-fiber composite',
    'Accelerates underfloor exit air to maintain low pressure under the car.',
  ],
  wake: [
    'Front Inwash Wake Boards',
    'Aero',
    'Floor-edge turning vanes sculpting turbulent front-tire wake inward',
    'Carbon-fiber aerodynamic turning vanes',
    'Keeps dirty front wheel wake away from the Venturi floor channels.',
  ],
  fw: [
    'Front Wing Mainplane & Pylons',
    'Aero',
    'Sculpted cambered mainplane anchored via twin nose pylons',
    'Carbon-fiber with titanium pylon inserts',
    'Sets baseline front axle downforce and conditions airflow heading under the floor.',
  ],
  fwf: [
    'Front Wing Flaps',
    'Aero',
    'Sculpted upper wing elements shaping front wheel wake and diveplane vortices',
    'Carbon-fiber elements with aerodynamic slot gaps',
    'Balances front-axle bite against rear wing loading across slow and fast corners.',
  ],
  fwe: [
    'Front Endplates & Diveplanes',
    'Aero',
    'Outer sculpted endplates with stabilizing vortex diveplanes',
    'Carbon-fiber composite',
    'Controls wing-tip vortices and guides tire outwash cleanly around the front wheels.',
  ],
  rw: [
    'Rear Wing Mainplane & Pylon',
    'Aero',
    'Central swan-neck pylon supporting the primary cambered rear airfoil',
    'Carbon-fiber composite',
    'Provides foundational rear-axle stability in high-speed sweeping corners.',
  ],
  rwf: [
    'Rear Wing DRS Upper Flap',
    'Active Aero',
    'Pivoting upper rear airfoil reducing chordwise camber when DRS opens on straights',
    'Carbon-fiber flap with hydraulic actuator linkage',
    'Opens flat along straight-line zones to trim aerodynamic drag without sacrificing corner grip.',
  ],
  beam: [
    'Beam Wing',
    'Aero',
    'Secondary airfoil stacked cleanly between diffuser exit and upper wing',
    'Carbon-fiber composite',
    'Couples diffuser exit upwash directly to the upper wing suction peak.',
  ],
  rwe: [
    'Rear Wing Endplates',
    'Aero',
    'Full-chord sculpted rear wing side curtains',
    'Carbon-fiber composite',
    'Prevents high-pressure upper air from spilling sideways around the wing tips.',
  ],
  lt: [
    'Rear Rain / ERS Status Light',
    'Safety',
    'High-intensity LED tail array mounted cleanly at rear crash structure tip',
    'Polycarbonate LED module in carbon housing',
    'Signals braking, wet visibility, and energy harvesting modes to following cars.',
  ],
  tyF: [
    'Front Tyre',
    'Wheels',
    'Lathe-contoured radial racing tyre with heat-cycled grip compound',
    'Multi-layer rubber compound, ~90–110 °C operating window',
    'Delivers primary turn-in bite and absorbs high-frequency kerb impacts.',
  ],
  tyR: [
    'Rear Tyre',
    'Wheels',
    'Wide rear drive tyre engineered for massive longitudinal launch traction',
    'Reinforced radial carcass, ~95–115 °C operating window',
    'Transfers combined combustion and electric torque onto the track surface.',
  ],
  rim: [
    '18-inch Wheel Rim',
    'Wheels',
    'Lightweight forged magnesium/aluminum wheel with optional aero cover',
    'Forged magnesium / aluminum alloy',
    'Reduces unsprung rotational inertia while smoothing wheel-face turbulence.',
  ],
  disc: [
    'Carbon-Carbon Brake Disc',
    'Brakes',
    'Cross-drilled ventilated carbon-carbon rotor glowing past 1,000 °C',
    'Carbon-carbon composite, >1,000 °C peak temp',
    'Converts 350+ km/h kinetic energy into massive 5G deceleration forces.',
  ],
  cal: [
    'Six-piston Monoblock Caliper',
    'Brakes',
    'Radial-mounted 6-piston billet caliper paired with rear brake-by-wire',
    'Machined aluminum-lithium alloy',
    'Clamps the carbon disc while blending seamlessly with MGU-K regeneration.',
  ],
  duct: [
    'Brake Cooling Duct',
    'Brakes',
    'Scooped carbon shroud channeling fresh air across rotor & caliper faces',
    'High-temp carbon-fiber composite',
    'Prevents pad fade while helping manage wheel-arch aerodynamic pressure.',
  ],
  upr: [
    'Titanium Upright & Hub',
    'Suspension',
    'Hollow-machined wheel hub carrier linking wishbones, brakes, and axle',
    'Heat-treated titanium alloy',
    'Handles combined cornering, braking, and vertical impact loads.',
  ],
  wb: [
    'Carbon Double Wishbones',
    'Suspension',
    'Upper and lower carbon A-arms locating wheel camber and toe under load',
    'Aerofoil-section carbon-fiber struts',
    'Controls tire contact patch geometry while conditioning airflow toward sidepods.',
  ],
  pr: [
    'Pushrod, Rocker & Torsion Bar',
    'Suspension',
    'Diagonal pushrod actuating inboard carbon-titanium rockers & heave dampers',
    'Titanium pushrod, steel torsion bar',
    'Transfers wheel vertical travel into cleanly packaged inboard chassis dampers.',
  ],
  shaft: [
    'Carbon Driveshaft',
    'Drivetrain',
    'High-torque hollow carbon shaft connecting differential to rear hub',
    'Filament-wound carbon / titanium splines',
    'Delivers instantaneous hybrid torque with minimal rotational flex.',
  ],
  gbx: [
    'Eight-Speed Seamless Gearbox & Differential',
    'Drivetrain',
    'Longitudinal stressed carbon gearbox casing housing 8-speed cassette',
    'Carbon casing, steel gears, oil ~120 °C',
    'Provides millisecond zero-cut upshifts and forms the rear suspension mount.',
  ],
  ice: [
    '1.6 L V6 Cylinder Block',
    'Power Unit',
    'Stressed aluminum cylinder block angled in compact Vee architecture',
    'Billet aluminum alloy, ≤130 °C oil/coolant',
    'Forms the structural core between monocoque fuel cell and seamless gearbox.',
  ],
  head: [
    'DOHC Cylinder Heads & Pneumatic Valvetrain',
    'Power Unit',
    'Dual overhead cams with pneumatic valve return for ultra-high RPM breathing',
    'Aluminum heads, titanium valves',
    'Sustains reliable valve timing up to 15,000–19,000 RPM depending on era.',
  ],
  pis: [
    'Pistons & Connecting Rods',
    'Power Unit',
    'Ultra-short-stroke pistons linked via H-beam titanium connecting rods',
    'Forged aluminum crowns, titanium rods',
    'Converts peak cylinder combustion pressures into crank torque.',
  ],
  crank: [
    'Billet Crankshaft',
    'Power Unit',
    'Machined steel crankshaft linking pistons directly to flywheel & MGU-K',
    'High-strength nitrided billet steel',
    'Maintains harmonic balance across extreme engine speed ranges.',
  ],
  plen: [
    'Plenum & Intake Trumpets',
    'Power Unit',
    'Carbon airbox plenum distributing pressurized charge to each cylinder trumpet',
    'Pre-preg carbon / cast alloy',
    'Tunes intake pressure waves for broad mid-range and top-end torque.',
  ],
  exh: [
    'Inconel Exhaust Headers & Tailpipe',
    'Power Unit',
    'Equal-length thin-wall primaries merging cleanly into collector / tailpipe',
    'Heat-tinted Inconel alloy, 900–1,000 °C',
    'Preserves exhaust pulse energy to spin the turbocharger or tune acoustic tone.',
  ],
  turbo: [
    'Single Turbocharger',
    'Power Unit',
    'Hot Inconel turbine coupled to front compressor wheel',
    'Inconel turbine, titanium-aluminide compressor',
    'Compresses intake air density cleanly across the rev band.',
  ],
  mgu: [
    'MGU-K Motor-Generator',
    'ERS',
    'High-density permanent-magnet motor coupled to the driveline',
    'Copper stator windings, cobalt-iron rotor, oil-cooled',
    'Harvests braking kinetic energy and deploys up to 350 kW electric boost.',
  ],
  es: [
    'Energy Store',
    'ERS',
    'Cell array packaged low beneath the fuel tank for minimal center of gravity',
    'High-discharge Li-ion cells in carbon enclosure',
    'Stores harvested lap energy to feed peak electric deployment under acceleration.',
  ],
  ce: [
    'Control Electronics & Inverters',
    'ERS',
    'Liquid-cooled silicon-carbide inverter governing battery ↔ motor power',
    'Machined aluminum housing',
    'Modulates torque maps, traction regen, and high-voltage power delivery.',
  ],
  hv: [
    'High-Voltage Harness',
    'ERS',
    'Shielded bus cabling routing DC/AC power between battery, inverter, and motor',
    'Shielded copper, high-visibility orange jacket',
    'Carries hundreds of kilowatts safely along the lower monocoque spine.',
  ],
  fuel: [
    'FT5 Kevlar Fuel Cell',
    'Safety / PU',
    'Puncture-resistant flexible bladder positioned centrally behind the driver seat',
    'Kevlar-woven elastomer bladder',
    'Isolates fuel supply centrally so handling balance stays neutral over a stint.',
  ],
  rad: [
    'Radiator Cores',
    'Cooling',
    'Canted twin heat exchangers rejecting combustion, oil, and inverter heat',
    'Brazed aluminum / copper cores',
    'Maximizes cooling throughput inside tightly undercut sidepod bodywork.',
  ],
  whl: [
    'Steering Wheel & Telemetry Display',
    'Cockpit',
    'Quick-release butterfly grip with rotary switches, shift LEDs & OLED display',
    'Carbon-fiber shell, crisp telemetry OLED',
    'Lets the driver adjust active aero, ERS maps, brake bias, and differential.',
  ],
};

export function getExplorerPartInfo(key: string, eraId: CarEraId): ExplorerPartInfo {
  const era = getCarEraSpec(eraId);
  const raw = RAW_PART_SPECS[key];
  if (!raw) {
    return {
      key,
      name: key.toUpperCase(),
      system: 'Chassis',
      eraSpec: `${era.code} (${era.eraLabel})`,
      materials: 'Carbon-fiber & titanium alloys',
      functionNotes: 'Integrated open-wheel structural component.',
    };
  }
  let eraSpec = raw[2];
  let functionNotes = raw[4];

  if (key === 'fwf' || key === 'rwf') {
    eraSpec =
      eraId === '2026'
        ? 'Active low-drag rear wing DRS flap synchronized with sleek multi-element front wing'
        : eraId === '2004'
          ? 'Fixed multi-element cascade (pre-DRS static aerodynamic wing)'
          : 'Rear slot-gap DRS flap; front elements fixed per era rules';
  } else if (key === 'mgu') {
    eraSpec =
      era.mguKPowerKw > 0
        ? `${era.mguKPowerKw} kW peak electric deployment / braking harvest (${era.powertrain})`
        : 'Not fitted in 2004 V10 era (pure naturally aspirated powertrain)';
  } else if (key === 'ice') {
    eraSpec = `${era.powertrain} · ~${era.icePowerKw} kW · ${era.rpmLimit.toLocaleString()} RPM ceiling`;
  } else if (key === 'tyF' || key === 'tyR') {
    eraSpec = `${era.tireSpec} · ~90–115 °C optimal surface temperature`;
  } else if (key === 'halo') {
    eraSpec = era.hasHalo
      ? 'Titanium 3-point cockpit protection halo'
      : 'Replaced in 2004/2009 era by open-cockpit polycarbonate windscreen';
  }

  return {
    key,
    name: raw[0],
    system: raw[1],
    eraSpec,
    materials: raw[3],
    functionNotes,
  };
}

export function getAllExplorerPartKeys(): string[] {
  return Object.keys(RAW_PART_SPECS);
}

function makeCarbonTexture(): THREE.CanvasTexture {
  const cv = document.createElement('canvas');
  cv.width = 64;
  cv.height = 64;
  const ctx = cv.getContext('2d')!;
  for (let i = 0; i < 8; i++) {
    for (let j = 0; j < 8; j++) {
      ctx.fillStyle = (i + j) % 2 ? '#1e2127' : '#0d0f13';
      ctx.fillRect(i * 8, j * 8, 8, 8);
      ctx.fillStyle = 'rgba(255,255,255,0.08)';
      ctx.fillRect(i * 8, j * 8 + ((i + j) % 2 ? 0 : 4), 8, 2);
    }
  }
  const t = new THREE.CanvasTexture(cv);
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(6, 6);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function makeGroovedTireTexture(): THREE.CanvasTexture {
  const cv = document.createElement('canvas');
  cv.width = 256;
  cv.height = 256;
  const ctx = cv.getContext('2d')!;
  ctx.fillStyle = '#181a1f';
  ctx.fillRect(0, 0, 256, 256);
  ctx.fillStyle = '#07080a';
  for (const gx of [46, 98, 150, 202]) {
    ctx.fillRect(gx, 0, 10, 256);
  }
  const t = new THREE.CanvasTexture(cv);
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(1, 2);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function makeAlloyRimTexture(): THREE.CanvasTexture {
  const cv = document.createElement('canvas');
  cv.width = 256;
  cv.height = 256;
  const ctx = cv.getContext('2d')!;
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(0, 0, 256, 256);
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 10;
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(128 + Math.cos(a) * 32, 128 + Math.sin(a) * 32);
    ctx.lineTo(128 + Math.cos(a) * 116, 128 + Math.sin(a) * 116);
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.arc(128, 128, 118, 0, Math.PI * 2);
  ctx.stroke();
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function loftSuperellipse(
  stations: [number, number, number, number, number?][],
  radialSegs = 26
): THREE.BufferGeometry {
  const v: number[] = [];
  const u: number[] = [];
  const ix: number[] = [];
  stations.forEach(([x, w, a, b, n = 2.4]) => {
    const zc = (a + b) / 2;
    const h = Math.max(0.01, (b - a) / 2);
    const e = 2 / n;
    for (let i = 0; i < radialSegs; i++) {
      const q = (i / radialSegs) * Math.PI * 2;
      const cos = Math.cos(q);
      const sin = Math.sin(q);
      v.push(
        x,
        w * Math.sign(cos) * Math.pow(Math.abs(cos), e),
        zc + h * Math.sign(sin) * Math.pow(Math.abs(sin), e)
      );
      u.push(x * 2, i / radialSegs);
    }
  });
  for (let r = 0; r < stations.length - 1; r++) {
    for (let i = 0; i < radialSegs; i++) {
      const a = r * radialSegs + i;
      const b = r * radialSegs + ((i + 1) % radialSegs);
      ix.push(a, b, a + radialSegs, b, b + radialSegs, a + radialSegs);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(u, 2));
  g.setIndex(ix);
  g.computeVertexNormals();
  return g;
}

function airfoilGeo(chord: number, thickness: number, span: number, pivot = 0.25): THREE.BufferGeometry {
  const h = new THREE.Shape();
  h.moveTo(0, 0);
  h.quadraticCurveTo(chord * 0.2, thickness * 2, chord, thickness * 0.15);
  h.lineTo(chord, 0);
  h.quadraticCurveTo(chord * 0.5, -thickness * 0.3, 0, 0);
  const g = new THREE.ExtrudeGeometry(h, { depth: span, bevelEnabled: false });
  g.rotateX(Math.PI / 2);
  g.scale(-1, 1, 1);
  g.translate(pivot * chord, span / 2, 0);
  return g;
}

function polyExtrude(pts: [number, number][], depth: number): THREE.BufferGeometry {
  const s = new THREE.Shape();
  pts.forEach((p, i) => (i ? s.lineTo(p[0], p[1]) : s.moveTo(p[0], p[1])));
  s.closePath();
  return new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: false });
}

export function createExplorerCar(eraId: CarEraId, livery: LiveryOption): ExplorerCarHandle {
  const era = getCarEraSpec(eraId);
  const root = new THREE.Group();
  // Explorer model uses car-local space: X fwd, Y left, Z up, then rotated -PI/2 around X
  const carSpace = new THREE.Group();
  carSpace.rotation.x = -Math.PI / 2;
  root.add(carSpace);

  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];
  const localTex = makeCarbonTexture();
  const grooveTex = era.hasGroovedTires ? makeGroovedTireTexture() : null;
  const alloyTex = era.hasWheelCovers ? null : makeAlloyRimTexture();

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geometries.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    materials.push(m);
    return m;
  };

  const M = (color: number | string, metal = 0.3, rough = 0.4, extra: THREE.MeshPhysicalMaterialParameters = {}) =>
    trackMat(
      new THREE.MeshPhysicalMaterial({
        color,
        metalness: metal,
        roughness: rough,
        side: THREE.DoubleSide,
        ...extra,
      })
    );

  const mat = {
    cf: M(0xffffff, 0.4, 0.34, { map: localTex, clearcoat: 0.9, clearcoatRoughness: 0.1 }),
    body: M(livery.primary, 0.28, 0.24, { clearcoat: 1.0, clearcoatRoughness: 0.08 }),
    cowl: M(era.hasTwoToneCowl ? '#f8fafc' : livery.primary, 0.25, 0.26, { clearcoat: 1.0 }),
    accent: M(livery.accent, 0.35, 0.3),
    ti: M(0xb4b9c0, 0.95, 0.3),
    al: M(era.hasWheelCovers ? 0x3b82f6 : 0xe2e8f0, 0.85, 0.26, alloyTex ? { map: alloyTex } : {}),
    rb: M(era.hasGroovedTires ? 0xffffff : 0x111317, 0.04, 0.84, grooveTex ? { map: grooveTex } : {}),
    inc: M(0x9a7a3c, 0.9, 0.38, { emissive: 0x501400, emissiveIntensity: 0.55 }),
    or: M(0xff6a00, 0.3, 0.4, { emissive: 0x401a00, emissiveIntensity: 0.4 }),
    cu: M(0xb87333, 0.95, 0.3),
    bat: M(0x1b2a46, 0.6, 0.38, { emissive: 0x0a4a52, emissiveIntensity: 0.75 }),
    stl: M(0x7d848e, 0.95, 0.35),
    cc: M(0x2a2c30, 0.5, 0.5),
    fuel: M(0xd4a017, 0.1, 0.5, { transparent: true, opacity: 0.9 }),
    lt: M(0xff2020, 0.2, 0.3, { emissive: 0xff1010, emissiveIntensity: 1.25 }),
    hs: M(0x2b2f38, 0.8, 0.4),
    wh: M(0xf8fafc, 0.2, 0.3),
    sc: M(0x19e3d1, 0.2, 0.3, { emissive: 0x19e3d1, emissiveIntensity: 0.9 }),
  };

  const makeMesh = (
    g: THREE.BufferGeometry,
    m: THREE.Material,
    p?: [number, number, number],
    r?: [number, number, number]
  ) => {
    trackGeo(g);
    const o = new THREE.Mesh(g, m);
    if (p) o.position.set(...p);
    if (r) o.rotation.set(...r);
    return o;
  };
  const grp = (...children: THREE.Object3D[]) => {
    const g = new THREE.Group();
    children.forEach((c) => g.add(c));
    return g;
  };
  const bx = (a: number, b: number, c: number, m: THREE.Material, p?: [number, number, number], r?: [number, number, number]) =>
    makeMesh(new THREE.BoxGeometry(a, b, c), m, p, r);
  const cl = (rad: number, len: number, m: THREE.Material, p?: [number, number, number], r?: [number, number, number]) =>
    makeMesh(new THREE.CylinderGeometry(rad, rad, len, 20), m, p, r);
  const rod = (a: [number, number, number], b: [number, number, number], rad: number, m: THREE.Material) => {
    const A = new THREE.Vector3(...a);
    const B = new THREE.Vector3(...b);
    const g = new THREE.CylinderGeometry(rad, rad, A.distanceTo(B), 8);
    trackGeo(g);
    const o = new THREE.Mesh(g, m);
    o.position.copy(A).add(B).multiplyScalar(0.5);
    o.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), B.clone().sub(A).normalize());
    return o;
  };
  const cvv = (pts: [number, number, number][]) =>
    new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p)));
  const tube = (curve: THREE.Curve<THREE.Vector3>, rad: number, m: THREE.Material) =>
    makeMesh(new THREE.TubeGeometry(curve, 26, rad, 8, false), m);

  const parts: THREE.Group[] = [];
  const activeFlaps: { mesh: THREE.Mesh; zAngle: number; xAngle: number }[] = [];

  const registerPart = (
    key: string,
    obj: THREE.Object3D,
    opts: {
      layer: ExplorerLayerId;
      d?: [number, number, number];
      p?: [number, number, number];
      iso?: 'pu' | 'co';
      side?: number;
      fr?: boolean;
    }
  ) => {
    const g = obj instanceof THREE.Group ? obj : grp(obj);
    if (opts.p) g.position.set(...opts.p);
    g.traverse((node) => {
      if (node instanceof THREE.Mesh) {
        const cloned = (node.material as THREE.MeshPhysicalMaterial).clone();
        materials.push(cloned);
        node.material = cloned;
        node.userData.origEmissive = cloned.emissive.clone();
        node.userData.origEmissiveInt = cloned.emissiveIntensity;
        node.userData.origOpacity = cloned.opacity;
        node.userData.origTransparent = cloned.transparent;
      }
    });
    const meta: ExplorerPartMeta = {
      key,
      layer: opts.layer,
      isolate: opts.iso,
      isFront: opts.fr,
      side: opts.side,
      explodeVec: new THREE.Vector3(...(opts.d ?? [0, 0, 0])),
      basePos: g.position.clone(),
      center: new THREE.Vector3(),
      visibilityState: 0,
    };
    g.userData.meta = meta;
    carSpace.add(g);
    parts.push(g);
    return g;
  };

  const makeFlap = (chord: number, span: number, x: number, z: number, az: number, ax: number, m: THREE.Material) => {
    const mesh = makeMesh(airfoilGeo(chord, 0.03, span), m, [x - 0.25 * chord, 0, z]);
    activeFlaps.push({ mesh, zAngle: az, xAngle: ax });
    return mesh;
  };

  const scaleLen = era.wheelbase / 3.4;
  const rxRot: [number, number, number] = [0, 0, Math.PI / 2];

  // ---- Chassis & Bodywork
  const highNose = eraId === '2009';
  const spoonNose = eraId === '2004';
  registerPart(
    'nose',
    makeMesh(
      loftSuperellipse([
        [(spoonNose ? 2.48 : 2.58) * scaleLen, 0.035, highNose ? 0.31 : spoonNose ? 0.12 : 0.17, highNose ? 0.39 : spoonNose ? 0.19 : 0.23],
        [2.3 * scaleLen, 0.09, highNose ? 0.28 : 0.15, highNose ? 0.43 : 0.29],
        [1.95 * scaleLen, 0.14, highNose ? 0.21 : 0.13, highNose ? 0.46 : 0.36],
        [1.55 * scaleLen, 0.2, 0.12, 0.42],
      ]),
      mat.body
    ),
    { layer: 'body', d: [1.1, 0, 0.15] }
  );

  registerPart(
    'tub',
    grp(
      makeMesh(
        loftSuperellipse([
          [1.5 * scaleLen, 0.2, 0.12, 0.42],
          [1.1 * scaleLen, 0.27, 0.12, 0.54],
          [0.65, 0.3, 0.12, 0.64],
          [0.25, 0.31, 0.14, 0.62],
          [-0.22, 0.28, 0.16, 0.5],
        ]),
        mat.body
      ),
      makeMesh(new THREE.SphereGeometry(0.11, 20, 16), mat.wh, [0.48, 0, 0.68])
    ),
    { layer: 'body', d: [0.2, 0, 0.1] }
  );

  if (era.hasHalo) {
    const hp = (s: number) => cvv([[0.2, s * 0.3, 0.56], [0.55, s * 0.31, 0.75], [0.95, s * 0.05, 0.72]]);
    registerPart(
      'halo',
      grp(
        tube(hp(1), 0.017, mat.ti),
        tube(hp(-1), 0.017, mat.ti),
        tube(new THREE.LineCurve3(new THREE.Vector3(0.98, 0, 0.5), new THREE.Vector3(0.96, 0, 0.72)), 0.022, mat.ti)
      ),
      { layer: 'body', d: [0, 0, 0.7] }
    );
  } else {
    registerPart(
      'halo',
      makeMesh(new THREE.CylinderGeometry(0.24, 0.27, 0.12, 16, 1, true, -1.1, 2.2), mat.cf, [0.65, 0, 0.6], [Math.PI / 2, 0, 0]),
      { layer: 'body', d: [0, 0, 0.6] }
    );
  }

  registerPart(
    'air',
    makeMesh(
      loftSuperellipse([
        [-0.1, 0.12, 0.62, 0.9, 2.2],
        [-0.35, 0.17, 0.62, 0.96, 2.4],
        [-0.65, 0.13, 0.62, 0.84, 2.6],
      ]),
      mat.cowl
    ),
    { layer: 'body', d: [0, 0, 0.9] }
  );

  registerPart(
    'cover',
    grp(
      makeMesh(
        loftSuperellipse([
          [-0.05, 0.24, 0.34, 0.62, 2.6],
          [-0.5, 0.22, 0.32, 0.74],
          [-1.0, 0.18, 0.3, 0.68],
          [-1.6, 0.11, 0.26, 0.52],
          [-2.25 * scaleLen, 0.06, 0.22, 0.36],
        ]),
        mat.cowl
      ),
      ...(era.hasSharkFin
        ? [
            bx(1.65, 0.015, eraId === '2017' ? 0.38 : 0.28, mat.body, [-1.35, 0, 0.62], [0, 0.06, 0]),
            ...(eraId === '2017' ? [bx(0.09, 0.7, 0.015, mat.cf, [-1.95 * scaleLen, 0, 0.88])] : []),
          ]
        : [bx(0.42, 0.015, 0.09, mat.body, [-0.85, 0, 0.66])])
    ),
    { layer: 'body', d: [-0.4, 0, 0.8] }
  );

  [1, -1].forEach((s) =>
    registerPart(
      'pod',
      grp(
        makeMesh(
          loftSuperellipse([
            [0.6, 0.06, 0.1, 0.3],
            [0.35, 0.17, 0.08, 0.42],
            [-0.2, 0.19, 0.08, 0.4],
            [-0.9, 0.15, 0.1, 0.3],
            [-1.5, 0.05, 0.12, 0.22],
          ]),
          mat.body
        ),
        ...(eraId === '2004'
          ? [
              bx(0.16, 0.09, 0.15, mat.body, [-0.22, 0, 0.46], [0, 0.28, 0]),
              cl(0.04, 0.22, mat.inc, [-0.62, 0, 0.44], [0, 0.24, Math.PI / 2]),
            ]
          : [0, 1, 2, 3, 4].map((i) => bx(0.12, 0.2, 0.008, mat.cf, [-0.45 - 0.14 * i, 0, 0.39 - 0.02 * i])))
      ),
      { p: [0, s * 0.4, 0], layer: 'body', d: [0, s * 0.65, 0.1] }
    )
  );

  {
    const fHalfW = eraId === '2026' ? 0.71 : eraId === '2022' || eraId === '2017' ? 0.79 : 0.7;
    const hf: [number, number][] = [
      [0.95 * scaleLen, 0.3],
      [0.6 * scaleLen, 0.5],
      [-0.3, fHalfW],
      [-1.1, fHalfW],
      [-1.75 * scaleLen, 0.55],
      [-2.05 * scaleLen, 0.4],
    ];
    registerPart(
      'floor',
      grp(
        makeMesh(polyExtrude([...hf, ...hf.slice().reverse().map((p): [number, number] => [p[0], -p[1]])], 0.025), mat.cf, [0, 0, 0.04]),
        bx(2.6, 0.3, 0.02, mat.wh, [-0.5, 0, 0.01])
      ),
      { layer: 'body', d: [0, 0, -0.25] }
    );
  }

  registerPart(
    'diff',
    grp(
      makeMesh(polyExtrude([[0, 0.4], [-0.55, 0.5], [-0.55, -0.5], [0, -0.4]], 0.015), mat.cf),
      ...[-0.3, -0.15, 0.15, 0.3].map((y) => bx(0.55, 0.01, 0.1, mat.cf, [-0.28, y, 0.05]))
    ),
    { p: [-1.95 * scaleLen, 0, 0.04], layer: 'body', d: [-0.5, 0, -0.1] }
  );

  registerPart('lt', bx(0.02, 0.12, 0.05, mat.lt, [-2.46 * scaleLen, 0, 0.27]), {
    layer: 'body',
    d: [-0.3, 0, 0],
  });

  [1, -1].forEach((s) => {
    if (eraId === '2017') {
      registerPart(
        'wake',
        grp(
          bx(0.32, 0.012, 0.22, mat.cf, [0.98 * scaleLen, s * 0.44, 0.16], [0, 0, s * 0.18]),
          bx(0.26, 0.012, 0.18, mat.cf, [0.78 * scaleLen, s * 0.56, 0.15], [0, 0, s * 0.12]),
          bx(0.08, 0.26, 0.014, mat.cf, [0.85 * scaleLen, s * 0.52, 0.28])
        ),
        { layer: 'body', d: [0.2, s * 0.45, 0] }
      );
    } else {
      registerPart('wake', bx(0.4, 0.012, 0.2, mat.cf, [1.7 * scaleLen, s * 0.55, 0.12], [0, 0, s * 0.15]), {
        layer: 'body',
        d: [0.2, s * 0.45, 0],
      });
    }
  });

  registerPart(
    'whl',
    grp(
      bx(0.04, 0.22, 0.1, mat.cf),
      cl(0.018, 0.1, mat.rb, [0, 0.11, 0], [Math.PI / 2, 0, 0]),
      cl(0.018, 0.1, mat.rb, [0, -0.11, 0], [Math.PI / 2, 0, 0]),
      bx(0.012, 0.1, 0.04, mat.sc, [-0.025, 0, 0.02])
    ),
    { p: [0.62, 0, 0.48], layer: 'body', d: [0.2, 0, 0.6] }
  );

  // ---- Wings (cambered airfoils + active flaps)
  const fwSpan = eraId === '2026' ? 1.76 : eraId === '2004' ? 1.52 : 1.94;
  const fwX = 2.72 * scaleLen;
  const fwPylonH = highNose ? 0.23 : 0.13;
  const fwPylonZ = highNose ? 0.21 : 0.13;
  registerPart(
    'fw',
    grp(
      makeMesh(airfoilGeo(0.32, 0.045, fwSpan), mat.cf, [fwX - 0.08, 0, 0.07]),
      bx(0.1, 0.025, fwPylonH, mat.cf, [fwX - 0.38, 0.12, fwPylonZ]),
      bx(0.1, 0.025, fwPylonH, mat.cf, [fwX - 0.38, -0.12, fwPylonZ])
    ),
    { layer: 'aero', d: [0.85, 0, -0.1] }
  );

  const fwFlapMove = era.hasActiveFrontWing ? 0.04 : 0.45;
  registerPart(
    'fwf',
    grp(
      makeFlap(0.26, fwSpan - 0.06, fwX - 0.14, 0.15, 0.45, fwFlapMove, mat.body),
      makeFlap(0.22, fwSpan - 0.12, fwX - 0.26, 0.24, 0.6, era.hasActiveFrontWing ? 0.05 : 0.6, mat.accent)
    ),
    { layer: 'aero', d: [0.5, 0, 0.55] }
  );

  const rwSpan = eraId === '2009' ? 0.8 : eraId === '2004' ? 1.0 : 1.2;
  const rwZ = eraId === '2009' ? 0.94 : eraId === '2004' ? 0.72 : 0.74;
  const rwX = -2.14 * scaleLen;

  [1, -1].forEach((s) => {
    registerPart(
      'fwe',
      grp(
        bx(0.34, 0.015, 0.3, mat.body, [fwX - 0.16, s * (fwSpan * 0.5 + 0.02), 0.15]),
        bx(0.14, 0.1, 0.01, mat.cf, [fwX - 0.18, s * (fwSpan * 0.46), 0.2])
      ),
      { layer: 'aero', d: [0.5, s * 0.6, 0.1] }
    );
    registerPart('rwe', bx(0.34, 0.012, 0.6, mat.body, [rwX - 0.16, s * (rwSpan * 0.5 + 0.02), rwZ - 0.09]), {
      layer: 'aero',
      d: [-0.4, s * 0.6, 0.1],
    });
  });

  registerPart(
    'rw',
    grp(
      makeMesh(airfoilGeo(0.32, 0.045, rwSpan), mat.cf, [rwX - 0.08, 0, rwZ]),
      bx(0.1, 0.05, 0.5, mat.cf, [rwX - 0.06, 0, rwZ - 0.24])
    ),
    { layer: 'aero', d: [-0.6, 0, 0.25] }
  );

  const rwFlapMove = eraId === '2004' ? 0.55 : 0.05;
  registerPart(
    'rwf',
    grp(
      makeFlap(0.26, rwSpan, rwX - 0.05, rwZ + 0.12, 0.55, rwFlapMove, mat.body),
      makeFlap(0.22, rwSpan, rwX - 0.09, rwZ + 0.22, 0.7, eraId === '2004' ? 0.7 : 0.06, mat.body)
    ),
    { layer: 'aero', d: [-0.5, 0, 0.7] }
  );

  registerPart('beam', makeMesh(airfoilGeo(0.22, 0.025, 0.9), mat.cf, [rwX - 0.18, 0, 0.36]), {
    layer: 'aero',
    d: [-0.7, 0, -0.15],
  });

  // ---- Wheel Corners (Lathe tire profile, forged rim/cover, disc, 6-piston caliper, duct, upright, double wishbone, pushrod, driveshaft)
  [true, false].forEach((isFront) => {
    [1, -1].forEach((s) => {
      const w = isFront ? era.wheelWidthFront * 0.9 : era.wheelWidthRear * 0.96;
      const rad = isFront ? era.wheelRadiusFront : era.wheelRadiusRear;
      const cx = isFront ? 1.45 * scaleLen : -1.95 * scaleLen;
      const cy = s * (era.trackWidth + 0.1 - w / 2);
      const cz = rad;
      const key = isFront ? 'F' : 'R';
      const ni = s * (Math.abs(cy) - w / 2 - 0.06);
      const discR = isFront ? 0.164 : 0.14;
      const opts = { fr: isFront, side: s, iso: 'co' as const, layer: 'run' as const };
      const pos: [number, number, number] = [cx, cy, cz];

      const rimInner = era.hasWheelCovers ? rad * 0.63 : rad * 0.54;
      const tp = [
        [rimInner, -w / 2],
        [rad * 0.9, -w / 2],
        [rad * 0.985, -w / 2 + 0.035],
        [rad, -w / 2 + 0.07],
        [rad, w / 2 - 0.07],
        [rad * 0.985, w / 2 - 0.035],
        [rad * 0.9, w / 2],
        [rimInner, w / 2],
      ].map((a) => new THREE.Vector2(a[0], a[1]));

      registerPart(`ty${key}`, makeMesh(new THREE.LatheGeometry(tp, 34), mat.rb), {
        ...opts,
        p: pos,
        d: [0, s * 0.9, 0],
      });

      registerPart(
        'rim',
        grp(
          makeMesh(new THREE.CylinderGeometry(rimInner, rimInner, w * 0.8, 28, 1, true), era.hasWheelCovers ? mat.cf : mat.al),
          cl(rimInner * 0.94, 0.012, era.hasWheelCovers ? mat.hs : mat.al, [0, s * w * 0.4, 0]),
          cl(0.045, w * 0.9, mat.ti)
        ),
        { ...opts, p: pos, d: [0, s * 0.55, 0] }
      );

      registerPart('disc', cl(discR, 0.03, mat.cc, [0, -s * 0.07, 0]), {
        ...opts,
        p: pos,
        d: [0, s * 0.15, 0],
      });

      registerPart('cal', bx(0.12, 0.07, 0.11, mat.body, [0, -s * 0.07, discR * 0.85]), {
        ...opts,
        p: pos,
        d: [0, s * 0.1, 0.3],
      });

      registerPart('duct', bx(0.2, 0.08, 0.09, mat.cf, [0.05, -s * (w / 2 - 0.03), -0.12]), {
        ...opts,
        p: pos,
        d: [0, -s * 0.2, -0.2],
      });

      registerPart('upr', grp(cl(0.045, 0.14, mat.ti), bx(0.07, 0.05, 0.34, mat.ti)), {
        ...opts,
        p: [cx, ni, cz],
        d: [0, -s * 0.15, 0],
      });

      const b1: [number, number, number] = [cx, ni, cz + 0.16];
      const b2: [number, number, number] = [cx, ni, cz - 0.14];
      registerPart(
        'wb',
        grp(
          rod(b1, [cx + 0.22, s * 0.16, 0.36], 0.011, mat.cf),
          rod(b1, [cx - 0.22, s * 0.16, 0.36], 0.011, mat.cf),
          rod(b2, [cx + 0.22, s * 0.14, 0.15], 0.011, mat.cf),
          rod(b2, [cx - 0.22, s * 0.14, 0.15], 0.011, mat.cf)
        ),
        { ...opts, d: [0, 0, 0.35] }
      );

      registerPart(
        'pr',
        grp(
          rod([cx, ni, cz - 0.12], [cx, s * 0.1, 0.46], 0.009, mat.ti),
          bx(0.06, 0.05, 0.06, mat.al, [cx, s * 0.1, 0.46]),
          cl(0.012, 0.2, mat.stl, [cx, s * 0.18, 0.5])
        ),
        { ...opts, d: [0, 0, 0.6] }
      );

      if (!isFront) {
        registerPart('shaft', rod([-1.82 * scaleLen, s * 0.12, 0.33], [cx, ni, cz], 0.016, mat.stl), {
          ...opts,
          d: [0, s * 0.3, 0.25],
        });
      }
    });
  });

  // ---- Power Unit & ERS Internals (adapted per era: V6 / V8 / V10)
  const E: [number, number, number] = [-0.68, 0, 0.33];
  const S2 = Math.SQRT1_2;
  const bp = (s: number, h: number, l = 0): [number, number, number] => [
    0,
    s * S2 * h + S2 * l,
    S2 * h - s * S2 * l,
  ];
  const bro = (s: number): [number, number, number] => [-s * (Math.PI / 4), 0, 0];
  const cylOffsets = eraId === '2004' ? [-0.32, -0.16, 0, 0.16, 0.32] : eraId === '2009' ? [-0.3, -0.1, 0.1, 0.3] : [-0.27, 0, 0.27];
  const po = { layer: 'pu' as const, iso: 'pu' as const };

  registerPart(
    'ice',
    grp(
      bx(0.84, 0.36, 0.2, mat.stl, [0, 0, -0.08]),
      ...[1, -1].map((s) => bx(0.82, 0.16, 0.24, mat.stl, bp(s, 0.15), bro(s)))
    ),
    { ...po, p: E, d: [0, 0, -0.5] }
  );

  [1, -1].forEach((s) => {
    registerPart(
      'head',
      grp(
        bx(0.82, 0.17, 0.06, mat.al, bp(s, 0.29), bro(s)),
        bx(0.82, 0.14, 0.03, mat.body, bp(s, 0.34), bro(s)),
        cl(0.012, 0.78, mat.ti, bp(s, 0.33, 0.04), rxRot),
        cl(0.012, 0.78, mat.ti, bp(s, 0.33, -0.04), rxRot)
      ),
      { ...po, p: E, d: [0, s * 0.4, 0.4] }
    );
    const ph = Math.atan2(S2, s * S2);
    registerPart(
      'pis',
      grp(
        ...cylOffsets.map((x) => {
          const pos = bp(s, 0.1);
          return cl(0.036, 0.12, mat.stl, [x + s * 0.035, pos[1], pos[2]], [ph, 0, 0]);
        }),
        ...cylOffsets.map((x) => {
          const pos = bp(s, 0.03);
          return cl(0.01, 0.14, mat.ti, [x + s * 0.035, pos[1], pos[2]], [ph, 0, 0]);
        })
      ),
      { ...po, p: E, d: [0, s * 0.2, 0.2] }
    );
  });

  registerPart(
    'crank',
    grp(
      cl(0.03, 0.86, mat.ti, [0, 0, 0], rxRot),
      ...[0, 1, 2, 3, 4, 5].map((i) => cl(0.07, 0.02, mat.ti, [-0.3 + 0.12 * i, 0, 0], rxRot))
    ),
    { ...po, p: E, d: [0, 0, -0.3] }
  );

  registerPart(
    'plen',
    grp(
      bx(0.66, 0.2, 0.05, mat.cf, [0, 0, 0.3]),
      ...cylOffsets.flatMap((x) => [1, -1].map((s) => cl(0.022, 0.08, mat.al, [x, s * 0.07, 0.26])))
    ),
    { ...po, p: E, d: [0, 0, 0.75] }
  );

  const exhaustCurves: THREE.CatmullRomCurve3[] = [];
  [1, -1].forEach((s) =>
    cylOffsets.forEach((x) =>
      exhaustCurves.push(
        cvv([
          [E[0] + x, s * 0.26, 0.42],
          [-0.9 + x * 0.3, s * 0.2, 0.6],
          [-1.18, 0, 0.5],
        ])
      )
    )
  );
  exhaustCurves.push(
    cvv([[-1.18, 0, 0.5], [-1.3, 0, 0.48]]),
    cvv([[-1.42, 0, 0.46], [-1.9, 0, 0.52], [-2.3 * scaleLen, 0, 0.5]])
  );
  registerPart(
    'exh',
    grp(...exhaustCurves.map((c, i) => tube(c, i < exhaustCurves.length - 2 ? 0.015 : 0.028, mat.inc))),
    { ...po, d: [-0.25, 0, 0.35] }
  );

  if (eraId === '2026' || eraId === '2022' || eraId === '2017') {
    registerPart(
      'turbo',
      grp(
        makeMesh(new THREE.SphereGeometry(0.075, 20, 16), mat.inc),
        cl(0.06, 0.015, mat.ti, [0, 0, 0], rxRot),
        makeMesh(new THREE.CylinderGeometry(0.03, 0.075, 0.1, 20), mat.al, [0.09, 0, 0], [0, 0, Math.PI / 2])
      ),
      { ...po, p: [-1.36, 0, 0.47], d: [-0.5, 0, 0.4] }
    );
  }

  if (era.mguKPowerKw > 0) {
    registerPart(
      'mgu',
      grp(
        cl(0.095, 0.13, mat.stl, [0, 0, 0], rxRot),
        cl(0.075, 0.14, mat.cu, [0, 0, 0], rxRot),
        bx(0.05, 0.04, 0.03, mat.or, [0, 0, 0.1])
      ),
      { ...po, p: [-1.12, 0, 0.33], d: [-0.5, 0, -0.35] }
    );

    registerPart(
      'es',
      grp(
        bx(0.62, 0.36, 0.1, mat.hs),
        ...[0, 1, 2, 3, 4, 5, 6, 7].map((i) => bx(0.05, 0.3, 0.06, mat.bat, [-0.26 + 0.075 * i, 0, 0.01]))
      ),
      { ...po, p: [0.12, 0, 0.15], d: [0.4, 0, -0.5] }
    );

    registerPart('ce', bx(0.22, 0.2, 0.12, mat.al, [-0.4, 0, 0.2]), { ...po, d: [0, 0, -0.75] });
  }

  const hvCurve = cvv([
    [0.12, 0, 0.18],
    [-0.1, 0, 0.1],
    [-0.4, 0, 0.2],
    [-0.75, 0, 0.1],
    [-1.05, 0, 0.14],
    [-1.12, 0, 0.3],
  ]);
  if (era.mguKPowerKw > 0) {
    registerPart('hv', tube(hvCurve, 0.014, mat.or), { ...po, d: [0, 0, -0.95] });
  }

  registerPart(
    'gbx',
    grp(
      makeMesh(
        loftSuperellipse([
          [-1.2, 0.17, 0.18, 0.5, 2.4],
          [-1.6, 0.16, 0.18, 0.5],
          [-2.1 * scaleLen, 0.1, 0.2, 0.42],
        ]),
        mat.cf
      ),
      ...[0, 1, 2, 3, 4, 5, 6, 7].map((i) =>
        cl(0.065 + 0.01 * (i % 3), 0.05, mat.stl, [-1.28 - 0.1 * i, 0, 0.3], rxRot)
      ),
      cl(0.07, 0.28, mat.stl, [-1.95 * scaleLen, 0, 0.3])
    ),
    { ...po, d: [-0.8, 0, -0.4] }
  );

  registerPart('fuel', bx(0.5, 0.34, 0.2, mat.fuel, [-0.05, 0, 0.4]), { ...po, d: [0.1, 0, 0.75] });

  [1, -1].forEach((s) =>
    registerPart('rad', bx(0.36, 0.2, 0.26, mat.cu, [-0.5, s * 0.4, 0.22], [0, 0.35, 0]), {
      layer: 'pu',
      d: [0, s * 0.5, -0.2],
    })
  );

  // Precompute part local centroids for explode leader lines
  carSpace.updateMatrixWorld(true);
  parts.forEach((g) => {
    const meta = g.userData.meta as ExplorerPartMeta;
    const box = new THREE.Box3().setFromObject(g);
    const ctr = box.getCenter(new THREE.Vector3());
    carSpace.worldToLocal(ctr);
    meta.center.copy(ctr);
  });

  // Leader lines
  const leaderGeo = trackGeo(new THREE.BufferGeometry());
  leaderGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(parts.length * 6), 3));
  const leaderMat = trackMat(new THREE.LineBasicMaterial({ color: 0x06b6d4, transparent: true, opacity: 0.75 }));
  const leaderLines = new THREE.LineSegments(leaderGeo, leaderMat);
  leaderLines.frustumCulled = false;
  carSpace.add(leaderLines);

  // Airflow Streamlines
  const NS = 64;
  const LN = 24;
  const PF: [number, number][] = [
    [3.0, 0],
    [2.74, 0.1],
    [2.3, 0.2],
    [1.5, 0.3],
    [1.0, 0.5],
    [0.4, 0.66],
    [-0.1, 0.8],
    [-0.7, 0.9],
    [-1.5, 0.62],
    [-2.3, 0.45],
    [-2.6, 0.3],
    [-3.5, 0],
  ];
  const prof = (x: number) => {
    for (let i = 0; i < PF.length - 1; i++) {
      const a = PF[i];
      const b = PF[i + 1];
      if (x <= a[0] && x >= b[0]) return a[1] + ((b[1] - a[1]) * (a[0] - x)) / (a[0] - b[0]);
    }
    return 0;
  };
  const streams = Array.from({ length: NS }, () => ({
    y: (Math.random() * 2 - 1) * 1.05,
    z: 0.05 + Math.random() * 1.2,
    o: Math.random() * 8,
  }));
  const airGeo = trackGeo(new THREE.BufferGeometry());
  const airArr = new Float32Array(NS * (LN - 1) * 6);
  airGeo.setAttribute('position', new THREE.BufferAttribute(airArr, 3));
  const airMat = trackMat(new THREE.LineBasicMaterial({ color: 0x06b6d4, transparent: true, opacity: 0.6 }));
  const airflowLines = new THREE.LineSegments(airGeo, airMat);
  airflowLines.frustumCulled = false;
  carSpace.add(airflowLines);

  const zAt = (x: number, s: { y: number; z: number }, am: number) => {
    let z = Math.max(s.z, prof(x) * (Math.abs(s.y) < 0.45 ? 1 : 0.4) + 0.05);
    if (x < -2.3) z -= (1 - 0.6 * am) * 0.3 * Math.min(1, (-2.3 - x) / 1.2);
    return Math.max(0.02, z);
  };

  // Energy flow particles
  const makeParticles = (count: number, color: number) => {
    const g = trackGeo(new THREE.BufferGeometry());
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
    const m = trackMat(
      new THREE.PointsMaterial({ size: 0.075, color, transparent: true, opacity: 0.95, depthTest: false })
    );
    const pts = new THREE.Points(g, m);
    pts.frustumCulled = false;
    pts.visible = false;
    carSpace.add(pts);
    return pts;
  };
  const exhaustParticles = makeParticles(exhaustCurves.length * 5, 0xff7a1a);
  const hvParticles = makeParticles(16, 0x19e3d1);

  let flowPhase = 0;

  return {
    root,
    parts,
    activeFlaps,
    leaderLines,
    airflowLines,
    exhaustParticles,
    hvParticles,
    getPartByKey: (key: string) => parts.find((p) => (p.userData.meta as ExplorerPartMeta).key === key),
    updateAnimation: ({
      t,
      dt,
      explode,
      iso,
      layers,
      aeroXRatio,
      showAirflow,
      showEnergy,
      momBoost,
      selectedKey,
      hoveredKey,
    }) => {
      const pickables: THREE.Mesh[] = [];
      const kScale = explode * (iso ? 1.55 : 1);
      const lp = (leaderLines.geometry.attributes.position as THREE.BufferAttribute).array as Float32Array;

      parts.forEach((g, idx) => {
        const meta = g.userData.meta as ExplorerPartMeta;
        const st: ExplorerLayerMode = iso
          ? meta.isolate === iso && (iso !== 'co' || (Boolean(meta.isFront) && (meta.side ?? 0) > 0))
            ? 0
            : 2
          : layers[meta.layer];

        meta.visibilityState = st;
        g.visible = st < 2;

        const d = meta.explodeVec;
        g.position.set(
          meta.basePos.x + d.x * kScale,
          meta.basePos.y + d.y * kScale,
          meta.basePos.z + d.z * kScale
        );

        const isSel = selectedKey === meta.key;
        const isHov = hoveredKey === meta.key && !isSel;

        g.traverse((node) => {
          if (node instanceof THREE.Mesh) {
            const m = node.material as THREE.MeshPhysicalMaterial;
            m.transparent = st === 1 || Boolean(node.userData.origTransparent);
            m.opacity = st === 1 ? 0.12 : Number(node.userData.origOpacity ?? 1);
            m.depthWrite = st !== 1;

            if (isSel) {
              m.emissive.setHex(0x06b6d4);
              m.emissiveIntensity = 0.45 + 0.25 * Math.sin(t * 5);
            } else if (isHov) {
              m.emissive.setHex(0x06b6d4);
              m.emissiveIntensity = 0.22;
            } else {
              m.emissive.copy(node.userData.origEmissive as THREE.Color);
              m.emissiveIntensity = Number(node.userData.origEmissiveInt ?? 0);
            }

            if (st === 0) pickables.push(node);
          }
        });

        const on = explode > 0.01 && g.visible;
        const c = meta.center;
        if (on) {
          lp.set([c.x, c.y, c.z, c.x + d.x * kScale, c.y + d.y * kScale, c.z + d.z * kScale], idx * 6);
        } else {
          lp.set([0, 0, 0, 0, 0, 0], idx * 6);
        }
      });

      leaderLines.geometry.attributes.position.needsUpdate = true;

      for (const fl of activeFlaps) {
        fl.mesh.rotation.y = THREE.MathUtils.lerp(fl.zAngle, fl.xAngle, aeroXRatio);
      }

      airflowLines.visible = showAirflow;
      if (showAirflow) {
        const s2 = 2.2 + 2.2 * aeroXRatio;
        flowPhase += dt * s2;
        let n = 0;
        streams.forEach((s) => {
          const xh = 3.8 - ((flowPhase + s.o) % 8);
          let px = 0;
          let pz = 0;
          for (let j = 0; j < LN; j++) {
            const x = xh + j * 0.075;
            const z = zAt(x, s, aeroXRatio);
            if (j > 0) {
              airArr.set([px, s.y, pz, x, s.y, z], n);
              n += 6;
            }
            px = x;
            pz = z;
          }
        });
        airflowLines.geometry.attributes.position.needsUpdate = true;
        airMat.color.setRGB(
          THREE.MathUtils.lerp(0.05, 0.96, aeroXRatio),
          THREE.MathUtils.lerp(0.75, 0.62, aeroXRatio),
          THREE.MathUtils.lerp(0.86, 0.08, aeroXRatio)
        );
      }

      const showFlow = showEnergy && explode < 0.25;
      exhaustParticles.visible = showFlow;
      hvParticles.visible = showFlow && era.mguKPowerKw > 0;

      if (showFlow) {
        const exhArr = (exhaustParticles.geometry.attributes.position as THREE.BufferAttribute).array as Float32Array;
        let n = 0;
        exhaustCurves.forEach((c, ci) => {
          for (let j = 0; j < 5; j++) {
            const p = c.getPointAt((t * 0.45 + j / 5 + ci * 0.07) % 1);
            exhArr[n++] = p.x;
            exhArr[n++] = p.y;
            exhArr[n++] = p.z;
          }
        });
        exhaustParticles.geometry.attributes.position.needsUpdate = true;

        if (era.mguKPowerKw > 0) {
          const hvArr = (hvParticles.geometry.attributes.position as THREE.BufferAttribute).array as Float32Array;
          for (let j = 0; j < 16; j++) {
            const p = hvCurve.getPointAt((t * (momBoost ? 0.9 : 0.4) + j / 16) % 1);
            hvArr[j * 3] = p.x;
            hvArr[j * 3 + 1] = p.y;
            hvArr[j * 3 + 2] = p.z;
          }
          hvParticles.geometry.attributes.position.needsUpdate = true;
          const hm = hvParticles.material as THREE.PointsMaterial;
          hm.color.setHex(momBoost ? 0x22c55e : 0x06b6d4);
          hm.size = momBoost ? 0.1 : 0.075;
        }
      }

      return pickables;
    },
    dispose: () => {
      localTex.dispose();
      grooveTex?.dispose();
      alloyTex?.dispose();
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
    },
  };
}
