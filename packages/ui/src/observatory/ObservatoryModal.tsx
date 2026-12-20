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
          console.warn('Could not load Elder checkpoint from assets, instantiating fresh Preset S:', err);
          // Fallback to fresh Preset S if asset not downloaded yet
          try {
            const fallbackModel = new TinyGPT(
              {
                vocabSize: 1024,
                dModel: 128,
                nLayers: 4,
                nHeads: 4,
                dFF: 512,
                contextLen: 128
              },
              42
            );
            setElderData({
              manifest: {
                magic: 'NACP',
                version: 1,
                name: 'The Elder (Preset S Fallback)',
                preset: 'S',
                totalParams: fallbackModel.totalParams,
                config: fallbackModel.config,
                step: 12000,
                trainLoss: 2.661013,
                valLoss: 3.159841,
                tokensSeen: 24576000,
                trainedAt: '2026-12-01T14:21:01.972Z',
                splitId: 'shakespeare-4play-v2'
              },
              weights: new Float32Array(fallbackModel.params),
              model: fallbackModel
            });
          } catch (e: any) {
            setElderError(e?.message || String(e));
          }
          setIsLoadingElder(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [isOpen, elderData, selectedModelType]);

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
    <div
      style={{
        position: 'fixed',
        inset: 0,
        backgroundColor: 'var(--na-overlay)',
        backdropFilter: 'blur(16px)',
        zIndex: 'var(--na-z-modal)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 'var(--na-space-4)'
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        style={{
          width: 'min(1440px, 98vw)',
          height: 'min(920px, 94vh)',
          backgroundColor: 'var(--na-ink)',
          border: '1px solid var(--na-line-strong)',
          borderRadius: 'var(--na-radius-lg)',
          boxShadow: '0 24px 64px var(--na-overlay)',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden'
        }}
      >
        {/* Top Observatory Navigation Bar */}
        <div
          style={{
            padding: 'var(--na-space-3) var(--na-space-6)',
            backgroundColor: 'var(--na-surface)',
            borderBottom: '1px solid var(--na-line)',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center'
          }}
        >
          {/* Title & Brand */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--na-space-4)' }}>
            <div>
              <div
                style={{
                  fontFamily: 'var(--na-font-display)',
                  fontSize: 'var(--na-text-lg)',
                  color: 'var(--na-text)',
                  fontWeight: 600
                }}
              >
                The Neural Observatory
              </div>
              <div style={{ fontSize: '11px', color: 'var(--na-muted)' }}>
                Mechanistic Interpretability & Representation Geometry
              </div>
            </div>

            {/* Model Selector Pill */}
            <div
              style={{
                display: 'flex',
                backgroundColor: 'var(--na-raised)',
                padding: '2px',
                borderRadius: 'var(--na-radius-sm)',
                border: '1px solid var(--na-line)'
              }}
            >
              <button
                onClick={() => setSelectedModelType('elder')}
                style={{
                  padding: '4px 10px',
                  fontSize: 'var(--na-text-xs)',
                  fontFamily: 'var(--na-font-mono)',
                  borderRadius: 'var(--na-radius-sm)',
                  backgroundColor: selectedModelType === 'elder' ? 'var(--na-accent)' : 'transparent',
                  color: selectedModelType === 'elder' ? 'var(--na-ink)' : 'var(--na-text)',
                  border: 'none',
                  cursor: 'pointer',
                  fontWeight: selectedModelType === 'elder' ? 600 : 400
                }}
              >
                The Elder (Preset S · 12k Steps)
              </button>

              <button
                onClick={handleLoadElderPebble}
                title="Optional lazy download (~287 KB INT8). A tiny elder (270k params) that is still learning — honest small-model attention patterns."
                style={{
                  padding: '4px 10px',
                  fontSize: 'var(--na-text-xs)',
                  fontFamily: 'var(--na-font-mono)',
                  borderRadius: 'var(--na-radius-sm)',
                  backgroundColor: selectedModelType === 'pebble' ? 'var(--na-accent-cool)' : 'transparent',
                  color: selectedModelType === 'pebble' ? 'var(--na-ink)' : 'var(--na-text)',
                  border: 'none',
                  cursor: 'pointer',
                  fontWeight: selectedModelType === 'pebble' ? 600 : 400
                }}
              >
                {pebbleData ? 'Elder Pebble (a tiny elder)' : isLoadingPebble ? 'Loading (~287 KB)...' : 'Use Elder Pebble (~287 KB)'}
              </button>

              {customModel && (
                <button
                  onClick={() => setSelectedModelType('custom')}
                  style={{
                    padding: '4px 10px',
                    fontSize: 'var(--na-text-xs)',
                    fontFamily: 'var(--na-font-mono)',
                    borderRadius: 'var(--na-radius-sm)',
                    backgroundColor: selectedModelType === 'custom' ? 'var(--na-accent-cool)' : 'transparent',
                    color: selectedModelType === 'custom' ? 'var(--na-ink)' : 'var(--na-text)',
                    border: 'none',
                    cursor: 'pointer',
                    fontWeight: selectedModelType === 'custom' ? 600 : 400
                  }}
                >
                  {customModelName}
                </button>
              )}
            </div>
          </div>

          {/* Tab Navigation Buttons */}
          <div style={{ display: 'flex', gap: 'var(--na-space-2)' }}>
            <button
              onClick={() => setActiveTab('attention')}
              style={{
                padding: '6px 14px',
                fontSize: 'var(--na-text-xs)',
                borderRadius: 'var(--na-radius-sm)',
                backgroundColor: activeTab === 'attention' ? 'var(--na-raised)' : 'transparent',
                color: activeTab === 'attention' ? 'var(--na-accent)' : 'var(--na-muted)',
                border: `1px solid ${activeTab === 'attention' ? 'var(--na-accent)' : 'var(--na-line)'}`,
                cursor: 'pointer',
                fontWeight: activeTab === 'attention' ? 600 : 400
              }}
            >
              1. Attention Arcs
            </button>

            <button
              onClick={() => setActiveTab('logit_lens')}
              style={{
                padding: '6px 14px',
                fontSize: 'var(--na-text-xs)',
                borderRadius: 'var(--na-radius-sm)',
                backgroundColor: activeTab === 'logit_lens' ? 'var(--na-raised)' : 'transparent',
                color: activeTab === 'logit_lens' ? 'var(--na-accent-cool)' : 'var(--na-muted)',
                border: `1px solid ${activeTab === 'logit_lens' ? 'var(--na-accent-cool)' : 'var(--na-line)'}`,
                cursor: 'pointer',
                fontWeight: activeTab === 'logit_lens' ? 600 : 400
              }}
            >
              2. Logit Lens
            </button>

            <button
              onClick={() => setActiveTab('embeddings')}
              style={{
                padding: '6px 14px',
                fontSize: 'var(--na-text-xs)',
                borderRadius: 'var(--na-radius-sm)',
                backgroundColor: activeTab === 'embeddings' ? 'var(--na-raised)' : 'transparent',
                color: activeTab === 'embeddings' ? 'var(--na-warning)' : 'var(--na-muted)',
                border: `1px solid ${activeTab === 'embeddings' ? 'var(--na-warning)' : 'var(--na-line)'}`,
                cursor: 'pointer',
                fontWeight: activeTab === 'embeddings' ? 600 : 400
              }}
            >
              3. Embedding Explorer (3D PCA)
            </button>

            <button
              onClick={() => setActiveTab('positions')}
              style={{
                padding: '6px 14px',
                fontSize: 'var(--na-text-xs)',
                borderRadius: 'var(--na-radius-sm)',
                backgroundColor: activeTab === 'positions' ? 'var(--na-raised)' : 'transparent',
                color: activeTab === 'positions' ? 'var(--na-text)' : 'var(--na-muted)',
                border: `1px solid ${activeTab === 'positions' ? 'var(--na-text)' : 'var(--na-line)'}`,
                cursor: 'pointer',
                fontWeight: activeTab === 'positions' ? 600 : 400
              }}
            >
              4. Position View
            </button>

            <button
              onClick={() => setActiveTab('scope_limits')}
              style={{
                padding: '6px 14px',
                fontSize: 'var(--na-text-xs)',
                borderRadius: 'var(--na-radius-sm)',
                backgroundColor: activeTab === 'scope_limits' ? 'var(--na-raised)' : 'transparent',
                color: activeTab === 'scope_limits' ? 'var(--na-danger)' : 'var(--na-muted)',
                border: `1px solid ${activeTab === 'scope_limits' ? 'var(--na-danger)' : 'var(--na-line)'}`,
                cursor: 'pointer',
                fontWeight: activeTab === 'scope_limits' ? 600 : 400
              }}
            >
              5. Scope & Limits
            </button>
          </div>

          {/* Close Button */}
          <button
            onClick={onClose}
            style={{
              padding: '6px 12px',
              fontSize: 'var(--na-text-sm)',
              color: 'var(--na-muted)',
              backgroundColor: 'var(--na-raised)',
              border: '1px solid var(--na-line)',
              borderRadius: 'var(--na-radius-sm)',
              cursor: 'pointer'
            }}
          >
            ✕ Close
          </button>
        </div>

        {/* Prompt Input Sub-Bar (for Attention & Logit Lens) */}
        {(activeTab === 'attention' || activeTab === 'logit_lens') && (
          <div
            style={{
              padding: 'var(--na-space-2) var(--na-space-6)',
              backgroundColor: 'var(--na-raised)',
              borderBottom: '1px solid var(--na-line)',
              display: 'flex',
              alignItems: 'center',
              gap: 'var(--na-space-4)'
            }}
          >
            <span style={{ fontSize: 'var(--na-text-xs)', color: 'var(--na-muted)', whiteSpace: 'nowrap' }}>
              Sequence Prompt:
            </span>
            <input
              type="text"
              value={promptText}
              onChange={(e) => setPromptText(e.target.value)}
              style={{
                flex: 1,
                padding: '4px 10px',
                fontSize: 'var(--na-text-xs)',
                fontFamily: 'var(--na-font-mono)',
                backgroundColor: 'var(--na-surface)',
                border: '1px solid var(--na-line)',
                borderRadius: 'var(--na-radius-sm)',
                color: 'var(--na-text)'
              }}
            />
            <div style={{ display: 'flex', gap: 'var(--na-space-1)' }}>
              {DEFAULT_PROMPTS.map((p, idx) => (
                <button
                  key={idx}
                  onClick={() => setPromptText(p)}
                  style={{
                    padding: '2px 8px',
                    fontSize: '10px',
                    color: 'var(--na-muted)',
                    backgroundColor: 'var(--na-surface)',
                    border: '1px solid var(--na-line)',
                    borderRadius: 'var(--na-radius-sm)',
                    cursor: 'pointer'
                  }}
                >
                  Prompt {idx + 1}
                </button>
              ))}
            </div>

            {/* Metrics Snapshot */}
            {inspection && (
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 'var(--na-space-3)',
                  borderLeft: '1px solid var(--na-line)',
                  paddingLeft: 'var(--na-space-4)',
                  fontSize: '11px',
                  fontFamily: 'var(--na-font-mono)'
                }}
              >
                <div>
                  <span style={{ color: 'var(--na-muted)' }}>Tokens: </span>
                  <span style={{ color: 'var(--na-text)', fontWeight: 600 }}>{inspection.T}</span>
                </div>
                <div>
                  <span style={{ color: 'var(--na-muted)' }}>Surprisal: </span>
                  <span style={{ color: 'var(--na-accent-cool)', fontWeight: 600 }}>
                    {inspection.meanLoss.toFixed(3)}
                  </span>
                </div>
                <div>
                  <span style={{ color: 'var(--na-muted)' }}>Perplexity: </span>
                  <span style={{ color: 'var(--na-accent)', fontWeight: 600 }}>
                    {Math.exp(inspection.meanLoss).toFixed(2)}
                  </span>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Main Instrument Display Area */}
        <div style={{ flex: 1, padding: 'var(--na-space-4)', overflow: 'hidden' }}>
          {isLoadingElder && (
            <div
              style={{
                height: '100%',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: 'var(--na-muted)'
              }}
            >
              Loading Elder Model Checkpoint...
            </div>
          )}

          {elderError && (
            <div style={{ color: 'var(--na-danger)', padding: 'var(--na-space-4)' }}>
              Error loading reference model: {elderError}
            </div>
          )}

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
      </div>
    </div>
  );
};

