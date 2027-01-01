import React, { useEffect, useRef, useState } from 'react';
import { CODEX_ENTRIES, type CodexConceptId } from '@na/game-core';
import { Button } from '@na/ui/components/Button.js';
import { KeyHint } from '@na/ui/components/KeyHint.js';
import { CloseButton, ModalFrame, setPanelOrigin } from '@na/ui/components/ModalFrame.js';
import { Segments } from '@na/ui/components/Segments.js';
import { EmptyState } from '@na/ui/design/feedback.js';
import { JournalIcon } from '@na/ui/icons/index.js';
import { en, type MessageKey } from './en.js';
import { InterfacePreferences, interfaceCommands, useMessages } from './settings.js';
import { groupIcons, keyForTool, toolGroups, toolIds, tools, utilityTools, type Tool, type ToolGroup, type UtilityTool } from './tools.js';

export type Surface = 'hub' | 'radial' | 'commands' | 'settings';
export type NavigationTarget = Tool | UtilityTool | `codex:${CodexConceptId}` | `setting:${string}`;

type Entry = {
  id: NavigationTarget;
  label: string;
  detail: string;
  icon: typeof JournalIcon;
  key?: string;
  locked?: string;
  lockedLabel?: string;
  aliases?: string;
};

const worldKeys = new Map(Object.entries(en).map(([key, text]) => [text, key as MessageKey]));
let rememberedGroup: ToolGroup = 'Data';

function EntryButton({ item, onPick }: { item: Entry; onPick: (id: NavigationTarget) => void }) {
  const Icon = item.icon;
  return <button type="button" className="na-navigation-entry" data-command={item.id}
    aria-disabled={Boolean(item.locked)} onClick={(event) => {
      if (item.locked) return;
      const rect = event.currentTarget.getBoundingClientRect();
      setPanelOrigin(rect.left + rect.width / 2, rect.top + rect.height / 2);
      onPick(item.id);
    }}>
    <Icon aria-hidden="true" size={19} />
    <span><b>{item.label}</b><small>{item.locked ?? item.detail}</small></span>
    {item.locked ? <span className="na-nav-locked">{item.lockedLabel}</span> : item.key && <KeyHint>{item.key}</KeyHint>}
  </button>;
}

function Hub({ radial, items, onPick }: { radial: boolean; items: Entry[]; onPick: (id: NavigationTarget) => void }) {
  const { t } = useMessages();
  const groupOptions = toolGroups.map(group => [group, t(group)] as const);
  const [group, setGroup] = useState(rememberedGroup);
  const choose = (choice: ToolGroup) => { rememberedGroup = choice; setGroup(choice); };
  const visible = items.filter(item => tools[item.id as Tool].group === group);
  return <>
    {radial ? <div className="na-hub-wheel" role="group" aria-label={t('categories')}>
      {toolGroups.map((category, index) => {
        const Icon = groupIcons[category];
        return <button key={category} type="button" aria-pressed={group === category} autoFocus={group === category} style={{ '--turn': `${index * 360 / toolGroups.length}deg` } as React.CSSProperties}
          onClick={() => choose(category)} onFocus={() => choose(category)}><Icon aria-hidden="true" size={24} />{t(category)}</button>;
      })}
      <p aria-live="polite"><b>{t(group)}</b>{visible.length} {t('tools')}</p>
    </div> : <Segments label={t('categories')} options={groupOptions} value={group} onPick={choose} />}
    <div className="na-navigation-list na-navigation-list--hub" key={group}>
      {visible.map(item => <EntryButton key={item.id} item={item} onPick={onPick} />)}
    </div>
    <footer className="na-navigation-footer">
      <Button size="sm" variant="ghost" onClick={() => onPick('settings')}>{t('settings')}</Button>
      <Button size="sm" variant="ghost" onClick={() => onPick('controls')}>{t('controls')}</Button>
      <Button size="sm" variant="ghost" onClick={() => onPick('lens')}>{t('lens')} <KeyHint>Q</KeyHint></Button>
      <Button size="sm" variant="ghost" onClick={() => onPick('sweep')}>{t('sweep')} <KeyHint>F</KeyHint></Button>
    </footer>
  </>;
}

