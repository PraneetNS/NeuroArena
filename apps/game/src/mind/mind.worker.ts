/** Runs the companions' language model and the embedder, away from the game. */
import { InterruptableStoppingCriteria, StoppingCriteriaList, TextStreamer, env, pipeline } from '@huggingface/transformers';
import type { FeatureExtractionPipeline, TextGenerationPipeline } from '@huggingface/transformers';
import wasmUrl from '@ort-runtime/ort-wasm-simd-threaded.asyncify.wasm?url';
import mjsUrl from '@ort-runtime/ort-wasm-simd-threaded.asyncify.mjs?url';
import { EMBEDDER } from './models.js';
import type { MindModel } from './models.js';

export interface ChatMessage { role: 'system' | 'user' | 'assistant'; content: string }
export type MindRequest =
  | { id: number; kind: 'load'; model: MindModel; host?: string }
  | { id: number; kind: 'embed'; texts: string[] }
  | { id: number; kind: 'chat'; messages: ChatMessage[]; maxTokens: number }
  | { id: 0; kind: 'stop' };
export type MindReply =
  | { id: number; progress: number }
  | { id: number; token: string }
  | { id: number; done: true; device?: MindModel['device']; vectors?: Float32Array[]; tokensPerSecond?: number }
  | { id: number; error: string };

let chat: TextGenerationPipeline | null = null;
let embedder: FeatureExtractionPipeline | null = null;
const stopper = new InterruptableStoppingCriteria();
const send = (reply: MindReply): void => self.postMessage(reply);

async function load(id: number, model: MindModel, host?: string): Promise<MindModel['device']> {
  // The runtime comes from the game's own server, never from a third party.
  const runtime = env.backends.onnx as { wasm?: { wasmPaths?: unknown } };
  runtime.wasm!.wasmPaths = { wasm: new URL(wasmUrl, self.location.href).href, mjs: new URL(mjsUrl, self.location.href).href };
  env.allowLocalModels = false;
  if (host) env.remoteHost = host;
  const bytes = new Map<string, number>();
  const all = (model.megabytes + EMBEDDER.megabytes) * 1e6;
  let told = 0;
  const progress_callback = (p: { status: string; file?: string; name?: string; loaded?: number }): void => {
    if (p.status !== 'progress' || p.loaded === undefined) return;
    bytes.set(`${p.name}/${p.file}`, p.loaded);
    const share = Math.min(0.99, [...bytes.values()].reduce((a, b) => a + b, 0) / all);
    if (share - told > 0.004) send({ id, progress: (told = share) });
  };
  embedder ??= await pipeline('feature-extraction', EMBEDDER.id, { revision: EMBEDDER.revision, dtype: EMBEDDER.dtype, device: EMBEDDER.device, progress_callback }) as FeatureExtractionPipeline;
  const open = (device: MindModel['device']): Promise<TextGenerationPipeline> =>
    pipeline('text-generation', model.id, { revision: model.revision, dtype: model.dtype, device, progress_callback }) as Promise<TextGenerationPipeline>;
  try {
    chat = await open(model.device);
    await chat('Hi', { max_new_tokens: 1 }); // compiles the shaders now, and shows whether they work
    return model.device;
  } catch (err) {
    if (model.device === 'wasm') throw err;
    // Half-precision files do not run on the processor. The game asks again with a model that does.
    throw new Error(`WEBGPU_FAILED ${err instanceof Error ? err.message : String(err)}`);
  }
}

async function answer(request: MindRequest): Promise<void> {
  if (request.kind === 'stop') return stopper.interrupt();
  const { id } = request;
  try {
    if (request.kind === 'load') return send({ id, done: true, device: await load(id, request.model, request.host) });
    if (request.kind === 'embed') {
      if (!embedder) throw new Error('The model is not loaded.');
      const vectors: Float32Array[] = [];
      for (const text of request.texts) vectors.push(Float32Array.from((await embedder(text, { pooling: 'mean', normalize: true })).data as Float32Array));
      return send({ id, done: true, vectors });
    }
    if (!chat) throw new Error('The model is not loaded.');
    stopper.reset();
    let tokens = 0;
    let first = 0;
    const streamer = new TextStreamer(chat.tokenizer, {
      skip_prompt: true, skip_special_tokens: true,
      callback_function: (token: string) => send({ id, token }),
      token_callback_function: () => { if (tokens++ === 0) first = performance.now(); }
    });
    const stopping_criteria = new StoppingCriteriaList();
    stopping_criteria.push(stopper);
    await chat(request.messages, { max_new_tokens: request.maxTokens, do_sample: true, temperature: 0.2, top_p: 0.9, repetition_penalty: 1.05, streamer, stopping_criteria });
    send({ id, done: true, tokensPerSecond: tokens > 1 ? (tokens - 1) / ((performance.now() - first) / 1000) : 0 });
  } catch (err) {
    send({ id, error: err instanceof Error ? err.message : String(err) });
  }
}

// One thing at a time, except stopping: two generations at once would share one memory.
let queue: Promise<void> = Promise.resolve();
self.onmessage = ({ data }: MessageEvent<MindRequest>) => {
  if (data.kind === 'stop') void answer(data);
  else queue = queue.then(() => answer(data));
};
