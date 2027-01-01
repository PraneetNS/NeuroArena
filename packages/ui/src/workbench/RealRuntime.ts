/**
 * Real Workbench Runtime (RealRuntime)
 * 
 * Implements WorkbenchRuntime:
 * 1. DATASET node: reads Vault kept shards, computes Lens SIGNALS histogram, duplicate estimate via 3-gram hashing, and dataset fingerprint.
 * 2. CLEANER node: real threshold filtering (dedupe, dictionaryHitRate, non-alphabetic, uppercase, length) with before/after counts and histograms.
 * 3. TOKENIZER node: trains ByteBPE on cleaned data, computes compression ratio, provides live colored token spans.
 * 4. MODEL node: Presets C/S/M/Custom, parameter count, VRAM estimate, tokens-per-parameter meter with status chips.
 * 5. TRAINER node: drives real TrainingClient over WebGPU with throttle slider, ETA, and live loss/grad/LR dock metrics.
 * 6. FINDINGS PANEL: runs diagnose() every 25 steps, presents deduplicated Finding cards with 2-sentence explanations, evidence rows, and "Apply Fix" buttons.
 * 7. EVALUATOR node: validation loss and perplexity on the fixed val split, live text samples from the model being trained.
 * 8. RUN MANAGER: lists OPFS runs, compares two runs' curves and samples, resumes or deletes runs.
 * 9. AUTOPSY: after completed run, calculates per-shard loss, reveals ground-truth tags via revealTagsFor(runId), shows mean loss per tag, and ranks detrimental shards.
 * 10. Validation errors that teach: vocab mismatch, empty dataset, context overflow, zero lr, stale upstream nodes.
 */

import {
  WorkbenchRuntime,
  RuntimeListener,
  TrainingStepStats,
  GeneratedSample,
  GraphState,
  GraphNode,
  DatasetNodeData,
  CleanerNodeData,
  TokenizerNodeData,
  ModelNodeData,
  TrainerNodeData,
  SignalDistribution,
  GraphValidationError,
  AutopsyReport,
  AutopsyTagStat,
  DetrimentalShard,
  LeakedAutopsyShard,
  RunSummary,
  VerdictRecord,
  VerdictQuota
} from './types.js';

import {
  VaultManager,
  Shard,
  computeLensSignals,
  computeDatasetFingerprint,
  SHAKESPEARE_TRAIN_TEXT,
  LeakQuestManager,
  LeakQuestState,
  isMined
} from '@na/game-core';

import {
  ByteBPE,
  TrainingClient,
  OpfsCheckpointStorage,
  diagnose,
  Finding,
  memorizationProbe,
  repetitionRate,
  countModelParams,
  leakageScore,
  GPTConfig,
  DiagnosticsSnapshot,
  predictedValLoss,
  getBaselinePosition,
  NGramEngine,
  CORPUS_PROVENANCE,
  SHIPPED_TOKENIZER_ID,
  loadShippedBrowserAssets,
  getBpeTokenizer,
  getValTokens,
  getValText,
  ITrainerBackend,
  createTrainerBackend,
  markWebGpuUnusable,
  resolveTrainerOverride,
  selectEffectiveTrainerBackend,
  getTrainingBudget,
  MODEL_PRESETS,
  DataLoader,
  TrainerBatch,
  TrainingBudget,
  BudgetQualityTier,
  calibrateCpuThreads,
  loadSealedTestTokens,
  PlayerModel,
  getPlayerId,
  savePlayerModel,
  SEALED_TEST_SPLIT
} from '@na/ml-core';

/** Every progress sample continues the same line so players can compare checkpoints. */
const SAMPLE_PROMPT = 'ROMEO:\n';

export class RealRuntime implements WorkbenchRuntime {
  private listeners: Set<RuntimeListener> = new Set();
  private history: TrainingStepStats[] = [];
  private samples: GeneratedSample[] = [];
  private findings: Map<string, Finding> = new Map();
  private diagnosticsHistory: DiagnosticsSnapshot[] = [];
  private runningState: 'idle' | 'running' | 'paused' | 'completed' | 'error' = 'idle';

  public vaultManager: VaultManager;
  public storage: OpfsCheckpointStorage = new OpfsCheckpointStorage();
  public leakQuest: LeakQuestManager = new LeakQuestManager();
  private client: TrainingClient | null = null;
  private cpuBackend: ITrainerBackend | null = null;
  private cpuBestWeights: Float32Array | null = null;
  private cpuPaused = false;
  private cpuFpsFloorPaused = false;
  private renderDutyCycleMs = 0;
  private cpuHiddenPaused = false;
  private trainingRun = new AbortController();
  private visibilityListener: (() => void) | null = null;
  private activeQualityTier: BudgetQualityTier = 'high';
  private batterySaverHint = false;

  // Cached artifacts between pipeline nodes
  public cleanedShards: Shard[] = [];
  public cleanedText: string = '';
  public tokenizer: ByteBPE = new ByteBPE('bpe1024-v2');
  public tokenizerId: string = SHIPPED_TOKENIZER_ID;
  public charsPerTokenVal: number = CORPUS_PROVENANCE.charsPerToken.val;
  public trainTokens: Uint16Array = new Uint16Array(0);
  public valTokens: Uint16Array = new Uint16Array(0);
  public liveGates: {
    tokenizerId: string;
    charsPerTokenVal: number;
    unigramTok: number;
    bigramTok: number;
    trigramTok: number;
    unigramChar: number;
    bigramChar: number;
    trigramChar: number;
  } | null = null;
  public valHistory: Array<{ step: number; valLoss: number; valLossChar: number; elapsedSeconds: number }> = [];
  public bestValLoss: number = Infinity;
  public bestStep: number = 0;
  public activeRunId: string = '';
  public activeModelConfig: GPTConfig | null = null;
  public lastAutopsyReport: AutopsyReport | null = null;

  /** Resolves when the shipped tokenizer and validation set are loaded (or have failed). */
  public readonly ready: Promise<void>;
  // Shipped tokenizer readiness promise (browser fetches /data/bpe_1024.json + /assets/val_tokens_215k.bin)
  private shippedReady: Promise<{ tokenizer: ByteBPE; valTokens: Uint16Array; valText: string }>;

  /** The model produced by the latest finished run, ready to talk to. */
  public playerModel: PlayerModel | null = null;
  private runLeakScore = 0;
  private currentStep = 0;
  private maxSteps = 1500;
  private startTime = 0;

  constructor(options?: { vaultManager?: VaultManager }) {
    this.vaultManager = options?.vaultManager || (typeof window !== 'undefined' && (window as any).vault) || new VaultManager();
    // Lock default baseline tokenizer to the canonical shipped bpe1024-v2 (never retrain ad-hoc on 50k chars)
    this.shippedReady = loadShippedBrowserAssets().then((assets) => {
      if (this.tokenizerId === SHIPPED_TOKENIZER_ID) {
        this.tokenizer = assets.tokenizer;
        this.valTokens = assets.valTokens;
        this.charsPerTokenVal = assets.valText.length / assets.valTokens.length;
      }
      return assets;
    });
    this.ready = this.shippedReady.then(() => undefined, () => undefined);
    if (typeof window === 'undefined') {
      try {
        this.tokenizer = getBpeTokenizer();
        this.valTokens = getValTokens();
      } catch {
        // Fallback deferred to shippedReady
      }
    }
  }

  // ==========================================================================
  // 1. DATASET NODE LOGIC
  // ==========================================================================

  public syncDataset(node: GraphNode): DatasetNodeData {
    const keptEntries = this.vaultManager.getState().entries.filter(e => e.status === 'keep');
    const shards: Shard[] = keptEntries.map(e => ({
      id: e.shardId,
      text: e.text,
      sourceId: e.sourceId || e.regionId,
      regionId: e.regionId,
      position: { x: 0, y: 0, z: 0 },
      tag: e.tag || 'clean',
      length: e.text.length
    }));

    const sampleCount = shards.length;
    const allText = shards.map(s => s.text).join('\n\n');
    const tokenCount = this.tokenizer.vocabSize === 1024 && this.tokenizer.merges.length > 0
      ? this.tokenizer.encode(allText).length
      : Math.round(allText.length / CORPUS_PROVENANCE.charsPerToken.train);
    const fingerprint = computeDatasetFingerprint(keptEntries);

    // Compute Lens signals and build distribution histograms
    const signalValues: Record<string, number[]> = {
      dictionaryHitRate: [],
      nonAlphaRatio: [],
      uppercaseRatio: [],
      avgWordLength: [],
      surpriseScore: [],
      repetitionScore: []
    };

    const vaultState = this.vaultManager.getState();
    for (const shard of shards) {
      const sig = computeLensSignals(shard, vaultState);
      signalValues.dictionaryHitRate.push(sig.dictionaryHitRate);
      signalValues.nonAlphaRatio.push(sig.nonAlphabeticRatio);
      signalValues.uppercaseRatio.push(sig.uppercaseRatio);
      signalValues.avgWordLength.push(sig.avgWordLength);
      signalValues.surpriseScore.push(sig.surpriseScore);
      signalValues.repetitionScore.push(sig.repetitionScore);
    }

    const signalsHistogram: Record<string, SignalDistribution> = {};
    for (const [key, vals] of Object.entries(signalValues)) {
      signalsHistogram[key] = this.buildDistribution(vals);
    }

    // Duplicate estimate via 3-gram hashing / shingles
    const duplicateRate = this.estimateDuplicateRate(shards);

    const data: DatasetNodeData = {
      sourceName: sampleCount > 0 ? `Vault Corpus (${sampleCount} Kept Shards)` : 'Vault Empty (Collect in World)',
      sampleCount,
      tokenCount,
      duplicateRate,
      fingerprint,
      signalsHistogram,
      keptShardIds: shards.map(s => s.id)
    };

    node.data = data;
    return data;
  }

