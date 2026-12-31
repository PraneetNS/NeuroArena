import { animateUI } from './motion.js';
import { durations, easings, semantics, type SemanticTone } from './tokens.js';

export class Notifications {
  private readonly stack = document.createElement('div');
  private readonly caption = document.createElement('p');
  private captionTimer = 0;
  private captionedAt = new Map<string, number>();

  constructor(parent: HTMLElement) {
    this.stack.className = 'na-toast-container na-game-notices';
    this.stack.setAttribute('aria-live', 'polite');
    this.caption.className = 'na-sound-caption';
    this.caption.hidden = true;
    parent.append(this.stack, this.caption);
  }

  /** Names a sound that nothing on screen shows. The same sound is named at most every 12 seconds. */
  public captionSound(sound: string): void {
    const now = performance.now();
    if (now - (this.captionedAt.get(sound) ?? -Infinity) < 12_000) return;
    this.captionedAt.set(sound, now);
    this.caption.textContent = `[${sound}]`;
    this.caption.hidden = false;
    animateUI(this.caption, { opacity: 0 }, { opacity: 1 });
    clearTimeout(this.captionTimer);
    this.captionTimer = window.setTimeout(() => { this.caption.hidden = true; }, 2800);
  }

  public show(message: string, tone: SemanticTone): void {
    if (this.stack.children.length >= 3) this.stack.firstElementChild?.remove();
    const item = document.createElement('div');
    item.className = 'na-toast';
    item.dataset.tone = tone;
    const mark = document.createElement('span');
    mark.className = 'na-semantic-mark';
    mark.dataset.tone = tone;
    mark.setAttribute('aria-hidden', 'true');
    mark.textContent = semantics[tone].symbol;
    const text = document.createElement('span');
    text.textContent = message;
    item.append(mark, text);
    this.stack.append(item);
    const calmWarning = tone === 'divergence';
    // Good news pops up, a warning slides in slowly from the side and stays long enough to act on.
    animateUI(item, calmWarning ? { opacity: 0, translate: '-20px 0' } : { opacity: 0, translate: '0 12px', scale: .98 }, {}, calmWarning ? { duration: durations.slow } : {});
    if (tone === 'checkpoint') animateUI(mark, { opacity: 0, scale: 1.9 }, { opacity: 1, scale: 1 }, { delay: durations.instant, easing: easings.spring });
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
    }, calmWarning ? 9000 : 4600);
  }
}
