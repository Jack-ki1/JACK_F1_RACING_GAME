import React from 'react';
import { RefreshCw } from 'lucide-react';

interface AppShellProps {
  reducedMotion?: boolean;
  highContrastHud?: boolean;
  contextLost: boolean;
  onRetryContext: () => void;
  children: React.ReactNode;
}

export const AppShell: React.FC<AppShellProps> = ({
  reducedMotion = false,
  highContrastHud = false,
  contextLost,
  onRetryContext,
  children,
}) => {
  const rootClasses = [
    'relative w-screen h-dvh overflow-hidden bg-[#c8d6e2]',
    reducedMotion ? 'reduced-motion' : '',
    highContrastHud ? 'high-contrast-hud' : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <main className={rootClasses}>
      {children}

      {contextLost && (
        <div
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="webgl-context-lost-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#d8dde1]/95 text-[#1a1d20] p-6"
        >
          <div className="max-w-md text-center gorace-glass rounded-[22px] p-6 shadow-2xl">
            <h2 id="webgl-context-lost-title" className="text-2xl font-light">
              WebGL Graphics Context Paused
            </h2>
            <p className="mt-2 text-sm text-[#4c5258]">
              The browser suspended the 3D WebGL context. Retry context recovery or reload the session.
            </p>
            <button
              type="button"
              onClick={onRetryContext}
              className="mt-5 px-5 min-h-[44px] rounded-full bg-[#1a1d20] hover:bg-[#2c3136] text-white text-[13px] font-semibold inline-flex items-center gap-2 cursor-pointer"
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