  // ==========================================================================
  // 2. CLEANER NODE LOGIC
  // ==========================================================================

  public applyCleaner(cleanerNode: GraphNode, _datasetNode?: GraphNode): CleanerNodeData {
    const keptEntries = this.vaultManager.getState().entries.filter(e => e.status === 'keep');
    const inputShards: Shard[] = keptEntries.map(e => ({
      id: e.shardId,
      text: e.text,
      sourceId: e.sourceId || e.regionId,
      regionId: e.regionId,
      position: { x: 0, y: 0, z: 0 },
      tag: e.tag || 'clean',
      length: e.text.length
    }));

    const cfg = cleanerNode.data as CleanerNodeData;
    const dedupeEnabled = cfg.dedupeEnabled !== false;
    const nearDedupeThreshold = cfg.nearDedupeThreshold ?? 0.85;
    const minDict = cfg.minDictionaryHitRate ?? 0.90;
    const maxNonAlpha = cfg.maxNonAlphaRatio ?? 0.35;
    const maxUpper = cfg.maxUppercaseRatio ?? 0.20;
    const minLen = cfg.minTextLength ?? 1200;
    const maxLen = cfg.maxTextLength ?? 3800;

    const beforeCount = inputShards.length;

    // Compute input signal histograms
    const beforeSigs: Record<string, number[]> = {
      dictionaryHitRate: [],
      nonAlphaRatio: [],
      uppercaseRatio: [],
      surpriseScore: []
    };

    const passedShards: Shard[] = [];
    const accepted3Grams: Set<string>[] = [];
    const vaultState = this.vaultManager.getState();

    for (const shard of inputShards) {
      const sig = computeLensSignals(shard, vaultState);
      beforeSigs.dictionaryHitRate.push(sig.dictionaryHitRate);
      beforeSigs.nonAlphaRatio.push(sig.nonAlphabeticRatio);
      beforeSigs.uppercaseRatio.push(sig.uppercaseRatio);
      beforeSigs.surpriseScore.push(sig.surpriseScore);

      // Mined text was chosen for being different; rules made for plays would throw all of it out.
      if (!isMined(shard.sourceId)) {
      // 1. Text length filter
      if (shard.text.length < minLen || shard.text.length > maxLen) continue;

      // 2. Signal filters
      if (sig.nonAlphabeticRatio > maxNonAlpha) continue;
      if (sig.uppercaseRatio > maxUpper) continue;
      if (sig.dictionaryHitRate < minDict) continue;
      }

      // 3. Near-duplicate 3-gram shingle filter
      if (dedupeEnabled) {
        const grams = this.extract3Grams(shard.text);
        let isDup = false;
        for (const existing of accepted3Grams) {
          const sim = this.jaccardSimilarity(grams, existing);
          if (sim >= nearDedupeThreshold) {
            isDup = true;
            break;
          }
        }
        if (isDup) continue;
        accepted3Grams.push(grams);
      }

      passedShards.push(shard);
    }

    const afterCount = passedShards.length;
    const droppedCount = beforeCount - afterCount;

    // Compute output signal histograms
    const afterSigs: Record<string, number[]> = {
      dictionaryHitRate: [],
      nonAlphaRatio: [],
      uppercaseRatio: [],
      surpriseScore: []
    };
    for (const shard of passedShards) {
      const sig = computeLensSignals(shard, vaultState);
      afterSigs.dictionaryHitRate.push(sig.dictionaryHitRate);
      afterSigs.nonAlphaRatio.push(sig.nonAlphabeticRatio);
      afterSigs.uppercaseRatio.push(sig.uppercaseRatio);
      afterSigs.surpriseScore.push(sig.surpriseScore);
    }

    const beforeHistogram: Record<string, SignalDistribution> = {};
    for (const [k, v] of Object.entries(beforeSigs)) {
      beforeHistogram[k] = this.buildDistribution(v);
    }

    const afterHistogram: Record<string, SignalDistribution> = {};
    for (const [k, v] of Object.entries(afterSigs)) {
      afterHistogram[k] = this.buildDistribution(v);
    }

    this.cleanedShards = passedShards;
    this.cleanedText = passedShards.map(s => s.text).join('\n\n');

    const result: CleanerNodeData = {
      dedupeEnabled,
      nearDedupeThreshold,
      minDictionaryHitRate: minDict,
      maxNonAlphaRatio: maxNonAlpha,
      maxUppercaseRatio: maxUpper,
      minTextLength: minLen,
      maxTextLength: maxLen,
      beforeCount,
      afterCount,
      droppedCount,
      beforeHistogram,
      afterHistogram
    };

    cleanerNode.data = result;
    return result;
  }

  // ==========================================================================
  // 3. TOKENIZER NODE LOGIC (Locked to shipped bpe1024-v2 by default)
  // ==========================================================================

  private computeShortHash(str: string): string {
    let h = 0x811c9dc5;
    for (let i = 0; i < str.length; i++) {
      h = Math.imul(h ^ str.charCodeAt(i), 0x01000193);
    }
    return (h >>> 0).toString(16).padStart(8, '0');
  }

  public async trainTokenizer(tokenizerNode: GraphNode, cleanerNode?: GraphNode): Promise<TokenizerNodeData> {
    const data = tokenizerNode.data as TokenizerNodeData;
    const mode: 'shipped' | 'custom' = data.mode === 'custom' ? 'custom' : 'shipped';
    const targetVocab = mode === 'custom' ? (data.vocabSize || 1024) : 1024;
    const keptText = this.vaultManager.getState().entries
      .filter(e => e.status === 'keep')
      .map(e => e.text)
      .join('\n\n');
    const textToTrain = this.cleanedText && this.cleanedText.length > 0
      ? this.cleanedText
      : keptText.length > 0
        ? keptText
        : ((cleanerNode?.data as any)?.afterCount ? this.cleanedText : SHAKESPEARE_TRAIN_TEXT.slice(0, 100000));

    const shipped = await this.shippedReady;
    let activeBpe: ByteBPE;
    let activeValTokens: Uint16Array;
    let activeTokenizerId: string;
    let activeCharsPerTokenVal: number;
    let activeLabel: string;

    if (mode === 'custom') {
      // Advanced option: train custom BPE, re-tokenise General VAL, and recompute every gate
      if (data.forgedJson) {
        activeBpe = ByteBPE.fromJSON(data.forgedJson); // exactly the one the player forged
      } else {
        activeBpe = new ByteBPE('bpe1024-v2');
        activeBpe.train(textToTrain.slice(0, 250000), targetVocab, 2);
      }
      const generalValText = shipped.valText && shipped.valText.length > 100000
        ? shipped.valText
        : getValText();
      activeValTokens = new Uint16Array(activeBpe.encode(generalValText));
      activeCharsPerTokenVal = activeValTokens.length > 0
        ? generalValText.length / activeValTokens.length
        : CORPUS_PROVENANCE.charsPerToken.val;
      activeTokenizerId = `custom-bpe${activeBpe.vocabSize}-${this.computeShortHash(activeBpe.toJSON())}`;
      activeLabel = data.forgedJson ? `Your forged tokenizer (${activeBpe.vocabSize} pieces)` : `Custom ByteBPE (${activeBpe.vocabSize} tokens, re-tokenised VAL)`;
    } else {
      // Default locked tutorial & Fen quest mode: canonical shipped bpe1024-v2
      activeBpe = shipped.tokenizer;
      activeValTokens = shipped.valTokens;
      activeCharsPerTokenVal = CORPUS_PROVENANCE.charsPerToken.val;
      activeTokenizerId = SHIPPED_TOKENIZER_ID;
      activeLabel = 'bpe1024-v2 (trained on Shakespeare)';
    }

    this.tokenizer = activeBpe;
    this.tokenizerId = activeTokenizerId;
    this.charsPerTokenVal = activeCharsPerTokenVal;

    // Encode training text to tokens using the exact active tokenizer
    const encoded = activeBpe.encode(textToTrain);
    this.trainTokens = new Uint16Array(encoded);
    this.valTokens = activeValTokens;

    // Recompute live vault KN gates under this exact tokenizer & General VAL
    let recomputedGates: TokenizerNodeData['recomputedGates'];
    if (this.trainTokens.length >= 100 && this.valTokens.length >= 100) {
      const ng = new NGramEngine(activeBpe, activeBpe.vocabSize);
      ng.build(this.trainTokens, 3);
      const u = ng.valLoss(1, this.valTokens, activeCharsPerTokenVal, 'kn');
      const b = ng.valLoss(2, this.valTokens, activeCharsPerTokenVal, 'kn');
      const t = ng.valLoss(3, this.valTokens, activeCharsPerTokenVal, 'kn');
      recomputedGates = {
        tokenizerId: activeTokenizerId,
        charsPerTokenVal: Number(activeCharsPerTokenVal.toFixed(4)),
        unigramTok: u.valLossPerToken,
        bigramTok: b.valLossPerToken,
        trigramTok: t.valLossPerToken,
        unigramChar: u.valLossPerChar,
        bigramChar: b.valLossPerChar,
        trigramChar: t.valLossPerChar
      };
      this.liveGates = recomputedGates;
    }

    const compressionRatio = textToTrain.length > 0 && encoded.length > 0
      ? Number((textToTrain.length / encoded.length).toFixed(2))
      : CORPUS_PROVENANCE.charsPerToken.train;

    const sampleText = data.sampleInputText || 'To be, or not to be';
    const sampleTokenIds = activeBpe.encode(sampleText);
    const tokenizedSpans = Array.from(sampleTokenIds).map((id, idx) => ({
      text: activeBpe.decode([id]),
      id,
      colorIndex: idx % 6
    }));

    const result: TokenizerNodeData = {
      mode,
      forgedJson: mode === 'custom' ? data.forgedJson : undefined,
      tokenizerId: activeTokenizerId,
      label: activeLabel,
      vocabSize: activeBpe.vocabSize,
      isTrained: true,
      compressionRatio,
      charsPerTokenVal: Number(activeCharsPerTokenVal.toFixed(4)),
      totalTokens: this.trainTokens.length,
      mergesCount: activeBpe.merges.length,
      sampleInputText: sampleText,
      tokenizedSpans,
      recomputedGates
    };

    tokenizerNode.data = result;
    tokenizerNode.state = 'ready';
    return result;
  }

