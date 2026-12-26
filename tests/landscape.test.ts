import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TinyGPT, Xoshiro128StarStar } from '../packages/ml-core/src/index.ts';
import { MESH, extent, fieldFrom, resample, sample } from '../packages/ui/src/landscape/field.ts';
import { contourStep, rampAt } from '../packages/ui/src/landscape/colour.ts';
import { dropBody, rollBody, spin } from '../packages/ui/src/landscape/physics.ts';
import { aim, createCamera, pick, project } from '../packages/ui/src/landscape/camera.ts';
import { GOAL, RIDGE, descend, drawnAt, lossAndGradient, solved, startDescent, toMap } from '../packages/ui/src/landscape/problem.ts';
import { fillValley, lossRange, stepToU, valleyV } from '../packages/ui/src/landscape/valley.ts';
import { randomDirection, ringOrder, scanBatch, scanGrid } from '../packages/ui/src/landscape/scanCore.ts';

const near = (a: number, b: number, within: number, what = ''): void => assert.ok(Math.abs(a - b) <= within, `${what} ${a} is not within ${within} of ${b}`);

test('the slope of a height map is the slope of the heights it returns', () => {
  const f = fieldFrom(24, (u, v) => Math.sin(5 * u) * Math.cos(4 * v) + u * v), e = 1e-5;
  for (const [u, v] of [[0.13, 0.71], [0.5, 0.5], [0.02, 0.98], [0.77, 0.31]]) {
    const s = sample(f, u, v);
    near(s.du, (sample(f, u + e, v).h - sample(f, u - e, v).h) / (2 * e), 1e-3, 'du');
    near(s.dv, (sample(f, u, v + e).h - sample(f, u, v - e).h) / (2 * e), 1e-3, 'dv');
  }
});

test('a finer grid still passes through every measured point', () => {
  const f = fieldFrom(5, (u, v) => u * 3 - v * v), fine = resample(f, 17);
  for (let j = 0; j < 5; j++) for (let i = 0; i < 5; i++) near(fine.values[j * 4 * 17 + i * 4], f.values[j * 5 + i], 1e-5);
});

test('a marble rolls into the bowl and comes to rest at its lowest point', () => {
  const bowl = fieldFrom(MESH, (u, v) => 4 * ((u - 0.6) ** 2 + (v - 0.4) ** 2)), ball = dropBody(0.1, 0.9);
  for (let i = 0; i < 1800 && !ball.resting; i++) rollBody(ball, bowl, 1, 1 / 60);
  assert.ok(ball.resting);
  near(ball.u, 0.6, 0.02); near(ball.v, 0.4, 0.02);
});

test('rolling right turns the ball about the axis that points away from the viewer, by distance over radius', () => {
  const q = Float64Array.of(0, 0, 0, 1);
  spin(q, 0.05 * Math.PI, 0, 0.05); // half a turn
  near(Math.abs(q[2]), 1, 1e-9); near(q[3], 0, 1e-9);
});

test('the two-weight model has exact gradients', () => {
  const e = 1e-6;
  for (const w of [[1, 0.5], [2.9, -1.3], [0.2, 2]] as Array<[number, number]>) {
    const { gradient } = lossAndGradient(w);
    near(gradient[0], (lossAndGradient([w[0] + e, w[1]]).loss - lossAndGradient([w[0] - e, w[1]]).loss) / (2 * e), 1e-7);
    near(gradient[1], (lossAndGradient([w[0], w[1] + e]).loss - lossAndGradient([w[0], w[1] - e]).loss) / (2 * e), 1e-7);
  }
});

const run = (rate: number, momentum: number, steps = 6000) => {
  const d = startDescent(RIDGE.u, RIDGE.v);
  for (let i = 0; i < steps; i++) descend(d, rate, momentum);
  return d;
};

test('from the far ridge plain descent gets stuck, and momentum reaches the deepest valley', () => {
  for (const rate of [0.02, 0.05, 0.2, 0.7]) {
    const d = run(rate, 0);
    assert.equal(d.state, 'settled');
    assert.ok(!solved(d)); near(d.loss, 0.312, 0.01);
  }
  const d = run(0.05, 0.85);
  assert.ok(solved(d) && d.fromRidge);
  near(toMap(d.w)[0], GOAL.u, 0.01);
  const crawl = run(0.002, 0, 200);
  assert.equal(crawl.state, 'moving');
});

