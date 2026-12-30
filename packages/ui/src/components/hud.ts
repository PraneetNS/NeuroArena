/** The in-world HUD updates from the game overlay clock (at most 10 Hz). */
import { KEYMAP } from '@na/game-core';
import { animateUI, motionSettings, springUI } from '../design/motion.js';

export interface HUDState {
  place: string;
  placeDetail: string;
  pages: number;
  capacity: number;
  tokens: number;
  model: string;
  bestLoss?: number;
  prompt: { key: string; text: string; glyph?: string; point?: { x: number; y: number } } | null;
  stamina?: number;
}

export interface HUDCallbacks {
  onHub: (button: HTMLButtonElement, touch: boolean) => void;
  onContext: (key: string) => void;
}

const HELP = [
  ['W A S D', 'Walk'], ['Shift', 'Run'], ['Space', 'Jump'],
  ['Drag', 'Look around'], ['Wheel', 'Zoom'], ['N', 'Map'],
  ['Tab', 'Hub (hold for radial menu)'], ['Ctrl / ⌘ + K', 'Command palette'],
  ...Object.values(KEYMAP).filter(binding => binding.category !== 'movement')
    .map(binding => [binding.keyLabel, binding.description]),
  ['M', 'Sound on or off'], ['H', 'This list']
];

const HUB_ICON = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><rect x="4" y="4" width="6" height="6" rx="1"/><rect x="14" y="4" width="6" height="6" rx="1"/><rect x="4" y="14" width="6" height="6" rx="1"/><rect x="14" y="14" width="6" height="6" rx="1"/></svg>';

class RollingNumber {
  private shown = -1;
  private target = -1;

  constructor(private readonly element: HTMLElement) {}

  public set(value: number): void {
    if (value !== this.target && this.shown >= 0 && value > this.shown) springUI(this.element, { scale: '1.12' });
    this.target = value;
    if (value === this.shown) return;
    const gap = value - this.shown;
    this.shown = this.shown < 0 || gap <= 2 || !motionSettings().moving ? value : value - Math.floor(gap / 3);
    this.element.textContent = this.shown.toLocaleString('en-US');
  }
}

export class HUD {
  public readonly root = document.createElement('div');
  public readonly hubButton: HTMLButtonElement;
  private last = '';
  private speechTimer = 0;
  private readonly pages: RollingNumber;
  private readonly tokens: RollingNumber;

  constructor(parent: HTMLElement, callbacks: HUDCallbacks) {
    this.root.className = 'na-hud';
    this.root.id = 'neuroarena-hud';
    this.root.innerHTML = `
      <div class="na-hud-panel na-hud-place">
        <strong data-el="place"></strong><span data-el="detail"></span>
        <div class="na-hud-stamina" data-el="stamina" role="meter" aria-label="Stamina" aria-valuemin="0" aria-valuemax="100" hidden><i></i></div>
      </div>
      <div class="na-hud-panel na-hud-stats" aria-label="Inventory and model">
        <div class="na-hud-backpack" id="na-hud-backpack">
          <div class="na-hud-stat"><div><b data-el="pages"></b><small data-el="capacity"></small></div><span>Vault pages</span></div>
          <div class="na-hud-stat"><b data-el="tokens"></b><span>Tokens</span></div>
          <i data-el="fill"></i>
        </div>
        <div class="na-hud-model"><div class="na-hud-stat"><b data-el="model"></b><span data-el="best">Your model</span></div></div>
      </div>
      <button type="button" class="na-hud-panel na-hud-prompt" data-el="prompt" hidden><span class="na-hud-key" aria-hidden="true"></span><span></span></button>
      <div class="na-hud-panel na-hud-speech" data-el="speech" role="status" hidden><b></b><p></p></div>
      <button type="button" class="na-button na-button--secondary na-hud-hub" data-el="hub" aria-haspopup="dialog" title="Hub [Tab]">${HUB_ICON}<span>Hub</span><kbd class="na-keyhint" aria-hidden="true">Tab</kbd></button>
      <div class="na-hud-panel na-hud-help" data-el="help" role="dialog" aria-label="Controls" hidden>
        <header class="na-hud-help-head"><h2>Controls</h2><button type="button" data-el="help-close" class="na-close" aria-label="Close controls">×</button></header>
        <dl></dl>
      </div>`;
    this.pages = new RollingNumber(this.el('pages'));
    this.tokens = new RollingNumber(this.el('tokens'));
    this.hubButton = this.el('hub') as HTMLButtonElement;
    this.hubButton.addEventListener('click', event => callbacks.onHub(this.hubButton, (event as PointerEvent).pointerType === 'touch'));
    this.el('prompt').addEventListener('click', () => callbacks.onContext(this.el('prompt').dataset.key ?? ''));
    this.el('help-close').addEventListener('click', () => this.toggleHelp(false));
    parent.appendChild(this.root);
  }

