import React, { useEffect, useState } from 'react';

export type ControllerBrand = 'keyboard' | 'xbox' | 'playstation' | 'nintendo' | 'generic';

export function detectGamepadBrand(id?: string | null): ControllerBrand {
  if (!id) return 'keyboard';
  const lower = id.toLowerCase();
  if (/dualsense|dualshock|playstation|sony|wireless controller|054c/.test(lower)) {
    return 'playstation';
  }
  if (/nintendo|switch|pro controller|joy-con|057e/.test(lower)) {
    return 'nintendo';
  }
  if (/xbox|xinput|microsoft|045e/.test(lower)) {
    return 'xbox';
  }
  return 'generic';
}

export function getControllerPrompts(brand: ControllerBrand): {
  move: string;
  select: string;
  back: string;
} {
  switch (brand) {
    case 'playstation':
      return { move: 'D-Pad', select: 'Cross (✕)', back: 'Circle (◯)' };
    case 'nintendo':
      return { move: 'D-Pad', select: 'A / Confirm', back: 'B / Back' };
    case 'xbox':
    case 'generic':
      return { move: 'D-Pad', select: 'A Select', back: 'B Back' };
    case 'keyboard':
    default:
      return { move: 'Arrows', select: 'Enter', back: 'Esc' };
  }
}

export interface RectLike {
  left: number;
  top: number;
  width: number;
  height: number;
}

export function scoreSpatialCandidate(
  current: RectLike,
  candidate: RectLike,
  dir: 'up' | 'down' | 'left' | 'right'
): number {
  const cx = current.left + current.width * 0.5;
  const cy = current.top + current.height * 0.5;
  const nx = candidate.left + candidate.width * 0.5;
  const ny = candidate.top + candidate.height * 0.5;
  const dx = nx - cx;
  const dy = ny - cy;

  let primary = 0;
  let ortho = 0;
  if (dir === 'left') {
    if (dx >= -2) return Infinity;
    primary = -dx;
    ortho = Math.abs(dy);
  } else if (dir === 'right') {
    if (dx <= 2) return Infinity;
    primary = dx;
    ortho = Math.abs(dy);
  } else if (dir === 'up') {
    if (dy >= -2) return Infinity;
    primary = -dy;
    ortho = Math.abs(dx);
  } else {
    if (dy <= 2) return Infinity;
    primary = dy;
    ortho = Math.abs(dx);
  }
  return primary + ortho * 1.85;
}

function getFocusableElements(container: HTMLElement): HTMLElement[] {
  const nodes = Array.from(
    container.querySelectorAll<HTMLElement>(
      'button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])'
    )
  );
  return nodes.filter((el) => {
    const style = window.getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden') return false;
    const rect = el.getBoundingClientRect();
    return rect.width > 1 && rect.height > 1;
  });
}

function adjustFocusedRange(active: HTMLElement, dir: 'left' | 'right'): boolean {
  if (!(active instanceof HTMLInputElement) || active.type !== 'range') return false;
  const min = Number(active.min || '0');
  const max = Number(active.max || '100');
  const step = Number(active.step || '1') || 1;
  const cur = Number(active.value || '0');
  const next = Math.max(min, Math.min(max, cur + (dir === 'right' ? step : -step)));
  if (next === cur) return false;
  const nativeSetter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
  nativeSetter?.call(active, String(next));
  active.dispatchEvent(new Event('input', { bubbles: true }));
  active.dispatchEvent(new Event('change', { bubbles: true }));
  return true;
}

export function moveSpatialFocus(
  container: HTMLElement,
  dir: 'up' | 'down' | 'left' | 'right'
): boolean {
  const candidates = getFocusableElements(container);
  if (candidates.length === 0) return false;

  const active = document.activeElement as HTMLElement | null;
  if (active && (dir === 'left' || dir === 'right') && adjustFocusedRange(active, dir)) {
    return true;
  }

  if (!active || !container.contains(active) || candidates.indexOf(active) === -1) {
    candidates[0].focus();
    candidates[0].scrollIntoView({ block: 'nearest', inline: 'nearest' });
    return true;
  }

  const curRect = active.getBoundingClientRect();
  let bestEl: HTMLElement | null = null;
  let bestScore = Infinity;

  for (let i = 0; i < candidates.length; i++) {
    const el = candidates[i];
    if (el === active) continue;
    const score = scoreSpatialCandidate(curRect, el.getBoundingClientRect(), dir);
    if (score < bestScore) {
      bestScore = score;
      bestEl = el;
    }
  }

  if (bestEl) {
    bestEl.focus();
    bestEl.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    return true;
  }
  return false;
}

