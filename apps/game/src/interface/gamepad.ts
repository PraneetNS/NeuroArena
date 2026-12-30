import { focusStops } from '@na/ui/components/ModalFrame.js';
import { nearestInDirection, type Direction } from '@na/ui/design/spatial.js';

export class InterfaceGamepad {
  private index: number | undefined;
  private previous = 0;
  private repeatedAt = 0;

  constructor() {
    window.addEventListener('gamepadconnected', ({ gamepad }) => { this.index = gamepad.index; });
    window.addEventListener('gamepaddisconnected', ({ gamepad }) => {
      if (this.index === gamepad.index) { this.index = undefined; this.previous = 0; }
    });
  }

  public update(now: number, root: HTMLElement, onHub: () => void, onBack: () => void, onUse: (holding: boolean) => void): void {
    if (this.index === undefined) return;
    const pad = navigator.getGamepads()[this.index];
    if (!pad || pad.mapping !== 'standard') return;
    const pressed = (i: number) => Boolean(pad.buttons[i]?.pressed);
    const state = Number(pressed(0)) | Number(pressed(1)) << 1 | Number(pressed(3)) << 2 | Number(pressed(2)) << 3;
    const edge = state & ~this.previous;
    const changed = state ^ this.previous;
    this.previous = state;
    if (edge) document.documentElement.dataset.uiInput = 'gamepad';
    if (changed & 8) onUse(Boolean(state & 8));
    if (edge & 4) return onHub();
    if (edge & 2) return onBack();
    const scope = [...root.querySelectorAll<HTMLElement>('[role="dialog"], .na-workbench, .na-camp')].reverse()
      .find(element => element.getClientRects().length);
    if (!scope) return;
    const [x = 0, y = 0] = pad.axes;
    const direction: Direction | undefined = pressed(12) || y < -.5 ? 'up' : pressed(13) || y > .5 ? 'down'
      : pressed(14) || x < -.5 ? 'left' : pressed(15) || x > .5 ? 'right' : undefined;
    if (!direction) this.repeatedAt = 0;
    if (edge & 1 && scope.contains(document.activeElement)) (document.activeElement as HTMLElement).click();
    if (!direction || now < this.repeatedAt) return;
    const stops = focusStops(scope);
    if (!stops.length) return;
    const at = document.activeElement as HTMLElement;
    const index = stops.indexOf(at);
    if (at instanceof HTMLInputElement && at.type === 'range' && (direction === 'left' || direction === 'right')) {
      // React listens for the native setter, not for a changed property.
      const before = at.value;
      if (direction === 'right') at.stepUp(); else at.stepDown();
      const after = at.value;
      at.value = before;
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(at, after);
      at.dispatchEvent(new Event('input', { bubbles: true }));
    } else {
      const boxes = stops.map(stop => stop.getBoundingClientRect());
      const next = index < 0 ? 0 : nearestInDirection(boxes[index], boxes, direction);
      // Nothing further that way: step through the reading order, so every control stays reachable.
      const step = direction === 'right' || direction === 'down' ? 1 : -1;
      stops[next < 0 ? (index + step + stops.length) % stops.length : next].focus();
    }
    this.repeatedAt = now + 220;
  }
}
