/**
 * In-world heads-up display: where you are, what you have, what you can do here.
 * Plain DOM because it updates ten times a second; styles live in styles/hud.css.
 */
import { KEYMAP, getKeyGlyph } from '@na/game-core';

export interface HUDState {
  place: string;
  placeDetail: string;
  pages: number;
  capacity: number;
  tokens: number;
  model: string;
  prompt: { key: string; text: string } | null;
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
  ...(['harvest', 'lens', 'sweep_net', 'vault', 'workbench', 'oracle', 'loom', 'observatory', 'codex', 'lab', 'xray', 'art_style'] as const).map(
    (id): [string, string] => [KEYMAP[id].keyLabel, { harvest: 'Collect, talk, use', lens: 'Lens', sweep_net: 'Sweep Net', vault: 'Vault', workbench: 'Workbench', oracle: 'Oracle', loom: 'Loom', observatory: 'Observatory', codex: 'Codex', lab: 'Lab', xray: 'X-Ray Goggles (at the Sentence Door)', art_style: 'Next art style' }[id]]
  ),
  ['M', 'Sound on or off'], ['Esc', 'Close or leave'], ['H', 'This list']
];

export class HUD {
  public readonly root = document.createElement('div');
  private last = '';
  private speechTimer = 0;

  constructor(parent: HTMLElement, callbacks: HUDCallbacks) {
    this.root.className = 'na-hud';
    this.root.id = 'neuroarena-hud';
    this.root.innerHTML = `
      <div class="na-hud-panel na-hud-place"><strong data-el="place"></strong><span data-el="detail"></span></div>
      <div class="na-hud-panel na-hud-stats">
        <div class="na-hud-stat"><b data-el="pages"></b><span>pages</span></div>
        <div class="na-hud-stat"><b data-el="tokens"></b><span>tokens</span></div>
        <div class="na-hud-stat"><b data-el="model"></b><span>your model</span></div>
        <button class="na-hud-icon" data-el="audio" title="Sound [M]" aria-label="Turn sound off">♪</button>
        <button class="na-hud-icon" data-el="helpButton" title="Controls [H]" aria-label="Show controls">?</button>
      </div>
      <div class="na-hud-panel na-hud-prompt" data-el="prompt" hidden></div>
      <div class="na-hud-panel na-hud-speech" data-el="speech" role="status" hidden></div>
      <nav class="na-hud-dock" aria-label="Instruments"></nav>
      <div class="na-hud-panel na-hud-help" data-el="help" role="dialog" aria-label="Controls" hidden>
        <h2>Controls</h2><dl>${HELP.map(([k, d]) => `<dt>${k}</dt><dd>${d}</dd>`).join('')}</dl>
      </div>`;
    const dock = this.root.querySelector('nav')!;
    for (const [id, label, run] of [
      ['vault', 'Vault', callbacks.onVault], ['workbench', 'Workbench', callbacks.onWorkbench],
      ['oracle', 'Oracle', callbacks.onOracle], ['lab', 'Lab', callbacks.onLab], ['codex', 'Codex', callbacks.onCodex]
    ] as const) {
      const button = document.createElement('button');
      button.innerHTML = `<kbd>${getKeyGlyph(id).slice(1, -1)}</kbd><span>${label}</span>`;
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
    button.style.opacity = muted ? '0.45' : '1';
    button.setAttribute('aria-label', muted ? 'Turn sound on' : 'Turn sound off');
  }

  public get isHelpOpen(): boolean {
    return !this.el('help').hidden;
  }

  public toggleHelp(open = !this.isHelpOpen): void {
    this.el('help').hidden = !open;
  }

  /** Shows a character's line for long enough to read it. */
  public say(name: string, text: string): void {
    const box = this.el('speech');
    box.innerHTML = '<b></b><p></p>';
    box.querySelector('b')!.textContent = name;
    box.querySelector('p')!.textContent = text;
    box.hidden = false;
    clearTimeout(this.speechTimer);
    this.speechTimer = window.setTimeout(() => { box.hidden = true; }, 3000 + text.length * 45);
  }

  public update(state: HUDState): void {
    const signature = JSON.stringify(state);
    if (signature === this.last) return;
    this.last = signature;
    this.el('place').textContent = state.place;
    this.el('detail').textContent = state.placeDetail;
    this.el('pages').textContent = `${state.pages} / ${state.capacity}`;
    this.el('tokens').textContent = state.tokens.toLocaleString('en-US');
    this.el('model').textContent = state.model;
    const prompt = this.el('prompt');
    prompt.hidden = !state.prompt;
    if (state.prompt) {
      prompt.innerHTML = '<span class="na-hud-key"></span><span></span>';
      prompt.children[0].textContent = state.prompt.key;
      prompt.children[1].textContent = state.prompt.text;
    }
  }
}
