import React, { useEffect, useMemo, useRef, useState } from 'react';
import { GraphNode as GraphNodeType, GraphEdge, PortDefinition } from '../types.js';
import { GraphNode, portY } from './GraphNode.js';
import { useCalm } from '../../motion/index.js';
import { Pulses } from '../../pipeline/Pulses.js';
import { pulseSize } from '../../pipeline/pulse.js';

export interface CanvasGridProps {
  nodes: GraphNodeType[];
  edges: GraphEdge[];
  selectedNodeIds: string[];
  isRunning: boolean;
  /** Pace of the travelling light, from pulseRate(). */
  pulseRate: number;
  dModel: number;
  batchSize: number;
  isLossFalling: boolean;
  onSelectNode: (e: React.MouseEvent | React.KeyboardEvent, id: string) => void;
  onMoveNode: (id: string, dx: number, dy: number) => void;
  onConnectPorts: (sourceNodeId: string, sourcePortId: string, targetNodeId: string, targetPortId: string) => void;
  onOpenCodex: (node: GraphNodeType) => void;
  onOpenObservatory?: (node?: GraphNodeType) => void;
  onClearSelection: () => void;
}

export const CanvasGrid: React.FC<CanvasGridProps> = ({
  nodes,
  edges,
  selectedNodeIds,
  isRunning,
  pulseRate,
  dModel,
  batchSize,
  isLossFalling,
  onSelectNode,
  onMoveNode,
  onConnectPorts,
  onOpenCodex,
  onOpenObservatory,
  onClearSelection
}) => {
  // Pan and Zoom transform state
  const [pan, setPan] = useState({ x: 80, y: 80 });
  const [zoom, setZoom] = useState(1.0);
  /** Glides for a moment when the view refits itself, never while the player pans or zooms. */
  const [isFitting, setIsFitting] = useState(false);
  const calm = useCalm();
  const size = useMemo(() => pulseSize(dModel, batchSize), [dModel, batchSize]);

  const containerRef = useRef<HTMLDivElement>(null);
  // Show the whole pipeline when the canvas first appears, changes size, or gains a node.
  const nodesRef = useRef(nodes);
  nodesRef.current = nodes;
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const fit = () => {
      const all = nodesRef.current;
      if (el.clientWidth === 0 || all.length === 0) return;
      const left = Math.min(...all.map((n) => n.x));
      const top = Math.min(...all.map((n) => n.y));
      const width = Math.max(...all.map((n) => n.x + n.width)) - left;
      const height = Math.max(...all.map((n) => n.y + n.height)) - top + 96; // cards grow with their text, and long connections hang below
      const scale = Math.min(1.15, (el.clientWidth - 56) / width, (el.clientHeight - 28) / height);
      setIsFitting(true);
      setZoom(scale);
      setPan({ x: (el.clientWidth - width * scale) / 2 - left * scale, y: (el.clientHeight - height * scale) / 2 - top * scale });
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(el);
    return () => observer.disconnect();
  }, [nodes.length]);
  useEffect(() => {
    if (!isFitting) return;
    const t = setTimeout(() => setIsFitting(false), 500);
    return () => clearTimeout(t);
  }, [isFitting]);
  // Nothing moves while nobody can see it.
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const seen = new IntersectionObserver(([entry]) => { el.dataset.asleep = String(!entry.isIntersecting); });
    seen.observe(el);
    return () => seen.disconnect();
  }, []);
  const isPanning = useRef(false);
  const startPanPos = useRef({ x: 0, y: 0 });

  // Edge drag state
  const [draggingEdge, setDraggingEdge] = useState<{
    sourceNodeId: string;
    sourcePort: PortDefinition;
    startX: number;
    startY: number;
    currentX: number;
    currentY: number;
  } | null>(null);

  // Box selection marquee state
  const [marquee, setMarquee] = useState<{ startX: number; startY: number; currentX: number; currentY: number } | null>(null);

  // Wheel cursor-anchored zoom
  const handleWheel = (e: React.WheelEvent) => {
    e.preventDefault();
    if (!containerRef.current) return;

    const rect = containerRef.current.getBoundingClientRect();
    const mouseX = e.clientX - rect.left;
    const mouseY = e.clientY - rect.top;

    const zoomFactor = e.deltaY < 0 ? 1.1 : 0.9;
    const newZoom = Math.min(2.5, Math.max(0.25, zoom * zoomFactor));

    // Anchor zoom around cursor position:
    // (mouseX - pan.x) / zoom = (mouseX - newPan.x) / newZoom
    const newPanX = mouseX - (mouseX - pan.x) * (newZoom / zoom);
    const newPanY = mouseY - (mouseY - pan.y) * (newZoom / zoom);

    setIsFitting(false);
    setZoom(newZoom);
    setPan({ x: newPanX, y: newPanY });
  };

  // Canvas pan / marquee drag handlers
  const handleCanvasMouseDown = (e: React.MouseEvent) => {
    if (e.target !== containerRef.current && !(e.target as HTMLElement).classList.contains('na-workbench-grid-bg')) {
      return;
    }

    if (e.shiftKey) {
      // Start marquee selection
      setMarquee({
        startX: (e.clientX - pan.x) / zoom,
        startY: (e.clientY - pan.y) / zoom,
        currentX: (e.clientX - pan.x) / zoom,
        currentY: (e.clientY - pan.y) / zoom
      });
    } else {
      // Pan canvas
      isPanning.current = true;
      setIsFitting(false);
      startPanPos.current = { x: e.clientX - pan.x, y: e.clientY - pan.y };
      onClearSelection();
    }
  };

  const handleCanvasMouseMove = (e: React.MouseEvent) => {
    if (isPanning.current) {
      setPan({
        x: e.clientX - startPanPos.current.x,
        y: e.clientY - startPanPos.current.y
      });
    } else if (marquee) {
      setMarquee((prev) =>
        prev
          ? {
              ...prev,
              currentX: (e.clientX - pan.x) / zoom,
              currentY: (e.clientY - pan.y) / zoom
            }
          : null
      );
    } else if (draggingEdge) {
      setDraggingEdge((prev) =>
        prev
          ? {
              ...prev,
              currentX: (e.clientX - pan.x) / zoom,
              currentY: (e.clientY - pan.y) / zoom
            }
          : null
      );
    }
  };

  const handleCanvasMouseUp = () => {
    isPanning.current = false;
    setMarquee(null);
    setDraggingEdge(null);
  };

  // Port connection initiation
  const handlePortMouseDown = (e: React.MouseEvent, nodeId: string, port: PortDefinition) => {
    const node = nodes.find((n) => n.id === nodeId);
    if (!node) return;

    // Output port is on right side
    const startX = node.x + node.width;
    const portIndex = node.outputs.findIndex((p) => p.id === port.id);
    const startY = node.y + portY(portIndex);

    setDraggingEdge({
      sourceNodeId: nodeId,
      sourcePort: port,
      startX,
      startY,
      currentX: (e.clientX - pan.x) / zoom,
      currentY: (e.clientY - pan.y) / zoom
    });
  };

  // Port connection drop
  const handlePortMouseUp = (targetNodeId: string, targetPort: PortDefinition) => {
    if (!draggingEdge) return;

    if (draggingEdge.sourceNodeId !== targetNodeId) {
      onConnectPorts(
        draggingEdge.sourceNodeId,
        draggingEdge.sourcePort.id,
        targetNodeId,
        targetPort.id
      );
    }
    setDraggingEdge(null);
  };

  // Helper to compute node port coordinates
  const getPortCoordinates = (nodeId: string, portId: string, isInput: boolean) => {
    const node = nodes.find((n) => n.id === nodeId);
    if (!node) return { x: 0, y: 0 };

    if (isInput) {
      const idx = node.inputs.findIndex((p) => p.id === portId);
      return {
        x: node.x,
        y: node.y + portY(Math.max(0, idx))
      };
    } else {
      const idx = node.outputs.findIndex((p) => p.id === portId);
      return {
        x: node.x + node.width,
        y: node.y + portY(Math.max(0, idx))
      };
    }
  };

  // Bezier curve path helper
  const getBezierPath = (x1: number, y1: number, x2: number, y2: number) => {
    // A connection that passes other nodes hangs below them, so it does not seem to join them.
    if (x2 - x1 > 200) {
      const drop = Math.max(y1, y2) + Math.min(240, 170 + (x2 - x1) * 0.07);
      return `M ${x1} ${y1} C ${x1 + 90} ${drop}, ${x2 - 90} ${drop}, ${x2} ${y2}`;
    }
    const dx = Math.abs(x2 - x1) * 0.55;
    const cx1 = x1 + Math.max(30, dx);
    const cy1 = y1;
    const cx2 = x2 - Math.max(30, dx);
    const cy2 = y2;
    return `M ${x1} ${y1} C ${cx1} ${cy1}, ${cx2} ${cy2}, ${x2} ${y2}`;
  };

  // Type color mapping for connection lines
  const getEdgeColor = (type: string) => {
    switch (type) {
      case 'Dataset':
      case 'TokenStream':
        return 'var(--na-token)';
      case 'Model':
        return 'var(--na-weight)';
      case 'Metrics':
        return 'var(--na-loss-low)';
      default:
        return '#93A1B0';
    }
  };

  // Minimap bounds calculation
  const getGraphBounds = () => {
    if (nodes.length === 0) return { minX: 0, minY: 0, maxX: 1000, maxY: 600 };
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;

    for (const n of nodes) {
      minX = Math.min(minX, n.x - 50);
      minY = Math.min(minY, n.y - 50);
      maxX = Math.max(maxX, n.x + n.width + 50);
      maxY = Math.max(maxY, n.y + n.height + 50);
    }

    return { minX, minY, maxX: Math.max(minX + 500, maxX), maxY: Math.max(minY + 300, maxY) };
  };

  const bounds = getGraphBounds();
  const boundsW = bounds.maxX - bounds.minX;
  const boundsH = bounds.maxY - bounds.minY;
  const mmScale = Math.min(170 / boundsW, 120 / boundsH);

  return (
    <div
      ref={containerRef}
      className="na-workbench-canvas-container"
      onWheel={handleWheel}
      onMouseDown={handleCanvasMouseDown}
      onMouseMove={handleCanvasMouseMove}
      onMouseUp={handleCanvasMouseUp}
    >
      {/* Blueprint Grid Background */}
      <div
        className="na-workbench-grid-bg"
        style={{
          backgroundPosition: `${pan.x}px ${pan.y}px`,
          backgroundSize: `${24 * zoom}px ${24 * zoom}px, ${120 * zoom}px ${120 * zoom}px, ${120 * zoom}px ${120 * zoom}px`
        }}
      />

      {/* World Plane transformed by pan and zoom */}
      <div
        className={`na-workbench-world ${isFitting ? 'is-fitting' : ''}`}
        style={{
          transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`
        }}
      >
        {/* SVG Connections & Particle Flows */}
        <svg
          className="na-workbench-edges-svg"
          style={{ width: '4000px', height: '4000px', transform: 'translate(0, 0)' }}
        >
          {edges.map((edge) => {
            const p1 = getPortCoordinates(edge.sourceNodeId, edge.sourcePortId, false);
            const p2 = getPortCoordinates(edge.targetNodeId, edge.targetPortId, true);
            const pathData = getBezierPath(p1.x, p1.y, p2.x, p2.y);
            const intoEvaluator = edge.type === 'Model' && nodes.find((n) => n.id === edge.targetNodeId)?.kind === 'evaluator';
            const edgeCol = intoEvaluator && isRunning && isLossFalling ? 'var(--na-loss-low)' : getEdgeColor(edge.type);
            const length = Math.hypot(p2.x - p1.x, p2.y - p1.y) * 1.15;

            return (
              <g key={edge.id}>
                {/* Glow around the edge: thicker for wider models and bigger batches */}
                <path d={pathData} stroke={edgeCol} strokeWidth={size.pipe * 0.8} opacity={0.08 + 0.1 * size.glow} fill="none" />
                {/* Main colored bezier edge */}
                <path
                  d={pathData}
                  stroke={edgeCol}
                  className="na-edge-path"
                />
                {!calm && <Pulses path={pathData} length={length} color={edgeCol} radius={size.radius} glow={size.glow} rate={pulseRate} count={length > 200 ? 2 : 1} />}
                {/* Corrections go back from the trainer to the model. */}
                {!calm && isRunning && edge.type === 'Model' && !intoEvaluator && (
                  <Pulses path={pathData} length={length} color="var(--na-weight)" radius={size.radius * 1.4} glow={1} rate={1} backward={0} />
                )}
              </g>
            );
          })}

          {/* Interactive Dragging Edge */}
          {draggingEdge && (
            <path
              d={getBezierPath(
                draggingEdge.startX,
                draggingEdge.startY,
                draggingEdge.currentX,
                draggingEdge.currentY
              )}
              stroke={getEdgeColor(draggingEdge.sourcePort.type)}
              strokeWidth="2.5"
              strokeDasharray="4 4"
              fill="none"
            />
          )}
        </svg>

        {/* HTML Nodes on Canvas */}
        {nodes.map((node) => (
          <GraphNode
            key={node.id}
            node={node}
            isSelected={selectedNodeIds.includes(node.id)}
            zoom={zoom}
            onSelect={onSelectNode}
            onMove={onMoveNode}
            onPortMouseDown={handlePortMouseDown}
            onPortMouseUp={handlePortMouseUp}
            onOpenCodex={onOpenCodex}
            onOpenObservatory={onOpenObservatory}
          />
        ))}

        {/* Box Selection Marquee */}
        {marquee && (
          <div
            style={{
              position: 'absolute',
              left: `${Math.min(marquee.startX, marquee.currentX)}px`,
              top: `${Math.min(marquee.startY, marquee.currentY)}px`,
              width: `${Math.abs(marquee.currentX - marquee.startX)}px`,
              height: `${Math.abs(marquee.currentY - marquee.startY)}px`,
              backgroundColor: 'rgba(34, 211, 238, 0.12)',
              border: '1px solid var(--na-accent)',
              borderRadius: 'var(--na-radius-sm)',
              pointerEvents: 'none'
            }}
          />
        )}
      </div>

      {/* Minimap in Bottom-Right */}
      <div
        className="na-workbench-minimap"
        onClick={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          const clickX = e.clientX - rect.left;
          const clickY = e.clientY - rect.top;
          const worldTargetX = bounds.minX + clickX / mmScale;
          const worldTargetY = bounds.minY + clickY / mmScale;
          setPan({
            x: (containerRef.current?.clientWidth || 800) * 0.5 - worldTargetX * zoom,
            y: (containerRef.current?.clientHeight || 600) * 0.5 - worldTargetY * zoom
          });
        }}
      >
        <svg width="100%" height="100%" style={{ position: 'absolute', inset: 0 }}>
          {nodes.map((n) => (
            <rect
              key={`mm-${n.id}`}
              x={(n.x - bounds.minX) * mmScale}
              y={(n.y - bounds.minY) * mmScale}
              width={n.width * mmScale}
              height={n.height * mmScale}
              fill={selectedNodeIds.includes(n.id) ? 'var(--na-accent)' : 'var(--na-line-strong)'}
              rx="1"
            />
          ))}
        </svg>

        {/* Current Viewport Box on Minimap */}
        <div
          className="na-minimap-viewport"
          style={{
            left: `${(-pan.x / zoom - bounds.minX) * mmScale}px`,
            top: `${(-pan.y / zoom - bounds.minY) * mmScale}px`,
            width: `${((containerRef.current?.clientWidth || 800) / zoom) * mmScale}px`,
            height: `${((containerRef.current?.clientHeight || 600) / zoom) * mmScale}px`
          }}
        />
      </div>
    </div>
  );
};
