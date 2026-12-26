/** Measures a model away from the game's own thread. */
import type { PlayerModel } from '@na/ml-core';
import type { MineId } from '@na/game-core';
import { ExamBits, bitsPerChar } from './ghosts.js';

export interface ExamRequest { model: PlayerModel; texts: Record<MineId, string> }
export type ExamReply = { bits: ExamBits } | { error: string };

self.onmessage = ({ data: { model, texts } }: MessageEvent<ExamRequest>) => {
  try {
    self.postMessage({ bits: { forest: bitsPerChar(model, texts.forest), swamp: bitsPerChar(model, texts.swamp), ruins: bitsPerChar(model, texts.ruins) } } satisfies ExamReply);
  } catch (err) {
    self.postMessage({ error: err instanceof Error ? err.message : String(err) } satisfies ExamReply);
  }
};
