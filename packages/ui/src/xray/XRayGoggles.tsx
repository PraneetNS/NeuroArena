/**
 * X-Ray Goggles: watch the model read a line one word at a time. Beams run from the words it looks
 * at to the one it is about to guess. Below them every attention head of every layer is a row of the
 * words read so far, brighter where that head is looking; pick one to see its beams alone.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as m from 'motion/react-m';
import { AttentionBeams, HeadPicker, visible } from '../beams/AttentionBeams.js';
import { HeadChoice, averageRows, headHue, strongestLinks } from '../beams/beamCore.js';
import { MotionRoot, modalVariants } from '../motion/index.js';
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
      const stops = [...panel.current.querySelectorAll<HTMLElement>('button:not([tabindex="-1"])')];
      if (!stops.length) return;
      const i = stops.indexOf(document.activeElement as HTMLElement);
      const next = e.shiftKey ? (i <= 0 ? stops.length - 1 : i - 1) : (i + 1) % stops.length;
      e.preventDefault();
      stops[next].focus();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);
  const [choice, setChoice] = useState<HeadChoice>({ layer: null, head: null });
  const heads = reading.attention[0]?.length ?? 1;
  // The word after the one being read is the one being guessed.
  const links = useMemo(
    () => strongestLinks(averageRows(reading.attention.map((layer) => layer.map((head) => head[at].slice(0, at + 1))), choice), at + 1),
    [reading, at, choice]
  );
  const best = reading.guesses[0];
  const words = [
    ...reading.tokens.map((text, i) => ({ id: reading.ids[i], text, state: i > at ? 'ahead' as const : undefined })),
    { id: best?.id ?? 0, text: finished ? ` ${best?.word ?? '?'}` : ' ?', state: finished ? undefined : 'ahead' as const }
  ];
  const need = lock.within === 1 ? 'its first guess' : `its top ${lock.within}`;

  return (
    <MotionRoot>
      <div className="na-goggles" role="dialog" aria-modal="true" aria-label="X-Ray Goggles" data-testid="xray">
        <m.div className="na-goggles-panel" ref={panel} variants={modalVariants} initial="hidden" animate="shown">
          <header>
            <div>
              <h3>X-Ray Goggles</h3>
              <p>Lock {lockIndex + 1}: {modelName} reads the line. The missing word must be {lock.within === 1 ? need : `in ${need} guesses`}.</p>
            </div>
            <button className="na-button na-button--secondary na-button--sm" onClick={onClose} autoFocus>Take them off</button>
          </header>
          <AttentionBeams className="na-goggles-line" tokens={words} to={at + 1} links={links} hue={headHue(choice.head, heads)} />
          <div className="na-goggles-bar">
            <HeadPicker layers={reading.attention.length} heads={heads} choice={choice} onChoose={setChoice} />
            <p>{finished ? 'It has read the whole line.' : <>Reading “{visible(reading.tokens[at].trim())}” to guess the next word.</>}</p>
          </div>
          <div className="na-goggles-heads">
            {reading.attention.map((layer, l) => (
              <div key={l}>
                <span>Layer {l + 1}</span>
                {layer.map((head, h) => {
                  const row = head[at].slice(0, at + 1);
                  const top = row.indexOf(Math.max(...row));
                  const on = choice.layer === l && choice.head === h;
                  return (
                    <button
                      key={h} type="button" aria-pressed={on} style={{ '--beam': `hsl(${headHue(h, heads)} 90% 74%)` } as React.CSSProperties}
                      title={`Layer ${l + 1}, head ${h + 1}: ${on ? 'back to all heads' : 'show only its beams'}`}
                      aria-label={`Layer ${l + 1}, head ${h + 1}: looks most at “${reading.tokens[top].trim()}”`}
                      onClick={() => setChoice(on ? { layer: null, head: null } : { layer: l, head: h })}
                    >
                      {row.map((v, k) => <i key={k} style={{ '--w': v } as React.CSSProperties}>{k === top ? visible(reading.tokens[k].trim()) : ''}</i>)}
                    </button>
                  );
                })}
              </div>
            ))}
          </div>
          <p className="na-goggles-note">Each box is one attention head. Brighter cells are the words it looks at; the brightest is named. Pick a box to see only its beams.</p>
          {finished && (
            <section className="na-xray-verdict" data-open={reading.open}>
              <h4>{reading.open ? `The lock opens: “${lock.answer}”` : `The lock stays shut. It wanted “${lock.answer}”.`}</h4>
              <ol>{reading.guesses.map((g) => <li key={g.word} data-answer={g.word === lock.answer}><b>{g.word}</b><i style={{ width: `${(g.p / reading.guesses[0].p) * 100}%` }} /><small>{(g.p * 100).toFixed(1)}%</small></li>)}</ol>
              <p>{`Your model ranks “${lock.answer}” number ${reading.rank} among the words it knows; this lock needs ${need}. `}{lock.why}{reading.open ? '' : ' More clean pages and a longer run help it notice.'}</p>
            </section>
          )}
        </m.div>
      </div>
    </MotionRoot>
  );
};
