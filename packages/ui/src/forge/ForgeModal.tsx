/**
 * The Tokenizer Forge: melt your pages into pieces. A bigger vocabulary means fewer pieces per page
 * (less stamina for every strike in the mines) but a heavier pack (slower running). Upgrading the
 * BPE Anvil with ingots from the mines allows bigger vocabularies.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ByteBPE } from '@na/ml-core';
import { FORGE_CHARS, MIN_FORGE_CHARS, Sample, compare, forgeTokenizer, longestPieces } from './forgeCore.js';

export interface ForgeModalProps {
  isOpen: boolean;
  onClose: () => void;
  standard: ByteBPE | null;
  /** The player's kept pages. */
  pages: string[];
  /** One stretch of each kind of text in the world. */
  samples: Sample[];
  ingots: number;
  anvilLevel: number;
  limits: readonly number[];
  costs: readonly number[];
  sizes: readonly number[];
  /** The tokenizer in use for training, if the player forged one. */
  active: { json: string; vocabSize: number } | null;
  /** Stamina per strike for a given pieces-per-character figure. */
  strikeCost: (piecesPerChar: number) => number;
  /** Running speed as a fraction of normal, for a vocabulary size. */
  packSpeed: (vocabSize: number) => number;
  onUpgrade: () => void;
  /** A tokenizer was forged, used or not. */
  onForged?: () => void;
  onUse: (forged: { json: string; vocabSize: number; pages: number } | null) => void;
}

const SHOW = 'To be, or not to be: that is the question.';
const shown = (t: string): string => t.replace(/\n/g, '↵').replace(/ /g, '·');

const Pieces: React.FC<{ bpe: ByteBPE; text: string }> = ({ bpe, text }) => (
  <div className="na-lab-tokens na-forge-pieces">
    {Array.from(bpe.encode(text)).map((id, i) => <span key={i} data-hue={i % 4} style={{ animationDelay: `${i * 25}ms` }}>{shown(bpe.decode([id]))}</span>)}
  </div>
);

