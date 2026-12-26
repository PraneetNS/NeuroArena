/** Springs something in from one side when `show` turns on, and out again when it turns off. Needs a MotionRoot above it. */
import React from 'react';
import { AnimatePresence } from 'motion/react';
import * as m from 'motion/react-m';
import { spring } from '../motion/index.js';

const FROM = { top: { y: -24 }, bottom: { y: 20 }, left: { x: -28 }, right: { x: 28 } } as const;

export const Reveal: React.FC<{ show: boolean; from: keyof typeof FROM; className: string; role?: string; children: React.ReactNode }> = ({ show, from, children, ...rest }) => (
  <AnimatePresence>
    {show && (
      <m.div {...rest} initial={{ opacity: 0, ...FROM[from] }} animate={{ opacity: 1, x: 0, y: 0 }} exit={{ opacity: 0, ...FROM[from], transition: { duration: 0.12 } }} transition={spring.panel}>{children}</m.div>
    )}
  </AnimatePresence>
);
