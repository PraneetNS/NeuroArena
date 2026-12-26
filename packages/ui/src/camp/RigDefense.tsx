/** Keep the GPU rig cool while your model trains: click the sparks in its vents, vent it with Space. */
import React, { useEffect, useRef, useState } from 'react';
import { OVERHEAT_AT, RigHeat, VENT_COOLDOWN } from './rigHeat.js';

export interface RigDefenseProps {
  /** Measured training speed right now. */
  tokensPerSec: number;
  running: boolean;
  onOverheat: (on: boolean) => void;
  onSound?: (kind: 'spark' | 'vent' | 'overheat' | 'cooled') => void;
}

export const RigDefense: React.FC<RigDefenseProps> = ({ tokensPerSec, running, onOverheat, onSound }) => {
  const rig = useRef(new RigHeat());
  const latest = useRef({ tokensPerSec, running, onOverheat, onSound });
  latest.current = { tokensPerSec, running, onOverheat, onSound };
  const [, redraw] = useState(0);
  const bump = (): void => redraw((n) => (n + 1) % 1e6);
  /** Said once by screen readers when the rig overheats or recovers. */
  const [announce, setAnnounce] = useState('');

  useEffect(() => {
    let last = performance.now();
    let frame = 0;
    let drawn = 0;
    const tick = (now: number): void => {
      const dt = Math.min(0.25, (now - last) / 1000);
      last = now;
      const { running: on, tokensPerSec: speed } = latest.current;
      if (on && rig.current.update(dt, speed)) {
        latest.current.onOverheat(rig.current.overheated);
        latest.current.onSound?.(rig.current.overheated ? 'overheat' : 'cooled');
        setAnnounce(rig.current.overheated ? 'The rig overheated. Training has slowed to a third of its speed.' : 'The rig has cooled. Training is back to full speed.');
        drawn = 0;
      }
      // The heat changes every frame, but ten redraws a second are enough for the gauge.
      if (now - drawn > 100) { drawn = now; bump(); }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    const onKey = (e: KeyboardEvent): void => {
      const t = e.target as HTMLElement | null;
      if (e.code !== 'Space' || !latest.current.running || (t && /^(INPUT|TEXTAREA|SELECT|BUTTON)$/.test(t.tagName))) return;
      e.preventDefault();
      if (rig.current.vent()) { latest.current.onSound?.('vent'); bump(); }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('keydown', onKey);
      if (rig.current.overheated) latest.current.onOverheat(false); // never leave training slowed down
    };
  }, []);

  const r = rig.current;
  const share = Math.min(1, r.heat / OVERHEAT_AT);
  return (
    <section className="na-hud-panel na-rig" data-hot={r.overheated} aria-label="Your GPU rig" data-testid="rig">
      <header>
        <b>Your GPU rig</b>
        <span data-testid="rig-temp">{r.celsius} °C</span>
      </header>
      <div className="na-rig-meter" role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(share * 100)} aria-label="Heat">
        <i style={{ width: `${share * 100}%`, backgroundSize: `${100 / Math.max(share, 0.01)}% 100%` }} />
      </div>
      <div className="na-rig-vents">
        {r.sparks.map((on, i) => (
          <button
            key={i} className="na-rig-vent" data-spark={on} aria-label={on ? `Clear the spark in vent ${i + 1}` : `Vent ${i + 1}, no spark`} aria-disabled={!on} tabIndex={on ? 0 : -1}
            onClick={() => { if (running && r.clearSpark(i)) { latest.current.onSound?.('spark'); bump(); } }}
          >
            {on ? '✦' : ''}
          </button>
        ))}
      </div>
      <button className="na-chip" disabled={!running || r.ventReadyIn > 0} onClick={(e) => { (e.currentTarget as HTMLButtonElement).blur(); if (r.vent()) { latest.current.onSound?.('vent'); bump(); } }}>
        {r.ventReadyIn > 0 ? `Vent ready in ${Math.ceil(r.ventReadyIn)} s` : 'Vent [Space]'}
      </button>
      <p>
        {r.overheated
          ? 'Overheated! The rig has slowed to a third of its speed to cool down, so training takes longer.'
          : `Training heats the rig. Click sparks in the vents, and vent it every ${VENT_COOLDOWN} s.`}
      </p>
      <span className="na-sr-only" role="status" aria-live="polite">{announce}</span>
    </section>
  );
};