export const ForgeModal: React.FC<ForgeModalProps> = (p) => {
  const limit = p.limits[p.anvilLevel];
  const [size, setSize] = useState(() => Math.min(limit, p.active?.vocabSize ?? 512));
  const [forged, setForged] = useState<ByteBPE | null>(null);
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const active = useMemo(() => {
    try { return p.active ? ByteBPE.fromJSON(p.active.json) : null; } catch { return null; }
  }, [p.active?.json]);
  useEffect(() => { if (!p.isOpen) { setForged(null); setProblem(''); } }, [p.isOpen]);
  useEffect(() => { setSize((s) => Math.min(s, limit)); }, [limit]);
  // Like every dialog: focus moves in when it opens, back where it was when it closes, and Escape closes it.
  const closeButton = useRef<HTMLButtonElement>(null);
  const onClose = useRef(p.onClose);
  onClose.current = p.onClose;
  useEffect(() => {
    if (!p.isOpen) return;
    const before = document.activeElement as HTMLElement | null;
    closeButton.current?.focus();
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') onClose.current();
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      before?.focus?.();
    };
  }, [p.isOpen]);
  const shownBpe = forged ?? active;
  // Encoding every sample and reading the whole vocabulary is only redone when the tokenizer changes.
  const measures = useMemo(() => (p.standard && shownBpe ? compare(p.standard, shownBpe, p.samples) : []), [p.standard, shownBpe, p.samples]);
  const longest = useMemo(() => (shownBpe ? longestPieces(shownBpe, 8) : []), [shownBpe]);
  if (!p.isOpen) return null;

  const chars = p.pages.reduce((n, t) => n + t.length, 0);
  const usingThis = Boolean(forged && p.active && forged.toJSON() === p.active.json) || (!forged && Boolean(p.active));
  const nextCost = p.costs[p.anvilLevel];

  const forge = (): void => {
    setBusy(true);
    setProblem('');
    // Yield first so the button shows that work is under way.
    setTimeout(() => {
      try {
        setForged(forgeTokenizer(p.pages, size));
        p.onForged?.();
      } catch (err) {
        setProblem(err instanceof Error ? err.message : String(err));
      }
      setBusy(false);
    }, 30);
  };

  return (
    <div className="na-modal-backdrop" onClick={(e) => e.target === e.currentTarget && p.onClose()}>
      <div className="na-modal na-forge" role="dialog" aria-modal="true" aria-label="The Tokenizer Forge">
        <main className="na-lab-body">
          <header>
            <h3>The Tokenizer Forge</h3>
            <button ref={closeButton} className="na-button na-button--ghost na-button--sm" onClick={p.onClose}>Close</button>
          </header>
          <p>
            A model reads pieces, not letters. The Forge melts your pages and joins the pairs of characters that appear together most often into new pieces,
            again and again, until it has as many pieces as you ask for. This is byte-pair encoding, the method most language models use.
          </p>

          <section className="na-forge-anvil">
            <div>
              <h4>BPE Anvil, level {p.anvilLevel + 1}</h4>
              <span>Holds up to {limit.toLocaleString('en-US')} pieces. You have {p.ingots} ingot{p.ingots === 1 ? '' : 's'}; every crystal you break in the mines gives one.</span>
            </div>
            {nextCost !== undefined
              ? <button className="na-button na-button--secondary na-button--md" disabled={p.ingots < nextCost} onClick={p.onUpgrade}>Upgrade to {p.limits[p.anvilLevel + 1].toLocaleString('en-US')} pieces ({nextCost} ingots)</button>
              : <span className="na-lab-note">The Anvil is at its strongest.</span>}
          </section>

          <div className="na-lab-row">
            <span>Pieces</span>
            {p.sizes.map((s) => <button key={s} className="na-chip" aria-pressed={size === s} disabled={s > limit} title={s > limit ? 'Upgrade the Anvil first' : undefined} onClick={() => setSize(s)}>{s.toLocaleString('en-US')}</button>)}
          </div>
          <div className="na-lab-row">
            <button className="na-button na-button--primary na-button--md" disabled={busy || chars < MIN_FORGE_CHARS} onClick={forge}>{busy ? 'Melting…' : `Forge from your ${p.pages.length} pages`}</button>
            <span>{chars < MIN_FORGE_CHARS ? `Collect more pages first: ${chars.toLocaleString('en-US')} of ${MIN_FORGE_CHARS.toLocaleString('en-US')} characters.` : chars > FORGE_CHARS ? `${chars.toLocaleString('en-US')} characters. The Forge melts ${FORGE_CHARS.toLocaleString('en-US')} of them, taken evenly from every page.` : `${chars.toLocaleString('en-US')} characters to melt.`}</span>
          </div>
          {problem && <p role="alert" className="na-duel-warn">{problem}</p>}

          {shownBpe && p.standard && (
            <>
              <h4>{forged ? `Your new tokenizer, ${forged.vocabSize.toLocaleString('en-US')} pieces` : `The tokenizer you are using, ${shownBpe.vocabSize.toLocaleString('en-US')} pieces`}</h4>
              <div className="na-forge-compare">
                <section><span>Standard ({p.standard.vocabSize.toLocaleString('en-US')})</span><Pieces bpe={p.standard} text={SHOW} /></section>
                <section><span>Yours ({shownBpe.vocabSize.toLocaleString('en-US')})</span><Pieces bpe={shownBpe} text={SHOW} /></section>
              </div>
              <table className="na-forge-table">
                <thead><tr><th>Text</th><th>Pieces per 100 letters</th><th>Stamina per strike</th></tr></thead>
                <tbody>
                  {measures.map((m) => (
                    <tr key={m.label}>
                      <td>{m.label}</td>
                      <td><b>{(m.forged * 100).toFixed(0)}</b> <small>standard {(m.standard * 100).toFixed(0)}</small></td>
                      <td><b>{p.strikeCost(m.forged)}</b> <small>standard {p.strikeCost(m.standard)}</small></td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="na-lab-note">
                Pack weight: running at {Math.round(p.packSpeed(shownBpe.vocabSize) * 100)}% of full speed (standard {Math.round(p.packSpeed(p.standard.vocabSize) * 100)}%).
                Its longest pieces: {longest.map((t) => `“${shown(t)}”`).join(', ')}.
              </p>
              <p className="na-lab-takeaway" role="status">
                More pieces make every page shorter, so a model sees more text in the same context and each strike costs less stamina. But each piece needs its own row of
                weights, so the pack gets heavier. A tokenizer forged from the kind of text you will train on cuts it best.
              </p>
              <div className="na-lab-row">
                {forged && !usingThis && <button className="na-button na-button--primary na-button--md" onClick={() => p.onUse({ json: forged.toJSON(), vocabSize: forged.vocabSize, pages: p.pages.length })}>Use it for mining and training</button>}
                {usingThis && <span className="na-lab-note">This is the tokenizer you are using.</span>}
                {p.active && <button className="na-button na-button--secondary na-button--md" onClick={() => { setForged(null); p.onUse(null); }}>Go back to the standard tokenizer</button>}
              </div>
              {(forged || p.active) && <p className="na-lab-note">Models trained with your own tokenizer can speak at the Oracle, but cannot request a Verdict: the sealed test is written in the standard one.</p>}
            </>
          )}
        </main>
      </div>
    </div>
  );
};
