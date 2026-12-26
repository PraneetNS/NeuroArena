/**
 * A small policy network that learns one player's habits: from what the player has and just did, how
 * likely is each thing they could do next? It learns in two ways:
 *  - imitation: every change of activity is an example, kept in a replay buffer and replayed;
 *  - reinforcement: a suggestion that was followed is rewarded, an ignored one costs a little.
 * With about 1,000 weights it trains faster in plain code than the time a graphics card needs to be asked.
 */
export const ACTIVITIES = ['collect', 'mine', 'refine', 'forge', 'train', 'talk', 'learn', 'fight'] as const;
export type Activity = (typeof ACTIVITIES)[number];

/** What the policy may look at. All of it is known to the player as well. */
export interface PlayerState {
  pages: number;
  capacity: number;
  /** Mined crystals that still carry a fault. */
  dirty: number;
  models: number;
  /** Pages added since the last training run. */
  newPages: number;
  ingots: number;
  /** 0..1 */
  stamina: number;
  haunted: number;
  minutes: number;
  /** The last two activities, latest first. */
  recent: Activity[];
}

const N = ACTIVITIES.length;
const FACTS = 10;
export const FEATURES = FACTS + 2 * N;
const HIDDEN = 32;
export const POLICY_SIZE = (FEATURES + 1) * HIDDEN + (HIDDEN + 1) * N;

const squash = (x: number, half: number): number => x / (x + half);

/** Everything between 0 and 1, whatever the numbers are. */
export function features(s: PlayerState): Float32Array {
  const x = new Float32Array(FEATURES);
  x.set([1, squash(s.pages, 40), s.capacity > 0 ? Math.min(1, s.pages / s.capacity) : 0, squash(s.dirty, 3), squash(s.models, 1), squash(s.newPages, 25), squash(s.ingots, 10), s.stamina, squash(s.haunted, 1), squash(s.minutes, 20)]);
  s.recent.slice(0, 2).forEach((a, i) => { x[FACTS + i * N + ACTIVITIES.indexOf(a)] = 1; });
  return x;
}

export interface Example {
  x: Float32Array;
  /** Index of the activity that followed, or that was suggested when `reward` is set. */
  action: number;
  /** Only for suggestions: 1 when the player followed it, negative when not. */
  reward?: number;
}

export class PlaystylePolicy {
  constructor(public readonly weights: Float32Array = fresh()) {
    if (weights.length !== POLICY_SIZE || !weights.every(Number.isFinite)) throw new Error('These habits do not fit the policy.');
  }

  private run(x: Float32Array): { h: Float32Array; p: Float32Array } {
    const w = this.weights;
    const h = new Float32Array(HIDDEN);
    for (let j = 0; j < HIDDEN; j++) {
      const row = j * (FEATURES + 1);
      let sum = w[row + FEATURES];
      for (let i = 0; i < FEATURES; i++) sum += w[row + i] * x[i];
      h[j] = Math.tanh(sum);
    }
    const p = new Float32Array(N);
    const from = (FEATURES + 1) * HIDDEN;
    let top = -Infinity;
    for (let k = 0; k < N; k++) {
      const row = from + k * (HIDDEN + 1);
      p[k] = w[row + HIDDEN];
      for (let j = 0; j < HIDDEN; j++) p[k] += w[row + j] * h[j];
      top = Math.max(top, p[k]);
    }
    let total = 0;
    for (let k = 0; k < N; k++) total += p[k] = Math.exp(p[k] - top);
    for (let k = 0; k < N; k++) p[k] /= total;
    return { h, p };
  }

  /** How likely each activity is, in the order of ACTIVITIES. */
  public predict(x: Float32Array): Float32Array { return this.run(x).p; }

  /** Loss and gradient of -weight * log p(action), averaged over the batch. */
  public gradient(batch: readonly Example[]): { loss: number; grads: Float32Array } {
    const grads = new Float32Array(POLICY_SIZE);
    const from = (FEATURES + 1) * HIDDEN;
    let loss = 0;
    for (const { x, action, reward = 1 } of batch) {
      const { h, p } = this.run(x);
      const share = reward / batch.length;
      loss -= share * Math.log(Math.max(p[action], 1e-9));
      const back = new Float32Array(HIDDEN);
      for (let k = 0; k < N; k++) {
        const d = share * (p[k] - (k === action ? 1 : 0));
        const row = from + k * (HIDDEN + 1);
        for (let j = 0; j < HIDDEN; j++) { back[j] += d * this.weights[row + j]; grads[row + j] += d * h[j]; }
        grads[row + HIDDEN] += d;
      }
      for (let j = 0; j < HIDDEN; j++) {
        const d = back[j] * (1 - h[j] * h[j]);
        const row = j * (FEATURES + 1);
        for (let i = 0; i < FEATURES; i++) grads[row + i] += d * x[i];
        grads[row + FEATURES] += d;
      }
    }
    return { loss, grads };
  }

