/**
 * The Refinery: regex filters and a deduplicator the player builds, run over collected text before
 * it reaches a model. Pure functions and no imports from the corpus, so it also runs in a worker,
 * where a runaway pattern can be stopped.
 */
import { extract3Grams } from './shingles.js';

export interface RegexFilter {
  id: string;
  name: string;
  pattern: string;
  ignoreCase: boolean;
  /** `cut` removes what matched; `drop` throws the whole page away. */
  action: 'cut' | 'drop';
  on: boolean;
}

export interface RefineryPipeline {
  filters: RegexFilter[];
  /** Pages at least this similar to an earlier one are dropped: 1 is exact copies only. */
  dedupe: { on: boolean; similarity: number };
  /** `crystals` leaves the pages of the open world alone. */
  scope: 'crystals' | 'all';
}

export interface RefineryItem {
  id: string;
  text: string;
}

export interface RefineryOutcome {
  id: string;
  text: string;
  /** Matches removed, by filter id. */
  cuts: Record<string, number>;
  /** Filter id, or `dedupe`, when the page was thrown away. */
  droppedBy?: string;
  /** The earlier page this one copies. */
  copyOf?: string;
}

export const MAX_FILTERS = 12;
export const MAX_PATTERN = 200;
export const DEDUPE = 'dedupe';

export const emptyPipeline = (): RefineryPipeline => ({ filters: [], dedupe: { on: false, similarity: 1 }, scope: 'crystals' });

/** Dot matches line breaks, because planted text can be broken over lines. */
const compile = (f: Pick<RegexFilter, 'pattern' | 'ignoreCase'>): RegExp => new RegExp(f.pattern, f.ignoreCase ? 'gisu' : 'gsu');

/** What is wrong with a pattern, in words, or null when it can run. */
export function filterProblem(f: Pick<RegexFilter, 'pattern' | 'ignoreCase'>): string | null {
  if (f.pattern === '') return 'Write a pattern.';
  if (f.pattern.length > MAX_PATTERN) return `Patterns can be ${MAX_PATTERN} characters at most.`;
  try {
    if (compile(f).test('')) return 'This pattern also matches nothing at all, so it would match everywhere.';
  } catch (err) {
    return (err instanceof Error ? err.message : String(err)).replace(/^Invalid regular expression: /, 'Not a valid pattern: ');
  }
  return null;
}

/** Closes the gaps a cut leaves behind without touching indentation, which Python needs. */
const closeGaps = (text: string): string => text.replace(/(\S)[ \t]{2,}(?=\S)/g, '$1 ').replace(/[ \t]+$/gm, '').trim();

const runnable = (p: RefineryPipeline): RegexFilter[] => p.filters.filter((f) => f.on && filterProblem(f) === null);

/** Filters run in order, then copies are dropped from what is left. The first of two copies stays. */
export function refine(items: readonly RefineryItem[], pipeline: RefineryPipeline): RefineryOutcome[] {
  const filters = runnable(pipeline).map((f) => ({ ...f, regex: compile(f) }));
  const kept: Array<{ id: string; text: string; size: number }> = [];
  const byGram = new Map<string, number[]>();
  const exact = new Map<string, string>();

  return items.map(({ id, text }) => {
    const out: RefineryOutcome = { id, text, cuts: {} };
    for (const f of filters) {
      let n = 0;
      const next = out.text.replace(f.regex, () => { n++; return ''; });
      if (n === 0) continue;
      if (f.action === 'drop') return { ...out, droppedBy: f.id };
      out.cuts[f.id] = n;
      out.text = closeGaps(next);
      if (out.text === '') return { ...out, droppedBy: f.id };
    }
    if (!pipeline.dedupe.on) return out;

    const twin = exact.get(out.text);
    if (twin !== undefined) return { ...out, droppedBy: DEDUPE, copyOf: twin };
    if (pipeline.dedupe.similarity < 1) {
      const grams = extract3Grams(out.text);
      const shared = new Map<number, number>();
      for (const g of grams) for (const i of byGram.get(g) ?? []) shared.set(i, (shared.get(i) ?? 0) + 1);
      for (const [i, n] of shared) {
        if (n / (grams.size + kept[i].size - n) >= pipeline.dedupe.similarity) return { ...out, droppedBy: DEDUPE, copyOf: kept[i].id };
      }
      for (const g of grams) {
        const list = byGram.get(g);
        if (list) list.push(kept.length);
        else byGram.set(g, [kept.length]);
      }
      kept.push({ id, text: out.text, size: grams.size });
    }
    exact.set(out.text, id);
    return out;
  });
}

export interface MatchRange {
  start: number;
  end: number;
  filterId: string;
}

/** Where each filter matches, for highlighting. Overlaps go to the earlier filter. */
export function findMatches(text: string, pipeline: RefineryPipeline, limit = 400): MatchRange[] {
  const found: MatchRange[] = [];
  for (const f of runnable(pipeline)) {
    for (const m of text.matchAll(compile(f))) {
      const [start, end] = [m.index, m.index + m[0].length];
      if (end > start && !found.some((r) => start < r.end && end > r.start)) found.push({ start, end, filterId: f.id });
      if (found.length >= limit) break;
    }
  }
  return found.sort((a, b) => a.start - b.start);
}

const KEY = 'na_refinery_v1';

export function loadPipeline(): RefineryPipeline {
  const base = emptyPipeline();
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    if (!saved || typeof saved !== 'object') return base;
    const similarity = Number(saved.dedupe?.similarity);
    return {
      filters: (Array.isArray(saved.filters) ? saved.filters : [])
        .filter((f: any) => f && typeof f.id === 'string' && typeof f.pattern === 'string')
        .slice(0, MAX_FILTERS)
        .map((f: any): RegexFilter => ({
          id: f.id, name: typeof f.name === 'string' ? f.name.slice(0, 40) : 'Filter', pattern: f.pattern.slice(0, MAX_PATTERN),
          ignoreCase: f.ignoreCase === true, action: f.action === 'drop' ? 'drop' : 'cut', on: f.on !== false
        })),
      dedupe: { on: saved.dedupe?.on === true, similarity: similarity >= 0.1 && similarity <= 1 ? similarity : 1 },
      scope: saved.scope === 'all' ? 'all' : 'crystals'
    };
  } catch {
    return base;
  }
}

export function savePipeline(p: RefineryPipeline): void {
  try { localStorage.setItem(KEY, JSON.stringify(p)); } catch { /* private window */ }
}
