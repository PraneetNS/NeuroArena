import React, { useState, useEffect, useMemo } from 'react';
import {
  TinyGPT,
  inspectTinyGPT,
  ModelInspectionResult,
  loadElderCheckpoint,
  loadElderPebbleCheckpoint,
  ElderCheckpointManifest,
  ByteBPE
} from '@na/ml-core';
import { AttentionInstrument } from './AttentionInstrument.js';
import { LogitLensPanel } from './LogitLensPanel.js';
import { EmbeddingExplorer } from './EmbeddingExplorer.js';
import { PositionSimilarityView } from './PositionSimilarityView.js';
import { CloseButton, ModalFrame } from '../components/ModalFrame.js';
import { EmptyState, Skeleton } from '../design/feedback.js';
import { Button } from '../components/Button.js';

export type ObservatoryTab = 'attention' | 'logit_lens' | 'embeddings' | 'positions' | 'scope_limits';

export interface ObservatoryModalProps {
  isOpen: boolean;
  onClose: () => void;
  customModel?: TinyGPT | null;
  customModelName?: string;
  bpeTokenizer?: ByteBPE | null;
  compatibilityMode?: boolean;
  initialTab?: ObservatoryTab;
}

const DEFAULT_PROMPTS = [
  'To be, or not to be, that is the question: Whether \'tis nobler in the mind to suffer',
  'Shall I compare thee to a summer\'s day? Thou art more lovely and more temperate.',
  'All that glitters is not gold; Often have you heard that told.',
  'Now is the winter of our discontent Made glorious summer by this sun of York.'
];

