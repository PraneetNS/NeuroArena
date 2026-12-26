import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { LandscapeView, Sign } from './LandscapeView.js';
import { LandscapeScene, surfaceOf } from './scene.js';
import { extent } from './field.js';
import { contourStep } from './colour.js';
import { DOTS, Descent, GOAL, RIDGE, descend, drawnAt, guess, problemField, solved, startDescent } from './problem.js';

export interface LandscapeLabProps {
  /** The deepest valley was reached from the far ridge. Called once. */
  onSolved?: () => void;
  className?: string;
}

const SIGNS: Sign[] = [{ ...RIDGE, text: 'Far ridge', tone: 'start' }, { ...GOAL, text: 'Deepest valley', tone: 'goal' }];
/** The slider is a power of ten, because useful learning rates are. */
const rate = (slider: number): number => 10 ** slider;

const WAVE = { w: 190, h: 92, reach: 2.1 };
const waveX = (x: number): number => (x / WAVE.reach / 2 + 0.5) * WAVE.w;
const waveY = (y: number): number => WAVE.h / 2 - y * 34;
const wavePath = (d: Descent): string => Array.from({ length: 64 }, (_, i) => {
  const x = (i / 63) * 2 * WAVE.reach - WAVE.reach;
  return `${i ? 'L' : 'M'}${waveX(x).toFixed(1)} ${waveY(guess(d.w, x)).toFixed(1)}`;
}).join('');

function verdict(d: Descent, momentum: number): { text: string; tone: 'low' | 'high' | 'plain' } {
  if (d.state === 'gone') return { text: 'It flew off the map: the steps were too big. Try a smaller learning rate.', tone: 'high' };
  if (d.state === 'settled') {
    if (!solved(d)) return { text: `Stuck in a shallow valley at loss ${d.loss.toFixed(2)}. The ground is flat here, so it sees no reason to move. ${momentum < 0.5 ? 'What if it were heavier?' : 'Try other settings.'}`, tone: 'high' };
    return d.fromRidge
      ? { text: `Deepest valley, from the far ridge, in ${d.step} steps. Momentum carried the orb through the dip that traps a slow one.`, tone: 'low' }
      : { text: 'Deepest valley! It started close by, though. Can you get there from the far ridge?', tone: 'low' };
  }
  if (d.state === 'moving' && d.step >= 120 && Math.hypot(...d.velocity) < 0.006) return { text: 'It crawls: the steps are tiny. A larger learning rate would get there sooner.', tone: 'plain' };
  if (d.state === 'moving') return { text: 'Every step goes downhill from where the orb stands. It cannot see the whole map.', tone: 'plain' };
  return { text: 'Press Roll, or click the map to drop the orb somewhere else. Drag to look around.', tone: 'plain' };
}

