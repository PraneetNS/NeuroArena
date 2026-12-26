/**
 * Bit, the lab robot. The state machine decides what it feels; this file only draws it.
 * Springs move it from pose to pose, CSS keyframes do the endless loops (breathing, typing, steam).
 */
import React, { useEffect, useRef, useSyncExternalStore } from 'react';
import { useMotionValue, useSpring } from 'motion/react';
import * as m from 'motion/react-m';
import { tokenColor } from '@na/ml-core';
import { MotionRoot, spring, useCalm } from '../motion/index.js';
import type { MascotState } from './mascotMachine.js';
import type { MascotStore, MascotView } from './mascotStore.js';

export interface MascotProps {
  state: MascotState;
  /** Height in pixels. Under 100 the lines get thicker and small details go. */
  size?: number;
  /** What it says now, in a bubble. */
  speech?: string | null;
  bubble?: 'above' | 'left' | 'right';
  /** 0..1, training speed: the core beats and the hands type faster. */
  energy?: number;
  lowLoss?: boolean;
}

/** Degrees and pixels in the drawing. Arms: 0 hangs down, positive is raised outwards, negative reaches in front. */
interface Pose { y: number; lean: number; head: number; headY: number; left: number; right: number; antenna: number }
const POSES: Record<MascotState, Pose> = {
  idle: { y: 0, lean: 0, head: 0, headY: 0, left: 14, right: 14, antenna: 0 },
  curious: { y: -2, lean: 4, head: 13, headY: -2, left: 16, right: 118, antenna: 14 },
  collecting: { y: -4, lean: 0, head: 0, headY: -3, left: 62, right: 62, antenna: -8 },
  working: { y: 2, lean: 0, head: 0, headY: 5, left: -12, right: -12, antenna: 6 },
  overheating: { y: 2, lean: 0, head: -4, headY: 2, left: 128, right: 128, antenna: -20 },
  dizzy: { y: 5, lean: -7, head: 15, headY: 4, left: 40, right: 4, antenna: 34 },
  celebrating: { y: -8, lean: 0, head: -5, headY: -4, left: 134, right: 134, antenna: 0 },
  sleepy: { y: 9, lean: 0, head: 11, headY: 10, left: 4, right: 4, antenna: 48 },
  sad: { y: 8, lean: 0, head: -7, headY: 9, left: 2, right: 2, antenna: -62 }
};

const NAMES: Record<MascotState, string> = {
  idle: 'waiting', curious: 'curious', collecting: 'collecting tokens', working: 'training', overheating: 'overheating',
  dizzy: 'dizzy', celebrating: 'celebrating', sleepy: 'asleep', sad: 'sad'
};

/**
 * Parts turn about the middle of their bounding box. An unpainted circle around the point where the
 * part is attached, larger than the part, puts that middle on the joint in every browser.
 */
const Joint: React.FC<{ reach: number }> = ({ reach }) => <circle r={reach} fill="none" />;

const SPIRAL = 'M0 0c2-3 6 0 4 4c-2 4-9 3-10-3c-1-7 7-11 13-7c6 4 6 13 0 17';
const STAR = 'M0-14Q2-2.5 13 0Q2 2.5 0 14Q-2 2.5-13 0Q-2-2.5 0-14Z';

