import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MODEL_PRESETS, countModelParams } from '../packages/ml-core/src/index.ts';
import { PULSE_RATE, isLossFalling, layerColumns, pulseRate, pulseSize, weightBreakdown } from '../packages/ui/src/pipeline/pulse.ts';

const ABSURD = [0, -1, NaN, Infinity, -Infinity, 1e-300, 1e300];
const rising = (values: number[]) => values.every((v, i) => i === 0 || v >= values[i - 1]);

test('pulses speed up with the learning rate and with training speed', () => {
  const byLearningRate = [0, 1e-5, 1e-4, 3e-4, 1e-3, 3e-3, 1e-2].map((lr) => pulseRate(lr, 0));
  const bySpeed = [0, 100, 1e3, 1e4, 1e5, 1e6].map((speed) => pulseRate(3e-3, speed));
  assert.ok(rising(byLearningRate) && byLearningRate.at(-1)! > byLearningRate[0], byLearningRate.join());
  assert.ok(rising(bySpeed) && bySpeed.at(-1)! > bySpeed[0], bySpeed.join());
  assert.ok(pulseRate(1e-4, 5000) > pulseRate(1e-2, 0), 'training always looks faster than idling');
});

test('pulses stay visible and bounded whatever the input', () => {
  for (const a of ABSURD) for (const b of ABSURD) {
    const rate = pulseRate(a, b);
    assert.ok(rate >= PULSE_RATE.min && rate <= PULSE_RATE.max, `rate ${rate} for ${a}, ${b}`);
    const { pipe, radius, glow } = pulseSize(a, b);
    assert.ok(pipe >= 3 && pipe <= 18 && radius >= 1.8 && radius <= 3.8 && glow > 0 && glow <= 1, `size ${pipe} ${radius} ${glow} for ${a}, ${b}`);
  }
});

test('wider models and bigger batches make thicker, brighter pulses', () => {
  for (const key of ['pipe', 'radius', 'glow'] as const) {
    const byWidth = [32, 48, 64, 96, 192, 512].map((d) => pulseSize(d, 16)[key]);
    const byBatch = [4, 8, 16, 64].map((b) => pulseSize(96, b)[key]);
    assert.ok(rising(byWidth) && byWidth.at(-1)! > byWidth[0], key);
    assert.ok(rising(byBatch) && byBatch.at(-1)! > byBatch[0], key);
  }
});

test('only a loss that really falls turns the light green', () => {
  const run = (f: (i: number) => number) => Array.from({ length: 40 }, (_, i) => f(i));
  assert.equal(isLossFalling(run((i) => 7 - i * 0.05)), true);
  assert.equal(isLossFalling(run(() => 4)), false);
  assert.equal(isLossFalling(run((i) => 4 + i * 0.05)), false);
  assert.equal(isLossFalling([7, 6, 5]), false, 'too little to tell');
  assert.equal(isLossFalling(run((i) => (i % 2 ? NaN : 0))), false, 'nothing was measured');
});

test('the weights shown on the parts add up to the whole model', () => {
  for (const { id, config } of Object.values(MODEL_PRESETS)) {
    const w = weightBreakdown(config);
    const shown = w.embedding + w.output + layerColumns(config.nLayers)
      .reduce((sum, c) => sum + (c.kind === 'fold' ? c.count : 1) * (w.attention + w.feedForward), 0);
    assert.equal(w.total, countModelParams(config), id);
    assert.equal(shown, w.total, `${id}, as drawn`);
  }
});

test('a deep model folds its middle layers but never loses one', () => {
  for (let layers = 1; layers <= 12; layers++) {
    const columns = layerColumns(layers);
    assert.ok(columns.length <= 5);
    assert.equal(columns.reduce((sum, c) => sum + (c.kind === 'fold' ? c.count : 1), 0), layers);
  }
});