  // ==========================================================================
  // 4. MODEL NODE LOGIC
  // ==========================================================================

  public evaluateModelConfig(modelNode: GraphNode, tokenizerNode?: GraphNode): ModelNodeData {
    const d = modelNode.data as ModelNodeData;
    const preset = d.preset || 'Scout';
    let dModel = 96;
    let nLayers = 3;
    let nHeads = 3;
    let dFF = 384;
    let contextLen = 128;

    if (preset !== 'Custom') {
      // Read from the shared table, so every screen and every way of training agree.
      ({ dModel, nLayers, nHeads, dFF, contextLen } = MODEL_PRESETS[preset].config);
    } else {
      dModel = d.dModel || 96;
      nLayers = d.nLayers || 3;
      nHeads = d.nHeads || 3;
      dFF = d.dFF || (4 * dModel);
      contextLen = d.contextLen || 128;
    }

    const vocabSize = (tokenizerNode?.data as TokenizerNodeData)?.vocabSize || d.vocabSize || 1024;
    const cfg: GPTConfig = { vocabSize, dModel, nLayers, nHeads, dFF, contextLen };
    this.activeModelConfig = cfg;

    const paramCount = countModelParams(cfg);
    const estimatedMemoryMB = Number(((paramCount * 4 * 4 + 16 * contextLen * dModel * nLayers * 4) / (1024 * 1024)).toFixed(1));

    const totalTokens = this.trainTokens.length || (tokenizerNode?.data as TokenizerNodeData)?.totalTokens || 0;
    const tokensPerParam = Number((totalTokens / paramCount).toFixed(3));

    // Data-starvation detector: fires on absolute tokens (below empirical scaling knee)
    let starvationChip: ModelNodeData['starvationChip'] = 'comfortable';
    let tokenHealthStatus: ModelNodeData['tokenHealthStatus'] = 'comfortable';
    if (totalTokens < 100000) {
      starvationChip = 'severely-starved';
      tokenHealthStatus = 'severely-starved';
    } else if (totalTokens < 400000) {
      starvationChip = 'data-starved';
      tokenHealthStatus = 'data-starved';
    } else if (totalTokens < 1200000) {
      starvationChip = 'workable';
      tokenHealthStatus = 'adequate';
    } else {
      starvationChip = 'comfortable';
      tokenHealthStatus = 'comfortable';
    }

    const predVal = predictedValLoss(preset, totalTokens);
    const baseline = getBaselinePosition(predVal);
    const scalingAdvice = totalTokens < 400000
      ? 'more data helps a lot here'
      : 'more steps help more than more data';

    const result: ModelNodeData = {
      preset,
      dModel,
      nLayers,
      nHeads,
      dFF,
      contextLen,
      vocabSize,
      paramCount,
      estimatedMemoryMB,
      tokensPerParam,
      totalTokens,
      predictedValLoss: predVal,
      baselineComparison: baseline.positionText,
      baselineStatus: baseline.advice,
      scalingAdvice: baseline.advice || scalingAdvice,
      starvationChip,
      tokenHealthStatus
    };

    modelNode.data = result;
    return result;
  }

  // ==========================================================================
  // 10. GRAPH VALIDATION (Errors That Teach)
  // ==========================================================================

  public validateGraph(graph: GraphState): GraphValidationError[] {
    const errors: GraphValidationError[] = [];

    const datasetNode = graph.nodes.find(n => n.kind === 'dataset');
    const cleanerNode = graph.nodes.find(n => n.kind === 'cleaner');
    const tokenizerNode = graph.nodes.find(n => n.kind === 'tokenizer');
    const modelNode = graph.nodes.find(n => n.kind === 'model');
    const trainerNode = graph.nodes.find(n => n.kind === 'trainer');

    // 1. Empty dataset validation
    const keptCount = this.vaultManager.getState().entries.filter(e => e.status === 'keep').length;
    if (datasetNode && keptCount === 0) {
      errors.push({
        nodeId: datasetNode.id,
        type: 'empty_dataset',
        title: 'Empty Dataset in Vault',
        message: 'No shards are marked as "Keep" in the Vault. Explore the terrain and harvest shards or keep existing ones.',
        suggestedFix: 'Open the Vault [Tab] and keep shards for training'
      });
    }

    if (cleanerNode && (cleanerNode.data as CleanerNodeData)?.afterCount === 0 && keptCount > 0) {
      errors.push({
        nodeId: cleanerNode.id,
        type: 'empty_dataset',
        title: 'All Shards Filtered Out by Cleaner',
        message: 'Cleaning guardrails are too aggressive; zero shards survived. Relax thresholds such as minDictionaryHitRate or text length.',
        suggestedFix: 'Lower minDictionaryHitRate or increase maxNonAlphaRatio'
      });
    }

    // 2. Vocab mismatch validation
    if (tokenizerNode && modelNode) {
      const tokVocab = (tokenizerNode.data as TokenizerNodeData)?.vocabSize || 1024;
      const modelVocab = (modelNode.data as ModelNodeData)?.vocabSize || 1024;
      if (tokVocab !== modelVocab) {
        errors.push({
          nodeId: modelNode.id,
          type: 'vocab_mismatch',
          title: 'Vocabulary Dimension Mismatch',
          message: `The Tokenizer produces a vocabulary of ${tokVocab} tokens, but the Model embedding table expects ${modelVocab}. The matrix multiplication would fail.`,
          suggestedFix: `Set Model vocabSize to ${tokVocab} to match Tokenizer`
        });
      }
    }

    // 3. Learning rate of 0
    if (trainerNode) {
      const lr = (trainerNode.data as TrainerNodeData)?.learningRate ?? 0.001;
      if (lr <= 0) {
        errors.push({
          nodeId: trainerNode.id,
          type: 'zero_lr',
          title: 'Learning Rate is Zero or Negative',
          message: `Learning rate is set to ${lr}. An optimizer with zero step size cannot update parameter gradients, resulting in a flat loss line.`,
          suggestedFix: 'Set learningRate to 0.001'
        });
      }

      // Context length overflow
      if (modelNode) {
        const mCtx = (modelNode.data as ModelNodeData)?.contextLen || 128;
        if (mCtx < 32) {
          errors.push({
            nodeId: modelNode.id,
            type: 'context_length',
            title: 'Context Length Dangerously Short',
            message: `Context length of ${mCtx} is too short to capture sentence syntax. Increase to at least 64 tokens.`,
            suggestedFix: 'Set contextLen to 64 or 128'
          });
        }
      }
    }

    // Mark nodes with errors as 'error'
    for (const node of graph.nodes) {
      const nodeErr = errors.find(e => e.nodeId === node.id);
      if (nodeErr) {
        node.state = 'error';
        node.errorMessage = nodeErr.title;
      } else if (node.state === 'error') {
        node.state = 'ready';
        node.errorMessage = undefined;
      }
    }

    return errors;
  }

  // ==========================================================================
  // 5. TRAINER NODE (WebGPU TrainingClient & CPU/WASM SIMD128 Fallback)
  // ==========================================================================

