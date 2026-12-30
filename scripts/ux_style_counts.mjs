/**
 * Counts the distinct visual styles written in the interface source: stylesheets and inline React styles.
 * Usage: node scripts/ux_style_counts.mjs [git-ref]   (without a ref it reads the working tree)
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const ref = process.argv.slice(2).find((a) => !a.startsWith('--'));
const git = (...args) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 1 << 28 });
const roots = ['packages/ui/src', 'apps/game/src'];
const files = (ref ? git('ls-tree', '-r', '--name-only', ref, ...roots) : git('ls-files', '--cached', '--others', '--exclude-standard', ...roots))
  .split('\n').filter((f) => /\.(css|tsx)$/.test(f) && !/gallery|generated/.test(f));

const kinds = {
  'font sizes': { css: /(?<![\w-])font-size:\s*([^;}]+)/g, tsx: /\bfontSize:\s*'([^']+)'/g },
  'corner radii': { css: /(?<![\w-])border-radius:\s*([^;}]+)/g, tsx: /\bborderRadius:\s*(?:'([^']+)'|(\d+))/g },
  shadows: { css: /(?<![\w-])box-shadow:\s*([^;}]+)/g, tsx: /\bboxShadow:\s*(?:'([^']+)'|`([^`]+)`)/g },
  'text and fill colours': { css: /(?<![\w-])(?:color|background|background-color|border-color):\s*(#[0-9a-fA-F]{3,8})\b/g, tsx: /\b(?:color|background|backgroundColor|borderColor):\s*'(#[0-9a-fA-F]{3,8})'/g }
};
const found = Object.fromEntries(Object.keys(kinds).map((k) => [k, { all: new Set(), literal: new Map() }]));
const add = (kind, raw) => {
  const value = raw.replace(/\s*!important/, '').trim().toLowerCase();
  if (/^(inherit|none|0|0px)$/.test(value)) return;
  found[kind].all.add(value);
  if (!value.includes('var(--na-')) found[kind].literal.set(value, (found[kind].literal.get(value) ?? 0) + 1);
};
for (const file of files) {
  const text = ref ? git('show', `${ref}:${file}`) : readFileSync(file, 'utf8');
  const type = file.endsWith('.css') ? 'css' : 'tsx';
  for (const [kind, patterns] of Object.entries(kinds)) for (const m of text.matchAll(patterns[type])) add(kind, m[1] ?? m[2]);
  // "font: 600 12px/1.2 family" also sets a size.
  if (type === 'css') for (const m of text.matchAll(/(?<![\w-])font:\s*([^;}]+)/g)) {
    const size = m[1].match(/(var\(--na-text-[\w-]+\)|clamp\([^)]*\)|[\d.]+(?:px|rem|em|vw))/);
    if (size) add('font sizes', size[1]);
  }
}
console.log(`${ref ?? 'working tree'}: ${files.length} files`);
for (const [kind, { all, literal }] of Object.entries(found)) {
  console.log(`${kind.padEnd(22)} ${String(all.size).padStart(3)} distinct, ${String(literal.size).padStart(3)} not from tokens`);
  if (process.argv.includes('--list')) console.log('   ', [...literal].sort((a, b) => b[1] - a[1]).map(([v, n]) => `${v} ×${n}`).join(' | '));
}
