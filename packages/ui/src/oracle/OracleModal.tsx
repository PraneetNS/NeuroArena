import React, { useState, useRef, useEffect, useMemo } from 'react';
import * as m from 'motion/react-m';
import { KEYMAP } from '@na/game-core';
import { AdaptationPanel } from './AdaptationPanel.js';
import { AttentionBeams, BeamToken, HeadPicker } from '../beams/AttentionBeams.js';
import { AttentionSource, useAttention, useAttentionSource } from '../beams/useAttention.js';
import { HeadChoice, averageRows, headHue, rowsFor, strongestLinks, windowStart } from '../beams/beamCore.js';
import { MotionRoot, modalVariants, useCalm } from '../motion/index.js';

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
  /** The model that wrote it, which may not be the one chosen now. */
  modelId?: string;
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
  /** Weights and tokenizer of a model, to show what it looks at. Null when they are not at hand. Without it there are no beams. */
  loadAttentionSource?: (id: string) => Promise<AttentionSource | null>;
  /** Shown above the recorded runs: teaching the Elder live. */
  teach?: React.ReactNode;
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

// Expected words in the calm colour, surprising ones in red.
const getSurpriseColor = (surprise: number): string => (surprise < 2 ? 'var(--na-success)' : surprise < 4.5 ? 'var(--na-warning)' : 'var(--na-danger)');

