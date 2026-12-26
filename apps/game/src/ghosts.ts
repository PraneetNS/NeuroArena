/**
 * How well a model reads three kinds of text it was never fed, in bits per character: plays,
 * Python and encyclopedia entries. Hallucination ghosts and the online rankings use the same
 * numbers. A ghost haunts a mine when the player's model needs more than HAUNTED_ABOVE_BITS there.
 */
import { ByteBPE, PlayerModel, toTinyGPT } from '@na/ml-core';
import { HAUNTED_ABOVE_BITS, MineId, mineExam } from '@na/game-core';
import type { ExamReply, ExamRequest } from './exam.worker.js';

/** Held-out tokens that no page of the world contains, not even the leaked ones (see tests/exam.test.ts). */
export const UNSEEN_PLAYS = [171_000, 172_200] as const;

/** Bits the model needs per character of `text`: its loss, spread over letters rather than pieces. */
export function bitsPerChar(model: PlayerModel, text: string): number {
  const net = toTinyGPT(model);
  const ids = Array.from(ByteBPE.fromJSON(model.tokenizerJson).encode(text));
  const T = model.config.contextLen;
  let nats = 0;
  for (let i = 0; i + 1 < ids.length; i += T) {
    const targets = ids.slice(i + 1, i + 1 + T);
    const inputs = ids.slice(i, i + targets.length);
    nats += (net.forward(inputs, 1, inputs.length, Uint16Array.from(targets)).loss ?? 0) * inputs.length;
  }
  return nats / Math.LN2 / Math.max(1, text.length);
}

export type ExamBits = Record<MineId, number>;

/** `unseenPlays` is held-out play text; the other two mines bring their own. */
export const examTexts = (unseenPlays: string): Record<MineId, string> => ({ forest: unseenPlays, swamp: mineExam('swamp'), ruins: mineExam('ruins') });

/** Runs in a worker: the largest models need several seconds, and the game must not stop for them. */
export function examine(model: PlayerModel, unseenPlays: string): Promise<ExamBits> {
  const worker = new Worker(new URL('./exam.worker.ts', import.meta.url), { type: 'module' });
  return new Promise<ExamBits>((resolve, reject) => {
    worker.onmessage = ({ data }: MessageEvent<ExamReply>) => ('bits' in data ? resolve(data.bits) : reject(new Error(data.error)));
    worker.onerror = () => reject(new Error('The model could not be measured in this browser.'));
    worker.postMessage({ model, texts: examTexts(unseenPlays) } satisfies ExamRequest);
  }).finally(() => worker.terminate());
}

export interface Haunting {
  mine: MineId;
  bits: number;
  haunted: boolean;
}

export const hauntingsFrom = (bits: ExamBits, modelId: string, banished: Partial<Record<MineId, string>>): Haunting[] =>
  (['forest', 'swamp', 'ruins'] as const).map((mine) => ({ mine, bits: bits[mine], haunted: bits[mine] > HAUNTED_ABOVE_BITS && banished[mine] !== modelId }));
