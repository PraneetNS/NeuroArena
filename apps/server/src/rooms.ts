/**
 * Players who see each other walk, and find each other for a duel. Knows nothing about sockets: Node
 * (live.ts) and Cloudflare (apps/edge) pass messages in and out. Positions are only shown, never used
 * for anything that counts, so a cheater can at most appear in an odd place.
 */
export const ROOM_SIZE = 24;
export const TICK_MS = 100;
export const LIVE_CONNECTIONS = 500;
export const LIVE_MESSAGE_BYTES = 4096;
export const LIVE_HELLO_TIMEOUT_MS = 5_000;
const LAND = 1100;
const BURST = 40; // messages allowed at once
const PER_SECOND = 20;
const ROUNDS = 8;

export interface Link { send(text: string): void; close(code: number, reason: string): void }

interface Guest {
  id: number;
  name: string;
  link: Link;
  room: Set<Guest>;
  at: [x: number, z: number, turn: number, moving: 0 | 1] | null;
  fresh: boolean;
  seeking: boolean;
  rival: Guest | null;
  hits: boolean[];
  tokens: number;
  toppedUp: number;
}

const finite = (v: unknown, most: number): v is number => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= most;
const round = (v: number): number => Math.round(v * 100) / 100;

/** Eight lines: where each starts in the held-out text, and the four words to choose from. All numbers, so no text can be smuggled in. */
function cleanRounds(value: unknown): Array<{ at: number; options: number[] }> | null {
  if (!Array.isArray(value) || value.length !== ROUNDS) return null;
  const out = value.map((r) => ({ at: r?.at, options: r?.options }));
  const whole = (n: unknown, most: number): boolean => Number.isInteger(n) && (n as number) >= 0 && (n as number) <= most;
  return out.every((r) => whole(r.at, 1e7) && Array.isArray(r.options) && r.options.length === 4 && r.options.every((o: unknown) => whole(o, 65_535))) ? out : null;
}

export class Rooms {
  private readonly rooms = new Set<Set<Guest>>();
  private readonly guests = new Map<Link, Guest>();
  private next = 1;
  constructor(private readonly now: () => number = Date.now) {}

  public get size(): number { return this.guests.size; }

  /** `name` comes from the account; visitors without one get a number. */
  public join(link: Link, name?: string): void {
    let room = [...this.rooms].find((r) => r.size < ROOM_SIZE);
    if (!room) this.rooms.add((room = new Set()));
    const id = this.next++;
    const guest: Guest = { id, name: name ?? `Guest ${id}`, link, room, at: null, fresh: false, seeking: false, rival: null, hits: [], tokens: BURST, toppedUp: this.now() };
    this.tell(guest, { t: 'hello', id, name: guest.name, here: [...room].map((g) => ({ id: g.id, name: g.name, at: g.at })) });
    this.others(guest, { t: 'joined', id, name: guest.name });
    this.rooms.add(room);
    room.add(guest);
    this.guests.set(link, guest);
  }

  public leave(link: Link): void {
    const guest = this.guests.get(link);
    if (!guest) return;
    this.guests.delete(link);
    guest.room.delete(guest);
    if (guest.room.size === 0) this.rooms.delete(guest.room);
    this.part(guest);
    this.others(guest, { t: 'left', id: guest.id });
  }

  public message(link: Link, text: string): void {
    const guest = this.guests.get(link);
    if (!guest) return;
    const now = this.now();
    guest.tokens = Math.min(BURST, guest.tokens + ((now - guest.toppedUp) / 1000) * PER_SECOND);
    guest.toppedUp = now;
    if (--guest.tokens < 0 || text.length > LIVE_MESSAGE_BYTES) {
      this.leave(link);
      link.close(1008, 'Too many messages');
      return;
    }
    let m: any;
    try { m = JSON.parse(text); } catch { return; }
    if (m?.t === 'at' && finite(m.x, LAND) && finite(m.z, LAND) && finite(m.r, 1e4)) {
      guest.at = [round(m.x), round(m.z), round(m.r % (2 * Math.PI)), m.m ? 1 : 0];
      guest.fresh = true;
    } else if (m?.t === 'seek') this.seek(guest);
    else if (m?.t === 'unseek') { guest.seeking = false; this.part(guest); }
    else if (m?.t === 'deal' && guest.rival) {
      // Only the first of the pair deals, and only once.
      const rounds = guest.id < guest.rival.id && guest.hits.length === 0 ? cleanRounds(m.rounds) : null;
      if (rounds && Number.isInteger(m.corpus)) this.tell(guest.rival, { t: 'deal', rounds, corpus: m.corpus });
    } else if (m?.t === 'hit' && guest.rival && guest.hits.length < ROUNDS) {
      guest.hits.push(m.ok === true);
      this.tell(guest.rival, { t: 'rival', hits: guest.hits });
    }
  }

  /** Sends everyone where the others went since the last tick. Call it every TICK_MS. */
  public tick(): void {
    for (const room of this.rooms) {
      const moved = [...room].filter((g) => g.fresh);
      if (moved.length === 0) continue;
      const all = moved.map((g) => [g.id, ...g.at!]);
      const text = JSON.stringify({ t: 'at', p: all });
      for (const g of room) {
        if (moved.length === 1 && moved[0] === g) continue;
        g.link.send(text);
      }
      for (const g of moved) g.fresh = false;
    }
  }

  /** Anyone waiting anywhere will do: a duel needs no shared room. */
  private seek(guest: Guest): void {
    if (guest.rival) return;
    const other = [...this.guests.values()].find((g) => g.seeking && g !== guest);
    if (!other) {
      guest.seeking = true;
      this.tell(guest, { t: 'waiting' });
      return;
    }
    other.seeking = false;
    for (const [a, b] of [[guest, other], [other, guest]]) {
      a.rival = b;
      a.hits = [];
      this.tell(a, { t: 'match', name: b.name, deal: a.id < b.id });
    }
  }

  private part(guest: Guest): void {
    const { rival } = guest;
    guest.seeking = false;
    guest.rival = null;
    if (!rival) return;
    rival.rival = null;
    this.tell(rival, { t: 'gone' });
  }

  private tell(guest: Guest, message: object): void { guest.link.send(JSON.stringify(message)); }
  private others(guest: Guest, message: object): void { for (const g of guest.room) if (g !== guest) this.tell(g, message); }
}
