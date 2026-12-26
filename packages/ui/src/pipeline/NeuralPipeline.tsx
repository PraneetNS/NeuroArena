import React, { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Handle, ReactFlow, Position, getBezierPath, getViewportForBounds } from '@xyflow/react';
import type { Edge, EdgeProps, Node, NodeHandle, NodeProps, ReactFlowInstance } from '@xyflow/react';
import '@xyflow/react/dist/base.css';
import * as m from 'motion/react-m';
import { spring, useCalm } from '../motion/index.js';
import { Pulses } from './Pulses.js';
import { layerColumns, pulseSize, weightBreakdown } from './pulse.js';
import type { ModelShape } from './pulse.js';

export interface NeuralPipelineProps {
  shape: ModelShape;
  batchSize: number;
  /** From pulseRate(). */
  rate: number;
  isTraining: boolean;
  isLossFalling: boolean;
}

type Part = 'tokens' | 'embedding' | 'attention' | 'feedForward' | 'output' | 'fold';
type PartData = { part: Part; shape: ModelShape; weights: number; share: number; layer?: number; count?: number };
type PartNode = Node<PartData, 'part'>;
type FrameNode = Node<{ label: string }, 'frame'>;
type FlowEdge = Edge<{ skip: boolean; wave?: number; toOutput?: boolean }, 'pipe'>;

/** What the connections need while training. In a context, so a new pace does not rebuild the graph. */
const Flow = createContext({ rate: 1, pipe: 6, radius: 2, glow: 1, isTraining: false, isLossFalling: false, calm: false, dots: 1 });
const Explain = createContext<(text: string | null) => void>(() => {});

const n = (x: number) => x.toLocaleString('en-US');

// Layout in graph units.
const CARD = { w: 152, h: 108 };
const TOKENS_W = 122;
const GAP = 44;
const ROW = CARD.h + 34; // attention above, feed-forward below
const MIDDLE = ROW / 2;
const HEIGHT = ROW + CARD.h;
const FRAME = { side: 10, top: 24, bottom: 10 };

const TITLES: Record<Part, string> = { tokens: 'Tokens', embedding: 'Embedding', attention: 'Attention', feedForward: 'Feed-Forward', output: 'Output', fold: 'More layers' };

function explain({ part, shape: s, count }: PartData): string {
  switch (part) {
    case 'tokens': return `The model reads up to ${n(s.contextLen)} tokens at a time. Each is one of ${n(s.vocabSize)} pieces of text. Nothing to learn here yet.`;
    case 'embedding': return `A table that turns each token into ${n(s.dModel)} numbers, plus ${n(s.dModel)} more for each of ${n(s.contextLen)} places in the line.`;
    case 'attention': return s.dModel % s.nHeads
      ? `${s.dModel} numbers cannot be shared equally between ${s.nHeads} heads. Pick a width that ${s.nHeads} divides.`
      : `Each token looks back at the ones before it. ${s.nHeads} head${s.nHeads > 1 ? 's' : ''} can each look for something different.`;
    case 'feedForward': return `Each token thinks on its own: ${n(s.dModel)} numbers open out to ${n(s.dFF)}, then fold back.`;
    case 'output': return `Scores all ${n(s.vocabSize)} pieces as the next one. It reuses the embedding table, so it needs few weights of its own.`;
    case 'fold': return `${count} more layers, each just like its neighbours.`;
  }
}

function shapeLine({ part, shape: s, count }: PartData): string {
  switch (part) {
    case 'tokens': return `up to ${n(s.contextLen)}`;
    case 'embedding': return `${n(s.vocabSize)} × ${n(s.dModel)}`;
    case 'attention': return s.dModel % s.nHeads ? `${s.dModel} ÷ ${s.nHeads} ?` : `${s.nHeads} head${s.nHeads > 1 ? 's' : ''} × ${s.dModel / s.nHeads}`;
    case 'feedForward': return `${n(s.dModel)} → ${n(s.dFF)} → ${n(s.dModel)}`;
    case 'output': return `${n(s.dModel)} → ${n(s.vocabSize)}`;
    case 'fold': return `${count} layers`;
  }
}