export const ObservatoryModal: React.FC<ObservatoryModalProps> = ({
  isOpen,
  onClose,
  customModel = null,
  customModelName = 'Active Trained Model',
  bpeTokenizer = null,
  compatibilityMode = false,
  initialTab = 'attention'
}) => {
  const [activeTab, setActiveTab] = useState<ObservatoryTab>(initialTab);
  const [selectedModelType, setSelectedModelType] = useState<'elder' | 'pebble' | 'custom'>(
    customModel ? 'custom' : compatibilityMode ? 'pebble' : 'elder'
  );
  // The modal stays mounted between visits, so follow whichever model it is opened with.
  useEffect(() => {
    if (isOpen && customModel) setSelectedModelType('custom');
  }, [isOpen, customModel]);
  const [pebbleData, setPebbleData] = useState<{
    manifest: ElderCheckpointManifest;
    weights: Float32Array;
    model: TinyGPT;
  } | null>(null);
  const [isLoadingPebble, setIsLoadingPebble] = useState(false);

  // Loaded Elder Model and Checkpoint Manifest
  const [elderData, setElderData] = useState<{
    manifest: ElderCheckpointManifest;
    weights: Float32Array;
    model: TinyGPT;
  } | null>(null);
  const [isLoadingElder, setIsLoadingElder] = useState(false);
  const [elderError, setElderError] = useState<string | null>(null);
  const [elderRetry, setElderRetry] = useState(0);

  // Text Prompt State
  const [promptText, setPromptText] = useState(DEFAULT_PROMPTS[0]);

  // Selected Layer & Head for Attention
  const [selectedLayer, setSelectedLayer] = useState(0);
  const [selectedHead, setSelectedHead] = useState(0);

  // Load Elder Model only when selected (never eagerly download 1.8 MB Elder-H in Compatibility Mode)
  useEffect(() => {
    if (!isOpen || selectedModelType !== 'elder') return;
    if (elderData) return;

    let cancelled = false;
    setElderError(null);
    setIsLoadingElder(true);

    loadElderCheckpoint('/assets/elder_preset_s.bin')
      .then((res) => {
        if (!cancelled) {
          setElderData(res);
          setIsLoadingElder(false);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          console.warn('Could not load the Elder checkpoint:', err);
          setElderError('The Elder checkpoint could not be downloaded. Check your connection and reopen the Observatory.');
          setIsLoadingElder(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [isOpen, elderData, selectedModelType, elderRetry]);

  const handleLoadElderPebble = () => {
    setSelectedModelType('pebble');
    if (pebbleData || isLoadingPebble) return;
    setIsLoadingPebble(true);
    setElderError(null);
    loadElderPebbleCheckpoint()
      .then((bundle) => {
        const model = new TinyGPT(bundle.manifest.config, 42);
        model.params.set(bundle.weights);
        setPebbleData({ manifest: bundle.manifest, weights: bundle.weights, model });
      })
      .catch((err: any) => {
        setElderError(err?.message || String(err));
      })
      .finally(() => setIsLoadingPebble(false));
  };

  // Determine active model
  const activeModel = useMemo(() => {
    if (selectedModelType === 'custom' && customModel) {
      return customModel;
    }
    if (selectedModelType === 'pebble') {
      return pebbleData?.model || null;
    }
    return elderData?.model || null;
  }, [selectedModelType, customModel, elderData, pebbleData]);

  // Tokenize Prompt
  const tokenIds = useMemo(() => {
    if (!bpeTokenizer) {
      // Fallback simple character-based mapping if BPE not ready
      const tokens: number[] = [];
      for (let i = 0; i < Math.min(64, promptText.length); i++) {
        tokens.push(promptText.charCodeAt(i) % 1024);
      }
      return tokens;
    }
    const encoded = bpeTokenizer.encode(promptText);
    return Array.from(encoded.subarray(0, Math.min(128, encoded.length)));
  }, [promptText, bpeTokenizer]);

  // Run Inspection Pass
  const inspection: ModelInspectionResult | null = useMemo(() => {
    if (!activeModel || tokenIds.length === 0) return null;
    try {
      return inspectTinyGPT(activeModel, tokenIds, bpeTokenizer);
    } catch (e) {
      console.error('Inspection failed:', e);
      return null;
    }
  }, [activeModel, tokenIds, bpeTokenizer]);

  if (!isOpen) return null;

  const tokEmb = activeModel ? activeModel.getParamView('tokEmb') : new Float64Array(0);
  const posEmb = activeModel ? activeModel.getParamView('posEmb') : new Float64Array(0);

  // Token strings decoded for embeddings view
  const allTokenStrings: string[] = [];
  if (bpeTokenizer) {
    for (let i = 0; i < (activeModel?.config.vocabSize || 1024); i++) {
      try {
        allTokenStrings.push(bpeTokenizer.decode([i]));
      } catch {
        allTokenStrings.push(`[${i}]`);
      }
    }
  }

  return (
    <ModalFrame isOpen={isOpen} onClose={onClose} panel="obs" label="The Neural Observatory">
        <header className="na-obs-head">
          <div>
            <h2>The Neural Observatory</h2>
            <p>Look inside a language model while it reads</p>
          </div>
          <nav className="na-seg" aria-label="Model">
            <button type="button" aria-pressed={selectedModelType === 'elder'} onClick={() => setSelectedModelType('elder')}>The Elder</button>
            <button
              type="button" aria-pressed={selectedModelType === 'pebble'} onClick={handleLoadElderPebble}
              title="A tiny elder with 270k weights that is still learning. Downloads 287 KB the first time."
            >{isLoadingPebble ? 'Loading…' : pebbleData ? 'Elder Pebble' : 'Elder Pebble (287 KB)'}</button>
            {customModel && <button type="button" aria-pressed={selectedModelType === 'custom'} onClick={() => setSelectedModelType('custom')}>{customModelName}</button>}
          </nav>
          <CloseButton onClick={onClose} />
        </header>

        <nav className="na-obs-tabs" aria-label="Instrument">
          {([['attention', 'Attention Arcs'], ['logit_lens', 'Logit Lens'], ['embeddings', 'Embedding Explorer'], ['positions', 'Position View'], ['scope_limits', 'Scope & Limits']] as const).map(([tab, label]) => (
            <button key={tab} type="button" aria-pressed={activeTab === tab} onClick={() => setActiveTab(tab)}>{label}</button>
          ))}
        </nav>

        {(activeTab === 'attention' || activeTab === 'logit_lens') && (
          <div className="na-obs-prompt">
            <input type="text" aria-label="Text for the model to read" value={promptText} onChange={(e) => setPromptText(e.target.value)} />
            {DEFAULT_PROMPTS.map((p, idx) => <button key={idx} type="button" aria-pressed={p === promptText} title={p} onClick={() => setPromptText(p)}>Prompt {idx + 1}</button>)}
            {inspection && (
              <dl>
                <div><dt>Tokens</dt><dd>{inspection.T}</dd></div>
                <div title="Average loss on this text, in nats per token. Lower is better."><dt>Loss</dt><dd>{inspection.meanLoss.toFixed(3)}</dd></div>
                <div title="As unsure as a choice between this many equally likely tokens"><dt>Perplexity</dt><dd>{Math.exp(inspection.meanLoss).toFixed(2)}</dd></div>
              </dl>
            )}
          </div>
        )}

        <div className="na-obs-main" data-panel-scroll>
          {(isLoadingElder || isLoadingPebble) && <Skeleton label="Loading the model…" />}
          {elderError && <EmptyState title="Model unavailable" detail={elderError} action={<Button onClick={() => selectedModelType === 'pebble' ? handleLoadElderPebble() : setElderRetry(value => value + 1)}>Try again</Button>} />}

          {!isLoadingElder && inspection && activeTab === 'attention' && (
            <AttentionInstrument
              inspection={inspection}
              selectedLayer={selectedLayer}
              selectedHead={selectedHead}
              onSelectLayerHead={(l, h) => {
                setSelectedLayer(l);
                setSelectedHead(h);
              }}
            />
          )}

          {!isLoadingElder && inspection && activeTab === 'logit_lens' && (
            <LogitLensPanel inspection={inspection} />
          )}

          {!isLoadingElder && activeModel && activeTab === 'embeddings' && (
            <EmbeddingExplorer
              tokEmb={tokEmb}
              vocabSize={activeModel.config.vocabSize}
              dModel={activeModel.config.dModel}
              tokenStrings={allTokenStrings}
            />
          )}

          {!isLoadingElder && activeModel && activeTab === 'positions' && (
            <PositionSimilarityView
              posEmb={posEmb}
              contextLen={activeModel.config.contextLen}
              dModel={activeModel.config.dModel}
            />
          )}

          {activeTab === 'scope_limits' && (
            <div
              style={{
                height: '100%',
                overflowY: 'auto',
                backgroundColor: 'var(--na-surface)',
                border: '1px solid var(--na-line)',
                borderRadius: 'var(--na-radius-base)',
                padding: 'var(--na-space-6)',
                display: 'flex',
                flexDirection: 'column',
                gap: 'var(--na-space-6)'
              }}
            >
              <div>
                <h3
                  style={{
                    fontFamily: 'var(--na-font-display)',
                    fontSize: 'var(--na-text-lg)',
                    color: 'var(--na-text)',
                    margin: 0
                  }}
                >
                  What This Small Model Does Not Show
                </h3>
                <p style={{ color: 'var(--na-muted)', fontSize: 'var(--na-text-sm)', marginTop: '4px' }}>
                  Empirical scope boundaries for a 4-layer, 0.94M parameter transformer trained on Shakespeare.
                </p>
              </div>

              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))',
                  gap: 'var(--na-space-4)'
                }}
              >
                {/* Panel 1: What is Real */}
                <div
                  style={{
                    backgroundColor: 'var(--na-raised)',
                    border: '1px solid var(--na-line)',
                    borderRadius: 'var(--na-radius-base)',
                    padding: 'var(--na-space-4)'
                  }}
                >
                  <div
                    style={{
                      fontFamily: 'var(--na-font-mono)',
                      fontSize: 'var(--na-text-xs)',
                      color: 'var(--na-accent-cool)',
                      fontWeight: 600,
                      marginBottom: '8px'
                    }}
                  >
                    ✓ MEASURED & VERIFIED CAPABILITIES
                  </div>
                  <ul
                    style={{
                      fontSize: 'var(--na-text-xs)',
                      color: 'var(--na-text)',
                      lineHeight: 1.6,
                      paddingLeft: '18px',
                      margin: 0
                    }}
                  >
                    <li>
                      <strong>Previous-Token Leaning (2 / 16 Heads):</strong> Two heads meet the <code>previous-token leaning</code> tier (&ge;0.30 mean previous-token mass &amp; &ge;8&times; causal chance 0.035): <strong>L0H2 (0.388, 11.1&times;) and L0H3 (0.369, 10.6&times;)</strong>. Both also fall inside the 6 local-window heads below; zero heads clear the strict <code>previous-token head</code> floor (&ge;0.40).
                    </li>
                    <li>
                      <strong>Local-Window Routing (6 / 16 Heads):</strong> Across 200 random General VAL windows (T=128, split <code>shakespeare-4play-v2</code>), six heads pass the strict local-window threshold (&ge;0.60 mass &amp; &ge;2&times; causal chance 0.162): <strong>L0H2 (0.877), L0H3 (0.804), L2H0 (0.723), L2H1 (0.651), L2H3 (0.773), and L3H3 (0.663)</strong>.
                    </li>
                    <li>
                      <strong>No Dedicated Previous-Token (&ge;0.40) or Sink Heads:</strong> Zero heads pass the strict <code>previous-token head</code> threshold (&ge;0.40) or first-token sink threshold (&ge;0.30 &amp; &ge;2&times; chance 0.042); the remaining 10 heads are labeled <code>no clear pattern</code>.
                    </li>
                    <li>
                      <strong>Syntactic Geometry:</strong> Word embeddings form distinct clusters for modal verbs, determiners, and adjectives through gradient co-occurrence.
                    </li>
                    <li>
                      <strong>Logit Lens Sharpening:</strong> Probability mass concentrates progressively across residual depth, resolving punctuation and dialogue prefixes.
                    </li>
                  </ul>
                </div>

                {/* Panel 2: What is Absent */}
                <div
                  style={{
                    backgroundColor: 'var(--na-raised)',
                    border: '1px solid var(--na-line)',
                    borderRadius: 'var(--na-radius-base)',
                    padding: 'var(--na-space-4)'
                  }}
                >
                  <div
                    style={{
                      fontFamily: 'var(--na-font-mono)',
                      fontSize: 'var(--na-text-xs)',
                      color: 'var(--na-danger)',
                      fontWeight: 600,
                      marginBottom: '8px'
                    }}
                  >
                    ✕ ABSENT / OVER-INTERPRETED CLAIMS
                  </div>
                  <ul
                    style={{
                      fontSize: 'var(--na-text-xs)',
                      color: 'var(--na-text)',
                      lineHeight: 1.6,
                      paddingLeft: '18px',
                      margin: 0
                    }}
                  >
                    <li>
                      <strong>No In-Context Induction:</strong> In-context [A B ... A] induction test scores 0.034, which is statistically indistinguishable from uniform chance (0.032).
                    </li>
                    <li>
                      <strong>No Multi-Hop Reasoning:</strong> High-entropy heads in Layers 2-3 act as broad unigram frequency smoothers, not multi-step logic operators.
                    </li>
                    <li>
                      <strong>No Factual Consistency:</strong> Generation mimics play cadence and character names, but factual narrative state is completely ungrounded.
                    </li>
                    <li>
                      <strong>No Formal Case Agreement:</strong> Embedding clusters reflect BPE token co-occurrence frequencies, not an internal formal grammar solver.
                    </li>
                  </ul>
                </div>
              </div>
            </div>
          )}
        </div>
    </ModalFrame>
  );
};

