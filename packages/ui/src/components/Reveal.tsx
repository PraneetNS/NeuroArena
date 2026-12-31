/** Reveals contextual UI with the shared motion budget. */
import React, { useLayoutEffect, useRef, useState } from 'react';
import { animateUI } from '../design/motion.js';
import { easings } from '../design/tokens.js';

const FROM = { top: '0 -8px', bottom: '0 8px', left: '-8px 0', right: '8px 0' } as const;

export const Reveal: React.FC<{ show: boolean; from: keyof typeof FROM; className: string; role?: string; children: React.ReactNode }> = ({ show, from, children, ...rest }) => {
  const element = useRef<HTMLDivElement>(null);
  const [keepOnExit, setKeepOnExit] = useState(show);

  useLayoutEffect(() => {
    const node = element.current;
    if (!node) return;
    if (show) {
      setKeepOnExit(true);
      // Keep the controls in place. The tint is the only thing that needs to move on entry.
      animateUI(node, { opacity: .65 }, { opacity: 1 }, { easing: easings.decelerate });
      return;
    }
    const exit = animateUI(node, { opacity: 1 }, { opacity: 0, translate: FROM[from] }, { leaving: true });
    if (!exit) { setKeepOnExit(false); return; }
    let current = true;
    const finish = () => { if (current) setKeepOnExit(false); };
    void exit.finished.then(finish, finish);
    return () => { current = false; exit.cancel(); };
  }, [show, from]);

  if (!show && !keepOnExit) return null;
  return <div {...rest} ref={element} inert={!show} aria-hidden={!show || undefined}>{children}</div>;
};