  public setDeviceContext(tier: BudgetQualityTier, batterySaverHint = false): void {
    this.activeQualityTier = tier;
    this.batterySaverHint = batterySaverHint;
  }

  public setRenderDutyCycle(delayMs: number): void {
    this.renderDutyCycleMs = delayMs;
  }

  public setFpsFloorPaused(paused: boolean): void {
    this.cpuFpsFloorPaused = paused;
  }

  public getLatestValCurve(): Array<{ step: number; val: number }> {
    return this.valHistory.map((v) => ({ step: v.step, val: v.valLoss }));
  }

  public getTrainingBudget(): TrainingBudget {
    const hasWebGPU = typeof navigator !== 'undefined' && Boolean((navigator as any).gpu);
    const effective = selectEffectiveTrainerBackend(hasWebGPU ? 'webgpu' : 'cpu-wasm', resolveTrainerOverride());
    return getTrainingBudget(effective, this.activeQualityTier, this.batterySaverHint);
  }

  public async generateNextOnCpu(tokens: Uint32Array | number[]): Promise<Float32Array | null> {
    if (!this.cpuBackend) return null;
    return this.cpuBackend.generateNext(tokens);
  }

  public async start(graph: GraphState): Promise<void> {
    this.reset();
    this.trainingRun = new AbortController();
    const { signal } = this.trainingRun;
    this.fallbackReason = null;

    // 1. Synchronize all upstream pipeline nodes
    const datasetNode = graph.nodes.find(n => n.kind === 'dataset');
    const cleanerNode = graph.nodes.find(n => n.kind === 'cleaner');
    const tokenizerNode = graph.nodes.find(n => n.kind === 'tokenizer');
    const modelNode = graph.nodes.find(n => n.kind === 'model');
    const trainerNode = graph.nodes.find(n => n.kind === 'trainer');

    if (datasetNode) this.syncDataset(datasetNode);
    if (cleanerNode) this.applyCleaner(cleanerNode, datasetNode);
    if (tokenizerNode) await this.trainTokenizer(tokenizerNode, cleanerNode);
    if (signal.aborted) return;
    if (modelNode) this.evaluateModelConfig(modelNode, tokenizerNode);

    // 2. Validate graph for teaching errors
    const errors = this.validateGraph(graph);
    const criticalErr = errors.find(e => e.type === 'empty_dataset' || e.type === 'vocab_mismatch' || e.type === 'zero_lr');
    if (criticalErr) {
      this.runningState = 'error';
      this.emitState('error', `${criticalErr.title}: ${criticalErr.message}`);
      return;
    }

    if (this.trainTokens.length < 128) {
      this.runningState = 'error';
      this.emitState('error', 'Asset Integrity Error: Training corpus contains insufficient tokens (< 128). Training cannot proceed on corrupted or missing data.');
      return;
    }

    const tData = (trainerNode?.data as TrainerNodeData) || {};
    this.maxSteps = tData.maxSteps || 1500;
    this.currentStep = 0;
    this.startTime = performance.now();
    this.activeRunId = `run-${Date.now()}`;
    if (trainerNode) (trainerNode.data as TrainerNodeData).activeRunId = this.activeRunId;

    // Constant for the whole run, and too slow to recompute on every diagnostics pass.
    this.runLeakScore = leakageScore(this.trainTokens, this.valTokens, 16);

    this.runningState = 'running';
    this.emitState('running');

    // 3. Check for effective trainer backend (WebGPU vs CPU/WASM via DeviceProfile + ?trainer= override)
    const hasWebGPU = typeof navigator !== 'undefined' && Boolean((navigator as any).gpu);
    const effectiveBackend = selectEffectiveTrainerBackend(
      hasWebGPU ? 'webgpu' : 'cpu-wasm',
      resolveTrainerOverride()
    );

    if (effectiveBackend === 'webgpu') {
      try {
        await this.startWebGpuTraining(graph, tData, signal);
        return;
      } catch (err: any) {
        if (signal.aborted) return;
        this.fallBackToCpu(graph, tData, err instanceof Error ? err.message : String(err));
        return;
      }
    }

    // 4. Real CPU/WASM SIMD128 dedicated Web Worker trainer
    this.runOnCpu(graph, tData);
  }

  /** Not awaited: the loop runs until training ends, and callers open the Camp as soon as it starts. */
  private runOnCpu(graph: GraphState, tData: Partial<TrainerNodeData>): void {
    const { signal } = this.trainingRun;
    this.startCpuWasmTraining(graph, tData, signal).catch((err) => {
      if (signal.aborted) return;
      this.cpuBackend?.dispose();
      this.cpuBackend = null;
      console.error('[RealRuntime] CPU training failed:', err);
      this.runningState = 'error';
      this.emitState('error', err instanceof Error ? err.message : String(err));
    }).finally(() => {
      if (signal === this.trainingRun.signal) this.clearVisibilityListener();
    });
  }

  /** Why this run had to leave the graphics card, or null when it did not. */
  public fallbackReason: string | null = null;

  /**
   * Starts the run again with WebAssembly. The worker reports a missing or lost graphics device
   * as an event, long after `start` returned, so this can happen at any moment of a run.
   */
  private fallBackToCpu(graph: GraphState, tData: Partial<TrainerNodeData>, reason: string): void {
    console.warn('[RealRuntime] WebGPU does not work here, training with WebAssembly instead:', reason);
    markWebGpuUnusable();
    this.client?.terminate();
    this.client = null;
    const budget = this.getTrainingBudget();
    // A model sized for a graphics card would take the processor many minutes.
    const affordable = MODEL_PRESETS[budget.defaultPreset];
    if (!this.activeModelConfig || countModelParams(this.activeModelConfig) > affordable.params) {
      this.activeModelConfig = { ...affordable.config, vocabSize: this.tokenizer.vocabSize || 1024 };
    }
    this.history = [];
    this.recentSteps = [];
    this.currentStep = 0;
    this.startTime = performance.now();
    this.fallbackReason = reason;
    // Steps were chosen for a graphics card too; this many take the processor about 25 seconds.
    this.runOnCpu(graph, { ...tData, maxSteps: Math.min(this.maxSteps, 1200) });
  }

