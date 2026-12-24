import fs from 'node:fs';
import path from 'node:path';
import { CIRCUITS } from '../src/data/circuits';
import { loadValidatedTrack } from '../src/track/TrackLoader';
import type { CircuitMeta } from '../src/types/racing';

const RESEARCH_DIR = path.join(process.cwd(), 'docs', 'circuit-research');
const OUTPUT_JSON = path.join(process.cwd(), 'docs', 'circuit-geometry-audit.json');

interface AuthoredCornerCheck {
  id: string;
  name: string;
  specDirection: -1 | 1;
  specStartT: number;
  specApexT: number;
  specEndT: number;
  peakT: number;
  trueDirection: -1 | 0 | 1;
  peakCurvature: number;
  peakRadiusM: number;
  status: 'MATCH' | 'DIR_FLIP' | 'FLAT';
}

interface CrossingCheck {
  tA: number;
  tB: number;
  yA: number;
  yB: number;
  clearanceM: number;
}

interface ClosePassCheck {
  tA: number;
  tB: number;
  distM: number;
  dyM: number;
  sumWidthM: number;
  overlaps: boolean;
}

interface ReferenceMeta {
  officialLengthKm: number;
  officialCorners: number | null;
  officialElevDeltaM: number | null;
  selectedVersion: string;
  expectedBearingRangeDeg?: [number, number];
  expectsOverpass: boolean;
  expectsTunnel: boolean;
  realBankingNote: string;
  silhouetteNote: string;
}

