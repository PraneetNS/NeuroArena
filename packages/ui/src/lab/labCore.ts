/**
 * What the Lab computes. Every number a player sees there comes from one of these functions,
 * run on their own pages and their own model. No DOM in here, so the tests run it in Node.
 */
import { ByteBPE, NGramEngine, TinyGPT, Xoshiro128StarStar } from '@na/ml-core';
import { DUEL_CONTEXT, DuelRound } from './duelLink.js';

type Rng = { nextFloat(): number };

export const softmax = (logits: ArrayLike<number>, temperature = 1): Float64Array => {
  const out = new Float64Array(logits.length);
  let top = -Infinity;
  for (let i = 0; i < logits.length; i++) top = Math.max(top, logits[i]);
  let sum = 0;
  for (let i = 0; i < logits.length; i++) sum += out[i] = Math.exp((logits[i] - top) / temperature);
  for (let i = 0; i < out.length; i++) out[i] /= sum;
  return out;
};

/** The model's logits for the token after `ids`. */
export function nextLogits(model: TinyGPT, ids: ArrayLike<number>): Float64Array {
  const context = Array.from(ids).slice(-model.config.contextLen);
  const { logits } = model.forward(context, 1, context.length);
  const V = model.config.vocabSize;
  return logits.slice((context.length - 1) * V, context.length * V);
}

export function topTokens(probs: ArrayLike<number>, k: number): Array<{ id: number; p: number }> {
  return Array.from(probs, (p, id) => ({ id, p })).sort((a, b) => b.p - a.p).slice(0, k);
}

const isWord = (t: string): boolean => /^ [A-Za-z]{2,}$/.test(t);

/** Common words are one token each, so a long line of common words is cheap. */
export const TOKEN_CHALLENGE = { letters: 20, tokens: 5, example: 'what shall they have' };

// ---------------------------------------------------------------- Guess the next token

export interface GuessRound {
  /** Where the line starts in the unseen text, so the same round can be sent to a friend. */
  at: number;
  context: string;
  options: Array<{ id: number; text: string; p: number }>;
  answer: number;
  modelPick: number;
}

const wholeWords = new WeakMap<object, Set<number>>();
/** Tokens that usually stand as a complete word in real text. " hon" is mostly the start of "honour", so it is left out. */
function wholeWordTokens(bpe: ByteBPE, text: ArrayLike<number>): Set<number> {
  const known = wholeWords.get(text as object);
  if (known) return known;
  const pieces = new Map<number, string>();
  const piece = (id: number): string => {
    if (!pieces.has(id)) pieces.set(id, bpe.decode([id]));
    return pieces.get(id)!;
  };
  const seen = new Map<number, [whole: number, all: number]>();
  for (let i = 0; i + 1 < Math.min(text.length, 120_000); i++) {
    if (!isWord(piece(text[i]))) continue;
    const count = seen.get(text[i]) ?? [0, 0];
    count[0] += Number(!/^[A-Za-z]/.test(piece(text[i + 1])));
    count[1]++;
    seen.set(text[i], count);
  }
  const words = new Set([...seen].filter(([, [whole, all]]) => whole / all > 0.8).map(([id]) => id));
  wholeWords.set(text as object, words);
  return words;
}