/** Height of a bar for a width in numbers, from 0.12 to 1. */
const tall = (width: number) => Math.min(1, Math.max(0.12, Math.sqrt(width / 1024)));

/** The small picture in the middle of a card. */
const Picture: React.FC<PartData> = ({ part, shape: s }) => {
  if (part === 'tokens') return <div className="na-part-pic na-part-chips">{[14, 22, 10, 18, 12].map((w, i) => <i key={i} style={{ width: w }} />)}</div>;
  if (part === 'attention') return (
    <div className="na-part-pic na-part-lanes">
      {Array.from({ length: Math.min(s.nHeads, 12) }, (_, i) => (
        <m.i key={i} initial={{ scaleX: 0, opacity: 0 }} animate={{ scaleX: 1, opacity: 1 }} transition={{ ...spring.panel, delay: i * 0.03 }} />
      ))}
    </div>
  );
  const bars = part === 'embedding' ? Array(12).fill(tall(s.dModel))
    : part === 'feedForward' ? [s.dModel, s.dModel, s.dFF, s.dFF, s.dFF, s.dFF, s.dModel, s.dModel].map(tall)
    : part === 'output' ? [0.2, 0.34, 0.16, 1, 0.42, 0.24, 0.12, 0.3, 0.18] // an example of scores: one guess stands out
    : [];
  return (
    <div className={`na-part-pic na-part-bars na-part-bars--${part}`}>
      {bars.map((h, i) => <m.i key={i} initial={{ scaleY: 0 }} animate={{ scaleY: h }} transition={spring.bouncy} />)}
    </div>
  );
};

/** Where connections meet a card: in on the left, out on the right, and down from attention to feed-forward. */
const PORTS: Array<{ id: string; type: 'source' | 'target'; position: Position; only?: Part }> = [
  { id: 'l', type: 'target', position: Position.Left },
  { id: 'r', type: 'source', position: Position.Right },
  { id: 'b', type: 'source', position: Position.Bottom, only: 'attention' },
  { id: 't', type: 'target', position: Position.Top, only: 'feedForward' }
];

const PartCard = ({ data }: NodeProps<PartNode>) => {
  const say = useContext(Explain);
  const { isLossFalling, isTraining } = useContext(Flow);
  const text = explain(data);
  const isWrong = data.part === 'attention' && data.shape.dModel % data.shape.nHeads !== 0;
  return (
    <>
    {PORTS.filter(({ only }) => !only || only === data.part).map(({ id, type, position }) => <Handle key={id} id={id} type={type} position={position} isConnectable={false} />)}
    <m.button
      type="button"
      className="na-part"
      data-part={data.part}
      data-wrong={isWrong || undefined}
      data-good={(data.part === 'output' && isTraining && isLossFalling) || undefined}
      aria-label={`${TITLES[data.part]}${data.layer === undefined ? '' : `, layer ${data.layer + 1}`}: ${shapeLine(data)}, ${n(data.weights)} weights. ${text}`}
      initial={{ opacity: 0, scale: 0.8 }}
      animate={{ opacity: 1, scale: 1 }}
      transition={spring.panel}
      onPointerEnter={() => say(text)}
      onPointerLeave={() => say(null)}
      onFocus={() => say(text)}
      onBlur={() => say(null)}
    >
      <span className="na-part-title">{TITLES[data.part]}</span>
      {data.part === 'fold' ? <span className="na-part-more">+{data.count}</span> : <Picture {...data} />}
      <span className="na-part-shape">{shapeLine(data)}</span>
      <span className="na-part-weights">
        {/* A new key replays the little spring whenever the number changes. */}
        <m.b key={data.weights} initial={{ scale: 1.25 }} animate={{ scale: 1 }} transition={spring.bouncy}>{n(data.weights)}</m.b> weights
      </span>
      <span className="na-part-share"><m.i initial={{ scaleX: 0 }} animate={{ scaleX: data.share }} transition={spring.panel} /></span>
    </m.button>
    </>
  );
};

const LayerFrame = ({ data }: NodeProps<FrameNode>) => <div className="na-layer-frame"><span>{data.label}</span></div>;