// Verified reference metadata grounded in docs/circuit-research/*.md (Section 2/4 dossiers)
const REFERENCE_META: Record<string, ReferenceMeta> = {
  'au-1953': { officialLengthKm: 5.278, officialCorners: 14, officialElevDeltaM: 5, selectedVersion: '2022+ Albert Park GP (14 turns)', expectsOverpass: false, expectsTunnel: false, realBankingNote: 'Flat park road camber', silhouetteNote: 'Authentic lakeside loop' },
  'es-1991': { officialLengthKm: 4.657, officialCorners: 14, officialElevDeltaM: 31, selectedVersion: '2023+ layout (no final chicane)', expectsOverpass: false, expectsTunnel: false, realBankingNote: 'Mild natural banking', silhouetteNote: 'Authentic Montmeló layout' },
  'ca-1978': { officialLengthKm: 4.361, officialCorners: 14, officialElevDeltaM: 4, selectedVersion: 'Current GP (14 turns)', expectsOverpass: false, expectsTunnel: false, realBankingNote: 'Flat island road camber', silhouetteNote: 'Authentic Île Notre-Dame hairpin loop' },
  'hu-1986': { officialLengthKm: 4.381, officialCorners: 14, officialElevDeltaM: 34.3, selectedVersion: 'Current GP (14 turns)', expectsOverpass: false, expectsTunnel: false, realBankingNote: 'Natural hillside cambers', silhouetteNote: 'Authentic Mogyoród bowl' },
  'it-1953': { officialLengthKm: 4.909, officialCorners: 19, officialElevDeltaM: 34, selectedVersion: '2025 configuration (19 turns)', expectsOverpass: false, expectsTunnel: false, realBankingNote: 'Natural valley cambers', silhouetteNote: 'Authentic Santerno valley layout' },
  'br-1940': { officialLengthKm: 4.309, officialCorners: 15, officialElevDeltaM: 43, selectedVersion: 'Current GP (15 turns)', expectsOverpass: false, expectsTunnel: false, realBankingNote: 'Notable banking at Curva do Sol / Subida dos Boxes', silhouetteNote: 'Authentic Interlagos bowl' },
  'mc-1929': { officialLengthKm: 3.337, officialCorners: 19, officialElevDeltaM: 42, selectedVersion: 'Current GP (19 turns)', expectsOverpass: false, expectsTunnel: true, realBankingNote: 'Street crown / slight cambers', silhouetteNote: 'Authentic Monte Carlo harbour loop' },
  'it-1922': { officialLengthKm: 5.793, officialCorners: 11, officialElevDeltaM: 21, selectedVersion: 'Modern GP (11 turns, separate from historic banking)', expectsOverpass: false, expectsTunnel: false, realBankingNote: 'Modern track flat; historic oval banking is separate', silhouetteNote: 'Authentic Parco di Monza layout' },
  'at-1969': { officialLengthKm: 4.318, officialCorners: 10, officialElevDeltaM: 65, selectedVersion: 'at-1969 Red Bull Ring GP (10 turns)', expectsOverpass: false, expectsTunnel: false, realBankingNote: 'Natural alpine cambers', silhouetteNote: 'Authentic Spielberg footprint (sparse 80 pts)' },
  'gb-1948': { officialLengthKm: 5.891, officialCorners: 18, officialElevDeltaM: 15, selectedVersion: 'Arena GP (2011+ Wing pit)', expectsOverpass: false, expectsTunnel: false, realBankingNote: 'Mostly flat airfield; subtle drainage crown', silhouetteNote: 'Authentic Silverstone Arena layout' },
  'be-1925': { officialLengthKm: 7.004, officialCorners: 19, officialElevDeltaM: 102, selectedVersion: 'Modern GP (19 turns)', expectsOverpass: false, expectsTunnel: false, realBankingNote: 'Natural Ardennes elevation camber', silhouetteNote: 'Authentic Spa-Francorchamps loop' },
  'jp-1962': { officialLengthKm: 5.807, officialCorners: 18, officialElevDeltaM: 40, selectedVersion: 'Current GP Figure-8 (18 turns)', expectsOverpass: true, expectsTunnel: false, realBankingNote: 'Mild corner cambers', silhouetteNote: 'Authentic figure-8 crossing (22.5 m clearance exaggerated ~3x)' },
  'bh-2002': { officialLengthKm: 5.412, officialCorners: 15, officialElevDeltaM: 18, selectedVersion: 'Grand Prix layout (15 turns)', expectsOverpass: false, expectsTunnel: false, realBankingNote: 'Standard FIA ~1.5–3° camber', silhouetteNote: 'Authentic Sakhir GP layout' },
  'cn-2004': { officialLengthKm: 5.451, officialCorners: 16, officialElevDeltaM: 9, selectedVersion: 'Current GP (16 turns)', expectsOverpass: false, expectsTunnel: false, realBankingNote: 'Mild spiral banking on T1–T2', silhouetteNote: 'Authentic Shanghai Shang-character layout' },
  'sg-2008': { officialLengthKm: 4.927, officialCorners: 19, officialElevDeltaM: 7, selectedVersion: '2026 19-turn layout (no Bay Grandstand chicane)', expectsOverpass: false, expectsTunnel: false, realBankingNote: 'Flat urban street camber', silhouetteNote: 'Authentic 19-turn silhouette (raw JSON wound backwards)' },
  'ae-2009': { officialLengthKm: 5.281, officialCorners: 16, officialElevDeltaM: 10, selectedVersion: '2021+ revised layout (16 turns)', expectsOverpass: false, expectsTunnel: true, realBankingNote: 'Mild Marsa/T9 sweep camber (pit exit has tunnel)', silhouetteNote: 'Authentic Yas Marina 2021+ layout' },
  'us-2012': { officialLengthKm: 5.513, officialCorners: 20, officialElevDeltaM: 41, selectedVersion: 'Current GP (20 turns)', expectsOverpass: false, expectsTunnel: false, realBankingNote: 'Natural rolling camber', silhouetteNote: 'Authentic COTA layout' },
  'mx-1962': { officialLengthKm: 4.304, officialCorners: 17, officialElevDeltaM: 5, selectedVersion: 'Current GP with Estadio GNP Seguros (17 turns)', expectsOverpass: false, expectsTunnel: false, realBankingNote: 'Flat high-altitude parkland', silhouetteNote: 'Authentic Hermanos Rodríguez layout' },
  'az-2016': { officialLengthKm: 6.003, officialCorners: 20, officialElevDeltaM: 27, selectedVersion: 'Current GP (20 turns)', expectsOverpass: false, expectsTunnel: false, realBankingNote: 'Flat street crown; uphill castle climb', silhouetteNote: 'Authentic Baku layout (opposing straight clips at 10.3 m)' },
  'sa-2021': { officialLengthKm: 6.174, officialCorners: 27, officialElevDeltaM: 4, selectedVersion: 'Current GP (27 turns)', expectsOverpass: false, expectsTunnel: false, realBankingNote: '12° banked Turn 13 hairpin missing', silhouetteNote: 'Authentic Corniche ribbon' },
  'qa-2004': { officialLengthKm: 5.419, officialCorners: 16, officialElevDeltaM: 6, selectedVersion: 'Current GP (16 turns)', expectsOverpass: false, expectsTunnel: false, realBankingNote: 'Standard flat desert camber', silhouetteNote: 'Authentic Lusail layout' },
  'nl-1948': { officialLengthKm: 4.259, officialCorners: 14, officialElevDeltaM: 18, selectedVersion: '2020+ banked GP (14 turns)', expectsOverpass: false, expectsTunnel: false, realBankingNote: 'CRITICAL: 18° Hugenholtzbocht & 18–19° Arie Luyendykbocht missing (capped at 5.44°)', silhouetteNote: 'Authentic Zandvoort dune loop' },
  'us-2022': { officialLengthKm: 5.412, officialCorners: 19, officialElevDeltaM: 4, selectedVersion: 'Current GP (19 turns)', expectsOverpass: false, expectsTunnel: false, realBankingNote: 'Flat parking-lot street crown', silhouetteNote: 'Authentic Hard Rock Stadium loop' },
  'us-2023': { officialLengthKm: 6.201, officialCorners: 17, officialElevDeltaM: 8, selectedVersion: 'Current GP (17 turns)', expectsOverpass: false, expectsTunnel: false, realBankingNote: 'Flat urban boulevard camber', silhouetteNote: 'Authentic Las Vegas Strip loop' },
  'es-2026': { officialLengthKm: 5.414, officialCorners: 22, officialElevDeltaM: 16, selectedVersion: '2026 Madring official design (22 turns)', expectsOverpass: false, expectsTunnel: true, realBankingNote: 'CRITICAL: ~13.5° La Monumental banking missing (capped at 5.44°)', silhouetteNote: 'Authentic Madring IFEMA/Valdebebas shape' },
  'lc-rise': { officialLengthKm: 5.895, officialCorners: null, officialElevDeltaM: 78, selectedVersion: 'Preserved RISE Motordrome game layout', expectsOverpass: false, expectsTunnel: false, realBankingNote: 'Game-authored / procedural banking (no real layout)', silhouetteNote: 'Authentic preserved game layout' },
  'us-watkins': { officialLengthKm: 5.42, officialCorners: 11, officialElevDeltaM: 42, selectedVersion: 'Full Grand Prix Boot (11 turns)', expectsOverpass: false, expectsTunnel: false, realBankingNote: 'Mild Finger Lakes cambers', silhouetteNote: 'Authentic Watkins Glen Boot silhouette' },
  'de-norisring': { officialLengthKm: 2.3, officialCorners: 4, officialElevDeltaM: 8, selectedVersion: 'DTM / Street configuration (4–8 segments)', expectsOverpass: false, expectsTunnel: false, realBankingNote: 'Flat urban street road', silhouetteNote: 'Authentic Dutzendteich street rectangle (stretched +7.3%)' },
  'us-roadamerica': { officialLengthKm: 6.515, officialCorners: 14, officialElevDeltaM: 53, selectedVersion: 'Full Road Course (14 turns)', expectsOverpass: false, expectsTunnel: false, realBankingNote: 'Natural moraine cambers', silhouetteNote: 'Authentic Elkhart Lake silhouette' },
  'es-valencia': { officialLengthKm: 4.005, officialCorners: 14, officialElevDeltaM: 24, selectedVersion: 'Circuit Ricardo Tormo GP (14 turns)', expectsOverpass: false, expectsTunnel: false, realBankingNote: 'Mild stadium bowl cambers', silhouetteNote: 'CRITICAL: WRONG/MANGLED SPLINE (5.372 km raw vs 4.005 km, 27 corners, 0 m flat, reversed)' },
  'fr-lemans82': { officialLengthKm: 13.626, officialCorners: 38, officialElevDeltaM: 36, selectedVersion: '1982 historical (no Mulsanne chicanes)', expectsOverpass: false, expectsTunnel: false, realBankingNote: 'Crown public highway roads', silhouetteNote: 'Authentic 1982 unbroken Mulsanne silhouette (sparse 75.8 m/pt)' },
  'gb-goodwood': { officialLengthKm: 3.809, officialCorners: 7, officialElevDeltaM: 12, selectedVersion: '1948–66 historic airfield (with 1952 Chicane)', expectsOverpass: false, expectsTunnel: false, realBankingNote: 'Flat WW2 perimeter airfield track', silhouetteNote: 'CRITICAL: WRONG/MANGLED SPLINE (4.908 km raw vs 3.809 km, 406x1488 m skinny, 98.5 m hill)' },
};

