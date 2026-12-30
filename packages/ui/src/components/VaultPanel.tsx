/** The Vault: every page you carry as a slot you can keep or discard, and a reader for the one you picked. */
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { MINES, VaultEntry, VaultState, WORLD_CORPUS_VERSION } from '@na/game-core';
import { getBpeTokenizer, tokenColor } from '@na/ml-core';
import { Button } from './Button.js';
import { CloseButton, ModalFrame } from './ModalFrame.js';
import { Segments } from './Segments.js';
import { EmptyState } from '../design/feedback.js';

export interface VaultPanelProps {
  isOpen: boolean;
  onClose: () => void;
  vaultState: VaultState;
  onToggleStatus: (shardId: string) => void;
  onRemoveEntry?: (shardId: string) => void;
  onKeepAll?: () => void;
  onDiscardAll?: () => void;
  onRevealTags?: () => void;
  onFillDebug?: (count: number) => void;
  onImportJson?: (jsonStr: string) => Promise<unknown> | void;
  worldVersionNotice?: string | null;
  isDev?: boolean;
}

const REGIONS: Record<string, [name: string, color: string]> = {
  meadow_of_verse: ['Meadow of Verse', '#34D399'],
  weathered_archive: ['Weathered Archive', '#FBBF24'],
  echo_hollow: ['Echo Hollow', '#A78BFA'],
  billboard_flats: ['Billboard Flats', '#FB6A6A'],
  foreign_shore: ['Foreign Shore', '#38BDF8'],
  the_fen: ['The Fen', '#A3E635'],
  ...Object.fromEntries(MINES.map((mine) => [mine.regionId, [mine.name, mine.hex] as [string, string]]))
};
const regionOf = (id: string): [name: string, color: string] => REGIONS[id] ?? ['Unknown', '#8E9AAF'];

const SLOT_HEIGHT = 142;
const SLOT_MIN_WIDTH = 236;
const GAP = 10;

interface SlotsProps { pages: VaultEntry[]; chosen: string | undefined; onChoose: (id: string) => void; onToggle: (id: string) => void }

/** Draws only the slots in view: a full Vault holds hundreds of pages. */
const Slots: React.FC<SlotsProps> = ({ pages, chosen, onChoose, onToggle }) => {
  const box = useRef<HTMLDivElement>(null);
  const [view, setView] = useState({ top: 0, height: 400, columns: 3 });
  // Slots pop in when the Vault opens, not every time one scrolls into view.
  const [fresh, setFresh] = useState(true);
  useEffect(() => { const t = setTimeout(() => setFresh(false), 700); return () => clearTimeout(t); }, []);
  useLayoutEffect(() => {
    const el = box.current!;
    const measure = (): void => setView((v) => ({ ...v, height: el.clientHeight, columns: Math.max(1, Math.floor((el.clientWidth - 12 + GAP) / (SLOT_MIN_WIDTH + GAP))) }));
    measure();
    const resized = new ResizeObserver(measure);
    resized.observe(el);
    return () => resized.disconnect();
  }, []);

  const row = SLOT_HEIGHT + GAP;
  const first = Math.max(0, Math.floor(view.top / row) - 1) * view.columns;
  const last = first + (Math.ceil(view.height / row) + 3) * view.columns;
  return (
    <div ref={box} className="na-vault-slots" onScroll={(e) => { const top = e.currentTarget.scrollTop; setView((v) => ({ ...v, top })); }}>
      <ul style={{ height: Math.ceil(pages.length / view.columns) * row, paddingTop: (first / view.columns) * row, gridTemplateColumns: `repeat(${view.columns}, minmax(0, 1fr))`, gridAutoRows: SLOT_HEIGHT }}>
        {pages.slice(first, last).map((page, i) => {
          const [name, color] = regionOf(page.regionId);
          const kept = page.status === 'keep';
          return (
            <li key={page.shardId} data-kept={kept} data-chosen={page.shardId === chosen} data-fresh={fresh} style={{ '--region': color, animationDelay: fresh ? `${Math.min(i, 14) * 22}ms` : undefined } as React.CSSProperties}>
              <button className="na-vault-open" onClick={() => onChoose(page.shardId)} aria-label={`Read ${page.shardId}`}>
                <span><i />{name}</span>
                <p>{page.text.replace(/\s+/g, ' ').slice(0, 170)}</p>
              </button>
              <footer>
                <small>{page.refinedBy ? 'dropped by a filter' : page.rawText ? 'refined' : `${page.text.length.toLocaleString('en-US')} letters`}</small>
                <button className="na-chip" onClick={() => onToggle(page.shardId)}>{kept ? 'Discard' : 'Keep'}</button>
              </footer>
            </li>
          );
        })}
      </ul>
    </div>
  );
};