const Eyes: React.FC<{ state: MascotState }> = ({ state }) => {
  const at = (x: number, shape: React.ReactNode): React.ReactNode => <g transform={`translate(${x} 0)`}>{shape}</g>;
  const pair = (left: React.ReactNode, right = left): React.ReactNode => <>{at(-21, left)}{at(21, right)}</>;
  const open = (w: number, h: number): React.ReactNode => (
    <g className="na-bit-blink"><rect className="na-bit-eye" x={-w / 2} y={-h / 2} width={w} height={h} rx={w / 2} /><circle className="na-bit-glint" cx={w * 0.16} cy={-h * 0.22} r={w * 0.17} /></g>
  );
  const line = (d: string): React.ReactNode => <path className="na-bit-eye-line" d={d} />;
  switch (state) {
    case 'curious': return pair(open(15, 20), open(21, 28));
    case 'collecting': return pair(open(22, 26));
    // Lids half down: concentrating, not sleepy, because the pupils read along the line.
    case 'working': return pair(<g className="na-bit-read"><path className="na-bit-eye" d="M-9-6Q0-9 9-6V3a9 9 0 0 1-18 0Z" /></g>);
    case 'overheating': return pair(<>{open(13, 15)}{line('M-10-10L8-17')}</>, <>{open(13, 15)}{line('M10-10L-8-17')}</>);
    case 'dizzy': return pair(<g className="na-bit-spin">{line(SPIRAL)}</g>);
    case 'celebrating': return pair(<path className="na-bit-eye na-bit-twinkle" d={STAR} />);
    case 'sleepy': return pair(line('M-10 0Q0 8 10 0'));
    case 'sad': return pair(<>{open(14, 17)}{line('M-11-9L7-17')}</>, <>{open(14, 17)}{line('M11-9L-7-17')}</>);
    default: return pair(open(16, 24));
  }
};

const MOUTHS: Record<MascotState, React.ReactNode> = {
  idle: <path className="na-bit-mouth" d="M-7 15Q0 21 7 15" />,
  curious: <circle className="na-bit-mouth" cx="0" cy="17" r="3.4" />,
  collecting: <path className="na-bit-mouth na-bit-mouth--open" d="M-9 13H9Q8 23 0 23T-9 13Z" />,
  working: <path className="na-bit-mouth" d="M-5 16Q1 20 6 15" />,
  overheating: <path className="na-bit-mouth" d="M-12 18q3-5 6 0t6 0t6 0t6 0" />,
  dizzy: <path className="na-bit-mouth" d="M-9 18q4.5-6 9 0t9 0" />,
  celebrating: <path className="na-bit-mouth na-bit-mouth--open" d="M-10 12H10Q9 24 0 24T-10 12Z" />,
  sleepy: <circle className="na-bit-mouth" cx="0" cy="16" r="2.6" />,
  sad: <path className="na-bit-mouth" d="M-8 20Q0 12 8 20" />
};

/** The sign next to the robot. It carries the state at 64 pixels, where the face is only a few dots. */
const Signs: React.FC<{ state: MascotState }> = ({ state }) => {
  switch (state) {
    case 'curious': return <g className="na-bit-sign" transform="translate(172 38)"><path className="na-bit-sign-line" d="M-9-9a9.5 9.5 0 1 1 13 9q-4 2-4 8" /><circle cx="0" cy="17" r="3.5" fill="var(--na-token)" /></g>;
    case 'collecting': return <g transform="translate(100 150)">{[[-84, -96, 3], [82, -108, 8], [-92, -30, 5], [90, -44, 12]].map(([x, y, id], i) => (
      <rect key={id} className="na-bit-token" x="-8" y="-8" width="16" height="16" rx="3" fill={tokenColor(id)} style={{ '--x': `${x}px`, '--y': `${y}px`, animationDelay: `${i * -0.28}s` } as React.CSSProperties} />
    ))}</g>;
    case 'working': return <g transform="translate(100 192)"><path className="na-bit-desk" d="M-40-6H40L50 8H-50Z" />{[-24, -8, 8, 24].map((x, i) => <rect key={x} className="na-bit-key" x={x - 5} y="-2.5" width="10" height="5" rx="1.5" style={{ animationDelay: `calc(var(--type) * ${[0, -0.6, -0.25, -0.85][i]})` }} />)}</g>;
    case 'overheating': return <>
      {[[58, 26, 0], [140, 22, -0.7], [100, 8, -1.3]].map(([x, y, d]) => <g key={x} transform={`translate(${x} ${y})`}><path className="na-bit-steam" style={{ animationDelay: `${d}s` }} d="M0 8q-7-6 0-12t0-12" /></g>)}
      <g transform="translate(166 66)"><path className="na-bit-sweat" d="M0-9Q8 2 0 7Q-8 2 0-9Z" /></g>
    </>;
    case 'dizzy': return <g transform="translate(108 26)">{[0, -0.55, -1.1].map((d) => <path key={d} className="na-bit-orbit" style={{ animationDelay: `${d}s` }} d="M0-8L2.4-2.5L8-2L3.7 1.8L5 7.5L0 4.5L-5 7.5L-3.7 1.8L-8-2L-2.4-2.5Z" />)}</g>;
    case 'celebrating': return <>{[[22, 52, 0.75, 0], [178, 44, 0.9, -0.4], [40, 14, 0.5, -0.8], [158, 10, 0.55, -0.2]].map(([x, y, s, d], i) => (
      <g key={x} transform={`translate(${x} ${y}) scale(${s})`}><path className="na-bit-sparkle" style={{ animationDelay: `${d}s` }} d={STAR} fill={i % 2 ? 'var(--na-warning)' : 'var(--na-loss-low)'} /></g>
    ))}</>;
    case 'sleepy': return <g transform="translate(150 50)">{[0, -1, -2].map((d) => <path key={d} className="na-bit-zzz" style={{ animationDelay: `${d}s` }} d="M-6-7H6L-6 7H6" />)}</g>;
    case 'sad': return <g transform="translate(78 114)"><path className="na-bit-tear" d="M0-8Q7 1 0 6Q-7 1 0-8Z" /></g>;
    default: return null;
  }
};

