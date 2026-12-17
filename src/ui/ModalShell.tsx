import React, { useEffect, useRef } from 'react';

interface ModalShellProps {
  titleId: string;
  onClose?: () => void;
  closeDisabled?: boolean;
  maxWidthClass?: string;
  backdropClass?: string;
  children: React.ReactNode;
}

const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export const ModalShell: React.FC<ModalShellProps> = ({
  titleId,
  onClose,
  closeDisabled = false,
  maxWidthClass = 'max-w-[900px]',
  backdropClass = 'bg-slate-900/35 backdrop-blur-[3px]',
  children,
}) => {
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    previousFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;

    const dialogEl = dialogRef.current;
    if (dialogEl) {
      const focusables = dialogEl.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR);
      if (focusables.length > 0) {
        focusables[0].focus({ preventScroll: true });
      } else {
        dialogEl.focus({ preventScroll: true });
      }
    }

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Escape' && !closeDisabled && onClose) {
        e.preventDefault();
        e.stopPropagation();
        onClose();
        return;
      }

      if (e.code === 'Tab' && dialogEl) {
        const nodes = Array.from(dialogEl.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
          (el) => el.offsetParent !== null
        );
        if (nodes.length === 0) return;
        const first = nodes[0];
        const last = nodes[nodes.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };

    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      if (previousFocusRef.current && typeof previousFocusRef.current.focus === 'function') {
        previousFocusRef.current.focus({ preventScroll: true });
      }
    };
  }, [onClose, closeDisabled]);

  return (
    <div
      className={`fixed inset-0 z-40 flex items-center justify-center p-2 sm:p-4 md:p-8 ${backdropClass} pointer-events-auto`}
      role="presentation"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !closeDisabled && onClose) {
          onClose();
        }
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className={`gorace-glass rounded-2xl w-full ${maxWidthClass} max-h-[94dvh] flex flex-col overflow-hidden text-[#0f172a] shadow-2xl focus:outline-none`}
      >
        {children}
      </div>
    </div>
  );
};