function Commands({ items, onPick }: { items: Entry[]; onPick: (id: NavigationTarget) => void }) {
  const { t, language } = useMessages();
  const search = useRef<HTMLInputElement>(null);
  const resultList = useRef<HTMLDivElement>(null);
  const [query, setQuery] = useState('');
  const terms = query.normalize().trim().toLowerCase().split(/\s+/);
  const labels = (name: MessageKey, detail: MessageKey) => ({
    label: t(name), detail: t(detail), aliases: language === 'hi' ? en[name] + ' ' + en[detail] : ''
  });
  const commands: Entry[] = [
    ...items,
    ...(Object.keys(utilityTools) as UtilityTool[]).map(id => ({
      id, ...labels(`utility_${id}`, `utilityDetail_${id}`), icon: utilityTools[id]
    })),
    ...interfaceCommands.map(([id, key]): Entry => ({
      id: `setting:${id}`, ...labels(key, 'settings'), icon: utilityTools.settings
    })),
    ...Object.values(CODEX_ENTRIES).map(({ id }): Entry => ({
      id: `codex:${id}`, ...labels(`codex_${id}`, `category_${id}`), icon: JournalIcon
    }))
  ];
  const matches = commands.filter(item => terms.every(term =>
    `${item.label} ${item.detail} ${item.key ?? ''} ${item.aliases ?? ''}`.normalize().toLowerCase().includes(term)
  ));

  useEffect(() => { search.current?.focus(); }, []);
  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const resultButtons = resultList.current?.querySelectorAll<HTMLButtonElement>('button');
    if (!resultButtons?.length) return;
    if (event.key === 'Enter' && event.target === search.current) {
      event.preventDefault();
      [...resultButtons].find(button => button.getAttribute('aria-disabled') !== 'true')?.click();
    }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const index = [...resultButtons].indexOf(document.activeElement as HTMLButtonElement);
      const next = event.key === 'ArrowDown' ? index + 1 : index - 1;
      if (next < 0) search.current?.focus();
      else resultButtons[Math.min(next, resultButtons.length - 1)]?.focus();
    }
  };
  return <div lang={language} className="na-command-body" onKeyDown={onKeyDown}>
    <input ref={search} className="na-command-search" type="search" aria-label={t('commandSearch')} placeholder={t('commandSearch')} value={query} onChange={event => setQuery(event.target.value)} />
    <div className="na-navigation-list" ref={resultList} data-panel-scroll>
      {matches.map(item => <EntryButton key={item.id} item={item} onPick={onPick} />)}
      {!matches.length && <EmptyState title={t('noMatches')} detail={t('searchHint')} />}
    </div>
  </div>;
}

export function Navigation({ surface, locked, onPick, onClose, setting, worldSettings }: {
  surface: Surface;
  locked: Partial<Record<Tool, MessageKey>>;
  onPick: (id: NavigationTarget) => void;
  onClose: () => void;
  setting?: string;
  worldSettings?: (translate: (text: string) => string) => React.ReactNode;
}) {
  const { t, language } = useMessages();
  const title = surface === 'commands' ? t('commandPalette') : surface === 'settings' ? t('settings') : t('hub');
  const items: Entry[] = toolIds.map(id => {
    const reason = locked[id];
    return {
      id, ...tools[id], key: keyForTool(id),
      label: t(`tool${id}`), detail: t(`detail${id}`),
      locked: reason && t(reason), lockedLabel: t('locked')
    };
  });
  const settingsBody = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (surface !== 'settings' || !setting) return;
    const item = [...settingsBody.current!.querySelectorAll<HTMLElement>('[data-setting]')].find(element => element.dataset.setting === setting);
    if (item) (item.matches('input,button') ? item : item.querySelector<HTMLElement>('input,button'))?.focus();
  }, [setting, surface]);
  return <ModalFrame panel="navigation" label={title} onClose={onClose}>
    <header lang={language} className="na-panel-head"><h2>{title}</h2><span className="na-push" /><CloseButton label={t('close')} onClick={onClose} /></header>
    {surface === 'settings' ? <div lang={language} className="na-window-body" ref={settingsBody}>
      <InterfacePreferences focus={setting} />
      {worldSettings?.(text => {
        const key = worldKeys.get(text);
        return key ? t(key) : text;
      })}
    </div> : surface === 'commands' ? <Commands items={items} onPick={onPick} />
      : <div lang={language} className="na-window-body"><Hub radial={surface === 'radial'} items={items} onPick={onPick} /></div>}
  </ModalFrame>;
}
