/**
 * Talks to the optional online service (apps/server): an account without a password, one save kept
 * online, and rankings. Without VITE_ONLINE_URL a production build has no online features at all,
 * and nothing is ever sent before the player creates or opens an account.
 */
import type { PlayerModelInfo } from '@na/ml-core';
import type { ExamBits } from '../ghosts.js';
import { ONLINE_ACCOUNT_KEY, SaveBundle, buildSave, importSaveFile } from '../landing/dataSafety.js';

const env = (import.meta as { env?: Record<string, any> }).env ?? {};
/** Address of the service without a trailing slash, or '' when the game is offline only. */
export const ONLINE_URL: string = String(env.VITE_ONLINE_URL ?? (env.DEV ? 'http://localhost:8787' : '')).replace(/\/+$/, '');

export interface OnlineAccount {
  name: string;
  /** The recovery code: whoever has it has the account. */
  token: string;
  /** The online save this browser last wrote or loaded; 0 when it has seen none. */
  revision: number;
}

export type ModelBoard = 'overall' | 'plays' | 'python' | 'wiki';
export type WeightClass = 'spark' | 'scout' | 'open';
export type ScoreGame = 'purified' | 'ghosts';
export interface ModelRow { player: string; model: string; params: number; trainTokens: number; bits: number }
export interface ScoreRow { player: string; score: number }

export class OnlineError extends Error {
  /** 0 when the service could not be reached. */
  constructor(message: string, readonly status: number) { super(message); }
}

/** Bytes of gzip the service accepts. */
export const MAX_ONLINE_SAVE = 6 * 1024 * 1024;

export function loadAccount(): OnlineAccount | null {
  try {
    const a = JSON.parse(localStorage.getItem(ONLINE_ACCOUNT_KEY) ?? 'null');
    if (typeof a?.token !== 'string' || typeof a.name !== 'string') return null;
    return { name: a.name, token: a.token, revision: Number.isInteger(a.revision) ? a.revision : 0 };
  } catch {
    return null;
  }
}

const listeners = new Set<() => void>();
/** Calls back whenever the account in this browser changes. */
export function onAccountChange(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

function storeAccount(account: OnlineAccount | null): void {
  if (account) localStorage.setItem(ONLINE_ACCOUNT_KEY, JSON.stringify(account));
  else localStorage.removeItem(ONLINE_ACCOUNT_KEY);
  listeners.forEach((l) => l());
}

export async function request(path: string, init: RequestInit = {}, token = loadAccount()?.token): Promise<Response> {
  const headers = new Headers(init.headers);
  if (token) headers.set('Authorization', `Bearer ${token}`);
  if (typeof init.body === 'string') headers.set('Content-Type', 'application/json');
  let res: Response;
  try {
    res = await fetch(ONLINE_URL + path, { ...init, headers, signal: AbortSignal.timeout(30_000) });
  } catch {
    throw new OnlineError('The online service cannot be reached. Everything in this browser still works.', 0);
  }
  if (res.ok) return res;
  const said = await res.json().then((b) => b?.error, () => null);
  throw new OnlineError(typeof said === 'string' ? said : `The online service answered with error ${res.status}.`, res.status);
}
const send = (method: string, body: unknown): RequestInit => ({ method, body: JSON.stringify(body) });

// ---------------------------------------------------------------- Account

export async function createAccount(name: string): Promise<OnlineAccount> {
  const made = await (await request('/v1/players', send('POST', { name }))).json();
  const account = { name: made.name, token: made.token, revision: 0 };
  storeAccount(account);
  return account;
}

export interface OnlineSaveInfo { revision: number; savedAt: string; bytes: number }

export async function onlineSave(): Promise<OnlineSaveInfo | null> {
  return (await (await request('/v1/me')).json()).save;
}

/** Opens an existing account with its recovery code. This browser has not seen its save yet, so revision is 0. */
export async function openAccount(code: string): Promise<OnlineSaveInfo | null> {
  const token = code.replace(/\s+/g, '').toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(token)) throw new OnlineError('A recovery code has 64 letters and digits, from 0 to 9 and a to f.', 400);
  const me = await (await request('/v1/me', {}, token)).json();
  storeAccount({ name: me.name, token, revision: 0 });
  return me.save;
}

