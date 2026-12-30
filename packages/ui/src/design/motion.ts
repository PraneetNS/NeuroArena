import { useSyncExternalStore } from 'react';
import { isCalm, watchCalm } from '../motion/ease.js';
import { animationLimits, durations, easings } from './tokens.js';

type Tier = 'ultra-low' | 'low' | 'medium' | 'high';
const tier = (): Tier => (typeof document === 'undefined' ? undefined : document.documentElement.dataset.uiTier as Tier | undefined) ?? 'ultra-low';
const settings = {
  reduced: { moving: false, enhanced: false, duration: durations.instant },
  low: { moving: true, enhanced: false, duration: durations.quick },
  high: { moving: true, enhanced: true, duration: durations.base }
} as const;

export const motionSettings = () => isCalm() ? settings.reduced : tier() === 'high' || tier() === 'medium' ? settings.high : settings.low;

function subscribe(listener: () => void): () => void {
  const stopCalm = watchCalm(listener);
  const observer = new MutationObserver(listener);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-ui-tier'] });
  return () => { stopCalm(); observer.disconnect(); };
}

export function useMotion() {
  return useSyncExternalStore(subscribe, motionSettings, () => settings.reduced);
}

const active = new Set<Animation>();
const byElement = new WeakMap<Element, Animation>();

/** Limits transient animations that use shared choreography and releases their layers on completion. */
export function animateUI(
  element: Element,
  from: Keyframe,
  to: Keyframe,
  { duration = motionSettings().duration, easing = easings.decelerate, leaving = false, delay = 0 }: {
    duration?: number;
    delay?: number;
    easing?: string;
    leaving?: boolean;
  } = {}
): Animation | undefined {
  const tracedAt = document.documentElement.dataset.traceInterface === 'true' ? performance.now() : undefined;
  const running = byElement.get(element);
  if (running) { running.cancel(); active.delete(running); }
  if (active.size >= animationLimits.concurrent || !element.animate) return;
  const { moving, enhanced } = motionSettings();
  const frame = ({ opacity, scale, translate }: Keyframe): Keyframe => ({
    ...(opacity === undefined ? {} : { opacity }),
    ...(moving && scale !== undefined ? { scale } : {}),
    ...(enhanced && translate !== undefined ? { translate } : {})
  });
  const animation = element.animate([frame(from), frame(to)], {
    duration: moving ? duration : durations.instant,
    easing: moving && CSS.supports('animation-timing-function', easing) ? easing : 'ease-out',
    delay: moving ? delay : 0,
    fill: leaving ? 'forwards' : delay ? 'backwards' : 'none'
  });
  byElement.set(element, animation);
  active.add(animation);
  const release = () => {
    active.delete(animation);
    if (byElement.get(element) === animation) byElement.delete(element);
  };
  void animation.finished.then(release, release);
  if (tracedAt !== undefined) performance.measure('na:ui-animation', { start: tracedAt, end: performance.now() });
  return animation;
}

export function springUI(element: Element, from: Keyframe): void {
  animateUI(element, from, {}, { easing: easings.spring });
}

/** Lines appear one after another, and the last lands like a stamp. For verdicts and other results worth a pause. */
export function revealResult(lines: readonly Element[], step = durations.slow): void {
  lines.slice(0, animationLimits.staggered).forEach((element, index, shown) => {
    const last = index === shown.length - 1;
    animateUI(element, last ? { opacity: 0, scale: 1.18 } : { opacity: 0 }, last ? { opacity: 1, scale: 1 } : { opacity: 1 },
      { delay: index * step, easing: last ? easings.spring : easings.decelerate, ...(last ? { duration: durations.slow } : {}) });
  });
}
