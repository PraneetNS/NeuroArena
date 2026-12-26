import { resolveTrainerOverride } from '@na/ml-core';
/**
 * The language models the companions run on. They are downloaded once, after the player agrees, and the
 * browser keeps them. Revisions are pinned: a changed file upstream can never reach a player unnoticed.
 * Set VITE_MODEL_HOST to serve them from your own CDN, with the same folder layout as Hugging Face.
 */

export interface MindModel {
  id: string;
  revision: string;
  dtype: 'q4f16' | 'q4' | 'q8';
  device: 'webgpu' | 'wasm';
  megabytes: number;
  name: string;
}

const BIG = { id: 'HuggingFaceTB/SmolLM2-360M-Instruct', revision: 'a10cc1512eabd3dde888204e902eca88bddb4951', name: 'SmolLM2 360M' };
const SMALL = { id: 'HuggingFaceTB/SmolLM2-135M-Instruct', revision: '12fd25f77366fa6b3b4b768ec3050bf629380bac', name: 'SmolLM2 135M' };

/** Turns text into 384 numbers whose direction is its meaning. */
export const EMBEDDER: MindModel = { id: 'Xenova/all-MiniLM-L6-v2', revision: '751bff37182d3f1213fa05d7196b954e230abad9', dtype: 'q8', device: 'wasm', megabytes: 23, name: 'MiniLM' };

export type MindHardware = { webgpu: boolean; f16: boolean };

/** The big model needs a graphics card with 16-bit shaders; without them its file is larger and slower. */
export const chooseModel = ({ webgpu, f16 }: MindHardware): MindModel =>
  webgpu && f16 ? { ...BIG, dtype: 'q4f16', device: 'webgpu', megabytes: 273 }
    : webgpu ? { ...SMALL, dtype: 'q4', device: 'webgpu', megabytes: 182 }
    : { ...SMALL, dtype: 'q8', device: 'wasm', megabytes: 137 };

export async function mindHardware(): Promise<MindHardware> {
  if (resolveTrainerOverride() === 'cpu') return { webgpu: false, f16: false }; // the player keeps the graphics card free
  try {
    const adapter = await (navigator as Navigator & { gpu?: { requestAdapter(o: object): Promise<{ features: Set<string>; info?: { isFallbackAdapter?: boolean } } | null> } }).gpu?.requestAdapter({ powerPreference: 'high-performance' });
    if (adapter && !adapter.info?.isFallbackAdapter) return { webgpu: true, f16: adapter.features.has('shader-f16') };
  } catch { /* no usable graphics card */ }
  return { webgpu: false, f16: false };
}
