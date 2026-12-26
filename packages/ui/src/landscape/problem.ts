/**
 * The smallest honest training problem with more than one valley: one neuron, two weights, six dots.
 * guess(x) = sin(pitch * x + shift), and the loss is the average squared miss. Everything here is exact.
 */
import { Field, MESH, clamp, fieldFrom } from './field.js';

export type Weights = readonly [pitch: number, shift: number];

/** The dots lie on a wave, so somewhere on the map the loss is exactly zero. */
export const ANSWER: Weights = [1.8, -0.6];
export const guess = (w: Weights, x: number): number => Math.sin(w[0] * x + w[1]);
export const DOTS = [-1.6, -1, -0.4, 0.3, 0.9, 1.7].map((x) => ({ x, y: guess(ANSWER, x) }));

/** The part of weight space on the map: a square, so that downhill on the picture is downhill for the weights. */
const CENTRE: Weights = [2, 0];
const REACH = 2.4;
export const toWeights = (u: number, v: number): [number, number] => [CENTRE[0] + (2 * u - 1) * REACH, CENTRE[1] + (2 * v - 1) * REACH];
export const toMap = (w: Weights): [number, number] => [(w[0] - CENTRE[0]) / REACH / 2 + 0.5, (w[1] - CENTRE[1]) / REACH / 2 + 0.5];

export function lossAndGradient(w: Weights): { loss: number; gradient: [number, number] } {
  let loss = 0, g0 = 0, g1 = 0;
  for (const { x, y } of DOTS) {
    const inside = w[0] * x + w[1], miss = Math.sin(inside) - y, pull = 2 * miss * Math.cos(inside);
    loss += miss * miss; g0 += pull * x; g1 += pull;
  }
  return { loss: loss / DOTS.length, gradient: [g0 / DOTS.length, g1 / DOTS.length] };
}

export const problemField = (): Field => fieldFrom(MESH, (u, v) => lossAndGradient(toWeights(u, v)).loss);

/** From here plain descent ends in the shallow valley whatever the learning rate; momentum gets through. */
export const RIDGE = { u: 0.15, v: 0.8 } as const;
export const GOAL = { u: toMap(ANSWER)[0], v: toMap(ANSWER)[1] } as const;

export type DescentState = 'ready' | 'moving' | 'settled' | 'gone';
export interface Descent {
  w: [number, number];
  velocity: [number, number];
  step: number;
  loss: number;
  slope: number;
  state: DescentState;
  fromRidge: boolean;
}

export function startDescent(u: number, v: number): Descent {
  const w = toWeights(u, v), { loss, gradient } = lossAndGradient(w);
  return { w, velocity: [0, 0], step: 0, loss, slope: Math.hypot(...gradient), state: 'ready', fromRidge: Math.hypot(u - RIDGE.u, v - RIDGE.v) < 0.03 };
}

/** One step of gradient descent with momentum: exactly what the game's trainer does, for two weights instead of thousands. */
export function descend(d: Descent, learningRate: number, momentum: number): void {
  if (d.state === 'settled' || d.state === 'gone') return;
  const { gradient } = lossAndGradient(d.w);
  for (const i of [0, 1] as const) {
    d.velocity[i] = momentum * d.velocity[i] - learningRate * gradient[i];
    d.w[i] += d.velocity[i];
  }
  d.step++;
  const now = lossAndGradient(d.w);
  d.loss = now.loss;
  d.slope = Math.hypot(...now.gradient);
  const [u, v] = toMap(d.w);
  const onMap = u > -0.02 && u < 1.02 && v > -0.02 && v < 1.02; // NaN is off the map too
  d.state = !onMap ? 'gone' : d.slope < 0.004 && Math.hypot(...d.velocity) < 0.002 ? 'settled' : 'moving';
}

/** Where to draw the weights: always on the map and always a number. */
export const drawnAt = (w: Weights): { u: number; v: number } => {
  const [u, v] = toMap(w);
  return { u: clamp(u, 0, 1), v: clamp(v, 0, 1) };
};

export const solved = (d: Descent): boolean => d.state === 'settled' && Math.hypot(d.w[0] - ANSWER[0], d.w[1] - ANSWER[1]) < 0.15;
