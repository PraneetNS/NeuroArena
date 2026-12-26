/**
 * X-Ray Goggles: watch the model read a line one word at a time. Every attention head of every
 * layer is drawn as a row of the words read so far, brighter where that head is looking.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { GateLock, LockReading } from './gateCore.js';

export interface XRayGogglesProps {
  lock: GateLock;
  lockIndex: number;
  reading: LockReading;
  modelName: string;
  /** Milliseconds per word; 0 shows everything at once (reduced motion). */
  pace?: number;
  onDone: (open: boolean) => void;
  onClose: () => void;
}

const shown = (t: string): string => t.replace(/ /g, '·');

export const XRayGoggles: React.FC<XRayGogglesProps> = ({ lock, lockIndex, reading, modelName, pace = 650, onDone, onClose }) => {
  const T = reading.tokens.length;
  const [at, setAt] = useState(pace === 0 ? T - 1 : 0);
  const panel = useRef<HTMLDivElement>(null);
  const finished = at >= T - 1;
  useEffect(() => {
    if (finished) return;
    const timer = setTimeout(() => setAt((a) => a + 1), pace);
    return () => clearTimeout(timer);
  }, [at, finished, pace]);
  useEffect(() => { if (finished) onDone(reading.open); }, [finished]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') onClose();
      if (e.key !== 'Tab' || !panel.current) return;
      // Keep keyboard focus inside the goggles while they are on.
      const stops = [...panel.current.querySelectorAll<HTMLElement>('button, [tabindex]:not([tabindex="-1"])')];
      if (!stops.length) return;
      const i = stops.indexOf(document.activeElement as HTMLElement);
      const next = e.shiftKey ? (i <= 0 ? stops.length - 1 : i - 1) : (i + 1) % stops.length;
      e.preventDefault();
      stops[next].focus();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);
  // Where every head looks from the word being read, summed over heads for the word strip.
  const total = useMemo(() => {
    const sum = Array(T).fill(0);
    let heads = 0;
    for (const layer of reading.attention) for (const head of layer) { head[at].forEach((v, k) => { sum[k] += v; }); heads++; }
    return sum.map((v) => v / Math.max(1, heads));
  }, [reading, at, T]);
  const best = reading.guesses[0];

  return (
    <div className="na-xray" role="dialog" aria-modal="true" aria-label="X-Ray Goggles" data-testid="xray">
      <div className="na-xray-panel" ref={panel}>
        <header>
          <h3>X-Ray Goggles</h3>
          <span>Lock {lockIndex + 1} · {modelName} reads the line · needs {lock.within === 1 ? 'its first guess' : `its top ${lock.within} guesses`}</span>
          <button className="na-button na-button--ghost na-button--sm" onClick={onClose} autoFocus>Take them off</button>
        </header>
        <div className="na-xray-line">
          {reading.tokens.map((t, i) => (
            <span key={i} data-state={i < at ? 'read' : i === at ? 'now' : 'ahead'} style={{ '--glow': i <= at ? total[i] : 0 } as React.CSSProperties}>{shown(t)}</span>
          ))}
          <mark>{finished ? (best?.word ?? '?') : '…'}</mark>
        </div>
        <div className="na-xray-heads">
          {reading.attention.map((layer, l) => (
            <div key={l} className="na-xray-layer">
              <span>Layer {l + 1}</span>
              {layer.map((head, h) => (
                <div key={h} className="na-xray-head" title={`Layer ${l + 1}, head ${h + 1}`} role="img" aria-label={`Layer ${l + 1}, head ${h + 1}: looks most at “${reading.tokens[head[at].indexOf(Math.max(...head[at].slice(0, at + 1)))].trim()}”`}>
                  {head[at].slice(0, at + 1).map((v, k) => <i key={k} style={{ opacity: 0.12 + v * 0.88 }}>{k === head[at].indexOf(Math.max(...head[at].slice(0, at + 1))) ? shown(reading.tokens[k]) : ''}</i>)}
                </div>
              ))}
            </div>
          ))}
        </div>
        <p className="na-xray-note">Each box is one attention head. Brighter cells are the earlier words it is looking at while reading “{shown(reading.tokens[at])}”; the brightest is named.</p>
        {finished && (
          <section className="na-xray-verdict" data-open={reading.open}>
            <h4>{reading.open ? `The lock opens: “${lock.answer}”` : `The lock stays shut. It wanted “${lock.answer}”.`}</h4>
            <ol>{reading.guesses.map((g) => <li key={g.word} data-answer={g.word === lock.answer}><b>{g.word}</b><i style={{ width: `${(g.p / reading.guesses[0].p) * 100}%` }} /><small>{(g.p * 100).toFixed(1)}%</small></li>)}</ol>
            <p>{`Your model ranks “${lock.answer}” number ${reading.rank} among the words it knows; this lock needs ${lock.within === 1 ? 'its first guess' : `its top ${lock.within}`}. `}{lock.why}{reading.open ? '' : ' More clean pages and a longer run help it notice.'}</p>
          </section>
        )}
      </div>
    </div>
  );
};