/** A line the model never trained on, its true next word, and three words the model finds plausible. */
export function makeGuessRound(model: TinyGPT, bpe: ByteBPE, unseen: ArrayLike<number>, rng: Rng): GuessRound | null {
  const length = DUEL_CONTEXT;
  const words = wholeWordTokens(bpe, unseen);
  for (let attempt = 0; attempt < 60; attempt++) {
    const at = Math.floor(rng.nextFloat() * (unseen.length - length - 2));
    const answer = unseen[at + length];
    const after = bpe.decode([unseen[at + length + 1]]);
    if (!words.has(answer) || /^[A-Za-z]/.test(after)) continue;
    const ids = Array.from({ length }, (_, i) => unseen[at + i]);
    const probs = softmax(nextLogits(model, ids));
    // "Lord" and "lord" are different tokens but the same choice to a reader.
    const taken = new Set([bpe.decode([answer]).toLowerCase()]);
    const others = topTokens(probs, 60).filter((t) => {
      const text = bpe.decode([t.id]).toLowerCase();
      if (!words.has(t.id) || taken.has(text)) return false;
      taken.add(text);
      return true;
    }).slice(0, 3);
    if (others.length < 3) continue;
    const options = [{ id: answer, p: probs[answer] }, ...others].map((o) => ({ ...o, text: bpe.decode([o.id]).trim() }));
    for (let i = options.length - 1; i > 0; i--) {
      const j = Math.floor(rng.nextFloat() * (i + 1));
      [options[i], options[j]] = [options[j], options[i]];
    }
    return {
      at, context: bpe.decode(ids).replace(/^\S*\s+/, ''), options, answer,
      modelPick: options.reduce((a, b) => (b.p > a.p ? b : a)).id
    };
  }
  return null;
}

/** Rebuilds a friend's round, with this player's own model giving its opinion. */
export function openDuelRound(model: TinyGPT, bpe: ByteBPE, unseen: ArrayLike<number>, round: DuelRound): GuessRound {
  const ids = Array.from({ length: DUEL_CONTEXT }, (_, i) => unseen[round.at + i]);
  const probs = softmax(nextLogits(model, ids));
  const options = round.options.map((id) => ({ id, p: probs[id] ?? 0, text: bpe.decode([id]).trim() }));
  return {
    at: round.at, context: bpe.decode(ids).replace(/^\S*\s+/, ''), options, answer: unseen[round.at + DUEL_CONTEXT],
    modelPick: options.reduce((a, b) => (b.p > a.p ? b : a)).id
  };
}

// ---------------------------------------------------------------- What junk does to a model

export type JunkKind = 'ocr_noise' | 'boilerplate' | 'off_domain';
export const JUNK_KINDS: ReadonlyArray<{ id: JunkKind; label: string; looks: string }> = [
  { id: 'ocr_noise', label: 'Damaged scans', looks: 'Letters swapped for symbols by a bad scanner' },
  { id: 'boilerplate', label: 'Website leftovers', looks: 'Menus, cookie notices and legal text' },
  { id: 'off_domain', label: 'Wrong subject', looks: 'Good writing about something else entirely' }
];

export function junkPages(pages: ReadonlyArray<{ tag: string; text: string }>, kind: JunkKind): string[] {
  return pages.filter((p) => p.tag === kind).map((p) => p.text);
}

