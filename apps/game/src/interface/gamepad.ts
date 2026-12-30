import { focusStops } from '@na/ui/components/ModalFrame.js';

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
    const direction = pressed(12) || pressed(14) || (pad.axes[1] ?? 0) < -.5 || (pad.axes[0] ?? 0) < -.5 ? -1
      : pressed(13) || pressed(15) || (pad.axes[1] ?? 0) > .5 || (pad.axes[0] ?? 0) > .5 ? 1 : 0;
    if (!direction) this.repeatedAt = 0;
    if (edge & 1 && scope.contains(document.activeElement)) (document.activeElement as HTMLElement).click();
    if (!direction || now < this.repeatedAt) return;
    const stops = focusStops(scope);
    if (!stops.length) return;
    const index = stops.indexOf(document.activeElement as HTMLElement);
    const next = index < 0 ? 0 : (index + direction + stops.length) % stops.length;
    stops[next].focus();
    this.repeatedAt = now + 220;
  }
}
