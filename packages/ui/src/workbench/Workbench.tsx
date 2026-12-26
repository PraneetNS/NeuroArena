import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { AnimatePresence } from 'motion/react';
import * as m from 'motion/react-m';
import {
  GraphNode as GraphNodeType,
  GraphEdge,
  GraphState,
  NodeKind,
  PortDefinition,
  TrainingStepStats,
  GeneratedSample,
  DatasetNodeData,
  CleanerNodeData,
  TokenizerNodeData,
  ModelNodeData,
  TrainerNodeData,
  EvaluatorNodeData,
  AnyNodeData,
  WorkbenchRuntime,
  AutopsyReport,
  RunSummary,
  GraphValidationError
} from './types.js';
import { RealRuntime } from './RealRuntime.js';
import { CanvasGrid } from './components/CanvasGrid.js';
import { InspectorPanel } from './components/InspectorPanel.js';
import { BottomDock } from './components/BottomDock.js';
import { CommandPalette } from './components/CommandPalette.js';
import { CodexModal } from '../codex/CodexModal.js';
import { ObservatoryModal } from '../observatory/ObservatoryModal.js';
import { AutopsyModal } from './components/AutopsyModal.js';
import { RunManagerModal } from './components/RunManagerModal.js';
import { Button } from '../components/Button.js';
import { Badge } from '../components/Badge.js';
import { ModelIcon, PlayIcon, PauseIcon, StopIcon } from '../icons/index.js';
import { MotionRoot, spring } from '../motion/index.js';
import { isLossFalling, pulseRate, weightBreakdown } from '../pipeline/pulse.js';
import { Finding, SuggestedFix, toTinyGPT } from '@na/ml-core';
import { VaultManager } from '@na/game-core';

export interface WorkbenchProps {
  vaultManager?: VaultManager;
  runtime?: WorkbenchRuntime;
  onClose?: () => void;
  onStartCamp?: (runtime: WorkbenchRuntime, graph: GraphState) => void;
  /** Changes each time the Workbench is opened, so it re-reads the vault. */
  openedAt?: number;
  onOpenObservatory?: () => void;
  /** The tokenizer forged at the Tokenizer Forge, if the player chose to use it. */
  forgedTokenizer?: string;
  /** Which kind of node the player just opened. */
  onInspectNode?: (kind: string) => void;
}

// React Flow is only needed once somebody looks inside the model, so it is its own download.
const loadNeuralPipeline = () => import('../pipeline/NeuralPipeline.js');
const NeuralPipeline = React.lazy(() => loadNeuralPipeline().catch(() => ({
  default: (() => <p className="na-neural-wait" role="status">This view could not be loaded. Training still works.</p>) as unknown as Awaited<ReturnType<typeof loadNeuralPipeline>>['default']
})));

// Educational Graph Validator
export function validateGraphForTeaching(graph: GraphState): GraphValidationError[] {
  const errors: GraphValidationError[] = [];

  const datasetNode = graph.nodes.find((n) => n.kind === 'dataset');
  const tokenizerNode = graph.nodes.find((n) => n.kind === 'tokenizer');
  const modelNode = graph.nodes.find((n) => n.kind === 'model');
  const trainerNode = graph.nodes.find((n) => n.kind === 'trainer');

  // 1. Empty dataset check
  if (datasetNode) {
    const dsData = datasetNode.data as DatasetNodeData;
    const shards = dsData.sampleCount ?? 0;
    if (shards === 0) {
      errors.push({
        type: 'empty_dataset',
        nodeId: datasetNode.id,
        title: 'Empty Dataset: No Kept Shards in Vault',
        message: 'The training corpus contains 0 shards. Training requires data to compute loss.',
        suggestedFix: 'Collect shards in the world and keep them in your Vault'
      });
    }
  }

  // 2. Vocab size mismatch check
  if (tokenizerNode && modelNode) {
    const tokData = tokenizerNode.data as TokenizerNodeData;
    const modelData = modelNode.data as ModelNodeData;
    if (tokData.vocabSize && modelData.vocabSize && tokData.vocabSize !== modelData.vocabSize) {
      errors.push({
        type: 'vocab_mismatch',
        nodeId: modelNode.id,
        title: 'Vocabulary Dimension Mismatch',
        message: `Tokenizer outputs vocab size ${tokData.vocabSize}, but Model expects ${modelData.vocabSize}.`,
        suggestedFix: `Set model vocabSize to ${tokData.vocabSize}`
      });
    }
  }

  // 3. Context overflow beyond positional table
  if (modelNode) {
    const modelData = modelNode.data as ModelNodeData;
    if (modelData.contextLen && modelData.contextLen > 512) {
      errors.push({
        type: 'context_length',
        nodeId: modelNode.id,
        title: 'Context Length Exceeds Position Table',
        message: `Context length (${modelData.contextLen}) exceeds positional table limit (512).`,
        suggestedFix: 'Reduce contextLen to 128'
      });
    }
  }

  // 4. Every head gets an equal share of the width. Presets are always right.
  if (modelNode) {
    const { preset, dModel, nHeads } = modelNode.data as ModelNodeData;
    if (preset === 'Custom' && dModel % nHeads !== 0) {
      errors.push({
        type: 'head_split',
        nodeId: modelNode.id,
        title: 'The heads do not fit',
        message: `A width of ${dModel} cannot be shared equally between ${nHeads} heads.`,
        suggestedFix: 'Change the width or the number of heads'
      });
    }
  }

  // 5. Learning rate of 0
  if (trainerNode) {
    const trainerData = trainerNode.data as TrainerNodeData;
    if (trainerData.learningRate !== undefined && trainerData.learningRate <= 0) {
      errors.push({
        type: 'zero_lr',
        nodeId: trainerNode.id,
        title: 'Learning Rate is Zero',
        message: 'The learning rate is 0. Optimizer updates are disabled.',
        suggestedFix: 'Set learningRate to 0.0003'
      });
    }
  }

  // 6. Stale upstream node warning
  for (const n of graph.nodes) {
    if (n.state === 'stale') {
      errors.push({
        type: 'stale_upstream',
        nodeId: n.id,
        title: `Stale Node: ${n.title}`,
        message: 'Upstream parameters changed. Downstream cached outputs are outdated.',
        suggestedFix: 'Re-execute or retrain this node'
      });
    }
  }

  return errors;
}