/** The page as the model will read it: one colour per token, the same everywhere in the game. */
const AsTokens: React.FC<{ text: string }> = ({ text }) => {
  const pieces = useMemo(() => {
    const bpe = getBpeTokenizer();
    return Array.from(bpe.encode(text), (id) => ({ id, text: bpe.decode([id]) }));
  }, [text]);
  return <>{pieces.map((t, i) => <span key={i} title={`token ${t.id}`} style={{ background: tokenColor(t.id, 60, 0.26), boxShadow: `inset 0 -1.5px 0 ${tokenColor(t.id, 66, 0.9)}` }}>{t.text}</span>)}</>;
};

export const VaultPanel: React.FC<VaultPanelProps> = ({
  isOpen,
  onClose,
  vaultState,
  onToggleStatus,
  onRemoveEntry,
  onKeepAll,
  onDiscardAll,
  onRevealTags,
  onFillDebug,
  onImportJson,
  worldVersionNotice,
  isDev = Boolean(typeof import.meta !== 'undefined' && (import.meta as any).env && (import.meta as any).env.DEV)
}) => {
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'keep' | 'discard'>('all');
  const [chosen, setChosen] = useState<string | undefined>();
  const [asTokens, setAsTokens] = useState(false);
  const [regionFilter, setRegionFilter] = useState<string>('all');
  const [importError, setImportError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const { entries, stats } = vaultState;

  // Filter and sort entries
  const filteredEntries = useMemo(() => {
    return entries.filter(e => {
      if (statusFilter !== 'all' && e.status !== statusFilter) return false;
      if (regionFilter !== 'all' && e.regionId !== regionFilter) return false;
      if (searchTerm) {
        const query = searchTerm.toLowerCase();
        const matchesId = e.shardId.toLowerCase().includes(query);
        const matchesText = e.text.toLowerCase().includes(query);
        const matchesTag = e.isRevealed && e.tag ? e.tag.toLowerCase().includes(query) : false;
        if (!matchesId && !matchesText && !matchesTag) return false;
      }
      return true;
    });
  }, [entries, statusFilter, regionFilter, searchTerm]);

  // Export JSON handler
  const handleExportJson = () => {
    const payload = {
      version: 1,
      worldVersion: WORLD_CORPUS_VERSION,
      exportedAt: new Date().toISOString(),
      fingerprint: stats.fingerprint,
      stats,
      entries
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `neuroarena-vault-${stats.fingerprint ? stats.fingerprint.slice(0, 8) : 'export'}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  // Import JSON handler
  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !onImportJson) return;
    e.target.value = '';
    setImportError(null);
    try {
      await onImportJson(await file.text());
    } catch (error) {
      setImportError(error instanceof Error ? error.message : 'Failed to import vault JSON.');
    }
  };

  const page = filteredEntries.find((e) => e.shardId === chosen) ?? filteredEntries[0];
  const capacity = stats.maxCapacity || 150;
  const full = stats.count / capacity;
  const mix = Object.entries(stats.sourceMix).sort((a, b) => b[1] - a[1]);

  return (
    <ModalFrame isOpen={isOpen} onClose={onClose} panel="vault" label="The Vault" className="na-vault-modal">
      <header className="na-panel-head">
        <div>
          <h2>The Vault</h2>
          <p>Whatever you keep here is what your next model learns.</p>
        </div>
        <span className="na-push" />
        {isDev && onFillDebug && <Button size="sm" variant="ghost" onClick={() => onFillDebug(25)} title="Development only">Fill 25</Button>}
        {isDev && onRevealTags && <Button size="sm" variant="ghost" onClick={onRevealTags} title="Development only">Reveal tags</Button>}
        <Button size="sm" variant="ghost" onClick={handleExportJson} title="Save every page as a file">Export</Button>
        {onImportJson && (
          <>
            <input type="file" ref={fileInputRef} accept=".json" hidden onChange={handleFileChange} />
            <Button size="sm" variant="ghost" onClick={() => fileInputRef.current?.click()} title="Load pages from a file">Import</Button>
          </>
        )}
        <CloseButton onClick={onClose} label="Close Vault" />
      </header>

      {(importError || worldVersionNotice) && <p role="alert" className="na-vault-alert"><span aria-hidden="true">▲</span> {importError || worldVersionNotice}</p>}

      <section className="na-vault-summary" aria-label="Your pages in numbers">
        <div className="na-vault-capacity">
          <div><b>{stats.count}</b> <span>of {capacity.toLocaleString('en-US')} pages</span>{full > 0.9 && <span aria-hidden="true"> ▲</span>}</div>
          <i data-full={full > 0.9}><em style={{ transform: `scaleX(${Math.min(1, full)})` }} /></i>
          <small title={stats.nextTierUnlock}>{stats.nextTierUnlock ? `${stats.tierTitle}. ${stats.nextTierUnlock}` : stats.tierTitle}</small>
        </div>
        <dl>
          <div><dt>Tokens to learn from</dt><dd data-tone="token">{stats.tokens.toLocaleString('en-US')}</dd></div>
          <div title="How much of the text is not repeated somewhere else in your Vault"><dt>Unrepeated text</dt><dd data-tone={stats.keptCount > 0 && stats.uniqueRatio < 0.6 ? 'bad' : undefined}>{stats.keptCount > 0 && stats.uniqueRatio < 0.6 && <span aria-hidden="true">✖ </span>}{(stats.uniqueRatio * 100).toFixed(0)}%</dd></div>
          <div title="Two Vaults with the same pages have the same fingerprint"><dt>Fingerprint</dt><dd>{stats.fingerprint ? stats.fingerprint.slice(0, 8) : 'none'}</dd></div>
        </dl>
        {mix.length > 0 && (
          <div className="na-vault-mix">
            <div>{mix.map(([id, part]) => <i key={id} style={{ flexGrow: part, background: regionOf(id)[1] }} title={`${regionOf(id)[0]}: ${(part * 100).toFixed(0)}%`} />)}</div>
            <p>{mix.map(([id, part]) => <span key={id}><i style={{ background: regionOf(id)[1] }} />{regionOf(id)[0]} {(part * 100).toFixed(0)}%</span>)}</p>
          </div>
        )}
      </section>

      <div className="na-vault-tools">
        <Segments
          label="Which pages" value={statusFilter} onPick={setStatusFilter}
          options={[['all', <>All<small>{stats.count}</small></>], ['keep', <>Kept<small>{stats.keptCount}</small></>], ['discard', <>Discarded<small>{stats.discardedCount}</small></>]]}
        />
        <input className="na-lab-input" type="search" placeholder="Search the text" aria-label="Search the text" value={searchTerm} onChange={(e) => setSearchTerm(e.target.value)} />
        <select className="na-lab-input" aria-label="Region" value={regionFilter} onChange={(e) => setRegionFilter(e.target.value)}>
          <option value="all">All regions</option>
          {Object.entries(REGIONS).map(([id, [name]]) => <option key={id} value={id}>{name}</option>)}
        </select>
        <span className="na-push" />
        {onKeepAll && <Button size="sm" variant="ghost" onClick={onKeepAll}>Keep all</Button>}
        {onDiscardAll && <Button size="sm" variant="ghost" onClick={onDiscardAll}>Discard all</Button>}
      </div>

      {page ? (
        <div className="na-vault-body">
          <Slots pages={filteredEntries} chosen={page.shardId} onChoose={setChosen} onToggle={onToggleStatus} />
          <article className="na-vault-reader" aria-label={`Page ${page.shardId}`}>
            <header>
              <div><b>{page.shardId}</b><span style={{ color: regionOf(page.regionId)[1] }}>{regionOf(page.regionId)[0]}{page.isRevealed && page.tag ? `, ${page.tag}` : ''}</span></div>
              <button className="na-chip" aria-pressed={asTokens} onClick={() => setAsTokens(!asTokens)}>As tokens</button>
              {onRemoveEntry && <button className="na-chip" onClick={() => onRemoveEntry(page.shardId)} aria-label={`Remove ${page.shardId}`} title="Drop this page for good">Remove</button>}
            </header>
            <div key={page.shardId} tabIndex={0}>{asTokens ? <AsTokens text={page.text} /> : page.text}</div>
          </article>
        </div>
      ) : (
        <div className="na-vault-empty"><EmptyState
          title={entries.length === 0 ? 'Your Vault is empty' : 'No pages match this search'}
          detail={entries.length === 0 ? 'Walk up to a glowing page and hold E to harvest it.' : 'Change the search or choose another filter.'}
          action={entries.length === 0 ? <Button onClick={onClose}>Back to the world</Button> : undefined}
        /></div>
      )}
    </ModalFrame>
  );
};
