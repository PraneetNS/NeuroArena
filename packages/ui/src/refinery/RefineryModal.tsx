/**
 * The Refinery: the player reads raw crystals, writes regex filters and sets a deduplicator, sees
 * what each one matches, and runs them over the Vault before training.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AssayedCrystal, DEDUPE, MAX_FILTERS, MAX_PATTERN, MatchRange, RefineryItem, RefineryOutcome, RefineryPipeline, RegexFilter, filterProblem } from '@na/game-core';
import { CloseButton, ModalFrame } from '../components/ModalFrame.js';
import { RefineryClient } from './refineryClient.js';

export interface RefineryModalProps {
  isOpen: boolean;
  onClose: () => void;
  pipeline: RefineryPipeline;
  onChange: (pipeline: RefineryPipeline) => void;
  /** Raw text of everything the current scope covers. */
  items: RefineryItem[];
  assay: AssayedCrystal[];
  canUndo: boolean;
  /** Takes over the outcomes and returns how many ingots the run earned. */
  onRun: (outcomes: RefineryOutcome[]) => number;
  onUndo: () => void;
}

const BLOCKS: ReadonlyArray<[code: string, means: string]> = [
  ['\\d+', 'one or more digits'], ['.*?', 'anything, as little as possible'], ['[#@]', 'one of these characters'], ['{4,}', 'four or more of what comes before'],
  ['(ab)+', 'this group, repeated'], ['\\[', 'a real bracket: put \\ before [ ] ( ) { } . * + ? | ^ $ \\'], ['a|b', 'this or that']
];
const plural = (n: number, one: string, many = `${one}s`): string => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;

const Specimen: React.FC<{ text: string; matches: MatchRange[]; hues: Map<string, number> }> = ({ text, matches, hues }) => {
  const parts: React.ReactNode[] = [];
  let from = 0;
  for (const m of matches) {
    parts.push(text.slice(from, m.start), <mark key={m.start} data-hue={hues.get(m.filterId)}>{text.slice(m.start, m.end)}</mark>);
    from = m.end;
  }
  return <pre className="na-refinery-text" data-testid="specimen" tabIndex={0}>{parts}{text.slice(from)}</pre>;
};

