/**
 * The one frame every panel uses: backdrop, dialog, spring in and out, focus and Escape.
 *
 * Parents close a panel in two ways: they pass isOpen={false}, or they stop rendering it. In the
 * second case React has already thrown the panel away, so nothing inside React can animate it out.
 * The frame therefore keeps the finished DOM node for a moment and fades that, inert and untouchable.
 */
import React, { useLayoutEffect, useRef } from 'react';
import { animateUI } from '../design/motion.js';
import { durations, easings } from '../design/tokens.js';
import { MotionRoot } from '../motion/index.js';

export interface ModalFrameProps {
  isOpen?: boolean;
  onClose: () => void;
  onEscape?: () => void;
  /** Names the panel, e.g. "lab": class `na-lab` while it is open, and [data-panel='lab'] for its styles. */
  panel: string;
  /** What a screen reader calls it. */
  label: string;
  className?: string;
  children: React.ReactNode;
}

const dialogs: HTMLElement[] = [];
const memory = new Map<string, Map<string, number>>();
const stopSelector = 'button, [href], input, select, textarea, summary, [tabindex="0"]';
let origin: { x: number; y: number; at: number } | undefined;
let currentDeparture: (() => void) | undefined;
let opening = 0;

export function setPanelOrigin(x: number, y: number): void {
  origin = { x, y, at: performance.now() };
}

export function focusStops(box: HTMLElement): HTMLElement[] {
  return [...box.querySelectorAll<HTMLElement>(stopSelector)].filter(el =>
    !(el as HTMLButtonElement).disabled && el.tabIndex >= 0 && el.getClientRects().length > 0 && !el.closest('[inert],[hidden]')
  );
}

/** Shows a panel React has just removed for one more moment, on its way out. */
function fadeAway(backdrop: HTMLElement, dialog: HTMLElement, panel: string): void {
  // Scroll positions are lost when a node leaves the page.
  const scrolled = [...dialog.querySelectorAll('*')].filter((el) => el.scrollTop > 0).map((el) => [el, el.scrollTop] as const);
  const closedDuring = opening;
  queueMicrotask(() => {
    if (backdrop.parentNode || closedDuring !== opening) return;
    currentDeparture?.();
    dialog.classList.remove(`na-${panel}`); // a panel on its way out no longer counts as open
    backdrop.inert = true;
    backdrop.style.pointerEvents = 'none';
    document.body.appendChild(backdrop);
    for (const [el, top] of scrolled) el.scrollTop = top;
    const timing = { easing: easings.accelerate, leaving: true };
    const animation = animateUI(backdrop, { opacity: 1 }, { opacity: 0 }, timing);
    const scale = animateUI(dialog, { scale: 1 }, { scale: .98 }, timing);
    const dispose = () => {
      if (currentDeparture === dispose) currentDeparture = undefined;
      animation?.cancel();
      scale?.cancel();
      backdrop.remove();
    };
    currentDeparture = dispose;
    if (animation) void animation.finished.then(dispose, dispose);
    else dispose();
  });
}

const Shell: React.FC<Omit<ModalFrameProps, 'isOpen'>> = ({ onClose, onEscape, panel, label, className = '', children }) => {
  const backdrop = useRef<HTMLDivElement>(null);
  const dialog = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onEscape ?? onClose;

  useLayoutEffect(() => {
    opening++;
    currentDeparture?.();
    const before = document.activeElement as HTMLElement | null;
    const box = dialog.current!;
    const back = backdrop.current!;
    dialogs.push(box);
    const scrollPanes = [...box.querySelectorAll<HTMLElement>('.na-dialog-body, .na-window-body, main, [data-panel-scroll]')];
    const saved = memory.get(panel);
    scrollPanes.forEach((el, index) => { el.scrollTop = saved?.get(String(index)) ?? 0; });
    if (origin && performance.now() - origin.at < 1000) {
      const rect = box.getBoundingClientRect();
      const x = Math.min(rect.width, Math.max(0, origin.x - rect.left));
      const y = Math.min(rect.height, Math.max(0, origin.y - rect.top));
      box.style.transformOrigin = `${x}px ${y}px`;
      origin = undefined;
    }
    animateUI(box, { opacity: 0, scale: .979 }, { opacity: 1, scale: 1 }, { easing: easings.spring });
    if (back.firstElementChild) animateUI(back.firstElementChild, { opacity: 0 }, { opacity: 1 }, { duration: durations.quick });
    if (!box.contains(before)) box.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent): void => {
      if (e.defaultPrevented || [...dialogs].reverse().find(el => el.getClientRects().length > 0) !== box) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        close.current();
      } else if (e.key === 'Tab') {
        const stops = focusStops(box);
        if (!stops.length) { e.preventDefault(); return; }
        const at = document.activeElement;
        const edge = e.shiftKey ? stops[0] : stops.at(-1);
        if (at !== edge && at !== box && box.contains(at)) return;
        if (at === box && !e.shiftKey) return;
        e.preventDefault();
        (e.shiftKey ? stops.at(-1) : stops[0])!.focus();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      dialogs.splice(dialogs.indexOf(box), 1);
      memory.set(panel, new Map(scrollPanes.map((el, index) => [String(index), el.scrollTop])));
      if (box.contains(document.activeElement)) before?.focus?.({ preventScroll: true });
      fadeAway(back, box, panel);
    };
  }, [panel]);

  return (
    <div ref={backdrop} className="na-modal-backdrop na-frame" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="na-frame-tint" />
      <div
        ref={dialog} className={`na-modal na-${panel} ${className}`} data-panel={panel} role="dialog" aria-modal="true" aria-label={label} tabIndex={-1}
      >
        {children}
      </div>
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
