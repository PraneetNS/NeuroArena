/**
 * Small rewards on top of everything: floating amounts, confetti, sparks, an edge glow, a nudge.
 * Plain DOM, so the 3D world and React panels can both use it. It never takes a click.
 */
import { tokenColor } from '@na/ml-core';
import { isCalm } from '../motion/index.js';
import { FlashGate, MAX_PARTICLES, ParticlePool, POPUP_MS, PopupBook, type JuiceTone, type Popup } from './juiceCore.js';

export type { JuiceTone } from './juiceCore.js';
/** Pixels in the window, as in a pointer event's clientX and clientY. */
export type JuiceSpot = { x: number; y: number } | 'centre';

export interface Juice {
  /** "+128 tokens" rises from the spot. Quick repeats there count up in one popup. */
  popup(text: string, at?: JuiceSpot, tone?: JuiceTone): void;
  /** power 0.5 is a puff, 1 a party, 2 a finale. */
  confetti(options?: { x?: number; y?: number; power?: number; colours?: string[] }): void;
  sparks(options?: { x?: number; y?: number; count?: number; colours?: string[] }): void;
  /** A soft glow at the screen edges. Extra calls within half a second are ignored. */
  flash(tone?: JuiceTone): void;
  /** strength 0..1. Shake a panel, not <body>: that would move everything fixed to the window. */
  shake(element: HTMLElement, strength?: number): void;
  /** For weak computers. 0 turns particles off. */
  setParticleLimit(limit: number): void;
  destroy(): void;
}

// Springs as CSS easing: past the target, a little back, rest.
const POP = 'cubic-bezier(0.3, 1.9, 0.5, 1)';
const TOKEN_COLOURS = Array.from({ length: 24 }, (_, id) => tokenColor(id));

