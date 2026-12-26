/**
 * The Sentence Door. Each lock shows the start of a line from a play; it opens when the player's
 * own model ranks the missing word high enough among all the words it knows: in its five best
 * guesses for the first lock, its two best for the second, and first for the last. The X-Ray Goggles show
 * which earlier words each attention head looked at while it read the line.
 */
import { ByteBPE, TinyGPT } from '@na/ml-core';
import { softmax } from '../lab/labCore.js';

export interface GateLock {
  prompt: string;
  answer: string;
  /** Why the answer follows, for after the attempt. */
  why: string;
  /** The answer must be among this many of the model's best guesses. */
  within: number;
}

/** Measured on Sprint models: the first answer lands in their top five, the second in their top two about half the time; the third needs a well-trained model. */
export const GATE_LOCKS: readonly GateLock[] = [
  { prompt: 'How now, my', answer: 'lord', why: '"my" is followed by "lord" more often than by any other word in the plays.', within: 5 },
  { prompt: 'Speak, I', answer: 'will', why: 'After a command, "I" usually answers with "will": the model has to look past "I" to "Speak".', within: 2 },
  { prompt: 'Give me your', answer: 'hand', why: '"your" alone could precede anything. "Give me" narrows it to things one can hand over.', within: 1 }
];

export interface Guess {
  id: number;
  word: string;
  p: number;
}

export interface LockReading {
  /** Tokens of the prompt, as the model reads them. */
  tokens: string[];
  ids: number[];
  /** attention[layer][head][query][key]: how much each token looked at each earlier one. */
  attention: number[][][][];
  /** The model's best five whole-word guesses for the next word. */
  guesses: Guess[];
  /** Where the answer ranks among those words, from 1. */
  rank: number;
  pAnswer: number;
  open: boolean;
}

const isWord = (t: string): boolean => /^ [A-Za-z]{2,}$/.test(t);

export function readLock(model: TinyGPT, bpe: ByteBPE, lock: GateLock): LockReading {
  const ids = Array.from(bpe.encode(lock.prompt));
  const T = ids.length;
  const { logits } = model.forward(ids, 1, T);
  const { nLayers, nHeads, vocabSize: V } = model.config;
  const attention: number[][][][] = [];
  for (let l = 0; l < nLayers; l++) {
    const raw = model.lastCache!.blocks[l].attnWeights;
    attention.push(Array.from({ length: nHeads }, (_, h) => Array.from({ length: T }, (_, q) => Array.from({ length: T }, (_, k) => raw[h * T * T + q * T + k]))));
  }
  const probs = softmax(logits.slice((T - 1) * V, T * V));
  const answerId = bpe.encode(` ${lock.answer}`)[0];
  const words = Array.from(probs, (p, id) => ({ id, p }))
    .filter((w) => w.id < bpe.vocabSize && (w.id === answerId || isWord(bpe.decode([w.id]))))
    .sort((a, b) => b.p - a.p);
  const rank = words.findIndex((w) => w.id === answerId) + 1;
  return {
    tokens: ids.map((id) => bpe.decode([id])),
    ids,
    attention,
    guesses: words.slice(0, 5).map((w) => ({ id: w.id, word: bpe.decode([w.id]).trim(), p: w.p })),
    rank,
    pAnswer: probs[answerId],
    open: rank >= 1 && rank <= lock.within
  };
}

const KEY = 'na_gate_v1';
export function loadOpenLocks(): number[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(saved) ? GATE_LOCKS.map((_, i) => i).filter((i) => saved.includes(i)) : [];
  } catch {
    return [];
  }
}
export function saveOpenLocks(open: number[]): void {
  try { localStorage.setItem(KEY, JSON.stringify(open)); } catch { /* private window */ }
}
