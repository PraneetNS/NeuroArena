import type { PlayerAccessoryId } from '@na/engine';
import { PLAYER_ACCESSORIES } from '@na/engine/characters/archetypes';
import { CODEX_ENTRIES, type CodexConceptId } from '@na/game-core';

export function accessoryOptions(readPages: ReadonlySet<string>) {
  return Object.values(PLAYER_ACCESSORIES).map(({ id, label, codexUnlock }) => ({
    id,
    label,
    unlocked: !codexUnlock || readPages.has(codexUnlock),
    pageTitle: codexUnlock ? CODEX_ENTRIES[codexUnlock as CodexConceptId].title : undefined
  }));
}

export function resolveAccessory(id: string | null, readPages: ReadonlySet<string>): PlayerAccessoryId {
  return accessoryOptions(readPages).find((option) => option.id === id && option.unlocked)?.id ?? 'none';
}