/** Pass document.body, or another element that is not transformed. */
export function createJuice(container: HTMLElement = document.body): Juice {
  const layer = document.createElement('div');
  layer.className = 'na-juice';
  layer.setAttribute('aria-hidden', 'true'); // decoration: the game says the same in text elsewhere
  const canvas = document.createElement('canvas');
  const glow = document.createElement('div');
  glow.className = 'na-juice-glow';
  layer.append(glow, canvas);
  container.append(layer);

  const book = new PopupBook();
  const gate = new FlashGate();
  const pool = new ParticlePool();
  const popups = new Map<number, { box: HTMLElement; label: HTMLElement }>();
  let expiry: ReturnType<typeof setTimeout> | undefined;
  let frame = 0;
  let last = 0;

  const remove = (p: Popup, fadeMs: number): void => {
    const el = popups.get(p.id);
    popups.delete(p.id);
    if (el) el.box.animate({ opacity: 0 }, { duration: fadeMs, fill: 'forwards' }).onfinish = () => el.box.remove();
  };
  const scheduleExpiry = (): void => {
    clearTimeout(expiry);
    if (book.live.length === 0) return;
    const next = Math.min(...book.live.map((p) => p.until));
    expiry = setTimeout(() => {
      for (const p of book.expire(performance.now())) remove(p, 260);
      scheduleExpiry();
    }, Math.max(0, next - performance.now()) + 5);
  };

  const context = canvas.getContext('2d');
  const draw = (now: number): void => {
    if (!context) return;
    // A tab that was in the background must not jump ahead by seconds.
    pool.step(Math.min(0.04, (now - last) / 1000));
    last = now;
    const scale = canvas.width / innerWidth;
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.clearRect(0, 0, canvas.width, canvas.height);
    for (let i = 0; i < pool.alive; i++) {
      const p = pool.items[i];
      const left = p.life / p.maxLife;
      context.globalAlpha = Math.min(1, left * 2.5);
      if (p.spark) {
        context.setTransform(scale, 0, 0, scale, 0, 0);
        context.strokeStyle = p.colour;
        context.lineWidth = p.size;
        context.beginPath();
        context.moveTo(p.x, p.y);
        context.lineTo(p.x - p.vx * 0.045, p.y - p.vy * 0.045);
        context.stroke();
      } else {
        // Token blocks that tumble: the squeeze looks like a turn in depth.
        const c = Math.cos(p.turn) * scale, s = Math.sin(p.turn) * scale, squeeze = 0.35 + 0.65 * Math.abs(Math.cos(p.turn * 1.7));
        context.setTransform(c, s, -s * squeeze, c * squeeze, p.x * scale, p.y * scale);
        context.fillStyle = p.colour;
        context.fillRect(-p.size / 2, -p.size / 2, p.size, p.size);
      }
    }
    frame = pool.alive > 0 ? requestAnimationFrame(draw) : 0;
    if (!frame) canvas.style.display = 'none'; // an empty full-screen canvas still costs the compositor
  };
  const burst = (count: number, x: number, y: number, spark: boolean, colours: string[], power: number): void => {
    if (isCalm() || !context || pool.cap === 0) return;
    pool.burst(Math.round(count), x, y, spark, colours.length ? colours : TOKEN_COLOURS, power, Math.random);
    if (frame) return;
    const ratio = Math.min(devicePixelRatio, 1.5); // sharp enough for confetti, half the pixels of a 2x screen
    canvas.width = Math.round(innerWidth * ratio);
    canvas.height = Math.round(innerHeight * ratio);
    canvas.style.display = 'block';
    last = performance.now();
    frame = requestAnimationFrame(draw);
  };

  return {
    popup(text, at = 'centre', tone = 'token') {
      const { x, y } = at === 'centre' ? { x: innerWidth / 2, y: innerHeight * 0.42 } : at;
      const { popup, merged, dropped } = book.add(text, x, y, tone, performance.now());
      for (const p of dropped) remove(p, 80);
      let el = popups.get(popup.id);
      if (!el) {
        const box = document.createElement('div');
        const label = document.createElement('b');
        box.className = 'na-juice-popup';
        box.dataset.tone = tone;
        box.append(label);
        layer.append(box);
        el = { box, label };
        popups.set(popup.id, el);
      }
      el.label.textContent = popup.text;
      // Keep the whole label on the screen, also for something collected at its edge.
      const half = el.label.offsetWidth / 2 + 8;
      el.box.style.left = `${Math.max(half, Math.min(layer.clientWidth - half, popup.x))}px`;
      el.box.style.top = `${Math.max(76, Math.min(innerHeight - 24, popup.y))}px`;
      if (isCalm()) {
        if (!merged) el.box.animate({ opacity: [0, 1] }, { duration: 160 });
      } else {
        // The number swells a little more with each repeat, up to a point.
        const from = merged ? 1.12 + Math.min(popup.count, 10) * 0.015 : 0.4;
        el.label.animate({ transform: [`scale(${from})`, 'scale(1)'] }, { duration: merged ? 160 : 320, easing: merged ? 'ease-out' : POP });
        if (!merged) {
          el.box.animate({ opacity: [0, 1] }, { duration: 90 });
          el.box.animate({ transform: ['translateY(0)', 'translateY(-44px)'] }, { duration: POPUP_MS, easing: 'cubic-bezier(0.15, 0.8, 0.3, 1)', fill: 'forwards' });
        }
      }
      scheduleExpiry();
    },
    confetti({ x = innerWidth / 2, y = innerHeight * 0.45, power = 1, colours = [] } = {}) {
      const p = Math.max(0.2, Math.min(2, power));
      burst(90 * p, x, y, false, colours, 0.65 + p * 0.35);
    },
    sparks({ x = innerWidth / 2, y = innerHeight / 2, count = 18, colours = [] } = {}) {
      burst(count, x, y, true, colours, 1);
    },
    flash(tone = 'token') {
      if (isCalm() || !gate.allow(performance.now())) return;
      glow.dataset.tone = tone;
      glow.animate({ opacity: [0, 1, 0] }, { duration: 380, easing: 'ease-out' });
    },
    shake(element, strength = 0.5) {
      if (isCalm()) return;
      const d = 1 + Math.max(0, Math.min(1, strength)) * 6;
      // Added to the element's own transform, so a panel placed with one stays where it is.
      const moves = [[0, 0], [-1, 0.4], [0.8, -0.5], [-0.5, 0.3], [0.25, -0.1], [0, 0]];
      element.animate({ transform: moves.map(([mx, my]) => `translate(${mx * d}px, ${my * d}px)`) }, { duration: 300, easing: 'ease-out', composite: 'add' });
    },
    setParticleLimit(limit) { pool.cap = Math.max(0, Math.min(MAX_PARTICLES, limit)); },
    destroy() {
      clearTimeout(expiry);
      cancelAnimationFrame(frame);
      layer.remove();
    }
  };
}