export const LandscapeLab: React.FC<LandscapeLabProps> = ({ onSolved, className = '' }) => {
  const id = useId();
  const scene = useMemo(() => new LandscapeScene(), []);
  const surface = useMemo(() => {
    const field = problemField(), { lo, hi } = extent(field.values);
    return surfaceOf(field, lo, hi, contourStep(hi - lo, 18));
  }, []);
  const [slider, setSlider] = useState(Math.log10(0.05));
  const [momentum, setMomentum] = useState(0);
  const [running, setRunning] = useState(false);
  const [won, setWon] = useState(false);
  /** Re-renders the few words that depend on the state of the run. */
  const [, say] = useState('');
  const run = useRef<Descent>(startDescent(RIDGE.u, RIDGE.v));
  const live = useRef({ slider, momentum, running, onSolved, won });
  live.current = { slider, momentum, running, onSolved, won };
  /** The jump being drawn, from the last weights to the present ones. */
  const jump = useRef({ u: 0, v: 0, far: 0, t: 1, seconds: 0.03 });
  const lossRef = useRef<HTMLElement>(null), stepRef = useRef<HTMLElement>(null), slopeRef = useRef<HTMLElement>(null), waveRef = useRef<SVGPathElement>(null);

  const paint = (): void => {
    const d = run.current;
    lossRef.current!.textContent = d.loss.toFixed(3);
    stepRef.current!.textContent = String(d.step);
    slopeRef.current!.textContent = d.slope.toFixed(3);
    waveRef.current!.setAttribute('d', wavePath(d));
    say(verdict(d, live.current.momentum).text);
  };
  const drop = (u: number, v: number): void => {
    run.current = startDescent(u, v);
    jump.current.t = 1;
    setRunning(false);
    scene.trail.clear();
    scene.marks.clear();
    scene.place(u, v);
    scene.trace();
    scene.marks.add(u, scene.orb.loss, v, 0.9);
    paint();
  };
  const step = (): void => {
    const d = run.current, from = drawnAt(d.w);
    descend(d, rate(live.current.slider), live.current.momentum);
    const to = drawnAt(d.w), far = Math.hypot(to.u - from.u, to.v - from.v);
    // Big jumps take longer to draw, so the eye can follow them.
    jump.current = { ...from, far, t: 0, seconds: Math.min(0.34, 0.03 + far * 0.9) };
    if (d.state === 'settled' || d.state === 'gone') setRunning(false);
    if (solved(d) && d.fromRidge && !live.current.won) { live.current.won = true; setWon(true); live.current.onSolved?.(); }
    paint();
  };

  useEffect(() => {
    scene.setSurface(surface);
    drop(RIDGE.u, RIDGE.v);
  }, [scene, surface]);

  const onFrame = (s: LandscapeScene, dt: number): void => {
    const j = jump.current;
    if (j.t >= 1) {
      if (!live.current.running) return;
      step();
    }
    const next = jump.current, to = drawnAt(run.current.w);
    next.t = s.calm ? 1 : Math.min(1, next.t + dt / next.seconds);
    const u = next.u + (to.u - next.u) * next.t, v = next.v + (to.v - next.v) * next.t;
    // A long step does not touch the ground in between, so the orb hops.
    s.place(u, v, undefined, next.far > 0.05 ? 4 * next.t * (1 - next.t) * next.far * 0.7 : 0);
    s.trace();
    if (next.t >= 1 && next.far > 0.004) s.marks.add(to.u, s.orb.loss, to.v, 0.9);
  };

  const d = run.current, over = d.state === 'settled' || d.state === 'gone', news = verdict(d, momentum);
  const go = (): void => {
    if (over) drop(RIDGE.u, RIDGE.v);
    setRunning(!running);
  };
  return (
    <section className={`na-landlab ${className}`} aria-label="Gradient descent, hands on">
      <p className="na-landlab-goal" data-done={won}><b>{won ? 'Solved' : 'Goal'}</b> Reach the deepest valley from the far ridge.</p>
      <LandscapeView
        scene={scene} signs={SIGNS} onFrame={onFrame} onPick={drop} label="Loss map of a model with two weights"
        description="A hilly map with a shallow valley near the far ridge, the deepest valley in the middle, and another shallow one on the far side. The orb is a model; its height is its loss."
      >
        <div className="na-landscape-stats">
          <span data-tone="token">Loss <b ref={lossRef} /></span>
          <span>Step <b ref={stepRef} /></span>
          <span data-tone="weight">Slope <b ref={slopeRef} /></span>
        </div>
        <figure className="na-landlab-wave">
          <svg viewBox={`0 0 ${WAVE.w} ${WAVE.h}`} role="img" aria-label="The model's wave and the six dots it should pass through">
            <line x1="0" x2={WAVE.w} y1={WAVE.h / 2} y2={WAVE.h / 2} />
            <path ref={waveRef} />
            {DOTS.map((p) => <circle key={p.x} cx={waveX(p.x)} cy={waveY(p.y)} r="3.4" />)}
          </svg>
          <figcaption>The model's wave should hit all six dots</figcaption>
        </figure>
      </LandscapeView>
      <p className="na-landlab-news" data-tone={news.tone} role="status">{news.text}</p>
      <div className="na-landlab-controls">
        <label htmlFor={`${id}r`}>
          <span>Learning rate <b>{rate(slider) < 0.1 ? rate(slider).toFixed(3) : rate(slider).toFixed(2)}</b></span>
          <input id={`${id}r`} className="na-slider-input" type="range" min={-2.7} max={0.4} step={0.05} value={slider} aria-valuetext={rate(slider).toFixed(3)} onChange={(e) => setSlider(Number(e.target.value))} />
          <small><i>crawls</i><i>flies off</i></small>
        </label>
        <label htmlFor={`${id}m`}>
          <span>Momentum <b>{momentum.toFixed(2)}</b></span>
          <input id={`${id}m`} className="na-slider-input" type="range" min={0} max={0.95} step={0.05} value={momentum} onChange={(e) => setMomentum(Number(e.target.value))} />
          <small><i>light</i><i>heavy</i></small>
        </label>
        <div className="na-landlab-buttons">
          <button className="na-button na-button--primary na-button--md" onClick={go}>{running ? 'Pause' : over ? 'Roll again' : 'Roll'}</button>
          <button className="na-button na-button--secondary na-button--md" disabled={running || over} onClick={step}>Step</button>
          <button className="na-button na-button--ghost na-button--md" onClick={() => drop(RIDGE.u, RIDGE.v)}>Far ridge</button>
        </div>
      </div>
      <p className="na-landlab-note">This model has two weights: one squeezes a wave (left to right), one slides it sideways (front to back). Every loss and slope here is computed exactly. Your own model does the same with many thousands of weights.</p>
    </section>
  );
};
