import React, { useRef } from 'react';
import { ChevronRight, Play } from 'lucide-react';
import { useDeviceProfile } from '../ui/useDeviceProfile';

interface HomePageProps {
  onQuickRace: () => void;
  onEnterPaddock: () => void;
  onOrbitDrag?: (deltaX: number) => void;
  quickRaceBusy?: boolean;
}

export const HomePage: React.FC<HomePageProps> = ({
  onQuickRace,
  onEnterPaddock,
  onOrbitDrag,
  quickRaceBusy = false,
}) => {
  const device = useDeviceProfile();
  const isCompactHeight = device.isCompactHeight;
  const isDesktopHero = device.viewportWidth >= 768 && !isCompactHeight;
  const dragXRef = useRef<number | null>(null);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('button')) return;
    dragXRef.current = e.clientX;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore if capture unsupported
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragXRef.current === null) return;
    const dx = e.clientX - dragXRef.current;
    dragXRef.current = e.clientX;
    onOrbitDrag?.(dx);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // ignore
    }
    dragXRef.current = null;
  };

  return (
    <div
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      onLostPointerCapture={() => {
        dragXRef.current = null;
      }}
      className={`fixed inset-0 z-20 select-none touch-pan-y cursor-grab active:cursor-grabbing ${
        isDesktopHero || isCompactHeight
          ? 'bg-gradient-to-r from-[#090d14]/92 via-[#090d14]/45 via-45% to-transparent'
          : 'bg-gradient-to-b from-[#090d14]/88 via-transparent via-45% to-[#090d14]/90'
      }`}
    >
      <div className="h-full max-w-[1440px] mx-auto px-[max(20px,env(safe-area-inset-left))] pr-[max(20px,env(safe-area-inset-right))] sm:px-10 md:px-14 pt-[max(20px,env(safe-area-inset-top))] pb-[max(20px,env(safe-area-inset-bottom))] flex flex-col justify-between">
        <div
          className={`${
            isCompactHeight
              ? 'max-w-[380px] my-auto'
              : isDesktopHero
                ? 'max-w-[440px] my-auto'
                : 'max-w-[420px]'
          } text-white`}
        >
          <h1
            className={`font-display font-semibold tracking-[-0.035em] leading-[0.95] text-white ${
              isCompactHeight ? 'text-[40px]' : 'text-[48px] sm:text-[66px]'
            }`}
          >
            jack race
          </h1>

          <p
            className={`text-[#cbd5e1] ${
              isCompactHeight
                ? 'mt-3 text-[13px] leading-[1.45]'
                : 'mt-4 text-[14.5px] sm:text-[16px] leading-[1.6]'
            }`}
          >
            25 Grand Prix circuits across dry, wet, and night sessions. Authentic 120 Hz physics
            across open-wheel and supercar chassis. Instant trackside racing from any screen.
          </p>

          {(isDesktopHero || isCompactHeight) && (
            <div className={`${isCompactHeight ? 'mt-5' : 'mt-7'} flex flex-wrap items-center gap-3`}>
              <button
                type="button"
                onClick={onEnterPaddock}
                className={`${
                  isCompactHeight
                    ? 'min-h-[44px] px-5 py-2 text-[13.5px]'
                    : 'min-h-[48px] px-6 py-3.5 text-[15px]'
                } bg-white text-[#0b0e14] hover:bg-[#e2e8f0] active:scale-[0.98] rounded-xl font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer shadow-lg`}
              >
                <span>Paddock</span>
                <ChevronRight className="w-4 h-4" />
              </button>

              <button
                type="button"
                disabled={quickRaceBusy}
                onClick={onQuickRace}
                className={`${
                  isCompactHeight
                    ? 'min-h-[44px] px-5 py-2 text-[13.5px]'
                    : 'min-h-[48px] px-7 py-3.5 text-[15px]'
                } bg-[#e11d48] hover:bg-[#be123c] active:scale-[0.98] disabled:bg-slate-600 text-white rounded-xl font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer shadow-xl`}
              >
                <Play className="w-4 h-4 fill-current" />
                <span>{quickRaceBusy ? 'Preparing Grid…' : 'Quick Race'}</span>
              </button>
            </div>
          )}
        </div>

        {!isDesktopHero && !isCompactHeight && (
          <div className="w-full max-w-[360px] mx-auto grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={onEnterPaddock}
              className="min-h-[48px] bg-white active:scale-[0.98] text-[#0b0e14] rounded-xl px-4 py-3 text-[14.5px] font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer shadow-lg"
            >
              <span>Paddock</span>
              <ChevronRight className="w-4 h-4" />
            </button>
            <button
              type="button"
              disabled={quickRaceBusy}
              onClick={onQuickRace}
              className="min-h-[48px] bg-[#e11d48] active:scale-[0.98] disabled:bg-slate-600 text-white rounded-xl px-4 py-3 text-[14.5px] font-semibold inline-flex items-center justify-center gap-2 cursor-pointer shadow-xl"
            >
              <Play className="w-4 h-4 fill-current" />
              <span>{quickRaceBusy ? 'Preparing…' : 'Quick Race'}</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
