/**
 * What the Tokenizer Forge computes. A real byte-pair tokenizer is trained on the player's own
 * pages, then measured on each kind of text in the world. No DOM here, so tests run it in Node.
 */
import { ByteBPE } from '@na/ml-core';

/** Below this, merges reflect a handful of pages rather than a language. */
export const MIN_FORGE_CHARS = 20_000;
/** Training text used for merges; more adds time without changing which pairs are frequent. */
export const FORGE_CHARS = 250_000;

export interface Sample {
  label: string;
  text: string;
}

export interface Measure {
  label: string;
  standard: number;
  forged: number;
}

export function forgeTokenizer(pages: string[], vocabSize: number): ByteBPE {
  const total = pages.reduce((n, page) => n + page.length + 2, 0);
  // Over the limit, every page gives an equal share, so none is left out of the merges.
  const share = total > FORGE_CHARS ? Math.floor(FORGE_CHARS / Math.max(1, pages.length)) - 2 : Infinity;
  const text = pages.map((page) => page.slice(0, share)).join('\n\n');
  if (text.length < MIN_FORGE_CHARS) throw new Error(`The Forge needs at least ${MIN_FORGE_CHARS.toLocaleString('en-US')} characters of pages. You have ${text.length.toLocaleString('en-US')}.`);
  const bpe = new ByteBPE('bpe1024-v2');
  bpe.train(text, vocabSize, 2);
  return bpe;
}

/** Pieces per character: lower means shorter sequences, so less work per page. */
export const piecesPerChar = (bpe: ByteBPE, text: string): number => (text.length === 0 ? 0 : bpe.encode(text).length / text.length);

export function compare(standard: ByteBPE, forged: ByteBPE, samples: Sample[]): Measure[] {
  return samples.map((s) => ({ label: s.label, standard: piecesPerChar(standard, s.text), forged: piecesPerChar(forged, s.text) }));
}

/** The longest pieces the tokenizer learned: what it treats as a single unit. */
export function longestPieces(bpe: ByteBPE, count = 12): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (let id = bpe.vocabSize - 1; id >= 256; id--) {
    const text = bpe.decode([id]);
    if (/[^\x20-\x7e\n]/.test(text) || text.trim().length < 3 || seen.has(text)) continue;
    seen.add(text);
    out.push(text);
  }
  return out.sort((a, b) => b.length - a.length).slice(0, count);
}