/** The stretch of text where the damage is easiest to see. */
export function worstExcerpt(pages: string[], length = 190): string {
  let best = pages[0] ?? '';
  let most = -1;
  for (const page of pages.slice(0, 40)) {
    for (let at = 0; at + length <= page.length; at += 90) {
      const piece = page.slice(at, at + length);
      const odd = (piece.match(/[a-z][0-9@#|$~^*]|[0-9@#|$~^*][a-z]/gi) ?? []).length;
      if (odd > most) [best, most] = [piece, odd];
    }
  }
  return best.slice(0, length).replace(/^\S*\s+/, '').trim();
}

export interface MixResult {
  junkShare: number;
  loss: number;
  tokens: number;
}

/**
 * Trains a word-pair-and-triple counter on a fixed amount of text, part of it junk, and scores it
 * on plays it has not seen. Only the quality of the text changes, never the amount.
 *
 * Pages are drawn from the whole library, and the score is the mean of a few draws: neighbouring
 * pages come from one play, and a single lucky draw can hide what the junk did.
 */
export function trainOnMix(bpe: ByteBPE, good: string[], junk: string[], junkShare: number, unseen: Uint16Array, draws = 4, budget = 24_000): MixResult {
  // Skip the front matter: a table of contents says nothing about how plays are written.
  const start = Math.min(20_000, Math.floor(unseen.length / 3));
  const exam = unseen.subarray(start, start + 16_000);
  let loss = 0;
  for (let draw = 0; draw < draws; draw++) {
    const rng: Rng = new Xoshiro128StarStar(101 + draw);
    const take = (pages: string[], count: number): number[] => {
      const out: number[] = [];
      while (out.length < count && pages.length > 0) out.push(...bpe.encode(pages[Math.floor(rng.nextFloat() * pages.length)] + '\n\n'));
      return out.slice(0, count);
    };
    const junkTokens = Math.round(budget * junkShare);
    const engine = new NGramEngine(bpe, bpe.vocabSize);
    engine.build(Uint16Array.from([...take(good, budget - junkTokens), ...take(junk, junkTokens)]), 3);
    loss += engine.valLoss(3, exam, 2.3, 'kn').valLossPerToken / draws;
  }
  return { junkShare, tokens: budget, loss };
}

// ---------------------------------------------------------------- Learning, one step at a time

/** A tiny network learning one sentence, so the player can press the button that makes it learn. */
export class OneSentenceTrainer {
  public readonly model: TinyGPT;
  public readonly history: number[] = [];
  private m: Float64Array;
  private v: Float64Array;
  private t = 0;

  constructor(public readonly ids: number[], vocabSize: number, seed = 7) {
    this.model = new TinyGPT({ vocabSize, dModel: 24, nLayers: 1, nHeads: 2, dFF: 48, contextLen: Math.max(4, ids.length) }, seed);
    this.m = new Float64Array(this.model.params.length);
    this.v = new Float64Array(this.model.params.length);
    this.history.push(this.measure());
  }

  private get inputs(): number[] { return this.ids.slice(0, -1); }
  private get targets(): Uint16Array { return Uint16Array.from(this.ids.slice(1)); }

  private measure(): number {
    return this.model.forward(this.inputs, 1, this.inputs.length, this.targets).loss ?? NaN;
  }

  /** Guess, measure the error, nudge every weight against it (Adam). Returns the new loss. */
  public step(learningRate: number): number {
    this.model.zeroGrad();
    this.measure();
    this.model.backward(this.targets);
    this.t++;
    const { params, grads } = this.model;
    const fix1 = 1 - 0.9 ** this.t;
    const fix2 = 1 - 0.99 ** this.t;
    for (let i = 0; i < params.length; i++) {
      this.m[i] = 0.9 * this.m[i] + 0.1 * grads[i];
      this.v[i] = 0.99 * this.v[i] + 0.01 * grads[i] * grads[i];
      params[i] -= (learningRate * this.m[i]) / fix1 / (Math.sqrt(this.v[i] / fix2) + 1e-8);
    }
    const loss = this.measure();
    this.history.push(loss);
    return loss;
  }

  /** Probability the network now gives each true next token. */
  public confidence(): number[] {
    const { logits } = this.model.forward(this.inputs, 1, this.inputs.length);
    const V = this.model.config.vocabSize;
    return Array.from(this.targets, (target, i) => softmax(logits.slice(i * V, (i + 1) * V))[target]);
  }
}

// ---------------------------------------------------------------- Words as vectors

/** Whole-word tokens whose vectors point the same way, by cosine similarity. */
export function nearestWords(model: TinyGPT, bpe: ByteBPE, id: number, k = 6): Array<{ id: number; text: string; similarity: number }> {
  const { vocabSize: V, dModel: D } = model.config;
  const table = model.getParamView('tokEmb');
  const mean = new Float64Array(D); // shared offset says nothing about meaning
  for (let i = 0; i < V; i++) for (let d = 0; d < D; d++) mean[d] += table[i * D + d] / V;
  const vector = (i: number): Float64Array => Float64Array.from({ length: D }, (_, d) => table[i * D + d] - mean[d]);
  const size = (a: Float64Array): number => Math.sqrt(a.reduce((s, x) => s + x * x, 0)) || 1;
  const me = vector(id);
  const mySize = size(me);
  const out: Array<{ id: number; text: string; similarity: number }> = [];
  for (let i = 0; i < Math.min(V, bpe.vocabSize); i++) {
    const text = bpe.decode([i]);
    if (i === id || !isWord(text)) continue;
    const other = vector(i);
    out.push({ id: i, text: text.trim(), similarity: me.reduce((s, x, d) => s + x * other[d], 0) / mySize / size(other) });
  }
  return out.sort((a, b) => b.similarity - a.similarity).slice(0, k);
}

/** The single token for " word", if the tokenizer has one. */
export function wordToken(bpe: ByteBPE, word: string): number | null {
  const ids = bpe.encode(` ${word}`);
  return ids.length === 1 ? ids[0] : null;
}

// ---------------------------------------------------------------- Attention

/** How much each earlier token feeds the prediction at `position`, averaged over the last layer's heads. */
export function attentionAt(model: TinyGPT, ids: number[], position: number): number[] {
  const T = ids.length;
  model.forward(ids, 1, T);
  const weights = model.lastCache!.blocks[model.config.nLayers - 1].attnWeights;
  const H = model.config.nHeads;
  return ids.map((_, k) => {
    let sum = 0;
    for (let h = 0; h < H; h++) sum += weights[h * T * T + position * T + k];
    return sum / H;
  });
}

// ---------------------------------------------------------------- Progress and goals

export const STATIONS = ['pages', 'junk', 'tokens', 'guess', 'learn', 'vectors', 'attention', 'speak'] as const;
export type StationId = (typeof STATIONS)[number];

const PROGRESS_KEY = 'na_lab_progress_v1';

export function loadLabProgress(): StationId[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(PROGRESS_KEY) ?? '[]');
    return Array.isArray(saved) ? STATIONS.filter((s) => saved.includes(s)) : [];
  } catch {
    return [];
  }
}

export function saveLabProgress(done: StationId[]): void {
  try { localStorage.setItem(PROGRESS_KEY, JSON.stringify(done)); } catch { /* private window */ }
}

export interface LabModelInfo {
  id: string;
  name: string;
  bestValLoss: number;
  bestStep: number;
  steps: number;
  trainTokens: number;
  pages: number;
  bigramLoss?: number;
  trainedAt: number;
  tokenizerId: string;
  /** Came from a friend: usable, but not the player's own achievement. */
  imported?: boolean;
}

export interface Goal {
  title: string;
  teaches: string;
  done: boolean;
}

export function labGoals(all: LabModelInfo[], stations: StationId[]): Goal[] {
  const models = all.filter((m) => !m.imported);
  const byAge = [...models].sort((a, b) => a.trainedAt - b.trainedAt);
  const improved = byAge.some((m, i) => byAge.slice(0, i).some((o) => o.tokenizerId === m.tokenizerId && m.bestValLoss < o.bestValLoss - 0.02));
  return [
    { title: 'Train your first model', teaches: 'Pages become tokens, and tokens become weights.', done: models.length > 0 },
    { title: 'Beat counting', teaches: 'A network that only matches word-pair counts has not learned language yet.', done: models.some((m) => m.bigramLoss !== undefined && m.bestValLoss < m.bigramLoss) },
    { title: 'Beat your own best model', teaches: 'Change one thing at a time and you will know what helped.', done: improved },
    { title: 'Train on 100,000 tokens', teaches: 'With too little text a model memorises instead of learning.', done: models.some((m) => m.trainTokens >= 100_000) },
    { title: 'Finish all eight stations', teaches: 'The whole path from a page to a sentence.', done: stations.length === STATIONS.length }
  ];
}

/** What to try next, read from how the last run went. */
export function nextExperiment(models: LabModelInfo[]): string {
  const last = models.filter((m) => !m.imported).sort((a, b) => b.trainedAt - a.trainedAt)[0];
  if (!last) return 'Collect about 50 pages, then train at the Workbench. Your results will appear here.';
  if (last.bestStep < last.steps * 0.5) {
    return `${last.name} was at its best at step ${last.bestStep.toLocaleString('en-US')} of ${last.steps.toLocaleString('en-US')} and then started memorising. It needs more pages, not more steps.`;
  }
  if (last.bestStep >= last.steps * 0.95) return `${last.name} was still improving when it stopped. Give it more steps.`;
  return `${last.name} used its steps well. More clean pages, or a larger network, is the next thing to try.`;
}
