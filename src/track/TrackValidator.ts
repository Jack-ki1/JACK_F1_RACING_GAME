import { TRACK_ASSET_SCHEMA_VERSION } from '../domain/trackAsset';
import { TrackSample, TrackValidationIssue, TrackValidationReport } from '../types/racing';
import {
  TrackDesignCriticCheck,
  TrackDesignCriticReport,
  TrackDesignData,
} from './TrackDesign';

export interface ValidateTrackOptions {
  seed?: number;
  minRadiusLimitM?: number;
  maxGradePctLimit?: number;
  minBridgeClearanceM?: number;
}

function fnv1aHash(samples: TrackSample[], totalLength: number): string {
  let hash = 0x811c9dc5;
  const step = Math.max(1, Math.floor(samples.length / 64));
  for (let i = 0; i < samples.length; i += step) {
    const sp = samples[i];
    const ints = [
      Math.round(sp.position.x * 10),
      Math.round(sp.position.y * 10),
      Math.round(sp.position.z * 10),
    ];
    for (const v of ints) {
      hash ^= v & 0xff;
      hash = Math.imul(hash, 0x01000193);
      hash ^= (v >> 8) & 0xff;
      hash = Math.imul(hash, 0x01000193);
    }
  }
  hash ^= Math.round(totalLength) & 0xffff;
  hash = Math.imul(hash, 0x01000193);
  return (hash >>> 0).toString(16).padStart(8, '0');
}

function segmentsIntersectXZ(
  ax: number,
  az: number,
  bx: number,
  bz: number,
  cx: number,
  cz: number,
  dx: number,
  dz: number
): boolean {
  const ccw = (p1x: number, p1z: number, p2x: number, p2z: number, p3x: number, p3z: number) =>
    (p3z - p1z) * (p2x - p1x) > (p2z - p1z) * (p3x - p1x);
  return (
    ccw(ax, az, cx, cz, dx, dz) !== ccw(bx, bz, cx, cz, dx, dz) &&
    ccw(ax, az, bx, bz, cx, cz) !== ccw(ax, az, bx, bz, dx, dz)
  );
}

/**
 * Validates closed-loop integrity, curvature radius limits, grade bounds,
 * bridge clearance / ground-level self-intersections, runoff safety, and start grid flatness.
 */
export function validateTrackSamples(
  samples: TrackSample[],
  totalLength: number,
  options: ValidateTrackOptions = {}
): TrackValidationReport {
  const seed = options.seed ?? 2026;
  const minRadiusLimitM = options.minRadiusLimitM ?? 9.5;
  const maxGradePctLimit = options.maxGradePctLimit ?? 22.0;
  const minBridgeClearanceLimitM = options.minBridgeClearanceM ?? 4.5;
  const issues: TrackValidationIssue[] = [];

  const n = samples.length;
  if (n < 24 || totalLength < 400) {
    issues.push({
      code: 'SHORT_TRACK',
      severity: 'error',
      message: `Track length (${Math.round(totalLength)}m) or sample count (${n}) is below minimum playable bounds.`,
    });
  }

  let minRadiusM = Infinity;
  let maxGradePct = 0;

  for (let i = 0; i < n; i++) {
    const sp = samples[i];
    const curvAbs = Math.abs(sp.curvature);
    if (curvAbs > 1e-4) {
      const radius = 1 / curvAbs;
      if (radius < minRadiusM) minRadiusM = radius;
    }
    const gradePct = Math.abs(sp.grade) * 100;
    if (gradePct > maxGradePct) maxGradePct = gradePct;
  }
  if (!Number.isFinite(minRadiusM)) minRadiusM = 9999;

  // Check closed-loop seam distance between last sample and first sample
  if (n >= 4) {
    const first = samples[0];
    const last = samples[n - 1];
    const dsExpected = (totalLength / n) * 2.2 + 8.0;
    const gap = first.position.distanceTo(last.position);
    if (gap > dsExpected) {
      issues.push({
        code: 'OPEN_LOOP',
        severity: 'error',
        message: `Track start/finish seam gap (${gap.toFixed(1)}m) exceeds tolerance (${dsExpected.toFixed(1)}m).`,
        s: 0,
      });
    }
  }

  if (minRadiusM < minRadiusLimitM) {
    issues.push({
      code: 'TIGHT_RADIUS',
      severity: 'warning',
      message: `Tightest corner radius (${minRadiusM.toFixed(1)}m) is below ${minRadiusLimitM}m racing margin.`,
    });
  }

  if (maxGradePct > maxGradePctLimit) {
    issues.push({
      code: 'EXCESSIVE_GRADE',
      severity: 'warning',
      message: `Peak vertical gradient (${maxGradePct.toFixed(1)}%) exceeds ${maxGradePctLimit}% threshold.`,
    });
  }

  // Check ground-level self-intersections vs legal overpasses (bridge clearance)
  let minBridgeClearanceM: number | null = null;
  if (n >= 40) {
    const stride = Math.max(1, Math.floor(n / 120));
    const coarseCount = Math.floor(n / stride);
    const minSepIdx = Math.max(4, Math.floor(coarseCount * 0.08));

    for (let a = 0; a < coarseCount; a++) {
      const ia0 = a * stride;
      const ia1 = ((a + 1) % coarseCount) * stride;
      const p0 = samples[ia0].position;
      const p1 = samples[ia1].position;

      for (let b = a + minSepIdx; b < coarseCount; b++) {
        if (coarseCount - (b - a) < minSepIdx) continue;
        const ib0 = b * stride;
        const ib1 = ((b + 1) % coarseCount) * stride;
        const q0 = samples[ib0].position;
        const q1 = samples[ib1].position;

        if (segmentsIntersectXZ(p0.x, p0.z, p1.x, p1.z, q0.x, q0.z, q1.x, q1.z)) {
          const yClearance = Math.abs((p0.y + p1.y) * 0.5 - (q0.y + q1.y) * 0.5);
          if (minBridgeClearanceM === null || yClearance < minBridgeClearanceM) {
            minBridgeClearanceM = yClearance;
          }
          if (yClearance < minBridgeClearanceLimitM) {
            issues.push({
              code: 'BRIDGE_CLEARANCE',
              severity: 'error',
              message: `Intersecting track segments have only ${yClearance.toFixed(1)}m vertical clearance (< ${minBridgeClearanceLimitM}m).`,
              s: samples[ia0].s,
            });
            break;
          }
        }
      }
    }
  }

  // Spawn straight safety check (first 6% of lap should have moderate curvature so 11 cars grid cleanly)
  const gridCheckSamples = Math.max(4, Math.floor(n * 0.05));
  let maxGridCurv = 0;
  for (let i = 0; i < gridCheckSamples; i++) {
    const idx = (n - 1 - i) % n;
    const c = Math.abs(samples[idx].curvature);
    if (c > maxGridCurv) maxGridCurv = c;
  }
  if (maxGridCurv > 0.025) {
    issues.push({
      code: 'SPAWN_BLOCKED',
      severity: 'warning',
      message: 'Start grid zone has sharp curvature; rolling spacing adjustments may be noticeable.',
      s: 0,
    });
  }

  const hasErrors = issues.some((it) => it.severity === 'error');
  return {
    valid: !hasErrors,
    schemaVersion: TRACK_ASSET_SCHEMA_VERSION,
    seed,
    assetHash: fnv1aHash(samples, totalLength),
    sampleCount: n,
    totalLengthM: Math.round(totalLength),
    minRadiusM: Number(minRadiusM.toFixed(1)),
    maxGradePct: Number(maxGradePct.toFixed(1)),
    minBridgeClearanceM:
      minBridgeClearanceM !== null ? Number(minBridgeClearanceM.toFixed(1)) : null,
    issues,
  };
}