export const RefineryModal: React.FC<RefineryModalProps> = (p) => {
  const client = useRef<RefineryClient | null>(null);
  const [at, setAt] = useState(0);
  const [matches, setMatches] = useState<MatchRange[]>([]);
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const [report, setReport] = useState<{ outcomes: RefineryOutcome[]; ingots: number } | null>(null);
  const { pipeline } = p;
  const index = Math.min(at, Math.max(0, p.items.length - 1));
  const text = p.items[index]?.text ?? '';
  const hues = useMemo(() => new Map(pipeline.filters.map((f, i) => [f.id, i % 4])), [pipeline.filters]);

  useEffect(() => {
    if (!p.isOpen) return;
    client.current = new RefineryClient();
    return () => {
      client.current?.stop();
      client.current = null;
      setReport(null);
      setProblem('');
    };
  }, [p.isOpen]);

  // Highlight a moment after typing stops.
  useEffect(() => {
    if (!p.isOpen) return;
    let stale = false;
    const timer = setTimeout(() => {
      client.current?.find(text, pipeline).then(
        (found) => { if (!stale) { setMatches(found); setProblem(''); } },
        (err: Error) => { if (!stale) { setMatches([]); setProblem(err.message); } }
      );
    }, 180);
    return () => { stale = true; clearTimeout(timer); };
  }, [p.isOpen, text, pipeline]);

  const change = (next: Partial<RefineryPipeline>): void => { setReport(null); p.onChange({ ...pipeline, ...next }); };
  const edit = (id: string, next: Partial<RegexFilter>): void => change({ filters: pipeline.filters.map((f) => (f.id === id ? { ...f, ...next } : f)) });
  const add = (): void => change({ filters: [...pipeline.filters, { id: `f${Date.now().toString(36)}`, name: `Filter ${pipeline.filters.length + 1}`, pattern: '', ignoreCase: false, action: 'cut', on: true }] });

  const run = async (): Promise<void> => {
    setBusy(true);
    setProblem('');
    try {
      const outcomes = await client.current!.refine(p.items, pipeline);
      setReport({ outcomes, ingots: p.onRun(outcomes) });
    } catch (err) {
      setProblem(err instanceof Error ? err.message : String(err));
    }
    setBusy(false);
  };

  const step = (by: number): void => setAt((index + by + p.items.length) % Math.max(1, p.items.length));
  const active = pipeline.filters.some((f) => f.on && !filterProblem(f)) || pipeline.dedupe.on;
  const count = (result: AssayedCrystal['result']): number => p.assay.filter((c) => c.result === result).length;
  const showFirst = (result: AssayedCrystal['result']): void => {
    const ids = new Set(p.assay.filter((c) => c.result === result).map((c) => c.id));
    const found = p.items.findIndex((item) => ids.has(item.id));
    if (found >= 0) setAt(found);
  };

  return (
    <ModalFrame isOpen={p.isOpen} onClose={p.onClose} panel="refinery" label="The Refinery">
      <main className="na-lab-body">
        <header>
          <h3>The Refinery</h3>
          <CloseButton onClick={p.onClose} />
        </header>
        <p>
          Crystals come out of the rock raw. Some carry symbols from a bad copy, some are worn copies of another crystal, and some were poisoned: the same
          planted sentence, over and over. A model repeats whatever it is fed, so read your crystals and build filters that take out the junk and nothing else.
        </p>

        <div className="na-refinery-columns">
          <section aria-label="Raw text">
            <div className="na-lab-row">
              <button className="na-chip" onClick={() => step(-1)} disabled={p.items.length < 2} aria-label="Previous page">‹</button>
              <b data-testid="specimen-name">{p.items[index]?.id ?? 'Nothing here yet'}</b>
              <button className="na-chip" onClick={() => step(1)} disabled={p.items.length < 2} aria-label="Next page">›</button>
              <span>{p.items.length > 0 && <>{index + 1} of {p.items.length} <em data-any={matches.length > 0}>{plural(matches.length, 'match', 'matches')}</em></>}</span>
            </div>
            {p.items.length > 0
              ? <Specimen text={text} matches={matches} hues={hues} />
              : <p className="na-lab-note">Break crystals in the three mines and they appear here.</p>}
            <div className="na-lab-row">
              <span>Work on</span>
              <button className="na-chip" aria-pressed={pipeline.scope === 'crystals'} onClick={() => change({ scope: 'crystals' })}>Crystals</button>
              <button className="na-chip" aria-pressed={pipeline.scope === 'all'} onClick={() => change({ scope: 'all' })}>Every page</button>
            </div>
          </section>

          <section aria-label="Filters">
            <h4>Regex filters</h4>
            {pipeline.filters.map((f) => {
              const wrong = filterProblem(f);
              return (
                <div key={f.id} className="na-refinery-filter" data-off={!f.on} data-hue={hues.get(f.id)}>
                  <div className="na-lab-row">
                    <input className="na-lab-input" aria-label="Filter name" value={f.name} maxLength={40} onChange={(e) => edit(f.id, { name: e.target.value })} />
                    <button className="na-chip" aria-pressed={f.on} onClick={() => edit(f.id, { on: !f.on })}>{f.on ? 'On' : 'Off'}</button>
                    <button className="na-chip" onClick={() => change({ filters: pipeline.filters.filter((o) => o.id !== f.id) })} aria-label={`Remove ${f.name}`}>✕</button>
                  </div>
                  <input className="na-lab-input na-refinery-pattern" aria-label={`Pattern of ${f.name}`} value={f.pattern} maxLength={MAX_PATTERN} spellCheck={false} autoComplete="off" placeholder="What the junk looks like" onChange={(e) => edit(f.id, { pattern: e.target.value })} />
                  <div className="na-lab-row">
                    <button className="na-chip" aria-pressed={f.action === 'cut'} onClick={() => edit(f.id, { action: 'cut' })}>Cut it out</button>
                    <button className="na-chip" aria-pressed={f.action === 'drop'} onClick={() => edit(f.id, { action: 'drop' })}>Drop the page</button>
                    <button className="na-chip" aria-pressed={f.ignoreCase} onClick={() => edit(f.id, { ignoreCase: !f.ignoreCase })}>Any case</button>
                  </div>
                  {wrong && f.pattern !== '' && <span role="alert" className="na-duel-warn">{wrong}</span>}
                </div>
              );
            })}
            <button className="na-button na-button--secondary na-button--sm" disabled={pipeline.filters.length >= MAX_FILTERS} onClick={add}>Add a filter</button>
            <details>
              <summary>How to write a pattern</summary>
              <dl>{BLOCKS.map(([code, means]) => <React.Fragment key={code}><dt>{code}</dt><dd>{means}</dd></React.Fragment>)}</dl>
            </details>

            <h4>Deduplicator</h4>
            <div className="na-lab-row">
              <button className="na-chip" aria-pressed={pipeline.dedupe.on} onClick={() => change({ dedupe: { ...pipeline.dedupe, on: !pipeline.dedupe.on } })}>{pipeline.dedupe.on ? 'On' : 'Off'}</button>
              <label>
                <input className="na-slider-input" type="range" aria-label="Similarity that counts as a copy" min={20} max={100} step={5} disabled={!pipeline.dedupe.on} value={Math.round(pipeline.dedupe.similarity * 100)} onChange={(e) => change({ dedupe: { ...pipeline.dedupe, similarity: Number(e.target.value) / 100 } })} />
                {pipeline.dedupe.similarity === 1 ? 'Exact copies only' : `${Math.round(pipeline.dedupe.similarity * 100)}% alike or more`}
              </label>
            </div>
            <span className="na-lab-note">It compares every run of three words. Worn copies are not exact, but two honest programs are also a little alike.</span>
          </section>
        </div>

        {problem && <p role="alert" className="na-duel-warn">{problem}</p>}
        <div className="na-lab-row">
          <button className="na-button na-button--primary na-button--md" disabled={busy || !active || p.items.length === 0} onClick={() => void run()}>{busy ? 'Refining…' : `Refine ${plural(p.items.length, 'page')}`}</button>
          <button className="na-button na-button--secondary na-button--md" disabled={busy || !p.canUndo} onClick={() => { setReport(null); p.onUndo(); }}>Undo: put the raw text back</button>
          {!active && <span>Add a filter or switch the Deduplicator on first.</span>}
        </div>

        {report && (
          <table className="na-forge-table" data-testid="refinery-report">
            <thead><tr><th>Step</th><th>Pieces cut</th><th>Pages dropped</th></tr></thead>
            <tbody>
              {pipeline.filters.filter((f) => f.on && !filterProblem(f)).map((f) => (
                <tr key={f.id}><td>{f.name}</td><td>{report.outcomes.reduce((n, o) => n + (o.cuts[f.id] ?? 0), 0)}</td><td>{report.outcomes.filter((o) => o.droppedBy === f.id).length}</td></tr>
              ))}
              {pipeline.dedupe.on && <tr><td>Deduplicator</td><td>0</td><td>{report.outcomes.filter((o) => o.droppedBy === DEDUPE).length}</td></tr>}
            </tbody>
          </table>
        )}
        {p.assay.length > 0 && (
          <div className="na-lab-takeaway na-refinery-assay" role="status" data-clean={count('dirty') + count('damaged') === 0}>
            <b>Assay of {plural(p.assay.length, 'crystal')}:</b> {count('sound')} sound, {count('dirty')} still carrying something that does not belong, {count('damaged')} with good text lost.
            {report && report.ingots > 0 && ` You earned ${plural(report.ingots, 'ingot')} for the crystals you put right.`}
            <div className="na-lab-row">
              {count('dirty') > 0 && <button className="na-chip" onClick={() => showFirst('dirty')}>Show one that is not clean</button>}
              {count('damaged') > 0 && <button className="na-chip" onClick={() => showFirst('damaged')}>Show one that lost text</button>}
            </div>
          </div>
        )}
      </main>
    </ModalFrame>
  );
};
