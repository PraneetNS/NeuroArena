import React, { useState, useRef, useEffect } from 'react';
import { KEYMAP } from '@na/game-core';
import { AdaptationPanel } from './AdaptationPanel.js';

export interface CandidateTokenMeta {
  id: number;
  prob: number;
  logit: number;
  tokenStr: string;
}

export interface OracleTokenStep {
  token: string;
  tokenId: number;
  step: number;
  entropy: number;
  surprise: number;
  top5: CandidateTokenMeta[];
}

export interface OracleBranch {
  id: string;
  parentId: string | null;
  forkStep: number;
  prompt: string;
  tokens: OracleTokenStep[];
  label: string;
}

/** A model the Oracle can speak with. */
export interface OracleModelChoice {
  id: string;
  name: string;
  /** One line of honest facts: size, data, score. */
  detail: string;
  mine: boolean;
}

export interface OracleModalProps {
  models?: OracleModelChoice[];
  activeModelId?: string;
  onSelectModel?: (id: string) => void;
  onRenameModel?: (id: string, name: string) => void;
  onExportModel?: (id: string) => void;
  /** Rejects with a readable message when the file cannot be used. */
  onImportModel?: (file: File) => Promise<void>;
  onDeleteModel?: (id: string) => void;
  onPrompted?: () => void;
  isOpen: boolean;
  onClose: () => void;
  onOpenCodex?: (entryId?: string) => void;
  initialPrompt?: string;
  speaker?: string;
  onForkBranch?: (stepIndex: number, candidate: CandidateTokenMeta) => void;
  onGenerateLive?: (
    prompt: string,
    params: {
      temperature: number;
      topK: number;
      topP: number;
      minP?: number;
      repetitionPenalty?: number;
      maxTokens: number;
      seed: number;
      speaker?: string;
    },
    onToken: (step: OracleTokenStep) => void,
    signal: AbortSignal
  ) => Promise<void>;
}

