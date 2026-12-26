/**
 * The one frame every panel uses: backdrop, dialog, spring in and out, focus and Escape.
 *
 * Parents close a panel in two ways: they pass isOpen={false}, or they stop rendering it. In the
 * second case React has already thrown the panel away, so nothing inside React can animate it out.
 * The frame therefore keeps the finished DOM node for a moment and fades that, inert and untouchable.
 */
import React, { useEffect, useLayoutEffect, useRef } from 'react';
import * as m from 'motion/react-m';
import { MotionRoot, isCalm, modalVariants } from '../motion/index.js';

export interface ModalFrameProps {
  isOpen?: boolean;
  onClose: () => void;
  /** Names the panel, e.g. "lab": class `na-lab` while it is open, and [data-panel='lab'] for its styles. */
  panel: string;
  /** What a screen reader calls it. */
  label: string;
  className?: string;
  children: React.ReactNode;
}

const LEAVE_MS = 130;

/** Shows a panel React has just removed for one more moment, on its way out. */
function fadeAway(backdrop: HTMLElement, dialog: HTMLElement, panel: string): void {
  // Scroll positions are lost when a node leaves the page.
  const scrolled = [...dialog.querySelectorAll('*')].filter((el) => el.scrollTop > 0).map((el) => [el, el.scrollTop] as const);
  queueMicrotask(() => {
    if (backdrop.parentNode) return; // the whole page went, or something else still owns it
    dialog.classList.remove(`na-${panel}`); // a panel on its way out no longer counts as open
    backdrop.inert = true;
    backdrop.style.pointerEvents = 'none';
    document.body.appendChild(backdrop);
    for (const [el, top] of scrolled) el.scrollTop = top;
    const timing = { duration: LEAVE_MS, easing: 'ease-in', fill: 'forwards' } as const;
    backdrop.firstElementChild?.animate({ opacity: 0 }, timing);
    dialog.animate({ opacity: 0, transform: 'translateY(10px) scale(0.98)' }, timing);
    setTimeout(() => backdrop.remove(), LEAVE_MS);
  });
}

const Shell: React.FC<Omit<ModalFrameProps, 'isOpen'>> = ({ onClose, panel, label, className = '', children }) => {
  const backdrop = useRef<HTMLDivElement>(null);
  const dialog = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;

  useLayoutEffect(() => {
    const [back, box] = [backdrop.current!, dialog.current!];
    return () => { if (!isCalm()) fadeAway(back, box, panel); };
  }, [panel]);

  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    const box = dialog.current!;
    if (!box.contains(before)) box.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent): void => {
      if (e.defaultPrevented) return; // an open list inside the panel used it
      if (e.key === 'Escape') {
        e.stopPropagation(); // the world would close whatever is behind the panel as well
        close.current();
      } else if (e.key === 'Tab') {
        const stops = [...box.querySelectorAll<HTMLElement>('button, [href], input, select, textarea, summary, [tabindex="0"]')].filter((el) => !(el as HTMLButtonElement).disabled && el.tabIndex >= 0 && el.getClientRects().length > 0);
        const at = document.activeElement;
        const edge = e.shiftKey ? stops[0] : stops.at(-1);
        if (stops.length === 0 || (at !== edge && at !== box && box.contains(at))) return;
        if (at === box && !e.shiftKey) return;
        e.preventDefault();
        (e.shiftKey ? stops.at(-1) : stops[0])!.focus();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      before?.focus?.({ preventScroll: true });
    };
  }, []);

  return (
    <div ref={backdrop} className="na-modal-backdrop na-frame" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <m.div className="na-frame-tint" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.18 }} />
      <m.div
        ref={dialog} className={`na-modal na-${panel} ${className}`} data-panel={panel} role="dialog" aria-modal="true" aria-label={label} tabIndex={-1}
        variants={modalVariants} initial="hidden" animate="shown"
      >
        {children}
      </m.div>
    </div>
  );
};

export const ModalFrame: React.FC<ModalFrameProps> = ({ isOpen = true, ...shell }) => (isOpen ? <MotionRoot><Shell {...shell} /></MotionRoot> : null);

/** The same quiet cross in the same corner of every panel. */
export const CloseButton: React.FC<{ onClick: () => void; label?: string }> = ({ onClick, label = 'Close' }) => (
  <button type="button" className="na-close" onClick={onClick} aria-label={label} title={`${label} [Esc]`}>
    <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M3 3l10 10M13 3L3 13" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" /></svg>
  </button>
);