const Arm: React.FC<{ side: 1 | -1; angle: number }> = ({ side, angle }) => (
  <g transform={`translate(${side * 33} -8)`}>
    <m.g initial={false} animate={{ rotate: -side * angle }} transition={spring.bouncy}>
      <Joint reach={60} />
      <g className="na-bit-arm" data-side={side}>
        <path className="na-bit-arm-edge" d="M0 0V26" /><path className="na-bit-arm-fill" d="M0 0V26" />
        <path className="na-bit-shell" d="M-8 40a9.5 9.5 0 1 1 16 0l-4.5-5h-7Z" />
      </g>
    </m.g>
  </g>
);

const Drawing: React.FC<MascotProps> = ({ state, size = 160, speech, bubble = 'above', energy = 0, lowLoss = false }) => {
  const pose = POSES[state];
  const calm = useCalm();
  const svg = useRef<SVGSVGElement>(null);
  const lookX = useSpring(useMotionValue(0), { stiffness: 180, damping: 22 });
  const lookY = useSpring(useMotionValue(0), { stiffness: 180, damping: 22 });

  // The eyes follow the pointer when nothing else has its attention.
  const looks = !calm && (state === 'idle' || state === 'curious');
  useEffect(() => {
    if (!looks) { lookX.set(0); lookY.set(0); return; }
    let frame = 0;
    const move = (e: PointerEvent): void => {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        const box = svg.current?.getBoundingClientRect();
        if (!box) return;
        const dx = e.clientX - (box.left + box.width / 2), dy = e.clientY - (box.top + box.height * 0.4);
        const far = Math.hypot(dx, dy) || 1;
        const reach = Math.min(1, far / 220);
        lookX.set((dx / far) * reach * 8);
        lookY.set((dy / far) * reach * 5);
      });
    };
    window.addEventListener('pointermove', move, { passive: true });
    return () => { window.removeEventListener('pointermove', move); cancelAnimationFrame(frame); };
  }, [looks, lookX, lookY]);

  const loops = { '--beat': `${(1.5 - energy * 0.95).toFixed(2)}s`, '--type': `${(0.7 - energy * 0.45).toFixed(2)}s`, height: size } as React.CSSProperties;
  return (
    <div className="na-bit" data-state={state} data-small={size < 100} data-calm={calm} data-low={lowLoss} data-bubble={bubble} style={loops}>
      <svg ref={svg} viewBox="0 0 200 220" height={size} width={(size * 200) / 220} role="img" aria-label={`Bit, the lab robot, is ${NAMES[state]}`}>
        <ellipse className="na-bit-shadow" cx="100" cy="211" rx="34" ry="5" />
        <g className="na-bit-move">
          <m.g initial={false} animate={{ y: pose.y, rotate: pose.lean }} transition={spring.bouncy}>
            <g transform="translate(100 146)">
              <path className="na-bit-jet" d="M-13 38H13L6 58H-6Z" />
              <ellipse className="na-bit-shell na-bit-dark" cx="0" cy="36" rx="21" ry="7" />
              <path className="na-bit-shell" d="M-33-14Q-33-24-22-24H22Q33-24 33-14L27 22Q25 34 13 34H-13Q-25 34-27 22Z" />
              <circle className="na-bit-shell na-bit-dark" cx="0" cy="4" r="16" />
              <circle className="na-bit-core" cx="0" cy="4" r="9.5" />
              <Arm side={-1} angle={pose.left} />
              <Arm side={1} angle={pose.right} />
            </g>
            <g transform="translate(100 118)">
              <m.g initial={false} animate={{ rotate: pose.head, y: pose.headY }} transition={spring.bouncy}>
                <Joint reach={150} />
                <g transform="translate(0 -39)">
                  <g transform="translate(0 -36)">
                    <m.g initial={false} animate={{ rotate: pose.antenna }} transition={{ type: 'spring', stiffness: 260, damping: 9 }}>
                      <Joint reach={34} />
                      <path className="na-bit-line" d="M0 0V-15" /><circle className="na-bit-bulb" cx="0" cy="-20" r="6.5" />
                    </m.g>
                  </g>
                  <rect className="na-bit-shell na-bit-dark" x="-64" y="-13" width="14" height="28" rx="6" />
                  <rect className="na-bit-shell na-bit-dark" x="50" y="-13" width="14" height="28" rx="6" />
                  <rect className="na-bit-shell na-bit-head" x="-57" y="-38" width="114" height="76" rx="27" />
                  <path className="na-bit-shine" d="M-44-14Q-42-28-28-30" />
                  <rect className="na-bit-visor" x="-47" y="-26" width="94" height="54" rx="19" />
                  <m.g style={{ x: lookX, y: lookY }}>
                    {/* keyed: each new face pops in instead of cutting */}
                    <m.g key={state} initial={{ scale: 0.7, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={spring.snap}>
                      <g className="na-bit-glance"><g transform="translate(0 -4)"><Eyes state={state} /></g>{MOUTHS[state]}</g>
                    </m.g>
                  </m.g>
                </g>
              </m.g>
            </g>
          </m.g>
        </g>
        <g key={state} className="na-bit-signs"><Signs state={state} /></g>
      </svg>
      {speech && <m.p key={speech} className="na-bit-bubble" aria-hidden="true" initial={{ opacity: 0, scale: 0.8, y: 8 }} animate={{ opacity: 1, scale: 1, y: 0 }} transition={spring.bouncy}>{speech}</m.p>}
      {/* always present, because a live region that appears together with its text is often not read */}
      <span className="na-bit-voice" role="status">{speech}</span>
    </div>
  );
};

/** Bit in a given state. Brings its own MotionRoot, so it works in every React root of the game. */
export const Mascot: React.FC<MascotProps> = (props) => <MotionRoot><Drawing {...props} /></MotionRoot>;

export const useMascot = (store: MascotStore): MascotView => useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);

/** Bit, driven by a store from createMascot(). `quiet` hides the bubble. */
export const LiveMascot: React.FC<{ store: MascotStore; size?: number; bubble?: MascotProps['bubble']; quiet?: boolean }> = ({ store, size, bubble, quiet }) => {
  const { state, energy, lowLoss, line } = useMascot(store);
  return <Mascot state={state} energy={energy} lowLoss={lowLoss} speech={quiet ? null : line} size={size} bubble={bubble} />;
};
