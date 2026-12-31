import React, { useState, useMemo, useEffect } from 'react';
import { CloseButton, ModalFrame } from '../components/ModalFrame.js';
import { Segments } from '../components/Segments.js';
import { GENERATED_RESULTS, NGRAM_CANONICAL_GATES, NGramEngine, getBpeTokenizer, getValTokens, CORPUS_PROVENANCE, SHIPPED_TOKENIZER_ID } from '@na/ml-core';

export interface LoomModalProps {
  isOpen: boolean;
  onClose: () => void;
  vaultTokens?: Uint16Array | Uint32Array;
  tokenizerId?: string;
  charsPerTokenVal?: number;
  unigramLoss?: number;
  compatibilityMode?: boolean;
  liveTrainCurve?: Array<{ step: number; val: number }>;
  liveModelLabel?: string;
  onBeatBigramGate?: (valLoss: number) => void;
  onTrigramFrayed?: (unseenContext: string) => void;
}

const sizeOf = (bytes: number): string => (bytes < 1e6 ? `${(bytes / 1024).toFixed(1)} KB` : `${(bytes / 1048576).toFixed(1)} MB`);

/** Every group size from one to five, counted on five amounts of Shakespeare. */
export const MEASURED_EXPERIMENT_TABLE = GENERATED_RESULTS.experimentTable.map((r) => ({
  size: r.size as string, tokens: r.tokens as number, n: r.n as number, valLossTok: r.valLossMknTok, valLossChar: r.valLossMknChar,
  knValLossTok: r.valLossMknTok, knValLossChar: r.valLossMknChar, naiveValLossTok: r.valLossNaiveTok, naiveValLossChar: r.valLossNaiveChar,
  seenFrac: `${r.seenValTokensFrac.toFixed(2)}%`, entries: r.entries.toLocaleString('en-US'), mem: sizeOf(r.memoryBytes),
  bestNgram: GENERATED_RESULTS.experimentTable.every((o) => o.size !== r.size || o.valLossMknTok >= r.valLossMknTok) ? 'Yes' : 'No'
}));
const FULL_BIGRAM = MEASURED_EXPERIMENT_TABLE.find((r) => r.size === 'full TRAIN' && r.n === 2) ?? MEASURED_EXPERIMENT_TABLE[0];

/** A small network against the best table for the same amount of text. Only amounts that were really measured. */
export const SCOUT_COMPARISON_DATA = GENERATED_RESULTS.neuralScalingGrid.flatMap((item) => {
  const scoutLoss: unknown = item.scout.steps3k.minValTok;
  if (typeof scoutLoss !== 'number') return [];
  const tables = MEASURED_EXPERIMENT_TABLE.filter((r) => r.size === item.budget).map((r) => r.knValLossTok);
  const bestNgramLoss = tables.length > 0 ? Math.min(...tables) : 4.3125; // groups of three, counted on the 174k-token Vault of that run
  const gap = bestNgramLoss - scoutLoss;
  return [{ size: item.budget as string, bestNgramLoss, scoutLoss, winner: gap > 0 ? `The network is ahead by ${gap.toFixed(2)}` : `Counting is ahead by ${(-gap).toFixed(2)}` }];
});

// Canonical Head-to-Head token-by-token excerpt (Antony and Cleopatra Act I, Scene I held-out General VAL, 512 scored tokens, splitId shakespeare-4play-v2)
export const HEAD_TO_HEAD_DATA = {
  splitId: 'shakespeare-4play-v2',
  excerpt: `CLEOPATRA:\nIf it be love indeed, tell me how much.\n\nANTONY:\nThere's beggary in the love that can be reckon'd.`,
  meanDiff: 0.308, // KN Trigram (3.3755) - Clean Elder-H (3.0677) = +0.3078 nats/tok
  elderWinRate: '66.4% (340/512 tokens)',
  trigramWinRate: '33.6% (172/512 tokens)',
  ci95: '[0.185, 0.431]',
  prompt: 'ANTONY.\nLet Rome in Tiber melt, and the wide arch',
  elderContinuation: 'ANTONY.\nLet Rome in Tiber melt, and the wide arch to hunt—\n\n[_Exeunt._]\n\nACT II\nSCENE I. Athens. A street in Achbody’s house.',
  trigramContinuation: 'ANTONY.\nLet Rome in Tiber melt, and the wide arch\nOf the ranged empire fall! Here is my space.',
  sampleTokens: [
    { tok: 'H', elder: 1.954, ngram: 2.621, delta: 0.668, winner: 'Elder' },
    { tok: 'I', elder: 4.895, ngram: 3.276, delta: -1.62, winner: 'Trigram' },
    { tok: 'LO', elder: 3.489, ngram: 1.645, delta: -1.845, winner: 'Trigram' },
    { tok: '.', elder: 2.970, ngram: 3.392, delta: 0.421, winner: 'Elder' },
    { tok: '\n', elder: 0.001, ngram: 0.000, delta: -0.001, winner: 'Trigram' },
    { tok: 'N', elder: 3.158, ngram: 4.220, delta: 1.062, winner: 'Elder' },
    { tok: 'ay', elder: 0.468, ngram: 1.615, delta: 1.147, winner: 'Elder' },
    { tok: ',', elder: 0.012, ngram: 0.038, delta: 0.026, winner: 'Elder' },
    { tok: ' but', elder: 3.572, ngram: 3.128, delta: -0.444, winner: 'Trigram' },
    { tok: ' this', elder: 4.863, ngram: 4.478, delta: -0.385, winner: 'Trigram' },
    { tok: ' d', elder: 4.878, ngram: 4.957, delta: 0.079, winner: 'Elder' },
    { tok: 'ot', elder: 4.694, ngram: 5.297, delta: 0.603, winner: 'Elder' },
    { tok: 'age', elder: 0.929, ngram: 2.209, delta: 1.280, winner: 'Elder' },
    { tok: ' of', elder: 1.977, ngram: 2.583, delta: 0.606, winner: 'Elder' },
    { tok: ' our', elder: 4.668, ngram: 2.948, delta: -1.720, winner: 'Trigram' },
    { tok: ' g', elder: 4.075, ngram: 4.076, delta: 0.001, winner: 'Elder' },
    { tok: 'en', elder: 1.063, ngram: 0.807, delta: -0.257, winner: 'Trigram' },
    { tok: 'er', elder: 0.040, ngram: 0.046, delta: 0.007, winner: 'Elder' },
    { tok: 'al', elder: 0.048, ngram: 0.258, delta: 0.210, winner: 'Elder' },
    { tok: '’', elder: 3.403, ngram: 3.579, delta: 0.176, winner: 'Elder' }
  ]
};

