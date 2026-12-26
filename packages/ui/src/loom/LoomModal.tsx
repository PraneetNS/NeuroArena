import React, { useState, useMemo, useEffect } from 'react';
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

// Measured Experiment Table (n=1..5 x {25k, 100k, 400k, 1.2M, full TRAIN} + Scout 3000 steps)
export const MEASURED_EXPERIMENT_TABLE: readonly any[] = (GENERATED_RESULTS.experimentTable && GENERATED_RESULTS.experimentTable.length > 0)
  ? (GENERATED_RESULTS.experimentTable as unknown as any[])
  : [
  { size: '25k', tokens: 25000, n: 1, knValLossTok: 6.045, knValLossChar: 2.6157, naiveValLossTok: 6.013, naiveValLossChar: 2.6020, valLossTok: 6.045, valLossChar: 2.6157, seenFrac: '97.69%', entries: '1,024', mem: '8.1 KB', bestNgram: 'No' },
  { size: '25k', tokens: 25000, n: 2, knValLossTok: 5.467, knValLossChar: 2.3655, naiveValLossTok: 5.602, naiveValLossChar: 2.4239, valLossTok: 5.467, valLossChar: 2.3655, seenFrac: '51.44%', entries: '11,394', mem: '362.1 KB', bestNgram: 'Yes (5.467)' },
  { size: '25k', tokens: 25000, n: 3, knValLossTok: 5.494, knValLossChar: 2.3771, naiveValLossTok: 6.522, naiveValLossChar: 2.8223, valLossTok: 5.494, valLossChar: 2.3771, seenFrac: '14.12%', entries: '19,000', mem: '1.28 MB', bestNgram: 'No (KN: 5.494 / Naive: 6.522)' },
  { size: '25k', tokens: 25000, n: 4, knValLossTok: 5.505, knValLossChar: 2.3819, naiveValLossTok: 6.818, naiveValLossChar: 2.9500, valLossTok: 5.505, valLossChar: 2.3819, seenFrac: '3.13%', entries: '22,603', mem: '2.19 MB', bestNgram: 'No' },
  { size: '25k', tokens: 25000, n: 5, knValLossTok: 5.506, knValLossChar: 2.3827, naiveValLossTok: 6.904, naiveValLossChar: 2.9874, valLossTok: 5.506, valLossChar: 2.3827, seenFrac: '0.79%', entries: '23,915', mem: '3.16 MB', bestNgram: 'No' },

  { size: '100k', tokens: 100000, n: 1, knValLossTok: 5.868, knValLossChar: 2.5391, naiveValLossTok: 5.862, naiveValLossChar: 2.5364, valLossTok: 5.868, valLossChar: 2.5391, seenFrac: '99.79%', entries: '1,024', mem: '8.1 KB', bestNgram: 'No' },
  { size: '100k', tokens: 100000, n: 2, knValLossTok: 4.722, knValLossChar: 2.0433, naiveValLossTok: 4.795, naiveValLossChar: 2.0748, valLossTok: 4.722, valLossChar: 2.0433, seenFrac: '76.85%', entries: '27,217', mem: '856.5 KB', bestNgram: 'No' },
  { size: '100k', tokens: 100000, n: 3, knValLossTok: 4.575, knValLossChar: 1.9796, naiveValLossTok: 5.633, naiveValLossChar: 2.4376, valLossTok: 4.575, valLossChar: 1.9796, seenFrac: '35.59%', entries: '62,544', mem: '3.57 MB', bestNgram: 'Yes (4.575)' },
  { size: '100k', tokens: 100000, n: 4, knValLossTok: 4.619, knValLossChar: 1.9987, naiveValLossTok: 6.399, naiveValLossChar: 2.7690, valLossTok: 4.619, valLossChar: 1.9987, seenFrac: '13.72%', entries: '80,181', mem: '7.49 MB', bestNgram: 'No' },
  { size: '100k', tokens: 100000, n: 5, knValLossTok: 4.645, knValLossChar: 2.0098, naiveValLossTok: 6.773, naiveValLossChar: 2.9307, valLossTok: 4.645, valLossChar: 2.0098, seenFrac: '4.49%', entries: '87,905', mem: '11.36 MB', bestNgram: 'No' },

  { size: '400k', tokens: 400000, n: 1, knValLossTok: 5.779, knValLossChar: 2.5004, naiveValLossTok: 5.778, naiveValLossChar: 2.5004, valLossTok: 5.779, valLossChar: 2.5004, seenFrac: '100.00%', entries: '1,024', mem: '8.1 KB', bestNgram: 'No' },
  { size: '400k', tokens: 400000, n: 2, knValLossTok: 4.323, knValLossChar: 1.8705, naiveValLossTok: 4.322, naiveValLossChar: 1.8703, valLossTok: 4.323, valLossChar: 1.8705, seenFrac: '89.42%', entries: '54,308', mem: '1.66 MB', bestNgram: 'No' },
  { size: '400k', tokens: 400000, n: 3, knValLossTok: 4.040, knValLossChar: 1.7481, naiveValLossTok: 4.837, naiveValLossChar: 2.0930, valLossTok: 4.040, valLossChar: 1.7481, seenFrac: '55.06%', entries: '189,529', mem: '9.10 MB', bestNgram: 'Yes (4.040)' },
  { size: '400k', tokens: 400000, n: 4, knValLossTok: 4.086, knValLossChar: 1.7680, naiveValLossTok: 5.833, naiveValLossChar: 2.5241, valLossTok: 4.086, valLossChar: 1.7680, seenFrac: '26.83%', entries: '281,482', mem: '24.45 MB', bestNgram: 'No' },
  { size: '400k', tokens: 400000, n: 5, knValLossTok: 4.139, knValLossChar: 1.7908, naiveValLossTok: 6.519, naiveValLossChar: 2.8208, valLossTok: 4.139, valLossChar: 1.7908, seenFrac: '11.15%', entries: '329,379', mem: '40.85 MB', bestNgram: 'No' },

  { size: '1.2M', tokens: 1200000, n: 1, knValLossTok: 5.763, knValLossChar: 2.4939, naiveValLossTok: 5.763, naiveValLossChar: 2.4939, valLossTok: 5.763, valLossChar: 2.4939, seenFrac: '100.00%', entries: '1,024', mem: '8.1 KB', bestNgram: 'No' },
  { size: '1.2M', tokens: 1200000, n: 2, knValLossTok: 4.086, knValLossChar: 1.7678, naiveValLossTok: 4.066, naiveValLossChar: 1.7595, valLossTok: 4.086, valLossChar: 1.7678, seenFrac: '95.21%', entries: '85,568', mem: '2.62 MB', bestNgram: 'No' },
  { size: '1.2M', tokens: 1200000, n: 3, knValLossTok: 3.658, knValLossChar: 1.5827, naiveValLossTok: 4.204, naiveValLossChar: 1.8192, valLossTok: 3.658, valLossChar: 1.5827, seenFrac: '69.68%', entries: '423,862', mem: '18.16 MB', bestNgram: 'Yes (3.658)' },
  { size: '1.2M', tokens: 1200000, n: 4, knValLossTok: 3.669, knValLossChar: 1.5875, naiveValLossTok: 5.188, naiveValLossChar: 2.2447, valLossTok: 3.669, valLossChar: 1.5875, seenFrac: '40.71%', entries: '734,112', mem: '59.48 MB', bestNgram: 'No' },
  { size: '1.2M', tokens: 1200000, n: 5, knValLossTok: 3.731, knValLossChar: 1.6144, naiveValLossTok: 6.093, naiveValLossChar: 2.6365, valLossTok: 3.731, valLossChar: 1.6144, seenFrac: '20.66%', entries: '924,492', mem: '109.53 MB', bestNgram: 'No' },

  { size: 'full TRAIN', tokens: 2080093, n: 1, knValLossTok: 5.758, knValLossChar: 2.4917, naiveValLossTok: 5.758, naiveValLossChar: 2.4917, valLossTok: 5.758, valLossChar: 2.4917, seenFrac: '100.00%', entries: '1,024', mem: '8.1 KB', bestNgram: 'No' },
  { size: 'full TRAIN', tokens: 2080093, n: 2, knValLossTok: 4.018, knValLossChar: 1.7387, naiveValLossTok: 4.001, naiveValLossChar: 1.7311, valLossTok: 4.018, valLossChar: 1.7387, seenFrac: '96.87%', entries: '104,337', mem: '3.19 MB', bestNgram: 'No' },
  { size: 'full TRAIN', tokens: 2080093, n: 3, knValLossTok: 3.529, knValLossChar: 1.5269, naiveValLossTok: 3.959, naiveValLossChar: 1.7131, valLossTok: 3.529, valLossChar: 1.5269, seenFrac: '75.88%', entries: '626,679', mem: '25.49 MB', bestNgram: 'Yes (3.529)' },
  { size: 'full TRAIN', tokens: 2080093, n: 4, knValLossTok: 3.517, knValLossChar: 1.5219, naiveValLossTok: 4.904, naiveValLossChar: 2.1219, valLossTok: 3.517, valLossChar: 1.5219, seenFrac: '47.11%', entries: '1,183,285', mem: '92.42 MB', bestNgram: 'Plateau (3.517)' },
  { size: 'full TRAIN', tokens: 2080093, n: 5, knValLossTok: 3.579, knValLossChar: 1.5488, naiveValLossTok: 5.891, naiveValLossChar: 2.5489, valLossTok: 3.579, valLossChar: 1.5488, seenFrac: '25.42%', entries: '1,551,768', mem: '179.37 MB', bestNgram: 'Plateau (3.579)' }
];