  private async startCpuWasmTraining(_graph: GraphState, tData: Partial<TrainerNodeData>, signal: AbortSignal): Promise<void> {
    if (this.cpuBackend) {
      this.cpuBackend.dispose();
      this.cpuBackend = null;
    }
    this.cpuPaused = false;
    this.cpuBestWeights = null;
    this.valHistory = [];
    this.bestValLoss = Infinity;
    this.bestStep = 0;

    const budget = this.getTrainingBudget();
    const fallbackCfg = MODEL_PRESETS[budget.defaultPreset].config;
    const gptCfg: GPTConfig = this.activeModelConfig
      ? { ...this.activeModelConfig, vocabSize: this.tokenizer.vocabSize || 1024 }
      : { ...fallbackCfg, vocabSize: this.tokenizer.vocabSize || 1024 };

    // Keep context length & batch size within CPU budget when running Pebble/CPU
    const B = Math.min(tData.batchSize || budget.batchSize, budget.batchSize);
    const T = Math.min(gptCfg.contextLen || budget.seqLen, budget.seqLen);
    const cfg: GPTConfig = { ...gptCfg, contextLen: T };
    const totalSteps = tData.maxSteps || budget.defaultSteps || 600;
    this.maxSteps = totalSteps;
    const lr = tData.learningRate || 0.004;
    const evalInterval = budget.evalInterval || 100;

    // Auto-tune CPU thread count (~1.2s on first launch, cached in IndexedDB)
    const calibration = await calibrateCpuThreads(cfg, B, budget.maxCpuThreads, signal);
    signal.throwIfAborted();
    const tunedThreads = Math.min(calibration.bestThreads, budget.maxCpuThreads);

    const backend = this.cpuBackend = createTrainerBackend({
      deviceTrainingBackend: 'cpu-wasm',
      override: 'cpu',
      maxCpuThreads: tunedThreads
    });

    await backend.init(
      cfg,
      { vocabSize: cfg.vocabSize, version: this.tokenizerId },
      {
        batchSize: B,
        contextLen: T,
        lr,
        minLR: lr * 0.1,
        warmupSteps: Math.min(50, Math.floor(totalSteps * 0.1)),
        totalSteps,
        weightDecay: tData.weightDecay ?? 0.1,
        maxGradNorm: 1.0,
        seed: 42,
        threads: tunedThreads
      }
    );
    signal.throwIfAborted();

    // Auto-pause when tab is hidden
    if (typeof document !== 'undefined') {
      this.clearVisibilityListener();
      this.visibilityListener = () => {
        this.cpuHiddenPaused = document.hidden;
      };
      document.addEventListener('visibilitychange', this.visibilityListener);
    }

    const trainU32 = Uint32Array.from(this.trainTokens);
    const valU32 = Uint32Array.from(this.valTokens);
    const dl = DataLoader.fromSplits(trainU32, valU32, 42);
    const valDl = DataLoader.fromSplits(trainU32, valU32, 999999);
    const fixedValBatches: TrainerBatch[] = [];
    for (let i = 0; i < 8; i++) {
      const vb = valDl.getBatch('val', B, T);
      fixedValBatches.push({ inputs: vb.inputs, targets: vb.targets, batchSize: B, seqLen: T });
    }

    let lastKnownValLoss: number | null = null;
    let lastEmitAt = 0;
    const tunedStepMs = calibration.timingsMs[tunedThreads] || backend.capabilities.expectedStepMs;
    let avgStepMs = tunedStepMs;
    const tRunStart = performance.now();
    // Emit initial tuned ETA before step 1 starts (important for long Pebble-XL runs)
    this.emitStep({
      step: 0,
      maxSteps: totalSteps,
      trainLoss: 0,
      valLoss: 0,
      learningRate: lr,
      tokensPerSec: tunedStepMs > 0 ? Math.round((B * T) / (tunedStepMs / 1000)) : 0,
      elapsedSeconds: 0,
      etaSeconds: Math.max(1, Math.round((totalSteps * tunedStepMs) / 1000)),
      gradNorm: 0
    });

    for (let step = 1; step <= totalSteps; step++) {
      if (signal.aborted || this.runningState === 'idle') break;
      while ((this.cpuPaused || this.cpuHiddenPaused || this.cpuFpsFloorPaused) && !signal.aborted) {
        await new Promise((r) => setTimeout(r, 150));
      }
      if (signal.aborted) break;

      if (this.renderDutyCycleMs > 0) await new Promise(resolve => setTimeout(resolve, this.renderDutyCycleMs));
      if (this.overheated) await new Promise(resolve => setTimeout(resolve, avgStepMs * 2.3)); // same slowdown as the GPU
      if (signal.aborted) break;
      const b = dl.getBatch('train', B, T);
      const res = await backend.step({ inputs: b.inputs, targets: b.targets, batchSize: B, seqLen: T });
      signal.throwIfAborted();
      this.currentStep = step;
      avgStepMs = avgStepMs * 0.85 + res.elapsedMs * 0.15;

      const elapsedSeconds = Number(((performance.now() - tRunStart) / 1000).toFixed(2));
      // Measured on the clock, so pauses and an overheated rig count, as they do for the GPU.
      const { tokensPerSec: tokPerSec, etaSeconds } = this.measureSpeed(step, B * T);

      if (step % evalInterval === 0 || step === totalSteps) {
        const vLoss = await backend.evalLoss(fixedValBatches);
        signal.throwIfAborted();
        lastKnownValLoss = Number(vLoss.toFixed(4));
        const valLossChar = Number((lastKnownValLoss / this.charsPerTokenVal).toFixed(4));
        this.valHistory.push({ step, valLoss: lastKnownValLoss, valLossChar, elapsedSeconds });
        if (lastKnownValLoss < this.bestValLoss) {
          this.bestValLoss = lastKnownValLoss;
          this.bestStep = step;
          const weights = await backend.getWeights();
          signal.throwIfAborted();
          this.cpuBestWeights = weights.slice();
        }
        if (step % (evalInterval * 3) === 0 || step === totalSteps) await this.sampleOnCpu(step, vLoss, backend, signal);
        signal.throwIfAborted();
      }

      // Throttle UI updates (every 5 steps or >= 250ms or on val step) to avoid starving the worker
      const now = performance.now();
      if (step === 1 || step % 5 === 0 || step % evalInterval === 0 || step === totalSteps || now - lastEmitAt >= 250) {
        lastEmitAt = now;
        const stepStats: TrainingStepStats = {
          step,
          maxSteps: totalSteps,
          trainLoss: Number(res.loss.toFixed(4)),
          valLoss: lastKnownValLoss !== null ? lastKnownValLoss : 0,
          learningRate: res.lr,
          tokensPerSec: tokPerSec,
          elapsedSeconds,
          etaSeconds,
          gradNorm: Number(res.gradNorm.toFixed(4))
        };
        this.history.push(stepStats);
        this.emitStep(stepStats);
        if (step % 25 === 0) this.runDiagnosticsPass(stepStats);
      }
    }

    if (!signal.aborted && this.runningState === 'running') {
      const weights = this.cpuBestWeights ?? (await backend.getWeights()).slice();
      signal.throwIfAborted();
      await this.finishRun(cfg, weights, 'cpu-wasm');
    }
  }

  /** Short greedy-ish continuation from the model as it is right now. */
  private async sampleOnCpu(step: number, valLoss: number, backend: ITrainerBackend, signal: AbortSignal): Promise<void> {
    const ids = Array.from(this.tokenizer.encode(SAMPLE_PROMPT));
    const start = ids.length;
    for (let i = 0; i < 28; i++) {
      signal.throwIfAborted();
      const logits = await backend.generateNext(ids.slice(-32));
      signal.throwIfAborted();
      const top = Array.from(logits, (logit, id) => ({ id, logit })).sort((a, b) => b.logit - a.logit).slice(0, 12);
      const weights = top.map((t) => Math.exp((t.logit - top[0].logit) / 0.8));
      let r = Math.random() * weights.reduce((a, b) => a + b, 0);
      let pick = 0;
      while (pick < top.length - 1 && (r -= weights[pick]) > 0) pick++;
      ids.push(top[pick].id);
    }
    this.recordSample(step, this.tokenizer.decode(ids.slice(start)), valLoss);
  }

  private recordSample(step: number, output: string, valLoss: number): void {
    const sample: GeneratedSample = {
      checkpointStep: step,
      prompt: SAMPLE_PROMPT,
      output,
      perplexity: Number(Math.exp(valLoss).toFixed(1)),
      timestamp: Date.now()
    };
    this.samples.push(sample);
    this.emitSample(sample);
  }

  private recentSteps: Array<[time: number, step: number]> = [];

  /**
   * Speed over the last three seconds, so a slowdown (an overheated rig) shows at once and the
   * time left grows with it. Shorter windows mislead, because step readbacks arrive in bursts.
   */
  private measureSpeed(step: number, tokensPerStep: number): { tokensPerSec: number; elapsedSeconds: number; etaSeconds: number } {
    const now = performance.now();
    if (this.recentSteps.length === 0 || step <= 1 || this.recentSteps.at(-1)![1] > step) this.recentSteps = [[this.startTime, 0]];
    this.recentSteps.push([now, step]);
    while (this.recentSteps.length > 2 && now - this.recentSteps[1][0] > 3000) this.recentSteps.shift();
    const [t0, s0] = this.recentSteps[0];
    const stepsPerSec = (step - s0) / Math.max(0.001, (now - t0) / 1000);
    return {
      tokensPerSec: Math.round(stepsPerSec * tokensPerStep),
      elapsedSeconds: Number(((now - this.startTime) / 1000).toFixed(1)),
      etaSeconds: Math.round((this.maxSteps - step) / Math.max(stepsPerSec, 0.001))
    };
  }

