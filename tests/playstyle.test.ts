import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ACTIVITIES, Activity, BUFFER, FEATURES, PlayerState, PlaystyleLearner, PlaystylePolicy, features } from '../packages/game-core/src/index.ts';

const state = (over: Partial<PlayerState> = {}): PlayerState => ({ pages: 30, capacity: 350, dirty: 0, models: 0, newPages: 10, ingots: 2, stamina: 1, haunted: 0, minutes: 10, recent: [], ...over });

test('features stay between 0 and 1 for any numbers', () => {
  for (const s of [state(), state({ pages: 1e9, capacity: 0, ingots: 1e12, dirty: 0 }), state({ recent: ['fight', 'collect', 'mine'] })]) {
    const x = features(s);
    assert.equal(x.length, FEATURES);
    assert.ok(x.every((v) => v >= 0 && v <= 1), String(x));
  }
});

test('the policy\'s gradient matches nudging its weights', () => {
  const policy = new PlaystylePolicy();
  const batch = [{ x: features(state()), action: 3 }, { x: features(state({ recent: ['mine', 'collect'] })), action: 1, reward: -0.25 }];
  const { grads } = policy.gradient(batch);
  for (const i of [0, 5, 100, 500, grads.length - 1, grads.length - 40]) {
    const w = policy.weights[i];
    policy.weights[i] = w + 1e-2;
    const up = policy.gradient(batch).loss;
    policy.weights[i] = w - 1e-2;
    const slope = (up - policy.gradient(batch).loss) / 2e-2;
    policy.weights[i] = w;
    assert.ok(Math.abs(slope - grads[i]) < 2e-3, `${i}: ${slope} vs ${grads[i]}`);
  }
});

/** Always refines after mining, trains after refining, talks after training, then collects or mines by turns. */
function careful(steps: number, learner = new PlaystyleLearner()): { learner: PlaystyleLearner; last: PlayerState } {
  let recent: Activity[] = ['talk'];
  let turn = 0;
  let last = state();
  for (let i = 0; i < steps; i++) {
    const next: Activity = recent[0] === 'mine' ? 'refine' : recent[0] === 'refine' || recent[0] === 'collect' ? 'train' : recent[0] === 'train' ? 'talk' : turn++ % 2 ? 'mine' : 'collect';
    last = state({ recent, dirty: recent[0] === 'mine' ? 4 : 0, minutes: i });
    learner.observe(last, next);
    recent = [next, recent[0]];
  }
  return { learner, last };
}

test('it learns one player\'s habits and says nothing until it knows them', () => {
  const { learner } = careful(120);
  const { score } = learner.habits;
  assert.ok(score.right / score.tried > 0.75 && score.naive / score.tried < 0.5, JSON.stringify(score));
  assert.equal(learner.suggest(state({ recent: ['mine', 'talk'], dirty: 4, minutes: 121 }))?.activity, 'refine');
  assert.equal(careful(10).learner.suggest(state({ recent: ['mine'] })), null);
});

test('a player without habits gets no suggestions', () => {
  const learner = new PlaystyleLearner();
  let s = 3;
  for (let i = 0; i < 200; i++) {
    s = (Math.imul(s, 1103515245) + 12345) >>> 0;
    learner.observe(state({ minutes: i }), ACTIVITIES[(s >>> 16) % ACTIVITIES.length]);
  }
  const { score } = learner.habits;
  assert.ok(score.right / score.tried < 0.3, JSON.stringify(score));
  let made = 0;
  for (let i = 0; i < 20; i++) if (learner.suggest(state({ minutes: 200 + i }))) made++;
  assert.ok(made <= 2, `${made} suggestions`);
});

test('ignored suggestions fade, followed ones do not', () => {
  const at = state({ recent: ['mine', 'talk'], dirty: 4, minutes: 121 });
  const { learner } = careful(120);
  const sure = learner.suggest(at)!.sure;
  for (let i = 0; i < 5; i++) learner.feedback(at, 'refine', true);
  assert.ok(learner.suggest(at)!.sure > sure - 0.05);
  for (let i = 0; i < 12; i++) learner.feedback(at, 'refine', false);
  assert.equal(learner.suggest(at), null);
});

test('habits survive saving, and the buffer stays bounded', () => {
  const { learner } = careful(BUFFER + 50);
  const { habits } = learner;
  assert.equal(habits.examples.length, BUFFER);
  const again = new PlaystyleLearner(structuredClone(habits));
  const at = state({ recent: ['mine', 'talk'], dirty: 4 });
  assert.deepEqual(again.suggest(at), learner.suggest(at));
  assert.throws(() => new PlaystylePolicy(new Float32Array(3)), /do not fit/);
});