export const OracleModal: React.FC<OracleModalProps> = ({
  isOpen,
  onClose,
  onOpenCodex,
  initialPrompt = 'To be, or not to ',
  speaker,
  onForkBranch,
  onGenerateLive,
  models = [],
  activeModelId,
  onSelectModel,
  onRenameModel,
  onExportModel,
  onImportModel,
  onDeleteModel,
  onPrompted
}) => {
  const activeModel = models.find((m) => m.id === activeModelId);
  const importRef = useRef<HTMLInputElement>(null);
  const [generationError, setGenerationError] = useState<string | null>(null);
  const [prompt, setPrompt] = useState(initialPrompt);
  const [temperature, setTemperature] = useState(0.8);
  const [topK, setTopK] = useState(10);
  const [topP, setTopP] = useState(0.9);
  const [minP, setMinP] = useState(0.05);
  const [maxTokens, setMaxTokens] = useState(50);
  const [repetitionPenalty, setRepetitionPenalty] = useState(1.0);
  const [seed, setSeed] = useState(1337);
  const [isGenerating, setIsGenerating] = useState(false);

  // Branching tree state
  const [branches, setBranches] = useState<OracleBranch[]>([
    {
      id: 'root',
      parentId: null,
      forkStep: -1,
      prompt: initialPrompt,
      tokens: [],
      label: 'Main Branch'
    }
  ]);
  const [activeBranchId, setActiveBranchId] = useState('root');
  const [selectedTokenIndex, setSelectedTokenIndex] = useState<number | null>(null);
  const [copiedTranscript, setCopiedTranscript] = useState(false);
  const [genTokensPerSec, setGenTokensPerSec] = useState<number | null>(null);

  // Tab & Fine-Tune panel state
  const [activeTab, setActiveTab] = useState<'communion' | 'finetune'>('communion');

  const abortControllerRef = useRef<AbortController | null>(null);

  const activeBranch = branches.find((b) => b.id === activeBranchId) || branches[0];
  const activeTokens = activeBranch.tokens;

  // Compute lineage breadcrumbs from root to active branch
  const activeLineage: OracleBranch[] = [];
  let curr: OracleBranch | undefined = activeBranch;
  while (curr) {
    activeLineage.unshift(curr);
    if (!curr.parentId) break;
    curr = branches.find((b) => b.id === curr!.parentId);
  }

  const avgEntropy = activeTokens.length > 0
    ? (activeTokens.reduce((acc, t) => acc + t.entropy, 0) / activeTokens.length).toFixed(2)
    : '0.00';
  const avgSurprise = activeTokens.length > 0
    ? (activeTokens.reduce((acc, t) => acc + t.surprise, 0) / activeTokens.length).toFixed(2)
    : '0.00';

  const handleCopyTranscript = () => {
    const fullText = activeBranch.prompt + activeBranch.tokens.map((t) => t.token).join('');
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      navigator.clipboard.writeText(fullText).catch(() => {});
      setCopiedTranscript(true);
      setTimeout(() => setCopiedTranscript(false), 2000);
    }
  };

  const handleDownloadMarkdown = () => {
    const fullText = activeBranch.prompt + activeBranch.tokens.map((t) => t.token).join('');
    const mdContent = `# Oracle Stone Communion Transcript\n\n` +
      `**Speaker Model**: ${activeModel?.name || speaker || 'Elder (Preset S)'}\n` +
      `**Active Branch**: ${activeBranch.label}\n` +
      `**Sampling Config**: Temperature=${temperature}, Top-K=${topK}, Top-P=${topP}, RepetitionPenalty=${repetitionPenalty}\n` +
      `**Metrics**: Tokens=${activeTokens.length}, Avg Entropy=${avgEntropy} bits, Avg Surprise=${avgSurprise}\n\n` +
      `---\n\n` +
      `### Prompt\n\n\`\`\`\n${activeBranch.prompt}\n\`\`\`\n\n` +
      `### Model Continuation\n\n\`\`\`\n${fullText}\n\`\`\`\n\n` +
      `---\n*Exported from NeuroArena Oracle Stone*\n`;

    const blob = new Blob([mdContent], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `oracle_communion_${Date.now()}.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const PROMPT_PRESETS = [
    { label: 'Hamlet: Soliloquy', text: 'To be, or not to ' },
    { label: 'Falstaff: Honour', text: 'Honour is a ' },
    { label: 'Portia: Mercy', text: "The quality of mercy is not strain'd,\n" },
    { label: 'Jaques: The Stage', text: "All the world's a stage,\nAnd all the men and women merely players;\n" },
    { label: 'Prospero: Revels', text: "Our revels now are ended. These our actors,\nAs I foretold you, were all spirits and\n" },
    { label: 'Dialogue: Life', text: "PLAYER:\nWhat think you of this mortal life?\nHAMLET:\n" }
  ];

  // Keybindings listener: Escape to close
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.code === KEYMAP.camp_exit?.code || e.key === 'Escape') {
        if (isGenerating && abortControllerRef.current) {
          abortControllerRef.current.abort();
        } else {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, isGenerating, onClose]);

  if (!isOpen) return null;

  // Surprise tint color resolver based on design tokens
  const getSurpriseColor = (surprise: number): string => {
    if (surprise < 2.0) return 'var(--na-accent-cool)';
    if (surprise < 4.5) return 'var(--na-warning)';
    return 'var(--na-danger)';
  };

  const handleStartGeneration = async (customPrompt?: string, _fromStep = -1, branchToUpdate?: string) => {
    if (isGenerating) return;
    setIsGenerating(true);
    setGenerationError(null);
    const controller = new AbortController();
    abortControllerRef.current = controller;

    const currentBranchId = branchToUpdate || activeBranchId;
    const effectivePrompt = customPrompt ?? prompt;
    // A new question starts a new scroll; forks keep the tokens they branched from.
    setBranches((prev) => prev.map((b) => (b.id === currentBranchId && b.parentId === null ? { ...b, prompt: effectivePrompt, tokens: [] } : b)));
    const genStartTime = performance.now();
    let genCount = 0;

    try {
      if (onGenerateLive) {
        // Fast-path token buffer: batch incoming tokens on requestAnimationFrame
        // to decouple 250+ tok/s GPU streaming from React virtual DOM reconciliation
        let pendingTokens: OracleTokenStep[] = [];
        let rafId: number | null = null;

        const flushTokens = () => {
          if (pendingTokens.length === 0) return;
          const toAdd = [...pendingTokens];
          pendingTokens = [];
          setBranches((prev) =>
            prev.map((b) => {
              if (b.id !== currentBranchId) return b;
              return { ...b, tokens: [...b.tokens, ...toAdd] };
            })
          );
        };

        try {
          await onGenerateLive(
            effectivePrompt,
            { temperature, topK, topP, minP, repetitionPenalty, maxTokens, seed, speaker },
            (newToken) => {
              genCount++;
              pendingTokens.push(newToken);
              const elapsed = (performance.now() - genStartTime) / 1000;
              if (elapsed > 0.05) {
                setGenTokensPerSec(Math.round((genCount / elapsed) * 10) / 10);
              }
              if (!rafId) {
                rafId = requestAnimationFrame(() => {
                  rafId = null;
                  flushTokens();
                });
              }
            },
            controller.signal
          );
        } finally {
          if (rafId) {
            cancelAnimationFrame(rafId);
            rafId = null;
          }
          flushTokens();
        }
        onPrompted?.();
      }
    } catch (err) {
      setGenerationError(`Generation stopped: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setIsGenerating(false);
      abortControllerRef.current = null;
    }
  };

  const handleStop = () => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }
    setIsGenerating(false);
  };

  const handleForkCandidate = (stepIndex: number, candidate: CandidateTokenMeta) => {
    if (isGenerating) return;
    const tokensUpToFork = activeTokens.slice(0, stepIndex);
    const newForkStepToken: OracleTokenStep = {
      token: candidate.tokenStr,
      tokenId: candidate.id,
      step: stepIndex,
      entropy: activeTokens[stepIndex].entropy,
      surprise: -Math.log2(Math.max(1e-5, candidate.prob)),
      top5: activeTokens[stepIndex].top5
    };

    const newBranchId = `branch_${Date.now()}`;
    const newBranch: OracleBranch = {
      id: newBranchId,
      parentId: activeBranch.id,
      forkStep: stepIndex,
      prompt: activeBranch.prompt,
      tokens: [...tokensUpToFork, newForkStepToken],
      label: `Fork @ Step ${stepIndex + 1} ("${candidate.tokenStr.trim()}")`
    };

    setBranches((prev) => [...prev, newBranch]);
    setActiveBranchId(newBranchId);
    setSelectedTokenIndex(stepIndex);
    onForkBranch?.(stepIndex, candidate);
  };

  const inspectedToken =
    selectedTokenIndex !== null && selectedTokenIndex < activeTokens.length
      ? activeTokens[selectedTokenIndex]
      : activeTokens.length > 0
      ? activeTokens[activeTokens.length - 1]
      : null;

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 'var(--na-z-modal)' as any,
        backgroundColor: 'var(--na-overlay)',
        backdropFilter: 'blur(8px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 'var(--na-space-4)'
      }}
    >
      <div
        style={{
          width: '100%',
          maxWidth: '1120px',
          maxHeight: '90vh',
          backgroundColor: 'var(--na-surface)',
          border: '1px solid var(--na-line-strong)',
          borderRadius: 'var(--na-radius-lg)',
          boxShadow: 'var(--na-elevation-3)',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
          fontFamily: 'var(--na-font-ui)'
        }}
      >
        {/* Header Bar */}
        <div
          style={{
            padding: 'var(--na-space-4) var(--na-space-6)',
            backgroundColor: 'var(--na-raised)',
            borderBottom: '1px solid var(--na-line)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between'
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--na-space-3)' }}>
            <span style={{ fontSize: 'var(--na-text-xl)', color: 'var(--na-accent)' }}>✦</span>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--na-space-3)' }}>
                <h2
                  style={{
                    fontFamily: 'var(--na-font-display)',
                    fontSize: 'var(--na-text-xl)',
                    color: 'var(--na-text)',
                    margin: 0
                  }}
                >
                  The Oracle Stone
                </h2>
                {/* Tab Switcher */}
                <div
                  style={{
                    display: 'flex',
                    backgroundColor: 'var(--na-surface)',
                    borderRadius: 'var(--na-radius-sm)',
                    padding: '2px',
                    border: '1px solid var(--na-line)'
                  }}
                >
                  <button
                    onClick={() => setActiveTab('communion')}
                    style={{
                      backgroundColor: activeTab === 'communion' ? 'var(--na-raised)' : 'transparent',
                      color: activeTab === 'communion' ? 'var(--na-accent)' : 'var(--na-muted)',
                      border: 'none',
                      borderRadius: 'var(--na-radius-sm)',
                      padding: '4px 10px',
                      fontSize: 'var(--na-text-xs)',
                      fontWeight: 600,
                      cursor: 'pointer'
                    }}
                  >
                    Speak
                  </button>
                  <button
                    onClick={() => setActiveTab('finetune')}
                    style={{
                      backgroundColor: activeTab === 'finetune' ? 'var(--na-raised)' : 'transparent',
                      color: activeTab === 'finetune' ? 'var(--na-accent-cool)' : 'var(--na-muted)',
                      border: 'none',
                      borderRadius: 'var(--na-radius-sm)',
                      padding: '4px 10px',
                      fontSize: 'var(--na-text-xs)',
                      fontWeight: 600,
                      cursor: 'pointer'
                    }}
                  >
                    Teaching the Elder new books
                  </button>
                </div>
              </div>
              <div style={{ fontSize: 'var(--na-text-xs)', color: 'var(--na-muted)', marginTop: '2px' }}>
                {activeTab === 'communion'
                  ? 'A language model continues text. It does not answer questions.'
                  : 'How the Elder was taught Pride and Prejudice, from recorded runs'}
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--na-space-4)' }}>
            <button
              onClick={onClose}
              style={{
                background: 'none',
                border: 'none',
                color: 'var(--na-muted)',
                fontSize: 'var(--na-text-lg)',
                cursor: 'pointer',
                padding: 'var(--na-space-1) var(--na-space-2)'
              }}
              title="Close [Esc]"
            >
              ✕
            </button>
          </div>
        </div>

        {/* Who is speaking */}
        {activeTab === 'communion' && models.length > 0 && (
          <div
            style={{
              display: 'flex', alignItems: 'center', gap: 'var(--na-space-3)', flexWrap: 'wrap',
              padding: 'var(--na-space-3) var(--na-space-6)', borderBottom: '1px solid var(--na-line)', backgroundColor: 'var(--na-surface)'
            }}
          >
            <span style={{ fontSize: 'var(--na-text-xs)', color: 'var(--na-muted)' }}>Speaking with</span>
            <select
              aria-label="Model to speak with"
              data-testid="oracle-model-select"
              value={activeModelId}
              disabled={isGenerating}
              onChange={(e) => onSelectModel?.(e.target.value)}
              style={{
                backgroundColor: 'var(--na-raised)', color: 'var(--na-text)', border: `1px solid ${activeModel?.mine ? 'var(--na-accent)' : 'var(--na-line)'}`,
                borderRadius: 'var(--na-radius-sm)', padding: '6px 10px', fontFamily: 'var(--na-font-ui)', fontSize: 'var(--na-text-sm)', fontWeight: 600
              }}
            >
              {models.map((m) => (
                <option key={m.id} value={m.id}>{m.mine ? `${m.name} (yours)` : m.name}</option>
              ))}
            </select>
            <span data-testid="oracle-model-detail" style={{ fontSize: 'var(--na-text-xs)', color: 'var(--na-text-secondary)', fontFamily: 'var(--na-font-mono)' }}>
              {activeModel?.detail}
            </span>
            <span style={{ flex: 1 }} />
            {activeModel?.mine && (
              <>
                <button
                  className="na-button na-button--secondary na-button--sm"
                  onClick={() => {
                    const next = window.prompt('Name your model', activeModel.name)?.trim();
                    if (next) onRenameModel?.(activeModel.id, next.slice(0, 40));
                  }}
                >
                  Rename
                </button>
                <button className="na-button na-button--secondary na-button--sm" onClick={() => onExportModel?.(activeModel.id)}>Download model</button>
                <button
                  className="na-button na-button--ghost na-button--sm"
                  disabled={isGenerating}
                  onClick={() => window.confirm(`Delete “${activeModel.name}”? This cannot be undone. Download it first if you may want it back.`) && onDeleteModel?.(activeModel.id)}
                >
                  Delete
                </button>
              </>
            )}
            <button className="na-button na-button--secondary na-button--sm" onClick={() => importRef.current?.click()}>Load model file</button>
            <input
              ref={importRef}
              type="file"
              accept=".napm"
              hidden
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) {
                  setGenerationError(null);
                  onImportModel?.(file).catch((err) => setGenerationError(`That model could not be loaded: ${err instanceof Error ? err.message : String(err)}`));
                }
                e.target.value = '';
              }}
            />
          </div>
        )}
        {activeTab === 'communion' && models.length > 0 && !models.some((m) => m.mine) && (
          <div style={{ padding: 'var(--na-space-2) var(--na-space-6)', fontSize: 'var(--na-text-xs)', color: 'var(--na-accent)' }}>
            You have not trained a model yet. Collect pages, train in the Workbench, and your own model will appear here.
          </div>
        )}
        {generationError && (
          <div role="alert" style={{ padding: 'var(--na-space-2) var(--na-space-6)', fontSize: 'var(--na-text-xs)', color: 'var(--na-danger)' }}>
            {generationError}
          </div>
        )}

        {/* Modal Body */}
        {activeTab === 'communion' ? (
          <div style={{ flex: 1, display: 'flex', overflow: 'hidden' }}>
          {/* Left Column: Manuscript Scroll & Branch Tree */}
          <div
            style={{
              flex: '1.2',
              display: 'flex',
              flexDirection: 'column',
              borderRight: '1px solid var(--na-line)',
              padding: 'var(--na-space-5)',
              overflowY: 'auto',
              gap: 'var(--na-space-4)'
            }}
          >
            {/* Branch Lineage Breadcrumb */}
            {activeLineage.length > 1 && (
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 'var(--na-space-1)',
                  fontSize: 'var(--na-text-xs)',
                  color: 'var(--na-text-secondary)',
                  backgroundColor: 'var(--na-raised)',
                  padding: 'var(--na-space-1) var(--na-space-3)',
                  borderRadius: 'var(--na-radius-sm)',
                  border: '1px solid var(--na-line)'
                }}
              >
                <span style={{ color: 'var(--na-muted)' }}>Lineage:</span>
                {activeLineage.map((item, idx) => (
                  <React.Fragment key={item.id}>
                    {idx > 0 && <span style={{ color: 'var(--na-muted)' }}>&gt;</span>}
                    <span
                      onClick={() => setActiveBranchId(item.id)}
                      style={{
                        cursor: 'pointer',
                        color: item.id === activeBranchId ? 'var(--na-accent)' : 'var(--na-text-secondary)',
                        fontWeight: item.id === activeBranchId ? 600 : 400,
                        textDecoration: item.id === activeBranchId ? 'underline' : 'none'
                      }}
                      title={item.forkStep >= 0 ? `Forked at token #${item.forkStep + 1}` : 'Root'}
                    >
                      {item.label}{item.forkStep >= 0 ? ` (#${item.forkStep + 1})` : ''}
                    </span>
                  </React.Fragment>
                ))}
              </div>
            )}

            {/* Branch Switcher Tabs */}
            <div style={{ display: branches.length > 1 ? 'flex' : 'none', alignItems: 'center', gap: 'var(--na-space-2)', flexWrap: 'wrap' }}>
              <span style={{ fontSize: 'var(--na-text-xs)', color: 'var(--na-muted)', textTransform: 'uppercase' }}>
                Branches
              </span>
              {branches.map((b) => (
                <button
                  key={b.id}
                  onClick={() => setActiveBranchId(b.id)}
                  style={{
                    backgroundColor: b.id === activeBranchId ? 'var(--na-raised)' : 'transparent',
                    border: `1px solid ${b.id === activeBranchId ? 'var(--na-accent)' : 'var(--na-line)'}`,
                    borderRadius: 'var(--na-radius-sm)',
                    padding: 'var(--na-space-1) var(--na-space-3)',
                    fontSize: 'var(--na-text-xs)',
                    color: b.id === activeBranchId ? 'var(--na-accent)' : 'var(--na-text-secondary)',
                    cursor: 'pointer'
                  }}
                >
                  {b.label} ({b.tokens.length} tok)
                </button>
              ))}
            </div>

            {/* Prompt Input Scroll */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--na-space-2)' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <label
                  style={{
                    fontSize: 'var(--na-text-xs)',
                    color: 'var(--na-accent)',
                    fontWeight: 600,
                    textTransform: 'uppercase',
                    letterSpacing: '0.05em'
                  }}
                >
                  Your first line
                </label>
                <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap' }}>
                  {PROMPT_PRESETS.map((preset) => (
                    <button
                      key={preset.label}
                      disabled={isGenerating}
                      onClick={() => setPrompt(preset.text)}
                      style={{
                        padding: '1px 6px',
                        fontSize: '10px',
                        fontFamily: 'var(--na-font-mono)',
                        backgroundColor: prompt === preset.text ? 'var(--na-accent-muted)' : 'var(--na-surface)',
                        color: prompt === preset.text ? 'var(--na-accent)' : 'var(--na-muted)',
                        border: '1px solid var(--na-line)',
                        borderRadius: 'var(--na-radius-sm)',
                        cursor: isGenerating ? 'not-allowed' : 'pointer'
                      }}
                      title={preset.text}
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
              </div>
              <textarea
                value={prompt}
                disabled={isGenerating}
                onChange={(e) => setPrompt(e.target.value)}
                rows={2}
                style={{
                  width: '100%',
                  backgroundColor: 'var(--na-raised)',
                  border: '1px solid var(--na-line)',
                  borderRadius: 'var(--na-radius-md)',
                  padding: 'var(--na-space-3)',
                  color: 'var(--na-text)',
                  fontFamily: 'var(--na-font-mono)',
                  fontSize: 'var(--na-text-sm)',
                  lineHeight: 'var(--na-lh-base)',
                  resize: 'vertical',
                  boxSizing: 'border-box'
                }}
              />
            </div>

            {/* Action Bar */}
            <div style={{ display: 'flex', gap: 'var(--na-space-3)', alignItems: 'center' }}>
              <button
                disabled={isGenerating}
                onClick={() => handleStartGeneration()}
                style={{
                  flex: 1,
                  backgroundColor: 'var(--na-accent)',
                  color: 'var(--na-ink)',
                  border: 'none',
                  borderRadius: 'var(--na-radius-md)',
                  padding: 'var(--na-space-3) var(--na-space-4)',
                  fontFamily: 'var(--na-font-mono)',
                  fontSize: 'var(--na-text-sm)',
                  fontWeight: 700,
                  cursor: isGenerating ? 'not-allowed' : 'pointer',
                  opacity: isGenerating ? 0.6 : 1,
                  transition: 'opacity var(--na-duration-fast)'
                }}
              >
                {isGenerating ? 'Speaking…' : 'Continue this text'}
              </button>

              {isGenerating && (
                <button
                  onClick={handleStop}
                  style={{
                    backgroundColor: 'var(--na-danger)',
                    color: 'var(--na-text)',
                    border: 'none',
                    borderRadius: 'var(--na-radius-md)',
                    padding: 'var(--na-space-3) var(--na-space-4)',
                    fontFamily: 'var(--na-font-mono)',
                    fontSize: 'var(--na-text-sm)',
                    fontWeight: 700,
                    cursor: 'pointer'
                  }}
                >
                  Stop
                </button>
              )}

              <button
                disabled={isGenerating}
                onClick={() => {
                  setBranches([
                    {
                      id: 'root',
                      parentId: null,
                      forkStep: -1,
                      prompt,
                      tokens: [],
                      label: 'Main Branch'
                    }
                  ]);
                  setActiveBranchId('root');
                  setSelectedTokenIndex(null);
                }}
                style={{
                  backgroundColor: 'transparent',
                  color: 'var(--na-muted)',
                  border: '1px solid var(--na-line)',
                  borderRadius: 'var(--na-radius-md)',
                  padding: 'var(--na-space-3) var(--na-space-4)',
                  fontSize: 'var(--na-text-sm)',
                  cursor: 'pointer'
                }}
              >
                Clear
              </button>
            </div>

            {/* Generated Continuation Scroll with Surprise Tinting */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--na-space-2)', flex: 1 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontSize: 'var(--na-text-xs)', color: 'var(--na-muted)', textTransform: 'uppercase' }}>
                  {activeTokens.length === 0 ? 'Continuation' : `${activeTokens.length} tokens${genTokensPerSec ? `, ${Math.round(genTokensPerSec)} per second` : ''}`}
                </span>
                <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--na-space-3)', fontSize: '11px' }}>
                  <span style={{ color: 'var(--na-accent-cool)' }}>■ expected</span>
                  <span style={{ color: 'var(--na-warning)' }}>■ less likely</span>
                  <span style={{ color: 'var(--na-danger)' }}>■ surprising</span>
                  {activeTokens.length > 0 && (
                    <>
                      <button className="na-button na-button--ghost na-button--sm" onClick={handleCopyTranscript}>{copiedTranscript ? 'Copied' : 'Copy'}</button>
                      <button className="na-button na-button--ghost na-button--sm" onClick={handleDownloadMarkdown}>Save</button>
                    </>
                  )}
                </div>
              </div>

              <div
                style={{
                  flex: 1,
                  minHeight: '170px',
                  backgroundColor: 'var(--na-raised)',
                  border: '1px solid var(--na-line)',
                  borderRadius: 'var(--na-radius-md)',
                  padding: 'var(--na-space-4)',
                  fontFamily: 'var(--na-font-display)',
                  fontSize: 'var(--na-text-md)',
                  lineHeight: '1.7',
                  color: 'var(--na-text)',
                  overflowY: 'auto',
                  whiteSpace: 'pre-wrap'
                }}
              >
                <span style={{ color: 'var(--na-text-secondary)', fontStyle: 'italic' }}>{activeTokens.length > 0 ? activeBranch.prompt : prompt}</span>
                {activeTokens.map((step, idx) => {
                  const isSelected = selectedTokenIndex === idx;
                  const color = getSurpriseColor(step.surprise);
                  return (
                    <span
                      key={idx}
                      onClick={() => setSelectedTokenIndex(idx)}
                      style={{
                        cursor: 'pointer',
                        borderRadius: 'var(--na-radius-sm)',
                        backgroundColor: isSelected ? 'var(--na-accent-muted)' : 'transparent',
                        borderBottom: `2px solid ${color}`,
                        color: isSelected ? 'var(--na-accent)' : 'var(--na-text)',
                        transition: 'background-color var(--na-duration-fast)'
                      }}
                      title={`Step ${idx + 1}: "${step.token}" | Surprise: ${step.surprise.toFixed(2)} bits | Entropy: ${step.entropy.toFixed(2)}`}
                    >
                      {step.token}
                    </span>
                  );
                })}
                {isGenerating && (
                  <span
                    style={{
                      display: 'inline-block',
                      width: '8px',
                      height: '15px',
                      backgroundColor: 'var(--na-accent)',
                      marginLeft: '4px',
                      verticalAlign: 'middle',
                      animation: 'pulse 1s infinite'
                    }}
                  />
                )}
              </div>
            </div>

          </div>

          {/* Right Column: Next-Token Inspection, Branching & Controls */}
          <div
            style={{
              flex: '1',
              display: 'flex',
              flexDirection: 'column',
              backgroundColor: 'var(--na-raised)',
              padding: 'var(--na-space-5)',
              overflowY: 'auto',
              gap: 'var(--na-space-5)'
            }}
          >
            {/* NEXT-TOKEN VIEW */}
            <div
              style={{
                backgroundColor: 'var(--na-surface)',
                border: '1px solid var(--na-line)',
                borderRadius: 'var(--na-radius-md)',
                padding: 'var(--na-space-4)',
                display: 'flex',
                flexDirection: 'column',
                gap: 'var(--na-space-3)'
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span
                  style={{
                    fontSize: 'var(--na-text-xs)',
                    color: 'var(--na-accent-cool)',
                    fontWeight: 600,
                    textTransform: 'uppercase'
                  }}
                >
                  Next-Token Distribution
                </span>
                {inspectedToken && (
                  <span style={{ fontSize: '11px', fontFamily: 'var(--na-font-mono)', color: 'var(--na-muted)' }}>
                    Step {inspectedToken.step + 1}
                  </span>
                )}
              </div>

              {inspectedToken ? (
                <>
                  {/* Entropy & Surprise Gauges */}
                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: '1fr 1fr',
                      gap: 'var(--na-space-2)',
                      padding: 'var(--na-space-2)',
                      backgroundColor: 'var(--na-raised)',
                      borderRadius: 'var(--na-radius-sm)',
                      fontSize: '11px',
                      fontFamily: 'var(--na-font-mono)'
                    }}
                  >
                    <div>
                      <span style={{ color: 'var(--na-muted)' }}>Entropy H: </span>
                      <span style={{ color: 'var(--na-text)', fontWeight: 600 }}>
                        {inspectedToken.entropy.toFixed(2)} bits
                      </span>
                    </div>
                    <div>
                      <span style={{ color: 'var(--na-muted)' }}>Surprise S: </span>
                      <span style={{ color: getSurpriseColor(inspectedToken.surprise), fontWeight: 600 }}>
                        {inspectedToken.surprise.toFixed(2)} bits
                      </span>
                    </div>
                  </div>

                  {/* Top-5 Candidate Probability Bars */}
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                    <div style={{ fontSize: '11px', color: 'var(--na-muted)', marginBottom: '2px' }}>
                      Top 5 Candidates (Click candidate to fork branch):
                    </div>
                    {inspectedToken.top5.map((c, cIdx) => {
                      const isChosen = c.tokenStr === inspectedToken.token || c.id === inspectedToken.tokenId;
                      return (
                        <div
                          key={cIdx}
                          onClick={() => handleForkCandidate(inspectedToken.step, c)}
                          style={{
                            padding: '6px 8px',
                            backgroundColor: isChosen ? 'var(--na-surface)' : 'var(--na-raised)',
                            border: `1px solid ${isChosen ? 'var(--na-accent)' : 'var(--na-line)'}`,
                            borderRadius: 'var(--na-radius-sm)',
                            cursor: 'pointer',
                            display: 'flex',
                            flexDirection: 'column',
                            gap: '4px',
                            transition: 'border-color var(--na-duration-fast)'
                          }}
                          title={`Click to fork narrative using "${c.tokenStr}"`}
                        >
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                              <span style={{ fontFamily: 'var(--na-font-mono)', fontSize: '10px', color: 'var(--na-muted)' }}>
                                #{cIdx + 1}
                              </span>
                              <span
                                style={{
                                  fontFamily: 'var(--na-font-mono)',
                                  fontSize: '13px',
                                  fontWeight: isChosen ? 700 : 500,
                                  color: isChosen ? 'var(--na-accent)' : 'var(--na-text)'
                                }}
                              >
                                "{c.tokenStr}"
                              </span>
                              {isChosen && (
                                <span
                                  style={{
                                    fontSize: '9px',
                                    backgroundColor: 'var(--na-accent-muted)',
                                    color: 'var(--na-accent)',
                                    padding: '1px 4px',
                                    borderRadius: '2px'
                                  }}
                                >
                                  CHOSEN
                                </span>
                              )}
                            </div>
                            <span style={{ fontFamily: 'var(--na-font-mono)', fontSize: '11px', color: 'var(--na-accent-cool)' }}>
                              {(c.prob * 100).toFixed(1)}%
                            </span>
                          </div>

                          {/* Probability Bar */}
                          <div
                            style={{
                              width: '100%',
                              height: '4px',
                              backgroundColor: 'var(--na-line)',
                              borderRadius: '2px',
                              overflow: 'hidden'
                            }}
                          >
                            <div
                              style={{
                                width: `${Math.min(100, c.prob * 100)}%`,
                                height: '100%',
                                backgroundColor: isChosen ? 'var(--na-accent)' : 'var(--na-accent-cool)'
                              }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </>
              ) : (
                <div style={{ color: 'var(--na-muted)', fontSize: '12px', textAlign: 'center', padding: '16px 0' }}>
                  Generate some text, then click any word to see what else the model considered.
                </div>
              )}
            </div>

            {/* Inference & Sampling Hyperparameters */}
            <div
              style={{
                backgroundColor: 'var(--na-surface)',
                border: '1px solid var(--na-line)',
                borderRadius: 'var(--na-radius-md)',
                padding: 'var(--na-space-4)',
                display: 'flex',
                flexDirection: 'column',
                gap: 'var(--na-space-3)'
              }}
            >
              <div
                style={{
                  fontSize: 'var(--na-text-xs)',
                  color: 'var(--na-accent)',
                  fontWeight: 600,
                  textTransform: 'uppercase'
                }}
              >
                Sampling Controls
              </div>

              {/* Temperature */}
              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px' }}>
                  <span style={{ color: 'var(--na-text-secondary)' }}>Temperature:</span>
                  <span style={{ fontFamily: 'var(--na-font-mono)', color: 'var(--na-accent)', fontWeight: 600 }}>
                    {temperature.toFixed(2)}
                  </span>
                </div>
                <input
                  type="range"
                  min="0.1"
                  max="2.0"
                  step="0.05"
                  value={temperature}
                  disabled={isGenerating}
                  onChange={(e) => setTemperature(parseFloat(e.target.value))}
                  style={{ width: '100%', accentColor: 'var(--na-accent)' }}
                />
              </div>

              {/* Top-K */}
              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px' }}>
                  <span style={{ color: 'var(--na-text-secondary)' }}>Top-K Truncation:</span>
                  <span style={{ fontFamily: 'var(--na-font-mono)', color: 'var(--na-accent-cool)', fontWeight: 600 }}>
                    {topK}
                  </span>
                </div>
                <input
                  type="range"
                  min="1"
                  max="50"
                  step="1"
                  value={topK}
                  disabled={isGenerating}
                  onChange={(e) => setTopK(parseInt(e.target.value, 10))}
                  style={{ width: '100%', accentColor: 'var(--na-accent-cool)' }}
                />
              </div>

              {/* Top-P */}
              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px' }}>
                  <span style={{ color: 'var(--na-text-secondary)' }}>Top-P (Nucleus):</span>
                  <span style={{ fontFamily: 'var(--na-font-mono)', color: 'var(--na-accent-cool)', fontWeight: 600 }}>
                    {topP.toFixed(2)}
                  </span>
                </div>
                <input
                  type="range"
                  min="0.1"
                  max="1.0"
                  step="0.05"
                  value={topP}
                  disabled={isGenerating}
                  onChange={(e) => setTopP(parseFloat(e.target.value))}
                  style={{ width: '100%', accentColor: 'var(--na-accent-cool)' }}
                />
              </div>

              {/* Min-P (Relative Threshold) */}
              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px' }}>
                  <span style={{ color: 'var(--na-text-secondary)' }}>Min-P Threshold:</span>
                  <span style={{ fontFamily: 'var(--na-font-mono)', color: 'var(--na-accent-cool)', fontWeight: 600 }}>
                    {minP.toFixed(2)}
                  </span>
                </div>
                <input
                  type="range"
                  min="0.0"
                  max="0.5"
                  step="0.01"
                  value={minP}
                  disabled={isGenerating}
                  onChange={(e) => setMinP(parseFloat(e.target.value))}
                  style={{ width: '100%', accentColor: 'var(--na-accent-cool)' }}
                />
              </div>

              {/* Repetition Penalty */}
              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px' }}>
                  <span style={{ color: 'var(--na-text-secondary)' }}>Repetition Penalty:</span>
                  <span style={{ fontFamily: 'var(--na-font-mono)', color: 'var(--na-accent)', fontWeight: 600 }}>
                    {repetitionPenalty.toFixed(2)}
                  </span>
                </div>
                <input
                  type="range"
                  min="1.0"
                  max="1.5"
                  step="0.05"
                  value={repetitionPenalty}
                  disabled={isGenerating}
                  onChange={(e) => setRepetitionPenalty(parseFloat(e.target.value))}
                  style={{ width: '100%', accentColor: 'var(--na-accent)' }}
                />
              </div>

              {/* Max Tokens & Seed */}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 'var(--na-space-3)' }}>
                <div>
                  <label style={{ fontSize: '11px', color: 'var(--na-muted)' }}>Max Tokens:</label>
                  <input
                    type="number"
                    min="5"
                    max="200"
                    value={maxTokens}
                    disabled={isGenerating}
                    onChange={(e) => setMaxTokens(parseInt(e.target.value, 10) || 50)}
                    style={{
                      width: '100%',
                      backgroundColor: 'var(--na-raised)',
                      border: '1px solid var(--na-line)',
                      borderRadius: 'var(--na-radius-sm)',
                      padding: '4px 8px',
                      color: 'var(--na-text)',
                      fontFamily: 'var(--na-font-mono)',
                      fontSize: '12px',
                      boxSizing: 'border-box'
                    }}
                  />
                </div>
                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <label style={{ fontSize: '11px', color: 'var(--na-muted)' }}>Seed:</label>
                    <button
                      onClick={() => setSeed(Math.floor(Math.random() * 100000))}
                      style={{
                        background: 'none',
                        border: 'none',
                        color: 'var(--na-accent)',
                        fontSize: '10px',
                        cursor: 'pointer',
                        padding: 0
                      }}
                    >
                      🎲 Random
                    </button>
                  </div>
                  <input
                    type="number"
                    value={seed}
                    disabled={isGenerating}
                    onChange={(e) => setSeed(parseInt(e.target.value, 10) || 0)}
                    style={{
                      width: '100%',
                      backgroundColor: 'var(--na-raised)',
                      border: '1px solid var(--na-line)',
                      borderRadius: 'var(--na-radius-sm)',
                      padding: '4px 8px',
                      color: 'var(--na-text)',
                      fontFamily: 'var(--na-font-mono)',
                      fontSize: '12px',
                      boxSizing: 'border-box'
                    }}
                  />
                </div>
              </div>
            </div>
          </div>
        </div>
      ) : (
        <AdaptationPanel onOpenCodex={onOpenCodex} />
      )}
    </div>
  </div>
);
};
