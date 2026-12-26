/** Measures the surroundings of a model away from the game's own thread. */
import { toTinyGPT } from '@na/ml-core';
import type { PlayerModel } from '@na/ml-core';
import { LandscapeScan, ScanSettings, scanGrid } from './scanCore.js';

export interface ScanRequest { model: PlayerModel; tokens: Uint16Array; settings: ScanSettings }
export type ScanReply = { progress: number } | { scan: LandscapeScan } | { error: string };

self.onmessage = ({ data: { model, tokens, settings } }: MessageEvent<ScanRequest>) => {
  try {
    const scan = scanGrid(toTinyGPT(model), tokens, settings, (done, total) => self.postMessage({ progress: done / total } satisfies ScanReply));
    self.postMessage({ scan } satisfies ScanReply);
  } catch (err) {
    self.postMessage({ error: err instanceof Error ? err.message : String(err) } satisfies ScanReply);
  }
};