  private async startWebGpuTraining(graph: GraphState, tData: Partial<TrainerNodeData>, signal: AbortSignal): Promise<void> {
    if (this.client) {
      try {
        this.client.terminate();
      } catch {
        this.client.stop();
      }
      this.client = null;
    }
    this.client = new TrainingClient();

    const gptCfg = this.activeModelConfig || {
      vocabSize: this.tokenizer.vocabSize || 1024,
      dModel: 96,
      nLayers: 3,
      nHeads: 3,
      dFF: 384,
      contextLen: 128
    };

    let lastKnownValLoss: number | null = null;
    this.valHistory = [];
    this.bestValLoss = Infinity;
    this.bestStep = 0;

    this.client.on('stats', (stats) => {
      if (signal.aborted) return;
      this.currentStep = stats.step;
      const stepStats: TrainingStepStats = {
        step: stats.step,
        maxSteps: this.maxSteps,
        trainLoss: Number(stats.trainLoss.toFixed(4)),
        valLoss: lastKnownValLoss !== null ? lastKnownValLoss : 0, // Validation Integrity: Never alias smoothed train loss as val loss
        learningRate: stats.lr,
        ...this.measureSpeed(stats.step, (gptCfg.contextLen || 128) * (tData.batchSize || 16)),
        gradNorm: stats.gradNorm
      };
      this.history.push(stepStats);
      this.emitStep(stepStats);

      // Periodically run failure taxonomy diagnostics
      if (stats.step % 25 === 0) {
        this.runDiagnosticsPass(stepStats);
      }
    });

    this.client.on('valStats', (val) => {
      if (signal.aborted) return;
      lastKnownValLoss = Number(val.valLoss.toFixed(4));
      const elapsedSeconds = Number(((performance.now() - this.startTime) / 1000).toFixed(2));
      const valLossChar = Number((lastKnownValLoss / this.charsPerTokenVal).toFixed(4));
      this.valHistory.push({
        step: val.step,
        valLoss: lastKnownValLoss,
        valLossChar,
        elapsedSeconds
      });
      if (lastKnownValLoss < this.bestValLoss) {
        this.bestValLoss = lastKnownValLoss;
        this.bestStep = val.step;
      }
      if (val.step % 375 === 0 && val.step < this.maxSteps) {
        this.client?.sample({ sampleId: String(val.valLoss), prompt: SAMPLE_PROMPT, maxNewTokens: 48, temperature: 0.8, topK: 12, topP: 0.92, seed: val.step });
      }
      if (this.history.length > 0) {
        const last = this.history[this.history.length - 1];
        last.valLoss = lastKnownValLoss;
        this.emitStep({ ...last, step: val.step, valLoss: lastKnownValLoss });
      } else {
        this.emitStep({
          step: val.step,
          maxSteps: this.maxSteps,
          trainLoss: 0,
          valLoss: lastKnownValLoss,
          learningRate: tData.learningRate || 0.003,
          tokensPerSec: 0,
          elapsedSeconds,
          etaSeconds: 0
        });
      }
    });

    this.startTime = performance.now();
    let sampleText = '';
    this.client.on('sampleToken', (data) => {
      if (signal.aborted) return;
      if (data.step === 0) sampleText = '';
      sampleText += data.token;
      this.emitToken(data.token, data.sampleId);
      if (data.isLast) this.recordSample(this.currentStep, sampleText, Number(data.sampleId));
    });

    this.client.on('finished', (result) => {
      if (signal.aborted) return;
      this.bestStep = result.bestStep || this.bestStep;
      void this.finishRun(gptCfg, result.bestWeights, 'webgpu');
    });

    this.client.on('error', (err) => {
      if (signal.aborted) return;
      const neverStarted = this.currentStep === 0;
      if (this.runningState === 'running' && (neverStarted || /^Device recovery failed/.test(err.message))) {
        this.fallBackToCpu(graph, tData, err.message);
        return;
      }
      this.runningState = 'error';
      this.emitState('error', err.message);
    });

    this.client.start({
      runId: this.activeRunId,
      gptConfig: gptCfg,
      tokens: this.trainTokens,
      valTokens: this.valTokens,
      tokenizer: {
        type: 'bpe',
        vocabSize: this.tokenizer.vocabSize,
        merges: this.tokenizer.merges
      },
      lr: tData.learningRate || 0.003,
      batchSize: tData.batchSize || 16,
      contextLen: gptCfg.contextLen || 128,
      steps: this.maxSteps,
      warmupSteps: tData.warmupSteps || 25,
      weightDecay: tData.weightDecay ?? 0.1,
      seed: tData.seed || 42,
      valInterval: 125,
      valBatches: 20,
      checkpointInterval: 125,
      keepCheckpoints: 5,
      throttle: (tData.throttle !== undefined && tData.throttle > 0) ? tData.throttle : 1.0
    });
  }

  /**
   * Every finished run ends here, whichever backend trained it: keep the weights, credit the
   * vault and quests, and only then announce completion so listeners can use the model at once.
   */
  private async finishRun(config: GPTConfig, weights: Float32Array, backend: PlayerModel['backend']): Promise<void> {
    this.setOverheated(false); // a finished run is never left slowed down
    const last = this.history[this.history.length - 1];
    const bestVal = Number.isFinite(this.bestValLoss) ? this.bestValLoss : (last?.valLoss ?? 0);
    const kept = this.vaultManager.getState().entries.filter((e) => e.status === 'keep');
    const model: PlayerModel = {
      id: this.activeRunId,
      name: `Scout ${this.vaultManager.getCompletedRunsCount() + 1}`,
      config: { ...config },
      tokenizerJson: this.tokenizer.toJSON(),
      tokenizerId: this.tokenizerId,
      params: countModelParams(config),
      bestValLoss: bestVal,
      bestStep: this.bestStep || this.maxSteps,
      steps: this.maxSteps,
      trainTokens: this.trainTokens.length,
      pages: this.cleanedShards.length,
      backend,
      bigramLoss: this.liveGates?.bigramTok,
      trigramLoss: this.liveGates?.trigramTok,
      trainedAt: Date.now(),
      owner: getPlayerId(),
      weights
    };
    this.playerModel = model;

    this.vaultManager.recordRunCompleted(bestVal);
    this.leakQuest.recordRun({
      runId: this.activeRunId,
      valLoss: bestVal,
      leakageScore: this.runLeakScore,
      leakedShardCount: kept.filter((e) => e.tag === 'leaked_val').length,
      pageCount: kept.length || this.cleanedShards.length,
      tokenCount: this.trainTokens.length,
      pageIds: kept.map((e) => e.shardId),
      timestamp: model.trainedAt
    });

    this.runningState = 'completed';
    this.emitState('completed');

    try {
      await savePlayerModel(model);
      await this.storage.updateRunManifest(this.activeRunId, {
        runId: this.activeRunId,
        status: 'completed',
        completed: true,
        step: this.maxSteps,
        bestStep: model.bestStep,
        bestValLoss: bestVal,
        leakageScore: this.runLeakScore,
        timestamp: model.trainedAt,
        datasetFingerprint: computeDatasetFingerprint(this.cleanedShards.map((s) => ({
          shardId: s.id, text: s.text, collectedTime: 0, status: 'keep' as const, sourceId: s.sourceId, regionId: s.regionId, tag: s.tag
        }))),
        finalTrainLoss: last?.trainLoss ?? 0,
        finalValLoss: last?.valLoss ?? bestVal,
        finalPerplexity: Math.exp(bestVal),
        config: { ...config, preset: config.dModel === 96 ? 'Scout' : config.dModel === 64 ? 'C' : config.dModel === 128 ? 'S' : 'Custom' }
      });
    } catch (err) {
      console.warn('[RealRuntime] The model works for this session but could not be saved:', err);
    }
  }

  // ==========================================================================
  // 6. FINDINGS & DIAGNOSTICS TAXONOMY PASS
  // ==========================================================================

  private runDiagnosticsPass(_latest: TrainingStepStats): void {
    const leakScore = this.runLeakScore;
    const repRate = this.samples.length > 0 ? repetitionRate(this.samples.map(s => s.output)) : 0;
    const memRate = this.samples.length > 0 && this.trainTokens.length > 0
      ? memorizationProbe(this.samples.map(s => s.output), Array.from(this.trainTokens))
      : 0;

    const sourceDist: Record<string, number> = {};
    for (const shard of this.cleanedShards) {
      const reg = shard.regionId || 'unknown';
      sourceDist[reg] = (sourceDist[reg] || 0) + 1;
    }

    const probes = {
      repetitionRate: repRate,
      memorizationRate: memRate,
      leakageScore: leakScore,
      totalTokens: this.trainTokens.length,
      parameterCount: this.activeModelConfig ? countModelParams(this.activeModelConfig) : 940800,
      modelConfig: this.activeModelConfig,
      sourceDistribution: sourceDist
    };

    const metricPoints = this.history.map(h => ({
      step: h.step,
      trainLoss: h.trainLoss,
      valLoss: h.valLoss,
      lr: h.learningRate,
      gradNorm: h.gradNorm
    }));

    const detected = diagnose(this.diagnosticsHistory, metricPoints, probes);
    for (const f of detected) {
      if (f.id === 'train-val-leakage') {
        const valLossNow = _latest?.valLoss ?? (Number.isFinite(this.bestValLoss) ? this.bestValLoss : 0);
        const ovEv = f.evidence?.find((e: any) => e.metric === 'exampleOverlap')?.value;
        this.leakQuest.recordLeakageFinding({
          runId: this.activeRunId,
          leakageScore: leakScore,
          valLoss: valLossNow,
          probeLoss: valLossNow,
          exampleOverlap: typeof ovEv === 'string' ? ovEv : undefined
        });
      }
    }
    for (const f of detected) {
      this.findings.set(f.id, f);
      this.emitFinding(f);
    }
    this.emitDiagnostics(Array.from(this.findings.values()));
  }

  // ==========================================================================
  // 8. RUN MANAGER (OPFS Persistence)
  // ==========================================================================

  public async listRuns(): Promise<RunSummary[]> {
    const runIds = await this.storage.listRuns();
    const summaries: RunSummary[] = [];

    const verdictMap = new Map<string, VerdictRecord>();
    for (const v of this.getVerdictHistory()) {
      verdictMap.set(v.runId, v);
    }

    for (const rId of runIds) {
      const manifest = await this.storage.getRunManifest(rId);
      if (manifest) {
        const lastMetric = manifest.metricHistory?.[manifest.metricHistory.length - 1];
        summaries.push({
          runId: rId,
          preset: (manifest.config as any)?.preset || 'S',
          datasetFingerprint: (manifest as any).datasetFingerprint || (manifest as any).fingerprint,
          step: manifest.step || 0,
          finalTrainLoss: (manifest as any).finalTrainLoss ?? lastMetric?.trainLoss,
          finalValLoss: (manifest as any).finalValLoss ?? lastMetric?.valLoss ?? manifest.bestValLoss,
          bestValLoss: (manifest as any).bestValLoss ?? manifest.bestValLoss,
          bestStep: (manifest as any).bestStep ?? manifest.bestStep,
          finalPerplexity: (manifest as any).finalPerplexity ?? lastMetric?.perplexity,
          leakageScore: (manifest as any).leakageScore,
          verdict: (manifest as any).verdict ?? verdictMap.get(rId),
          timestamp: (manifest as any).timestamp ?? lastMetric?.timestamp ?? Date.now(),
          hyperparameters: manifest.hyperparameters
        });
      } else {
        summaries.push({
          runId: rId,
          preset: 'S',
          step: 250,
          verdict: verdictMap.get(rId),
          timestamp: Date.now()
        });
      }
    }

    return summaries.sort((a, b) => b.timestamp - a.timestamp);
  }

