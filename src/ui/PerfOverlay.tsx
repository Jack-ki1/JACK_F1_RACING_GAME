import React from 'react';
import { PerfOverlayStats } from '../types/racing';
import { useHudSelector } from './hudStore';

interface PerfOverlayProps {
  stats?: PerfOverlayStats | undefined;
}

export const PerfOverlay: React.FC<PerfOverlayProps> = ({ stats: propStats }) => {
  const storeStats = useHudSelector((t) => t.perfStats);
  const stats = propStats ?? storeStats;
  if (!stats) return null;

  return (
    <aside
      aria-label="Performance Telemetry Overlay"
      className="pointer-events-none fixed left-2 top-2 sm:left-3 sm:top-3 z-50 rounded-lg bg-black/80 text-white/95 border border-white/15 px-2.5 py-1.5 font-mono text-[10px] sm:text-[11px] leading-tight tabular-nums shadow-lg backdrop-blur-xs max-w-[calc(100vw-16px)]"
    >
      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5">
        <span className="font-semibold text-emerald-300">{stats.fps} fps</span>
        <span>
          {stats.avgFrameMs.toFixed(1)}ms (p95 {stats.p95FrameMs.toFixed(1)}ms)
        </span>
        <span>steps:{stats.simStepsPerFrame}</span>
        {stats.performanceMode && (
          <span className="text-amber-300 font-semibold">PERF-MODE</span>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-white/75 mt-0.5">
        <span>draws:{stats.drawCalls}</span>
        <span>tris:{stats.triangles.toLocaleString()}</span>
        <span>geo:{stats.geometries}</span>
        <span>tex:{stats.textures}</span>
      </div>
    </aside>
  );
};
