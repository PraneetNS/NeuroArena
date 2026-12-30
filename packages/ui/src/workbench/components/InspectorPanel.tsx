import React from 'react';
import * as m from 'motion/react-m';
import {
  countModelParams,
  getTrainingBudget,
  MODEL_PRESETS,
  ModelPresetId,
  resolveTrainerOverride,
  selectEffectiveTrainerBackend
} from '@na/ml-core';
import { formatLeakQuestSummary, LeakQuestState } from '@na/game-core';
import { GraphNode as GraphNodeType, NodeKind, VerdictQuota, VerdictRecord } from '../types.js';
import { Button } from '../../components/Button.js';
import { Slider } from '../../components/Slider.js';
import { Toggle } from '../../components/Toggle.js';
import { NumberField } from '../../components/NumberField.js';
import { Badge } from '../../components/Badge.js';
import { getGapSymbol } from '../../components/badgeSymbols.js';
import { revealResult } from '../../design/motion.js';
import { spring } from '../../motion/index.js';
import {
  DatasetIcon,
  CleanIcon,
  TokenIcon,
  ModelIcon,
  TrainIcon,
  EvaluateIcon
} from '../../icons/index.js';

export interface InspectorPanelProps {
  node: GraphNodeType | null;
  onUpdateNodeData: (id: string, newData: any) => void;
  onClose: () => void;
  onOpenCodex: (node: GraphNodeType) => void;
  onOpenObservatory?: (node?: GraphNodeType) => void;
  onRequestVerdict?: () => Promise<void>;
  verdictQuota?: VerdictQuota;
  latestVerdict?: VerdictRecord | null;
  isVerdictLoading?: boolean;
  leakQuestState?: LeakQuestState | null;
}

/** Reads out a verdict: sealed test, validation, then the gap between them lands. */
const VerdictCard: React.FC<React.HTMLAttributes<HTMLDivElement>> = (props) => {
  const card = React.useRef<HTMLDivElement>(null);
  React.useLayoutEffect(() => revealResult([...card.current!.children].slice(0, 3)), []);
  return <div ref={card} {...props} />;
};

