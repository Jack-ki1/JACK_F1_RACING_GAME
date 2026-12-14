import React, { useRef } from 'react';
import { ChevronRight, Play, Sliders } from 'lucide-react';
import { useDeviceProfile } from '../ui/useDeviceProfile';

interface HomePageProps {
  onQuickRace: () => void;
  onEnterPaddock: () => void;
  onOpenControls: () => void;
  onOrbitDrag?: (deltaX: number) => void;
  quickRaceBusy?: boolean;
}

export const HomePage: React.FC<HomePageProps> = ({
  onQuickRace,
  onEnterPaddock,
  onOpenControls,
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
          ? 'bg-gradient-to-r from-[#d9e2ea]/90 via-[#d9e2ea]/30 via-45% to-transparent'
          : 'bg-gradient-to-b from-[#d8e1e8]/80 via-transparent via-45% to-[#cfd8e0]/84'
      }`}
    >
      <div
        className={`h-full max-w-[1380px] mx-auto px-[max(20px,env(safe-area-inset-left))] pr-[max(20px,env(safe-area-inset-right))] sm:px-10 md:px-14 pt-[max(16px,env(safe-area-inset-top))] pb-[max(16px,env(safe-area-inset-bottom))] flex flex-col ${
          isDesktopHero || isCompactHeight ? 'justify-center' : 'justify-between'
        }`}
      >
        {/* Top / Left Minimal Editorial Showcase */}
        <div
          className={`${
            isCompactHeight ? 'max-w-[330px]' : 'max-w-[400px] md:max-w-[430px]'
          } text-[#14171a]`}
        >
          <div className="text-[10.5px] sm:text-[11px] font-semibold tracking-[0.16em] uppercase text-[#4b5259]">
            Deterministic Circuit &amp; Supercar Motorsport
          </div>

          <h1
            className={`mt-1.5 font-light tracking-[-0.035em] leading-[0.95] text-[#121518] ${
              isCompactHeight
                ? 'text-[36px]'
                : 'text-[44px] sm:text-[62px]'
            }`}
          >
            jack race
          </h1>

          <p
            className={`text-[#2f353b] ${
              isCompactHeight
                ? 'mt-2 text-[12.5px] leading-[1.35]'
                : 'mt-3 md:mt-4 text-[14.5px] sm:text-[16px] leading-[1.5]'
            }`}
          >
            Jump straight into a 3-lap Monza sprint in under 30 seconds, or customize 25
            2025–26 Grand Prix circuits and setups for the JR-26 open-wheel car in the paddock.
          </p>

          {(isDesktopHero || isCompactHeight) && (
            <>
              {isDesktopHero && (
                <div className="mt-4 text-[12px] font-medium text-[#4b5259] tracking-[0.02em]">
                  25 Grand Prix Circuits (2025–26) · Open-Wheel 2026 (JR-26) · 120 Hz Shared Dynamics
                </div>
              )}

              <div
                className={`${
                  isCompactHeight ? 'mt-3.5' : 'mt-7'
                } flex flex-col items-start gap-2`}
              >
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={quickRaceBusy}
                    onClick={onQuickRace}
                    className={`${
                      isCompactHeight
                        ? 'min-h-[44px] px-5 py-2 text-[13.5px]'
                        : 'min-h-[48px] px-7 py-3.5 text-[15px]'
                    } bg-[#dc2626] hover:bg-[#b91c1c] active:scale-[0.98] disabled:bg-slate-400 text-white rounded-full font-semibold inline-flex items-center justify-center gap-2 transition-all cursor-pointer shadow-xl`}
                  >
                    <Play className="w-4 h-4 fill-current" />
                    <span>{quickRaceBusy ? 'Preparing Grid…' : 'Quick Race'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={onEnterPaddock}
                    className={`${
                      isCompactHeight
                        ? 'min-h-[44px] px-4 py-2 text-[13px]'
                        : 'min-h-[48px] px-6 py-3.5 text-[15px]'
                    } bg-[#16191d] hover:bg-[#2a2f36] active:scale-[0.98] text-white rounded-full font-medium inline-flex items-center justify-center gap-1.5 transition-all cursor-pointer shadow-lg`}
                  >
                    <span>{isCompactHeight ? 'Paddock' : 'Enter Paddock'}</span>
                    <ChevronRight className="w-4 h-4" />
                  </button>

                  <button
                    type="button"
                    onClick={onOpenControls}
                    className={`${
                      isCompactHeight
                        ? 'min-h-[44px] px-3.5 py-2 text-[13px]'
                        : 'min-h-[48px] px-5 py-3.5 text-[14px]'
                    } bg-white/88 hover:bg-white text-[#16191d] border border-black/15 rounded-full font-medium inline-flex items-center justify-center gap-1.5 transition-all cursor-pointer shadow-sm`}
                  >
                    <Sliders className="w-4 h-4" />
                    <span>Controls</span>
                  </button>
                </div>
                {!isCompactHeight && (
                  <span className="text-[11.5px] text-[#4b5259]">
                    Quick Race: Monza · 3 Laps · JR-26 · Gentle Assists · Drag anywhere to inspect car
                  </span>
                )}
              </div>
            </>
          )}
        </div>

        {/* Portrait Mobile Bottom CTAs — Keeps center 55%+ clear for the live 3D car */}
        {!isDesktopHero && !isCompactHeight && (
          <div className="flex flex-col items-center gap-2">
            <div className="text-[11.5px] font-medium text-[#3b4248] text-center">
              25 Grand Prix Circuits (2025–26) · JR-26 · Drag to inspect car
            </div>
            <div className="w-full max-w-[340px] flex flex-col gap-2">
              <button
                type="button"
                disabled={quickRaceBusy}
                onClick={onQuickRace}
                className="w-full min-h-[48px] bg-[#dc2626] active:scale-[0.98] text-white rounded-full px-6 py-3 text-[15px] font-semibold inline-flex items-center justify-center gap-2 transition-all cursor-pointer shadow-xl"
              >
                <Play className="w-4 h-4 fill-current" />
                <span>{quickRaceBusy ? 'Preparing Grid…' : 'Quick Race (Monza 3L)'}</span>
              </button>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={onEnterPaddock}
                  className="min-h-[46px] bg-[#16191d] active:scale-[0.98] text-white rounded-full px-4 py-2.5 text-[14px] font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer shadow-lg"
                >
                  <span>Paddock</span>
                  <ChevronRight className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={onOpenControls}
                  className="min-h-[46px] bg-white/90 text-[#16191d] border border-black/15 rounded-full px-4 py-2.5 text-[14px] font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer shadow-sm"
                >
                  <Sliders className="w-4 h-4" />
                  <span>Controls</span>
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
