/**
 * Shared spring physics. Everything that moves in the interface uses one of these, so panels,
 * chips and popups feel like parts of one machine. Animate only `transform` and `opacity`.
 */
import React, { useSyncExternalStore } from 'react';
import { LazyMotion, MotionConfig, domAnimation } from 'motion/react';
import type { Transition, Variants } from 'motion/react';
import { isCalm, watchCalm } from './ease.js';

export const spring = {
  /** Buttons, chips, slots. */
  snap: { type: 'spring', stiffness: 620, damping: 34, mass: 0.7 },
  /** Panels, drawers, modals. */
  panel: { type: 'spring', stiffness: 380, damping: 32, mass: 0.9 },
  /** Celebrations: overshoots on purpose. */
  bouncy: { type: 'spring', stiffness: 420, damping: 16, mass: 0.8 }
} as const satisfies Record<string, Transition>;

export const modalVariants: Variants = {
  // Everything in the panel must stay within half a button (14 px) of its final place: a slow first frame
  // can hold the panel at the start, and a click aimed there would otherwise land on the neighbour.
  hidden: { opacity: 0, y: 6, scale: 0.985 },
  shown: { opacity: 1, y: 0, scale: 1, transition: spring.panel },
  gone: { opacity: 0, y: 10, scale: 0.98, transition: { duration: 0.12 } }
};

export { SPRING_EASE, isCalm, springIn } from './ease.js';
export const useCalm = (): boolean => useSyncExternalStore(watchCalm, isCalm, () => false);

/** Wrap each React root that uses `m.*` elements (import `* as m from 'motion/react-m'`). Loads only the DOM animation features. */
export const MotionRoot: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <LazyMotion features={domAnimation} strict>
    <MotionConfig reducedMotion={useCalm() ? 'always' : 'never'} transition={spring.snap}>{children}</MotionConfig>
  </LazyMotion>
);
