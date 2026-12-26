import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { useCalm } from '../motion/index.js';
import { RAMP } from './colour.js';
import { LandscapeScene, Surface } from './scene.js';

/** A small sign over a place on the ground. */
export interface Sign { u: number; v: number; text: string; tone?: 'goal' | 'start' | 'quiet' }

export interface LandscapeViewProps {
  /** Short name for screen readers. */
  label: string;
  /** What there is to see, for people who cannot see it. */
  description: string;
  surface?: Surface;
  /** Bring your own scene to move the orb yourself. */
  scene?: LandscapeScene;
  /** Runs before every frame; `dt` is in seconds. */
  onFrame?: (scene: LandscapeScene, dt: number) => void;
  /** The player clicked the ground here. Without it, a click drops a marble that rolls downhill. */
  onPick?: (u: number, v: number) => void;
  signs?: ReadonlyArray<Sign>;
  /** A number that follows the orb. */
  orbText?: (scene: LandscapeScene) => string;
  className?: string;
  children?: React.ReactNode;
}

const LEGEND = { background: `linear-gradient(90deg, ${RAMP.join(', ')})` };

export const LandscapeView: React.FC<LandscapeViewProps> = (props) => {
  const { label, description, surface, signs = [], orbText, className = '', children } = props;
  const own = useMemo(() => new LandscapeScene(), []);
  const scene = props.scene ?? own;
  const calm = useCalm();
  const id = useId();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const signRefs = useRef<Array<HTMLSpanElement | null>>([]);
  const orbRef = useRef<HTMLElement>(null);
  const lowRef = useRef<HTMLSpanElement>(null);
  const highRef = useRef<HTMLSpanElement>(null);
  const now = useRef(props);
  now.current = props;
  const [drawable, setDrawable] = useState(true);

  useEffect(() => { scene.calm = calm; scene.dirty = true; }, [scene, calm]);
  useEffect(() => { if (surface) scene.setSurface(surface); }, [scene, surface]);

  useEffect(() => {
    const canvas = canvasRef.current!;
    const start = (): void => {
      try { setDrawable(scene.attach(canvas)); } catch (err) { console.warn(err); scene.lost(); setDrawable(false); }
    };
    start();
    const lost = (e: Event): void => { e.preventDefault(); scene.lost(); };
    canvas.addEventListener('webglcontextlost', lost);
    canvas.addEventListener('webglcontextrestored', start);

    let request = 0, last = 0, seen = true;
    const put = (el: HTMLElement | null, at: { x: number; y: number }): void => {
      if (el) el.style.transform = `translate(${(at.x * canvas.clientWidth).toFixed(1)}px, ${(at.y * canvas.clientHeight).toFixed(1)}px) translate(-50%, -100%)`;
    };
    const write = (el: HTMLElement | null, text: string): void => { if (el && el.textContent !== text) el.textContent = text; };
    const tick = (time: number): void => {
      request = requestAnimationFrame(tick);
      const dt = last ? Math.min(0.1, (time - last) / 1000) : 0;
      last = time;
      now.current.onFrame?.(scene, dt);
      if (!scene.frame(dt)) return;
      now.current.signs?.forEach((s, i) => put(signRefs.current[i], scene.screen(s.u, s.v, undefined, 0.2)));
      if (now.current.orbText && orbRef.current) {
        write(orbRef.current, now.current.orbText(scene));
        put(orbRef.current, scene.screen(scene.orb.u, scene.orb.v, scene.orb.loss, 0.2 + scene.orb.lift));
      }
      const { lo, hi } = scene.range();
      const digits = hi - lo < 5 ? 1 : 0;
      write(lowRef.current, Math.max(0, lo).toFixed(digits));
      write(highRef.current, hi.toFixed(digits));
    };
    const run = (): void => {
      cancelAnimationFrame(request);
      last = 0;
      if (seen && !document.hidden) request = requestAnimationFrame(tick);
    };
    const watcher = new IntersectionObserver(([entry]) => { seen = entry.isIntersecting; run(); });
    watcher.observe(canvas);
    const sizes = new ResizeObserver(() => { scene.dirty = true; });
    sizes.observe(canvas);
    document.addEventListener('visibilitychange', run);

    // React listens to the wheel passively, so it could not keep the page still.
    const wheel = (e: WheelEvent): void => { if (scene.zoom(Math.exp(-e.deltaY * 0.0012))) e.preventDefault(); };
    canvas.addEventListener('wheel', wheel, { passive: false });
    run();
    return () => {
      cancelAnimationFrame(request);
      watcher.disconnect();
      sizes.disconnect();
      document.removeEventListener('visibilitychange', run);
      canvas.removeEventListener('webglcontextlost', lost);
      canvas.removeEventListener('webglcontextrestored', start);
      canvas.removeEventListener('wheel', wheel);
      scene.detach();
    };
  }, [scene]);

  const choose = (u: number, v: number): void => { if (now.current.onPick) now.current.onPick(u, v); else scene.drop(u, v); };
  const drag = useRef<{ x: number; y: number; far: number } | null>(null);

  const key = (e: React.KeyboardEvent): void => {
    const [x, y] = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] } as Record<string, [number, number]>)[e.key] ?? [0, 0];
    if (x || y) {
      if (e.shiftKey) choose(Math.min(0.98, Math.max(0.02, scene.orb.u + x * 0.04)), Math.min(0.98, Math.max(0.02, scene.orb.v + y * 0.04)));
      else scene.turn(x * 0.12, -y * 0.08);
    } else if (e.key === '+' || e.key === '=') scene.zoom(1.12);
    else if (e.key === '-') scene.zoom(1 / 1.12);
    else if (e.key === 'Home') scene.home();
    else return;
    e.preventDefault();
    e.stopPropagation(); // the game walks with the same keys
  };

  return (
    <div className={`na-landscape ${className}`}>
      <canvas
        ref={canvasRef} tabIndex={0} role="application" aria-label={label} aria-describedby={id} onKeyDown={key}
        onPointerDown={(e) => { if (e.button) return; e.currentTarget.setPointerCapture(e.pointerId); drag.current = { x: e.clientX, y: e.clientY, far: 0 }; }}
        onPointerMove={(e) => {
          const from = drag.current;
          if (!from) return;
          const dx = e.clientX - from.x, dy = e.clientY - from.y;
          from.far += Math.abs(dx) + Math.abs(dy);
          from.x = e.clientX; from.y = e.clientY;
          if (from.far > 5) scene.turn(-dx * 0.007, dy * 0.005);
        }}
        onPointerCancel={() => { drag.current = null; }}
        onPointerUp={(e) => {
          const click = drag.current && drag.current.far <= 5;
          drag.current = null;
          if (!click) return;
          const box = e.currentTarget.getBoundingClientRect();
          const at = scene.pick((e.clientX - box.left) / box.width, (e.clientY - box.top) / box.height);
          if (at) choose(at.u, at.v);
        }}
      />
      <p id={id} className="na-landscape-hidden">{description} Arrow keys turn the view, plus and minus zoom, Shift with an arrow key moves the orb.</p>
      {!drawable && <p className="na-landscape-flat">This browser cannot draw the 3D map. The numbers are still real.</p>}
      {drawable && signs.map((s, i) => <span key={i} ref={(el) => { signRefs.current[i] = el; }} className="na-landscape-sign" data-tone={s.tone} aria-hidden="true">{s.text}</span>)}
      {drawable && orbText && <b ref={orbRef} className="na-landscape-sign" data-tone="orb" aria-hidden="true" />}
      <div className="na-landscape-legend" aria-hidden="true">Loss <span ref={lowRef} /><i style={LEGEND} /><span ref={highRef} /></div>
      {children}
    </div>
  );
};