// Factory to create initial node payloads with defaults
export function createDefaultNode(kind: NodeKind, x: number, y: number, idSuffix?: string): GraphNodeType {
  const id = `node-${kind}-${idSuffix || Math.random().toString(36).substring(2, 7)}`;

  switch (kind) {
    case 'dataset':
      return {
        id,
        kind: 'dataset',
        title: 'Vault Corpus',
        x,
        y,
        width: 200,
        height: 120,
        state: 'ready',
        inputs: [],
        outputs: [
          {
            id: 'out-dataset',
            name: 'Dataset',
            type: 'Dataset',
            direction: 'output',
            description: 'Kept Vault shards stream'
          }
        ],
        data: {
          sourceName: 'The Vault (Harvested Pages)',
          sampleCount: 0,
          shardCount: 0,
          tokenCount: 0,
          duplicateRate: 0.05,
          duplicateEstimate: 0.05,
          fingerprint: '0000000000000000',
          datasetFingerprint: '0000000000000000',
          quality: { clean: 0, noisy: 0, duplicate: 0, contaminated: 0, unknown: 0 }
        } as DatasetNodeData
      };

    case 'cleaner':
      return {
        id,
        kind: 'cleaner',
        title: 'Signal Guardrail',
        x,
        y,
        width: 200,
        height: 120,
        state: 'ready',
        inputs: [
          {
            id: 'in-dataset',
            name: 'Dataset',
            type: 'Dataset',
            direction: 'input',
            description: 'Raw input corpus'
          }
        ],
        outputs: [
          {
            id: 'out-cleaned',
            name: 'Clean Data',
            type: 'Dataset',
            direction: 'output',
            description: 'Sanitized document stream'
          }
        ],
        data: {
          dedupeEnabled: true,
          nearDedupeThreshold: 0.20,
          minDictionaryHitRate: 0.60,
          maxNonAlphaRatio: 0.35,
          maxUppercaseRatio: 0.20,
          minTextLength: 400,
          maxTextLength: 4500,
          beforeCount: 0,
          afterCount: 0,
          droppedCount: 0
        } as CleanerNodeData
      };

    case 'tokenizer':
      return {
        id,
        kind: 'tokenizer',
        title: 'ByteBPE Tokenizer',
        x,
        y,
        width: 200,
        height: 120,
        state: 'ready',
        inputs: [
          {
            id: 'in-corpus',
            name: 'Dataset',
            type: 'Dataset',
            direction: 'input',
            description: 'Cleaned corpus'
          }
        ],
        outputs: [
          {
            id: 'out-tokens',
            name: 'TokenStream',
            type: 'TokenStream',
            direction: 'output',
            description: 'Encoded integer token sequence'
          }
        ],
        data: {
          mode: 'shipped',
          tokenizerId: 'bpe1024-v2',
          label: 'bpe1024-v2 (trained on Shakespeare)',
          vocabSize: 1024,
          isTrained: true,
          compressionRatio: 2.34,
          charsPerTokenVal: 2.311,
          totalTokens: 0,
          mergesCount: 768,
          sampleInputText: 'To be, or not to be',
          tokenizedSpans: []
        } as TokenizerNodeData
      };

    case 'model':
      return {
        id,
        kind: 'model',
        title: 'Tiny GPT',
        x,
        y,
        width: 200,
        height: 120,
        state: 'ready',
        inputs: [
          {
            id: 'in-tokens',
            name: 'Tokens',
            type: 'TokenStream',
            direction: 'input',
            description: 'Token vocabulary stream'
          }
        ],
        outputs: [
          {
            id: 'out-model',
            name: 'Model',
            type: 'Model',
            direction: 'output',
            description: 'Compiled architecture graph'
          }
        ],
        data: {
          preset: 'Scout',
          dModel: 96,
          nLayers: 3,
          nHeads: 3,
          dFF: 384,
          contextLen: 128,
          vocabSize: 1024,
          paramCount: 446304,
          estimatedMemoryMB: 12,
          tokensPerParam: 0,
          starvationChip: 'starved'
        } as ModelNodeData
      };

    case 'trainer':
      return {
        id,
        kind: 'trainer',
        title: 'WebGPU Trainer',
        x,
        y,
        width: 200,
        height: 120,
        state: 'ready',
        inputs: [
          {
            id: 'in-data',
            name: 'Tokens',
            type: 'TokenStream',
            direction: 'input',
            description: 'Token stream for batches'
          },
          {
            id: 'in-arch',
            name: 'Model',
            type: 'Model',
            direction: 'input',
            description: 'Transformer architecture'
          }
        ],
        outputs: [
          {
            id: 'out-weights',
            name: 'Model',
            type: 'Model',
            direction: 'output',
            description: 'Trained checkpoint weights'
          },
          {
            id: 'out-metrics',
            name: 'Metrics',
            type: 'Metrics',
            direction: 'output',
            description: 'Training telemetry'
          }
        ],
        data: {
          learningRate: 0.003,
          batchSize: 16,
          maxSteps: 1500,
          warmupSteps: 25,
          weightDecay: 0.1,
          seed: 42,
          throttle: 1.0,
          currentStep: 0,
          currentLoss: 0,
          etaSeconds: 0
        } as TrainerNodeData
      };

    case 'evaluator':
      return {
        id,
        kind: 'evaluator',
        title: 'Loss & Perplexity',
        x,
        y,
        width: 200,
        height: 120,
        state: 'ready',
        inputs: [
          {
            id: 'in-trained-model',
            name: 'Model',
            type: 'Model',
            direction: 'input',
            description: 'Trained checkpoint'
          },
          {
            id: 'in-validation-data',
            name: 'Validation',
            type: 'Dataset',
            direction: 'input',
            description: 'Held-out validation data'
          }
        ],
        outputs: [
          {
            id: 'out-eval-metrics',
            name: 'Metrics',
            type: 'Metrics',
            direction: 'output',
            description: 'Evaluation benchmarks'
          }
        ],
        data: {
          valLoss: 0,
          perplexity: 0,
          prompts: [
            'To be, or not to be',
            'Shall I compare thee to a summer day?',
            'What light through yonder window breaks?'
          ],
          temperature: 0.8,
          topK: 40,
          topP: 0.9,
          generations: []
        } as EvaluatorNodeData
      };
  }
}

// Generate the canonical default end-to-end learning pipeline
export function createDefaultGraph(): GraphState {
  const nDataset = createDefaultNode('dataset', 80, 160, '1');
  const nCleaner = createDefaultNode('cleaner', 320, 160, '1');
  const nTokenizer = createDefaultNode('tokenizer', 560, 160, '1');
  const nModel = createDefaultNode('model', 800, 160, '1');
  const nTrainer = createDefaultNode('trainer', 1040, 160, '1');
  const nEvaluator = createDefaultNode('evaluator', 1280, 160, '1');

  const edges: GraphEdge[] = [
    {
      id: 'edge-1',
      sourceNodeId: nDataset.id,
      sourcePortId: 'out-dataset',
      targetNodeId: nCleaner.id,
      targetPortId: 'in-dataset',
      type: 'Dataset'
    },
    {
      id: 'edge-2',
      sourceNodeId: nCleaner.id,
      sourcePortId: 'out-cleaned',
      targetNodeId: nTokenizer.id,
      targetPortId: 'in-corpus',
      type: 'Dataset'
    },
    {
      id: 'edge-3',
      sourceNodeId: nTokenizer.id,
      sourcePortId: 'out-tokens',
      targetNodeId: nModel.id,
      targetPortId: 'in-tokens',
      type: 'TokenStream'
    },
    {
      id: 'edge-4',
      sourceNodeId: nTokenizer.id,
      sourcePortId: 'out-tokens',
      targetNodeId: nTrainer.id,
      targetPortId: 'in-data',
      type: 'TokenStream'
    },
    {
      id: 'edge-5',
      sourceNodeId: nModel.id,
      sourcePortId: 'out-model',
      targetNodeId: nTrainer.id,
      targetPortId: 'in-arch',
      type: 'Model'
    },
    {
      id: 'edge-6',
      sourceNodeId: nTrainer.id,
      sourcePortId: 'out-weights',
      targetNodeId: nEvaluator.id,
      targetPortId: 'in-trained-model',
      type: 'Model'
    },
    {
      id: 'edge-7',
      sourceNodeId: nCleaner.id,
      sourcePortId: 'out-cleaned',
      targetNodeId: nEvaluator.id,
      targetPortId: 'in-validation-data',
      type: 'Dataset'
    }
  ];

  return {
    nodes: [nDataset, nCleaner, nTokenizer, nModel, nTrainer, nEvaluator],
    edges
  };
}