test('a huge learning rate throws the orb off the map, and the picture stays finite', () => {
  const d = run(2.5, 0.9);
  assert.equal(d.state, 'gone');
  for (const w of [d.w, [NaN, Infinity], [-1e300, 1e300]] as Array<[number, number]>) {
    const { u, v } = drawnAt(w);
    assert.ok(u >= 0 && u <= 1 && v >= 0 && v <= 1);
  }
});

test('clicking a drawn point finds that point again', () => {
  const camera = createCamera(), ground = (u: number, v: number): number => 0.2 * u + 0.1 * v;
  aim(camera, { yaw: 0.5, pitch: 0.7, zoom: 1 }, 1.8);
  const s = project(camera, (0.3 - 0.5) * 2, ground(0.3, 0.6), (0.6 - 0.5) * 2), hit = pick(camera, s.x, s.y, ground)!;
  near(hit.u, 0.3, 0.005); near(hit.v, 0.6, 0.005);
  assert.equal(pick(camera, 0.01, 0.01, ground), null);
});

test('contour steps are round and colours run from emerald to coral', () => {
  assert.equal(contourStep(1.8, 18), 0.1);
  near(contourStep(3.1, 16), 0.2, 1e-9);
  assert.ok(contourStep(NaN) > 0 && contourStep(0) > 0);
  near(rampAt(0)[1], 0xd3 / 255, 1e-9); near(rampAt(1)[0], 0xfb / 255, 1e-9);
  assert.deepEqual(rampAt(NaN), rampAt(0));
});

test('the valley floor is the real loss history', () => {
  const points = Array.from({ length: 101 }, (_, i) => ({ step: i * 10, loss: 7 - 3 * (i / 100) + (i % 2) * 0.1 }));
  const { lo, hi } = lossRange(points), values = new Float32Array(MESH * MESH);
  fillValley(values, points, 1000, points.at(-1)!, hi - lo);
  for (const p of points.filter((x) => x.step % 100 === 0)) near(sample({ size: MESH, values }, stepToU(p.step, 1000), valleyV(stepToU(p.step, 1000))).h, p.loss, 0.12);
});

const tiny = () => new TinyGPT({ vocabSize: 32, dModel: 16, nLayers: 1, nHeads: 2, dFF: 32, contextLen: 16 } as never, 3);
const text = Uint16Array.from({ length: 200 }, (_, i) => (i * 7 + (i >> 2)) % 32);
const settings = { size: 5, span: 0.5, seed: 1, budgetMs: 60_000 };

test('each row of a random direction is as long as the weights it nudges', () => {
  const net = tiny(), d = randomDirection(net, new Xoshiro128StarStar(5));
  const long = (a: Float64Array): number => Math.hypot(...a);
  for (const { offset, size, shape } of net.paramList) {
    const row = shape.length > 1 ? shape[1] : size;
    for (let at = offset; at < offset + size; at += row) near(long(d.subarray(at, at + row)), long(net.params.subarray(at, at + row)), 1e-9);
  }
  assert.ok(!d.every((x, i) => x === net.params[i]));
});

test('the middle of a scan is the model itself, the model is left as it was, and a seed repeats the picture', () => {
  const net = tiny(), before = net.params.slice(), scan = scanGrid(net, text, settings);
  const { inputs, targets, B, T } = scanBatch(text, net.params.length, 16, 25);
  assert.equal(scan.losses[12], Math.fround(net.forward(inputs, B, T, targets).loss!));
  assert.equal(scan.centreLoss, scan.losses[12]);
  assert.deepEqual(net.params, before);
  assert.deepEqual(scanGrid(net, text, settings).losses, scan.losses);
  assert.notDeepEqual(scanGrid(net, text, { ...settings, seed: 2 }).losses, scan.losses);
});

test('a scan starts in the middle, and one that runs out of time is smaller but fully measured', () => {
  assert.equal(ringOrder(5)[0], 12);
  const net = tiny(), whole = scanGrid(net, text, settings), cut = scanGrid(net, text, { ...settings, budgetMs: 0 });
  assert.equal(cut.size, 3);
  assert.equal(cut.span, 0.25);
  assert.deepEqual(Array.from(cut.losses), [6, 7, 8, 11, 12, 13, 16, 17, 18].map((i) => whole.losses[i]));
  assert.ok(Number.isFinite(extent(cut.losses).hi));
});

test('text for another tokenizer is refused', () => {
  assert.throws(() => scanGrid(tiny(), Uint16Array.of(1, 2, 900, 4, 5), settings), /different model/);
});
