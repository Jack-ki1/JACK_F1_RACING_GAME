import React from 'react';
import { RefreshCw, RotateCw, Smartphone, WifiOff } from 'lucide-react';

interface AppShellProps {
  reducedMotion?: boolean;
  highContrastHud?: boolean;
  isPortrait?: boolean;
  isOnline?: boolean;
  swUpdateReady?: boolean;
  onApplySwUpdate?: () => void;
  contextLost: boolean;
  onRetryContext: () => void;
  children: React.ReactNode;
}

export const AppShell: React.FC<AppShellProps> = ({
  reducedMotion = false,
  highContrastHud = false,
  isPortrait = false,
  isOnline = true,
  swUpdateReady = false,
  onApplySwUpdate,
  contextLost,
  onRetryContext,
  children,
}) => {
  const rootClasses = [
    'relative w-screen h-dvh overflow-hidden bg-[#0b0e14]',
    reducedMotion ? 'reduced-motion' : '',
    highContrastHud ? 'high-contrast-hud' : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <main className={rootClasses}>
      {children}

      {(!isOnline || swUpdateReady) && (
        <div className="fixed bottom-3 left-3 z-30 flex items-center gap-2 pointer-events-auto">
          {!isOnline && (
            <div className="px-3 py-1.5 rounded-lg gorace-glass-lite text-[#0f172a] text-[11px] font-semibold inline-flex items-center gap-1.5 shadow-lg">
              <WifiOff className="w-3.5 h-3.5 text-amber-600" />
              <span>Offline Mode</span>
            </div>
          )}
          {swUpdateReady && onApplySwUpdate && (
            <button
              type="button"
              onClick={onApplySwUpdate}
              className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-semibold inline-flex items-center gap-1.5 shadow-lg cursor-pointer"
            >
              <RefreshCw className="w-3 h-3" />
              <span>Update Available</span>
            </button>
          )}
        </div>
      )}

      {isPortrait && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="landscape-required-title"
          className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-200/92 backdrop-blur-md text-[#0f172a] p-6 pointer-events-auto select-none"
        >
          <div className="max-w-sm w-full rounded-[24px] gorace-glass p-7 text-center shadow-2xl">
            <div className="mx-auto mb-5 w-16 h-16 rounded-2xl bg-slate-900/[0.08] border border-slate-900/12 flex items-center justify-center relative">
              <Smartphone className="w-7 h-7 text-[#0284c7] -rotate-90" />
              <RotateCw className="w-4 h-4 text-amber-600 absolute -top-1.5 -right-1.5" />
            </div>
            <h2
              id="landscape-required-title"
              className="text-[20px] font-semibold tracking-tight text-[#0f172a]"
            >
              Rotate Device to Landscape
            </h2>
            <p className="mt-2.5 text-[13.5px] leading-relaxed text-[#475569]">
              This motorsport simulator runs exclusively in landscape orientation across phones,
              tablets, and desktop windows. Turn your screen horizontally to continue.
            </p>
          </div>
        </div>
      )}

      {contextLost && (
        <div
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="webgl-context-lost-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/35 backdrop-blur-sm text-[#0f172a] p-6"
        >
          <div className="max-w-md text-center gorace-glass rounded-2xl p-6 shadow-2xl">
            <h2 id="webgl-context-lost-title" className="text-2xl font-display font-semibold text-[#0f172a]">
              WebGL Graphics Context Paused
            </h2>
            <p className="mt-2 text-sm text-[#475569]">
              The browser suspended the 3D WebGL context. Retry context recovery or reload the session.
            </p>
            <button
              type="button"
              onClick={onRetryContext}
              className="mt-5 px-5 min-h-[44px] rounded-xl bg-[#e10600] hover:bg-[#ff1e17] text-white text-[13px] font-semibold inline-flex items-center gap-2 cursor-pointer"
            >
              <RefreshCw className="w-4 h-4" />
              <span>Retry Graphics Context</span>
            </button>
          </div>
        </div>
      )}
    </main>
  );
};