/** Steps for a Sprint of about twenty seconds (measured with pnpm test:e2e --sprint): a graphics card runs far more steps per second. */
export const SPRINT_STEPS = { webgpu: 2200, cpu: 1200 } as const;

export const Workbench: React.FC<WorkbenchProps> = ({ vaultManager, runtime, onClose, onStartCamp, onOpenObservatory, onInspectNode, openedAt, forgedTokenizer }) => {
  // Graph state & history stack for Undo/Redo
  const [graph, setGraph] = useState<GraphState>(() => createDefaultGraph());
  const [historyPast, setHistoryPast] = useState<GraphState[]>([]);
  const [historyFuture, setHistoryFuture] = useState<GraphState[]>([]);

  // Selection state
  const [selectedNodeIds, setSelectedNodeIds] = useState<string[]>([]);
  const [activeInspectorNodeId, setActiveInspectorNodeId] = useState<string | null>(null);

  /** The look inside the model. null: open it while the model or trainer is being tuned. */
  const [isInsidePinned, setIsInsidePinned] = useState<boolean | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  useEffect(() => { void loadNeuralPipeline().catch(() => {}); }, []);

  // Modals & Panels
  const [isCommandPaletteOpen, setIsCommandPaletteOpen] = useState(false);
  const [codexModalNode, setCodexModalNode] = useState<GraphNodeType | null>(null);
  const [isObservatoryOpen, setIsObservatoryOpen] = useState(false);
  const [toastMessage, setToastMessage] = useState<{ text: string; type: 'info' | 'error' | 'success' } | null>(null);
  const [assetError, setAssetError] = useState<{ title: string; message: string; details?: any } | null>(null);

  // Autopsy & Run Manager Modals
  const [isAutopsyOpen, setIsAutopsyOpen] = useState(false);
  const [isAutopsyLoading, setIsAutopsyLoading] = useState(false);
  const [autopsyReport, setAutopsyReport] = useState<AutopsyReport | null>(null);

  const [isRunManagerOpen, setIsRunManagerOpen] = useState(false);
  const [storedRuns, setStoredRuns] = useState<RunSummary[]>([]);
  const [verdictHistory, setVerdictHistory] = useState<any[]>([]);
  const [latestVerdict, setLatestVerdict] = useState<any | null>(null);
  const [isVerdictLoading, setIsVerdictLoading] = useState(false);

  // Findings & Validation
  const [findings, setFindings] = useState<Finding[]>([]);
  const [validationErrors, setValidationErrors] = useState<GraphValidationError[]>([]);

  // RealRuntime Seam
  const realVault = useRef<VaultManager>(vaultManager || new VaultManager());
  const runtimeRef = useRef<WorkbenchRuntime>(runtime || new RealRuntime({ vaultManager: realVault.current }));
  const [isRunning, setIsRunning] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [telemetryHistory, setTelemetryHistory] = useState<TrainingStepStats[]>([]);
  const [sampleHistory, setSampleHistory] = useState<GeneratedSample[]>([]);

  // Only used on the standalone /workbench page; in the game the world owns the Observatory.
  const observedModel = useMemo(() => {
    const model = isObservatoryOpen ? (runtimeRef.current as RealRuntime).playerModel : null;
    return model ? toTinyGPT(model) : null;
  }, [isObservatoryOpen]);

  // File input ref for loading JSON
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Toast auto-clear
  useEffect(() => {
    if (!toastMessage) return;
    const t = setTimeout(() => setToastMessage(null), 3800);
    return () => clearTimeout(t);
  }, [toastMessage]);

  const showToast = (text: string, type: 'info' | 'error' | 'success' = 'info') => {
    setToastMessage({ text, type });
  };

  // Push new state with undo record
  const updateGraphWithHistory = useCallback((newGraph: GraphState | ((prev: GraphState) => GraphState)) => {
    setGraph((currentGraph) => {
      const nextGraph = typeof newGraph === 'function' ? newGraph(currentGraph) : newGraph;
      setHistoryPast((past) => [...past.slice(-25), currentGraph]);
      setHistoryFuture([]);
      return nextGraph;
    });
  }, []);

  // Read the vault every time the Workbench opens: the player has been collecting in between.
  useEffect(() => {
    const r = runtimeRef.current as RealRuntime;
    if (r.isRunning()) return;
    void r.ready.then(() => {
      setGraph((prev) => {
        const nodes = prev.nodes.map((n) => ({ ...n }));
        const find = (kind: NodeKind) => nodes.find((n) => n.kind === kind);
        const [dataset, cleaner, tokenizer, model] = [find('dataset'), find('cleaner'), find('tokenizer'), find('model')];
        if (dataset) r.syncDataset(dataset);
        if (cleaner) r.applyCleaner(cleaner, dataset);
        if (tokenizer) {
          const current = tokenizer.data as TokenizerNodeData;
          let forgedSize = 0;
          try {
            const merges = forgedTokenizer ? JSON.parse(forgedTokenizer).merges : null;
            if (Array.isArray(merges)) forgedSize = 256 + merges.length;
          } catch { /* a damaged forged tokenizer falls back to the standard one */ }
          // Whatever was measured for another tokenizer no longer applies.
          const fresh = { tokenizerId: undefined, isTrained: false, recomputedGates: undefined };
          if (forgedSize > 0 && current.forgedJson !== forgedTokenizer) {
            tokenizer.data = { ...current, ...fresh, mode: 'custom', forgedJson: forgedTokenizer, vocabSize: forgedSize, label: `Your forged tokenizer (${forgedSize} pieces)` } as TokenizerNodeData;
          } else if (forgedSize === 0 && current.forgedJson) {
            tokenizer.data = { ...current, ...fresh, mode: 'shipped', forgedJson: undefined, vocabSize: 1024, label: 'bpe1024-v2 (trained on Shakespeare)' } as TokenizerNodeData;
          } // otherwise keep the player's own choice in the Workbench
          const kept = (cleaner?.data as CleanerNodeData | undefined)?.afterCount ?? 0;
          const before = (cleaner?.data as CleanerNodeData | undefined)?.beforeCount ?? 0;
          const tokens = (dataset?.data as DatasetNodeData | undefined)?.tokenCount ?? 0;
          tokenizer.data = { ...tokenizer.data, totalTokens: before > 0 ? Math.round((tokens * kept) / before) : 0 } as TokenizerNodeData;
        }
        if (model) r.evaluateModelConfig(model, tokenizer);
        return { ...prev, nodes };
      });
    });
  }, [openedAt]);

  // Undo / Redo handlers
  const handleUndo = useCallback(() => {
    if (historyPast.length === 0) return;
    const prev = historyPast[historyPast.length - 1];
    setHistoryPast((p) => p.slice(0, -1));
    setHistoryFuture((f) => [graph, ...f]);
    setGraph(prev);
    showToast('Undo action', 'info');
  }, [historyPast, graph]);

  const handleRedo = useCallback(() => {
    if (historyFuture.length === 0) return;
    const next = historyFuture[0];
    setHistoryFuture((f) => f.slice(1));
    setHistoryPast((p) => [...p, graph]);
    setGraph(next);
    showToast('Redo action', 'info');
  }, [historyFuture, graph]);

  // Port Validation Logic
  const validateConnection = (
    sourceNode: GraphNodeType,
    sourcePort: PortDefinition,
    targetNode: GraphNodeType,
    targetPort: PortDefinition
  ): { valid: boolean; reason?: string } => {
    if (sourceNode.id === targetNode.id) {
      return { valid: false, reason: 'Cannot connect a node to itself.' };
    }

    if (sourcePort.direction !== 'output' || targetPort.direction !== 'input') {
      return { valid: false, reason: 'Connections must flow from an Output port to an Input port.' };
    }

    if (sourcePort.type !== targetPort.type) {
      return {
        valid: false,
        reason: `Port type mismatch: Cannot connect ${sourcePort.type} to ${targetPort.type}. Data schemas are incompatible.`
      };
    }

    const alreadyConnected = graph.edges.some(
      (e) => e.targetNodeId === targetNode.id && e.targetPortId === targetPort.id
    );
    if (alreadyConnected) {
      return { valid: false, reason: `Port "${targetPort.name}" already has an active input connection.` };
    }

    return { valid: true };
  };

  // Connect ports
  const handleConnectPorts = (
    sourceNodeId: string,
    sourcePortId: string,
    targetNodeId: string,
    targetPortId: string
  ) => {
    const sourceNode = graph.nodes.find((n) => n.id === sourceNodeId);
    const targetNode = graph.nodes.find((n) => n.id === targetNodeId);
    if (!sourceNode || !targetNode) return;

    const sourcePort = sourceNode.outputs.find((p) => p.id === sourcePortId);
    const targetPort = targetNode.inputs.find((p) => p.id === targetPortId);
    if (!sourcePort || !targetPort) return;

    const check = validateConnection(sourceNode, sourcePort, targetNode, targetPort);
    if (!check.valid) {
      showToast(check.reason || 'Invalid connection', 'error');
      return;
    }

    const newEdge: GraphEdge = {
      id: `edge-${Date.now()}-${Math.random().toString(36).substring(2, 5)}`,
      sourceNodeId,
      sourcePortId,
      targetNodeId,
      targetPortId,
      type: sourcePort.type
    };

    updateGraphWithHistory((prev) => {
      const nextNodes = prev.nodes.map((n) => {
        if (n.id === targetNodeId) {
          return { ...n, state: 'ready' as const, errorMessage: undefined };
        }
        return n;
      });

      return {
        nodes: nextNodes,
        edges: [...prev.edges, newEdge]
      };
    });

    showToast(`Connected ${sourcePort.type} port: ${sourceNode.title} → ${targetNode.title}`, 'success');
  };

  // Update node data and propagate stale state to downstream nodes
  const handleUpdateNodeData = (nodeId: string, newData: AnyNodeData) => {
    updateGraphWithHistory((prev) => {
      const downstreamIds = new Set<string>();
      const queue = [nodeId];

      while (queue.length > 0) {
        const current = queue.shift()!;
        for (const edge of prev.edges) {
          if (edge.sourceNodeId === current && !downstreamIds.has(edge.targetNodeId)) {
            downstreamIds.add(edge.targetNodeId);
            queue.push(edge.targetNodeId);
          }
        }
      }

      return {
        ...prev,
        nodes: prev.nodes.map((n) => {
          if (n.id === nodeId) {
            return { ...n, data: newData, state: 'ready' as const };
          }
          if (downstreamIds.has(n.id)) {
            return {
              ...n,
              state: 'stale' as const
            };
          }
          return n;
        })
      };
    });
  };

  // Apply suggested fix from a finding card
  const handleApplyFix = (fix: SuggestedFix, finding: Finding) => {
    const param = fix.parameterChange?.parameter;
    const value = fix.parameterChange?.suggestedValue;
    if (!param || value === undefined) {
      showToast(`Fix: ${fix.label}`, 'info');
      return;
    }

    updateGraphWithHistory((prev) => ({
      ...prev,
      nodes: prev.nodes.map((n) => {
        if (n.kind === 'trainer') {
          const tData = n.data as TrainerNodeData;
          if (param === 'learningRate') {
            return { ...n, data: { ...tData, learningRate: Number(value) } };
          }
          if (param === 'batchSize') {
            return { ...n, data: { ...tData, batchSize: Number(value) } };
          }
          if (param === 'warmupSteps') {
            return { ...n, data: { ...tData, warmupSteps: Number(value) } };
          }
        }
        if (n.kind === 'model') {
          const mData = n.data as ModelNodeData;
          if (param === 'preset') {
            return { ...n, data: { ...mData, preset: value as any } };
          }
          if (param === 'contextLen') {
            return { ...n, data: { ...mData, contextLen: Number(value) } };
          }
        }
        if (n.kind === 'cleaner') {
          const cData = n.data as CleanerNodeData;
          if (param === 'nearDedupeThreshold') {
            return { ...n, data: { ...cData, nearDedupeThreshold: Number(value) } };
          }
          if (param === 'minDictionaryHitRate') {
            return { ...n, data: { ...cData, minDictionaryHitRate: Number(value) } };
          }
        }
        return n;
      })
    }));

    showToast(`Applied fix for [${finding.title}]: Set ${param} to ${value}`, 'success');
  };

  // Node position drag handler
  const handleMoveNode = (id: string, dx: number, dy: number) => {
    setGraph((prev) => ({
      ...prev,
      nodes: prev.nodes.map((n) => {
        if (n.id === id || (selectedNodeIds.includes(id) && selectedNodeIds.includes(n.id))) {
          return { ...n, x: Math.round(n.x + dx), y: Math.round(n.y + dy) };
        }
        return n;
      })
    }));
  };

  // Node Selection
  const handleSelectNode = (e: React.MouseEvent | React.KeyboardEvent, id: string) => {
    if (e.shiftKey || e.ctrlKey || e.metaKey) {
      setSelectedNodeIds((prev) =>
        prev.includes(id) ? prev.filter((i) => i !== id) : [...prev, id]
      );
    } else {
      setSelectedNodeIds([id]);
      setActiveInspectorNodeId(id);
      const kind = graph.nodes.find((n) => n.id === id)?.kind;
      if (kind) onInspectNode?.(kind);
    }
  };

  const handleClearSelection = () => {
    setSelectedNodeIds([]);
    setActiveInspectorNodeId(null);
  };

  // Add new node from command palette
  const handleAddNode = (kind: NodeKind) => {
    const x = 300 + Math.floor(Math.random() * 80);
    const y = 200 + Math.floor(Math.random() * 80);
    const newNode = createDefaultNode(kind, x, y);

    updateGraphWithHistory((prev) => ({
      ...prev,
      nodes: [...prev.nodes, newNode]
    }));

    setSelectedNodeIds([newNode.id]);
    setActiveInspectorNodeId(newNode.id);
    showToast(`Added ${newNode.title} node`, 'success');
  };

  // Duplicate selected nodes
  const handleDuplicateSelected = useCallback(() => {
    if (selectedNodeIds.length === 0) return;

    updateGraphWithHistory((prev) => {
      const newNodes: GraphNodeType[] = [];
      const idMap = new Map<string, string>();

      for (const id of selectedNodeIds) {
        const orig = prev.nodes.find((n) => n.id === id);
        if (!orig) continue;

        const newId = `node-${orig.kind}-${Math.random().toString(36).substring(2, 7)}`;
        idMap.set(orig.id, newId);

        const dup: GraphNodeType = {
          ...orig,
          id: newId,
          title: `${orig.title} (Copy)`,
          x: orig.x + 40,
          y: orig.y + 40,
          data: JSON.parse(JSON.stringify(orig.data))
        };
        newNodes.push(dup);
      }

      const newEdges: GraphEdge[] = [];
      for (const edge of prev.edges) {
        if (idMap.has(edge.sourceNodeId) && idMap.has(edge.targetNodeId)) {
          newEdges.push({
            id: `edge-${Date.now()}-${Math.random().toString(36).substring(2, 5)}`,
            sourceNodeId: idMap.get(edge.sourceNodeId)!,
            sourcePortId: edge.sourcePortId,
            targetNodeId: idMap.get(edge.targetNodeId)!,
            targetPortId: edge.targetPortId,
            type: edge.type
          });
        }
      }

      return {
        nodes: [...prev.nodes, ...newNodes],
        edges: [...prev.edges, ...newEdges]
      };
    });

    showToast(`Duplicated ${selectedNodeIds.length} node(s)`, 'info');
  }, [selectedNodeIds, updateGraphWithHistory]);

  // Delete selected nodes
  const handleDeleteSelected = useCallback(() => {
    if (selectedNodeIds.length === 0) return;

    updateGraphWithHistory((prev) => ({
      nodes: prev.nodes.filter((n) => !selectedNodeIds.includes(n.id)),
      edges: prev.edges.filter(
        (e) => !selectedNodeIds.includes(e.sourceNodeId) && !selectedNodeIds.includes(e.targetNodeId)
      )
    }));

    setSelectedNodeIds([]);
    setActiveInspectorNodeId(null);
    showToast(`Deleted selected node(s)`, 'info');
  }, [selectedNodeIds, updateGraphWithHistory]);

  // Auto-Layout Algorithm
  const handleAutoLayout = () => {
    const kindColumns: Record<NodeKind, number> = {
      dataset: 0,
      cleaner: 1,
      tokenizer: 2,
      model: 3,
      trainer: 4,
      evaluator: 5
    };

    updateGraphWithHistory((prev) => {
      const colCounts: Record<number, number> = { 0: 0, 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
      const colWidth = 240;
      const rowHeight = 160;
      const startX = 80;
      const startY = 160;

      return {
        ...prev,
        nodes: prev.nodes.map((n) => {
          const col = kindColumns[n.kind] ?? 0;
          const row = colCounts[col] || 0;
          colCounts[col] = row + 1;
          return {
            ...n,
            x: startX + col * colWidth,
            y: startY + row * rowHeight
          };
        })
      };
    });

    showToast('Auto-layout applied across pipeline columns', 'info');
  };

  // Save graph specification to JSON file
  const handleSaveGraph = () => {
    const jsonStr = JSON.stringify(graph, null, 2);
    const blob = new Blob([jsonStr], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `neuroarena-graph-${new Date().toISOString().substring(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('Saved graph specification to JSON', 'success');
  };

  // Load graph from JSON file
  const handleLoadGraphFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (event) => {
      try {
        const parsed = JSON.parse(event.target?.result as string) as GraphState;
        if (Array.isArray(parsed.nodes) && Array.isArray(parsed.edges)) {
          updateGraphWithHistory(parsed);
          setSelectedNodeIds([]);
          setActiveInspectorNodeId(null);
          showToast(`Successfully loaded graph with ${parsed.nodes.length} nodes`, 'success');
        } else {
          showToast('Invalid graph file schema: nodes or edges array missing.', 'error');
        }
      } catch (err: any) {
        showToast(`Failed to parse graph JSON: ${err.message}`, 'error');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  // Reset to default template
  const handleResetDefaultPipeline = () => {
    const defaultGraph = createDefaultGraph();
    updateGraphWithHistory(defaultGraph);
    setSelectedNodeIds([]);
    setActiveInspectorNodeId(null);
    showToast('Loaded canonical End-to-End training pipeline', 'success');
  };

  // Keyboard navigation & accessibility
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      if (!rootRef.current?.getClientRects().length) return; // the Workbench is closed: the keys belong to the world
      if (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable) {
        return;
      }

      // On a button or link, Space does what it does everywhere else.
      if (e.key === ' ' && target.closest('button, summary, a, select')) return;

      if (e.key === ' ' || e.key === '/') {
        e.preventDefault();
        setIsCommandPaletteOpen((open) => !open);
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !e.shiftKey) {
        e.preventDefault();
        handleUndo();
        return;
      }

      if (
        ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') ||
        ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'z')
      ) {
        e.preventDefault();
        handleRedo();
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'd') {
        e.preventDefault();
        handleDuplicateSelected();
        return;
      }

      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        handleDeleteSelected();
        return;
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [handleUndo, handleRedo, handleDuplicateSelected, handleDeleteSelected]);

  // Subscribe to Runtime Events
  useEffect(() => {
    const runtime = runtimeRef.current;

    const unsubscribe = runtime.subscribe({
      onStep: (stats) => {
        setTelemetryHistory((prev) => [...prev.slice(-400), stats]);

        setGraph((g) => ({
          ...g,
          nodes: g.nodes.map((n) => {
            if (n.kind === 'trainer') {
              const trData = n.data as TrainerNodeData;
              return {
                ...n,
                state: 'running',
                data: {
                  ...trData,
                  currentStep: stats.step,
                  currentLoss: stats.trainLoss,
                  etaSeconds: stats.etaSeconds
                }
              };
            }
            if (n.kind === 'evaluator') {
              const evData = n.data as EvaluatorNodeData;
              const rt = runtimeRef.current as any;
              const valHistory = Array.isArray(rt?.valHistory) ? [...rt.valHistory] : evData.valHistory;
              const bestValLoss = typeof rt?.bestValLoss === 'number' && Number.isFinite(rt.bestValLoss)
                ? rt.bestValLoss
                : evData.bestValLoss;
              const bestStep = typeof rt?.bestStep === 'number' && rt.bestStep > 0
                ? rt.bestStep
                : evData.bestStep;
              return {
                ...n,
                state: 'running',
                data: {
                  ...evData,
                  valLoss: stats.valLoss,
                  bestValLoss,
                  bestStep,
                  valHistory,
                  perplexity: stats.valLoss > 0 ? Math.exp(Math.min(stats.valLoss, 10.0)) : 0
                }
              };
            }
            return n;
          })
        }));
      },
      onSample: (sample) => {
        setSampleHistory((prev) => [...prev, sample]);
        showToast(`Checkpoint ${sample.checkpointStep}: Generated autoregressive sample`, 'info');
      },
      onFinding: (finding: Finding) => {
        setFindings((prev) => {
          const exists = prev.some((f) => f.id === finding.id || (f.conceptId && f.conceptId === finding.conceptId));
          if (exists) {
            return prev.map((f) => (f.id === finding.id || f.conceptId === finding.conceptId ? finding : f));
          }
          return [finding, ...prev];
        });
        showToast(`Finding: ${finding.title}`, finding.severity === 'critical' ? 'error' : 'info');
      },
      onStateChange: (state, error) => {
        if (state === 'running') {
          setIsRunning(true);
          setIsPaused(false);
          setGraph((g) => ({
            ...g,
            nodes: g.nodes.map((n) => ({ ...n, state: 'running' as const }))
          }));
        } else if (state === 'paused') {
          setIsRunning(true);
          setIsPaused(true);
        } else if (state === 'completed') {
          setIsRunning(false);
          setIsPaused(false);
          setGraph((g) => ({
            ...g,
            nodes: g.nodes.map((n) => ({ ...n, state: 'ready' as const }))
          }));
          showToast('Training completed! Earned Reveal unlocked in Autopsy.', 'success');
        } else if (state === 'idle') {
          setIsRunning(false);
          setIsPaused(false);
        } else if (state === 'error') {
          setIsRunning(false);
          setIsPaused(false);
          if (error && (error.includes('AssetLoader') || error.includes('AssetValidation') || error.includes('SPA fallback') || error.includes('integrity'))) {
            setAssetError({
              title: 'Data Asset Integrity Violation',
              message: error
            });
          }
          showToast(`Runtime Error: ${error || 'Training divergence'}`, 'error');
        }
      }
    });

    return () => {
      unsubscribe();
      runtime.stop();
    };
  }, []);

  // Execution controls
  /** `sprint` names a small transformer to train instead of the one in the Model box. */
  const handleStartRun = async (steps?: number, sprint?: 'Spark' | 'Pebble') => {
    const runGraph: GraphState = steps || sprint
      ? {
          ...graph,
          nodes: graph.nodes.map((n) => {
            if (n.kind === 'trainer' && steps) return { ...n, data: { ...n.data, maxSteps: steps } as TrainerNodeData };
            if (n.kind === 'model' && sprint) return { ...n, data: { ...n.data, preset: sprint } as ModelNodeData };
            return n;
          })
        }
      : graph;
    // A Sprint is a one-off: it must not change the preset or step count of later ordinary runs.
    if (steps && !sprint) setGraph(runGraph);
    // 1. Run teaching validation rules
    const errors = validateGraphForTeaching(runGraph);
    // A box that changed since the last run is no problem: this run brings it up to date.
    const fatalErrors = errors.filter((e) => e.type !== 'stale_upstream');
    setValidationErrors(fatalErrors);

    if (fatalErrors.length > 0) {
      showToast(`Cannot start: ${fatalErrors[0].title}`, 'error');
      return;
    }

    try {
      await runtimeRef.current.start(runGraph);
      if (!runtimeRef.current.isRunning()) return; // the runtime already explained why
      showToast('Training started', 'success');
      if (onStartCamp) {
        onStartCamp(runtimeRef.current, runGraph);
      }
    } catch (err: any) {
      if (err.name === 'AssetValidationError' || err.message?.includes('AssetLoader') || err.message?.includes('HTML')) {
        setAssetError({
          title: 'Data Asset Integrity Violation',
          message: err.message,
          details: err.details
        });
      }
      showToast(err.message, 'error');
    }
  };

  const handlePauseResume = () => {
    if (isPaused) {
      runtimeRef.current.resume();
      showToast('Resumed training run', 'info');
    } else {
      runtimeRef.current.pause();
      showToast('Paused training run', 'info');
    }
  };

  const handleStopRun = () => {
    runtimeRef.current.stop();
    showToast('Stopped training run', 'info');
  };

  // Autopsy trigger
  const handleOpenAutopsy = async (runId?: string) => {
    setIsAutopsyOpen(true);
    setIsAutopsyLoading(true);
    try {
      const r = runtimeRef.current as any;
      if (r && typeof r.runAutopsy === 'function') {
        const report = await r.runAutopsy(runId);
        setAutopsyReport(report);
      } else {
        setAutopsyReport(null);
      }
    } catch (err: any) {
      showToast(`Autopsy failed: ${err.message}`, 'error');
    } finally {
      setIsAutopsyLoading(false);
    }
  };

  // Run Manager trigger
  const handleOpenRunManager = async () => {
    setIsRunManagerOpen(true);
    try {
      const r = runtimeRef.current as any;
      if (r && typeof r.listRuns === 'function') {
        const runs = await r.listRuns();
        setStoredRuns(runs);
      }
      if (r && typeof r.getVerdictHistory === 'function') {
        setVerdictHistory(r.getVerdictHistory());
      }
    } catch (err: any) {
      showToast(`Failed to list OPFS runs: ${err.message}`, 'error');
    }
  };

  const handleRequestVerdict = async () => {
    const r = runtimeRef.current as any;
    if (!r || typeof r.requestVerdict !== 'function') {
      showToast('Sealed Verdict requires the real GPU runtime.', 'error');
      return;
    }
    setIsVerdictLoading(true);
    try {
      const verdict = await r.requestVerdict();
      setLatestVerdict(verdict);
      setVerdictHistory(r.getVerdictHistory ? r.getVerdictHistory() : [verdict]);
      setGraph((prev) => ({
        ...prev,
        nodes: prev.nodes.map((n) =>
          n.kind === 'evaluator'
            ? { ...n, data: { ...(n.data as any), verdict, verdictQuota: r.getVerdictQuota?.() } }
            : n
        )
      }));
      showToast(
        `Verdict sealed: Test ${verdict.testLoss.toFixed(4)} vs Val ${verdict.valLoss.toFixed(4)} (gap ${verdict.gap >= 0 ? '+' : ''}${verdict.gap.toFixed(4)})`,
        verdict.gap > 0.15 ? 'error' : 'success'
      );
    } catch (err: any) {
      showToast(err?.message || 'Verdict request failed', 'error');
    } finally {
      setIsVerdictLoading(false);
    }
  };

  const handleDeleteRun = async (runId: string) => {
    try {
      const r = runtimeRef.current as any;
      if (r && typeof r.deleteRun === 'function') {
        await r.deleteRun(runId);
        setStoredRuns((prev) => prev.filter((x) => x.runId !== runId));
        showToast(`Deleted run ${runId} from OPFS`, 'info');
      }
    } catch (err: any) {
      showToast(`Delete failed: ${err.message}`, 'error');
    }
  };

  const handleDiscardShardFromVault = (shardId: string) => {
    realVault.current.setEntryStatus(shardId, 'discard');
    showToast(`Discarded shard ${shardId} from Vault`, 'success');
    // Refresh autopsy
    handleOpenAutopsy();
  };

  const handlePurgeLeakedShards = (shardIds: string[]) => {
    const r = runtimeRef.current as any;
    let count = 0;
    if (r && typeof r.purgeLeakedShards === 'function') {
      count = r.purgeLeakedShards(shardIds);
    } else {
      for (const id of shardIds) {
        realVault.current.setEntryStatus(id, 'discard');
        count++;
      }
    }
    showToast(`Purged ${count} leaked validation page(s) from Vault. Retrain Scout to verify sealed-test stability.`, 'success');
    handleOpenAutopsy();
  };

  // Active inspector node lookup
  const inspectorNode = graph.nodes.find((n) => n.id === activeInspectorNodeId) || null;

  // The look inside the model: its real shape, and the pace of the light in both graphs.
  const modelData = graph.nodes.find((n) => n.kind === 'model')?.data as ModelNodeData | undefined;
  const trainerData = graph.nodes.find((n) => n.kind === 'trainer')?.data as TrainerNodeData | undefined;
  // The runtime builds the model for the tokenizer's vocabulary, whatever the Model box last said.
  const vocabSize = (graph.nodes.find((n) => n.kind === 'tokenizer')?.data as TokenizerNodeData | undefined)?.vocabSize || modelData?.vocabSize || 1024;
  const { dModel = 0, nLayers = 0, nHeads = 1, dFF = 0, contextLen = 0 } = modelData ?? {};
  const shape = useMemo(() => ({ vocabSize, dModel, nLayers, nHeads, dFF: dFF || 4 * dModel, contextLen }), [vocabSize, dModel, nLayers, nHeads, dFF, contextLen]);
  const isTraining = isRunning && !isPaused;
  const batchSize = trainerData?.batchSize ?? 16;
  const rate = pulseRate(trainerData?.learningRate ?? 0, isTraining ? telemetryHistory.at(-1)?.tokensPerSec ?? 0 : 0);
  const lossFalling = useMemo(() => isTraining && isLossFalling(telemetryHistory.slice(-60).map((h) => h.trainLoss)), [isTraining, telemetryHistory]);
  const isInsideOpen = modelData !== undefined && (isInsidePinned ?? (isRunning || inspectorNode?.kind === 'model' || inspectorNode?.kind === 'trainer'));

  return (
    <MotionRoot>
    <div ref={rootRef} className={`na-workbench ${isInsideOpen ? 'has-neural' : ''}`} role="region" aria-label="NeuroArena Machine Learning Workbench">
      {/* Top Header & Toolbar */}
      <header className="na-workbench-header">
        <div className="na-workbench-brand">
          <span className="na-workbench-title">Workbench</span>
          <Badge variant={isRunning ? 'accent' : 'neutral'} dot>
            {isRunning ? (isPaused ? 'Paused' : 'Training') : 'Ready'}
          </Badge>
        </div>

        {/* Central Controls */}
        <div className="na-workbench-toolbar">
          {!isRunning ? (
            <div style={{ display: 'flex', gap: '8px' }}>
              <Button
                variant="primary"
                size="sm"
                icon={<PlayIcon size={14} />}
                onClick={() => handleStartRun()}
                title="Train with the settings shown in the Trainer box"
              >
                Start training
              </Button>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => handleStartRun(3000)}
                title="Twice as long. On a small vault, watch for the validation loss turning back up."
              >
                Train longer (3,000 steps)
              </Button>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => handleStartRun((runtimeRef.current as RealRuntime).getTrainingBudget().backend === 'webgpu' ? SPRINT_STEPS.webgpu : SPRINT_STEPS.cpu, 'Pebble')}
                title="A 137,000-weight, 3-layer transformer: about twenty seconds on a graphics card"
              >
                Sprint (about 20 s)
              </Button>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => handleStartRun((runtimeRef.current as RealRuntime).getTrainingBudget().backend === 'webgpu' ? SPRINT_STEPS.webgpu : SPRINT_STEPS.cpu, 'Spark')}
                title="The smallest transformer: 60,000 weights in 2 layers. Quick on any computer, and quick to show what bad data does."
              >
                Spark (60k weights)
              </Button>
            </div>
          ) : (
            <>
              <Button
                variant="secondary"
                size="sm"
                icon={isPaused ? <PlayIcon size={14} /> : <PauseIcon size={14} />}
                onClick={handlePauseResume}
              >
                {isPaused ? 'Resume' : 'Pause'}
              </Button>
              <Button
                variant="danger"
                size="sm"
                icon={<StopIcon size={14} />}
                onClick={handleStopRun}
              >
                Stop
              </Button>
            </>
          )}

          <div style={{ width: '1px', height: '18px', backgroundColor: 'var(--na-line)', margin: '0 4px' }} />

          <Button
            variant="ghost"
            size="sm"
            onClick={() => handleOpenAutopsy()}
            title="Inspect trained weights against ground-truth tags"
          >
            Autopsy
          </Button>

          <Button
            variant="ghost"
            size="sm"
            onClick={handleOpenRunManager}
            title="Inspect and compare runs saved in OPFS"
          >
            Past runs
          </Button>

          <div style={{ width: '1px', height: '18px', backgroundColor: 'var(--na-line)', margin: '0 4px' }} />

          <details className="na-workbench-more">
            <summary>More</summary>
            <div>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setIsCommandPaletteOpen(true)}
            title="Add Node (Space or /)"
          >
            + Add Node
          </Button>

          <Button
            variant="ghost"
            size="sm"
            onClick={handleAutoLayout}
            title="Auto-organize graph columns"
          >
            Auto Layout
          </Button>

          <Button
            variant="ghost"
            size="sm"
            onClick={handleResetDefaultPipeline}
            title="Load default 6-node training pipeline"
          >
            Reset Pipeline
          </Button>

          <Button
            variant="ghost"
            size="sm"
            onClick={handleUndo}
            disabled={historyPast.length === 0}
            title="Undo (Ctrl+Z)"
          >
            Undo
          </Button>

          <Button
            variant="ghost"
            size="sm"
            onClick={handleRedo}
            disabled={historyFuture.length === 0}
            title="Redo (Ctrl+Y)"
          >
            Redo
          </Button>

          <Button
            variant="ghost"
            size="sm"
            onClick={handleSaveGraph}
            title="Download Graph JSON"
          >
            Save JSON
          </Button>

          <Button
            variant="ghost"
            size="sm"
            onClick={() => fileInputRef.current?.click()}
            title="Upload Graph JSON"
          >
            Load JSON
          </Button>
          <input
            ref={fileInputRef}
            type="file"
            accept=".json"
            style={{ display: 'none' }}
            onChange={handleLoadGraphFile}
          />
            </div>
          </details>
        </div>

        {onClose && (
          <Button variant="ghost" size="sm" onClick={onClose}>Close [B]</Button>
        )}
      </header>

      {/* Validation Errors Teaching Banner */}
      {validationErrors.length > 0 && (
        <div
          style={{
            backgroundColor: '#2A1818',
            borderBottom: '1px solid #7F1D1D',
            padding: '8px 20px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '12px'
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <span style={{ fontSize: '16px' }}>⚠️</span>
            <div>
              <span style={{ fontWeight: 600, fontSize: '12px', color: '#FCA5A5' }}>
                {validationErrors[0].title}: {validationErrors[0].message}
              </span>
              {validationErrors[0].suggestedFix && (
                <span style={{ fontSize: '11px', color: '#E5E7EB', marginLeft: '8px' }}>
                  (Hint: {validationErrors[0].suggestedFix})
                </span>
              )}
            </div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setValidationErrors([])}
              style={{ padding: '2px 6px', fontSize: '11px', color: '#9CA3AF' }}
            >
              ✕ Dismiss
            </Button>
          </div>
        </div>
      )}

      {/* Main Graph Canvas Area with Integrated Inspector */}
      <div className="na-workbench-main">
        <div className="na-workbench-graphs">
        <CanvasGrid
          nodes={graph.nodes}
          edges={graph.edges}
          selectedNodeIds={selectedNodeIds}
          isRunning={isTraining}
          pulseRate={rate}
          dModel={dModel}
          batchSize={batchSize}
          isLossFalling={lossFalling}
          onSelectNode={handleSelectNode}
          onMoveNode={handleMoveNode}
          onConnectPorts={handleConnectPorts}
          onOpenCodex={(node) => setCodexModalNode(node)}
          onOpenObservatory={() => (onOpenObservatory ? onOpenObservatory() : setIsObservatoryOpen(true))}
          onClearSelection={handleClearSelection}
        />

        {/* A look inside the model */}
        {modelData && (isInsideOpen ? (
          <m.section key="open" className="na-neural" aria-label="Inside your model" initial={{ y: 36, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={spring.panel}>
            <button type="button" className="na-neural-bar" aria-expanded="true" onClick={() => setIsInsidePinned(false)}>
              <ModelIcon size={16} />
              <strong>Inside your model</strong>
              <span><b>{weightBreakdown(shape).total.toLocaleString('en-US')}</b> weights to learn</span>
              <em>Hide</em>
            </button>
            <React.Suspense fallback={<p className="na-neural-wait" role="status">Drawing your model…</p>}>
              <NeuralPipeline shape={shape} batchSize={batchSize} rate={rate} isTraining={isTraining} isLossFalling={lossFalling} />
            </React.Suspense>
          </m.section>
        ) : (
          <button type="button" className="na-neural-bar na-neural-bar--shut" aria-expanded="false" onClick={() => setIsInsidePinned(true)}>
            <ModelIcon size={16} />
            <strong>Inside your model</strong>
            <span>{nLayers} layer{nLayers === 1 ? '' : 's'}, <b>{weightBreakdown(shape).total.toLocaleString('en-US')}</b> weights</span>
            <em>Look inside</em>
          </button>
        ))}
        </div>

        {/* Side Inspector Panel */}
        <InspectorPanel
          node={inspectorNode}
          onUpdateNodeData={handleUpdateNodeData}
          onClose={() => setActiveInspectorNodeId(null)}
          onOpenCodex={(node) => setCodexModalNode(node)}
          onOpenObservatory={() => (onOpenObservatory ? onOpenObservatory() : setIsObservatoryOpen(true))}
          onRequestVerdict={handleRequestVerdict}
          verdictQuota={typeof (runtimeRef.current as any)?.getVerdictQuota === 'function' ? (runtimeRef.current as any).getVerdictQuota() : undefined}
          latestVerdict={latestVerdict}
          isVerdictLoading={isVerdictLoading}
          leakQuestState={typeof (runtimeRef.current as any)?.getLeakQuestState === 'function' ? (runtimeRef.current as any).getLeakQuestState() : null}
        />
      </div>

      {/* Bottom Dock: Live Loss Chart, Checkpoint Sample Viewer & Findings Cards */}
      <BottomDock
        history={telemetryHistory}
        samples={sampleHistory}
        findings={findings}
        isRunning={isRunning && !isPaused}
        onApplyFix={handleApplyFix}
      />

      {/* Command Palette Modal */}
      <CommandPalette
        isOpen={isCommandPaletteOpen}
        onClose={() => setIsCommandPaletteOpen(false)}
        onAddNode={handleAddNode}
      />

      {/* Codex Reference Specification Modal */}
      <CodexModal
        isOpen={codexModalNode !== null}
        initialEntryId={
          codexModalNode?.kind === 'dataset'
            ? 'dataset'
            : codexModalNode?.kind === 'cleaner'
            ? 'validation_split'
            : codexModalNode?.kind === 'tokenizer'
            ? 'token'
            : codexModalNode?.kind === 'model'
            ? 'vocabulary'
            : codexModalNode?.kind === 'trainer'
            ? 'learning_rate'
            : 'sealed_test_set'
        }
        playerRuns={storedRuns}
        verdictHistory={verdictHistory}
        leakQuestState={typeof (runtimeRef.current as any)?.getLeakQuestState === 'function' ? (runtimeRef.current as any).getLeakQuestState() : null}
        onClose={() => setCodexModalNode(null)}
      />

      {/* Autopsy Modal (The Earned Reveal) */}
      <AutopsyModal
        isOpen={isAutopsyOpen}
        onClose={() => setIsAutopsyOpen(false)}
        report={autopsyReport}
        isLoading={isAutopsyLoading}
        onDiscardShard={handleDiscardShardFromVault}
        onPurgeLeakedShards={handlePurgeLeakedShards}
      />

      {/* Run Manager Modal */}
      <RunManagerModal
        isOpen={isRunManagerOpen}
        onClose={() => setIsRunManagerOpen(false)}
        runs={storedRuns}
        verdictHistory={verdictHistory}
        onDeleteRun={handleDeleteRun}
        onRunAutopsy={(rId) => handleOpenAutopsy(rId)}
      />

      {/* The Observatory Mechanistic Instruments Modal */}
      <ObservatoryModal
        isOpen={isObservatoryOpen}
        onClose={() => setIsObservatoryOpen(false)}
        customModel={observedModel}
        customModelName="Your latest model"
      />

      {/* Asset Integrity Violation Fullscreen Error Modal */}
      {assetError && (
        <div
          role="alertdialog"
          aria-modal="true"
          className="na-asset-error-overlay"
          style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: 'rgba(10, 10, 12, 0.88)',
            backdropFilter: 'blur(8px)',
            zIndex: 9999,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '24px'
          }}
        >
          <div
            style={{
              maxWidth: '560px',
              width: '100%',
              backgroundColor: '#1E1412',
              border: '1px solid #FB6A6A',
              borderRadius: '12px',
              padding: '24px',
              boxShadow: '0 12px 32px rgba(0, 0, 0, 0.6)',
              color: '#F0EDE6',
              fontFamily: 'var(--na-font-ui)'
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '16px' }}>
              <span style={{ fontSize: '28px' }}>🚫</span>
              <div>
                <h3 style={{ margin: 0, fontSize: '18px', fontWeight: 700, color: '#FB6A6A' }}>
                  {assetError.title}
                </h3>
                <p style={{ margin: '4px 0 0 0', fontSize: '13px', color: '#93A1B0' }}>
                  Integrity check failed: Neural training blocked to prevent corruption.
                </p>
              </div>
            </div>
            <div
              style={{
                backgroundColor: 'rgba(0, 0, 0, 0.3)',
                border: '1px solid rgba(251, 106, 106, 0.3)',
                borderRadius: '6px',
                padding: '12px',
                fontSize: '12px',
                fontFamily: 'var(--na-font-mono)',
                color: '#E6EDF3',
                marginBottom: '20px',
                wordBreak: 'break-word',
                lineHeight: 1.5
              }}
            >
              {assetError.message}
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '12px' }}>
              <button
                onClick={() => setAssetError(null)}
                style={{
                  padding: '8px 16px',
                  borderRadius: '6px',
                  backgroundColor: '#FB6A6A',
                  color: '#FFFFFF',
                  border: 'none',
                  fontWeight: 600,
                  cursor: 'pointer'
                }}
              >
                Dismiss & Review Pipeline
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Feedback Toast Notification */}
      <AnimatePresence>
        {toastMessage && (
          <m.div
            key={toastMessage.text}
            role="status"
            className="na-workbench-toast"
            data-type={toastMessage.type}
            initial={{ x: '-50%', y: -16, opacity: 0 }}
            animate={{ x: '-50%', y: 0, opacity: 1 }}
            exit={{ x: '-50%', opacity: 0, transition: { duration: 0.12 } }}
          >
            {toastMessage.text}
          </m.div>
        )}
      </AnimatePresence>
    </div>
    </MotionRoot>
  );
};