  private el(name: string): HTMLElement {
    return this.root.querySelector<HTMLElement>(`[data-el="${name}"]`)!;
  }

  public setVisible(visible: boolean): void { this.root.hidden = !visible; }
  public get isHelpOpen(): boolean { return !this.el('help').hidden; }

  public toggleHelp(open = !this.isHelpOpen): void {
    const help = this.el('help');
    if (open && help.hidden) {
      help.querySelector('dl')!.innerHTML = HELP.map(([key, detail]) =>
        `<div><dt><kbd>${key}</kbd></dt><dd>${detail}</dd></div>`).join('');
      help.hidden = false;
      animateUI(help, { opacity: 0, scale: .98 }, {});
      this.el('help-close').focus({ preventScroll: true });
    } else if (!open && !help.hidden) {
      help.hidden = true;
      help.querySelector('dl')!.replaceChildren();
    }
  }

  public say(name: string, text: string): void {
    const box = this.el('speech');
    box.firstElementChild!.textContent = name;
    box.lastElementChild!.textContent = text;
    box.hidden = false;
    animateUI(box, { opacity: 0, translate: '0 16px', scale: .97 }, {});
    clearTimeout(this.speechTimer);
    this.speechTimer = window.setTimeout(() => { box.hidden = true; }, 3000 + text.length * 45);
  }

  public update(state: HUDState): void {
    this.pages.set(state.pages);
    this.tokens.set(state.tokens);
    const signature = JSON.stringify(state);
    if (signature === this.last) return;
    this.last = signature;
    this.el('place').textContent = state.place;
    const written = /\.? ?Stamina (\d+) of (\d+)/.exec(state.placeDetail);
    const stamina = state.stamina ?? (written ? Number(written[1]) / Number(written[2]) : null);
    this.el('detail').textContent = written ? state.placeDetail.replace(written[0], '') : state.placeDetail;
    const meter = this.el('stamina');
    meter.hidden = stamina === null;
    if (stamina !== null) {
      meter.setAttribute('aria-valuenow', String(Math.round(stamina * 100)));
      meter.dataset.low = String(stamina < .25);
      (meter.firstElementChild as HTMLElement).style.transform = `scaleX(${stamina})`;
    }
    this.el('capacity').textContent = ` / ${state.capacity.toLocaleString('en-US')}`;
    const fill = this.el('fill');
    fill.style.transform = `scaleX(${Math.min(1, state.pages / Math.max(1, state.capacity))})`;
    fill.dataset.full = String(state.pages >= state.capacity * .9);
    this.el('model').textContent = state.model;
    this.el('best').textContent = state.bestLoss === undefined ? 'Your model' : `Best loss ${state.bestLoss.toFixed(2)}`;
    const prompt = this.el('prompt');
    if (state.prompt) {
      const changed = prompt.hidden || prompt.children[1].textContent !== state.prompt.text;
      prompt.children[0].textContent = state.prompt.glyph ?? state.prompt.key;
      prompt.children[1].textContent = state.prompt.text;
      prompt.dataset.key = state.prompt.key;
      prompt.dataset.anchored = String(Boolean(state.prompt.point));
      prompt.style.setProperty('--na-anchor-x', `${state.prompt.point?.x ?? 50}%`);
      prompt.style.setProperty('--na-anchor-y', `${state.prompt.point?.y ?? 72}%`);
      prompt.hidden = false;
      if (changed) animateUI(prompt, { opacity: 0, translate: '0 14px', scale: .97 }, {});
    } else prompt.hidden = true;
  }
}