export async function rename(name: string): Promise<void> {
  const answer = await (await request('/v1/me', send('PATCH', { name }))).json();
  storeAccount({ ...loadAccount()!, name: answer.name });
}

/** Forgets the account in this browser only. */
export const leaveAccount = (): void => storeAccount(null);

export async function deleteAccount(): Promise<void> {
  await request('/v1/me', { method: 'DELETE' });
  storeAccount(null);
}

// ---------------------------------------------------------------- The online save

const through = async (data: Blob, stream: CompressionStream | DecompressionStream): Promise<Uint8Array<ArrayBuffer>> =>
  new Uint8Array(await new Response(data.stream().pipeThrough(stream as ReadableWritablePair<Uint8Array, BufferSource>)).arrayBuffer());

/** Gzips a save. If it is too large, the oldest models stay behind, one at a time. */
export async function packSave(bundle: SaveBundle, most = MAX_ONLINE_SAVE): Promise<{ data: Uint8Array<ArrayBuffer>; leftOut: number }> {
  const models = bundle.models ?? [];
  for (let keep = models.length; ; keep--) {
    // Weights hardly compress (about 0.76 of their base64 length), so do not even try what cannot fit.
    if (keep > 0 && models.slice(0, keep).reduce((n, m) => n + m.length, 0) * 0.6 > most) continue;
    const data = await through(new Blob([JSON.stringify({ ...bundle, models: models.slice(0, keep) })]), new CompressionStream('gzip'));
    if (data.length <= most) return { data, leftOut: models.length - keep };
    if (keep === 0) throw new OnlineError('Your pages alone are too large to keep online. Download a save file instead.', 413);
  }
}

/**
 * Puts this browser's save online. Rejects with status 409 when another computer saved since this
 * one last looked, unless `replace` is set. Returns how many old models did not fit.
 */
export async function saveOnline(replace = false): Promise<number> {
  const account = loadAccount();
  if (!account) throw new OnlineError('Open an account first.', 401);
  const bundle = await buildSave();
  // A damaged browser database must never replace a good online save.
  if (bundle.missing) throw new OnlineError(`This browser could not read ${bundle.missing.join(', ')}, so your online save was left as it is.`, 422);
  const { data, leftOut } = await packSave(bundle);
  const base = replace ? (await onlineSave())?.revision ?? 0 : account.revision;
  const answer = await (await request('/v1/progress', { method: 'PUT', body: data, headers: { 'If-Match': String(base) } })).json();
  // The player may have left or changed the account while the upload ran.
  const now = loadAccount();
  if (now?.token === account.token) storeAccount({ ...now, revision: answer.revision });
  return leftOut;
}

/** Replaces this browser's pages and progress with the online save. Models here are kept. The game must be reloaded afterwards. */
export async function loadOnline(): Promise<void> {
  const res = await request('/v1/progress');
  const revision = Number(res.headers.get('X-Revision'));
  const plain = await through(await res.blob(), new DecompressionStream('gzip'));
  const result = await importSaveFile(new Blob([plain]));
  if (!result.success) throw new OnlineError(result.error ?? 'The online save could not be read.', 422);
  storeAccount({ ...loadAccount()!, revision });
}

// ---------------------------------------------------------------- Rankings

export async function postModel(m: PlayerModelInfo, bits: ExamBits): Promise<void> {
  await request('/v1/evaluations', send('POST', {
    modelId: m.id, modelName: [...m.name].slice(0, 40).join(''), params: m.params, trainTokens: m.trainTokens, backend: m.backend,
    plays: bits.forest, python: bits.swamp, wiki: bits.ruins
  }));
}

export async function postScore(game: ScoreGame, score: number): Promise<number> {
  return (await (await request('/v1/scores', send('POST', { game, score }))).json()).best;
}

export const modelRankings = async (board: ModelBoard, weightClass: WeightClass): Promise<ModelRow[]> =>
  (await (await request(`/v1/rankings/models?board=${board}&class=${weightClass}`)).json()).rows;

export const scoreRankings = async (game: ScoreGame): Promise<ScoreRow[]> => (await (await request(`/v1/rankings/scores?game=${game}`)).json()).rows;