const Pipe = ({ sourceX, sourceY, sourcePosition, targetX, targetY, targetPosition, data }: EdgeProps<FlowEdge>) => {
  const { rate, pipe, radius, glow, isTraining, isLossFalling, calm, dots } = useContext(Flow);
  const [path] = getBezierPath({ sourceX, sourceY, sourcePosition, targetX, targetY, targetPosition, curvature: 0.35 });
  const length = Math.hypot(targetX - sourceX, targetY - sourceY) * 1.1;
  const color = data?.toOutput && isTraining && isLossFalling ? 'var(--na-loss-low)' : 'var(--na-token)';
  return (
    <g className="na-pipe" data-skip={data?.skip || undefined} key={path} style={{ color }}>
      <path className="na-pipe-bed" d={path} style={{ strokeWidth: pipe, opacity: 0.1 + 0.12 * glow }} />
      <path className="na-pipe-core" d={path} />
      {!calm && <Pulses path={path} length={length} color={color} radius={data?.skip ? radius * 0.75 : radius} glow={glow} rate={rate} count={data?.skip ? 1 : dots} />}
      {!calm && isTraining && data?.wave !== undefined && (
        <Pulses path={path} length={length} color="var(--na-weight)" radius={radius * 1.25} glow={1} rate={1} backward={data.wave} />
      )}
    </g>
  );
};

const nodeTypes = { part: PartCard, frame: LayerFrame };
const edgeTypes = { pipe: Pipe };

/** Handles are also given as numbers, so the connections are right in the first frame, before anything is measured. */
const handles = (width: number): NodeHandle[] => PORTS.map(({ id, type, position }) => ({
  id, type, position, width: 0, height: 0,
  x: id === 'l' ? 0 : id === 'r' ? width : width / 2,
  y: id === 't' ? 0 : id === 'b' ? CARD.h : CARD.h / 2
}));

function buildGraph(shape: ModelShape): { nodes: Array<PartNode | FrameNode>; edges: FlowEdge[]; width: number } {
  const w = weightBreakdown(shape);
  const nodes: Array<PartNode | FrameNode> = [];
  const card = (id: string, part: Part, x: number, y: number, weights: number, extra: Partial<PartData> = {}) => {
    const width = part === 'tokens' ? TOKENS_W : CARD.w;
    nodes.push({
      id, type: 'part', position: { x, y }, width, height: CARD.h, measured: { width, height: CARD.h }, handles: handles(width),
      data: { part, shape, weights, share: weights / w.total, ...extra }
    });
  };

  card('tokens', 'tokens', 0, MIDDLE, 0);
  card('embedding', 'embedding', TOKENS_W + GAP, MIDDLE, w.embedding);
  let x = TOKENS_W + CARD.w + 2 * GAP + FRAME.side;
  const main: Array<[source: string, target: string, from: string, to: string]> = [['tokens', 'embedding', 'r', 'l']];
  const skips: typeof main = [];
  // `last` is the card the stream leaves, `around` the one its copy left from.
  let last = 'embedding';
  let around: string | null = null;
  for (const column of layerColumns(shape.nLayers)) {
    if (column.kind === 'fold') {
      card('fold', 'fold', x, MIDDLE, column.count * (w.attention + w.feedForward), { count: column.count });
      main.push([last, 'fold', 'r', 'l']);
      if (around) skips.push([around, 'fold', 'r', 'l']);
      last = 'fold';
      around = null;
    } else {
      const [attention, feedForward] = [`attention-${column.index}`, `feedForward-${column.index}`];
      const size = { width: CARD.w + 2 * FRAME.side, height: HEIGHT + FRAME.top + FRAME.bottom };
      nodes.push({ id: `layer-${column.index}`, type: 'frame', position: { x: x - FRAME.side, y: -FRAME.top }, ...size, measured: size, zIndex: -1, data: { label: `Layer ${column.index + 1}` } });
      card(attention, 'attention', x, 0, w.attention, { layer: column.index });
      card(feedForward, 'feedForward', x, ROW, w.feedForward, { layer: column.index });
      main.push([last, attention, 'r', 'l'], [attention, feedForward, 'b', 't']);
      skips.push([last, feedForward, 'r', 'l']); // a copy goes around attention
      if (around) skips.push([around, attention, 'r', 'l']); // and one around the last layer's feed-forward
      last = feedForward;
      around = attention;
    }
    x += CARD.w + 2 * FRAME.side + GAP;
  }
  x -= FRAME.side;
  card('output', 'output', x, MIDDLE, w.output);
  main.push([last, 'output', 'r', 'l']);
  if (around) skips.push([around, 'output', 'r', 'l']);

  const edge = ([source, target, sourceHandle, targetHandle]: (typeof main)[number], data: FlowEdge['data']): FlowEdge => ({
    id: `${source}>${target}`, source, target, sourceHandle, targetHandle, type: 'pipe', data
  });
  return {
    nodes,
    edges: [
      ...skips.map((e) => edge(e, { skip: true, toOutput: e[1] === 'output' })),
      ...main.map((e, i) => edge(e, { skip: false, toOutput: e[1] === 'output', wave: main.length - 1 - i }))
    ],
    width: x + CARD.w
  };
}