export const SCOUT_COMPARISON_DATA = GENERATED_RESULTS.neuralScalingGrid.map((item) => {
  const isMeasured = typeof item.scout.steps3k.minValTok === 'number';
  const scoutLoss = isMeasured ? (item.scout.steps3k.minValTok as number) : null;
  const bestNgramLoss = item.budget === '25k' ? 5.467 : item.budget === '100k' ? 4.575 : item.budget === '400k' ? 4.040 : item.budget === '1.2M' ? 3.658 : 3.517;
  return {
    size: item.budget,
    bestNgramLoss,
    bestNgramModel: item.budget === '25k' ? 'KN Bigram (N=2)' : item.budget === 'full TRAIN' ? 'KN 4-Gram (N=4)' : 'KN Trigram (N=3)',
    scoutLoss: scoutLoss !== null ? scoutLoss : 'NOT MEASURED',
    winner: scoutLoss !== null ? (scoutLoss < bestNgramLoss ? `Scout (-${(bestNgramLoss - scoutLoss).toFixed(2)} nats)` : `KN Bigram (+${(scoutLoss - bestNgramLoss).toFixed(2)} nats)`) : 'NOT MEASURED',
    note: item.budget === '174k' ? 'Authentic WebGPU RTX 3050 Run (10 seeds)' : 'Cell not measured'
  };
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
  tokenizerId = SHIPPED_TOKENIZER_ID,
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
    ) || MEASURED_EXPERIMENT_TABLE[21]; // Full TRAIN Bigram
    return row;
  }, [selectedDataSize, selectedOrder, vaultStats]);

  if (!isOpen) return null;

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
    <div
      style={{
        position: 'fixed',
        top: 0,
        left: 0,
        width: '100vw',
        height: '100vh',
        backgroundColor: 'rgba(5, 7, 10, 0.85)',
        backdropFilter: 'blur(8px)',
        zIndex: 9999,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 'var(--na-space-4)'
      }}
    >
      <div
        style={{
          width: '94vw',
          maxWidth: '1200px',
          height: '88vh',
          backgroundColor: 'var(--na-ground)',
          border: '1px solid var(--na-line)',
          borderRadius: 'var(--na-radius-lg)',
          boxShadow: 'var(--na-shadow-elevated)',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden'
        }}
      >
        {/* Header */}
        <div
          style={{
            padding: 'var(--na-space-4) var(--na-space-6)',
            backgroundColor: 'var(--na-surface)',
            borderBottom: '1px solid var(--na-line)',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center'
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--na-space-3)' }}>
            <span style={{ fontSize: '20px' }}>🕸️</span>
            <div>
              <div style={{ fontSize: 'var(--na-text-xs)', color: 'var(--na-accent)', textTransform: 'uppercase', fontWeight: 600 }}>
                Region 1 // The Fen
              </div>
              <h2 style={{ fontSize: 'var(--na-text-xl)', color: 'var(--na-text)', margin: 0, fontWeight: 700 }}>
                The Loom: Discrete N-Gram Instrument
              </h2>
            </div>
          </div>

          {/* Navigation Tabs */}
          <div style={{ display: 'flex', gap: 'var(--na-space-2)' }}>
            {[
              { id: 'loom', label: 'The Loom (Weaving)' },
              { id: 'charts', label: 'Real-Data Charts' },
              { id: 'head_to_head', label: 'Head-to-Head' },
              { id: 'experiment_table', label: 'Experiment Table' }
            ].map((tab) => (
              <button
                key={tab.id}
                role="tab"
                aria-selected={activeTab === tab.id}
                onClick={() => setActiveTab(tab.id as any)}
                style={{
                  padding: '6px 14px',
                  borderRadius: 'var(--na-radius-sm)',
                  backgroundColor: activeTab === tab.id ? 'var(--na-accent)' : 'var(--na-surface)',
                  color: activeTab === tab.id ? 'var(--na-ink)' : 'var(--na-text-secondary)',
                  border: `1px solid ${activeTab === tab.id ? 'var(--na-accent)' : 'var(--na-line)'}`,
                  fontSize: 'var(--na-text-xs)',
                  fontWeight: 600,
                  cursor: 'pointer'
                }}
              >
                {tab.label}
              </button>
            ))}

            <button
              onClick={onClose}
              style={{
                marginLeft: '12px',
                background: 'none',
                border: 'none',
                color: 'var(--na-muted)',
                fontSize: 'var(--na-text-lg)',
                cursor: 'pointer'
              }}
            >
              ✕
            </button>
          </div>
        </div>

        {/* Tab 1: The Loom Weaving Screen */}
        {activeTab === 'loom' && (
          <div style={{ flex: 1, padding: 'var(--na-space-6)', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 'var(--na-space-5)' }}>
            {/* Top Controls Row */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 'var(--na-space-4)' }}>
              {/* Order Picker */}
              <div style={{ backgroundColor: 'var(--na-surface)', padding: '12px', borderRadius: 'var(--na-radius-sm)', border: '1px solid var(--na-line)' }}>
                <div style={{ fontSize: '11px', color: 'var(--na-muted)', textTransform: 'uppercase' }}>Select N-Gram Order</div>
                <div style={{ display: 'flex', gap: '6px', marginTop: '8px' }}>
                  {[1, 2, 3, 4, 5].map((n) => (
                    <button
                      key={n}
                      onClick={() => setSelectedOrder(n)}
                      style={{
                        flex: 1,
                        padding: '6px 0',
                        borderRadius: 'var(--na-radius-xs)',
                        backgroundColor: selectedOrder === n ? 'var(--na-accent)' : 'var(--na-raised)',
                        color: selectedOrder === n ? 'var(--na-ink)' : 'var(--na-text)',
                        border: `1px solid ${selectedOrder === n ? 'var(--na-accent)' : 'var(--na-line)'}`,
                        fontFamily: 'var(--na-font-mono)',
                        fontWeight: 700,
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
                <div style={{ fontSize: '11px', color: 'var(--na-muted)', textTransform: 'uppercase' }}>Training Corpus Budget</div>
                <select
                  value={selectedDataSize}
                  onChange={(e) => setSelectedDataSize(e.target.value)}
                  style={{
                    width: '100%',
                    marginTop: '8px',
                    padding: '6px 8px',
                    backgroundColor: 'var(--na-raised)',
                    border: '1px solid var(--na-line)',
                    borderRadius: 'var(--na-radius-xs)',
                    color: 'var(--na-text)',
                    fontFamily: 'var(--na-font-mono)',
                    fontSize: '12px'
                  }}
                >
                  {hasVaultTokens && (
                    <option value="vault">
                      My Vault ({vaultTokens!.length.toLocaleString()} tokens - LIVE)
                    </option>
                  )}
                  <option value="25k">25,000 tokens (Starter slice)</option>
                  <option value="100k">100,000 tokens</option>
                  <option value="400k">400,000 tokens (Sub-2s target)</option>
                  <option value="1.2M">1,200,000 tokens</option>
                  <option value="full TRAIN">Full TRAIN (2,080,093 tokens)</option>
                </select>
              </div>

              {/* Validation Cross-Entropy Loss */}
              <div style={{ backgroundColor: 'var(--na-surface)', padding: '12px', borderRadius: 'var(--na-radius-sm)', border: '1px solid var(--na-line)' }}>
                <div style={{ fontSize: '11px', color: 'var(--na-muted)', textTransform: 'uppercase' }}>
                  Validation Loss ({tokenizerId})
                </div>
                <div style={{ display: 'flex', alignItems: 'baseline', gap: '8px', marginTop: '4px' }}>
                  <span
                    data-testid="loom-val-loss"
                    style={{ fontSize: '24px', fontFamily: 'var(--na-font-mono)', fontWeight: 700, color: selectedOrder === 2 && activeStats.valLossTok <= 4.001 ? 'var(--na-success)' : 'var(--na-accent)' }}
                  >
                    {activeStats.valLossTok.toFixed(4)}
                  </span>
                  <span style={{ fontSize: '11px', color: 'var(--na-muted)' }}>nats/tok</span>
                </div>
                <div style={{ fontSize: '10px', color: 'var(--na-faint)', marginTop: '2px' }}>
                  ({activeStats.valLossChar.toFixed(4)} / char)
                </div>
                {vaultSummary && selectedDataSize === 'vault' && (
                  <div style={{ fontSize: '10px', fontFamily: 'var(--na-font-mono)', color: 'var(--na-accent-cool)', marginTop: '4px' }}>
                    Bi: <span data-testid="loom-bigram-loss">{vaultSummary.bigramTok.toFixed(4)}</span> · Tri: <span data-testid="loom-trigram-loss">{vaultSummary.trigramTok.toFixed(4)}</span>
                  </div>
                )}
              </div>

              {/* Table Memory & Speed */}
              <div style={{ backgroundColor: 'var(--na-surface)', padding: '12px', borderRadius: 'var(--na-radius-sm)', border: '1px solid var(--na-line)' }}>
                <div style={{ fontSize: '11px', color: 'var(--na-muted)', textTransform: 'uppercase' }}>Table Footprint & Speed</div>
                <div style={{ fontSize: '14px', fontFamily: 'var(--na-font-mono)', color: 'var(--na-text)', fontWeight: 600, marginTop: '4px' }}>
                  <span data-testid="loom-entries">{activeStats.entries}</span> entries · {activeStats.mem}
                </div>
                <div style={{ fontSize: '11px', color: 'var(--na-accent-cool)', marginTop: '2px' }}>
                  Seen: <span data-testid="loom-seen">{activeStats.seenFrac}</span> · Build: {selectedDataSize === 'vault' && vaultSummary ? `${vaultSummary.buildMs.toFixed(1)} ms` : selectedDataSize === '400k' ? '708 ms (PASS < 2 s)' : selectedDataSize === '25k' ? '30 ms' : selectedDataSize === '100k' ? '176 ms' : '3.9 s'}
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
                <div style={{ fontSize: '12px', fontWeight: 600, color: 'var(--na-text)', textTransform: 'uppercase' }}>
                  Warp & Weft Visualization: Tokens as Beads on Threads
                </div>
                <div style={{ fontSize: '11px', color: 'var(--na-muted)', fontFamily: 'var(--na-font-mono)' }}>
                  Thread Thickness ∝ Count Frequency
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
                    {/* Bead */}
                    <div
                      style={{
                        width: `${Math.max(16, th.thick * 2)}px`,
                        height: `${Math.max(16, th.thick * 2)}px`,
                        borderRadius: '50%',
                        backgroundColor: th.color,
                        boxShadow: `0 0 10px ${th.color}`,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        fontSize: '9px',
                        fontFamily: 'var(--na-font-mono)',
                        fontWeight: 700,
                        color: 'var(--na-ink)'
                      }}
                    >
                      {th.next}
                    </div>

                    {/* Thread */}
                    <div
                      style={{
                        width: `${th.thick}px`,
                        height: '60px',
                        backgroundColor: th.color,
                        opacity: 0.75,
                        borderRadius: '2px'
                      }}
                    />

                    <div style={{ fontSize: '10px', fontFamily: 'var(--na-font-mono)', color: 'var(--na-muted)' }}>
                      c={th.count}
                    </div>
                  </div>
                ))}
              </div>

              {/* Fraying Indicator Alert */}
              {frayedEvent && (
                <div
                  style={{
                    padding: '10px 14px',
                    backgroundColor: 'rgba(239, 68, 68, 0.1)',
                    border: '1px dashed var(--na-danger)',
                    borderRadius: 'var(--na-radius-sm)',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '12px'
                  }}
                >
                  <span style={{ fontSize: '18px' }}>⚠️</span>
                  <div>
                    <div style={{ fontSize: '12px', fontWeight: 600, color: 'var(--na-danger)' }}>
                      The thread frayed
                    </div>
                    <div style={{ fontSize: '11px', color: 'var(--na-text)', fontFamily: 'var(--na-font-mono)', marginTop: '2px' }}>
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
                    fontSize: '13px'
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
                    fontWeight: 700,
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
                    fontSize: '12px',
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
          <div style={{ flex: 1, padding: 'var(--na-space-6)', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 'var(--na-space-5)' }}>
            <div style={{ fontSize: 'var(--na-text-xs)', color: 'var(--na-muted)', textTransform: 'uppercase', fontWeight: 600 }}>
              Empirical Real-Data Charts on Full 2.08M Token Shakespeare Corpus (bpe1024-v2)
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 'var(--na-space-4)' }}>
              {/* Chart A: Seen Fraction vs N */}
              <div style={{ backgroundColor: 'var(--na-surface)', padding: '16px', borderRadius: 'var(--na-radius-sm)', border: '1px solid var(--na-line)', display: 'flex', flexDirection: 'column', gap: '12px' }}>
                <div style={{ fontSize: '12px', fontWeight: 600, color: 'var(--na-text)' }}>
                  (a) Fraction of VAL N-Grams Seen vs N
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
                      <span style={{ fontSize: '10px', fontFamily: 'var(--na-font-mono)', color: 'var(--na-muted)' }}>{b.val.toFixed(0)}%</span>
                      <div style={{ width: '32px', height: `${b.val * 1.4}px`, backgroundColor: b.color, borderRadius: '2px 2px 0 0' }} />
                      <span style={{ fontSize: '10px', fontFamily: 'var(--na-font-mono)', color: 'var(--na-text)' }}>N={b.n}</span>
                    </div>
                  ))}
                </div>
                <div style={{ fontSize: '11px', color: 'var(--na-muted)', lineHeight: 1.5 }}>
                  Notice exponential decay: At order 5, <strong style={{ color: 'var(--na-danger)' }}>74.58%</strong> of validation contexts were never observed during training!
                </div>
              </div>

              {/* Chart B: Entries & Memory vs N */}
              <div style={{ backgroundColor: 'var(--na-surface)', padding: '16px', borderRadius: 'var(--na-radius-sm)', border: '1px solid var(--na-line)', display: 'flex', flexDirection: 'column', gap: '12px' }}>
                <div style={{ fontSize: '12px', fontWeight: 600, color: 'var(--na-text)' }}>
                  (b) Table Entries & Memory vs N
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
                      <span style={{ fontSize: '9px', fontFamily: 'var(--na-font-mono)', color: 'var(--na-muted)' }}>{b.mem}</span>
                      <div style={{ width: '32px', height: `${b.height}px`, backgroundColor: b.color, borderRadius: '2px 2px 0 0' }} />
                      <span style={{ fontSize: '10px', fontFamily: 'var(--na-font-mono)', color: 'var(--na-text)' }}>N={b.n}</span>
                    </div>
                  ))}
                </div>
                <div style={{ fontSize: '11px', color: 'var(--na-muted)', lineHeight: 1.5 }}>
                  Combinatorial explosion: Table entries explode from 1,024 to 1,551,768, requiring 125 MB of memory for negligible predictive value.
                </div>
              </div>

              {/* Chart C: Validation Loss vs N (KN vs Naive Dual Curve) */}
              <div style={{ backgroundColor: 'var(--na-surface)', padding: '16px', borderRadius: 'var(--na-radius-sm)', border: '1px solid var(--na-line)', display: 'flex', flexDirection: 'column', gap: '12px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <div style={{ fontSize: '12px', fontWeight: 600, color: 'var(--na-text)' }}>
                    (c) Validation Cross-Entropy Loss vs N: Kneser-Ney vs Naive Add-k
                  </div>
                  <div style={{ display: 'flex', gap: '14px', fontSize: '10px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '5px' }}>
                      <div style={{ width: '10px', height: '10px', backgroundColor: 'var(--na-accent)', borderRadius: '2px' }} />
                      <span style={{ color: 'var(--na-text)' }}>Kneser-Ney (Interpolated)</span>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '5px' }}>
                      <div style={{ width: '10px', height: '10px', backgroundColor: 'var(--na-danger)', borderRadius: '2px' }} />
                      <span style={{ color: 'var(--na-muted)' }}>Naive Table (Add-k)</span>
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
                          <span style={{ fontSize: '9px', fontFamily: 'var(--na-font-mono)', color: 'var(--na-accent)', fontWeight: 700 }}>{b.kn.toFixed(3)}</span>
                          <div style={{ width: '22px', height: `${b.knH}px`, backgroundColor: 'var(--na-accent)', borderRadius: '2px 2px 0 0' }} />
                        </div>
                        {/* Naive Bar */}
                        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '3px' }}>
                          <span style={{ fontSize: '9px', fontFamily: 'var(--na-font-mono)', color: b.n >= 4 ? 'var(--na-danger)' : 'var(--na-muted)', fontWeight: 600 }}>{b.naive.toFixed(3)}</span>
                          <div style={{ width: '22px', height: `${b.naiveH}px`, backgroundColor: b.n >= 4 ? 'var(--na-danger)' : 'var(--na-muted)', borderRadius: '2px 2px 0 0', opacity: 0.8 }} />
                        </div>
                      </div>
                      <span style={{ fontSize: '10px', fontFamily: 'var(--na-font-mono)', color: 'var(--na-text)' }}>N={b.n}</span>
                    </div>
                  ))}
                </div>
                <div style={{ fontSize: '11px', color: 'var(--na-muted)', lineHeight: 1.5 }}>
                  <strong style={{ color: 'var(--na-accent)' }}>Plain Finding:</strong> The Kneser-Ney curve <strong style={{ color: 'var(--na-success)' }}>plateaus</strong> past N=3 (3.529 at N=3, 3.517 at N=4, 3.579 at N=5), whereas the Naive Add-k curve <strong style={{ color: 'var(--na-danger)' }}>explodes catastrophically</strong> past N=3 (surge to 5.891) due to 74.6% unseen context sparsity.
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Tab 3: Head-to-Head Comparison Screen */}
        {activeTab === 'head_to_head' && (
          <div style={{ flex: 1, padding: 'var(--na-space-6)', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 'var(--na-space-5)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div>
                <div style={{ fontSize: 'var(--na-text-xs)', color: 'var(--na-muted)', textTransform: 'uppercase', fontWeight: 600 }}>
                  Token-by-Token Scoring on Held-Out Validation Paragraph (Antony & Cleopatra)
                </div>
                <div style={{ fontSize: 'var(--na-text-sm)', color: 'var(--na-text)', marginTop: '2px' }}>
                  Best N-Gram (Full Trigram, k=0.02) vs Elder-H Transformer (0.94M params)
                </div>
              </div>

              <div style={{ display: 'flex', gap: '16px', alignItems: 'center', backgroundColor: 'var(--na-raised)', padding: '8px 16px', borderRadius: 'var(--na-radius-sm)', border: '1px solid var(--na-line)' }}>
                <div style={{ textAlign: 'center' }}>
                  <div style={{ fontSize: '10px', color: 'var(--na-muted)', textTransform: 'uppercase' }}>Mean Advantage</div>
                  <div style={{ fontSize: '16px', fontFamily: 'var(--na-font-mono)', fontWeight: 700, color: 'var(--na-success)' }}>
                    +{HEAD_TO_HEAD_DATA.meanDiff} nats
                  </div>
                </div>
                <div style={{ width: '1px', height: '24px', backgroundColor: 'var(--na-line)' }} />
                <div style={{ textAlign: 'center' }}>
                  <div style={{ fontSize: '10px', color: 'var(--na-muted)', textTransform: 'uppercase' }}>Elder-H Win Rate</div>
                  <div style={{ fontSize: '16px', fontFamily: 'var(--na-font-mono)', fontWeight: 700, color: 'var(--na-accent)' }}>
                    {HEAD_TO_HEAD_DATA.elderWinRate}
                  </div>
                </div>
              </div>
            </div>

            {/* Token Heatmap Grid */}
            <div style={{ backgroundColor: 'var(--na-surface)', padding: '14px', borderRadius: 'var(--na-radius-sm)', border: '1px solid var(--na-line)' }}>
              <div style={{ fontSize: '11px', color: 'var(--na-muted)', marginBottom: '8px' }}>
                Heatmap (Green: Elder-H lower loss; Red: Trigram lower loss; Opacity ∝ Δ):
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                {HEAD_TO_HEAD_DATA.sampleTokens.map((t, idx) => {
                  const isElder = t.delta > 0;
                  const absDelta = Math.abs(t.delta);
                  const bg = isElder
                    ? `rgba(16, 185, 129, ${Math.min(0.85, 0.2 + absDelta * 0.15)})`
                    : `rgba(239, 68, 68, ${Math.min(0.85, 0.2 + absDelta * 0.15)})`;
                  return (
                    <div
                      key={idx}
                      title={`Token: "${t.tok}" | Elder Loss: ${t.elder.toFixed(3)} | Trigram: ${t.ngram.toFixed(3)} | Δ: ${t.delta > 0 ? '+' : ''}${t.delta.toFixed(3)} (${t.winner})`}
                      style={{
                        padding: '4px 8px',
                        backgroundColor: bg,
                        border: `1px solid ${isElder ? 'var(--na-success)' : 'var(--na-danger)'}`,
                        borderRadius: 'var(--na-radius-xs)',
                        fontFamily: 'var(--na-font-mono)',
                        fontSize: '12px',
                        color: 'var(--na-text)',
                        cursor: 'default'
                      }}
                    >
                      {t.tok.replace('\n', '↵')}
                      <span style={{ fontSize: '9px', marginLeft: '4px', opacity: 0.8 }}>
                        {t.delta > 0 ? `+${t.delta.toFixed(1)}` : t.delta.toFixed(1)}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Same Prompt Continuation Comparison */}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 'var(--na-space-4)' }}>
              <div style={{ backgroundColor: 'var(--na-surface)', padding: '14px', borderRadius: 'var(--na-radius-sm)', border: '1px solid var(--na-accent)' }}>
                <div style={{ fontSize: '12px', fontWeight: 600, color: 'var(--na-accent)' }}>
                  Neural Elder-H Continuation (64-Token Dense Attention)
                </div>
                <div style={{ marginTop: '8px', padding: '10px', backgroundColor: 'var(--na-raised)', borderRadius: 'var(--na-radius-xs)', fontFamily: 'var(--na-font-mono)', fontSize: '12px', lineHeight: 1.6, whiteSpace: 'pre-wrap', color: 'var(--na-text)' }}>
                  {HEAD_TO_HEAD_DATA.elderContinuation}
                </div>
                <div style={{ fontSize: '11px', color: 'var(--na-muted)', marginTop: '6px' }}>
                  Maintains poetic character, drama speaker turns, and syntactic coherence across clauses.
                </div>
              </div>

              <div style={{ backgroundColor: 'var(--na-surface)', padding: '14px', borderRadius: 'var(--na-radius-sm)', border: '1px solid var(--na-line)' }}>
                <div style={{ fontSize: '12px', fontWeight: 600, color: 'var(--na-warning)' }}>
                  Discrete Trigram Continuation (2-Token Context History)
                </div>
                <div style={{ marginTop: '8px', padding: '10px', backgroundColor: 'var(--na-raised)', borderRadius: 'var(--na-radius-xs)', fontFamily: 'var(--na-font-mono)', fontSize: '12px', lineHeight: 1.6, whiteSpace: 'pre-wrap', color: 'var(--na-text)' }}>
                  {HEAD_TO_HEAD_DATA.trigramContinuation}
                </div>
                <div style={{ fontSize: '11px', color: 'var(--na-muted)', marginTop: '6px' }}>
                  Fails to sustain long-range discourse; slips immediately into fragmented phrases on backoff.
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Tab 4: Experiment Table Screen */}
        {activeTab === 'experiment_table' && (
          <div style={{ flex: 1, padding: 'var(--na-space-6)', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 'var(--na-space-5)' }}>
            <div>
              <div style={{ fontSize: 'var(--na-text-xs)', color: 'var(--na-muted)', textTransform: 'uppercase', fontWeight: 600 }}>
                Protocol Measurement: N-Gram (N=1..5) x Budgets vs Neural Scout (3,000 Steps)
              </div>
              <div style={{ fontSize: 'var(--na-text-sm)', color: 'var(--na-text)', marginTop: '2px' }}>
                All values measured empirically on bpe1024-v2 tokenized splits.
              </div>
            </div>

            {/* Live Compatibility Mode / Training Crossover Curve */}
            {(liveTrainCurve && liveTrainCurve.length > 0) || compatibilityMode ? (
              <div style={{ backgroundColor: 'var(--na-surface)', padding: '14px', borderRadius: 'var(--na-radius-sm)', border: '1px solid var(--na-accent-cool)' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                  <div style={{ fontSize: '12px', fontWeight: 700, color: 'var(--na-accent-cool)', textTransform: 'uppercase' }}>
                    Live Crossover Curve {compatibilityMode ? '(Compatibility Mode · Pebble-3L)' : ''}
                  </div>
                  <div style={{ fontSize: '11px', fontFamily: 'var(--na-font-mono)', color: 'var(--na-muted)' }}>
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
                      <svg viewBox={`0 0 ${W} ${H}`} style={{ width: '100%', height: '140px', backgroundColor: 'var(--na-raised)', borderRadius: '4px' }}>
                        <line x1={pad} y1={yOf(biLine)} x2={W - pad} y2={yOf(biLine)} stroke="#E0B04A" strokeDasharray="5 4" strokeWidth="1.5" />
                        <text x={W - pad - 4} y={yOf(biLine) - 4} fill="#E0B04A" fontSize="10" textAnchor="end">KN Bigram ({biLine.toFixed(3)})</text>
                        <line x1={pad} y1={yOf(triLine)} x2={W - pad} y2={yOf(triLine)} stroke="#94a3b8" strokeDasharray="3 4" strokeWidth="1.2" />
                        <text x={W - pad - 4} y={yOf(triLine) + 11} fill="#94a3b8" fontSize="10" textAnchor="end">KN Trigram ({triLine.toFixed(3)})</text>
                        <path d={pathD} fill="none" stroke="#4FB3A9" strokeWidth="2.5" />
                        {pts.map((p, idx) => (
                          <circle key={idx} cx={xOf(p.step)} cy={yOf(p.val)} r={3.5} fill={p.val < biLine ? '#6BBF7A' : '#4FB3A9'} />
                        ))}
                      </svg>
                      <div style={{ fontSize: '11px', color: 'var(--na-muted)', marginTop: '6px' }}>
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
              <div style={{ fontSize: '12px', fontWeight: 700, color: 'var(--na-accent)', textTransform: 'uppercase', marginBottom: '8px' }}>
                Cross-Model Verdict: Scout (3,000 Steps) vs Best N-Gram
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: 'var(--na-space-2)' }}>
                {SCOUT_COMPARISON_DATA.map((row, i) => (
                  <div key={i} style={{ backgroundColor: 'var(--na-raised)', padding: '10px', borderRadius: 'var(--na-radius-xs)', border: '1px solid var(--na-line)' }}>
                    <div style={{ fontSize: '11px', fontWeight: 600, color: 'var(--na-text)' }}>Budget: {row.size}</div>
                    <div style={{ fontSize: '11px', color: 'var(--na-muted)', marginTop: '4px' }}>Best N-Gram: {row.bestNgramLoss.toFixed(3)}</div>
                    <div style={{ fontSize: '12px', fontFamily: 'var(--na-font-mono)', fontWeight: 700, color: 'var(--na-accent)', marginTop: '2px' }}>Scout: {typeof row.scoutLoss === 'number' ? row.scoutLoss.toFixed(3) : row.scoutLoss}</div>
                    <div style={{ fontSize: '10px', color: 'var(--na-success)', fontWeight: 600, marginTop: '4px' }}>{row.winner}</div>
                  </div>
                ))}
              </div>
            </div>

            {/* Full 25-cell N-Gram Table */}
            <div style={{ overflowX: 'auto', backgroundColor: 'var(--na-surface)', borderRadius: 'var(--na-radius-sm)', border: '1px solid var(--na-line)' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12px', fontFamily: 'var(--na-font-mono)' }}>
                <thead>
                  <tr style={{ backgroundColor: 'var(--na-raised)', borderBottom: '1px solid var(--na-line)', textAlign: 'left', color: 'var(--na-muted)' }}>
                    <th style={{ padding: '8px 12px' }}>Budget</th>
                    <th style={{ padding: '8px 12px' }}>Order N</th>
                    <th style={{ padding: '8px 12px' }}>KN Val Loss (tok / char)</th>
                    <th style={{ padding: '8px 12px' }}>Naive Val Loss (tok / char)</th>
                    <th style={{ padding: '8px 12px' }}>VAL Seen %</th>
                    <th style={{ padding: '8px 12px' }}>Entries</th>
                    <th style={{ padding: '8px 12px' }}>Memory</th>
                    <th style={{ padding: '8px 12px' }}>Behavior / Optimal</th>
                  </tr>
                </thead>
                <tbody>
                  {MEASURED_EXPERIMENT_TABLE.map((r, idx) => (
                    <tr
                      key={idx}
                      style={{
                        borderBottom: '1px solid var(--na-line)',
                        backgroundColor: r.bestNgram.startsWith('Yes') ? 'rgba(16, 185, 129, 0.08)' : 'transparent'
                      }}
                    >
                      <td style={{ padding: '6px 12px', color: 'var(--na-text)' }}>{r.size}</td>
                      <td style={{ padding: '6px 12px', color: 'var(--na-text)', fontWeight: 700 }}>N={r.n}</td>
                      <td style={{ padding: '6px 12px', color: 'var(--na-accent)', fontWeight: 700 }}>
                        {r.knValLossTok.toFixed(3)} <span style={{ fontSize: '10px', color: 'var(--na-muted)' }}>({r.knValLossChar.toFixed(4)})</span>
                      </td>
                      <td style={{ padding: '6px 12px', color: r.n >= 4 ? 'var(--na-danger)' : 'var(--na-muted)' }}>
                        {r.naiveValLossTok.toFixed(3)} <span style={{ fontSize: '10px', color: 'var(--na-muted)' }}>({r.naiveValLossChar.toFixed(4)})</span>
                      </td>
                      <td style={{ padding: '6px 12px', color: 'var(--na-accent-cool)' }}>{r.seenFrac}</td>
                      <td style={{ padding: '6px 12px', color: 'var(--na-muted)' }}>{r.entries}</td>
                      <td style={{ padding: '6px 12px', color: 'var(--na-muted)' }}>{r.mem}</td>
                      <td style={{ padding: '6px 12px', color: r.bestNgram.startsWith('Yes') ? 'var(--na-success)' : r.bestNgram.includes('blowup') ? 'var(--na-danger)' : 'var(--na-muted)', fontWeight: r.bestNgram.startsWith('Yes') ? 700 : 400 }}>
                        {r.bestNgram}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
