/**
 * Unified Keyboard & Gamepad Control Scheme for NeuroArena.
 * 
 * Strict architectural invariant:
 * - One unambiguous key per action.
 * - Zero key collisions across Vault, Workbench, Lens, Codex, and Camp.
 * - All tutorial lines and HUD indicators resolve keys dynamically from this source of truth.
 */

export interface KeyBinding {
  action: string;
  code: string;
  keyLabel: string;
  gamepadGlyph: string;
  description: string;
  category: 'movement' | 'interaction' | 'tool' | 'interface' | 'system';
}

export const KEYMAP: Record<string, KeyBinding> = {
  move_forward: {
    action: 'move_forward',
    code: 'KeyW',
    keyLabel: 'W',
    gamepadGlyph: 'L-Stick Up',
    description: 'Walk forward',
    category: 'movement'
  },
  move_backward: {
    action: 'move_backward',
    code: 'KeyS',
    keyLabel: 'S',
    gamepadGlyph: 'L-Stick Down',
    description: 'Walk back',
    category: 'movement'
  },
  move_left: {
    action: 'move_left',
    code: 'KeyA',
    keyLabel: 'A',
    gamepadGlyph: 'L-Stick Left',
    description: 'Walk left',
    category: 'movement'
  },
  move_right: {
    action: 'move_right',
    code: 'KeyD',
    keyLabel: 'D',
    gamepadGlyph: 'L-Stick Right',
    description: 'Walk right',
    category: 'movement'
  },
  sprint: {
    action: 'sprint',
    code: 'ShiftLeft',
    keyLabel: 'Shift',
    gamepadGlyph: '(L3)',
    description: 'Run',
    category: 'movement'
  },
  jump: {
    action: 'jump',
    code: 'Space',
    keyLabel: 'Space',
    gamepadGlyph: '(A)',
    description: 'Jump',
    category: 'movement'
  },

  harvest: {
    action: 'harvest',
    code: 'KeyE',
    keyLabel: 'E',
    gamepadGlyph: '(X)',
    description: 'Hold to pick up a page',
    category: 'interaction'
  },
  sweep_net: {
    action: 'sweep_net',
    code: 'KeyF',
    keyLabel: 'F',
    gamepadGlyph: '(RB)',
    description: 'Sweep up nearby pages',
    category: 'interaction'
  },
  lens: {
    action: 'lens',
    code: 'KeyQ',
    keyLabel: 'Q',
    gamepadGlyph: '(LB)',
    description: 'Look through the Lens',
    category: 'tool'
  },
  vault: {
    action: 'vault',
    code: 'KeyV',
    keyLabel: 'V',
    gamepadGlyph: '(Y)',
    description: 'Vault: your pages',
    category: 'interface'
  },
  workbench: {
    action: 'workbench',
    code: 'KeyB',
    keyLabel: 'B',
    gamepadGlyph: '(Back)',
    description: 'Workbench: train a model',
    category: 'interface'
  },
  codex: {
    action: 'codex',
    code: 'KeyJ',
    keyLabel: 'J',
    gamepadGlyph: '(Select)',
    description: 'Codex: look something up',
    category: 'interface'
  },
  observatory: {
    action: 'observatory',
    code: 'KeyO',
    keyLabel: 'O',
    gamepadGlyph: '(RT)',
    description: 'Observatory: look inside a model',
    category: 'interface'
  },
  loom: {
    action: 'loom',
    code: 'KeyL',
    keyLabel: 'L',
    gamepadGlyph: '(D-Pad Down)',
    description: 'Loom: predict by counting',
    category: 'interface'
  },
  oracle: {
    action: 'oracle',
    code: 'KeyR',
    keyLabel: 'R',
    gamepadGlyph: '(LT)',
    description: 'Oracle: talk to a model',
    category: 'interface'
  },
  lab: {
    action: 'lab',
    code: 'KeyK',
    keyLabel: 'K',
    gamepadGlyph: '(D-Pad Up)',
    description: 'Lab: learn how models work',
    category: 'interface'
  },
  refinery: {
    action: 'refinery',
    code: 'KeyC',
    keyLabel: 'C',
    gamepadGlyph: '(L-Stick Click)',
    description: 'Refinery: clean raw text',
    category: 'interface'
  },
  chat: {
    action: 'chat',
    code: 'KeyU',
    keyLabel: 'U',
    gamepadGlyph: '(D-Pad Up)',
    description: 'Talk to Bit',
    category: 'interface'
  },
  rankings: {
    action: 'rankings',
    code: 'KeyI',
    keyLabel: 'I',
    gamepadGlyph: '(View)',
    description: 'Rankings',
    category: 'interface'
  },
  xray: {
    action: 'xray',
    code: 'KeyX',
    keyLabel: 'X',
    gamepadGlyph: '(D-Pad Left)',
    description: 'X-Ray Goggles, at the Sentence Door',
    category: 'interface'
  },
  art_style: {
    action: 'art_style',
    code: 'KeyT',
    keyLabel: 'T',
    gamepadGlyph: '(D-Pad Right)',
    description: 'Next art style',
    category: 'interface'
  },

  camp_exit: {
    action: 'camp_exit',
    code: 'Escape',
    keyLabel: 'Esc',
    gamepadGlyph: '(B)',
    description: 'Go back or close',
    category: 'system'
  },
  debug_panel: {
    action: 'debug_panel',
    code: 'KeyG',
    keyLabel: 'G',
    gamepadGlyph: '(R3)',
    description: 'Diagnostics',
    category: 'system'
  }
};

/**
 * Returns formatted key badge or gamepad glyph for an action.
 */
export function getKeyGlyph(actionKey: string, isGamepad = false): string {
  const binding = KEYMAP[actionKey];
  if (!binding) return '';
  return isGamepad ? binding.gamepadGlyph : `[${binding.keyLabel}]`;
}

/**
 * Formats template strings by replacing {KEY_...} tokens with canonical bindings.
 */
export function formatLumenDialogue(template: string, isGamepad = false): string {
  return template
    .replace(/\{KEY_MOVE\}/g, isGamepad ? 'L-Stick' : 'WASD')
    .replace(/\{KEY_HARVEST\}/g, getKeyGlyph('harvest', isGamepad))
    .replace(/\{KEY_LENS\}/g, getKeyGlyph('lens', isGamepad))
    .replace(/\{KEY_SWEEP\}/g, getKeyGlyph('sweep_net', isGamepad))
    .replace(/\{KEY_VAULT\}/g, getKeyGlyph('vault', isGamepad))
    .replace(/\{KEY_WORKBENCH\}/g, getKeyGlyph('workbench', isGamepad))
    .replace(/\{KEY_CODEX\}/g, getKeyGlyph('codex', isGamepad))
    .replace(/\{KEY_ORACLE\}/g, getKeyGlyph('oracle', isGamepad))
    .replace(/\{KEY_LAB\}/g, getKeyGlyph('lab', isGamepad))
    .replace(/\{KEY_REFINERY\}/g, getKeyGlyph('refinery', isGamepad))
    .replace(/\{KEY_XRAY\}/g, getKeyGlyph('xray', isGamepad))
    .replace(/\{KEY_ART_STYLE\}/g, getKeyGlyph('art_style', isGamepad))
    .replace(/\{KEY_LOOM\}/g, getKeyGlyph('loom', isGamepad))
    .replace(/\{KEY_OBSERVATORY\}/g, getKeyGlyph('observatory', isGamepad))
    .replace(/\{KEY_CAMP_EXIT\}/g, getKeyGlyph('camp_exit', isGamepad));
}