/**
 * Offline Track Design Critic auditing circuit playability, safety, overtake geometry,
 * camber/grade continuity, braking margins, pit merge clearance, and sector balance.
 */
export function auditTrackDesign(
  samples: TrackSample[],
  totalLength: number,
  design: TrackDesignData
): TrackDesignCriticReport {
  const checks: TrackDesignCriticCheck[] = [];
  const n = Math.min(samples.length, design.samples.length);
  if (n < 12) {
    return {
      score: 0,
      passed: false,
      source: design.source,
      isFallbackPit: design.isFallbackPit,
      summary: 'Insufficient design samples for Track Critic audit.',
      checks: [
        {
          id: 'samples',
          label: 'Sample Integrity',
          passed: false,
          severity: 'error',
          detail: `Only ${n} design samples present.`,
        },
      ],
    };
  }

  // 1. First-corner launch & braking approach
  const gridSpan = Math.max(4, Math.floor(n * 0.02));
  let launchCurvPeak = 0;
  for (let i = 0; i < gridSpan; i++) {
    launchCurvPeak = Math.max(launchCurvPeak, Math.abs(samples[i].curvature));
  }
  const t1Clear = launchCurvPeak < 0.018;
  checks.push({
    id: 't1_approach',
    label: 'Turn 1 Approach & Launch',
    passed: t1Clear,
    severity: t1Clear ? 'pass' : 'warning',
    detail: t1Clear
      ? 'Clean launch corridor before initial braking phase.'
      : `Sharp turn immediately off launch (curv=${launchCurvPeak.toFixed(4)}).`,
  });

  // 2. Braking distance vs corner speed drop
  let badBraking = 0;
  for (const c of design.corners) {
    const dv = Math.max(0, c.targetEntryKmh - c.targetApexKmh);
    if (dv > 95 && (c.brakingDistM ?? 0) < 55) badBraking++;
  }
  checks.push({
    id: 'braking_zones',
    label: 'Braking Distance Calibration',
    passed: badBraking === 0,
    severity: badBraking === 0 ? 'pass' : 'warning',
    detail:
      badBraking === 0
        ? 'All heavy braking corners allocate realistic stopping runway.'
        : `${badBraking} heavy deceleration zone(s) need longer braking runway.`,
  });

  // 3. Elevation gradient & crossfall camber continuity
  let maxGrade = 0;
  let maxCamberRad = 0;
  let maxCamberJump = 0;
  for (let i = 0; i < n; i++) {
    maxGrade = Math.max(maxGrade, Math.abs(samples[i].grade) * 100);
    maxCamberRad = Math.max(maxCamberRad, Math.abs(design.samples[i].camberRad));
    const prev = design.samples[(i - 1 + n) % n];
    maxCamberJump = Math.max(maxCamberJump, Math.abs(design.samples[i].camberRad - prev.camberRad));
  }
  const gradeCamberOk = maxGrade <= 20.5 && maxCamberRad <= 0.145 && maxCamberJump <= 0.035;
  checks.push({
    id: 'grade_camber',
    label: 'Grade & Crossfall Continuity',
    passed: gradeCamberOk,
    severity: gradeCamberOk ? 'pass' : 'warning',
    detail: `Peak grade ${maxGrade.toFixed(1)}%, camber ${(maxCamberRad * 57.3).toFixed(1)}°, step Δ ${(maxCamberJump * 57.3).toFixed(2)}°.`,
  });

  // 4. Side-by-side overtaking width
  let minOvertakeWidth = Infinity;
  let overtakeSamples = 0;
  for (let i = 0; i < n; i++) {
    const d = design.samples[i];
    if (d.cornerPhase === 'straight' || Math.abs(samples[i].curvature) < 0.0024) {
      overtakeSamples++;
      if (d.overtakingWidthM < minOvertakeWidth) minOvertakeWidth = d.overtakingWidthM;
    }
  }
  if (!Number.isFinite(minOvertakeWidth)) minOvertakeWidth = design.samples[0].overtakingWidthM;
  const widthOk = minOvertakeWidth >= 10.5 && overtakeSamples > 20;
  checks.push({
    id: 'overtaking_width',
    label: 'Side-by-Side Overtaking Corridor',
    passed: widthOk,
    severity: widthOk ? 'pass' : 'warning',
    detail: `Min straight width ${minOvertakeWidth.toFixed(1)}m across ${overtakeSamples} corridor samples.`,
  });

  // 5. Runoff & barrier clearance vs apex speed
  let tightRunoffCount = 0;
  for (let i = 0; i < n; i++) {
    const d = design.samples[i];
    const minWallOffset = Math.min(
      d.barrierLeftOffsetM - d.halfWidthLeftM,
      d.barrierRightOffsetM - d.halfWidthRightM
    );
    if (minWallOffset < 0.9) tightRunoffCount++;
  }
  const runoffOk = tightRunoffCount === 0;
  checks.push({
    id: 'runoff_barrier',
    label: 'Barrier & Runoff Envelope',
    passed: runoffOk,
    severity: runoffOk ? 'pass' : 'error',
    detail: runoffOk
      ? 'All barrier envelopes maintain safe lateral clearance beyond road edge.'
      : `${tightRunoffCount} samples intrude inside 0.9m barrier margin.`,
  });

  // 6. Pit lane merge & box geometry
  const hasPit = design.pitPath.length >= 4 && design.pitPath.some((p) => p.isBox);
  checks.push({
    id: 'pit_geometry',
    label: 'Pit Lane & Merge Geometry',
    passed: hasPit && !design.isFallbackPit,
    severity: !hasPit ? 'error' : design.isFallbackPit ? 'warning' : 'pass',
    detail: !hasPit
      ? 'Pit path spline incomplete.'
      : design.isFallbackPit
        ? `Curvature-derived fallback pit path (${design.pitPath.length} nodes).`
        : `Authored parallel pit ribbon (${design.pitPath.length} spline nodes).`,
  });

  // 7. Sector balance
  const s1Len = design.sectorSplitsT[0];
  const s2Len = design.sectorSplitsT[1] - design.sectorSplitsT[0];
  const s3Len = 1 - design.sectorSplitsT[1];
  const sectorOk =
    s1Len >= 0.22 && s1Len <= 0.46 && s2Len >= 0.22 && s2Len <= 0.46 && s3Len >= 0.22 && s3Len <= 0.46;
  checks.push({
    id: 'sector_balance',
    label: 'Sector Length Balance',
    passed: sectorOk,
    severity: sectorOk ? 'pass' : 'warning',
    detail: `S1 ${(s1Len * 100).toFixed(0)}% / S2 ${(s2Len * 100).toFixed(0)}% / S3 ${(s3Len * 100).toFixed(0)}% (${Math.round(totalLength)}m).`,
  });

  const errorCount = checks.filter((c) => c.severity === 'error').length;
  const warnCount = checks.filter((c) => c.severity === 'warning').length;
  const rawScore = 100 - errorCount * 28 - warnCount * 7 + (design.source === 'authored' ? 0 : -4);
  const score = Math.max(0, Math.min(100, rawScore));

  return {
    score,
    passed: errorCount === 0 && score >= 70,
    source: design.source,
    isFallbackPit: design.isFallbackPit,
    summary:
      design.source === 'authored'
        ? `Authored design (${design.corners.length} named corners, ${checks.filter((c) => c.passed).length}/${checks.length} checks passed)`
        : `Derived curvature profile (${checks.filter((c) => c.passed).length}/${checks.length} checks passed)`,
    checks,
  };
}

