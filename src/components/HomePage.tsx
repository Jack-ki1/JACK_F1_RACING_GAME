import React, { useRef } from 'react';
import { ChevronRight, Play, Sliders } from 'lucide-react';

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
  const dragXRef = useRef<number | null>(null);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('button')) return;
    dragXRef.current = e.clientX;
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragXRef.current === null) return;
    const dx = e.clientX - dragXRef.current;
    dragXRef.current = e.clientX;
    onOrbitDrag?.(dx);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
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
      className="fixed inset-0 z-20 select-none touch-pan-y cursor-grab active:cursor-grabbing bg-gradient-to-b from-[#d8e1e8]/78 via-transparent via-45% to-[#cfd8e0]/82 md:bg-gradient-to-r md:from-[#d9e2ea]/90 md:via-[#d9e2ea]/32 md:via-45% md:to-transparent"
    >
      <div className="h-full max-w-[1380px] mx-auto px-6 sm:px-10 md:px-14 pt-[max(24px,env(safe-area-inset-top))] pb-[max(24px,env(safe-area-inset-bottom))] flex flex-col justify-between md:justify-center">
        {/* Top / Left Minimal Editorial Showcase */}
        <div className="max-w-[400px] md:max-w-[430px] text-[#14171a]">
          <div className="text-[11px] font-semibold tracking-[0.16em] uppercase text-[#4b5259]">
            Deterministic Open-Wheel Motorsport
          </div>

          <h1 className="mt-2 text-[44px] sm:text-[62px] font-light tracking-[-0.035em] leading-[0.95] text-[#121518]">
            jack race
          </h1>

          <p className="mt-3 md:mt-4 text-[14.5px] sm:text-[16px] leading-[1.5] text-[#2f353b]">
            Jump straight into a 3-lap Monza sprint in under 30 seconds, or customize 30 circuits
            and 5 car regulation eras in the paddock.
          </p>

          <div className="mt-4 hidden md:block text-[12px] font-medium text-[#4b5259] tracking-[0.02em]">
            30 Circuits · 5 Car Eras · 120 Hz Shared Dynamics
          </div>

          {/* Desktop CTAs */}
          <div className="mt-7 hidden md:flex flex-col items-start gap-2.5">
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                disabled={quickRaceBusy}
                onClick={onQuickRace}
                className="min-h-[48px] bg-[#dc2626] hover:bg-[#b91c1c] active:scale-[0.98] disabled:bg-slate-400 text-white rounded-full px-7 py-3.5 text-[15px] font-semibold inline-flex items-center justify-center gap-2 transition-all cursor-pointer shadow-xl"
              >
                <Play className="w-4 h-4 fill-current" />
                <span>{quickRaceBusy ? 'Preparing Grid…' : 'Quick Race'}</span>
              </button>

              <button
                type="button"
                onClick={onEnterPaddock}
                className="min-h-[48px] bg-[#16191d] hover:bg-[#2a2f36] active:scale-[0.98] text-white rounded-full px-6 py-3.5 text-[15px] font-medium inline-flex items-center justify-center gap-2 transition-all cursor-pointer shadow-lg"
              >
                <span>Enter Paddock</span>
                <ChevronRight className="w-4 h-4" />
              </button>

              <button
                type="button"
                onClick={onOpenControls}
                className="min-h-[48px] bg-white/85 hover:bg-white text-[#16191d] border border-black/15 rounded-full px-5 py-3.5 text-[14px] font-medium inline-flex items-center justify-center gap-1.5 transition-all cursor-pointer shadow-sm"
              >
                <Sliders className="w-4 h-4" />
                <span>Controls</span>
              </button>
            </div>
            <span className="text-[11.5px] text-[#4b5259]">
              Quick Race: Monza · 3 Laps · JR-26 · Gentle Assists · Drag anywhere to inspect car
            </span>
          </div>
        </div>

        {/* Mobile Bottom CTAs — Keeps center 55%+ clear for the live 3D car */}
        <div className="md:hidden flex flex-col items-center gap-2">
          <div className="text-[11.5px] font-medium text-[#3b4248]">
            30 Circuits · 5 Car Eras · Drag to inspect car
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
      </div>
    </div>
  );
};