function haversineM(lon1: number, lat1: number, lon2: number, lat2: number): number {
  const R = 6371000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function bearingDeg(dx: number, dz: number): number {
  // Game frame: +x = East, -z = North
  return ((Math.atan2(dx, -dz) * 180) / Math.PI + 360) % 360;
}

function segmentsIntersectXZ(
  ax: number, az: number, bx: number, bz: number,
  cx: number, cz: number, dx: number, dz: number
): boolean {
  const ccw = (p1x: number, p1z: number, p2x: number, p2z: number, p3x: number, p3z: number) =>
    (p3z - p1z) * (p2x - p1x) > (p2z - p1z) * (p3x - p1x);
  return (
    ccw(ax, az, cx, cz, dx, dz) !== ccw(bx, bz, cx, cz, dx, dz) &&
    ccw(ax, az, bx, bz, cx, cz) !== ccw(ax, az, bx, bz, dx, dz)
  );
}

function round(v: number, digits = 2): number {
  const f = 10 ** digits;
  return Math.round(v * f) / f;
}

function checkCodeCoverage(id: string) {
  const terrainText = fs.readFileSync('src/engine/terrainBuilder.ts', 'utf8');
  const lfStart = terrainText.indexOf('getVenueLandformProfile');
  const lfSlice = lfStart >= 0 ? terrainText.slice(lfStart) : terrainText;
  const landmarkText = fs.readFileSync('src/engine/scenery/lightsAndLandmarksBuilder.ts', 'utf8');
  const designText = [
    fs.readFileSync('src/data/trackDesigns.ts', 'utf8'),
    fs.readFileSync('src/data/trackBlueprintsExtra.ts', 'utf8'),
  ].join('\n');

  const flagshipTrackJson = path.join('public/tracks', id, 'track.json');
  const flagshipGlb = path.join('public/tracks', id, 'scene.glb');

  // Shared landmark branch detection
  const landmarkLines = landmarkText.split('\n').filter((l) => l.includes(`'${id}'`) && l.includes('if ('));
  const sharedLandmarkBranch = landmarkLines.some((l) => l.includes('||'));

  return {
    hasAuthoredBlueprint: new RegExp(`['"\`]${id}['"\`]\\s*:`).test(designText),
    hasLandformProfile: new RegExp(`['"\`]${id}['"\`]`).test(lfSlice),
    hasLandmarkBranch: new RegExp(`['"\`]${id}['"\`]`).test(landmarkText),
    sharedLandmarkBranch,
    hasFlagshipTrackJson: fs.existsSync(flagshipTrackJson),
    hasFlagshipGlb: fs.existsSync(flagshipGlb),
    hasResearchDossier: fs.existsSync(path.join(RESEARCH_DIR, `${id}.md`)),
  };
}

async function auditCircuit(c: CircuitMeta) {
  const rawPath = path.join('public/tracks', `${c.id}.json`);
  const raw = JSON.parse(fs.readFileSync(rawPath, 'utf8'));
  const coords: [number, number][] = raw.coordinates;
  const elevs: number[] = raw.elevations;
  const ref = REFERENCE_META[c.id];
  if (!ref) {
    throw new Error(`Missing REFERENCE_META entry for ${c.id}`);
  }

  let rawPerimM = 0;
  let sumLon = 0;
  let sumLat = 0;
  for (let i = 0; i < coords.length; i++) {
    sumLon += coords[i][0];
    sumLat += coords[i][1];
    const next = coords[(i + 1) % coords.length];
    rawPerimM += haversineM(coords[i][0], coords[i][1], next[0], next[1]);
  }
  const meanLon = sumLon / coords.length;
  const meanLat = sumLat / coords.length;
  const cosLat = Math.cos((meanLat * Math.PI) / 180);
  const centroidOffsetM = haversineM(meanLon, meanLat, c.centerLonLat[0], c.centerLonLat[1]);

  // Raw winding before TrackWorker reversal check
  const raw2D = coords.map(([lon, lat]) => ({
    x: (lon - meanLon) * 111320 * cosLat,
    z: -(lat - meanLat) * 110540,
  }));
  let signedArea = 0;
  for (let i = 0; i < raw2D.length; i++) {
    const a = raw2D[i];
    const b = raw2D[(i + 1) % raw2D.length];
    signedArea += (b.x - a.x) * (b.z + a.z);
  }
  const rawIsCW = signedArea < 0;
  const metaIsCW = c.direction === 'Clockwise';
  const wasReversedByWorker = rawIsCW !== metaIsCW;

  const rawMinE = Math.min(...elevs);
  const rawMaxE = Math.max(...elevs);
  const rawDeltaE = rawMaxE - rawMinE;
  const targetMaxDelta = Math.max(c.elevationDeltaM, 3);
  const elevScaleApplied = rawDeltaE > targetMaxDelta * 1.8 ? targetMaxDelta / rawDeltaE : 1;

  // Check flagship track.json override parity
  const cov = checkCodeCoverage(c.id);
  let flagshipCoordsMatchRaw: boolean | null = null;
  if (cov.hasFlagshipTrackJson) {
    const flagRaw = JSON.parse(fs.readFileSync(path.join('public/tracks', c.id, 'track.json'), 'utf8'));
    flagshipCoordsMatchRaw =
      JSON.stringify(flagRaw.coordinates) === JSON.stringify(raw.coordinates) &&
      JSON.stringify(flagRaw.elevations) === JSON.stringify(raw.elevations);
  }

  // Load actual runtime TrackData
  const td = await loadValidatedTrack(c);
  if (!td.design || !td.validation || !td.pitLaneRange) {
    throw new Error(`Loaded track ${c.id} missing design, validation, or pitLaneRange`);
  }
  const s = td.samples;
  const d = td.design;
  const validation = td.validation;
  const pitLaneRange = td.pitLaneRange;
  const ds = d.samples;
  const n = s.length;

  let minW = Infinity, maxW = -Infinity, sumW = 0;
  let maxDesignCamberDeg = 0;
  let minRunoffM = Infinity, maxRunoffM = -Infinity;
  let minBarrierClearM = Infinity;
  let minLegalWidthM = Infinity;
  const curbTypes = new Set<string>();
  const runoffTypes = new Set<string>();
  const barrierTypes = new Set<string>();

  for (const sp of ds) {
    const w = sp.halfWidthLeftM + sp.halfWidthRightM;
    minW = Math.min(minW, w);
    maxW = Math.max(maxW, w);
    sumW += w;
    maxDesignCamberDeg = Math.max(maxDesignCamberDeg, Math.abs(sp.camberRad) * (180 / Math.PI));
    minRunoffM = Math.min(minRunoffM, sp.runoffLeftWidthM, sp.runoffRightWidthM);
    maxRunoffM = Math.max(maxRunoffM, sp.runoffLeftWidthM, sp.runoffRightWidthM);
    minBarrierClearM = Math.min(
      minBarrierClearM,
      sp.barrierLeftOffsetM - sp.halfWidthLeftM,
      sp.barrierRightOffsetM - sp.halfWidthRightM
    );
    minLegalWidthM = Math.min(minLegalWidthM, sp.legalLeftM + sp.legalRightM);
    curbTypes.add(sp.curbLeftType);
    curbTypes.add(sp.curbRightType);
    runoffTypes.add(sp.runoffLeftType);
    runoffTypes.add(sp.runoffRightType);
    barrierTypes.add(sp.barrierLeftType);
    barrierTypes.add(sp.barrierRightType);
  }

  let maxSampleBankDeg = 0;
  let maxGradeIdx = 0;
  let maxGradeVal = 0;
  for (let i = 0; i < n; i++) {
    const bDeg = Math.abs(Math.asin(Math.max(-1, Math.min(1, s[i].right.y))) * (180 / Math.PI));
    if (bDeg > maxSampleBankDeg) maxSampleBankDeg = bDeg;
    if (Math.abs(s[i].grade) > maxGradeVal) {
      maxGradeVal = Math.abs(s[i].grade);
      maxGradeIdx = i;
    }
  }

  // Derived curvature inversion check (TrackWorker curvature < 0 for RIGHT vs TrackDesign > 0)
  const derivedCurbInverted = d.source === 'derived-curvature';

  // True geometric corner audit for authored circuits using dot(dTangent, right)
  const authoredCornerChecks: AuthoredCornerCheck[] = [];
  if (d.source === 'authored') {
    for (const cn of d.corners) {
      const i0 = Math.floor(cn.startT * n);
      const i1 = Math.floor(cn.endT * n);
      let maxAbsC = 0;
      let peakI = i0;
      const span = (i1 - i0 + n) % n;
      for (let k = 0; k <= span; k++) {
        const j = (i0 + k) % n;
        if (Math.abs(s[j].curvature) > maxAbsC) {
          maxAbsC = Math.abs(s[j].curvature);
          peakI = j;
        }
      }
      const prev = s[(peakI - 4 + n) % n];
      const next = s[(peakI + 4) % n];
      const dTanX = next.tangent.x - prev.tangent.x;
      const dTanZ = next.tangent.z - prev.tangent.z;
      const dotR = dTanX * s[peakI].right.x + dTanZ * s[peakI].right.z;
      const trueDir: -1 | 0 | 1 = maxAbsC < 0.002 ? 0 : dotR >= 0 ? 1 : -1;
      const status = trueDir === 0 ? 'FLAT' : trueDir === cn.direction ? 'MATCH' : 'DIR_FLIP';
      authoredCornerChecks.push({
        id: cn.id,
        name: cn.name,
        specDirection: cn.direction,
        specStartT: cn.startT,
        specApexT: cn.apexT,
        specEndT: cn.endT,
        peakT: round(peakI / n, 3),
        trueDirection: trueDir,
        peakCurvature: round(s[peakI].curvature, 4),
        peakRadiusM: maxAbsC > 1e-4 ? round(1 / maxAbsC, 1) : 9999,
        status,
      });
    }
  }

  // XZ crossings (true overpasses)
  const crossings: CrossingCheck[] = [];
  for (let a = 0; a < n; a += 4) {
    const p0 = s[a].position;
    const p1 = s[(a + 4) % n].position;
    for (let b = a + 80; b < n; b += 4) {
      if (n - (b - a) < 80) continue;
      const q0 = s[b].position;
      const q1 = s[(b + 4) % n].position;
      if (segmentsIntersectXZ(p0.x, p0.z, p1.x, p1.z, q0.x, q0.z, q1.x, q1.z)) {
        const yA = (p0.y + p1.y) * 0.5;
        const yB = (q0.y + q1.y) * 0.5;
        crossings.push({
          tA: round(a / n, 3),
          tB: round(b / n, 3),
          yA: round(yA, 2),
          yB: round(yB, 2),
          clearanceM: round(Math.abs(yA - yB), 2),
        });
      }
    }
  }

  // TrackMeshBuilder bridgeMask heuristic (68m XZ, >6.0m vertical)
  let bridgeMaskSamples = 0;
  for (let i = 0; i < n; i++) {
    const sp = s[i].position;
    let minOtherY = Infinity;
    for (let j = 0; j < n; j += 2) {
      const diff = Math.min(Math.abs(j - i), n - Math.abs(j - i));
      if (diff < 16) continue;
      const op = s[j].position;
      const dx = op.x - sp.x;
      const dz = op.z - sp.z;
      if (Math.abs(dx) <= 68 && Math.abs(dz) <= 68 && dx * dx + dz * dz < 68 * 68 && op.y < minOtherY) {
        minOtherY = op.y;
      }
    }
    if (sp.y - minOtherY > 6.0) bridgeMaskSamples++;
  }

  // Closest non-adjacent pass (checks carriageway overlap risk)
  let minNonAdjDistM = Infinity;
  let closePass: ClosePassCheck | null = null;
  for (let i = 0; i < n; i += 2) {
    for (let j = i + 40; j < n; j += 2) {
      if (n - (j - i) < 40) continue;
      const dx = s[i].position.x - s[j].position.x;
      const dz = s[i].position.z - s[j].position.z;
      const dist = Math.hypot(dx, dz);
      if (dist < minNonAdjDistM) {
        minNonAdjDistM = dist;
        const wA = ds[i].halfWidthLeftM + ds[i].halfWidthRightM;
        const wB = ds[j].halfWidthLeftM + ds[j].halfWidthRightM;
        const dy = Math.abs(s[i].position.y - s[j].position.y);
        closePass = {
          tA: round(i / n, 3),
          tB: round(j / n, 3),
          distM: round(dist, 1),
          dyM: round(dy, 1),
          sumWidthM: round((wA + wB) * 0.5, 1),
          overlaps: dy < 4.5 && dist < (wA + wB) * 0.5,
        };
      }
    }
  }

  // Tunnel check (only T9_TUNNEL creates enclosed geometry in trackMeshBuilder.ts)
  const tunnelCorner = d.corners.find((cn) => cn.id === 'T9_TUNNEL');
  const tunnelGeom = tunnelCorner
    ? {
        present: true,
        cornerId: tunnelCorner.id,
        startT: tunnelCorner.startT,
        endT: tunnelCorner.endT,
        lengthM: round((tunnelCorner.endT - tunnelCorner.startT) * td.totalLength, 1),
        yStartM: round(s[Math.floor(tunnelCorner.startT * n)].position.y, 1),
        yEndM: round(s[Math.floor(tunnelCorner.endT * n)].position.y, 1),
      }
    : { present: false, cornerId: null, startT: null, endT: null, lengthM: 0, yStartM: null, yEndM: null };

  const rawScaleFactor = (c.lengthKm * 1000) / rawPerimM;
  const seamGapM = s[0].position.distanceTo(s[n - 1].position);
  const sfBearingDeg = round(bearingDeg(s[0].tangent.x, s[0].tangent.z), 1);

  // Severity classification for this circuit
  const defects: string[] = [];
  if (rawScaleFactor < 0.85 || rawScaleFactor > 1.15) defects.push('P0_WRONG_SPLINE_SCALE');
  if (closePass?.overlaps) defects.push('P0_CARRIAGEWAY_OVERLAP');
  if (elevScaleApplied < 0.5) defects.push('P0_ELEVATION_SQUASHED');
  if (rawDeltaE === 0 && (ref.officialElevDeltaM ?? 0) > 5) defects.push('P0_FLAT_ELEVATION');
  if (derivedCurbInverted) defects.push('P1_DERIVED_CURVATURE_SIGN_INVERTED');
  if (wasReversedByWorker) defects.push('P1_RAW_WINDING_REVERSED');
  if (bridgeMaskSamples > 0 && !ref.expectsOverpass) defects.push('P1_FALSE_BRIDGE_MASK');
  if (ref.expectsOverpass && crossings.length > 0 && crossings[0].clearanceM > 14) defects.push('P1_OVERPASS_CLEARANCE_EXAGGERATED');
  if (ref.expectsTunnel && !tunnelGeom.present) defects.push('P1_MISSING_TUNNEL_GEOM');
  if (ref.expectsTunnel && tunnelGeom.present && tunnelGeom.lengthM < 260) defects.push('P2_TUNNEL_SHORT_BOX');
  if (validation.maxGradePct > 22) defects.push('P1_EXCESSIVE_GRADE');
  if (validation.issues.some((it) => it.code === 'TIGHT_RADIUS')) defects.push('P2_TIGHT_RADIUS');
  if (validation.issues.some((it) => it.code === 'SPAWN_BLOCKED')) defects.push('P2_SPAWN_BLOCKED');
  if (authoredCornerChecks.some((cc) => cc.status !== 'MATCH')) defects.push('P2_AUTHORED_CORNER_DRIFT');
  if (centroidOffsetM > 250) defects.push('P2_CENTROID_OFFSET_HIGH');
  if (Math.abs(c.lengthKm - ref.officialLengthKm) > 0.005) defects.push('P2_META_LENGTH_DRIFT');
  if (ref.realBankingNote.includes('CRITICAL')) defects.push('P1_REAL_BANKING_MISSING');
  if (rawPerimM / coords.length > 50) defects.push('P2_SPARSE_SPLINE');
  if (d.isFallbackPit) defects.push('P2_FALLBACK_PIT_LANE');

  const severity: 'P0' | 'P1' | 'P2' | 'P3' = defects.some((x) => x.startsWith('P0_'))
    ? 'P0'
    : defects.some((x) => x.startsWith('P1_'))
      ? 'P1'
      : defects.some((x) => x.startsWith('P2_'))
        ? 'P2'
        : 'P3';

  return {
    id: c.id,
    name: c.name,
    country: c.country,
    city: c.city,
    severity,
    defects,
    versionValidation: {
      selectedVersion: ref.selectedVersion,
      metaLengthKm: c.lengthKm,
      officialLengthKm: ref.officialLengthKm,
      metaVsOfficialDeltaM: round((c.lengthKm - ref.officialLengthKm) * 1000, 1),
      metaDirection: c.direction,
      flagshipCoordsMatchRaw,
    },
    spatialAlignment: {
      centerLonLat: c.centerLonLat,
      meanLonLat: [round(meanLon, 5), round(meanLat, 5)],
      centroidOffsetM: round(centroidOffsetM, 1),
      cosLat: round(cosLat, 6),
      scaleFactor: round(rawScaleFactor, 4),
      rawMinElevM: round(rawMinE, 1),
      elevScaleApplied: round(elevScaleApplied, 4),
      sfBearingDeg,
      spanXM: round(td.bounds.maxX - td.bounds.minX, 1),
      spanZM: round(td.bounds.maxZ - td.bounds.minZ, 1),
    },
    inspection13: {
      centreline: {
        rawPoints: coords.length,
        avgPointSpacingM: round(rawPerimM / coords.length, 1),
        rawPerimeterKm: round(rawPerimM / 1000, 3),
        runtimeLengthKm: round(td.totalLength / 1000, 3),
        scaleFactor: round(rawScaleFactor, 4),
        seamGapM: round(seamGapM, 2),
        silhouetteNote: ref.silhouetteNote,
      },
      roadWidth: {
        venueArchetype: d.venueType,
        minWidthM: round(minW, 2),
        maxWidthM: round(maxW, 2),
        avgWidthM: round(sumW / ds.length, 2),
        minLegalCorridorM: round(minLegalWidthM, 2),
      },
      cornerRadii: {
        minRadiusM: validation.minRadiusM,
        detectedOrAuthoredCorners: d.corners.length,
        officialCorners: ref.officialCorners,
        tightRadiusWarning: validation.issues.some((it) => it.code === 'TIGHT_RADIUS'),
      },
      cornerDirection: {
        rawWindingIsCW: rawIsCW,
        metaDirectionIsCW: metaIsCW,
        wasReversedByWorker,
        derivedCurbSignInverted: derivedCurbInverted,
        authoredMatches: authoredCornerChecks.filter((cc) => cc.status === 'MATCH').length,
        authoredTotal: authoredCornerChecks.length,
        authoredIssues: authoredCornerChecks.filter((cc) => cc.status !== 'MATCH'),
      },
      elevation: {
        rawMinM: round(rawMinE, 1),
        rawMaxM: round(rawMaxE, 1),
        rawDeltaM: round(rawDeltaE, 1),
        metaDeltaM: c.elevationDeltaM,
        officialDeltaM: ref.officialElevDeltaM,
        elevScaleApplied: round(elevScaleApplied, 4),
        runtimeMinM: round(td.minElevationM, 1),
        runtimeMaxM: round(td.maxElevationM, 1),
        runtimeDeltaM: round(td.maxElevationM - td.minElevationM, 1),
        maxGradePct: validation.maxGradePct,
        maxGradeAtT: round(maxGradeIdx / n, 3),
      },
      banking: {
        maxSampleRightYBankDeg: round(maxSampleBankDeg, 2),
        maxDesignCamberDeg: round(maxDesignCamberDeg, 2),
        sampleVsDesignMismatch: Math.abs(maxSampleBankDeg - maxDesignCamberDeg) > 1.0,
        realBankingNote: ref.realBankingNote,
      },
      roadEdge: {
        designSource: d.source,
        usesSharedRibbonBuilder: true,
        invertedCurbRunoffSides: derivedCurbInverted,
      },
      kerbGeometry: {
        curbTypes: Array.from(curbTypes).sort(),
        invertedLeftRight: derivedCurbInverted,
      },
      runoffAreas: {
        runoffTypes: Array.from(runoffTypes).sort(),
        barrierTypes: Array.from(barrierTypes).sort(),
        minRunoffM: round(minRunoffM, 2),
        maxRunoffM: round(maxRunoffM, 2),
        minBarrierClearM: round(minBarrierClearM, 2),
        invertedGravelSide: derivedCurbInverted,
      },
      pitLanes: {
        isFallbackPit: d.isFallbackPit,
        pitSide: d.pitSide === 1 ? 'right' : 'left',
        nodeCount: d.pitPath.length,
        entryS: round(pitLaneRange.entryS, 1),
        boxS: round(pitLaneRange.boxS, 1),
        exitS: round(pitLaneRange.exitS, 1),
        speedLimitKmh: pitLaneRange.speedLimitKmh,
      },
      overpasses: {
        expectsOverpass: ref.expectsOverpass,
        xzCrossings: crossings,
        bridgeMaskTriggeredSamples: bridgeMaskSamples,
        bridgeMaskFalsePositive: bridgeMaskSamples > 0 && !ref.expectsOverpass,
        closestNonAdjacentPass: closePass,
      },
      tunnels: {
        expectsTunnel: ref.expectsTunnel,
        ...tunnelGeom,
      },
      tracksideStructures: {
        ...cov,
        criticScore: d.criticReport?.score ?? 0,
        validationValid: validation.valid,
        validationIssues: validation.issues.map((it) => it.code),
      },
    },
  };
}

async function main() {
  const targets = CIRCUITS.filter(
    (c) => !c.isCustom && fs.existsSync(path.join('public/tracks', `${c.id}.json`))
  );
  if (targets.length !== 32) {
    throw new Error(`Expected exactly 32 real circuits, found ${targets.length}`);
  }

  const circuits = [];
  for (const c of targets) {
    circuits.push(await auditCircuit(c));
  }

  const summary = {
    totalCircuits: circuits.length,
    customCircuitsExcluded: CIRCUITS.filter((c) => c.isCustom).map((c) => c.id),
    severityCounts: {
      P0: circuits.filter((c) => c.severity === 'P0').length,
      P1: circuits.filter((c) => c.severity === 'P1').length,
      P2: circuits.filter((c) => c.severity === 'P2').length,
      P3: circuits.filter((c) => c.severity === 'P3').length,
    },
    systemicFindings: {
      derivedCurvatureSignInvertedCount: circuits.filter((c) => c.inspection13.cornerDirection.derivedCurbSignInverted).length,
      rawWindingReversedIds: circuits.filter((c) => c.inspection13.cornerDirection.wasReversedByWorker).map((c) => c.id),
      elevSquashedIds: circuits.filter((c) => c.inspection13.elevation.elevScaleApplied < 1).map((c) => c.id),
      bridgeMaskTriggeredIds: circuits.filter((c) => c.inspection13.overpasses.bridgeMaskTriggeredSamples > 0).map((c) => `${c.id}:${c.inspection13.overpasses.bridgeMaskTriggeredSamples}`),
      bridgeMaskFalsePositiveCount: circuits.filter((c) => c.inspection13.overpasses.bridgeMaskFalsePositive).length,
      overlappingCarriagewayIds: circuits.filter((c) => c.inspection13.overpasses.closestNonAdjacentPass?.overlaps).map((c) => c.id),
      tunnelGeomPresentIds: circuits.filter((c) => c.inspection13.tunnels.present).map((c) => c.id),
      missingExpectedTunnelIds: circuits.filter((c) => c.inspection13.tunnels.expectsTunnel && !c.inspection13.tunnels.present).map((c) => c.id),
      wrongSplineScaleIds: circuits.filter((c) => c.defects.includes('P0_WRONG_SPLINE_SCALE')).map((c) => c.id),
      fallbackPitCount: circuits.filter((c) => c.inspection13.pitLanes.isFallbackPit).length,
      authoredBlueprintCount: circuits.filter((c) => c.inspection13.tracksideStructures.hasAuthoredBlueprint).length,
      landformProfileCount: circuits.filter((c) => c.inspection13.tracksideStructures.hasLandformProfile).length,
      landmarkBranchCount: circuits.filter((c) => c.inspection13.tracksideStructures.hasLandmarkBranch).length,
      flagshipGlbCount: circuits.filter((c) => c.inspection13.tracksideStructures.hasFlagshipGlb).length,
      avgCentroidOffsetM: round(circuits.reduce((a, c) => a + c.spatialAlignment.centroidOffsetM, 0) / circuits.length, 1),
      maxCentroidOffsetM: Math.max(...circuits.map((c) => c.spatialAlignment.centroidOffsetM)),
      avgCriticScore: round(circuits.reduce((a, c) => a + c.inspection13.tracksideStructures.criticScore, 0) / circuits.length, 1),
      authoredCornerDriftIds: circuits.filter((c) => c.defects.includes('P2_AUTHORED_CORNER_DRIFT')).map((c) => c.id),
      deadLegacyIdsInTrackDesign: ['bh-2004', 'qa-2021'],
      bankingMismatchCount: circuits.filter((c) => c.inspection13.banking.sampleVsDesignMismatch).length,
    },
    coordinateTransformSpec: {
      forward: {
        x: '(lon - meanLon) * 111320 * Math.cos(meanLat * PI / 180) * scaleFactor',
        y: '(elev - minRawElev) * elevScaleApplied + 0.08',
        z: '-(lat - meanLat) * 110540 * scaleFactor',
        note: 'Right-handed Y-up: +x = East, +y = Up, -z = North (+z = South). If raw winding disagrees with CircuitMeta.direction, TrackWorker reverses coordinates [1..n-1] around index 0 before spline fitting.',
      },
      inverse: {
        lon: 'meanLon + x / (111320 * Math.cos(meanLat * PI / 180) * scaleFactor)',
        lat: 'meanLat - z / (110540 * scaleFactor)',
        elev: 'minRawElev + (y - 0.08) / elevScaleApplied',
      },
    },
  };

  const payload = {
    schemaVersion: 1,
    section: 'Section 5 — Existing Geometry Audit of All 32 Circuits',
    generatedBy: 'scripts/audit-circuit-geometry.ts',
    summary,
    circuits,
  };

  fs.mkdirSync(path.dirname(OUTPUT_JSON), { recursive: true });
  fs.writeFileSync(OUTPUT_JSON, JSON.stringify(payload, null, 2) + '\n', 'utf8');
  console.log(`Wrote ${OUTPUT_JSON} (${circuits.length} circuits)`);
  console.log(JSON.stringify(summary.severityCounts));
  console.log('Systemic:', JSON.stringify(summary.systemicFindings, null, 2));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
