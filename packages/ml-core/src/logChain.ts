/**
 * Cryptographic Rolling SHA-256 Hash Chain for Authentic Worker Training Logs.
 *
 * Every JSONL line carries:
 *   - commit:     git commit hash of the worker code
 *   - configHash: SHA-256 of canonical training configuration
 *   - prevHash:   lineHash of the immediately preceding line (GENESIS = 64 zeros)
 *   - lineHash:   SHA-256(prevHash + "\n" + canonicalJson(payload without lineHash))
 *
 * The final line MUST be `{ type: 'footer', ... }` sealing totalLines, finalValTok,
 * and the terminal chainHash. Any post-run edit, truncation, or line injection breaks
 * the rolling chain and is rejected by `verifyChainedJsonl` and `pnpm results`.
 */

export const GENESIS_CHAIN_HASH = '0'.repeat(64);

const K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
]);

/**
 * Pure synchronous FIPS 180-4 SHA-256 over UTF-8 string (identical across Node, Browser, and Web Workers).
 */
export function sha256HexSync(input: string): string {
  const bytes = new TextEncoder().encode(input);
  const bitLen = bytes.length * 8;
  const paddedLen = Math.ceil((bytes.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(bytes);
  padded[bytes.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);
  view.setUint32(paddedLen - 4, bitLen >>> 0, false);

  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;

  const w = new Uint32Array(64);
  for (let off = 0; off < paddedLen; off += 64) {
    for (let i = 0; i < 16; i++) w[i] = view.getUint32(off + i * 4, false);
    for (let i = 16; i < 64; i++) {
      const s0 = ((w[i - 15] >>> 7) | (w[i - 15] << 25)) ^ ((w[i - 15] >>> 18) | (w[i - 15] << 14)) ^ (w[i - 15] >>> 3);
      const s1 = ((w[i - 2] >>> 17) | (w[i - 2] << 15)) ^ ((w[i - 2] >>> 19) | (w[i - 2] << 13)) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }

    let a = h0, b = h1, c = h2, d = h3, e = h4, f = h5, g = h6, h = h7;
    for (let i = 0; i < 64; i++) {
      const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + K[i] + w[i]) >>> 0;
      const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;

      h = g; g = f; f = e; e = (d + temp1) >>> 0;
      d = c; c = b; b = a; a = (temp1 + temp2) >>> 0;
    }

    h0 = (h0 + a) >>> 0; h1 = (h1 + b) >>> 0; h2 = (h2 + c) >>> 0; h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0; h5 = (h5 + f) >>> 0; h6 = (h6 + g) >>> 0; h7 = (h7 + h) >>> 0;
  }

  return [h0, h1, h2, h3, h4, h5, h6, h7].map((v) => v.toString(16).padStart(8, '0')).join('');
}

export function canonicalJson(obj: unknown): string {
  if (obj === null || typeof obj !== 'object') return JSON.stringify(obj);
  if (Array.isArray(obj)) return '[' + obj.map(canonicalJson).join(',') + ']';
  const keys = Object.keys(obj as Record<string, unknown>).sort();
  return '{' + keys.map((k) => JSON.stringify(k) + ':' + canonicalJson((obj as Record<string, unknown>)[k])).join(',') + '}';
}

export function computeConfigHash(config: Record<string, unknown>): string {
  return sha256HexSync(canonicalJson(config));
}

export interface ChainedLogLine {
  type: string;
  commit: string;
  configHash: string;
  prevHash: string;
  lineHash: string;
  [key: string]: unknown;
}

export class RollingLogChain {
  public prevHash = GENESIS_CHAIN_HASH;
  public lineCount = 0;
  public readonly commit: string;
  public readonly configHash: string;

  constructor(commit: string, configHash: string) {
    this.commit = commit;
    this.configHash = configHash;
  }

  public nextLine<T extends Record<string, unknown>>(payload: T): T & ChainedLogLine {
    const body = {
      ...payload,
      commit: this.commit,
      configHash: this.configHash,
      prevHash: this.prevHash
    };
    const lineHash = sha256HexSync(`${this.prevHash}\n${canonicalJson(body)}`);
    this.prevHash = lineHash;
    this.lineCount++;
    return { ...body, lineHash } as T & ChainedLogLine;
  }

  public sealFooter(summary: Record<string, unknown>): ChainedLogLine {
    return this.nextLine({
      type: 'footer',
      sealedLines: this.lineCount,
      ...summary
    });
  }
}

export interface ChainVerificationResult {
  valid: boolean;
  lineCount: number;
  hasFooter: boolean;
  commit: string | null;
  configHash: string | null;
  finalHash: string | null;
  footer: Record<string, unknown> | null;
  error?: string;
}

export function verifyChainedJsonl(content: string): ChainVerificationResult {
  const rawLines = content.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (rawLines.length === 0) {
    return { valid: false, lineCount: 0, hasFooter: false, commit: null, configHash: null, finalHash: null, footer: null, error: 'Empty log file' };
  }

  let expectedPrev = GENESIS_CHAIN_HASH;
  let commit: string | null = null;
  let configHash: string | null = null;
  let footer: Record<string, unknown> | null = null;

  for (let i = 0; i < rawLines.length; i++) {
    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(rawLines[i]);
    } catch {
      return { valid: false, lineCount: rawLines.length, hasFooter: false, commit, configHash, finalHash: null, footer: null, error: `Line ${i + 1}: invalid JSON` };
    }

    if (typeof parsed.commit !== 'string' || !parsed.commit) {
      return { valid: false, lineCount: rawLines.length, hasFooter: false, commit, configHash, finalHash: null, footer: null, error: `Line ${i + 1}: missing commit` };
    }
    if (typeof parsed.configHash !== 'string' || parsed.configHash.length !== 64) {
      return { valid: false, lineCount: rawLines.length, hasFooter: false, commit, configHash, finalHash: null, footer: null, error: `Line ${i + 1}: missing or malformed configHash` };
    }
    if (parsed.prevHash !== expectedPrev) {
      return { valid: false, lineCount: rawLines.length, hasFooter: false, commit, configHash, finalHash: null, footer: null, error: `Line ${i + 1}: prevHash mismatch (expected ${expectedPrev.slice(0, 12)}, got ${String(parsed.prevHash).slice(0, 12)})` };
    }
    if (typeof parsed.lineHash !== 'string' || parsed.lineHash.length !== 64) {
      return { valid: false, lineCount: rawLines.length, hasFooter: false, commit, configHash, finalHash: null, footer: null, error: `Line ${i + 1}: missing or malformed lineHash` };
    }

    if (commit === null) commit = parsed.commit;
    else if (parsed.commit !== commit) {
      return { valid: false, lineCount: rawLines.length, hasFooter: false, commit, configHash, finalHash: null, footer: null, error: `Line ${i + 1}: commit changed mid-file` };
    }
    if (configHash === null) configHash = parsed.configHash;
    else if (parsed.configHash !== configHash) {
      return { valid: false, lineCount: rawLines.length, hasFooter: false, commit, configHash, finalHash: null, footer: null, error: `Line ${i + 1}: configHash changed mid-file` };
    }

    const bodyWithoutLineHash: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (k !== 'lineHash') bodyWithoutLineHash[k] = v;
    }
    const recomputed = sha256HexSync(`${expectedPrev}\n${canonicalJson(bodyWithoutLineHash)}`);
    if (recomputed !== parsed.lineHash) {
      return { valid: false, lineCount: rawLines.length, hasFooter: false, commit, configHash, finalHash: null, footer: null, error: `Line ${i + 1}: lineHash verification failed (tampered payload)` };
    }

    expectedPrev = parsed.lineHash;
    if (i === rawLines.length - 1 && parsed.type === 'footer') {
      footer = parsed;
    }
  }

  if (!footer) {
    return { valid: false, lineCount: rawLines.length, hasFooter: false, commit, configHash, finalHash: expectedPrev, footer: null, error: 'Missing sealing footer line (type="footer")' };
  }
  if (footer.sealedLines !== rawLines.length - 1) {
    return { valid: false, lineCount: rawLines.length, hasFooter: true, commit, configHash, finalHash: expectedPrev, footer, error: `Footer sealedLines (${footer.sealedLines}) != ${rawLines.length - 1}` };
  }

  return {
    valid: true,
    lineCount: rawLines.length,
    hasFooter: true,
    commit,
    configHash,
    finalHash: expectedPrev,
    footer
  };
}
