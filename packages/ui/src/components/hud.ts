/**
 * In-world heads-up display: where you are, what you have, what you can do here.
 * Plain DOM because it updates ten times a second; styles live in styles/hud.css.
 */
import { KEYMAP, getKeyGlyph } from '@na/game-core';
import { isCalm, springIn } from '../motion/ease.js';

export interface HUDState {
  place: string;
  placeDetail: string;
  pages: number;
  capacity: number;
  tokens: number;
  model: string;
  prompt: { key: string; text: string } | null;
  /** Breath for mining, 0 to 1. Without it the bar reads the "Stamina 40 of 100" in placeDetail. */
  stamina?: number;
}

export interface HUDCallbacks {
  onVault: () => void;
  onWorkbench: () => void;
  onOracle: () => void;
  onCodex: () => void;
  onLab: () => void;
  onAudioToggle: () => void;
}

const HELP: Array<[keys: string, does: string]> = [
  ['W A S D', 'Walk'], ['Shift', 'Run'],
  ['Space', 'Jump'], ['Drag', 'Look around'],
  ['Wheel', 'Zoom'], ['N', 'Map'],
  ...(['harvest', 'lens', 'sweep_net', 'vault', 'workbench', 'oracle', 'loom', 'observatory', 'codex', 'lab', 'refinery', 'xray', 'art_style'] as const).map(
    (id): [string, string] => [KEYMAP[id].keyLabel, { harvest: 'Collect, talk, use', lens: 'Lens', sweep_net: 'Sweep Net', vault: 'Vault', workbench: 'Workbench', oracle: 'Oracle', loom: 'Loom', observatory: 'Observatory', codex: 'Codex', lab: 'Lab', refinery: 'Refinery', xray: 'X-Ray Goggles (at the Sentence Door)', art_style: 'Next art style' }[id]]
  ),
  ['U', 'Talk to Bit'], ['I', 'Rankings (online)'], ['M', 'Sound on or off'], ['Esc', 'Close or leave'], ['H', 'This list']
];

