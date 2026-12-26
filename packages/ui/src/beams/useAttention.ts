/**
 * Reads the attention of a model that is writing somewhere else (usually on the graphics card, which
 * does not hand attention out). A copy of the same weights reads the same words in a worker, one
 * request at a time and always the newest, so the text never waits for the picture.
 */
import { useEffect, useRef, useState } from 'react';
import type { ByteBPE, GPTConfig } from '@na/ml-core';
import { AttentionGrid, covers, windowStart } from './beamCore.js';
import type { AttentionRequest } from './attention.worker.js';

/** Everything needed to run a model a second time. */
export interface AttentionSource {
  config: GPTConfig;
  weights: Float32Array;
  tokenizer: ByteBPE;
}

const NO_WEIGHTS = 'No beams for this model: its weights are not on this page.';
const FAILED = 'No beams: this browser could not run a second copy of the model.';

/** Loads a model's weights the first time `wanted` is true, and keeps the last one. */
export function useAttentionSource(modelId: string | undefined, load: ((id: string) => Promise<AttentionSource | null>) | undefined, wanted: boolean) {
  const [state, setState] = useState<{ id?: string; source: AttentionSource | null; problem: string | null }>({ source: null, problem: null });
  const loader = useRef(load);
  loader.current = load;
  useEffect(() => {
    if (!wanted || modelId === undefined || state.id === modelId) return;
    let stale = false;
    Promise.resolve(loader.current?.(modelId) ?? null)
      .then((source) => { if (!stale) setState({ id: modelId, source, problem: source ? null : NO_WEIGHTS }); })
      .catch((err) => {
        console.warn('Could not load the weights for the beams:', err);
        if (!stale) setState({ id: modelId, source: null, problem: NO_WEIGHTS });
      });
    return () => { stale = true; };
  }, [modelId, wanted, state.id]);
  return state.id === modelId ? state : { source: null, problem: null };
}

/**
 * Attention for the word at `word` of `ids` (-1 for none). `textKey` names the text: a grid read
 * from one text is never used for another.
 */
export function useAttention(source: AttentionSource | null, ids: readonly number[], word: number, textKey: string): { grid: AttentionGrid | null; problem: string | null } {
  const [read, setRead] = useState<{ key: string; grid: AttentionGrid } | null>(null);
  const [failed, setFailed] = useState(false);
  const worker = useRef<Worker | null>(null);
  const reading = useRef<string | null>(null);
  const [idle, setIdle] = useState(0); // goes up when the worker is free again

  useEffect(() => {
    if (!source || failed) return;
    const w = new Worker(new URL('./attention.worker.ts', import.meta.url), { type: 'module' });
    w.onmessage = ({ data }: MessageEvent<AttentionGrid>) => {
      setRead({ key: reading.current!, grid: data });
      reading.current = null;
      setIdle((i) => i + 1);
    };
    w.onerror = (e) => { console.warn('The beams stopped:', e.message); setFailed(true); };
    w.postMessage({ kind: 'model', config: source.config, weights: source.weights } satisfies AttentionRequest);
    worker.current = w;
    return () => { w.terminate(); worker.current = null; reading.current = null; setRead(null); };
  }, [source, failed]);

  const contextLen = source?.config.contextLen ?? 0;
  const grid = read && read.key === textKey ? read.grid : null;
  const ready = covers(grid, word, contextLen);
  useEffect(() => {
    if (!worker.current || word < 1 || word > ids.length || ready || reading.current !== null) return;
    const start = windowStart(word, contextLen);
    // Read as far as the window reaches: one pass then answers for every word in it.
    const upTo = ids.slice(start, start + contextLen);
    reading.current = textKey;
    worker.current.postMessage({ kind: 'read', ids: upTo, start } satisfies AttentionRequest);
  }, [ids, word, ready, textKey, contextLen, source, idle]);

  return { grid: ready ? grid : null, problem: failed ? FAILED : null };
}
