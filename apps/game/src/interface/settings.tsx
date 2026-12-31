import { Segments } from '@na/ui/components/Segments.js';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { en, type Messages } from './en.js';
import { translator } from './translate.js';
import './interface.css';

export type InterfaceSettings = {
  language: 'en' | 'hi';
  size: 'small' | 'medium' | 'large';
  contrast: boolean;
  patterns: boolean;
  reducedMotion: boolean;
  captions: boolean;
  uiMuted: boolean;
  uiVolume: number;
};

const key = 'na_interface_v1';
const defaults: InterfaceSettings = { language: 'en', size: 'medium', contrast: false, patterns: false, reducedMotion: false, captions: false, uiMuted: false, uiVolume: 65 };

function load(): InterfaceSettings {
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? '{}') as Partial<InterfaceSettings>;
    return {
      language: saved.language === 'hi' ? 'hi' : 'en',
      size: saved.size === 'small' || saved.size === 'large' ? saved.size : defaults.size,
      contrast: saved.contrast === true,
      patterns: saved.patterns === true,
      reducedMotion: saved.reducedMotion === true,
      captions: saved.captions === true,
      uiMuted: saved.uiMuted === true,
      uiVolume: typeof saved.uiVolume === 'number' && Number.isFinite(saved.uiVolume) ? Math.min(100, Math.max(0, saved.uiVolume)) : defaults.uiVolume
    };
  } catch { return defaults; }
}

let settings = load();
const listeners = new Set<() => void>();
export const getInterfaceSettings = (): InterfaceSettings => settings;
export function subscribeInterfaceSettings(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function applyInterfaceSettings(): void {
  const root = document.documentElement;
  root.dataset.uiSize = settings.size;
  root.dataset.uiContrast = String(settings.contrast);
  root.dataset.uiPatterns = String(settings.patterns);
  root.dataset.reducedMotion = String(settings.reducedMotion);
}

function update(patch: Partial<InterfaceSettings>): void {
  settings = { ...settings, ...patch };
  try { localStorage.setItem(key, JSON.stringify(settings)); } catch {}
  applyInterfaceSettings();
  listeners.forEach(listener => listener());
}

export function useMessages() {
  const { language } = useSyncExternalStore(subscribeInterfaceSettings, getInterfaceSettings, () => defaults);
  const [hindi, setHindi] = useState<Messages>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (language !== 'hi' || hindi) return;
    let active = true;
    setFailed(false);
    import('./hi.js').then(({ default: messages }) => {
      if (active) setHindi(messages);
    }).catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [language, hindi]);
  const translated = language === 'hi' && hindi;
  return { t: translator(translated || en), language: translated ? 'hi' : 'en', failed: language === 'hi' && failed };
}

const SIZES = ['small', 'medium', 'large'] as const;
const CHECKS = [
  ['contrast', 'High contrast'],
  ['patterns', 'Colour-blind indicators'],
  ['reducedMotion', 'Reduce motion'],
  ['captions', 'Captions for sounds'],
  ['uiMuted', 'Mute interface sounds']
] as const;

export const interfaceCommands = [
  ['language', 'Language'],
  ['size', 'Text and interface size'],
  ...CHECKS,
  ['uiVolume', 'Interface sound volume'],
  ['quality', 'Graphics quality'],
  ['trainer', 'Training device'],
  ['art', 'World art style'],
  ['suit', 'Suit colour'],
  ['diagnostics', 'Frame rate and engine diagnostics']
] as const;

export function InterfacePreferences({ focus }: { focus?: string }) {
  const values = useSyncExternalStore(subscribeInterfaceSettings, getInterfaceSettings, () => defaults);
  const { t, failed } = useMessages();
  return <div className="na-preferences">
    <fieldset data-setting="language">
      <legend>{t('language')}</legend>
      <Segments label={t('language')} value={values.language} options={[['en', 'English'], ['hi', 'हिन्दी']]} onPick={language => update({ language })} />
      {failed && <p role="alert">Hindi could not load. Select English and try again.</p>}
    </fieldset>
    <fieldset data-setting="size">
      <legend>{t('size')}</legend>
      <Segments label={t('size')} value={values.size} options={SIZES.map(id => [id, t(id)] as const)} onPick={(size) => update({ size })} />
    </fieldset>
    {CHECKS.map(([id]) => <label key={id}>
      <input data-setting={id} autoFocus={focus === id} type="checkbox" checked={values[id]} onChange={event => update({ [id]: event.target.checked })} />
      {t(id)}
    </label>)}
    <label>
      {t('uiVolume')} <output>{values.uiVolume}%</output>
      <input data-setting="uiVolume" autoFocus={focus === 'uiVolume'} type="range" min="0" max="100" value={values.uiVolume} onChange={event => update({ uiVolume: event.target.valueAsNumber })} />
    </label>
  </div>;
}
