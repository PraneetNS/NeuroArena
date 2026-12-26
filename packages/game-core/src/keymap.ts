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
    description: 'Move avatar forward',
    category: 'movement'
  },
  move_backward: {
    action: 'move_backward',
    code: 'KeyS',
    keyLabel: 'S',
    gamepadGlyph: 'L-Stick Down',
    description: 'Move avatar backward',
    category: 'movement'
  },
  move_left: {
    action: 'move_left',
    code: 'KeyA',
    keyLabel: 'A',
    gamepadGlyph: 'L-Stick Left',
    description: 'Strafe avatar left',
    category: 'movement'
  },
  move_right: {
    action: 'move_right',
    code: 'KeyD',
    keyLabel: 'D',
    gamepadGlyph: 'L-Stick Right',
    description: 'Strafe avatar right',
    category: 'movement'
  },
  sprint: {
    action: 'sprint',
    code: 'ShiftLeft',
    keyLabel: 'Shift',
    gamepadGlyph: '(L3)',
    description: 'Sprint boost',
    category: 'movement'
  },
  jump: {
    action: 'jump',
    code: 'Space',
    keyLabel: 'Space',
    gamepadGlyph: '(A)',
    description: 'Jump vertical leap',
    category: 'movement'
  },

  harvest: {
    action: 'harvest',
    code: 'KeyE',
    keyLabel: 'E',
    gamepadGlyph: '(X)',
    description: 'Harvest shard page from ground',
    category: 'interaction'
  },
  sweep_net: {
    action: 'sweep_net',
    code: 'KeyF',
    keyLabel: 'F',
    gamepadGlyph: '(RB)',
    description: 'Activate sweep net on regional cache',
    category: 'interaction'
  },
  lens: {
    action: 'lens',
    code: 'KeyQ',
    keyLabel: 'Q',
    gamepadGlyph: '(LB)',
    description: 'Toggle Inspector Lens optical scanner',
    category: 'tool'
  },
  vault: {
    action: 'vault',
    code: 'KeyV',
    keyLabel: 'V',
    gamepadGlyph: '(Y)',
    description: 'Open Shard Vault ledger and filter chips',
    category: 'interface'
  },
  workbench: {
    action: 'workbench',
    code: 'KeyB',
    keyLabel: 'B',
    gamepadGlyph: '(Back)',
    description: 'Toggle Neural Workbench compute graph',
    category: 'interface'
  },
  codex: {
    action: 'codex',
    code: 'KeyJ',
    keyLabel: 'J',
    gamepadGlyph: '(Select)',
    description: 'Open Codex study journal',
    category: 'interface'
  },
  observatory: {
    action: 'observatory',
    code: 'KeyO',
    keyLabel: 'O',
    gamepadGlyph: '(RT)',
    description: 'Open Neural Observatory instruments',
    category: 'interface'
  },
  loom: {
    action: 'loom',
    code: 'KeyL',
    keyLabel: 'L',
    gamepadGlyph: '(D-Pad Down)',
    description: 'Open The Loom N-Gram instrument',
    category: 'interface'
  },
  oracle: {
    action: 'oracle',
    code: 'KeyR',
    keyLabel: 'R',
    gamepadGlyph: '(LT)',
    description: 'Commune with the Oracle Stone',
    category: 'interface'
  },
  lab: {
    action: 'lab',
    code: 'KeyK',
    keyLabel: 'K',
    gamepadGlyph: '(D-Pad Up)',
    description: 'Open the Lab: how a language model is built',
    category: 'interface'
  },
  refinery: {
    action: 'refinery',
    code: 'KeyC',
    keyLabel: 'C',
    gamepadGlyph: '(L-Stick Click)',
    description: 'Open the Refinery: filters for your raw text',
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
    description: 'Open the online rankings, where the game has them',
    category: 'interface'
  },
  xray: {
    action: 'xray',
    code: 'KeyX',
    keyLabel: 'X',
    gamepadGlyph: '(D-Pad Left)',
    description: 'Put on the X-Ray Goggles at the Sentence Door',
    category: 'interface'
  },
  art_style: {
    action: 'art_style',
    code: 'KeyT',
    keyLabel: 'T',
    gamepadGlyph: '(D-Pad Right)',
    description: 'Draw the world in the next art style',
    category: 'interface'
  },

  camp_exit: {
    action: 'camp_exit',
    code: 'Escape',
    keyLabel: 'Esc',
    gamepadGlyph: '(B)',
    description: 'Exit Camp retreat or close active modal',
    category: 'system'
  },
  debug_panel: {
    action: 'debug_panel',
    code: 'KeyG',
    keyLabel: 'G',
    gamepadGlyph: '(R3)',
    description: 'Toggle environment & diagnostics debug panel',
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
