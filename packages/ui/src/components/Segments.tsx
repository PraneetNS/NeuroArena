/** A row (or column) of choices with one marker that slides to the chosen one. */
import React, { useLayoutEffect, useRef } from 'react';
import { SPRING_EASE, isCalm } from '../motion/index.js';

/**
 * Drop it into any positioned list. It finds the chosen button by its aria state and slides behind
 * it; only `transform` is animated, so nothing is laid out again on the way.
 */
export const SlideMarker: React.FC<{ at: string | number; className?: string }> = ({ at, className = '' }) => {
  const mark = useRef<HTMLSpanElement>(null);
  const box = useRef<[x: number, y: number, w: number, h: number] | null>(null);
  useLayoutEffect(() => {
    const el = mark.current!;
    const place = (slide: boolean): void => {
      const chosen = el.parentElement!.querySelector<HTMLElement>("[aria-selected='true'], [aria-current='true'], [aria-pressed='true']");
      el.style.opacity = chosen ? '1' : '0';
      if (!chosen) { box.current = null; return; }
      const next: [number, number, number, number] = [chosen.offsetLeft, chosen.offsetTop, chosen.offsetWidth, chosen.offsetHeight];
      const from = box.current;
      box.current = next;
      const [x, y, w, h] = next;
      if (from && from.every((v, i) => v === next[i])) return;
      el.style.transform = `translate(${x}px, ${y}px)`;
      el.style.width = `${w}px`;
      el.style.height = `${h}px`;
      if (!slide || !from || isCalm() || from[2] === 0 || w === 0) return;
      const start = { transform: `translate(${from[0]}px, ${from[1]}px) scale(${from[2] / w}, ${from[3] / h})` };
      try { el.animate([start, {}], { duration: 380, easing: SPRING_EASE }); } catch { el.animate([start, {}], { duration: 220, easing: 'ease-out' }); }
    };
    place(true);
    const resized = new ResizeObserver(() => place(false));
    resized.observe(el.parentElement!);
    return () => resized.disconnect();
  }, [at]);
  return <span ref={mark} className={`na-slide-marker ${className}`} aria-hidden="true" />;
};

export interface SegmentsProps<T extends string> {
  label: string;
  value: T;
  options: ReadonlyArray<readonly [id: T, text: React.ReactNode]>;
  onPick: (id: T) => void;
  /** Tabs switch what is shown; choices set a value. */
  as?: 'tabs' | 'choices';
}

export const Segments = <T extends string>({ label, value, options, onPick, as = 'choices' }: SegmentsProps<T>): React.ReactElement => {
  const tabs = as === 'tabs';
  const step = (e: React.KeyboardEvent, by: number): void => {
    e.preventDefault();
    const next = options[(options.findIndex(([id]) => id === value) + by + options.length) % options.length][0];
    onPick(next);
    (e.currentTarget.parentElement!.querySelector(`[data-id="${next}"]`) as HTMLElement).focus();
  };
  return (
    <div className="na-segments" role={tabs ? 'tablist' : 'group'} aria-label={label}>
      <SlideMarker at={value} />
      {options.map(([id, text]) => (
        <button
          key={id} type="button" data-id={id} onClick={() => onPick(id)}
          {...(tabs ? { role: 'tab', 'aria-selected': id === value, tabIndex: id === value ? 0 : -1 } : { 'aria-pressed': id === value })}
          onKeyDown={tabs ? (e) => { if (e.key === 'ArrowRight') step(e, 1); else if (e.key === 'ArrowLeft') step(e, -1); } : undefined}
        >{text}</button>
      ))}
    </div>
  );
};
