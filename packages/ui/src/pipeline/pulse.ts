/** Turns real training settings into how the pipeline looks: pure functions, so the pictures can be tested. */

export interface ModelShape {
  vocabSize: number;
  dModel: number;
  nLayers: number;
  nHeads: number;
  dFF: number;
  contextLen: number;
}

/** Where `value` lies between low and high on a log scale, from 0 to 1. Zero, negative and NaN count as 0. */
const between = (value: number, low: number, high: number): number =>
  value > low ? Math.min(1, Math.log(value / low) / Math.log(high / low)) : 0;

export const PULSE_RATE = { min: 0.35, max: 3 } as const;

/**
 * Playback rate of the travelling pulses. Idle (0 tokens per second) they drift, a little faster for a
 * higher learning rate. In training the measured tokens per second set the pace.
 * Rounded, so small wobbles in the measurement do not redraw anything.
 */
export function pulseRate(learningRate: number, tokensPerSec: number): number {
  const rate = PULSE_RATE.min + 0.45 * between(learningRate, 1e-5, 1e-2) + 2.2 * between(tokensPerSec, 100, 1e6);
  return Math.min(PULSE_RATE.max, Math.round(rate * 20) / 20);
}

/** How thick a connection is and how bright its pulses are: wider models and bigger batches carry more. */
export function pulseSize(dModel: number, batchSize: number): { pipe: number; radius: number; glow: number } {
  const load = 0.75 * between(dModel, 16, 1024) + 0.25 * between(batchSize, 1, 64);
  return { pipe: 3 + 15 * load, radius: 1.8 + 2 * load, glow: 0.45 + 0.55 * load };
}

/** True when the last few losses are clearly lower than the ones just before them. A loss of 0 means "not measured". */
export function isLossFalling(losses: number[], span = 12): boolean {
  const recent = losses.filter((l) => Number.isFinite(l) && l > 0).slice(-2 * span);
  if (recent.length < 2 * span) return false;
  const mean = (part: number[]) => part.reduce((a, b) => a + b, 0) / part.length;
  return mean(recent.slice(span)) < mean(recent.slice(0, span)) * 0.998;
}

/** Weights in each part, `attention` and `feedForward` per layer. Adds up to countModelParams() in @na/ml-core. */
export function weightBreakdown({ vocabSize, dModel, nLayers, dFF, contextLen }: ModelShape) {
  const norm = 2 * dModel; // a scale and a shift for every number
  const embedding = (vocabSize + contextLen) * dModel;
  const attention = 4 * (dModel * dModel + dModel) + norm; // query, key, value and output tables
  const feedForward = (dModel * dFF + dFF) + (dFF * dModel + dModel) + norm;
  const output = norm; // the word table is shared with the embedding
  return { embedding, attention, feedForward, output, total: embedding + nLayers * (attention + feedForward) + output };
}

export type LayerColumn = { kind: 'layer'; index: number } | { kind: 'fold'; index: number; count: number };

/** Deep models show their first three layers and the last; the rest fold into one column so the text stays readable. */
export function layerColumns(nLayers: number): LayerColumn[] {
  const layer = (index: number): LayerColumn => ({ kind: 'layer', index });
  if (nLayers <= 5) return Array.from({ length: Math.max(0, nLayers) }, (_, i) => layer(i));
  return [layer(0), layer(1), layer(2), { kind: 'fold', index: 3, count: nLayers - 4 }, layer(nLayers - 1)];
}