const icon = (paths: string): string => `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
const ICONS = {
  backpack: icon('<path d="M8 7V5.5A2.5 2.5 0 0 1 10.5 3h3A2.5 2.5 0 0 1 16 5.5V7"/><path d="M5 11a4 4 0 0 1 4-4h6a4 4 0 0 1 4 4v8a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2z"/><path d="M5 14h14M10 14v2.5h4V14M9.5 10.5h5"/>'),
  model: icon('<circle cx="5" cy="7" r="2"/><circle cx="5" cy="17" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="19" cy="7" r="2"/><circle cx="19" cy="17" r="2"/><path d="M6.7 8.2l3.6 2.6M6.7 15.8l3.6-2.6M13.7 10.8l3.6-2.6M13.7 13.2l3.6 2.6"/>'),
  sound: icon('<path d="M4 10v4h3.5L12 18V6L7.5 10z"/><path data-on d="M15.5 9a4 4 0 0 1 0 6M18 6.5a8 8 0 0 1 0 11"/><path data-off d="M16 9.5l5 5M21 9.5l-5 5"/>'),
  vault: icon('<rect x="4" y="4" width="16" height="16" rx="2"/><circle cx="12" cy="12" r="3.5"/><path d="M12 4v4.5M12 15.5V20M4 12h4.5M15.5 12H20"/>'),
  workbench: icon('<rect x="3" y="5" width="6" height="5" rx="1"/><rect x="15" y="5" width="6" height="5" rx="1"/><rect x="9" y="15" width="6" height="5" rx="1"/><path d="M9 7.5h6M6 10v3.5a2 2 0 0 0 2 2h1M18 10v3.5a2 2 0 0 1-2 2h-1"/>'),
  oracle: icon('<path d="M4 6.5A2.5 2.5 0 0 1 6.5 4h11A2.5 2.5 0 0 1 20 6.5v7a2.5 2.5 0 0 1-2.5 2.5H12l-4.5 4v-4h-1A2.5 2.5 0 0 1 4 13.5z"/><path d="M8.5 8.5h7M8.5 11.5h4"/>'),
  lab: icon('<path d="M9.5 3h5M10.5 3v6L5 18.5A1.7 1.7 0 0 0 6.5 21h11a1.7 1.7 0 0 0 1.5-2.5L13.5 9V3"/><path d="M8 14.5h8"/>'),
  codex: icon('<path d="M12 6.5C10 5 7.5 4.5 4 4.5v13c3.5 0 6 .5 8 2 2-1.5 4.5-2 8-2v-13c-3.5 0-6 .5-8 2z"/><path d="M12 6.5v13"/>')
};

/** A number that counts up to its new value, with a small bump when it rises. */
class RollingNumber {
  private shown = -1;
  private frame = 0;
  constructor(private readonly el: HTMLElement) {}

  public set(to: number): void {
    const from = this.shown;
    if (to === from) return;
    this.shown = to;
    cancelAnimationFrame(this.frame);
    const write = (n: number): void => { this.el.textContent = Math.round(n).toLocaleString('en-US'); };
    if (from < 0 || to < from || isCalm()) return write(to);
    springIn(this.el, { scale: '1.28' });
    const start = performance.now();
    const roll = (now: number): void => {
      const t = Math.min(1, Math.max(0, (now - start) / 520));
      write(from + (to - from) * (1 - (1 - t) ** 3));
      if (t < 1) this.frame = requestAnimationFrame(roll);
    };
    this.frame = requestAnimationFrame(roll);
  }
}

export class HUD {
  public readonly root = document.createElement('div');
  private last = '';
  private speechTimer = 0;
  private readonly pages: RollingNumber;
  private readonly tokens: RollingNumber;

  constructor(parent: HTMLElement, callbacks: HUDCallbacks) {
    this.root.className = 'na-hud';
    this.root.id = 'neuroarena-hud';
    this.root.innerHTML = `
      <div class="na-hud-panel na-frosted na-hud-place">
        <strong data-el="place"></strong><span data-el="detail"></span>
        <div class="na-hud-stamina" data-el="stamina" role="meter" aria-label="Stamina" aria-valuemin="0" aria-valuemax="100" hidden><i></i></div>
      </div>
      <div class="na-hud-panel na-frosted na-hud-stats">
        <div class="na-hud-backpack" id="na-hud-backpack" title="What you carry. Open the Vault to sort it.">
          ${ICONS.backpack}
          <div class="na-hud-stat"><b data-el="tokens"></b><span>tokens</span></div>
          <div class="na-hud-stat"><div><b data-el="pages"></b><small data-el="capacity"></small></div><span>pages</span></div>
          <i data-el="fill"></i>
        </div>
        <div class="na-hud-model">${ICONS.model}<div class="na-hud-stat"><b data-el="model"></b><span>your model</span></div></div>
        <div class="na-hud-buttons">
          <button class="na-hud-icon" data-el="audio" title="Sound [M]" aria-label="Turn sound off">${ICONS.sound}</button>
          <button class="na-hud-icon" data-el="helpButton" title="Controls [H]" aria-label="Show controls">?</button>
        </div>
      </div>
      <div class="na-hud-panel na-hud-prompt" data-el="prompt" hidden></div>
      <div class="na-hud-panel na-hud-speech" data-el="speech" role="status" hidden></div>
      <nav class="na-hud-panel na-frosted na-hud-dock" aria-label="Instruments"></nav>
      <div class="na-hud-panel na-hud-help" data-el="help" role="dialog" aria-label="Controls" hidden>
        <h2>Controls</h2><dl>${HELP.map(([k, d]) => `<div><dt>${(k === 'W A S D' ? k.split(' ') : [k]).map((key) => `<kbd>${key}</kbd>`).join('')}</dt><dd>${d}</dd></div>`).join('')}</dl>
      </div>`;
    this.pages = new RollingNumber(this.el('pages'));
    this.tokens = new RollingNumber(this.el('tokens'));
    const dock = this.root.querySelector('nav')!;
    for (const [id, label, run] of [
      ['vault', 'Vault', callbacks.onVault], ['workbench', 'Workbench', callbacks.onWorkbench],
      ['oracle', 'Oracle', callbacks.onOracle], ['lab', 'Lab', callbacks.onLab], ['codex', 'Codex', callbacks.onCodex]
    ] as const) {
      const button = document.createElement('button');
      button.innerHTML = `${ICONS[id]}<span>${label}</span><kbd>${getKeyGlyph(id).slice(1, -1)}</kbd>`;
      button.title = label;
      // Drop focus so Space keeps meaning "jump" after a click.
      button.addEventListener('click', () => { button.blur(); run(); });
      dock.appendChild(button);
    }
    this.el('audio').addEventListener('click', (e) => { (e.currentTarget as HTMLElement).blur(); callbacks.onAudioToggle(); });
    this.el('helpButton').addEventListener('click', (e) => { (e.currentTarget as HTMLElement).blur(); this.toggleHelp(); });
    parent.appendChild(this.root);
  }

  private el(name: string): HTMLElement {
    return this.root.querySelector<HTMLElement>(`[data-el="${name}"]`)!;
  }

  public setVisible(visible: boolean): void {
    this.root.hidden = !visible;
  }

  public setAudioMuted(muted: boolean): void {
    const button = this.el('audio');
    button.dataset.muted = String(muted);
    button.setAttribute('aria-label', muted ? 'Turn sound on' : 'Turn sound off');
  }

  public get isHelpOpen(): boolean {
    return !this.el('help').hidden;
  }

  public toggleHelp(open = !this.isHelpOpen): void {
    const help = this.el('help');
    if (open && help.hidden) springIn(help, { opacity: 0, translate: '0 18px', scale: '0.96' });
    help.hidden = !open;
  }

  /** Shows a character's line for long enough to read it. */
  public say(name: string, text: string): void {
    const box = this.el('speech');
    box.innerHTML = '<b></b><p></p>';
    box.querySelector('b')!.textContent = name;
    box.querySelector('p')!.textContent = text;
    box.hidden = false;
    springIn(box, { opacity: 0, translate: '0 16px', scale: '0.97' });
    clearTimeout(this.speechTimer);
    this.speechTimer = window.setTimeout(() => { box.hidden = true; }, 3000 + text.length * 45);
  }

  public update(state: HUDState): void {
    const signature = JSON.stringify(state);
    if (signature === this.last) return;
    this.last = signature;
    this.el('place').textContent = state.place;
    const written = /\.? ?Stamina (\d+) of (\d+)/.exec(state.placeDetail);
    const stamina = state.stamina ?? (written ? Number(written[1]) / Number(written[2]) : null);
    this.el('detail').textContent = written ? state.placeDetail.replace(written[0], '') : state.placeDetail;
    const bar = this.el('stamina');
    bar.hidden = stamina === null;
    if (stamina !== null) {
      bar.setAttribute('aria-valuenow', String(Math.round(stamina * 100)));
      bar.dataset.low = String(stamina < 0.25);
      (bar.firstElementChild as HTMLElement).style.transform = `scaleX(${stamina})`;
    }
    this.pages.set(state.pages);
    this.tokens.set(state.tokens);
    this.el('capacity').textContent = ` / ${state.capacity.toLocaleString('en-US')}`;
    const fill = this.el('fill');
    fill.style.transform = `scaleX(${Math.min(1, state.pages / Math.max(1, state.capacity))})`;
    fill.dataset.full = String(state.pages >= state.capacity * 0.9);
    this.el('model').textContent = state.model;
    const prompt = this.el('prompt');
    if (state.prompt) {
      const changed = prompt.hidden || prompt.children[1]?.textContent !== state.prompt.text;
      prompt.innerHTML = '<span class="na-hud-key"></span><span></span>';
      prompt.children[0].textContent = state.prompt.key;
      prompt.children[1].textContent = state.prompt.text;
      prompt.hidden = false;
      if (changed) springIn(prompt, { opacity: 0, translate: '0 14px', scale: '0.92' });
    } else prompt.hidden = true;
  }
}
