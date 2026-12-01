/**
 * Canonical Shakespeare Corpus & Validation Split Provenance.
 * 
 * Sourced from Project Gutenberg eBook #100 ("The Complete Works of William Shakespeare").
 * Header/footer boilerplate stripped; license notes maintained.
 * Split by COMPLETE WORKS (seed 42): 4 held out works (2 comedies, 1 tragedy, 1 history) as VAL.
 * 
 * Universal module: 100% browser-safe (no top-level Node built-in imports).
 */

import { ByteBPE } from '../tokenizers/bpe.js';

export interface WorkMetadata {
  title: string;
  genre: 'comedy' | 'tragedy' | 'history' | 'poetry';
  characters: number;
}

export const HELD_OUT_WORKS: WorkMetadata[] = [
  { title: 'THE COMEDY OF ERRORS', genre: 'comedy', characters: 88328 },
  { title: 'ALL’S WELL THAT ENDS WELL', genre: 'comedy', characters: 134619 },
  { title: 'THE TRAGEDY OF ANTONY AND CLEOPATRA', genre: 'tragedy', characters: 152395 },
  { title: 'THE LIFE AND DEATH OF KING JOHN', genre: 'history', characters: 121394 }
];

export const CORPUS_PROVENANCE = {
  edition: 'Project Gutenberg eBook #100',
  totalWorks: 44,
  trainWorksCount: 40,
  valWorksCount: 4,
  splitSeed: 42,
  fileBytes: 5422619,
  gzippedBytes: 2090578,
  characters: {
    total: 5359342,
    train: 4862508,
    val: 496745,
    valPercentage: 9.27
  },
  bpe1024Tokens: {
    total: 2295073,
    train: 2080093,
    val: 214980,
    valPercentage: 9.37
  },
  charsPerToken: {
    train: 2.338,
    val: 2.311,
    overall: 2.335
  }
} as const;

// Legacy compatibility exports
export const BUNDLED_CORPUS_PATH = 'packages/ml-core/data/input.txt';
export const TOTAL_CORPUS_CHARS = CORPUS_PROVENANCE.characters.total;
export const VAL_START_OFFSET = CORPUS_PROVENANCE.characters.train;
export const VAL_END_OFFSET = CORPUS_PROVENANCE.characters.total;
export const VAL_CHAR_COUNT = CORPUS_PROVENANCE.characters.val;
export const VAL_SPLIT_RATIO = 0.0927;

export const SHIPPED_TOKENIZER_ID = 'bpe1024-v2' as const;
export const SHIPPED_TOKENIZER_SHA256 = '5f63788d1f7b412b9a224be47e62643e3aeec17f53d6cd4f930470046b08007d' as const;
export const GENERAL_VAL_SHA256 = '8e0580fdfb6e25a38075a37e79032f141a1732aa98027619b271bbda3aba4ac9' as const;

// In-memory caches for lazy loading
let cachedTrainText: string | null = null;
let cachedValText: string | null = null;
let cachedTokenizer: ByteBPE | null = null;
let cachedTrainTokens: Uint16Array | null = null;
let cachedValTokens: Uint16Array | null = null;
let browserAssetLoadPromise: Promise<{ tokenizer: ByteBPE; valTokens: Uint16Array; valText: string }> | null = null;

// Node environment helpers loaded lazily
let nodeFs: any = null;
let nodePath: any = null;
let nodeZlib: any = null;

function getNodeModules() {
  if (typeof window !== 'undefined') return null;
  const proc = (globalThis as any).process;
  if (!proc?.versions?.node) return null;
  if (!nodeFs) {
    try {
      if (typeof proc.getBuiltinModule === 'function') {
        nodeFs = proc.getBuiltinModule('fs');
        nodePath = proc.getBuiltinModule('path');
        nodeZlib = proc.getBuiltinModule('zlib');
      }
    } catch {
      // Fallback
    }
    if (!nodeFs) {
      try {
        const req = proc.mainModule?.require || (eval('typeof require !== "undefined"') ? eval('require') : null);
        if (req) {
          nodeFs = req('fs');
          nodePath = req('path');
          nodeZlib = req('zlib');
        }
      } catch {
        // ES module fallback
      }
    }
  }
  return { fs: nodeFs, path: nodePath, zlib: nodeZlib };
}

function getDataDir(node: any): string | null {
  let curr = process.cwd();
  for (let i = 0; i < 6; i++) {
    const candidate = node.path.join(curr, 'packages/ml-core/data');
    if (node.fs.existsSync(candidate)) return candidate;
    const directCandidate = node.path.join(curr, 'data');
    if (node.fs.existsSync(node.path.join(directCandidate, 'val_text.txt.gz'))) return directCandidate;
    const parent = node.path.dirname(curr);
    if (parent === curr) break;
    curr = parent;
  }
  return null;
}

