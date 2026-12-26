import type { PlayerModel } from '@na/ml-core';
import { LandscapeScan, SCAN_DEFAULTS, ScanSettings } from './scanCore.js';
import type { ScanReply, ScanRequest } from './scan.worker.js';

export type { LandscapeScan } from './scanCore.js';

export interface ScanOptions extends Partial<ScanSettings> {
  /** From 0 to 1. */
  onProgress?: (share: number) => void;
  signal?: AbortSignal;
}

/**
 * Measures the real loss around a trained model on `tokens`: text it has not seen, cut by the
 * model's own tokenizer. Takes several seconds in its own worker. Aborting stops it at once.
 */
export function scanLandscape(model: PlayerModel, tokens: Uint16Array, { onProgress, signal, ...settings }: ScanOptions = {}): Promise<LandscapeScan> {
  const stopped = (): DOMException => new DOMException('The scan was stopped.', 'AbortError');
  if (signal?.aborted) return Promise.reject(stopped());
  const worker = new Worker(new URL('./scan.worker.ts', import.meta.url), { type: 'module' });
  let stop: (() => void) | undefined;
  return new Promise<LandscapeScan>((resolve, reject) => {
    signal?.addEventListener('abort', stop = () => reject(stopped()));
    worker.onmessage = ({ data }: MessageEvent<ScanReply>) => {
      if ('progress' in data) onProgress?.(data.progress);
      else if ('scan' in data) resolve(data.scan);
      else reject(new Error(data.error));
    };
    worker.onerror = () => reject(new Error('The model could not be measured in this browser.'));
    worker.postMessage({ model, tokens, settings: { ...SCAN_DEFAULTS, ...settings } } satisfies ScanRequest);
  }).finally(() => {
    worker.terminate();
    if (stop) signal?.removeEventListener('abort', stop);
  });
}
