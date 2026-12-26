/**
 * Challenge links. The whole duel travels inside the link, after the #, which browsers never send
 * to a server: which eight lines, which four words each, and how the challenger did.
 *
 *   version u8 | corpus u16 | hits u8 | name length u8 | name (UTF-8) | 8 x (position u24, 4 x token u16)
 *
 * The choices are stored instead of being worked out again, so both players see the same ones
 * whatever model or computer they have. This file has no imports: the title screen loads it.
 */
export const DUEL_ROUNDS = 8;
/** Tokens of text shown before the hidden word. */
export const DUEL_CONTEXT = 28;
const VERSION = 1;
const OPTIONS = 4;
const NAME_BYTES = 60;

export interface DuelRound {
  /** Index of the first shown token in the unseen text. */
  at: number;
  /** Token ids in the order they are shown; one is the true next word. */
  options: number[];
}

export interface Duel {
  name: string;
  rounds: DuelRound[];
  /** Which rounds the challenger got right. */
  hits: boolean[];
  /** Fingerprint of the text the positions refer to. */
  corpus: number;
}

export const scoreOf = (hits: boolean[]): number => hits.filter(Boolean).length;

/** Names come from strangers: one short line, nothing invisible. */
export function cleanName(name: string): string {
  return [...name.normalize('NFC').replace(/[\p{C}\p{Zl}\p{Zp}]/gu, '').replace(/\s+/g, ' ').trim()].slice(0, 20).join('').trim();
}

export function corpusFingerprint(unseen: ArrayLike<number>): number {
  let h = 2166136261 ^ unseen.length;
  for (let i = 0; i < unseen.length; i += 97) h = Math.imul(h ^ unseen[i], 16777619);
  return ((h >>> 16) ^ h) & 0xffff;
}

export function encodeDuel(duel: Duel): string {
  if (duel.rounds.length !== DUEL_ROUNDS || duel.hits.length !== DUEL_ROUNDS) throw new Error('A duel has eight rounds.');
  const name = new TextEncoder().encode(cleanName(duel.name) || 'A friend');
  const bytes = new Uint8Array(5 + name.length + DUEL_ROUNDS * (3 + OPTIONS * 2));
  const view = new DataView(bytes.buffer);
  view.setUint8(0, VERSION);
  view.setUint16(1, duel.corpus);
  view.setUint8(3, duel.hits.reduce((bits, hit, i) => bits | (Number(hit) << i), 0));
  view.setUint8(4, name.length);
  bytes.set(name, 5);
  let o = 5 + name.length;
  for (const round of duel.rounds) {
    view.setUint8(o, round.at >> 16);
    view.setUint16(o + 1, round.at & 0xffff);
    round.options.forEach((id, i) => view.setUint16(o + 3 + i * 2, id));
    o += 3 + OPTIONS * 2;
  }
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** Reads the part after "#duel=". Returns null for anything that is not a complete, well-formed duel. */
export function decodeDuel(text: string): Duel | null {
  try {
    if (text.length > 400 || !/^[\w-]+$/.test(text)) return null;
    const bytes = Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
    const view = new DataView(bytes.buffer);
    const nameLength = view.getUint8(4);
    if (view.getUint8(0) !== VERSION || nameLength > NAME_BYTES * 2 || bytes.length !== 5 + nameLength + DUEL_ROUNDS * (3 + OPTIONS * 2)) return null;
    const bits = view.getUint8(3);
    const rounds: DuelRound[] = [];
    for (let i = 0, o = 5 + nameLength; i < DUEL_ROUNDS; i++, o += 3 + OPTIONS * 2) {
      const options = Array.from({ length: OPTIONS }, (_, k) => view.getUint16(o + 3 + k * 2));
      if (new Set(options).size !== OPTIONS) return null;
      rounds.push({ at: (view.getUint8(o) << 16) | view.getUint16(o + 1), options });
    }
    return {
      name: cleanName(new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(5, 5 + nameLength))) || 'A friend',
      rounds, corpus: view.getUint16(1), hits: rounds.map((_, i) => Boolean(bits & (1 << i)))
    };
  } catch {
    return null;
  }
}

/** True when every round points at real text in this version of the game and contains the right answer. */
export function duelFits(duel: Duel, unseen: ArrayLike<number>): boolean {
  return duel.corpus === corpusFingerprint(unseen) && duel.rounds.every((r) => r.at + DUEL_CONTEXT < unseen.length && r.options.includes(unseen[r.at + DUEL_CONTEXT]));
}

export const duelFromHash = (hash: string): Duel | null => (hash.startsWith('#duel=') ? decodeDuel(hash.slice(6)) : null);

export const duelUrl = (duel: Duel, base: string): string => `${base.split('#')[0].split('?')[0]}#duel=${encodeDuel(duel)}`;

/** A link made on a local address opens only on that computer. */
export const isLocalAddress = (host: string): boolean => /^(localhost|127\.|\[::1\]|0\.0\.0\.0)/.test(host);

const NAME_KEY = 'na_player_name';
export function savedPlayerName(): string {
  try { return cleanName(localStorage.getItem(NAME_KEY) ?? ''); } catch { return ''; }
}
export function savePlayerName(name: string): void {
  try { localStorage.setItem(NAME_KEY, cleanName(name)); } catch { /* private window */ }
}
