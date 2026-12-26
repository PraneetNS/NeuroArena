import { mascotReducer, newMascot, spokenLine, type MascotEvent, type MascotState } from './mascotMachine.js';

/** What the picture needs. The object is replaced only when one of these really changes. */
export interface MascotView { state: MascotState; energy: number; lowLoss: boolean; line: string | null; lineId: number }

export interface MascotStore {
  push(event: MascotEvent): void;
  getSnapshot(): MascotView;
  subscribe(changed: () => void): () => void;
}

/** One robot. Create it once in the game, push events from anywhere, show it with <LiveMascot store />. */
export function createMascot(clock: () => number = () => performance.now()): MascotStore {
  let mascot = newMascot(clock());
  let view: MascotView = { state: 'idle', energy: 0, lowLoss: false, line: null, lineId: 0 };
  let timer: ReturnType<typeof setInterval> | undefined;
  let lastActive = -Infinity;
  const listeners = new Set<() => void>();

  const push = (event: MascotEvent): void => {
    const now = clock();
    mascot = mascotReducer(mascot, event, now);
    const speech = spokenLine(mascot, now);
    const next: MascotView = { state: mascot.state, energy: mascot.energy, lowLoss: mascot.lowLoss, line: speech?.text ?? null, lineId: speech?.id ?? 0 };
    if ((Object.keys(next) as Array<keyof MascotView>).every((k) => next[k] === view[k])) return;
    view = next;
    listeners.forEach((l) => l());
  };
  const tick = (): void => push({ type: 'tick' });
  // Walking around the world sends no other event, and a player who walks is not away.
  const active = (): void => {
    const now = clock();
    if (now - lastActive < 1000) return;
    lastActive = now;
    push({ type: 'active' });
  };
  const inputs = ['keydown', 'pointerdown', 'pointermove'] as const;

  return {
    push,
    getSnapshot: () => view,
    subscribe(changed) {
      if (listeners.size === 0) {
        timer = setInterval(tick, 250);
        inputs.forEach((i) => window.addEventListener(i, active, { passive: true }));
      }
      listeners.add(changed);
      return () => {
        listeners.delete(changed);
        if (listeners.size > 0) return;
        clearInterval(timer);
        inputs.forEach((i) => window.removeEventListener(i, active));
      };
    }
  };
}