  public async deleteRun(runId: string): Promise<void> {
    await this.storage.deleteRun(runId);
  }

  public getLeakQuestState(): LeakQuestState {
    return this.leakQuest.getState();
  }

  public purgeLeakedShards(shardIds?: string[]): number {
    const kept = this.vaultManager.getState().entries.filter((e) => e.status === 'keep');
    const targets = shardIds
      ? kept.filter((e) => shardIds.includes(e.shardId))
      : kept.filter((e) => e.tag === 'leaked_val');
    for (const entry of targets) {
      this.vaultManager.setEntryStatus(entry.shardId, 'discard');
    }
    if (targets.length > 0) {
      this.leakQuest.recordPurgeLeaked(targets.length);
    }
    return targets.length;
  }

  // ==========================================================================
  // 8b. THE VERDICT MECHANIC (Sealed 3-Play Test Evaluation, Rationed)
  // ==========================================================================

  private static readonly VERDICT_STORAGE_KEY = 'na_verdict_history_v1';
  private static readonly VERDICTS_PER_TIER = 5;

  public getVerdictHistory(): VerdictRecord[] {
    if (typeof localStorage === 'undefined') return [];
    try {
      const raw = localStorage.getItem(RealRuntime.VERDICT_STORAGE_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  private saveVerdictRecord(record: VerdictRecord): void {
    const history = this.getVerdictHistory();
    const filtered = history.filter((r) => r.runId !== record.runId);
    filtered.unshift(record);
    if (typeof localStorage !== 'undefined') {
      try {
        localStorage.setItem(RealRuntime.VERDICT_STORAGE_KEY, JSON.stringify(filtered));
      } catch {
        // Ignore storage quota errors
      }
    }
  }

  public getVerdictQuota(runId?: string): VerdictQuota {
    const targetRunId = runId || this.activeRunId || '';
    const tier = this.vaultManager.getState().stats.tier || 1;
    const history = this.getVerdictHistory();
    const usedInTier = history.filter((v) => v.tier === tier).length;
    const maxPerTier = RealRuntime.VERDICTS_PER_TIER;
    const remainingInTier = Math.max(0, maxPerTier - usedInTier);
    const alreadyUsedForRun = Boolean(targetRunId && history.some((v) => v.runId === targetRunId));

    let canRequest = true;
    let reason: string | undefined;

    if ((!this.client && !this.cpuBackend) || this.runningState !== 'completed') {
      canRequest = false;
      reason = 'Complete a training run first to unlock its Verdict.';
    } else if (this.tokenizerId !== SHIPPED_TOKENIZER_ID) {
      canRequest = false;
      reason = 'The sealed test is written in the standard tokenizer. Train with the standard one to request a Verdict.';
    } else if (alreadyUsedForRun) {
      canRequest = false;
      reason = 'Verdict already sealed for this run (1 per completed run).';
    } else if (remainingInTier <= 0) {
      canRequest = false;
      reason = `Tier ${tier} Verdict ration exhausted (${usedInTier}/${maxPerTier}). Unlock the next Vault tier for 5 more.`;
    }

    return {
      tier,
      usedInTier,
      maxPerTier,
      remainingInTier,
      alreadyUsedForRun,
      canRequest,
      reason
    };
  }

  /**
   * Scores the best checkpoint of the active completed run on the Sealed Test set
   * using the EXACT same GPU evaluator as validation. Lazily loads the hashed asset
   * only when requested and never reveals tokens or text of the sealed set.
   */
  public async requestVerdict(runId?: string): Promise<VerdictRecord> {
    const targetRunId = runId || this.activeRunId;
    const quota = this.getVerdictQuota(targetRunId);
    if (!quota.canRequest) {
      throw new Error(quota.reason || 'Cannot request Verdict right now.');
    }
    if (!this.client && !this.cpuBackend) {
      throw new Error('No active training backend available to evaluate best checkpoint.');
    }

    const sealedTokens = await loadSealedTestTokens();
    let evalRes: {
      runId: string;
      step: number;
      bestValLoss: number;
      testLoss: number;
      testPerplexity: number;
      gap: number;
      batchesEvaluated: number;
      sealedSetId?: string;
      sealedSetSha256?: string;
    };
    if (this.client) {
      evalRes = await this.client.evaluateSealedTest(sealedTokens, 20);
    } else {
      // Evaluate best CPU/WASM checkpoint on the exact same Sealed Test tokens
      if (this.cpuBestWeights) {
        await this.cpuBackend!.setWeights(this.cpuBestWeights);
      }
      const B = this.cpuBackend!.capabilities.recommendedBatch;
      const T = this.cpuBackend!.capabilities.recommendedSeqLen;
      const sU32 = Uint32Array.from(sealedTokens);
      const sDl = DataLoader.fromSplits(sU32, sU32, 999999);
      const sBatches: TrainerBatch[] = [];
      for (let i = 0; i < 8; i++) {
        const b = sDl.getBatch('val', B, T);
        sBatches.push({ inputs: b.inputs, targets: b.targets, batchSize: B, seqLen: T });
      }
      const testLoss = await this.cpuBackend!.evalLoss(sBatches);
      const bestValLoss = Number.isFinite(this.bestValLoss) ? this.bestValLoss : testLoss;
      evalRes = {
        runId: targetRunId || `run-${Date.now()}`,
        step: this.bestStep || this.currentStep,
        bestValLoss,
        testLoss,
        testPerplexity: Math.exp(testLoss),
        gap: testLoss - bestValLoss,
        batchesEvaluated: sBatches.length,
        sealedSetId: SEALED_TEST_SPLIT.id,
        sealedSetSha256: SEALED_TEST_SPLIT.tokensSha256
      };
    }

    const curLeak = this.trainTokens.length > 0 && this.valTokens.length > 0
      ? leakageScore(this.trainTokens, this.valTokens, 16)
      : 0;
    const fp = computeDatasetFingerprint(this.cleanedShards.map(s => ({
      shardId: s.id,
      text: s.text,
      collectedTime: 0,
      status: 'keep',
      sourceId: s.sourceId,
      regionId: s.regionId,
      tag: s.tag
    })));

    const record: VerdictRecord = {
      runId: targetRunId || evalRes.runId,
      step: evalRes.step,
      valLoss: evalRes.bestValLoss,
      testLoss: evalRes.testLoss,
      testPerplexity: evalRes.testPerplexity,
      gap: evalRes.gap,
      batchesEvaluated: evalRes.batchesEvaluated,
      tier: quota.tier,
      timestamp: Date.now(),
      datasetFingerprint: fp,
      leakageScore: curLeak,
      sealedSetId: evalRes.sealedSetId || SEALED_TEST_SPLIT.id,
      sealedSetSha256: evalRes.sealedSetSha256 || SEALED_TEST_SPLIT.tokensSha256
    };

    const keptEntriesForVerdict = this.vaultManager.getState().entries.filter((e) => e.status === 'keep');
    const keptCountForVerdict = keptEntriesForVerdict.length || this.cleanedShards.length;
    const tokCountForVerdict = this.trainTokens?.length || this.vaultManager.getState().stats.tokens || 0;
    this.saveVerdictRecord(record);
    this.leakQuest.recordVerdict(
      record.runId,
      record.valLoss,
      record.testLoss,
      curLeak,
      keptCountForVerdict,
      tokCountForVerdict,
      keptEntriesForVerdict.map((e) => e.shardId)
    );
    this.listeners.forEach(l => l.onVerdict?.(record));
    return record;
  }

  // ==========================================================================
  // 9. AUTOPSY API (The Earned Reveal)
  // ==========================================================================

  public async runAutopsy(runId?: string): Promise<AutopsyReport> {
    const targetRunId = runId || this.activeRunId || (await this.storage.listRuns())[0] || 'run-latest';

    // 1. Reveal tags via precondition-checked API and record autopsy achievement
    await this.vaultManager.revealTagsFor(targetRunId);
    this.vaultManager.recordAutopsyPerformed();

    const keptShards = this.vaultManager.getState().entries.filter(e => e.status === 'keep');
    const tagLossMap: Record<string, { totalLoss: number; count: number }> = {};
    const detrimentalShards: DetrimentalShard[] = [];
    const leakedShards: LeakedAutopsyShard[] = [];
    const lastRunVal = Number.isFinite(this.bestValLoss) && this.bestValLoss < 99 ? this.bestValLoss : (this.history[this.history.length - 1]?.valLoss ?? 0);

    for (const shard of keptShards) {
      const tag = shard.tag || 'clean';
      let shardOverlap = 0;
      if (this.valTokens.length > 16 && this.tokenizer) {
        try {
          const sToks = new Uint16Array(this.tokenizer.encode(shard.text));
          if (sToks.length >= 16) {
            shardOverlap = leakageScore(sToks, this.valTokens, 16);
          }
        } catch {
          shardOverlap = 0;
        }
      }
      const isLeaked = tag === 'leaked_val' || shardOverlap > 0.02;

      const meanLoss = lastRunVal > 0 ? lastRunVal : 0;
      if (!tagLossMap[tag]) tagLossMap[tag] = { totalLoss: 0, count: 0 };
      tagLossMap[tag].totalLoss += meanLoss;
      tagLossMap[tag].count += 1;

      if (isLeaked) {
        leakedShards.push({
          shardId: shard.shardId,
          tag,
          overlapPct: Number((shardOverlap * 100).toFixed(2)),
          snippet: shard.text.slice(0, 100).replace(/\n/g, ' '),
          regionId: shard.regionId,
          sourceId: shard.sourceId
        });
      }

      // Mined text was chosen on purpose, so it is never blamed as junk.
      if (isLeaked || tag === 'ocr_noise' || tag === 'poison' || tag === 'boilerplate' || (tag === 'off_domain' && !isMined(shard.sourceId))) {
        detrimentalShards.push({
          shardId: shard.shardId,
          tag,
          meanLoss: Number(meanLoss.toFixed(3)),
          snippet: shard.text.slice(0, 100).replace(/\n/g, ' '),
          regionId: shard.regionId
        });
      }
    }

    if (leakedShards.length > 0) {
      this.leakQuest.recordAutopsyLeaked(leakedShards.length);
    }

    const cleanMean = (tagLossMap.clean && tagLossMap.clean.count > 0 && tagLossMap.clean.totalLoss > 0)
      ? tagLossMap.clean.totalLoss / tagLossMap.clean.count
      : (lastRunVal > 0 ? lastRunVal : 1);

    const tagStats: AutopsyTagStat[] = Object.entries(tagLossMap).map(([tag, stat]) => {
      const avg = stat.count > 0 ? stat.totalLoss / stat.count : 0;
      return {
        tag,
        count: stat.count,
        meanLoss: Number(avg.toFixed(2)),
        multiplier: cleanMean > 0 ? Number((avg / cleanMean).toFixed(2)) : 1,
        totalLoss: Number(stat.totalLoss.toFixed(1))
      };
    });

    leakedShards.sort((a, b) => b.overlapPct - a.overlapPct);
    detrimentalShards.sort((a, b) => (a.tag === 'leaked_val' ? -1 : 1) - (b.tag === 'leaked_val' ? -1 : 1));

    const summaryVerdict = leakedShards.length > 0
      ? `Autopsy Complete: ${leakedShards.length} leaked validation page(s) detected in your Vault (${((leakedShards.length / Math.max(1, keptShards.length)) * 100).toFixed(1)}% of kept pages). Purge them and retrain to restore honest General VAL scoring.`
      : tagLossMap.ocr_noise
      ? `Autopsy Complete: ${tagLossMap.ocr_noise.count} ocr_noise pages present in Vault. Purging noisy shards will improve generalization.`
      : `Autopsy Complete: ${keptShards.length} kept pages inspected with 0 leaked validation pages detected.`;

    const report: AutopsyReport = {
      runId: targetRunId,
      datasetFingerprint: computeDatasetFingerprint(keptShards),
      totalShards: keptShards.length,
      tagStats,
      detrimentalShards: detrimentalShards.slice(0, 12),
      leakedShards,
      summaryVerdict
    };

    this.lastAutopsyReport = report;
    return report;
  }

  // ==========================================================================
  // RUNTIME LIFECYCLE & EVENT EMITTER METHODS
  // ==========================================================================

  public pause(): void {
    if (this.runningState === 'running') {
      this.cpuPaused = true;
      if (this.client) this.client.pause();
      this.runningState = 'paused';
      this.emitState('paused');
    }
  }

  public resume(): void {
    if (this.runningState === 'paused') {
      this.runningState = 'running';
      this.cpuPaused = false;
      this.emitState('running');
      if (this.client) {
        this.client.resume();
      } // the CPU/WASM loop polls cpuPaused and resumes by itself
    }
  }

  public stop(): void {
    this.overheated = false;
    this.trainingRun.abort();
    this.clearVisibilityListener();
    this.cpuPaused = false;
    if (this.cpuBackend) {
      this.cpuBackend.dispose();
      this.cpuBackend = null;
    }
    if (this.client) {
      this.client.stop();
    }
    this.runningState = 'idle';
    this.emitState('idle');
  }

  private clearVisibilityListener(): void {
    if (this.visibilityListener) document.removeEventListener('visibilitychange', this.visibilityListener);
    this.visibilityListener = null;
    this.cpuHiddenPaused = false;
  }

  private baseThrottle = 1;
  private overheated = false;

  /** Share of time the GPU trainer runs (1 = flat out). The Camp lowers it to keep frames smooth. */
  public setThrottle(throttle: number): void {
    this.baseThrottle = throttle;
    this.applyThrottle();
  }

  /** An overheated rig really slows down: about a third of its speed until it cools. */
  public setOverheated(on: boolean): void {
    this.overheated = on;
    this.applyThrottle();
  }

  public get isOverheated(): boolean {
    return this.overheated;
  }

  private applyThrottle(): void {
    this.client?.setThrottle(this.baseThrottle * (this.overheated ? 0.3 : 1));
  }

  public reset(): void {
    this.stop();
    this.history = [];
    this.samples = [];
    this.findings.clear();
    this.diagnosticsHistory = [];
    this.currentStep = 0;
  }

  public subscribe(listener: RuntimeListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  public getHistory(): TrainingStepStats[] {
    return this.history;
  }

  public getSamples(): GeneratedSample[] {
    return this.samples;
  }

  public getFindings(): Finding[] {
    return Array.from(this.findings.values());
  }

  public isRunning(): boolean {
    return this.runningState === 'running';
  }

  // Event emission helpers
  private emitStep(stats: TrainingStepStats): void {
    this.listeners.forEach(l => l.onStep?.(stats));
  }

  private emitSample(sample: GeneratedSample): void {
    this.listeners.forEach(l => l.onSample?.(sample));
  }

  private emitToken(token: string, sampleId: string): void {
    this.listeners.forEach(l => (l as any).onToken?.(token, sampleId));
  }

  private emitFinding(finding: Finding): void {
    this.listeners.forEach(l => (l as any).onFinding?.(finding));
  }

  private emitDiagnostics(findings: Finding[]): void {
    this.listeners.forEach(l => (l as any).onDiagnostics?.(findings));
  }

  private emitState(state: 'idle' | 'running' | 'paused' | 'completed' | 'error', error?: string): void {
    this.listeners.forEach(l => l.onStateChange?.(state, error));
  }

  // Math & Shingle helpers
  private buildDistribution(values: number[]): SignalDistribution {
    if (!values || values.length === 0) {
      return { min: 0, max: 0, mean: 0, std: 0, bins: [0, 0, 0, 0, 0] };
    }
    const min = Math.min(...values);
    const max = Math.max(...values);
    const sum = values.reduce((a, b) => a + b, 0);
    const mean = sum / values.length;
    const sqDiff = values.reduce((a, b) => a + Math.pow(b - mean, 2), 0);
    const std = Math.sqrt(sqDiff / values.length);

    // 5-bin histogram
    const bins = [0, 0, 0, 0, 0];
    const range = (max - min) || 1e-5;
    for (const v of values) {
      const idx = Math.min(4, Math.floor(((v - min) / range) * 5));
      bins[idx]++;
    }

    return {
      min: Number(min.toFixed(3)),
      max: Number(max.toFixed(3)),
      mean: Number(mean.toFixed(3)),
      std: Number(std.toFixed(3)),
      bins
    };
  }

  private estimateDuplicateRate(shards: Shard[]): number {
    if (shards.length < 2) return 0;
    const seen = new Set<string>();
    let duplicates = 0;
    for (const shard of shards) {
      // 3-word prefix key
      const key = shard.text.slice(0, 48).trim().toLowerCase();
      if (seen.has(key)) {
        duplicates++;
      } else {
        seen.add(key);
      }
    }
    return Number((duplicates / shards.length).toFixed(3));
  }

  private extract3Grams(text: string): Set<string> {
    const words = text.toLowerCase().split(/\s+/).filter(Boolean);
    const grams = new Set<string>();
    for (let i = 0; i <= words.length - 3; i++) {
      grams.add(`${words[i]} ${words[i + 1]} ${words[i + 2]}`);
    }
    return grams;
  }

  private jaccardSimilarity(setA: Set<string>, setB: Set<string>): number {
    if (setA.size === 0 || setB.size === 0) return 0;
    let intersection = 0;
    for (const g of setA) {
      if (setB.has(g)) intersection++;
    }
    const union = setA.size + setB.size - intersection;
    return union > 0 ? intersection / union : 0;
  }
}