export function useControllerBrand(): ControllerBrand {
  const [brand, setBrand] = useState<ControllerBrand>('keyboard');

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const refresh = () => {
      const pads = navigator.getGamepads?.();
      if (!pads) {
        setBrand('keyboard');
        return;
      }
      for (const pad of pads) {
        if (pad && pad.connected) {
          setBrand(detectGamepadBrand(pad.id));
          return;
        }
      }
      setBrand('keyboard');
    };
    refresh();
    window.addEventListener('gamepadconnected', refresh);
    window.addEventListener('gamepaddisconnected', refresh);
    return () => {
      window.removeEventListener('gamepadconnected', refresh);
      window.removeEventListener('gamepaddisconnected', refresh);
    };
  }, []);

  return brand;
}

export function useSpatialNavigation(options: {
  containerRef: React.RefObject<HTMLElement | null>;
  enabled: boolean;
  onBack?: () => void;
}): void {
  const { containerRef, enabled, onBack } = options;

  useEffect(() => {
    if (!enabled || typeof window === 'undefined') return;

    const onKeyDown = (e: KeyboardEvent) => {
      const container = containerRef.current;
      if (!container) return;
      if (e.target instanceof HTMLInputElement && e.target.type === 'text') return;
      if (e.target instanceof HTMLTextAreaElement) return;

      if (e.code === 'ArrowUp') {
        if (moveSpatialFocus(container, 'up')) e.preventDefault();
      } else if (e.code === 'ArrowDown') {
        if (moveSpatialFocus(container, 'down')) e.preventDefault();
      } else if (e.code === 'ArrowLeft') {
        if (moveSpatialFocus(container, 'left')) e.preventDefault();
      } else if (e.code === 'ArrowRight') {
        if (moveSpatialFocus(container, 'right')) e.preventDefault();
      } else if (e.code === 'Escape' && onBack) {
        e.preventDefault();
        onBack();
      }
    };

    window.addEventListener('keydown', onKeyDown);

    let rafId = 0;
    let lastDir: 'up' | 'down' | 'left' | 'right' | null = null;
    let lastMoveMs = 0;
    let prevBtnA = false;
    let prevBtnB = false;

    const pollGamepad = () => {
      const container = containerRef.current;
      const pads = navigator.getGamepads?.();
      if (container && pads) {
        let activePad: Gamepad | null = null;
        for (const p of pads) {
          if (p && p.connected) {
            activePad = p;
            break;
          }
        }
        if (activePad) {
          const ax = activePad.axes[0] ?? 0;
          const ay = activePad.axes[1] ?? 0;
          let dir: 'up' | 'down' | 'left' | 'right' | null = null;
          if (activePad.buttons[12]?.pressed || ay < -0.55) dir = 'up';
          else if (activePad.buttons[13]?.pressed || ay > 0.55) dir = 'down';
          else if (activePad.buttons[14]?.pressed || ax < -0.55) dir = 'left';
          else if (activePad.buttons[15]?.pressed || ax > 0.55) dir = 'right';

          const now = performance.now();
          if (dir && (dir !== lastDir || now - lastMoveMs > 195)) {
            moveSpatialFocus(container, dir);
            lastMoveMs = now;
          }
          lastDir = dir;

          const btnA = Boolean(activePad.buttons[0]?.pressed);
          if (btnA && !prevBtnA) {
            const focused = document.activeElement as HTMLElement | null;
            if (focused && container.contains(focused)) {
              focused.click();
            } else {
              const first = getFocusableElements(container)[0];
              first?.focus();
            }
          }
          prevBtnA = btnA;

          const btnB = Boolean(activePad.buttons[1]?.pressed);
          if (btnB && !prevBtnB && onBack) {
            onBack();
          }
          prevBtnB = btnB;
        }
      }
      rafId = requestAnimationFrame(pollGamepad);
    };

    rafId = requestAnimationFrame(pollGamepad);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      cancelAnimationFrame(rafId);
    };
  }, [containerRef, enabled, onBack]);
}

export const ControllerPromptBar: React.FC<{
  brand: ControllerBrand;
  dark?: boolean;
}> = ({ brand, dark = false }) => {
  const prompts = getControllerPrompts(brand);
  return React.createElement(
    'div',
    {
      className: `flex items-center gap-3 text-[11px] font-medium tabular-nums ${
        dark ? 'text-slate-300' : 'text-[#4c5258]'
      }`,
    },
    React.createElement('span', null, `${prompts.move} Navigate`),
    React.createElement('span', { 'aria-hidden': 'true' }, '·'),
    React.createElement('span', null, `${prompts.select} Confirm`),
    React.createElement('span', { 'aria-hidden': 'true' }, '·'),
    React.createElement('span', null, `${prompts.back} Back`)
  );
};
