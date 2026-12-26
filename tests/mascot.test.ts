import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mascotReducer, newMascot, spokenLine, type Mascot, type MascotEvent, type MascotState } from '../packages/ui/src/mascot/mascotMachine.js';
import { createMascot } from '../packages/ui/src/mascot/mascotStore.js';

/** Plays events at times in milliseconds with a tick every 250 ms, and records every state change. */
function play(events: Array<[at: number, event: MascotEvent]>, until: number): { m: Mascot; seen: MascotState[]; changes: number[] } {
  let m = newMascot(0);
  const seen: MascotState[] = [m.state], changes: number[] = [];
  const feed = (e: MascotEvent, now: number): void => {
    const before = m.state;
    m = mascotReducer(m, e, now);
    if (m.state !== before) { seen.push(m.state); changes.push(now); }
  };
  const all: Array<[number, MascotEvent]> = [...events];
  for (let t = 0; t <= until; t += 250) all.push([t, { type: 'tick' }]);
  all.sort((a, b) => a[0] - b[0]).forEach(([t, e]) => feed(e, t));
  return { m, seen, changes };
}
const run = (from: number, steps: number, loss: (i: number) => number, extra: object = {}): Array<[number, MascotEvent]> =>
  Array.from({ length: steps }, (_, i) => [from + i * 100, { type: 'training', step: i, loss: loss(i), learningRate: 0.004, stepsPerSec: 10, ...extra }]);

/** Repeatable noise, about as rough as small batches are. */
const noise = (seed: number): (() => number) => () => (seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5;

test('every state can be reached and left again', () => {
  const cases: Array<[MascotState, Array<[number, MascotEvent]>]> = [
    ['curious', [[1000, { type: 'curious' }]]],
    ['collecting', [[1000, { type: 'tokens', count: 12 }]]],
    ['working', run(1000, 20, () => 3)],
    ['overheating', run(1000, 20, () => 3, { learningRate: 0.05 })],
    ['dizzy', [...run(1000, 5, () => 3), [1600, { type: 'training', step: 6, loss: NaN }]]],
    ['celebrating', [[1000, { type: 'finished' }]]],
    ['sad', [[1000, { type: 'failed' }]]]
  ];
  for (const [state, events] of cases) {
    const { seen, m } = play(events, 30_000);
    assert.ok(seen.includes(state), `${state} in ${seen}`);
    assert.equal(m.state, 'idle', `${state} ends`);
  }
  const { m } = play([], 80_000);
  assert.equal(m.state, 'sleepy');
  assert.equal(mascotReducer(m, { type: 'active' }, 80_100).state, 'idle');
});

test('noisy but falling loss is one steady state', () => {
  const r = noise(7);
  const { seen } = play(run(1000, 600, (i) => (2 + 4 * Math.exp(-i / 120)) * (1 + 0.3 * r())), 60_000);
  assert.deepEqual(seen, ['idle', 'working']);
});

test('one bad batch is ignored, a real climb overheats and recovers', () => {
  const single = play(run(1000, 200, (i) => (i === 100 ? 6 : 3)), 20_000);
  assert.ok(!single.seen.includes('overheating'));
  const climb = play(run(1000, 400, (i) => (i > 100 && i < 140 ? 6 : 3)), 40_000);
  assert.deepEqual(climb.seen, ['idle', 'working', 'overheating', 'working']);
});

test('a learning rate that wobbles around the limit does not flicker', () => {
  const events = Array.from({ length: 200 }, (_, i): [number, MascotEvent] => [1000 + i * 100, { type: 'training', step: i, loss: 3, learningRate: i % 2 ? 0.0205 : 0.0195 }]);
  assert.deepEqual(play(events, 20_000).seen, ['idle', 'working', 'overheating']);
});

test('a hot rig shows for a readable time even when it cools at once', () => {
  const { seen, changes } = play([...run(0, 100, () => 3), [3000, { type: 'rig', overheated: true }], [3050, { type: 'rig', overheated: false }]], 9000);
  assert.deepEqual(seen, ['idle', 'working', 'overheating', 'working']);
  assert.ok(changes[2] - changes[1] >= 2500);
});

test('NaN and Infinity make it dizzy and never enter the averages', () => {
  let m = newMascot(0);
  m = mascotReducer(m, { type: 'training', step: 1, loss: 3, learningRate: NaN, stepsPerSec: NaN }, 1000);
  m = mascotReducer(m, { type: 'training', step: 2, loss: Infinity }, 2000);
  assert.equal(m.state, 'dizzy');
  m = mascotReducer(m, { type: 'val', loss: NaN, best: NaN }, 2100);
  assert.equal(m.fast, 3);
  assert.ok(Number.isFinite(m.energy));
  // a diverged run is then reported as failed: dizzy first, sad after
  assert.deepEqual(play([[1000, { type: 'training', step: 1, loss: NaN }], [1100, { type: 'failed' }]], 20_000).seen, ['idle', 'dizzy', 'sad', 'idle']);
});

test('celebrates real improvement on unseen text only', () => {
  const vals = (list: number[]): Array<[number, MascotEvent]> => list.map((loss, i) => [1000 + i * 15_000, { type: 'val', loss, best: Math.min(...list.slice(0, i + 1)) }]);
  assert.ok(!play(vals([4]), 5000).seen.includes('celebrating'), 'the first check has nothing to beat');
  assert.ok(!play(vals([4, 3.95, 4.2, 3.9]), 60_000).seen.includes('celebrating'), 'small steps');
  assert.ok(play(vals([4, 3.5]), 20_000).seen.includes('celebrating'));
  assert.ok(play(vals([4, 3.9, 3.8, 3.65]), 60_000).seen.includes('celebrating'), 'small steps add up');
  assert.equal(play(vals([4, 3.5, 4.5, 3.6]), 70_000).seen.filter((s) => s === 'celebrating').length, 1, 'coming back is not a new best');
});

test('says the cure for the heat it has, and does not chatter', () => {
  const rig = play([...run(0, 40, () => 3), [2000, { type: 'rig', overheated: true }]], 2500).m;
  assert.match(spokenLine(rig, 2500)!.text, /Vent the rig/);
  const rate = play(run(0, 20, () => 3, { learningRate: 0.05 }), 1500).m;
  assert.match(spokenLine(rate, 1500)!.text, /learning rate/);
  const busy = Array.from({ length: 30 }, (_, i): [number, MascotEvent] => [1000 + i * 2000, { type: 'tokens', count: 5 }]);
  assert.ok(play(busy, 61_000).m.spoken <= 4, 'a minute of collecting is a few remarks, not thirty');
});

test('low loss has a dead band', () => {
  let m = newMascot(0);
  const at = (loss: number): boolean => { for (let i = 0; i < 60; i++) m = mascotReducer(m, { type: 'training', step: m.step + 1, loss }, 1000); return m.lowLoss; };
  assert.deepEqual([at(5), at(3.1), at(2.9), at(3.15), at(3.5)], [false, false, true, true, false]);
});

test('the store tells listeners only about visible changes', () => {
  let now = 0;
  const store = createMascot(() => now);
  const first = store.getSnapshot();
  now = 100; store.push({ type: 'tick' });
  assert.equal(store.getSnapshot(), first);
  now = 1000; store.push({ type: 'tokens', count: 3 });
  assert.equal(store.getSnapshot().state, 'collecting');
  assert.ok(store.getSnapshot().line);
});