const Slider: React.FC<{ label: string; hint: string; min: number; max: number; step: number; value: number; digits?: number; disabled: boolean; onChange: (v: number) => void }> = ({ label, hint, value, digits = 2, onChange, ...input }) => (
  <label className="na-oracle-slider" title={hint}>
    <span>{label}</span><output>{value.toFixed(digits)}</output>
    <input type="range" value={value} onChange={(e) => onChange(Number(e.target.value))} {...input} />
  </label>
);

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
  onPrompted,
  loadAttentionSource,
  teach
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
  const [run, setRun] = useState(0); // counts generations, so attention read from an old text is never drawn on a new one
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

  // What the model looked at. The beams walk through the text at a pace one can follow; the text itself never waits.
  const calm = useCalm();
  const [beamsOn, setBeamsOn] = useState(true);
  const [choice, setChoice] = useState<HeadChoice>({ layer: null, head: null });
  const [walk, setWalk] = useState(-1);
  const textKey = `${activeBranchId}:${run}`;
  const written = activeTokens.length;
  // With one or two processor cores the second model would slow the first one down, so it waits until the text is done.
  const mayRead = isOpen && beamsOn && written > 0 && (!isGenerating || (navigator.hardwareConcurrency ?? 4) > 2);
  const { source, problem: noSource } = useAttentionSource(activeBranch.modelId, loadAttentionSource, mayRead);
  const promptIds = useMemo(() => {
    if (!source || !written) return null;
    const ids = Array.from(source.tokenizer.encode(activeBranch.prompt));
    return ids.length ? ids : [0]; // an empty prompt is read as token 0
  }, [source, activeBranch.prompt, written > 0]);
  const ids = useMemo(() => [...(promptIds ?? []), ...activeTokens.map((t) => t.tokenId)], [promptIds, activeTokens]);
  const offset = promptIds?.length ?? 0;
  const latest = written - 1;
  const step = selectedTokenIndex !== null && selectedTokenIndex < written ? selectedTokenIndex : Math.min(walk, latest);
  const { grid, problem: noReading } = useAttention(isOpen && beamsOn ? source : null, ids, mayRead && promptIds && step >= 0 ? offset + step : -1, textKey);
  const beamProblem = noSource ?? noReading;
  const following = Boolean(source && mayRead && !beamProblem);
  useEffect(() => { setWalk(-1); }, [textKey]);
  const newest = useRef(latest);
  newest.current = latest;
  const behind = walk < latest;
  useEffect(() => {
    if (!behind) return;
    if (!following || calm || walk < 0) { setWalk(following && !calm ? 0 : latest); return; }
    if (!grid || selectedTokenIndex !== null) return;
    // Not restarted by every new word, or a fast model would never let it fire.
    const timer = setTimeout(() => setWalk((w) => w + Math.max(1, Math.ceil((newest.current - w) / 4))), 260);
    return () => clearTimeout(timer);
  }, [walk, behind, following, calm, grid, selectedTokenIndex, following && !calm ? 0 : latest]);
  const links = useMemo(() => (grid ? strongestLinks(averageRows(rowsFor(grid, offset + step), choice), offset + step, grid.start) : []), [grid, offset, step, choice]);
  const horizon = source && step >= 0 ? windowStart(offset + step, source.config.contextLen) : 0;
  const beamTokens = useMemo((): BeamToken[] => [
    ...(promptIds ?? []).map((id, i): BeamToken => ({ id, text: source!.tokenizer.decode([id]), state: i < horizon ? 'far' : undefined, title: i < horizon ? 'Too far back: the model no longer saw this word' : undefined })),
    ...activeTokens.map((t, i): BeamToken => ({
      id: t.tokenId, text: t.token, mark: getSurpriseColor(t.surprise), state: offset + i < horizon ? 'far' : undefined,
      title: `Word ${i + 1}. Surprise ${t.surprise.toFixed(2)} bits, entropy ${t.entropy.toFixed(2)} bits. Click to see what it came from.`
    }))
  ], [promptIds, activeTokens, source, horizon, offset]);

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

  const handleStartGeneration = async (customPrompt?: string, branchToUpdate?: string) => {
    if (isGenerating) return;
    setIsGenerating(true);
    setGenerationError(null);
    const controller = new AbortController();
    abortControllerRef.current = controller;

    const currentBranchId = branchToUpdate || activeBranchId;
    const branch = branches.find((b) => b.id === currentBranchId);
    // A fork goes on from its own words. They become its prompt, so the model really reads what is on the page.
    const goOn = Boolean(branch?.parentId && branch.tokens.length && prompt === branch.prompt);
    const effectivePrompt = customPrompt ?? (goOn ? branch!.prompt + branch!.tokens.map((t) => t.token).join('') : prompt);
    if (goOn) setPrompt(effectivePrompt);
    setSelectedTokenIndex(null);
    setRun((r) => r + 1);
    setBranches((prev) => prev.map((b) => (b.id === currentBranchId ? { ...b, prompt: effectivePrompt, tokens: [], modelId: activeModelId } : b)));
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
      modelId: activeBranch.modelId,
      label: `Fork @ Step ${stepIndex + 1} ("${candidate.tokenStr.trim()}")`
    };

    setBranches((prev) => [...prev, newBranch]);
    setActiveBranchId(newBranchId);
    setPrompt(activeBranch.prompt);
    setSelectedTokenIndex(stepIndex);
    onForkBranch?.(stepIndex, candidate);
  };

  const switchBranch = (b: OracleBranch): void => {
    if (isGenerating) return;
    setActiveBranchId(b.id);
    setPrompt(b.prompt);
    setSelectedTokenIndex(null);
  };

  const inspected = activeTokens[step] ?? null;

  return (
    <MotionRoot>
      <div className="na-oracle-veil">
        <m.div className="na-oracle" role="dialog" aria-modal="true" aria-label="The Oracle Stone" variants={modalVariants} initial="hidden" animate="shown">
          <header className="na-oracle-head">
            <div>
              <h2><span aria-hidden="true">✦</span> The Oracle Stone</h2>
              <p>{activeTab === 'communion' ? 'A language model continues text. It does not answer questions.' : 'How the Elder was taught Pride and Prejudice, from recorded runs'}</p>
            </div>
            <nav className="na-seg">
              <button type="button" aria-pressed={activeTab === 'communion'} onClick={() => setActiveTab('communion')}>Speak</button>
              <button type="button" aria-pressed={activeTab === 'finetune'} onClick={() => setActiveTab('finetune')}>Teaching the Elder new books</button>
            </nav>
            <button type="button" className="na-oracle-close" onClick={onClose} title="Close [Esc]" aria-label="Close">✕</button>
          </header>

          {activeTab === 'communion' && models.length > 0 && (
            <div className="na-oracle-model">
              <span>Speaking with</span>
              <select
                aria-label="Model to speak with" data-testid="oracle-model-select" data-mine={activeModel?.mine}
                value={activeModelId} disabled={isGenerating} onChange={(e) => onSelectModel?.(e.target.value)}
              >
                {models.map((choiceOf) => <option key={choiceOf.id} value={choiceOf.id}>{choiceOf.mine ? `${choiceOf.name} (yours)` : choiceOf.name}</option>)}
              </select>
              <span data-testid="oracle-model-detail" className="na-oracle-detail">{activeModel?.detail}</span>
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
          {activeTab === 'communion' && models.length > 0 && !models.some((one) => one.mine) && (
            <p className="na-oracle-note">You have not trained a model yet. Collect pages, train in the Workbench, and your own model will appear here.</p>
          )}
          {generationError && <p role="alert" className="na-oracle-note" data-bad>{generationError}</p>}

          {activeTab === 'communion' ? (
            <div className="na-oracle-body">
              <main>
                <section className="na-oracle-ask">
                  <textarea aria-label="Your first line" value={prompt} disabled={isGenerating} onChange={(e) => setPrompt(e.target.value)} rows={2} />
                  <div>
                    <button className="na-button na-button--primary na-button--md na-oracle-go" disabled={isGenerating} onClick={() => handleStartGeneration()}>{isGenerating ? 'Speaking…' : 'Continue this text'}</button>
                    {isGenerating
                      ? <button className="na-button na-button--danger na-button--sm" onClick={handleStop}>Stop</button>
                      : (
                        <button
                          className="na-button na-button--ghost na-button--sm"
                          onClick={() => {
                            setBranches([{ id: 'root', parentId: null, forkStep: -1, prompt, tokens: [], label: 'Main Branch' }]);
                            setActiveBranchId('root');
                            setSelectedTokenIndex(null);
                            setRun((r) => r + 1);
                          }}
                        >
                          Clear
                        </button>
                      )}
                  </div>
                  <p>
                    {PROMPT_PRESETS.map((preset) => (
                      <button key={preset.label} type="button" disabled={isGenerating} aria-pressed={prompt === preset.text} title={preset.text} onClick={() => setPrompt(preset.text)}>{preset.label}</button>
                    ))}
                  </p>
                </section>

                {branches.length > 1 && (
                  <div className="na-oracle-branches">
                    <span>Branches</span>
                    {branches.map((b) => (
                      <button key={b.id} type="button" aria-pressed={b.id === activeBranchId} disabled={isGenerating} onClick={() => switchBranch(b)}>{b.label} <small>{b.tokens.length}</small></button>
                    ))}
                    {activeLineage.length > 1 && <small title="Where this branch came from">{activeLineage.map((b) => (b.forkStep >= 0 ? `word ${b.forkStep + 1}` : 'start')).join(' → ')}</small>}
                  </div>
                )}

                <section className="na-oracle-stage">
                  <header>
                    <span className="na-oracle-count">{written === 0 ? 'Continuation' : `${written} tokens${genTokensPerSec ? `, ${Math.round(genTokensPerSec)} per second` : ''}`}</span>
                    {source && following && <HeadPicker layers={source.config.nLayers} heads={source.config.nHeads} choice={choice} onChoose={setChoice} />}
                    <span className="na-oracle-tools">
                      <button type="button" className="na-button na-button--ghost na-button--sm" aria-pressed={beamsOn} title="Show which words the model looked at" onClick={() => setBeamsOn(!beamsOn)}>Beams {beamsOn ? 'on' : 'off'}</button>
                      {written > 0 && (
                        <>
                          <button className="na-button na-button--ghost na-button--sm" onClick={handleCopyTranscript}>{copiedTranscript ? 'Copied' : 'Copy'}</button>
                          <button className="na-button na-button--ghost na-button--sm" onClick={handleDownloadMarkdown}>Save</button>
                        </>
                      )}
                    </span>
                  </header>
                  <AttentionBeams
                    tokens={beamTokens}
                    lead={promptIds ? undefined : written ? activeBranch.prompt : prompt}
                    to={step >= 0 ? offset + step : -1}
                    links={links}
                    hue={headHue(choice.head, source?.config.nHeads ?? 1)}
                    guesses={inspected?.top5.map((c) => ({ id: c.id, text: c.tokenStr, p: c.prob, chosen: c.id === inspected.tokenId }))}
                    guessHeader={inspected && (
                      <header>
                        <h3>What came next?</h3>
                        <p>Word {step + 1}: <b>{inspected.entropy.toFixed(2)}</b> bits unsure, <b style={{ color: getSurpriseColor(inspected.surprise) }}>{inspected.surprise.toFixed(2)}</b> bits surprised</p>
                      </header>
                    )}
                    onPickToken={(i) => { if (i >= offset && !isGenerating) setSelectedTokenIndex(i - offset); }}
                    onPickGuess={isGenerating ? undefined : (g) => handleForkCandidate(step, inspected!.top5.find((c) => c.id === g.id)!)}
                    tail={isGenerating && <span className="na-oracle-cursor" />}
                  />
                  <footer>
                    <span>
                      {written === 0 ? 'Beams will show which words your model looks at while it writes.'
                        : !beamsOn ? 'Click any written word to see what else the model considered.'
                          : beamProblem ?? (isGenerating && !mayRead ? 'The beams follow when the text is done.'
                            : !source ? 'Getting the beams ready…'
                              : 'A thicker beam means more attention. Click a written word to see what it came from, or a guess to try it instead.')}
                    </span>
                    <span className="na-oracle-key"><i style={{ background: 'var(--na-success)' }} />expected <i style={{ background: 'var(--na-warning)' }} />less likely <i style={{ background: 'var(--na-danger)' }} />surprising</span>
                  </footer>
                </section>
              </main>

              <aside>
                <h3>How it picks words</h3>
                <Slider label="Temperature" hint="Higher takes more risks" min={0.1} max={2} step={0.05} value={temperature} disabled={isGenerating} onChange={setTemperature} />
                <Slider label="Top-K" hint="Choose only among this many best guesses" min={1} max={50} step={1} digits={0} value={topK} disabled={isGenerating} onChange={setTopK} />
                <Slider label="Top-P" hint="Choose among the best guesses that together reach this chance" min={0.1} max={1} step={0.05} value={topP} disabled={isGenerating} onChange={setTopP} />
                <Slider label="Min-P" hint="Drop guesses this much weaker than the best one" min={0} max={0.5} step={0.01} value={minP} disabled={isGenerating} onChange={setMinP} />
                <Slider label="Repetition penalty" hint="Above 1, words already used become less likely" min={1} max={1.5} step={0.05} value={repetitionPenalty} disabled={isGenerating} onChange={setRepetitionPenalty} />
                <label className="na-oracle-number">Length in tokens
                  <input type="number" min={5} max={200} value={maxTokens} disabled={isGenerating} onChange={(e) => setMaxTokens(parseInt(e.target.value, 10) || 50)} />
                </label>
                <label className="na-oracle-number">Seed
                  <span>
                    <button type="button" className="na-button na-button--ghost na-button--sm" disabled={isGenerating} onClick={() => setSeed(Math.floor(Math.random() * 100000))}>Random</button>
                    <input type="number" value={seed} disabled={isGenerating} onChange={(e) => setSeed(parseInt(e.target.value, 10) || 0)} />
                  </span>
                </label>
                <p>The same seed and settings give the same text.</p>
              </aside>
            </div>
          ) : (
            <>
              {teach}
              <AdaptationPanel onOpenCodex={onOpenCodex} />
            </>
          )}
        </m.div>
      </div>
    </MotionRoot>
  );
};
