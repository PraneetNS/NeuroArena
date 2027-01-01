/** Finds Codex entries by words and by chapter. */
import type { CodexEntryDef } from './codexData.js';

/** "OPTIMIZATION // METRICS" becomes ["Optimization", "Metrics"]. The first part is the chapter. */
export const codexCategoryParts = (category: string): string[] =>
  category.split('//').map((t) => t.trim()).map((t) => t.charAt(0).toUpperCase() + t.slice(1).toLowerCase());

export interface CodexFilter {
  query?: string;
  /** Keep one chapter; leave out for all of them. */
  chapter?: string;
}

/** Entries that contain every word of the query in their title, category or text, in their original order. */
export function filterCodexEntries(entries: readonly CodexEntryDef[], { query = '', chapter }: CodexFilter): CodexEntryDef[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return entries.filter((entry) => {
    if (chapter && codexCategoryParts(entry.category)[0] !== chapter) return false;
    const text = [entry.title, entry.category, ...entry.paragraphs].join('\n').toLowerCase();
    return words.every((word) => text.includes(word));
  });
}
