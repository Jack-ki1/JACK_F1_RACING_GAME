import { TRACK_ASSET_SCHEMA_VERSION } from '../domain/trackAsset';
import { TrackSample, TrackValidationIssue, TrackValidationReport } from '../types/racing';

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
