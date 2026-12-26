import React, { useEffect, useRef } from 'react';

export interface PulsesProps {
  /** The SVG path to travel. */
  path: string;
  /** Its rough length, so pulses keep the same pace on long and short connections. */
  length: number;
  color: string;
  radius: number;
  glow: number;
  /** 1 is the normal pace. */
  rate: number;
  count?: number;
  /** Set for corrections running right to left: the place of this connection in the wave, 0 is the output. */
  backward?: number;
}

/** Seconds between two backward waves, and how long one connection's share of a wave lasts (see na-pulse-back). */
const WAVE = 7;
const HOP = 0.4;

/**
 * Light travelling along a connection. CSS moves it (offset-path), so React renders nothing per frame,
 * and changing the playback rate speeds it up without a jump.
 */
export const Pulses: React.FC<PulsesProps> = React.memo(({ path, length, color, radius, glow, rate, count = 1, backward }) => {
  const ref = useRef<SVGGElement>(null);
  const isBack = backward !== undefined;
  const seconds = isBack ? WAVE : Math.max(1.2, length / 55);
  const setPace = () => {
    if (isBack) return; // corrections keep their own rhythm, or the wave would tear
    for (const dot of ref.current?.children ?? []) for (const a of dot.getAnimations()) a.updatePlaybackRate(rate);
  };
  useEffect(setPace, [rate, path, count, seconds, isBack]);
  return (
    // Closing the Workbench ends the animations, and opening it starts new ones at the normal pace.
    <g ref={ref} onAnimationStart={setPace} fill={color} stroke={color} aria-hidden="true">
      {Array.from({ length: count }, (_, i) => (
        <g
          key={i}
          className={isBack ? 'na-pulse na-pulse--back' : 'na-pulse'}
          style={{
            offsetPath: `path("${path}")`,
            animationDuration: `${seconds}s`,
            animationDelay: isBack ? `${backward * HOP}s` : `${-(seconds * i) / count}s`
          }}
        >
          <path d={`M${-radius * 7} 0H0`} strokeWidth={radius} strokeLinecap="round" opacity={0.35 * glow} />
          <circle r={radius * 2.6} stroke="none" opacity={0.28 * glow} />
          <circle r={radius} stroke="none" opacity={0.5 + 0.5 * glow} />
        </g>
      ))}
    </g>
  );
});
Pulses.displayName = 'Pulses';
