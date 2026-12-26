/**
 * Words with beams of light from the ones a model looked at to the word it predicted. Thickness and
 * opacity are the attention weights themselves. The curves are laid out from where the words really
 * are, straight on the SVG elements, so scrolling and wrapping cost no React work.
 */
import React, { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { tokenColor } from '@na/ml-core';
import { Arc, BeamLink, Box, HeadChoice, arcBetween, beamOpacity, beamWidth, headHue, pulseSeconds } from './beamCore.js';
import { useCalm } from '../motion/index.js';

export interface BeamToken {
  id: number;
  text: string;
  /** Underline colour, for a second fact about the word. */
  mark?: string;
  title?: string;
  state?: 'ahead' | 'far';
}

export interface BeamGuess {
  id: number;
  text: string;
  p: number;
  chosen?: boolean;
}

export interface AttentionBeamsProps {
  tokens: readonly BeamToken[];
  /** Text before the words, while it cannot be cut into them. */
  lead?: string;
  /** The word the beams run to; -1 for none. */
  to: number;
  links: readonly BeamLink[];
  hue: number;
  guesses?: readonly BeamGuess[];
  /** Shown above the guesses. */
  guessHeader?: React.ReactNode;
  onPickToken?: (index: number) => void;
  onPickGuess?: (guess: BeamGuess) => void;
  /** After the words: a cursor, for example. */
  tail?: React.ReactNode;
  className?: string;
}

const PULSES = 14; // only the strongest beams carry light, or the picture turns to noise
const percent = (w: number): string => `${(w * 100).toFixed(w < 0.1 ? 1 : 0)}%`;
/** Line breaks and lone spaces need a visible sign. */
export const visible = (t: string): string => (t.trim() ? t.replace(/\n/g, '↵') : t.replace(/\n/g, '↵').replace(/ /g, '␣'));

const Chip = memo<{ i: number; token: BeamToken; role: string; weight: number; dim: boolean; stop: boolean; endsLine: boolean }>(({ i, token, role, weight, dim, stop, endsLine }) => (
  <>
    <button
      type="button" className="na-beam-chip" data-i={i} data-role={role} data-state={token.state} data-dim={dim} tabIndex={stop ? 0 : -1}
      title={token.title} aria-label={`${visible(token.text)}${weight ? `, ${percent(weight)} of the attention` : ''}`}
      style={{ '--hue': tokenColor(token.id), '--tint': tokenColor(token.id, 60, 0.13), '--w': weight, '--mark': token.mark } as React.CSSProperties}
    >{visible(token.text)}</button>
    {endsLine && <br />}
  </>
));

export const AttentionBeams: React.FC<AttentionBeamsProps> = ({ tokens, lead, to, links, hue, guesses, guessHeader, onPickToken, onPickGuess, tail, className = '' }) => {
  const calm = useCalm();
  const stage = useRef<HTMLDivElement>(null);
  const text = useRef<HTMLDivElement>(null);
  const svg = useRef<SVGSVGElement>(null);
  const tip = useRef<HTMLDivElement>(null);
  const [lit, setLit] = useState<number | null>(null);
  const [stop, setStop] = useState<number | null>(null);
  const weights = useMemo(() => new Map(links.map((l) => [l.from, l.weight])), [links]);
  const litWeight = lit === null ? undefined : weights.get(lit);

  /** Puts every curve where its words are now. */
  const relay = useRef(() => {});
  relay.current = () => {
    const root = stage.current, words = text.current, canvas = svg.current;
    if (!root || !words || !canvas) return;
    const origin = root.getBoundingClientRect();
    const boxOf = (el: Element): Box => {
      const r = el.getBoundingClientRect();
      return { x: r.left + r.width / 2 - origin.left, top: r.top - origin.top, bottom: r.bottom - origin.top };
    };
    const chips = words.querySelectorAll('.na-beam-chip');
    const target = chips[to] && boxOf(chips[to]);
    const arcs = new Map<number, Arc>();
    if (target) for (const l of links) if (chips[l.from]) arcs.set(l.from, arcBetween(boxOf(chips[l.from]), target));
    for (const g of canvas.querySelectorAll<SVGGElement>('g[data-from]')) {
      const d = arcs.get(Number(g.dataset.from))?.d ?? '';
      for (const path of g.children) path.setAttribute('d', d);
    }
    for (const path of canvas.querySelectorAll<SVGPathElement>('path[data-guess]')) {
      const row = root.querySelectorAll('.na-beam-guess')[Number(path.dataset.guess)];
      if (!row || !target) { path.setAttribute('d', ''); continue; }
      const r = row.getBoundingClientRect();
      const x1 = r.left - origin.left, y1 = r.top + r.height / 2 - origin.top;
      const y0 = target.bottom, bend = Math.max(30, (x1 - target.x) * 0.5);
      path.setAttribute('d', `M${target.x} ${y0}C${target.x} ${y0 + 26} ${x1 - bend} ${y1} ${x1} ${y1}`);
    }
    const at = lit === null ? undefined : arcs.get(lit);
    if (tip.current) {
      tip.current.hidden = !at;
      if (at) tip.current.style.transform = `translate(${Math.max(40, Math.min(origin.width - 40, at.x))}px, ${Math.max(20, at.y)}px) translate(-50%, -110%)`;
    }
  };
  useLayoutEffect(() => { relay.current(); });

  // Keep the word being written in view, but leave the scroll alone when the player reads elsewhere in the same step.
  useLayoutEffect(() => {
    const words = text.current, chip = words?.querySelectorAll<HTMLElement>('.na-beam-chip')[to];
    if (!words || !chip) return;
    const w = words.getBoundingClientRect(), c = chip.getBoundingClientRect();
    if (c.bottom > w.bottom - 14) words.scrollTop += c.bottom - w.bottom + 40;
    else if (c.top < w.top + 40) words.scrollTop -= w.top + 60 - c.top;
    relay.current();
  }, [to]);

  useEffect(() => {
    let frame = 0;
    const soon = (): void => { frame ||= requestAnimationFrame(() => { frame = 0; relay.current(); }); };
    const observer = new ResizeObserver(soon);
    observer.observe(stage.current!);
    observer.observe(text.current!);
    const words = text.current!;
    words.addEventListener('scroll', soon, { passive: true });
    void document.fonts?.ready.then(soon); // words move when the font arrives
    return () => { cancelAnimationFrame(frame); observer.disconnect(); words.removeEventListener('scroll', soon); };
  }, []);

  const chipAt = (e: React.SyntheticEvent): number | null => {
    const el = (e.target as Element).closest?.<HTMLElement>('.na-beam-chip');
    return el ? Number(el.dataset.i) : null;
  };
  /** The words lie over the curves, so look underneath for the one being pointed at. */
  const beamAt = (e: React.MouseEvent): number | null => {
    const under = document.elementsFromPoint(e.clientX, e.clientY).find((el) => el.classList.contains('na-beam-hit') && stage.current?.contains(el));
    return under ? Number((under.parentNode as SVGGElement).dataset.from) : null;
  };
  const strongest = links.slice(0, 3).map((l) => `“${visible(tokens[l.from]?.text ?? '')}” ${percent(l.weight)}`).join(', ');

  return (
    <div className={`na-beams ${className}`} ref={stage} data-fan={Boolean(guesses?.length)} data-lit={litWeight !== undefined}>
      <svg ref={svg} className="na-beams-svg" aria-hidden="true" style={{ '--beam': `hsl(${hue} 90% 74%)` } as React.CSSProperties}>
        {guesses?.map((g, i) => (
          <path key={`${to}-${i}`} data-guess={i} className="na-beam-fan" pathLength={1} style={{ strokeWidth: 0.8 + 3 * g.p, strokeOpacity: 0.12 + 0.6 * g.p }} />
        ))}
        {links.map((l, i) => (
          <g key={`${to}-${l.from}`} data-from={l.from} className="na-beam" data-lit={lit === l.from}>
            <path className="na-beam-glow" pathLength={1} style={{ strokeWidth: beamWidth(l.weight) * 3 + 3, strokeOpacity: beamOpacity(l.weight) * 0.16 }} />
            <path className="na-beam-core" pathLength={1} style={{ strokeWidth: beamWidth(l.weight), strokeOpacity: beamOpacity(l.weight) }} />
            <path className="na-beam-hit" />
            {!calm && i < PULSES && (
              <path className="na-beam-pulse" pathLength={1} style={{ strokeWidth: beamWidth(l.weight) + 1.2, strokeOpacity: Math.min(1, beamOpacity(l.weight) + 0.25), animationDuration: `${pulseSeconds(l.weight)}s` }} />
            )}
          </g>
        ))}
      </svg>
      <div
        className="na-beams-text" ref={text} role="group"
        aria-label={to >= 0 && tokens[to] && strongest ? `Words. To write “${visible(tokens[to].text)}” the model looked most at ${strongest}.` : 'Words'}
        onMouseMove={(e) => { const i = chipAt(e) ?? beamAt(e); if (i !== lit) setLit(i); }}
        onMouseLeave={() => setLit(null)}
        onFocus={(e) => { const i = chipAt(e); setLit(i); setStop(i); }}
        onBlur={() => setLit(null)}
        onClick={(e) => { const i = chipAt(e); if (i !== null) onPickToken?.(i); }}
        onKeyDown={(e) => {
          const i = chipAt(e);
          const next = i === null ? null : e.key === 'ArrowRight' ? i + 1 : e.key === 'ArrowLeft' ? i - 1 : null;
          if (next === null || next < 0 || next >= tokens.length) return;
          e.preventDefault();
          text.current?.querySelectorAll<HTMLElement>('.na-beam-chip')[next].focus();
        }}
      >
        {lead && <span className="na-beams-lead">{lead}</span>}
        {tokens.map((t, i) => (
          <Chip
            key={i} i={i} token={t} role={i === to ? 'to' : weights.has(i) ? 'from' : ''} weight={weights.get(i) ?? 0}
            dim={litWeight !== undefined && i !== lit && i !== to} stop={i === Math.min(tokens.length - 1, stop ?? Math.max(0, to))}
            endsLine={t.text.includes('\n') && !tokens[i + 1]?.text.startsWith('\n')} // several line breaks in a row share one
          />
        ))}
        {tail}
      </div>
      {guesses && guesses.length > 0 && (
        <div className="na-beams-guesses">
          {guessHeader}
          <ol>
            {guesses.map((g, i) => {
              const inside = <><b>{visible(g.text)}</b><small>{(g.p * 100).toFixed(1)}%</small><i><i style={{ transform: `scaleX(${Math.min(1, g.p)})` }} /></i></>;
              return (
                <li key={i}>
                  {onPickGuess
                    ? <button type="button" className="na-beam-guess" data-chosen={g.chosen} title={g.chosen ? 'The word it wrote' : `Try “${visible(g.text)}” here instead`} onClick={() => onPickGuess(g)}>{inside}</button>
                    : <span className="na-beam-guess" data-chosen={g.chosen}>{inside}</span>}
                </li>
              );
            })}
          </ol>
        </div>
      )}
      <div className="na-beams-tip" ref={tip} hidden>{lit !== null && tokens[lit] && <><b>{visible(tokens[lit].text)}</b> {percent(litWeight ?? 0)}</>}</div>
    </div>
  );
};

/** Which layer and head to look through. */
export const HeadPicker: React.FC<{ layers: number; heads: number; choice: HeadChoice; onChoose: (choice: HeadChoice) => void }> = ({ layers, heads, choice, onChoose }) => {
  const row = (name: 'layer' | 'head', count: number, label: string, all: string): React.ReactNode => (
    <div className="na-beams-pick" role="group" aria-label={label}>
      <span>{label}</span>
      {[null, ...Array.from({ length: count }, (_, i) => i)].map((v) => (
        <button
          key={v ?? 'all'} type="button" aria-pressed={choice[name] === v} aria-label={v === null ? `${label}: ${all}` : `${label} ${v + 1}`}
          style={name === 'head' ? { '--beam': `hsl(${headHue(v, heads)} 90% 74%)` } as React.CSSProperties : undefined}
          onClick={() => onChoose({ ...choice, [name]: v })}
        >{v === null ? all : v + 1}</button>
      ))}
    </div>
  );
  return <div className="na-beams-pickers">{row('layer', layers, 'Layer', 'All')}{row('head', heads, 'Head', 'Average')}</div>;
};
