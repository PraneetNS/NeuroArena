import { animateUI } from './motion.js';
import { durations, semantics, type SemanticTone } from './tokens.js';

export class Notifications {
  private readonly stack = document.createElement('div');

  constructor(parent: HTMLElement) {
    this.stack.className = 'na-toast-container na-game-notices';
    this.stack.setAttribute('aria-live', 'polite');
    parent.append(this.stack);
  }

  public show(message: string, tone: SemanticTone): void {
    if (this.stack.children.length >= 3) this.stack.firstElementChild?.remove();
    const item = document.createElement('div');
    item.className = 'na-toast';
    const mark = document.createElement('span');
    mark.className = 'na-semantic-mark';
    mark.dataset.tone = tone;
    mark.setAttribute('aria-hidden', 'true');
    mark.textContent = semantics[tone].symbol;
    const text = document.createElement('span');
    text.textContent = message;
    item.append(mark, text);
    this.stack.append(item);
    animateUI(item, { opacity: 0, translate: '0 12px', scale: .98 }, {});
    if (tone === 'checkpoint' || tone === 'healthy') {
      const ring = document.createElement('i');
      ring.className = 'na-notice-ring';
      item.append(ring);
      const burst = animateUI(ring, { opacity: .6, scale: .75 }, { opacity: 0, scale: 2 }, { duration: durations.slow });
      if (burst) void burst.finished.then(() => ring.remove(), () => ring.remove());
      else ring.remove();
    }
    window.setTimeout(() => {
      if (!item.isConnected) return;
      const out = animateUI(item, { opacity: 1 }, { opacity: 0 }, { leaving: true });
      if (out) void out.finished.then(() => item.remove(), () => item.remove());
      else item.remove();
    }, 4600);
  }
}
