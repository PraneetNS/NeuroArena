/**
 * Single Canonical Shakespeare TRAIN / VAL Split Definition.
 *
 * ONE source of truth imported by all scripts, the ledger, the Workbench,
 * the Loom, the Oracle, and the game corpus loader:
 *
 * - Split ID:     shakespeare-4play-v2
 * - General VAL:  4 complete works (2 comedies, 1 tragedy, 1 history) = 214,980 bpe1024-v2 tokens
 * - Canonical TRAIN: all other 40 works = 2,080,093 bpe1024-v2 tokens
 * - Exact 32-gram overlap (General VAL in Canonical TRAIN): 0 / 214,949 (0.0000%)
 * - Exact 128-window overlap (General VAL in Canonical TRAIN): 0 / 1,679 (0.0000%)
 */

export interface CanonicalWorkMetadata {
  title: string;
  genre: 'comedy' | 'tragedy' | 'history' | 'poetry';
  characters: number;
}

export const CANONICAL_SPLIT_ID = 'shakespeare-4play-v2' as const;
export const CANONICAL_TOKENIZER_ID = 'bpe1024-v2' as const;
export const CANONICAL_TOKENIZER_SHA256 =
  '5f63788d1f7b412b9a224be47e62643e3aeec17f53d6cd4f930470046b08007d' as const;

export const CANONICAL_VAL_WORKS: readonly CanonicalWorkMetadata[] = [
  { title: 'THE COMEDY OF ERRORS', genre: 'comedy', characters: 88328 },
  { title: 'ALL’S WELL THAT ENDS WELL', genre: 'comedy', characters: 134619 },
  { title: 'THE TRAGEDY OF ANTONY AND CLEOPATRA', genre: 'tragedy', characters: 152395 },
  { title: 'THE LIFE AND DEATH OF KING JOHN', genre: 'history', characters: 121394 }
] as const;

export const SEALED_TEST_WORKS: readonly CanonicalWorkMetadata[] = [
  { title: 'THE TRAGEDY OF HAMLET, PRINCE OF DENMARK', genre: 'tragedy', characters: 177936 },
  { title: 'THE FIRST PART OF KING HENRY THE FOURTH', genre: 'history', characters: 141707 },
  { title: 'THE TWO GENTLEMEN OF VERONA', genre: 'comedy', characters: 101927 }
] as const;

/**
 * Sealed Test Set (L1: The Verdict).
 * 3 whole plays drawn deterministically (seed 42: 1 tragedy, 1 comedy, 1 history) from
 * Canonical TRAIN and removed from the world's page generator (37-work world corpus).
 * Loaded lazily ONLY at Verdict time; never shown in Loom, Workbench validation, or Observatory.
 * NOTE: The shipped Elder-H checkpoint was pretrained on all 40 works of Canonical TRAIN
 * (including these 3 plays), so Elder-H is NEVER scored on the Sealed Test set.
 */
export const SEALED_TEST_SPLIT = {
  id: 'shakespeare-sealed-3play-v1',
  seed: 42,
  tokenizerId: CANONICAL_TOKENIZER_ID,
  works: SEALED_TEST_WORKS,
  chars: 421565,
  tokens: 180159,
  charsPerToken: 2.34,
  bytes: 360318,
  tokensSha256: '0f90b4e31bfaa71fbf167d3de75299d54fd63334b8ed0e850522cb3775c63c51',
  assetPath: '/assets/sealed_test_0f90b4e3.bin',
  worldCorpusPath: '/data/world_corpus_37works.txt',
  worldCorpusChars: 4440703,
  worldCorpusWorksCount: 37,
  worldCorpusSha256: '8d856877dd1cbf26e05a256ed9bcc31c62f0e1389cc1f6274122f7f7b9db0a7b',
  elderTrainedOnSealedTest: true
} as const;