const HINT = 'Point at a part to see what it does. Dashed lines are shortcuts that carry a copy past each step.';
const TRAINING_HINT = 'Tokens flow right. Purple corrections flow back and change the weights.';

const NeuralPipeline: React.FC<NeuralPipelineProps> = React.memo(({ shape, batchSize, rate, isTraining, isLossFalling }) => {
  const calm = useCalm();
  const box = useRef<HTMLDivElement>(null);
  const [flow, setFlow] = useState<ReactFlowInstance<PartNode | FrameNode, FlowEdge> | null>(null);
  const [said, setSaid] = useState<string | null>(null);
  const graph = useMemo(() => buildGraph(shape), [shape]);

  // Keep the whole model in view when it grows, shrinks, or the panel changes size.
  const drawn = useRef(false);
  useEffect(() => {
    const el = box.current;
    if (!el || !flow) return;
    const fit = (duration: number) => {
      if (!el.clientWidth) return; // the Workbench is closed
      const bounds = { x: -20, y: -FRAME.top, width: graph.width + 40, height: HEIGHT + FRAME.top + FRAME.bottom };
      void flow.setViewport(getViewportForBounds(bounds, el.clientWidth, el.clientHeight, 0.3, 1.15, 0), { duration });
    };
    fit(drawn.current && !calm ? 380 : 0);
    drawn.current = true;
    let isFirst = true;
    const resize = new ResizeObserver(() => { if (!isFirst) fit(0); isFirst = false; });
    resize.observe(el);
    return () => resize.disconnect();
  }, [flow, graph, calm]);

  // Nothing moves while nobody can see it.
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const seen = new IntersectionObserver(([entry]) => { el.dataset.asleep = String(!entry.isIntersecting); });
    seen.observe(el);
    return () => seen.disconnect();
  }, []);

  const size = useMemo(() => pulseSize(shape.dModel, batchSize), [shape.dModel, batchSize]);
  const context = useMemo(
    () => ({ rate, ...size, isTraining, isLossFalling, calm, dots: shape.nLayers <= 3 ? 2 : 1 }),
    [rate, size, isTraining, isLossFalling, calm, shape.nLayers]
  );

  return (
    <Flow.Provider value={context}>
      <Explain.Provider value={setSaid}>
        <div ref={box} className="na-neural-flow" data-calm={calm || undefined}>
          <ReactFlow
            nodes={graph.nodes}
            edges={graph.edges}
            nodeTypes={nodeTypes}
            edgeTypes={edgeTypes}
            onInit={setFlow}
            minZoom={0.3}
            maxZoom={2}
            nodesDraggable={false}
            nodesConnectable={false}
            nodesFocusable={false}
            edgesFocusable={false}
            elementsSelectable={false}
            zoomOnDoubleClick={false}
            deleteKeyCode={null}
            aria-label={`Inside the model: ${shape.nLayers} layers, ${shape.nHeads} heads, ${shape.dModel} numbers per token`}
          />
        </div>
        <p className="na-neural-hint">{said ?? (isTraining ? TRAINING_HINT : HINT)}</p>
      </Explain.Provider>
    </Flow.Provider>
  );
});
NeuralPipeline.displayName = 'NeuralPipeline';
export default NeuralPipeline;