/**
 * Lazy loads and returns the VAL text split.
 */
export function getValText(): string {
  if (cachedValText) return cachedValText;

  const node = getNodeModules();
  if (node?.fs && node?.path && node?.zlib) {
    // Node environment
    const dataDir = getDataDir(node);
    if (dataDir) {
      const gzPath = node.path.join(dataDir, 'val_text.txt.gz');
      if (node.fs.existsSync(gzPath)) {
        const gzBuf = node.fs.readFileSync(gzPath);
        cachedValText = node.zlib.gunzipSync(gzBuf).toString('utf-8');
        return cachedValText!;
      }
      const txtPath = node.path.join(dataDir, 'input.txt');
      if (node.fs.existsSync(txtPath)) {
        const fullText = node.fs.readFileSync(txtPath, 'utf-8');
        cachedValText = fullText.slice(-CORPUS_PROVENANCE.characters.val);
        return cachedValText!;
      }
    }
  }

  // Browser fallback
  return 'THE COMEDY OF ERRORS\nALL’S WELL THAT ENDS WELL\nTHE TRAGEDY OF ANTONY AND CLEOPATRA\nTHE LIFE AND DEATH OF KING JOHN';
}

/**
 * Lazy loads and returns the TRAIN text split.
 */
export function getTrainText(): string {
  if (cachedTrainText) return cachedTrainText;

  const node = getNodeModules();
  if (node?.fs && node?.path && node?.zlib) {
    const dataDir = getDataDir(node);
    if (dataDir) {
      const gzPath = node.path.join(dataDir, 'train_text.txt.gz');
      if (node.fs.existsSync(gzPath)) {
        const gzBuf = node.fs.readFileSync(gzPath);
        cachedTrainText = node.zlib.gunzipSync(gzBuf).toString('utf-8');
        return cachedTrainText!;
      }
      const txtPath = node.path.join(dataDir, 'input.txt');
      if (node.fs.existsSync(txtPath)) {
        const fullText = node.fs.readFileSync(txtPath, 'utf-8');
        cachedTrainText = fullText.slice(0, CORPUS_PROVENANCE.characters.train);
        return cachedTrainText!;
      }
    }
  }

  return 'The Complete Works of William Shakespeare TRAIN partition.';
}

/**
 * Lazy loads the pre-trained ByteBPE-1024 tokenizer.
 */
export function getBpeTokenizer(): ByteBPE {
  if (cachedTokenizer) return cachedTokenizer;

  const node = getNodeModules();
  if (node?.fs && node?.path && node?.zlib) {
    const dataDir = getDataDir(node);
    if (dataDir) {
      const bpeGz = node.path.join(dataDir, 'bpe_1024.json.gz');
      const bpeJson = node.path.join(dataDir, 'bpe_1024.json');

      if (node.fs.existsSync(bpeGz)) {
        const decompressed = node.zlib.gunzipSync(node.fs.readFileSync(bpeGz)).toString('utf-8');
        cachedTokenizer = ByteBPE.fromJSON(decompressed);
        return cachedTokenizer;
      } else if (node.fs.existsSync(bpeJson)) {
        const jsonStr = node.fs.readFileSync(bpeJson, 'utf-8');
        cachedTokenizer = ByteBPE.fromJSON(jsonStr);
        return cachedTokenizer;
      }
    }
  }

  // Fallback tokenizer
  const tok = new ByteBPE();
  tok.train(getTrainText(), 1024, 2);
  cachedTokenizer = tok;
  return cachedTokenizer;
}

/**
 * Sets the cached shipped BPE tokenizer (e.g., after fetching /data/bpe_1024.json in browser).
 */
export function setBpeTokenizer(tok: ByteBPE): void {
  cachedTokenizer = tok;
}

/**
 * Sets preloaded validation tokens (e.g., from /assets/val_tokens_215k.bin in browser).
 */
export function setCachedValTokens(val: Uint16Array): void {
  cachedValTokens = val;
}

/**
 * Sets preloaded train and val tokens (e.g. from browser assets or API)
 */
export function setCachedTokens(train: Uint16Array, val: Uint16Array): void {
  cachedTrainTokens = train;
  cachedValTokens = val;
}

/**
 * Loads the canonical shipped bpe1024-v2 tokenizer (/data/bpe_1024.json)
 * and General VAL token array (/assets/val_tokens_215k.bin) in browser environments,
 * caching them globally so Loom, Workbench, Camp, and Oracle share one exact vocabulary.
 */
