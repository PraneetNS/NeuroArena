/** For plain DOM code and CSS-driven parts, which cannot use the `motion` library. */

/** A spring with a small overshoot, sampled for the Web Animations API. The same curve is --na-ease-spring in theme.css. */
export const SPRING_EASE = 'linear(0, 0.102, 0.314, 0.54, 0.732, 0.872, 0.962, 1.012, 1.034, 1.038, 1.033, 1.025, 1.016, 1.009, 1.004, 1.001, 1)';

const media = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;

/** True when the player asked for less motion, in the system or in the game (data-reduced-motion on <html>). */
export const isCalm = (): boolean => Boolean(media?.matches) || (typeof document !== 'undefined' && document.documentElement.dataset.reducedMotion === 'true');

export const watchCalm = (changed: () => void): (() => void) => {
  const observer = new MutationObserver(changed);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-reduced-motion'] });
  media?.addEventListener('change', changed);
  return () => { observer.disconnect(); media?.removeEventListener('change', changed); };
};

/** Plays a spring on `translate`, `scale` or `opacity`, which leave the element's own `transform` alone. */
export function springIn(el: Element, from: Keyframe, duration = 420): void {
  if (isCalm()) return;
  try {
    el.animate([from, {}], { duration, easing: SPRING_EASE });
  } catch {
    el.animate([from, {}], { duration: duration * 0.6, easing: 'ease-out' }); // browsers without linear()
  }
}
