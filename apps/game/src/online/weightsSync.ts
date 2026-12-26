/**
 * Keeps the small things a player's models learned (adapters and habits) in the online account. They
 * go up in the background a few minutes after they change, when the player looks away, and on sign-out.
 */
import type { LoraAdapter } from '@na/ml-core';
import { decodeAdapter, encodeAdapter, loraBaseConfig } from '@na/ml-core';
import type { Habits } from '@na/game-core';
import { OnlineError, loadAccount, request } from './onlineClient.js';

export const SYNC_EVERY = 4 * 60_000;

export interface Local {
  adapters(): LoraAdapter[];
  habits(): Habits;
  /** Takes over what another computer learned. */
  addAdapter(a: LoraAdapter): Promise<void>;
  useHabits(h: Habits): void;
}

const gzip = async (data: BlobPart, stream: CompressionStream | DecompressionStream): Promise<Uint8Array<ArrayBuffer>> =>
  new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(stream as ReadableWritablePair<Uint8Array, BufferSource>)).arrayBuffer());

export async function packHabits(h: Habits): Promise<Uint8Array<ArrayBuffer>> {
  const round = (v: Float32Array): number[] => Array.from(v, (n) => Number(n.toFixed(5)));
  return gzip(JSON.stringify({ ...h, weights: round(h.weights), examples: h.examples.map((e) => ({ ...e, x: round(e.x) })) }), new CompressionStream('gzip'));
}
export async function unpackHabits(bytes: Uint8Array<ArrayBuffer>): Promise<Habits> {
  const h = JSON.parse(new TextDecoder().decode(await gzip(bytes, new DecompressionStream('gzip'))));
  return { ...h, weights: Float32Array.from(h.weights), examples: h.examples.map((e: { x: number[] }) => ({ ...e, x: Float32Array.from(e.x) })) };
}

const played = (h: Habits): number => h.counts.reduce((a, b) => a + b, 0);

export class WeightsSync {
  /** What this session knows to be online, by account, so nothing is sent twice. */
  private online = { token: '', adapters: new Set<string>(), played: -1 };
  private running: Promise<void> | null = null;
  constructor(private readonly local: Local) {}

  /** Runs one round of sync; a second call while one runs waits for the same round. */
  public sync(): Promise<void> {
    return (this.running ??= this.round().finally(() => { this.running = null; }));
  }

  private async round(): Promise<void> {
    const token = loadAccount()?.token;
    if (!token) return;
    if (this.online.token !== token) await this.pull(token);
    for (const a of this.local.adapters()) {
      if (this.online.adapters.has(a.id)) continue;
      try {
        await request(`/v1/weights/adapter/${encodeURIComponent(a.id)}`, { method: 'PUT', body: encodeAdapter(a) }, token);
      } catch (err) {
        if (!(err instanceof OnlineError && err.status === 409)) throw err; // 409: the account is full. The adapter stays here.
        console.warn('[Sync]', err.message);
      }
      this.online.adapters.add(a.id);
    }
    const habits = this.local.habits();
    if (played(habits) > Math.max(0, this.online.played)) {
      await request('/v1/weights/habits/me', { method: 'PUT', body: await packHabits(habits) }, token);
      this.online.played = played(habits);
    }
  }

  /** The first round fetches what other computers added. Habits of the computer played on most win. */
  private async pull(token: string): Promise<void> {
    const { rows } = await (await request('/v1/weights', {}, token)).json() as { rows: Array<{ kind: string; id: string }> };
    const online = { token, adapters: new Set<string>(), played: -1 };
    const here = new Set(this.local.adapters().map((a) => a.id));
    for (const { kind, id } of rows) {
      const get = async (): Promise<Uint8Array<ArrayBuffer>> => new Uint8Array(await (await request(`/v1/weights/${kind}/${encodeURIComponent(id)}`, {}, token)).arrayBuffer());
      try {
        if (kind === 'adapter') {
          online.adapters.add(id);
          if (!here.has(id)) await this.local.addAdapter(decodeAdapter(await get(), loraBaseConfig));
        } else {
          const habits = await unpackHabits(await get());
          online.played = played(habits);
          if (online.played > played(this.local.habits())) this.local.useHabits(habits);
        }
      } catch (err) {
        if (err instanceof OnlineError && err.status === 0) throw err;
        console.warn(`[Sync] ${kind} ${id} could not be used:`, err);
      }
    }
    this.online = online;
  }

  public async remove(id: string): Promise<void> {
    if (!loadAccount()) return;
    await request(`/v1/weights/adapter/${encodeURIComponent(id)}`, { method: 'DELETE' });
    this.online.adapters.delete(id);
  }
}