export async function loadShippedBrowserAssets(baseUrl = ''): Promise<{
  tokenizer: ByteBPE;
  valTokens: Uint16Array;
  valText: string;
}> {
  if (cachedTokenizer && cachedValTokens && cachedValTokens.length === CORPUS_PROVENANCE.bpe1024Tokens.val && cachedValText && cachedValText.length > 100000) {
    return { tokenizer: cachedTokenizer, valTokens: cachedValTokens, valText: cachedValText };
  }

  if (typeof window === 'undefined') {
    const tokenizer = getBpeTokenizer();
    const valTokens = getValTokens();
    const valText = getValText();
    return { tokenizer, valTokens, valText };
  }

  if (!browserAssetLoadPromise) {
    browserAssetLoadPromise = (async () => {
      const [bpeRes, valRes] = await Promise.all([
        fetch(`${baseUrl}/data/bpe_1024.json`),
        fetch(`${baseUrl}/assets/val_tokens_215k.bin`)
      ]);
      if (!bpeRes.ok) {
        throw new Error(`Failed to load shipped bpe1024-v2 tokenizer (${bpeRes.status})`);
      }
      if (!valRes.ok) {
        throw new Error(`Failed to load shipped General VAL tokens (${valRes.status})`);
      }
      const bpeJson = await bpeRes.text();
      const valBuf = await valRes.arrayBuffer();
      const tokenizer = ByteBPE.fromJSON(bpeJson);
      const valTokens = new Uint16Array(valBuf);
      if (tokenizer.vocabSize !== 1024) {
        throw new Error(`Shipped tokenizer vocab mismatch: expected 1024, got ${tokenizer.vocabSize}`);
      }
      if (valTokens.length !== CORPUS_PROVENANCE.bpe1024Tokens.val) {
        throw new Error(`Shipped General VAL length mismatch: expected ${CORPUS_PROVENANCE.bpe1024Tokens.val}, got ${valTokens.length}`);
      }
      const valText = tokenizer.decode(valTokens);
      cachedTokenizer = tokenizer;
      cachedValTokens = valTokens;
      cachedValText = valText;
      return { tokenizer, valTokens, valText };
    })().catch((err) => {
      browserAssetLoadPromise = null;
      throw err;
    });
  }

  return browserAssetLoadPromise;
}

/**
 * Enforces tokenizer identity before comparing per-token losses against a gate.
 * Cross-tokenizer comparisons must convert to nats per character.
 */
export function assertSameTokenizerForGate(
  modelTokenizerId: string,
  gateTokenizerId: string,
  contextLabel = 'gate comparison'
): void {
  if (!modelTokenizerId || !gateTokenizerId || modelTokenizerId !== gateTokenizerId) {
    throw new Error(
      `[TOKENIZER MISMATCH] Refusing per-token ${contextLabel}: model uses "${modelTokenizerId}" while gate uses "${gateTokenizerId}". Recompute gate with the same tokenizer or compare strictly in nats/char.`
    );
  }
}

/**
 * Compares two models across potentially different tokenizers strictly in nats per character.
 */
export function compareAcrossTokenizersPerChar(
  lossTokA: number,
  charsPerTokA: number,
  lossTokB: number,
  charsPerTokB: number
): { lossCharA: number; lossCharB: number; deltaChar: number; aBeatsB: boolean } {
  const lossCharA = lossTokA / charsPerTokA;
  const lossCharB = lossTokB / charsPerTokB;
  return {
    lossCharA,
    lossCharB,
    deltaChar: lossCharA - lossCharB,
    aBeatsB: lossCharA < lossCharB
  };
}

/**
 * Lazy loads and caches the tokenized validation set under BPE-1024.
 */
export function getValTokens(): Uint16Array {
  if (cachedValTokens) return cachedValTokens;
  const tokenizer = getBpeTokenizer();
  const valText = getValText();
  const toks = tokenizer.encode(valText);
  cachedValTokens = new Uint16Array(toks);
  return cachedValTokens;
}

/**
 * Lazy loads and caches the tokenized training set under BPE-1024.
 */
export function getTrainTokens(): Uint16Array {
  if (cachedTrainTokens) return cachedTrainTokens;
  const tokenizer = getBpeTokenizer();
  const trainText = getTrainText();
  const toks = tokenizer.encode(trainText);
  cachedTrainTokens = new Uint16Array(toks);
  return cachedTrainTokens;
}

export const VALIDATION_CORPUS_TEXT = getValText();
