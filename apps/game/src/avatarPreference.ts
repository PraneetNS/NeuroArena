import type { QualityTier } from '@na/engine';

export const AVATARS = {
  male: { label: 'Male', name: 'Aren', model: '/models/aren.glb?v=2', gameplay: '/models/aren-lite.glb' },
  female: { label: 'Female', name: 'Mira', model: '/models/mira.glb?v=2', gameplay: '/models/mira-lite.glb' }
} as const;

export type AvatarId = keyof typeof AVATARS;
const STORAGE_KEY = 'na_avatar_v1';

export function gameplayAvatarModel(choice: AvatarId, tier: QualityTier, softwareRendering: boolean): string {
  const avatar = AVATARS[choice];
  return softwareRendering || tier === 'ultra-low' || tier === 'low' ? avatar.gameplay : avatar.model;
}

export function getAvatarChoice(): AvatarId {
  try {
    return localStorage.getItem(STORAGE_KEY) === 'female' ? 'female' : 'male';
  } catch {
    return 'male';
  }
}

export function saveAvatarChoice(choice: AvatarId): void {
  try { localStorage.setItem(STORAGE_KEY, choice); } catch { /* The current session still uses the selection. */ }
}
