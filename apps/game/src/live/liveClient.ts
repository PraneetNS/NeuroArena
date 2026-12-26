/** The connection to the shared world. Off until the player switches it on; comes back by itself after an interruption. */
import { ONLINE_URL, loadAccount } from '../online/onlineClient.js';
import type { Duel, DuelRound } from '@na/ui/lab/duelLink.js';

export interface OtherPlayer { id: number; name: string; at: [x: number, z: number, turn: number, moving: number] | null }
export type Match =
  | { state: 'none' | 'waiting' }
  | { state: 'paired'; name: string; deals: boolean; duel: Duel | null; gone: boolean };
export interface LiveView { status: 'off' | 'connecting' | 'on'; name: string; others: number; match: Match }

const WANTED_KEY = 'na_live_v1';
const SEND_EVERY = 100;

export class LiveClient {
  public readonly others = new Map<number, OtherPlayer>();
  private socket: WebSocket | null = null;
  private view: LiveView = { status: 'off', name: '', others: 0, match: { state: 'none' } };
  private readonly listeners = new Set<() => void>();
  private retry = 1000;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private lastSent = 0;
  private lastAt = '';

  constructor(private readonly address = `${ONLINE_URL.replace(/^http/, 'ws')}/v1/live`, private readonly token = () => loadAccount()?.token) {}

  public readonly getSnapshot = (): LiveView => this.view;
  public readonly subscribe = (listener: () => void): (() => void) => { this.listeners.add(listener); return () => void this.listeners.delete(listener); };
  private set(part: Partial<LiveView>): void { this.view = { ...this.view, ...part, others: this.others.size }; this.listeners.forEach((l) => l()); }

  public get wanted(): boolean { try { return localStorage.getItem(WANTED_KEY) === 'on'; } catch { return false; } }

  public turnOn(): void {
    try { localStorage.setItem(WANTED_KEY, 'on'); } catch { /* for this visit only */ }
    if (!this.socket) this.connect();
  }
  public turnOff(): void {
    try { localStorage.removeItem(WANTED_KEY); } catch { /* nothing was kept */ }
    clearTimeout(this.timer);
    const { socket } = this;
    this.socket = null;
    socket?.close();
    this.others.clear();
    this.set({ status: 'off', match: { state: 'none' } });
  }

  private connect(): void {
    this.set({ status: 'connecting' });
    const socket = (this.socket = new WebSocket(this.address));
    socket.onopen = () => socket.send(JSON.stringify({ token: this.token() }));
    socket.onmessage = ({ data }) => { try { this.hear(JSON.parse(String(data))); } catch (err) { console.warn('[Live] Unreadable message:', err); } };
    socket.onclose = () => {
      if (this.socket !== socket) return; // switched off, or replaced
      this.others.clear();
      this.set({ status: 'connecting', match: { state: 'none' } });
      this.timer = setTimeout(() => this.connect(), this.retry);
      this.retry = Math.min(60_000, this.retry * 2);
    };
  }

  private hear(m: any): void {
    const { match } = this.view;
    if (m.t === 'hello') {
      this.retry = 1000;
      this.lastAt = '';
      this.others.clear();
      for (const p of m.here as OtherPlayer[]) this.others.set(p.id, p);
      this.set({ status: 'on', name: m.name });
    } else if (m.t === 'joined') { this.others.set(m.id, { id: m.id, name: m.name, at: null }); this.set({}); }
    else if (m.t === 'left') { this.others.delete(m.id); this.set({}); }
    else if (m.t === 'at') for (const [id, x, z, turn, moving] of m.p) { const o = this.others.get(id); if (o) o.at = [x, z, turn, moving]; }
    else if (m.t === 'waiting') this.set({ match: { state: 'waiting' } });
    else if (m.t === 'match') this.set({ match: { state: 'paired', name: m.name, deals: m.deal, duel: null, gone: false } });
    else if (match.state === 'paired') {
      if (m.t === 'deal') this.set({ match: { ...match, duel: { name: match.name, rounds: m.rounds, corpus: m.corpus, hits: [] } } });
      else if (m.t === 'rival' && match.duel) this.set({ match: { ...match, duel: { ...match.duel, hits: m.hits } } });
      else if (m.t === 'gone') this.set({ match: { ...match, gone: true } });
    }
  }

  private send(message: object): void { if (this.socket?.readyState === WebSocket.OPEN && this.view.status === 'on') this.socket.send(JSON.stringify(message)); }

  /** Call every frame. Sends at most ten times a second, and nothing while standing still. */
  public walk(x: number, z: number, turn: number, moving: boolean, now = performance.now()): void {
    if (this.view.status !== 'on' || now - this.lastSent < SEND_EVERY) return;
    const at = `${x.toFixed(1)} ${z.toFixed(1)} ${turn.toFixed(1)} ${moving}`;
    if (at === this.lastAt) return;
    this.lastAt = at;
    this.lastSent = now;
    this.send({ t: 'at', x, z, r: turn, m: moving });
  }

  public seek(): void { this.send({ t: 'seek' }); }
  /** Leaves the queue or the duel. */
  public unseek(): void { this.send({ t: 'unseek' }); this.set({ match: { state: 'none' } }); }
  public deal(rounds: DuelRound[], corpus: number): void {
    const { match } = this.view;
    if (match.state !== 'paired') return;
    this.send({ t: 'deal', rounds, corpus });
    this.set({ match: { ...match, duel: { name: match.name, rounds, corpus, hits: [] } } });
  }
  public answered(ok: boolean): void { this.send({ t: 'hit', ok }); }
}