export const InspectorPanel: React.FC<InspectorPanelProps> = ({
  node,
  onUpdateNodeData,
  onClose,
  onOpenCodex,
  onOpenObservatory,
  onRequestVerdict,
  verdictQuota,
  latestVerdict,
  isVerdictLoading,
  leakQuestState
}) => {
  if (!node) {
    return (
      <aside className="na-workbench-inspector is-collapsed" aria-label="Inspector Panel" />
    );
  }

  const data = node.data as any;

  const update = (patch: Record<string, any>) => {
    onUpdateNodeData(node.id, { ...data, ...patch });
  };

  /** A change to the model's shape. The weights are counted again, so every number on screen stays true. */
  const updateShape = (patch: Record<string, any>) => {
    const next = { ...data, preset: 'Custom', ...patch };
    const paramCount = countModelParams(next);
    // The same estimate the runtime makes: weights with their optimizer state, plus activations.
    const estimatedMemoryMB = Number(((paramCount * 16 + 64 * next.contextLen * next.dModel * next.nLayers) / 2 ** 20).toFixed(1));
    update({ ...next, paramCount, estimatedMemoryMB, tokensPerParam: (data.totalTokens ?? 0) / paramCount });
  };

  const getNodeIcon = (kind: NodeKind) => {
    switch (kind) {
      case 'dataset': return <DatasetIcon size={18} />;
      case 'cleaner': return <CleanIcon size={18} />;
      case 'tokenizer': return <TokenIcon size={18} />;
      case 'model': return <ModelIcon size={18} />;
      case 'trainer': return <TrainIcon size={18} />;
      case 'evaluator': return <EvaluateIcon size={18} />;
    }
  };

  const renderSignalRow = (label: string, stat?: { min: number; mean: number; max: number; histogram: number[] }, unit = '') => {
    if (!stat) return null;
    const maxVal = Math.max(...stat.histogram, 1);
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: '3px', fontSize: 'var(--na-text-xs)', fontFamily: 'var(--na-font-mono)' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', color: 'var(--na-text)' }}>
          <span>{label}</span>
          <span style={{ color: 'var(--na-muted)' }}>
            μ={stat.mean.toFixed(2)}{unit} [{stat.min.toFixed(2)} - {stat.max.toFixed(2)}]
          </span>
        </div>
        {/* 5-bar sparkline histogram */}
        <div style={{ display: 'flex', height: '14px', gap: '2px', alignItems: 'flex-end', backgroundColor: 'var(--na-ink)', padding: '2px', borderRadius: 'var(--na-radius-sm)' }}>
          {stat.histogram.map((count, idx) => {
            const h = Math.max(15, Math.round((count / maxVal) * 100));
            return (
              <div
                key={idx}
                style={{
                  flex: 1,
                  height: `${h}%`,
                  backgroundColor: 'var(--na-accent-cool)',
                  borderRadius: 'var(--na-radius-sm)',
                  opacity: 0.7 + (idx * 0.06)
                }}
                title={`Bin ${idx + 1}: ${count}`}
              />
            );
          })}
        </div>
      </div>
    );
  };

  return (
    <m.aside className="na-workbench-inspector" aria-label="Inspector Panel" initial={{ x: 48, opacity: 0 }} animate={{ x: 0, opacity: 1 }} transition={spring.panel}>
      {/* Inspector Header */}
      <div className="na-panel__header">
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <span style={{ color: 'var(--na-accent)' }}>{getNodeIcon(node.kind)}</span>
          <span className="na-panel__title">{node.title} Inspector</span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => onOpenCodex(node)}
            title="Read documentation"
          >
            ?
          </Button>
          <Button variant="ghost" size="sm" onClick={onClose} aria-label="Close inspector">
            ✕
          </Button>
        </div>
      </div>

      {/* Inspector Body Content */}
      <div className="na-inspector-content">
        {/* Status and Type Badges */}
        <div style={{ display: 'flex', gap: '8px', alignItems: 'center', marginBottom: '14px' }}>
          <Badge variant="neutral">ID: {node.id}</Badge>
          <Badge variant={node.state === 'ready' ? 'success' : node.state === 'running' ? 'accent' : node.state === 'error' ? 'danger' : 'warning'} dot>
            {node.state.toUpperCase()}
          </Badge>
          {node.state === 'stale' && <Badge variant="warning">STALE</Badge>}
        </div>

        {/* 1. DATASET INSPECTOR */}
        {node.kind === 'dataset' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
            <div style={{ backgroundColor: 'var(--na-raised)', padding: '10px', borderRadius: 'var(--na-radius-base)', border: '1px solid var(--na-line)' }}>
              <div style={{ fontSize: 'var(--na-text-xs)', color: 'var(--na-muted)', marginBottom: '6px' }}>
                VAULT KEPT SHARDS
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px', fontFamily: 'var(--na-font-mono)' }}>
                <div>
                  <div style={{ fontSize: 'var(--na-text-xs)', color: 'var(--na-muted)' }}>Kept Shards</div>
                  <div style={{ fontSize: 'var(--na-text-base)', color: 'var(--na-accent)', fontWeight: 600 }}>
                    {data.shardCount ?? data.sampleCount ?? 0}
                  </div>
                </div>
                <div>
                  <div style={{ fontSize: 'var(--na-text-xs)', color: 'var(--na-muted)' }}>Token Count</div>
                  <div style={{ fontSize: 'var(--na-text-base)', color: 'var(--na-accent-cool)', fontWeight: 600 }}>
                    {(data.tokenCount ?? 0).toLocaleString()}
                  </div>
                </div>
              </div>
            </div>

            <div>
              <div style={{ fontSize: 'var(--na-text-xs)', color: 'var(--na-muted)', marginBottom: '4px' }}>DATASET FINGERPRINT</div>
              <div
                style={{
                  backgroundColor: 'var(--na-ink)',
                  padding: '6px 10px',
                  borderRadius: 'var(--na-radius-base)',
                  border: '1px solid var(--na-line)',
                  fontFamily: 'var(--na-font-mono)',
                  fontSize: 'var(--na-text-xs)',
                  color: 'var(--na-accent-cool)',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap'
                }}
                title={data.datasetFingerprint}
              >
                {data.datasetFingerprint || 'sha256:calculating...'}
              </div>
            </div>

            <div style={{ backgroundColor: 'var(--na-raised)', padding: '10px', borderRadius: 'var(--na-radius-base)', border: '1px solid var(--na-line)' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
                <span style={{ fontSize: 'var(--na-text-xs)', color: 'var(--na-muted)' }}>Duplicate Estimate (3-gram hash):</span>
                <span style={{ fontFamily: 'var(--na-font-mono)', fontSize: 'var(--na-text-xs)', fontWeight: 600, color: (data.duplicateEstimate ?? 0) > 0.15 ? 'var(--na-warning)' : 'var(--na-text)' }}>
                  {(((data.duplicateEstimate ?? data.duplicateRate ?? 0)) * 100).toFixed(1)}%
                </span>
              </div>
              <div style={{ height: '4px', backgroundColor: 'var(--na-line)', borderRadius: 'var(--na-radius-sm)', overflow: 'hidden' }}>
                <div
                  style={{
                    height: '100%',
                    width: `${Math.min(100, (data.duplicateEstimate ?? 0) * 100)}%`,
                    backgroundColor: (data.duplicateEstimate ?? 0) > 0.15 ? '#f59e0b' : '#A78BFA'
                  }}
                />
              </div>
            </div>

            {/* Lens Signal Histograms */}
            <div>
              <div style={{ fontSize: 'var(--na-text-xs)', color: 'var(--na-muted)', marginBottom: '8px' }}>
                LENS SIGNAL HISTOGRAMS (MEASURED SIGNALS)
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                {data.signalDistribution?.dictionaryHitRate && renderSignalRow('Dictionary Hit Rate', data.signalDistribution.dictionaryHitRate)}
                {data.signalDistribution?.nonAlphaRatio && renderSignalRow('Non-Alpha Ratio', data.signalDistribution.nonAlphaRatio)}
                {data.signalDistribution?.uppercaseRatio && renderSignalRow('Uppercase Ratio', data.signalDistribution.uppercaseRatio)}
                {data.signalDistribution?.meanWordLength && renderSignalRow('Mean Word Length', data.signalDistribution.meanWordLength, ' chars')}
                {data.signalDistribution?.repetitionRatio && renderSignalRow('Repetition Ratio', data.signalDistribution.repetitionRatio)}
                {data.signalDistribution?.whitespaceRatio && renderSignalRow('Whitespace Ratio', data.signalDistribution.whitespaceRatio)}
              </div>
            </div>
          </div>
        )}

        {/* 2. CLEANER INSPECTOR */}
        {node.kind === 'cleaner' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
            <div style={{ backgroundColor: 'var(--na-raised)', padding: '10px', borderRadius: 'var(--na-radius-base)', border: '1px solid var(--na-line)' }}>
              <div style={{ fontSize: 'var(--na-text-xs)', color: 'var(--na-muted)', marginBottom: '4px' }}>
                CLEANER RETENTION IMPACT
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontFamily: 'var(--na-font-mono)', fontSize: 'var(--na-text-sm)' }}>
                <span>Before: <strong>{data.beforeCount ?? 0}</strong></span>
                <span>After: <strong style={{ color: 'var(--na-accent-cool)' }}>{data.afterCount ?? 0}</strong></span>
              </div>
              <div style={{ fontSize: 'var(--na-text-xs)', color: 'var(--na-muted)', marginTop: '4px' }}>
                Removed: {Math.max(0, (data.beforeCount ?? 0) - (data.afterCount ?? 0))} shards ({data.beforeCount ? (((data.beforeCount - data.afterCount) / data.beforeCount) * 100).toFixed(1) : 0}%)
              </div>
              <div style={{ fontSize: 'var(--na-text-xs)', color: 'var(--na-warning)', marginTop: '6px', fontStyle: 'italic', lineHeight: 1.3 }}>
                Note: Filters act on measured signals; some bad shards survive and some clean shards are removed as intended.
              </div>
            </div>

            {/* Threshold Sliders */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              <Slider
                label="Near-Dedupe Shingle Threshold"
                value={Math.round((data.nearDedupeThreshold ?? 0.20) * 100)}
                min={5}
                max={60}
                unit="%"
                onChange={(val) => update({ nearDedupeThreshold: val / 100 })}
              />

              <Slider
                label="Min Dictionary Hit Rate"
                value={Math.round((data.minDictionaryHitRate ?? 0.60) * 100)}
                min={0}
                max={95}
                unit="%"
                onChange={(val) => update({ minDictionaryHitRate: val / 100 })}
              />

              <Slider
                label="Max Non-Alpha Ratio"
                value={Math.round((data.maxNonAlphaRatio ?? 0.25) * 100)}
                min={5}
                max={60}
                unit="%"
                onChange={(val) => update({ maxNonAlphaRatio: val / 100 })}
              />

              <Slider
                label="Max Uppercase Ratio"
                value={Math.round((data.maxUppercaseRatio ?? 0.20) * 100)}
                min={5}
                max={60}
                unit="%"
                onChange={(val) => update({ maxUppercaseRatio: val / 100 })}
              />

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                <div>
                  <div style={{ fontSize: 'var(--na-text-xs)', color: 'var(--na-muted)', marginBottom: '3px' }}>Min Chars</div>
                  <NumberField
                    value={data.minTextLength ?? 400}
                    min={100}
                    max={2000}
                    step={100}
                    onChange={(val) => update({ minTextLength: val })}
                  />
                </div>
                <div>
                  <div style={{ fontSize: 'var(--na-text-xs)', color: 'var(--na-muted)', marginBottom: '3px' }}>Max Chars</div>
                  <NumberField
                    value={data.maxTextLength ?? 4500}
                    min={1000}
                    max={10000}
                    step={500}
                    onChange={(val) => update({ maxTextLength: val })}
                  />
                </div>
              </div>
            </div>

            {/* Before / After Signal Comparison */}
            {data.afterSignals && (
              <div>
                <div style={{ fontSize: 'var(--na-text-xs)', color: 'var(--na-muted)', marginBottom: '6px' }}>
                  POST-CLEANING SIGNAL HISTOGRAMS
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  {data.afterSignals.dictionaryHitRate && renderSignalRow('Cleaned Dict Hit Rate', data.afterSignals.dictionaryHitRate)}
                  {data.afterSignals.nonAlphaRatio && renderSignalRow('Cleaned Non-Alpha Ratio', data.afterSignals.nonAlphaRatio)}
                  {data.afterSignals.uppercaseRatio && renderSignalRow('Cleaned Uppercase Ratio', data.afterSignals.uppercaseRatio)}
                </div>
              </div>
            )}
          </div>
        )}

        {/* 3. TOKENIZER INSPECTOR */}
        {node.kind === 'tokenizer' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
            {/* Locked Shipped Tokenizer Status */}
            <div style={{ backgroundColor: 'var(--na-raised)', padding: '10px', borderRadius: 'var(--na-radius-base)', border: '1px solid var(--na-line)' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
                <span style={{ fontSize: 'var(--na-text-xs)', color: 'var(--na-muted)', textTransform: 'uppercase' }}>
                  Active Vocabulary
                </span>
                <Badge variant={data.mode === 'custom' ? 'warning' : 'accent-cool'}>
                  {data.mode === 'custom' ? 'CUSTOM (ADVANCED)' : 'FIXED · TUTORIAL / FEN'}
                </Badge>
              </div>
              <div style={{ fontSize: 'var(--na-text-xs)', fontFamily: 'var(--na-font-mono)', color: 'var(--na-text)', fontWeight: 600 }}>
                {data.mode === 'custom'
                  ? (data.label || `Custom ByteBPE (${data.vocabSize || 1024} tokens)`)
                  : 'bpe1024-v2 (trained on Shakespeare)'}
              </div>
              <div style={{ fontSize: 'var(--na-text-xs)', color: 'var(--na-muted)', marginTop: '4px', lineHeight: 1.35 }}>
                {data.mode === 'custom'
                  ? 'Custom tokenizer re-tokenises General VAL and recomputes every gate with this vocabulary. All cross-tokenizer comparisons use nats/char.'
                  : 'Locked to the shipped bpe1024-v2 vocabulary so Vault, Loom, Workbench, General VAL, and Elder-H share identical token IDs.'}
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
              <div style={{ backgroundColor: 'var(--na-raised)', padding: '8px', borderRadius: 'var(--na-radius-base)', border: '1px solid var(--na-line)' }}>
                <div style={{ fontSize: 'var(--na-text-xs)', color: 'var(--na-muted)' }}>Vocab / Compression</div>
                <div style={{ fontSize: 'var(--na-text-sm)', fontFamily: 'var(--na-font-mono)', color: 'var(--na-accent)', fontWeight: 600 }}>
                  {data.vocabSize || 1024} · {(data.charsPerTokenVal ?? data.compressionRatio ?? 2.31).toFixed(2)} ch/tok
                </div>
              </div>
              <div style={{ backgroundColor: 'var(--na-raised)', padding: '8px', borderRadius: 'var(--na-radius-base)', border: '1px solid var(--na-line)' }}>
                <div style={{ fontSize: 'var(--na-text-xs)', color: 'var(--na-muted)' }}>Tokenizer ID</div>
                <div style={{ fontSize: 'var(--na-text-xs)', fontFamily: 'var(--na-font-mono)', color: 'var(--na-success)', fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  {data.tokenizerId || 'bpe1024-v2'}
                </div>
              </div>
            </div>

            {/* Advanced: Custom Tokenizer Option */}
            <div style={{ backgroundColor: 'var(--na-surface)', padding: '10px', borderRadius: 'var(--na-radius-base)', border: '1px dashed var(--na-line)' }}>
              <Toggle
                label="Advanced: Custom Tokenizer (re-tokenises General VAL & gates)"
                checked={data.mode === 'custom'}
                onChange={(checked) =>
                  update({
                    mode: checked ? 'custom' : 'shipped',
                    vocabSize: checked ? (data.vocabSize || 1024) : 1024,
                    tokenizerId: checked ? 'custom-pending' : 'bpe1024-v2',
                    label: checked ? `Custom ByteBPE (${data.vocabSize || 1024})` : 'bpe1024-v2 (trained on Shakespeare)',
                    isTrained: !checked
                  })
                }
              />

              {data.mode === 'custom' && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', marginTop: '10px' }}>
                  <Slider
                    label="Custom BPE Vocabulary Size"
                    value={data.vocabSize || 1024}
                    min={256}
                    max={2048}
                    step={128}
                    unit=" tokens"
                    onChange={(val) => update({ vocabSize: val, isTrained: false })}
                  />
                  <Button
                    variant="secondary"
                    onClick={() => update({ isTrained: true })}
                    style={{ width: '100%', padding: '6px' }}
                  >
                    Retrain Custom ByteBPE & Recompute Gates (nats/char)
                  </Button>
                </div>
              )}
            </div>

            {data.recomputedGates && (
              <div style={{ backgroundColor: 'var(--na-raised)', padding: '8px', borderRadius: 'var(--na-radius-base)', border: '1px solid var(--na-line)', fontSize: 'var(--na-text-xs)', fontFamily: 'var(--na-font-mono)' }}>
                <div style={{ fontSize: 'var(--na-text-xs)', color: 'var(--na-muted)', marginBottom: '4px' }}>
                  RECOMPUTED VAULT GATES ({data.recomputedGates.tokenizerId})
                </div>
                <div>Bigram:  {data.recomputedGates.bigramTok.toFixed(4)} /tok ({data.recomputedGates.bigramChar.toFixed(4)} /char)</div>
                <div>Trigram: {data.recomputedGates.trigramTok.toFixed(4)} /tok ({data.recomputedGates.trigramChar.toFixed(4)} /char)</div>
              </div>
            )}

            <div>
              <div style={{ fontSize: 'var(--na-text-xs)', color: 'var(--na-muted)', marginBottom: '6px' }}>
                LIVE TOKENIZATION PREVIEW
              </div>
              <input
                type="text"
                value={data.sampleInputText || 'To be, or not to be'}
                onChange={(e) => update({ sampleInputText: e.target.value })}
                className="na-focusable"
                style={{
                  width: '100%',
                  padding: '6px 10px',
                  backgroundColor: 'var(--na-ink)',
                  border: '1px solid var(--na-line)',
                  borderRadius: 'var(--na-radius-base)',
                  color: 'var(--na-text)',
                  fontSize: 'var(--na-text-xs)',
                  fontFamily: 'var(--na-font-mono)',
                  boxSizing: 'border-box'
                }}
              />
            </div>

            {/* Colored Token Spans */}
            <div
              style={{
                display: 'flex',
                flexWrap: 'wrap',
                gap: '4px',
                padding: '8px',
                backgroundColor: 'var(--na-surface)',
                borderRadius: 'var(--na-radius-base)',
                border: '1px solid var(--na-line)',
                minHeight: '48px'
              }}
            >
              {data.tokenSpans && data.tokenSpans.length > 0 ? (
                data.tokenSpans.map((span: { text: string; id: number; color: string }, idx: number) => (
                  <span
                    key={idx}
                    title={`Token ID: ${span.id}`}
                    style={{
                      padding: '2px 6px',
                      backgroundColor: 'rgba(255,255,255,0.06)',
                      borderBottom: `2px solid ${span.color}`,
                      borderRadius: 'var(--na-radius-sm)',
                      fontFamily: 'var(--na-font-mono)',
                      fontSize: 'var(--na-text-xs)',
                      color: 'var(--na-text)'
                    }}
                  >
                    {span.text}
                  </span>
                ))
              ) : (
                (data.sampleInputText || 'Shall I compare thee to a summer day')
                  .split(/(\s+|(?=[A-Z\-\.]))/)
                  .filter(Boolean)
                  .map((token: string, idx: number) => {
                    const colors = ['#A78BFA', '#22D3EE', '#B48EE0', '#34D399', '#67E8F9'];
                    return (
                      <span
                        key={idx}
                        style={{
                          padding: '2px 6px',
                          backgroundColor: 'rgba(255,255,255,0.06)',
                          borderBottom: `2px solid ${colors[idx % colors.length]}`,
                          borderRadius: 'var(--na-radius-sm)',
                          fontFamily: 'var(--na-font-mono)',
                          fontSize: 'var(--na-text-xs)'
                        }}
                      >
                        {token}
                      </span>
                    );
                  })
              )}
            </div>
          </div>
        )}

        {/* 4. MODEL INSPECTOR */}
        {node.kind === 'model' && (() => {
          const hasWebGpu = typeof navigator !== 'undefined' && !!(navigator as any).gpu;
          const effectiveBackend = selectEffectiveTrainerBackend(
            hasWebGpu ? 'webgpu' : 'cpu-wasm',
            resolveTrainerOverride()
          );
          const budget = getTrainingBudget(effectiveBackend, 'medium');
          const presets: Array<ModelPresetId | 'Custom'> = ['Spark', 'Pebble', 'C', 'Scout', 'S', 'M', 'Custom'];
          return (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
            {effectiveBackend === 'cpu-wasm' && (
              <div
                style={{
                  background: 'rgba(217, 160, 74, 0.12)',
                  border: '1px solid rgba(217, 160, 74, 0.4)',
                  borderRadius: 'var(--na-radius-md)',
                  padding: '8px 10px',
                  fontSize: 'var(--na-text-xs)',
                  color: 'var(--na-text)',
                  lineHeight: 1.45
                }}
              >
                <div style={{ fontWeight: 600, color: '#D9A04A', marginBottom: '2px' }}>
                  Compatibility Mode (CPU/WASM SIMD128)
                </div>
                <div>
                  WebGPU is unavailable or overridden. Smaller presets (<strong>{budget.defaultPreset}</strong>) run in a background worker; estimated Beat-5 run: <strong>~{Math.round(budget.estimatedRunSec / 60)} min ({budget.estimatedRunSec}s)</strong>.
                </div>
              </div>
            )}
            <div>
              <div style={{ fontSize: 'var(--na-text-xs)', color: 'var(--na-muted)', marginBottom: '6px' }}>
                ARCHITECTURE PRESET
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px' }}>
                {presets.map((p) => {
                  const lockReason = p !== 'Custom' ? budget.lockedPresets[p] : undefined;
                  const isLocked = Boolean(lockReason);
                  return (
                    <Button
                      key={p}
                      variant={data.preset === p ? 'primary' : 'secondary'}
                      size="sm"
                      disabled={isLocked}
                      title={lockReason || (p !== 'Custom' ? MODEL_PRESETS[p].description : 'Custom dimensions')}
                      style={{ flex: '1 1 30%', opacity: isLocked ? 0.45 : 1 }}
                      onClick={() => {
                        if (isLocked) return;
                        if (p !== 'Custom') {
                          const def = MODEL_PRESETS[p];
                          updateShape({
                            preset: p,
                            dModel: def.config.dModel,
                            nLayers: def.config.nLayers,
                            nHeads: def.config.nHeads,
                            dFF: def.config.dFF,
                            contextLen: def.config.contextLen
                          });
                        } else {
                          update({ preset: 'Custom' });
                        }
                      }}
                    >
                      {isLocked ? `${p} 🔒` : p}
                    </Button>
                  );
                })}
              </div>
              {Object.keys(budget.lockedPresets).length > 0 && (
                <div style={{ marginTop: '6px', fontSize: 'var(--na-text-xs)', color: 'var(--na-muted)', lineHeight: 1.4 }}>
                  {Object.entries(budget.lockedPresets).map(([k, reason]) => (
                    <div key={k}>• <strong>{k}</strong>: {reason}</div>
                  ))}
                </div>
              )}
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
              <div>
                <div className="na-field-label">Width <span>dModel</span></div>
                <NumberField
                  label="Width (dModel)"
                  value={data.dModel || 64}
                  min={32}
                  max={512}
                  step={32}
                  // The feed-forward layer keeps its proportion to the width, usually four times.
                  onChange={(val) => updateShape({ dModel: val, dFF: Math.round((val * (data.dFF || 4 * data.dModel)) / data.dModel) })}
                />
              </div>
              <div>
                <div className="na-field-label">Layers <span>nLayers</span></div>
                <NumberField
                  label="Layers (nLayers)"
                  value={data.nLayers || 2}
                  min={1}
                  max={12}
                  step={1}
                  onChange={(val) => updateShape({ nLayers: Math.round(val) })}
                />
              </div>
              <div>
                <div className="na-field-label">Heads <span>nHeads</span></div>
                <NumberField
                  label="Heads (nHeads)"
                  value={data.nHeads || 2}
                  min={1}
                  max={8}
                  step={1}
                  onChange={(val) => updateShape({ nHeads: Math.round(val) })}
                />
              </div>
              <div>
                <div className="na-field-label">Reads at once <span>contextLen</span></div>
                <NumberField
                  label="Tokens read at once (contextLen)"
                  value={data.contextLen || 64}
                  min={32}
                  max={512}
                  step={32}
                  onChange={(val) => updateShape({ contextLen: Math.round(val) })}
                />
              </div>
            </div>

            {data.dModel % data.nHeads !== 0 && (
              <p className="na-inspector-warning" role="alert">
                A width of {data.dModel} cannot be shared equally between {data.nHeads} heads. Change one of them before you train.
              </p>
            )}

            {/* Parameters & VRAM */}
            <div style={{ backgroundColor: 'var(--na-raised)', padding: '10px', borderRadius: 'var(--na-radius-base)', border: '1px solid var(--na-line)' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '4px' }}>
                <span style={{ fontSize: 'var(--na-text-xs)', color: 'var(--na-muted)' }}>Parameter Count:</span>
                <span style={{ fontFamily: 'var(--na-font-mono)', color: 'var(--na-accent)', fontWeight: 600 }}>
                  {(data.paramCount || 0).toLocaleString('en-US')}
                </span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span style={{ fontSize: 'var(--na-text-xs)', color: 'var(--na-muted)' }}>Estimated VRAM:</span>
                <span style={{ fontFamily: 'var(--na-font-mono)' }}>
                  {data.estimatedMemoryMB} MB
                </span>
              </div>
            </div>

            {/* Data Scaling & Prediction Meter */}
            <div style={{ backgroundColor: 'var(--na-raised)', padding: '10px', borderRadius: 'var(--na-radius-base)', border: '1px solid var(--na-line)', display: 'flex', flexDirection: 'column', gap: '8px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontSize: 'var(--na-text-xs)', color: 'var(--na-muted)' }}>Dataset Volume:</span>
                <span
                  style={{
                    fontSize: 'var(--na-text-xs)',
                    padding: '2px 6px',
                    borderRadius: 'var(--na-radius-base)',
                    backgroundColor: 'var(--na-ink)',
                    color:
                      data.starvationChip === 'severely-starved' || data.tokenHealthStatus === 'severely-starved' ? '#ef4444' :
                      data.starvationChip === 'data-starved' || data.tokenHealthStatus === 'data-starved' ? '#f59e0b' : '#10b981',
                    fontWeight: 600,
                    border: '1px solid currentColor'
                  }}
                >
                  {(data.tokenHealthStatus || data.starvationChip || 'comfortable').toUpperCase()}
                </span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
                <div style={{ fontFamily: 'var(--na-font-mono)', fontSize: 'var(--na-text-base)', fontWeight: 700, color: 'var(--na-text)' }}>
                  {((data.totalTokens ?? 0) >= 1000000)
                    ? `${((data.totalTokens ?? 0) / 1000000).toFixed(2)}M tokens`
                    : `${Math.round((data.totalTokens ?? 0) / 1000).toLocaleString()}k tokens`}
                </div>
                <div style={{ fontFamily: 'var(--na-font-mono)', fontSize: 'var(--na-text-xs)', color: 'var(--na-muted)' }}>
                  {(data.tokensPerParam ?? 12.5).toFixed(2)} tok/param
                </div>
              </div>

              {/* Progress toward empirical scaling knee (1.2M tokens) */}
              <div style={{ height: '4px', backgroundColor: 'var(--na-line)', borderRadius: 'var(--na-radius-sm)', overflow: 'hidden' }}>
                <div
                  style={{
                    height: '100%',
                    width: `${Math.min(100, (((data.totalTokens ?? 0) / 1200000) * 100))}%`,
                    backgroundColor: (data.totalTokens ?? 0) < 100000 ? '#ef4444' : (data.totalTokens ?? 0) < 400000 ? '#f59e0b' : '#10b981'
                  }}
                />
              </div>

              {/* One-line advice */}
              <div style={{ fontSize: 'var(--na-text-xs)', color: 'var(--na-muted)', fontStyle: 'italic', backgroundColor: 'var(--na-ink)', padding: '4px 6px', borderRadius: 'var(--na-radius-sm)' }}>
                "{data.scalingAdvice || ((data.totalTokens ?? 0) < 400000 ? 'more data helps a lot here' : 'more steps help more than more data')}"
              </div>
            </div>
          </div>
          );
        })()}

        {/* 5. TRAINER INSPECTOR */}
        {node.kind === 'trainer' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
            <Slider
              label="Learning Rate (x 10⁻⁴)"
              value={Math.round((data.learningRate || 0.0003) * 10000)}
              min={1}
              max={30}
              unit=" lr"
              onChange={(val) => update({ learningRate: val / 10000 })}
            />

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
              <div>
                <div style={{ fontSize: 'var(--na-text-xs)', color: 'var(--na-muted)', marginBottom: '3px' }}>Batch Size</div>
                <NumberField
                  value={data.batchSize || 16}
                  min={4}
                  max={64}
                  step={4}
                  onChange={(val) => update({ batchSize: val })}
                />
              </div>
              <div>
                <div style={{ fontSize: 'var(--na-text-xs)', color: 'var(--na-muted)', marginBottom: '3px' }}>Max Steps</div>
                <NumberField
                  value={data.maxSteps || 500}
                  min={50}
                  max={2000}
                  step={50}
                  onChange={(val) => update({ maxSteps: val })}
                />
              </div>
              <div>
                <div style={{ fontSize: 'var(--na-text-xs)', color: 'var(--na-muted)', marginBottom: '3px' }}>Warmup Steps</div>
                <NumberField
                  value={data.warmupSteps || 50}
                  min={0}
                  max={200}
                  step={10}
                  onChange={(val) => update({ warmupSteps: val })}
                />
              </div>
              <div>
                <div style={{ fontSize: 'var(--na-text-xs)', color: 'var(--na-muted)', marginBottom: '3px' }}>Weight Decay</div>
                <NumberField
                  value={data.weightDecay || 0.01}
                  min={0}
                  max={0.2}
                  step={0.01}
                  onChange={(val) => update({ weightDecay: val })}
                />
              </div>
            </div>

            {/* Throttle Slider */}
            <Slider
              label="GPU Throttle Delay"
              value={data.throttleMs ?? 0}
              min={0}
              max={200}
              step={10}
              unit=" ms"
              onChange={(val) => update({ throttleMs: val })}
            />

            {/* Resumption */}
            <Toggle
              label="Resume From Checkpoint"
              checked={data.resumeFromCheckpoint ?? false}
              onChange={(val) => update({ resumeFromCheckpoint: val })}
            />

            {/* Live Progress Card */}
            <div style={{ backgroundColor: 'var(--na-raised)', padding: '10px', borderRadius: 'var(--na-radius-base)', border: '1px solid var(--na-line)' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span style={{ fontSize: 'var(--na-text-xs)', color: 'var(--na-muted)' }}>Progress:</span>
                <span style={{ fontFamily: 'var(--na-font-mono)' }}>{data.currentStep || 0} / {data.maxSteps || 500}</span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: '4px' }}>
                <span style={{ fontSize: 'var(--na-text-xs)', color: 'var(--na-muted)' }}>ETA Remaining:</span>
                <span style={{ fontFamily: 'var(--na-font-mono)', color: 'var(--na-accent)' }}>{data.etaSeconds || 0}s</span>
              </div>
            </div>
          </div>
        )}

        {/* 6. EVALUATOR INSPECTOR */}
        {node.kind === 'evaluator' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
            <button
              onClick={() => onOpenObservatory?.(node)}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '8px',
                padding: '10px 14px',
                fontSize: 'var(--na-text-sm)',
                fontWeight: 600,
                backgroundColor: 'var(--na-accent)',
                color: 'var(--na-ink)',
                border: 'none',
                borderRadius: 'var(--na-radius-sm)',
                cursor: 'pointer',
                boxShadow: 'var(--na-glow-token)',
                transition: 'background-color var(--na-duration-fast)'
              }}
            >
              <span>🔬</span>
              <span>Open in Observatory</span>
            </button>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
              <div style={{ backgroundColor: 'var(--na-raised)', padding: '10px', borderRadius: 'var(--na-radius-base)', border: '1px solid var(--na-line)' }}>
                <div style={{ fontSize: 'var(--na-text-xs)', color: 'var(--na-muted)' }}>Fixed Val Loss</div>
                <div style={{ fontSize: 'var(--na-text-base)', fontFamily: 'var(--na-font-mono)', color: 'var(--na-accent-cool)', fontWeight: 600 }}>
                  {data.valLoss ? data.valLoss.toFixed(3) : '--'}
                </div>
              </div>
              <div style={{ backgroundColor: 'var(--na-raised)', padding: '10px', borderRadius: 'var(--na-radius-base)', border: '1px solid var(--na-line)' }}>
                <div style={{ fontSize: 'var(--na-text-xs)', color: 'var(--na-muted)' }}>Fixed Perplexity</div>
                <div style={{ fontSize: 'var(--na-text-base)', fontFamily: 'var(--na-font-mono)', color: 'var(--na-success)', fontWeight: 600 }}>
                  {data.perplexity ? data.perplexity.toFixed(2) : '--'}
                </div>
              </div>
            </div>

            {/* Sealed Test Verdict (Rationed) */}
            <div
              data-testid="verdict-panel"
              style={{
                backgroundColor: 'var(--na-raised)',
                padding: '10px',
                borderRadius: 'var(--na-radius-base)',
                border: '1px solid var(--na-line-strong)',
                display: 'flex',
                flexDirection: 'column',
                gap: '8px'
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontSize: 'var(--na-text-xs)', fontWeight: 700, color: 'var(--na-text)', letterSpacing: '0.03em' }}>
                  ⚖ THE VERDICT (SEALED TEST)
                </span>
                {verdictQuota && (
                  <span style={{ fontFamily: 'var(--na-font-mono)', fontSize: 'var(--na-text-xs)', color: 'var(--na-muted)' }}>
                    Tier {verdictQuota.tier}: {verdictQuota.remainingInTier}/{verdictQuota.maxPerTier} left
                  </span>
                )}
              </div>

              {onRequestVerdict && (
                <button
                  data-testid="request-verdict-btn"
                  onClick={onRequestVerdict}
                  disabled={Boolean(isVerdictLoading) || (verdictQuota ? !verdictQuota.canRequest : false)}
                  style={{
                    padding: '8px 12px',
                    fontSize: 'var(--na-text-xs)',
                    fontWeight: 600,
                    backgroundColor:
                      verdictQuota && !verdictQuota.canRequest
                        ? 'var(--na-surface)'
                        : 'var(--na-accent-cool)',
                    color:
                      verdictQuota && !verdictQuota.canRequest
                        ? 'var(--na-muted)'
                        : 'var(--na-ink)',
                    border: '1px solid var(--na-line)',
                    borderRadius: 'var(--na-radius-sm)',
                    cursor:
                      Boolean(isVerdictLoading) || (verdictQuota && !verdictQuota.canRequest)
                        ? 'not-allowed'
                        : 'pointer'
                  }}
                >
                  {isVerdictLoading ? 'Scoring Sealed 3-Play Test...' : 'Request the Verdict'}
                </button>
              )}

              {verdictQuota?.reason && !latestVerdict && (
                <div style={{ fontSize: 'var(--na-text-xs)', color: 'var(--na-muted)', lineHeight: 1.4 }}>
                  {verdictQuota.reason}
                </div>
              )}

              {(latestVerdict || data.verdict) && (() => {
                const v: VerdictRecord = latestVerdict || data.verdict;
                return (
                  <VerdictCard
                    key={`${v.runId}-${v.step}-${v.testLoss}`}
                    data-testid="verdict-result-card"
                    style={{
                      backgroundColor: 'var(--na-ink)',
                      padding: '8px',
                      borderRadius: 'var(--na-radius-base)',
                      border: '1px solid var(--na-line)',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '4px',
                      fontFamily: 'var(--na-font-mono)',
                      fontSize: 'var(--na-text-xs)'
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                      <span style={{ color: 'var(--na-muted)' }}>Sealed Test Loss:</span>
                      <strong data-testid="verdict-test-loss" style={{ color: 'var(--na-accent)' }}>{v.testLoss.toFixed(4)}</strong>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                      <span style={{ color: 'var(--na-muted)' }}>Best Val Loss (step {v.step}):</span>
                      <strong data-testid="verdict-val-loss" style={{ color: 'var(--na-accent-cool)' }}>{v.valLoss.toFixed(4)}</strong>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                      <span style={{ color: 'var(--na-muted)' }}>Test − Val Gap:</span>
                      <strong
                        data-testid="verdict-gap"
                        style={{ color: v.gap > 0.15 ? 'var(--na-danger)' : 'var(--na-success)' }}
                      >
                        <span aria-hidden="true">{getGapSymbol(v.gap)}</span> {v.gap >= 0 ? '+' : ''}{v.gap.toFixed(4)}
                      </strong>
                    </div>
                    <div style={{ fontSize: 'var(--na-text-xs)', color: 'var(--na-muted)', marginTop: '2px' }}>
                      Scored on 3 sealed plays ({v.sealedSetSha256.slice(0, 8)}...); tokens never revealed.
                    </div>
                  </VerdictCard>
                );
              })()}

              {/* Live Fen Archive Leak Quest Tracker (computed purely from player runs) */}
              {leakQuestState && (leakQuestState.cleanBaseline || leakQuestState.leakedRun) && (
                <div
                  data-testid="leak-quest-tracker"
                  style={{
                    backgroundColor: 'var(--na-surface)',
                    padding: '8px',
                    borderRadius: 'var(--na-radius-base)',
                    border: '1px solid var(--na-line)',
                    fontSize: 'var(--na-text-xs)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '4px'
                  }}
                >
                  <div style={{ fontWeight: 700, color: leakQuestState.completed ? 'var(--na-success)' : 'var(--na-accent)' }}>
                    {leakQuestState.completed ? '✓ FEN ARCHIVE LEAK QUEST COMPLETE' : 'FEN ARCHIVE LEAK QUEST (LIVE GATES)'}
                  </div>
                  <div style={{ color: 'var(--na-text-secondary)', lineHeight: 1.4 }}>
                    {formatLeakQuestSummary(leakQuestState)}
                  </div>
                  <div style={{ fontFamily: 'var(--na-font-mono)', fontSize: 'var(--na-text-xs)', color: 'var(--na-muted)', display: 'flex', flexDirection: 'column', gap: '2px' }}>
                    <span>{leakQuestState.gates.a_leakedRunLowerVal ? '✓' : '○'} (a) Leaked run lower val than clean baseline</span>
                    <span>{leakQuestState.gates.b_verdictNoComparableTestGain ? '✓' : '○'} (b) Verdict: sealed test did not match val gain</span>
                    <span>{leakQuestState.gates.c_leakageFindingWithEvidence ? '✓' : '○'} (c) train-val-leakage Finding fired with evidence</span>
                    <span>{leakQuestState.gates.d_autopsyListedAndPurged ? '✓' : '○'} (d) Autopsy listed leaked pages &amp; purged</span>
                    <span>{leakQuestState.gates.e_retrainSealedTestWithinNoise ? '✓' : '○'} (e) Retrain sealed-test within noise of leaked run</span>
                  </div>
                </div>
              )}
            </div>

            {/* Memorization Probe Rate */}
            <div style={{ backgroundColor: 'var(--na-raised)', padding: '10px', borderRadius: 'var(--na-radius-base)', border: '1px solid var(--na-line)' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontSize: 'var(--na-text-xs)', color: 'var(--na-muted)' }}>Memorization Probe Rate:</span>
                <span style={{ fontFamily: 'var(--na-font-mono)', fontSize: 'var(--na-text-xs)', fontWeight: 600, color: (data.memorizationProbeRate ?? 0) > 0.4 ? 'var(--na-warning)' : 'var(--na-text)' }}>
                  {(((data.memorizationProbeRate ?? 0.05)) * 100).toFixed(1)}%
                </span>
              </div>
            </div>

            {/* Streaming Prompt Generation */}
            <div>
              <div style={{ fontSize: 'var(--na-text-xs)', color: 'var(--na-muted)', marginBottom: '6px' }}>
                STREAMING TEXT GENERATION
              </div>
              <input
                type="text"
                value={data.testPrompt || 'To be, or not to be'}
                onChange={(e) => update({ testPrompt: e.target.value })}
                className="na-focusable"
                style={{
                  width: '100%',
                  padding: '6px 10px',
                  backgroundColor: 'var(--na-ink)',
                  border: '1px solid var(--na-line)',
                  borderRadius: 'var(--na-radius-base)',
                  color: 'var(--na-text)',
                  fontSize: 'var(--na-text-xs)',
                  fontFamily: 'var(--na-font-mono)',
                  boxSizing: 'border-box',
                  marginBottom: '8px'
                }}
              />

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '6px', marginBottom: '8px' }}>
                <div>
                  <div style={{ fontSize: 'var(--na-text-xs)', color: 'var(--na-muted)' }}>Temp</div>
                  <input
                    type="number"
                    step="0.1"
                    min="0.1"
                    max="2.0"
                    value={data.generationParams?.temperature ?? 0.8}
                    onChange={(e) => update({ generationParams: { ...data.generationParams, temperature: parseFloat(e.target.value) } })}
                    style={{ width: '100%', padding: '3px', backgroundColor: 'var(--na-ink)', border: '1px solid var(--na-line)', color: 'var(--na-text)', fontSize: 'var(--na-text-xs)' }}
                  />
                </div>
                <div>
                  <div style={{ fontSize: 'var(--na-text-xs)', color: 'var(--na-muted)' }}>Top-K</div>
                  <input
                    type="number"
                    step="5"
                    min="1"
                    max="100"
                    value={data.generationParams?.topK ?? 40}
                    onChange={(e) => update({ generationParams: { ...data.generationParams, topK: parseInt(e.target.value, 10) } })}
                    style={{ width: '100%', padding: '3px', backgroundColor: 'var(--na-ink)', border: '1px solid var(--na-line)', color: 'var(--na-text)', fontSize: 'var(--na-text-xs)' }}
                  />
                </div>
                <div>
                  <div style={{ fontSize: 'var(--na-text-xs)', color: 'var(--na-muted)' }}>Top-P</div>
                  <input
                    type="number"
                    step="0.05"
                    min="0.1"
                    max="1.0"
                    value={data.generationParams?.topP ?? 0.9}
                    onChange={(e) => update({ generationParams: { ...data.generationParams, topP: parseFloat(e.target.value) } })}
                    style={{ width: '100%', padding: '3px', backgroundColor: 'var(--na-ink)', border: '1px solid var(--na-line)', color: 'var(--na-text)', fontSize: 'var(--na-text-xs)' }}
                  />
                </div>
              </div>

              {data.generatedOutput && (
                <div
                  style={{
                    backgroundColor: 'var(--na-ink)',
                    padding: '8px 10px',
                    borderRadius: 'var(--na-radius-base)',
                    border: '1px solid var(--na-line)',
                    fontFamily: 'var(--na-font-mono)',
                    fontSize: 'var(--na-text-xs)',
                    color: 'var(--na-text)',
                    lineHeight: 1.4,
                    minHeight: '40px'
                  }}
                >
                  {data.generatedOutput}
                </div>
              )}
            </div>

            {/* Per-token Loss Heatmap */}
            <div>
              <div style={{ fontSize: 'var(--na-text-xs)', color: 'var(--na-muted)', marginBottom: '6px' }}>
                PER-TOKEN LOSS HEATMAP
              </div>
              <div
                style={{
                  display: 'flex',
                  flexWrap: 'wrap',
                  gap: '3px',
                  padding: '8px',
                  backgroundColor: 'var(--na-ink)',
                  borderRadius: 'var(--na-radius-base)',
                  border: '1px solid var(--na-line)'
                }}
              >
                {data.perTokenLoss && data.perTokenLoss.length > 0 ? (
                  data.perTokenLoss.map((pt: { token: string; loss: number }, idx: number) => {
                    const normLoss = Math.min(1, Math.max(0, (pt.loss - 1.0) / 4.0));
                    const r = Math.round(normLoss * 220);
                    const g = Math.round((1 - normLoss) * 180);
                    return (
                      <span
                        key={idx}
                        title={`Loss: ${pt.loss.toFixed(3)}`}
                        style={{
                          padding: '2px 5px',
                          borderRadius: 'var(--na-radius-sm)',
                          backgroundColor: `rgba(${r}, ${g}, 70, 0.35)`,
                          border: `1px solid rgba(${r}, ${g}, 70, 0.7)`,
                          fontFamily: 'var(--na-font-mono)',
                          fontSize: 'var(--na-text-xs)',
                          color: '#fff'
                        }}
                      >
                        {pt.token}
                      </span>
                    );
                  })
                ) : (
                  <div style={{ color: 'var(--na-muted)', fontSize: 'var(--na-text-xs)' }}>
                    Train the model to inspect per-token cross-entropy loss heatmaps.
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </m.aside>
  );
};
