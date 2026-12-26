/** The rules of the juice layer without the DOM: what merges, what is dropped, how sparks fly. */

export type JuiceTone = 'token' | 'weight' | 'loss' | 'warn';

export const MAX_POPUPS = 8;
export const MAX_PARTICLES = 320;
/** Two flashes a second at most, with a margin. Photosensitive seizures start at three. */
export const FLASH_GAP_MS = 550;
/** How long a popup stays after its last repeat, and how near a repeat must be to join it. */
export const POPUP_MS = 1100;
const MERGE_PX = 56;

export interface Popup { id: number; text: string; x: number; y: number; tone: JuiceTone; until: number; count: number }

/** "+1,280 tokens" is an amount and a unit; "New best!" is not. */
function parse(text: string): { value: number; unit: string } | null {
  const found = text.match(/^\+\s?([\d,]+(?:\.\d+)?)(.*)$/s);
  return found && { value: Number(found[1].replaceAll(',', '')), unit: found[2] };
}

export class PopupBook {
  public readonly live: Popup[] = [];
  private nextId = 1;

  /** Adds an amount to a popup already at this spot, or makes a new one. `dropped` had to leave to make room. */
  public add(text: string, x: number, y: number, tone: JuiceTone, now: number): { popup: Popup; merged: boolean; dropped: Popup[] } {
    const amount = parse(text);
    const same = this.live.find((p) => {
      if (p.tone !== tone || now >= p.until || Math.hypot(p.x - x, p.y - y) > MERGE_PX) return false;
      const other = parse(p.text);
      return amount && other ? other.unit === amount.unit : p.text === text;
    });
    if (same) {
      if (amount) same.text = `+${(parse(same.text)!.value + amount.value).toLocaleString('en-US', { maximumFractionDigits: 2 })}${amount.unit}`;
      same.until = now + POPUP_MS;
      same.count++;
      return { popup: same, merged: true, dropped: [] };
    }
    const popup: Popup = { id: this.nextId++, text, x, y, tone, until: now + POPUP_MS, count: 1 };
    this.live.push(popup);
    return { popup, merged: false, dropped: this.live.splice(0, this.live.length - MAX_POPUPS) };
  }

  public expire(now: number): Popup[] {
    const gone = this.live.filter((p) => now >= p.until);
    for (const p of gone) this.live.splice(this.live.indexOf(p), 1);
    return gone;
  }
}

export class FlashGate {
  private last = -Infinity;
  public allow(now: number): boolean {
    if (now - this.last < FLASH_GAP_MS) return false;
    this.last = now;
    return true;
  }
}

export interface Particle {
  x: number; y: number; vx: number; vy: number; life: number; maxLife: number;
  size: number; turn: number; spin: number; gravity: number; colour: string; spark: boolean;
}

/** A fixed set of particles that is reused, so a burst makes no garbage. Bursts beyond the cap are cut short. */
export class ParticlePool {
  public readonly items: Particle[] = [];
  public alive = 0;
  constructor(public cap = MAX_PARTICLES) {}

  /** `random` returns 0..1. Confetti flies up and flutters down; sparks fly out and burn up. */
  public burst(count: number, x: number, y: number, spark: boolean, colours: readonly string[], power: number, random: () => number): void {
    for (let i = 0; i < count && this.alive < this.cap; i++) {
      const p = (this.items[this.alive] ??= {} as Particle);
      this.alive++;
      const angle = spark ? random() * Math.PI * 2 : -Math.PI / 2 + (random() - 0.5) * 2.1;
      const speed = (spark ? 90 + random() * 260 : 220 + random() * 460) * power;
      p.x = x; p.y = y;
      p.vx = Math.cos(angle) * speed; p.vy = Math.sin(angle) * speed;
      p.maxLife = p.life = spark ? 0.3 + random() * 0.35 : 1.1 + random() * 0.9;
      p.size = spark ? 1.5 + random() * 1.5 : 4 + random() * 5;
      p.turn = random() * Math.PI * 2; p.spin = (random() - 0.5) * 14;
      p.gravity = spark ? 260 : 620;
      p.colour = colours[Math.floor(random() * colours.length) % colours.length];
      p.spark = spark;
    }
  }

  public step(seconds: number): void {
    const drag = Math.exp(-1.9 * seconds);
    for (let i = 0; i < this.alive; i++) {
      const p = this.items[i];
      p.life -= seconds;
      if (p.life <= 0) { // swap with the last living one, and look at that one next
        this.alive--;
        this.items[i] = this.items[this.alive];
        this.items[this.alive] = p;
        i--;
        continue;
      }
      p.vx *= drag;
      p.vy = p.vy * drag + p.gravity * seconds;
      p.x += p.vx * seconds; p.y += p.vy * seconds;
      p.turn += p.spin * seconds;
    }
  }
}