export const CANONICAL_SPLIT = {
  splitId: CANONICAL_SPLIT_ID,
  edition: 'Project Gutenberg eBook #100',
  tokenizerId: CANONICAL_TOKENIZER_ID,
  tokenizerSha256: CANONICAL_TOKENIZER_SHA256,
  vocabSize: 1024,
  totalWorks: 44,
  trainWorksCount: 40,
  valWorksCount: 4,
  splitSeed: 42,
  valWorks: CANONICAL_VAL_WORKS,
  train: {
    chars: 4862508,
    tokens: 2080093,
    charsPerToken: 2.338,
    textSha256: 'b046b955b5349615e48d6e219d5d7b019d8d0d9ec42e699654aca4a690276aec',
    tokensSha256: 'bad4bc9fce4367e4d444e49e71b2608005e58a0f7193c8b5cfef4e3593f1588b'
  },
  val: {
    chars: 496745,
    tokens: 214980,
    charsPerToken: 2.311,
    textSha256: 'df280a49f5c59dcda9db8e0da57e8ad5d1ccf7fb5281d388c5c0ccd6e94c1d2f',
    tokensSha256: '8e0580fdfb6e25a38075a37e79032f141a1732aa98027619b271bbda3aba4ac9'
  }
} as const;

export interface ExactOverlapResult {
  hits32: number;
  total32: number;
  fraction32: number;
  hitsSliding128: number;
  totalSliding128: number;
  fractionSliding128: number;
  hitsNonOverlap128: number;
  totalNonOverlap128: number;
  fractionNonOverlap128: number;
}

/**
 * Computes exact 32-gram and 128-token-window overlap of `evalTokens` inside `trainTokens`.
 * Uses a 5-token (50-bit exact double) prefix index over `evalTokens` for ~0.5 s runtime on 2.08M tokens.
 */
export function computeExactTokenOverlap(
  trainTokens: Uint16Array | Uint32Array,
  evalTokens: Uint16Array | Uint32Array
): ExactOverlapResult {
  const total32 = Math.max(0, evalTokens.length - 31);
  const totalSliding128 = Math.max(0, evalTokens.length - 127);
  const totalNonOverlap128 = Math.floor(evalTokens.length / 128);

  if (total32 === 0 || trainTokens.length < 32) {
    return {
      hits32: 0,
      total32,
      fraction32: 0,
      hitsSliding128: 0,
      totalSliding128,
      fractionSliding128: 0,
      hitsNonOverlap128: 0,
      totalNonOverlap128,
      fractionNonOverlap128: 0
    };
  }

  const evalByKey = new Map<number, number[]>();
  for (let i = 0; i <= evalTokens.length - 32; i++) {
    const h =
      (((evalTokens[i] * 1024 + evalTokens[i + 1]) * 1024 + evalTokens[i + 2]) * 1024 +
        evalTokens[i + 3]) *
        1024 +
      evalTokens[i + 4];
    let arr = evalByKey.get(h);
    if (!arr) {
      arr = [];
      evalByKey.set(h, arr);
    }
    arr.push(i);
  }

  const matched32 = new Uint8Array(evalTokens.length);
  const matched128 = new Uint8Array(evalTokens.length);

  for (let i = 0; i <= trainTokens.length - 32; i++) {
    const h =
      (((trainTokens[i] * 1024 + trainTokens[i + 1]) * 1024 + trainTokens[i + 2]) * 1024 +
        trainTokens[i + 3]) *
        1024 +
      trainTokens[i + 4];
    const starts = evalByKey.get(h);
    if (!starts) continue;
    for (let k = 0; k < starts.length; k++) {
      const v = starts[k];
      if (matched32[v] && (v > evalTokens.length - 128 || matched128[v])) continue;
      let j = 5;
      while (j < 32 && trainTokens[i + j] === evalTokens[v + j]) j++;
      if (j === 32) {
        matched32[v] = 1;
        if (i <= trainTokens.length - 128 && v <= evalTokens.length - 128 && !matched128[v]) {
          while (j < 128 && trainTokens[i + j] === evalTokens[v + j]) j++;
          if (j === 128) matched128[v] = 1;
        }
      }
    }
  }

  let hits32 = 0;
  let hitsSliding128 = 0;
  let hitsNonOverlap128 = 0;
  for (let v = 0; v < total32; v++) if (matched32[v]) hits32++;
  for (let v = 0; v < totalSliding128; v++) if (matched128[v]) hitsSliding128++;
  for (let b = 0; b < totalNonOverlap128; b++) if (matched128[b * 128]) hitsNonOverlap128++;

  return {
    hits32,
    total32,
    fraction32: total32 > 0 ? hits32 / total32 : 0,
    hitsSliding128,
    totalSliding128,
    fractionSliding128: totalSliding128 > 0 ? hitsSliding128 / totalSliding128 : 0,
    hitsNonOverlap128,
    totalNonOverlap128,
    fractionNonOverlap128: totalNonOverlap128 > 0 ? hitsNonOverlap128 / totalNonOverlap128 : 0
  };
}