  /** A little decay keeps old habits from becoming certainties, also when only bad suggestions are replayed. */
  public learn(batch: readonly Example[], lr = 0.15): number {
    const { loss, grads } = this.gradient(batch);
    for (let i = 0; i < POLICY_SIZE; i++) this.weights[i] = this.weights[i] * (1 - lr * 1e-3) - lr * Math.max(-1, Math.min(1, grads[i]));
    return loss;
  }
}

function fresh(): Float32Array {
  // The same small start for everyone: differences come from the player alone.
  let s = 7;
  return Float32Array.from({ length: POLICY_SIZE }, () => ((s = (Math.imul(s, 1103515245) + 12345) >>> 0) / 4294967296 - 0.5) * 0.3);
}

// ---------------------------------------------------------------- Learning from play

export const BUFFER = 600;
const SUGGEST_ABOVE = 0.55;
const ENOUGH = 20;
const IGNORED = -0.25;

export interface Habits {
  weights: Float32Array;
  examples: Example[];
  /** The policy guessed each activity before it was told. Right guesses, and those of always naming the commonest one. */
  score: { tried: number; right: number; naive: number };
  counts: number[];
  /** Suggestions made and followed, by activity. A sure policy hardly learns from being ignored, so this is counted as well. */
  made: number[];
  followed: number[];
}

/** The replay buffer around the policy. Pure: storage and timing live outside. */
export class PlaystyleLearner {
  private readonly policy: PlaystylePolicy;
  private readonly examples: Example[];
  private readonly counts: number[];
  private readonly score: Habits['score'];
  private readonly made: number[];
  private readonly followed: number[];
  private seed = 1;

  constructor(saved?: Habits) {
    this.policy = new PlaystylePolicy(saved?.weights);
    this.examples = saved?.examples.slice(-BUFFER) ?? [];
    this.counts = saved?.counts.slice() ?? ACTIVITIES.map(() => 0);
    this.made = saved?.made.slice() ?? ACTIVITIES.map(() => 0);
    this.followed = saved?.followed.slice() ?? ACTIVITIES.map(() => 0);
    this.score = { ...(saved?.score ?? { tried: 0, right: 0, naive: 0 }) };
  }

  /** The player went from `state` to `next`. The guess is scored before anything is learned from it. */
  public observe(state: PlayerState, next: Activity): void {
    const x = features(state);
    const action = ACTIVITIES.indexOf(next);
    const guess = best(this.policy.predict(x));
    if (this.examples.length >= ENOUGH) {
      this.score.tried++;
      if (guess === action) this.score.right++;
      if (best(this.counts) === action) this.score.naive++;
    }
    this.counts[action]++;
    this.remember({ x, action });
    this.replay();
  }

  /** What became of a suggestion. */
  public feedback(state: PlayerState, suggested: Activity, followed: boolean): void {
    const action = ACTIVITIES.indexOf(suggested);
    this.made[action]++;
    if (followed) this.followed[action]++;
    this.remember({ x: features(state), action, reward: followed ? 1 : IGNORED });
    this.replay();
  }

  /** What this player would most likely do next, once the policy knows them well enough to be useful. */
  public suggest(state: PlayerState): { activity: Activity; sure: number } | null {
    if (this.examples.length < ENOUGH || (this.score.tried >= 10 && this.score.right <= this.score.naive)) return null;
    const p = this.policy.predict(features(state));
    const k = best(p);
    const sure = p[k] * ((this.followed[k] + 3) / (this.made[k] + 3));
    return sure >= SUGGEST_ABOVE && ACTIVITIES[k] !== state.recent[0] ? { activity: ACTIVITIES[k], sure } : null;
  }

  public get habits(): Habits {
    return { weights: this.policy.weights.slice(), examples: this.examples.slice(), score: { ...this.score }, counts: this.counts.slice(), made: this.made.slice(), followed: this.followed.slice() };
  }

  private remember(e: Example): void {
    this.examples.push(e);
    if (this.examples.length > BUFFER) this.examples.shift();
  }

  /** New examples are rare, so each one is followed by many looks back at old ones. */
  private replay(rounds = 12, size = 24): void {
    const n = this.examples.length;
    for (let r = 0; r < rounds; r++) {
      const batch = Array.from({ length: Math.min(size, n) }, (_, i) => {
        // The latest are always in, the rest at random.
        this.seed = (Math.imul(this.seed, 1664525) + 1013904223) >>> 0;
        return this.examples[i < 4 ? Math.max(0, n - 1 - i) : this.seed % n];
      });
      this.policy.learn(batch);
    }
  }
}

const best = (p: ArrayLike<number>): number => { let k = 0; for (let i = 1; i < p.length; i++) if (p[i] > p[k]) k = i; return k; };
