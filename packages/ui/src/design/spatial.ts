/** Which control lies in a direction from the focused one, for controllers and arrow navigation. */
export type Direction = 'up' | 'down' | 'left' | 'right';
export interface Box { left: number; top: number; width: number; height: number }

const middle = (b: Box) => ({ x: b.left + b.width / 2, y: b.top + b.height / 2 });

/** Index of the nearest box in that direction, or -1. Drifting sideways costs more than going far. */
export function nearestInDirection(from: Box, boxes: readonly Box[], direction: Direction): number {
  const start = middle(from);
  const horizontal = direction === 'left' || direction === 'right';
  const sign = direction === 'right' || direction === 'down' ? 1 : -1;
  let best = -1;
  let bestCost = Infinity;
  boxes.forEach((box, index) => {
    const at = middle(box);
    const ahead = (horizontal ? at.x - start.x : at.y - start.y) * sign;
    if (ahead < 2) return;
    // Boxes that overlap on the other axis are straight ahead, however wide they are.
    const gap = horizontal
      ? Math.max(0, box.top - (from.top + from.height), from.top - (box.top + box.height))
      : Math.max(0, box.left - (from.left + from.width), from.left - (box.left + box.width));
    const drift = Math.abs(horizontal ? at.y - start.y : at.x - start.x);
    const cost = ahead + gap * 3 + drift * 0.3;
    if (cost < bestCost) { best = index; bestCost = cost; }
  });
  return best;
}