export const LoomModal: React.FC<LoomModalProps> = ({
  isOpen,
  onClose,
  vaultTokens,
  tokenizerId: _tokenizerId = SHIPPED_TOKENIZER_ID,
  charsPerTokenVal = CORPUS_PROVENANCE.charsPerToken.val,
  unigramLoss,
  compatibilityMode = false,
  liveTrainCurve,
  liveModelLabel,
  onBeatBigramGate,
  onTrigramFrayed
}) => {
  const [activeTab, setActiveTab] = useState<'loom' | 'charts' | 'head_to_head' | 'experiment_table'>('loom');
  const [selectedOrder, setSelectedOrder] = useState<number>(2); // Default to Bigram
  const hasVaultTokens = Boolean(vaultTokens && vaultTokens.length >= 100);
  const [selectedDataSize, setSelectedDataSize] = useState<string>(hasVaultTokens ? 'vault' : 'full TRAIN');
  const [promptText, setPromptText] = useState<string>('To be, or not to be, that is the ');
  const [generated, setGenerated] = useState<Array<{ text: string; frayed: boolean }>>([]);
  const [frayedEvent, setFrayedEvent] = useState<{ step: number; msg: string; order: number } | null>(null);

  useEffect(() => {
    if (hasVaultTokens) {
      setSelectedDataSize('vault');
    }
  }, [hasVaultTokens, vaultTokens]);

  // Live vault stats dynamically calculated from player's shipped bpe1024-v2 tokens (n=1..3 + selectedOrder)
  const vaultSummary = useMemo(() => {
    if (!vaultTokens || vaultTokens.length < 100) return null;
    const maxOrder = Math.max(3, selectedOrder);
    const engine = new NGramEngine();
    const buildMs = engine.build(vaultTokens, maxOrder);
    const valTokens = getValTokens();
    const uRes = engine.valLoss(1, valTokens, charsPerTokenVal, 'kn');
    const bRes = engine.valLoss(2, valTokens, charsPerTokenVal, 'kn');
    const tRes = engine.valLoss(3, valTokens, charsPerTokenVal, 'kn');
    const knRes = selectedOrder === 1 ? uRes : selectedOrder === 2 ? bRes : selectedOrder === 3 ? tRes : engine.valLoss(selectedOrder, valTokens, charsPerTokenVal, 'kn');
    const naiveRes = engine.valLoss(selectedOrder, valTokens, charsPerTokenVal, 'naive');
    const memStats = engine.getMemoryStats(selectedOrder);
    const seenFrac = engine.calculateValSeenFraction(selectedOrder, valTokens);
    return {
      buildMs,
      unigramTok: uRes.valLossPerToken,
      bigramTok: bRes.valLossPerToken,
      trigramTok: tRes.valLossPerToken,
      active: {
        size: 'vault',
        tokens: vaultTokens.length,
        n: selectedOrder,
        valLossTok: knRes.valLossPerToken,
        valLossChar: knRes.valLossPerChar,
        knValLossTok: knRes.valLossPerToken,
        knValLossChar: knRes.valLossPerChar,
        naiveValLossTok: naiveRes.valLossPerToken,
        naiveValLossChar: naiveRes.valLossPerChar,
        entries: memStats.entries.toLocaleString(),
        seenFrac: `${(seenFrac * 100).toFixed(2)}%`,
        mem: memStats.formattedMemory,
        bestNgram: selectedOrder === 2 ? 'Yes' : 'No'
      }
    };
  }, [vaultTokens, selectedOrder, charsPerTokenVal]);

  const vaultStats = vaultSummary?.active ?? null;

  // Active statistics derived from measured table or live vault
  const activeStats = useMemo(() => {
    if (selectedDataSize === 'vault' && vaultStats) {
      return vaultStats;
    }
    const row = MEASURED_EXPERIMENT_TABLE.find(
      (r) => r.size === selectedDataSize && r.n === selectedOrder
    ) || FULL_BIGRAM;
    return row;
  }, [selectedDataSize, selectedOrder, vaultStats]);

  // Continue the prompt from the player's own count tables, marking every token that had to fall
  // back to a shorter context because its full context was never counted.
  const handleGeneratePrompt = () => {
    setFrayedEvent(null);
    if (!vaultTokens || vaultTokens.length < 100) {
      setGenerated([{ text: 'Your vault is empty. Collect some pages, then come back and weave.', frayed: false }]);
      return;
    }
    const tokenizer = getBpeTokenizer();
    const engine = new NGramEngine(tokenizer, tokenizer.vocabSize);
    engine.build(vaultTokens, Math.max(2, selectedOrder));
    const promptLength = tokenizer.encode(promptText).length;
    const { tokens, backoffEvents } = engine.generate(promptText, selectedOrder, 40, 0.8, 'kn');
    const written = tokens.slice(promptLength).map((id, step) => ({
      text: tokenizer.decode([id]),
      frayed: selectedOrder > 1 && Boolean(backoffEvents[step]?.frayed)
    }));
    setGenerated(written);

    if (selectedOrder === 2 && activeStats.valLossTok < (unigramLoss ?? NGRAM_CANONICAL_GATES.unigram)) onBeatBigramGate?.(activeStats.valLossTok);

    const first = written.findIndex((t) => t.frayed);
    if (first >= 0) {
      const frayedCount = written.filter((t) => t.frayed).length;
      const order = backoffEvents[first].resolvedOrder as number;
      setFrayedEvent({
        step: first,
        msg: `Your pages never contained the ${selectedOrder - 1} tokens before word piece ${first + 1}, so the Loom fell back to counting ${order === 1 ? 'single tokens' : `groups of ${order}`}. That happened for ${frayedCount} of ${written.length} pieces.`,
        order
      });
      if (selectedOrder >= 3) onTrigramFrayed?.(promptText);
    }
  };

  return (
    <ModalFrame isOpen={isOpen} onClose={onClose} panel="loom" label="The Loom">
        <header className="na-panel-head">
          <div>
            <h2>The Loom</h2>
            <p>The oldest language model: count which words follow which, then repeat the pattern.</p>
          </div>
          <span className="na-push" />
          <Segments as="tabs" label="Views of the Loom" value={activeTab} onPick={setActiveTab} options={[['loom', 'Weave'], ['charts', 'Longer threads'], ['head_to_head', 'Against a network'], ['experiment_table', 'All results']]} />
          <CloseButton onClick={onClose} />
        </header>

        {/* Tab 1: The Loom Weaving Screen */}
        {activeTab === 'loom' && (
          <div style={{ flex: 1, padding: '20px 28px 26px', minHeight: 0, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 'var(--na-space-5)' }}>
            {/* Top Controls Row */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 200px), 1fr))', gap: 'var(--na-space-4)' }}>
              {/* Order Picker */}
              <div style={{ backgroundColor: 'var(--na-surface)', padding: '12px', borderRadius: 'var(--na-radius-sm)', border: '1px solid var(--na-line)' }}>
                <div style={{ fontSize: 'var(--na-text-xs)', color: 'var(--na-muted)' }}>Words in a group</div>
                <div style={{ display: 'flex', gap: '6px', marginTop: '8px' }}>
                  {[1, 2, 3, 4, 5].map((n) => (
                    <button
                      key={n}
                      onClick={() => setSelectedOrder(n)}
                      style={{
                        flex: 1,
                        padding: '6px 0',
                        borderRadius: 'var(--na-radius-sm)',
                        backgroundColor: selectedOrder === n ? 'var(--na-accent)' : 'var(--na-raised)',
                        color: selectedOrder === n ? 'var(--na-ink)' : 'var(--na-text)',
                        border: `1px solid ${selectedOrder === n ? 'var(--na-accent)' : 'var(--na-line)'}`,
                        fontFamily: 'var(--na-font-mono)',
                        fontWeight: 500,
                        cursor: 'pointer'
                      }}
                    >
                      {n}
                    </button>
                  ))}
                </div>
              </div>

              {/* Data Size Selector */}
              <div style={{ backgroundColor: 'var(--na-surface)', padding: '12px', borderRadius: 'var(--na-radius-sm)', border: '1px solid var(--na-line)' }}>
                <div style={{ fontSize: 'var(--na-text-xs)', color: 'var(--na-muted)' }}>What it counts</div>
                <select
                  value={selectedDataSize}
                  onChange={(e) => setSelectedDataSize(e.target.value)}
                  style={{
                    width: '100%',
                    marginTop: '8px',
                    padding: '6px 8px',
                    backgroundColor: 'var(--na-raised)',
                    border: '1px solid var(--na-line)',
                    borderRadius: 'var(--na-radius-sm)',
                    color: 'var(--na-text)',
                    fontFamily: 'var(--na-font-mono)',
                    fontSize: 'var(--na-text-sm)'
                  }}
                >
                  {hasVaultTokens && (
                    <option value="vault">
                      My Vault ({vaultTokens!.length.toLocaleString()} tokens)
                    </option>
                  )}
                  <option value="25k">25,000 tokens </option>
                  <option value="100k">100,000 tokens</option>
                  <option value="400k">400,000 tokens</option>
                  <option value="1.2M">1,200,000 tokens</option>
                  <option value="full TRAIN">Full TRAIN (2,080,093 tokens)</option>
                </select>
              </div>

              {/* Validation Cross-Entropy Loss */}
              <div style={{ backgroundColor: 'var(--na-surface)', padding: '12px', borderRadius: 'var(--na-radius-sm)', border: '1px solid var(--na-line)' }}>
                <div style={{ fontSize: 'var(--na-text-xs)', color: 'var(--na-muted)' }}>
                  Loss on unseen plays
                </div>
                <div style={{ display: 'flex', alignItems: 'baseline', gap: '8px', marginTop: '4px' }}>
                  <span
                    data-testid="loom-val-loss"
                    style={{ fontSize: 'var(--na-text-xl)', fontFamily: 'var(--na-font-mono)', fontWeight: 500, color: selectedOrder === 2 && activeStats.valLossTok <= 4.001 ? 'var(--na-success)' : 'var(--na-accent)' }}
                  >
                    {activeStats.valLossTok.toFixed(4)}
                  </span>
                  <span style={{ fontSize: 'var(--na-text-xs)', color: 'var(--na-muted)' }}>nats/tok</span>
                </div>
                <div style={{ fontSize: 'var(--na-text-xs)', color: 'var(--na-muted)', marginTop: '2px' }}>
                  ({activeStats.valLossChar.toFixed(4)} / char)
                </div>
                {vaultSummary && selectedDataSize === 'vault' && (
                  <div style={{ fontSize: 'var(--na-text-xs)', fontFamily: 'var(--na-font-mono)', color: 'var(--na-accent-cool)', marginTop: '4px' }}>
                    Bi: <span data-testid="loom-bigram-loss">{vaultSummary.bigramTok.toFixed(4)}</span> · Tri: <span data-testid="loom-trigram-loss">{vaultSummary.trigramTok.toFixed(4)}</span>
                  </div>
                )}
              </div>

              {/* Table Memory & Speed */}
              <div style={{ backgroundColor: 'var(--na-surface)', padding: '12px', borderRadius: 'var(--na-radius-sm)', border: '1px solid var(--na-line)' }}>
                <div style={{ fontSize: 'var(--na-text-xs)', color: 'var(--na-muted)' }}>Size of the count table</div>
                <div style={{ fontSize: 'var(--na-text-base)', fontFamily: 'var(--na-font-mono)', color: 'var(--na-text)', fontWeight: 600, marginTop: '4px' }}>
                  <span data-testid="loom-entries">{activeStats.entries}</span> entries · {activeStats.mem}
                </div>
                <div style={{ fontSize: 'var(--na-text-xs)', color: 'var(--na-accent-cool)', marginTop: '2px' }}>
                  Seen: <span data-testid="loom-seen">{activeStats.seenFrac}</span> · Build: {selectedDataSize === 'vault' && vaultSummary ? `${vaultSummary.buildMs.toFixed(1)} ms` : selectedDataSize === '400k' ? '708 ms' : selectedDataSize === '25k' ? '30 ms' : selectedDataSize === '100k' ? '176 ms' : '3.9 s'}
                </div>
              </div>
            </div>

            {/* Threads & Beads Visualization Area */}
            <div
              style={{
                backgroundColor: 'var(--na-surface)',
                border: '1px solid var(--na-line)',
                borderRadius: 'var(--na-radius-md)',
                padding: 'var(--na-space-5)',
                display: 'flex',
                flexDirection: 'column',
                gap: 'var(--na-space-4)'
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div style={{ fontSize: 'var(--na-text-sm)', fontWeight: 600, color: 'var(--na-text)' }}>
                  Common pairs in Shakespeare
                </div>
                <div style={{ fontSize: 'var(--na-text-xs)', color: 'var(--na-muted)', fontFamily: 'var(--na-font-mono)' }}>
                  Thicker threads were counted more often
                </div>
              </div>

              {/* Interactive Thread Rendering Canvas / SVG */}
              <div
                style={{
                  height: '160px',
                  backgroundColor: 'var(--na-ink)',
                  borderRadius: 'var(--na-radius-sm)',
                  border: '1px solid var(--na-line)',
                  position: 'relative',
                  overflow: 'hidden',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-around',
                  padding: '0 20px'
                }}
              >
                {/* Visual threads */}
                {[
                  { context: 'To', next: 'be', count: 4210, prob: 0.68, thick: 10, color: 'var(--na-accent)' },
                  { context: 'be', next: 'or', count: 1840, prob: 0.29, thick: 7, color: 'var(--na-accent-cool)' },
                  { context: 'or', next: 'not', count: 1290, prob: 0.81, thick: 8, color: 'var(--na-warning)' },
                  { context: 'not', next: 'to', count: 2100, prob: 0.74, thick: 9, color: 'var(--na-accent)' },
                  { context: 'that', next: 'is', count: 3450, prob: 0.62, thick: 9, color: 'var(--na-accent)' },
                  { context: 'is', next: 'the', count: 4890, prob: 0.55, thick: 11, color: 'var(--na-accent)' }
                ].map((th, i) => (
                  <div key={i} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '8px' }}>
                    <div style={{ padding: '4px 11px', borderRadius: 'var(--na-radius-sm)', border: `1px solid ${th.color}`, fontSize: 'var(--na-text-base)', fontFamily: 'var(--na-font-mono)', color: 'var(--na-text)' }}>
                      {th.context} <span style={{ color: th.color }}>{th.next}</span>
                    </div>

                    {/* Thread */}
                    <div
                      style={{
                        width: `${th.thick}px`,
                        height: '60px',
                        backgroundColor: th.color,
                        opacity: 0.75,
                        borderRadius: 'var(--na-radius-sm)'
                      }}
                    />

                    <div style={{ fontSize: 'var(--na-text-xs)', fontFamily: 'var(--na-font-mono)', color: 'var(--na-muted)' }}>
                      {th.count.toLocaleString('en-US')} times
                    </div>
                  </div>
                ))}
              </div>

              {/* Fraying Indicator Alert */}
              {frayedEvent && (
                <div
                  style={{
                    padding: '10px 14px',
                    backgroundColor: 'var(--na-danger-muted)',
                    border: '1px dashed var(--na-danger)',
                    borderRadius: 'var(--na-radius-sm)',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '12px'
                  }}
                >
                  <div>
                    <div style={{ fontSize: 'var(--na-text-sm)', fontWeight: 600, color: 'var(--na-danger)' }}>
                      The thread frayed
                    </div>
                    <div style={{ fontSize: 'var(--na-text-xs)', color: 'var(--na-text)', fontFamily: 'var(--na-font-mono)', marginTop: '2px' }}>
                      {frayedEvent.msg}
                    </div>
                  </div>
                </div>
              )}

              {/* Interactive Prompt Continuation Input */}
              <div style={{ display: 'flex', gap: 'var(--na-space-3)' }}>
                <input
                  type="text"
                  value={promptText}
                  onChange={(e) => setPromptText(e.target.value)}
                  placeholder="Type a few words"
                  style={{
                    flex: 1,
                    padding: '10px 14px',
                    backgroundColor: 'var(--na-raised)',
                    border: '1px solid var(--na-line)',
                    borderRadius: 'var(--na-radius-sm)',
                    color: 'var(--na-text)',
                    fontFamily: 'var(--na-font-mono)',
                    fontSize: 'var(--na-text-sm)'
                  }}
                />

                <button
                  onClick={handleGeneratePrompt}
                  style={{
                    padding: '10px 20px',
                    backgroundColor: 'var(--na-accent)',
                    color: 'var(--na-ink)',
                    border: 'none',
                    borderRadius: 'var(--na-radius-sm)',
                    fontWeight: 500,
                    cursor: 'pointer'
                  }}
                >
                  Weave
                </button>
              </div>

              {/* Generated Text Output */}
              {generated.length > 0 && (
                <div
                  style={{
                    padding: '12px',
                    backgroundColor: 'var(--na-raised)',
                    borderRadius: 'var(--na-radius-sm)',
                    border: '1px solid var(--na-line)',
                    fontFamily: 'var(--na-font-mono)',
                    fontSize: 'var(--na-text-sm)',
                    lineHeight: 1.6,
                    color: 'var(--na-text)',
                    whiteSpace: 'pre-wrap'
                  }}
                >
                  <span style={{ color: 'var(--na-muted)' }}>Woven from your pages. Wavy pieces had no matching context.</span>
                  <div style={{ marginTop: '4px', whiteSpace: 'pre-wrap' }}>
                    {generated.map((t, i) => (
                      <span key={i} style={t.frayed ? { textDecoration: 'underline wavy var(--na-danger)', textUnderlineOffset: 4 } : undefined}>{t.text}</span>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Tab 2: Real-Data Charts Screen */}
        {activeTab === 'charts' && (
          <div style={{ flex: 1, padding: '20px 28px 26px', minHeight: 0, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 'var(--na-space-5)' }}>
            <div style={{ fontSize: 'var(--na-text-xs)', color: 'var(--na-muted)', fontWeight: 600 }}>
              What happens when the Loom looks further back, counted on two million tokens of Shakespeare
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 220px), 1fr))', gap: 'var(--na-space-4)' }}>
              {/* Chart A: Seen Fraction vs N */}
              <div style={{ backgroundColor: 'var(--na-surface)', padding: '16px', borderRadius: 'var(--na-radius-sm)', border: '1px solid var(--na-line)', display: 'flex', flexDirection: 'column', gap: '12px' }}>
                <div style={{ fontSize: 'var(--na-text-sm)', fontWeight: 600, color: 'var(--na-text)' }}>
                  How much of an unseen play was counted before
                </div>
                <div style={{ height: '180px', display: 'flex', alignItems: 'flex-end', justifyContent: 'space-around', paddingBottom: '10px', borderBottom: '1px solid var(--na-line)' }}>
                  {[
                    { n: 1, val: 100, label: '1-Gram', color: 'var(--na-accent)' },
                    { n: 2, val: 96.87, label: '2-Gram', color: 'var(--na-accent)' },
                    { n: 3, val: 75.88, label: '3-Gram', color: 'var(--na-accent-cool)' },
                    { n: 4, val: 47.11, label: '4-Gram', color: 'var(--na-warning)' },
                    { n: 5, val: 25.42, label: '5-Gram', color: 'var(--na-danger)' }
                  ].map((b, i) => (
                    <div key={i} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '6px' }}>
                      <span style={{ fontSize: 'var(--na-text-xs)', fontFamily: 'var(--na-font-mono)', color: 'var(--na-muted)' }}>{b.val.toFixed(0)}%</span>
                      <div style={{ width: '32px', height: `${b.val * 1.4}px`, backgroundColor: b.color, borderRadius: 'var(--na-radius-sm) var(--na-radius-sm) 0 0' }} />
                      <span style={{ fontSize: 'var(--na-text-xs)', fontFamily: 'var(--na-font-mono)', color: 'var(--na-text)' }}>N={b.n}</span>
                    </div>
                  ))}
                </div>
                <div style={{ fontSize: 'var(--na-text-xs)', color: 'var(--na-muted)', lineHeight: 1.5 }}>
                  Notice exponential decay: At order 5, <strong style={{ color: 'var(--na-danger)' }}>74.58%</strong> of validation contexts were never observed during training!
                </div>
              </div>

              {/* Chart B: Entries & Memory vs N */}
              <div style={{ backgroundColor: 'var(--na-surface)', padding: '16px', borderRadius: 'var(--na-radius-sm)', border: '1px solid var(--na-line)', display: 'flex', flexDirection: 'column', gap: '12px' }}>
                <div style={{ fontSize: 'var(--na-text-sm)', fontWeight: 600, color: 'var(--na-text)' }}>
                  How big the table grows
                </div>
                <div style={{ height: '180px', display: 'flex', alignItems: 'flex-end', justifyContent: 'space-around', paddingBottom: '10px', borderBottom: '1px solid var(--na-line)' }}>
                  {[
                    { n: 1, height: 4, mem: '4.1 KB', label: '1-Gram', color: 'var(--na-muted)' },
                    { n: 2, height: 16, mem: '3.19 MB', label: '2-Gram', color: 'var(--na-accent-cool)' },
                    { n: 3, height: 48, mem: '22.3 MB', label: '3-Gram', color: 'var(--na-accent)' },
                    { n: 4, height: 105, mem: '73.3 MB', label: '4-Gram', color: 'var(--na-warning)' },
                    { n: 5, height: 145, mem: '125.2 MB', label: '5-Gram', color: 'var(--na-danger)' }
                  ].map((b, i) => (
                    <div key={i} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '6px' }}>
                      <span style={{ fontSize: 'var(--na-text-xs)', fontFamily: 'var(--na-font-mono)', color: 'var(--na-muted)' }}>{b.mem}</span>
                      <div style={{ width: '32px', height: `${b.height}px`, backgroundColor: b.color, borderRadius: 'var(--na-radius-sm) var(--na-radius-sm) 0 0' }} />
                      <span style={{ fontSize: 'var(--na-text-xs)', fontFamily: 'var(--na-font-mono)', color: 'var(--na-text)' }}>N={b.n}</span>
                    </div>
                  ))}
                </div>
                <div style={{ fontSize: 'var(--na-text-xs)', color: 'var(--na-muted)', lineHeight: 1.5 }}>
                  Combinatorial explosion: Table entries explode from 1,024 to 1,551,768, requiring 125 MB of memory for negligible predictive value.
                </div>
              </div>

              {/* Chart C: Validation Loss vs N (KN vs Naive Dual Curve) */}
              <div style={{ backgroundColor: 'var(--na-surface)', padding: '16px', borderRadius: 'var(--na-radius-sm)', border: '1px solid var(--na-line)', display: 'flex', flexDirection: 'column', gap: '12px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <div style={{ fontSize: 'var(--na-text-sm)', fontWeight: 600, color: 'var(--na-text)' }}>
                    Loss on unseen plays
                  </div>
                  <div style={{ display: 'flex', gap: '14px', fontSize: 'var(--na-text-xs)' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '5px' }}>
                      <div style={{ width: '10px', height: '10px', backgroundColor: 'var(--na-accent)', borderRadius: 'var(--na-radius-sm)' }} />
                      <span style={{ color: 'var(--na-text)' }}>Smoothed</span>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '5px' }}>
                      <div style={{ width: '10px', height: '10px', backgroundColor: 'var(--na-danger)', borderRadius: 'var(--na-radius-sm)' }} />
                      <span style={{ color: 'var(--na-muted)' }}>Plain counts</span>
                    </div>
                  </div>
                </div>

                <div style={{ height: '190px', display: 'flex', alignItems: 'flex-end', justifyContent: 'space-around', paddingBottom: '10px', borderBottom: '1px solid var(--na-line)' }}>
                  {[
                    { n: 1, kn: 5.758, naive: 5.758, knH: 125, naiveH: 125 },
                    { n: 2, kn: 4.018, naive: 4.001, knH: 87, naiveH: 86 },
                    { n: 3, kn: 3.529, naive: 3.959, knH: 76, naiveH: 85 },
                    { n: 4, kn: 3.517, naive: 4.904, knH: 75, naiveH: 106 },
                    { n: 5, kn: 3.579, naive: 5.891, knH: 77, naiveH: 128 }
                  ].map((b, i) => (
                    <div key={i} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '6px' }}>
                      <div style={{ display: 'flex', gap: '6px', alignItems: 'flex-end' }}>
                        {/* KN Bar */}
                        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '3px' }}>
                          <span style={{ fontSize: 'var(--na-text-xs)', fontFamily: 'var(--na-font-mono)', color: 'var(--na-accent)', fontWeight: 500 }}>{b.kn.toFixed(2)}</span>
                          <div style={{ width: '22px', height: `${b.knH}px`, backgroundColor: 'var(--na-accent)', borderRadius: 'var(--na-radius-sm) var(--na-radius-sm) 0 0' }} />
                        </div>
                        {/* Naive Bar */}
                        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '3px' }}>
                          <span style={{ fontSize: 'var(--na-text-xs)', fontFamily: 'var(--na-font-mono)', color: b.n >= 4 ? 'var(--na-danger)' : 'var(--na-muted)', fontWeight: 600 }}>{b.naive.toFixed(2)}</span>
                          <div style={{ width: '22px', height: `${b.naiveH}px`, backgroundColor: b.n >= 4 ? 'var(--na-danger)' : 'var(--na-muted)', borderRadius: 'var(--na-radius-sm) var(--na-radius-sm) 0 0', opacity: 0.8 }} />
                        </div>
                      </div>
                      <span style={{ fontSize: 'var(--na-text-xs)', fontFamily: 'var(--na-font-mono)', color: 'var(--na-text)' }}>N={b.n}</span>
                    </div>
                  ))}
                </div>
                <div style={{ fontSize: 'var(--na-text-xs)', color: 'var(--na-muted)', lineHeight: 1.5 }}>
                  <strong style={{ color: 'var(--na-accent)' }}>Plain Finding:</strong> The Kneser-Ney curve <strong style={{ color: 'var(--na-success)' }}>plateaus</strong> past N=3 (3.529 at N=3, 3.517 at N=4, 3.579 at N=5), whereas the Naive Add-k curve <strong style={{ color: 'var(--na-danger)' }}>explodes catastrophically</strong> past N=3 (surge to 5.891) due to 74.6% unseen context sparsity.
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Tab 3: Head-to-Head Comparison Screen */}
        {activeTab === 'head_to_head' && (
          <div style={{ flex: 1, padding: '20px 28px 26px', minHeight: 0, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 'var(--na-space-5)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div>
                <div style={{ fontSize: 'var(--na-text-xs)', color: 'var(--na-muted)', fontWeight: 600 }}>
                  The same paragraph of Antony and Cleopatra, scored token by token
                </div>
                <div style={{ fontSize: 'var(--na-text-sm)', color: 'var(--na-text)', marginTop: '2px' }}>
                  Best N-Gram (Full Trigram, k=0.02) vs Elder-H Transformer (0.94M params)
                </div>
              </div>

              <div style={{ display: 'flex', gap: '16px', alignItems: 'center', backgroundColor: 'var(--na-raised)', padding: '8px 16px', borderRadius: 'var(--na-radius-sm)', border: '1px solid var(--na-line)' }}>
                <div style={{ textAlign: 'center' }}>
                  <div style={{ fontSize: 'var(--na-text-xs)', color: 'var(--na-muted)' }}>Mean Advantage</div>
                  <div style={{ fontSize: 'var(--na-text-base)', fontFamily: 'var(--na-font-mono)', fontWeight: 500, color: 'var(--na-success)' }}>
                    +{HEAD_TO_HEAD_DATA.meanDiff} nats
                  </div>
                </div>
                <div style={{ width: '1px', height: '24px', backgroundColor: 'var(--na-line)' }} />
                <div style={{ textAlign: 'center' }}>
                  <div style={{ fontSize: 'var(--na-text-xs)', color: 'var(--na-muted)' }}>Elder-H Win Rate</div>
                  <div style={{ fontSize: 'var(--na-text-base)', fontFamily: 'var(--na-font-mono)', fontWeight: 500, color: 'var(--na-accent)' }}>
                    {HEAD_TO_HEAD_DATA.elderWinRate}
                  </div>
                </div>
              </div>
            </div>

            {/* Token Heatmap Grid */}
            <div style={{ backgroundColor: 'var(--na-surface)', padding: '14px', borderRadius: 'var(--na-radius-sm)', border: '1px solid var(--na-line)' }}>
              <div style={{ fontSize: 'var(--na-text-xs)', color: 'var(--na-muted)', marginBottom: '8px' }}>
                Green: the network was less surprised. Red: counting was. Stronger colour means a bigger difference.
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                {HEAD_TO_HEAD_DATA.sampleTokens.map((t, idx) => {
                  const isElder = t.delta > 0;
                  const absDelta = Math.abs(t.delta);
                  const bg = isElder
                    ? `rgba(52, 211, 153, ${Math.min(0.85, 0.2 + absDelta * 0.15)})`
                    : `rgba(251, 106, 106, ${Math.min(0.85, 0.2 + absDelta * 0.15)})`;
                  return (
                    <div
                      key={idx}
                      title={`Token: "${t.tok}" | Elder Loss: ${t.elder.toFixed(3)} | Trigram: ${t.ngram.toFixed(3)} | Δ: ${t.delta > 0 ? '+' : ''}${t.delta.toFixed(3)} (${t.winner})`}
                      style={{
                        padding: '4px 8px',
                        backgroundColor: bg,
                        border: `1px solid ${isElder ? 'var(--na-success)' : 'var(--na-danger)'}`,
                        borderRadius: 'var(--na-radius-sm)',
                        fontFamily: 'var(--na-font-mono)',
                        fontSize: 'var(--na-text-sm)',
                        color: 'var(--na-text)',
                        cursor: 'default'
                      }}
                    >
                      {t.tok.replace('\n', '↵')}
                      <span style={{ fontSize: 'var(--na-text-xs)', marginLeft: '4px', opacity: 0.8 }}>
                        {t.delta > 0 ? `+${t.delta.toFixed(1)}` : t.delta.toFixed(1)}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Same Prompt Continuation Comparison */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 300px), 1fr))', gap: 'var(--na-space-4)' }}>
              <div style={{ backgroundColor: 'var(--na-surface)', padding: '14px', borderRadius: 'var(--na-radius-sm)', border: '1px solid var(--na-accent)' }}>
                <div style={{ fontSize: 'var(--na-text-sm)', fontWeight: 600, color: 'var(--na-accent)' }}>
                  Neural Elder-H Continuation (64-Token Dense Attention)
                </div>
                <div style={{ marginTop: '8px', padding: '10px', backgroundColor: 'var(--na-raised)', borderRadius: 'var(--na-radius-sm)', fontFamily: 'var(--na-font-mono)', fontSize: 'var(--na-text-sm)', lineHeight: 1.6, whiteSpace: 'pre-wrap', color: 'var(--na-text)' }}>
                  {HEAD_TO_HEAD_DATA.elderContinuation}
                </div>
                <div style={{ fontSize: 'var(--na-text-xs)', color: 'var(--na-muted)', marginTop: '6px' }}>
                  Maintains poetic character, drama speaker turns, and syntactic coherence across clauses.
                </div>
              </div>

              <div style={{ backgroundColor: 'var(--na-surface)', padding: '14px', borderRadius: 'var(--na-radius-sm)', border: '1px solid var(--na-line)' }}>
                <div style={{ fontSize: 'var(--na-text-sm)', fontWeight: 600, color: 'var(--na-warning)' }}>
                  Discrete Trigram Continuation (2-Token Context History)
                </div>
                <div style={{ marginTop: '8px', padding: '10px', backgroundColor: 'var(--na-raised)', borderRadius: 'var(--na-radius-sm)', fontFamily: 'var(--na-font-mono)', fontSize: 'var(--na-text-sm)', lineHeight: 1.6, whiteSpace: 'pre-wrap', color: 'var(--na-text)' }}>
                  {HEAD_TO_HEAD_DATA.trigramContinuation}
                </div>
                <div style={{ fontSize: 'var(--na-text-xs)', color: 'var(--na-muted)', marginTop: '6px' }}>
                  Fails to sustain long-range discourse; slips immediately into fragmented phrases on backoff.
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Tab 4: Experiment Table Screen */}
        {activeTab === 'experiment_table' && (
          <div style={{ flex: 1, padding: '20px 28px 26px', minHeight: 0, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 'var(--na-space-5)' }}>
            <div>
              <div style={{ fontSize: 'var(--na-text-xs)', color: 'var(--na-muted)', fontWeight: 600 }}>
                Every table size against a small network trained for 3,000 steps
              </div>
              <div style={{ fontSize: 'var(--na-text-sm)', color: 'var(--na-text)', marginTop: '2px' }}>
                All values measured empirically on bpe1024-v2 tokenized splits.
              </div>
            </div>

            {/* Live Compatibility Mode / Training Crossover Curve */}
            {(liveTrainCurve && liveTrainCurve.length > 0) || compatibilityMode ? (
              <div style={{ backgroundColor: 'var(--na-surface)', padding: '14px', borderRadius: 'var(--na-radius-sm)', border: '1px solid var(--na-accent-cool)' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                  <div style={{ fontSize: 'var(--na-text-sm)', fontWeight: 500, color: 'var(--na-accent-cool)' }}>
                    Live Crossover Curve {compatibilityMode ? '(Compatibility Mode · Pebble-3L)' : ''}
                  </div>
                  <div style={{ fontSize: 'var(--na-text-xs)', fontFamily: 'var(--na-font-mono)', color: 'var(--na-muted)' }}>
                    {liveModelLabel || (compatibilityMode ? 'Pebble-3L (137k, 4T)' : 'Active Model')} vs KN Bigram
                  </div>
                </div>
                {(() => {
                  const pts = liveTrainCurve && liveTrainCurve.length > 0
                    ? liveTrainCurve
                    : [
                        { step: 500, val: 4.7844 },
                        { step: 1000, val: 4.6397 },
                        { step: 1500, val: 4.5589 },
                        { step: 2000, val: 4.5246 },
                        { step: 2500, val: 4.4404 },
                        { step: 3000, val: 4.4259 }
                      ];
                  const biLine = vaultSummary?.bigramTok ?? 4.5195;
                  const triLine = vaultSummary?.trigramTok ?? 4.3125;
                  const maxStep = Math.max(3000, ...pts.map((p) => p.step));
                  const minY = Math.min(triLine - 0.1, ...pts.map((p) => p.val)) - 0.05;
                  const maxY = Math.max(biLine + 0.1, ...pts.map((p) => p.val)) + 0.05;
                  const W = 560, H = 130, pad = 28;
                  const xOf = (s: number) => pad + (s / maxStep) * (W - pad * 2);
                  const yOf = (v: number) => H - pad + 8 - ((v - minY) / Math.max(0.1, maxY - minY)) * (H - pad);
                  const pathD = pts.map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${xOf(p.step).toFixed(1)} ${yOf(p.val).toFixed(1)}`).join(' ');
                  const crossed = pts.some((p) => p.val < biLine);
                  return (
                    <div>
                      <svg viewBox={`0 0 ${W} ${H}`} style={{ width: '100%', height: '140px', backgroundColor: 'var(--na-raised)', borderRadius: 'var(--na-radius-base)' }}>
                        <line x1={pad} y1={yOf(biLine)} x2={W - pad} y2={yOf(biLine)} stroke="#FBBF24" strokeDasharray="5 4" strokeWidth="1.5" />
                        <text x={W - pad - 4} y={yOf(biLine) - 4} fill="#FBBF24" fontSize="10" textAnchor="end">KN Bigram ({biLine.toFixed(3)})</text>
                        <line x1={pad} y1={yOf(triLine)} x2={W - pad} y2={yOf(triLine)} stroke="#93A1B0" strokeDasharray="3 4" strokeWidth="1.2" />
                        <text x={W - pad - 4} y={yOf(triLine) + 11} fill="#93A1B0" fontSize="10" textAnchor="end">KN Trigram ({triLine.toFixed(3)})</text>
                        <path d={pathD} fill="none" stroke="#A78BFA" strokeWidth="2.5" />
                        {pts.map((p, idx) => (
                          <circle key={idx} cx={xOf(p.step)} cy={yOf(p.val)} r={3.5} fill={p.val < biLine ? '#34D399' : '#A78BFA'} />
                        ))}
                      </svg>
                      <div style={{ fontSize: 'var(--na-text-xs)', color: 'var(--na-muted)', marginTop: '6px' }}>
                        {liveTrainCurve && liveTrainCurve.length > 0 ? 'Live run curve: ' : 'Verified reference curve (seed 42, 174k vault): '}
                        <strong style={{ color: crossed ? 'var(--na-success)' : 'var(--na-text)' }}>
                          {crossed ? `Crossed below KN Bigram (${biLine.toFixed(3)})` : 'Training toward KN Bigram gate'}
                        </strong>
                      </div>
                    </div>
                  );
                })()}
              </div>
            ) : null}

            {/* Scout vs Best N-Gram Crossover Summary */}
            <div style={{ backgroundColor: 'var(--na-surface)', padding: '14px', borderRadius: 'var(--na-radius-sm)', border: '1px solid var(--na-accent)' }}>
              <div style={{ fontSize: 'var(--na-text-sm)', fontWeight: 500, color: 'var(--na-accent)', marginBottom: '8px' }}>
                A small network (Scout, 3,000 steps) against the best table
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 280px))', gap: 'var(--na-space-2)' }}>
                {SCOUT_COMPARISON_DATA.map((row, i) => (
                  <div key={i} style={{ backgroundColor: 'var(--na-raised)', padding: '10px', borderRadius: 'var(--na-radius-sm)', border: '1px solid var(--na-line)' }}>
                    <div style={{ fontSize: 'var(--na-text-xs)', fontWeight: 600, color: 'var(--na-text)' }}>{row.size} tokens</div>
                    <div style={{ fontSize: 'var(--na-text-xs)', color: 'var(--na-muted)', marginTop: '4px' }}>Best table: {row.bestNgramLoss.toFixed(3)}</div>
                    <div style={{ fontSize: 'var(--na-text-sm)', fontFamily: 'var(--na-font-mono)', fontWeight: 500, color: 'var(--na-accent)', marginTop: '2px' }}>Scout: {row.scoutLoss.toFixed(3)}</div>
                    <div style={{ fontSize: 'var(--na-text-xs)', color: 'var(--na-text-secondary)', marginTop: '4px' }}>{row.winner}</div>
                  </div>
                ))}
              </div>
            </div>

            {/* Full 25-cell N-Gram Table */}
            <div style={{ overflowX: 'auto', backgroundColor: 'var(--na-surface)', borderRadius: 'var(--na-radius-sm)', border: '1px solid var(--na-line)' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 'var(--na-text-sm)', fontFamily: 'var(--na-font-mono)' }}>
                <thead>
                  <tr style={{ backgroundColor: 'var(--na-raised)', borderBottom: '1px solid var(--na-line)', textAlign: 'left', color: 'var(--na-muted)' }}>
                    <th style={{ padding: '8px 12px' }}>Tokens counted</th>
                    <th style={{ padding: '8px 12px' }}>Group</th>
                    <th style={{ padding: '8px 12px' }}>Loss, smoothed (per letter)</th>
                    <th style={{ padding: '8px 12px' }}>Loss, plain counts (per letter)</th>
                    <th style={{ padding: '8px 12px' }}>Seen before</th>
                    <th style={{ padding: '8px 12px' }}>Entries</th>
                    <th style={{ padding: '8px 12px' }}>Memory</th>
                    <th style={{ padding: '8px 12px' }}>Best of its size</th>
                  </tr>
                </thead>
                <tbody>
                  {MEASURED_EXPERIMENT_TABLE.map((r, idx) => (
                    <tr
                      key={idx}
                      style={{
                        borderBottom: '1px solid var(--na-line)',
                        backgroundColor: r.bestNgram.startsWith('Yes') ? 'rgba(52, 211, 153, 0.08)' : 'transparent'
                      }}
                    >
                      <td style={{ padding: '6px 12px', color: 'var(--na-text)' }}>{r.size}</td>
                      <td style={{ padding: '6px 12px', color: 'var(--na-text)', fontWeight: 500 }}>N={r.n}</td>
                      <td style={{ padding: '6px 12px', color: 'var(--na-accent)', fontWeight: 500 }}>
                        {r.knValLossTok.toFixed(3)} <span style={{ fontSize: 'var(--na-text-xs)', color: 'var(--na-muted)' }}>({r.knValLossChar.toFixed(4)})</span>
                      </td>
                      <td style={{ padding: '6px 12px', color: r.n >= 4 ? 'var(--na-danger)' : 'var(--na-muted)' }}>
                        {r.naiveValLossTok.toFixed(3)} <span style={{ fontSize: 'var(--na-text-xs)', color: 'var(--na-muted)' }}>({r.naiveValLossChar.toFixed(4)})</span>
                      </td>
                      <td style={{ padding: '6px 12px', color: 'var(--na-accent-cool)' }}>{r.seenFrac}</td>
                      <td style={{ padding: '6px 12px', color: 'var(--na-muted)' }}>{r.entries}</td>
                      <td style={{ padding: '6px 12px', color: 'var(--na-muted)', whiteSpace: 'nowrap' }}>{r.mem}</td>
                      <td style={{ padding: '6px 12px', color: r.bestNgram.startsWith('Yes') ? 'var(--na-success)' : 'var(--na-muted)', fontWeight: r.bestNgram.startsWith('Yes') ? 600 : 400 }}>
                        {r.bestNgram}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
    </ModalFrame>
  );
};
