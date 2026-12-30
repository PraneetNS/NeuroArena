import React, { useRef } from 'react';
import { GraphNode as GraphNodeType, PortDefinition } from '../types.js';
import {
  DatasetIcon,
  TokenIcon,
  ModelIcon,
  TrainIcon,
  EvaluateIcon,
  CleanIcon
} from '../../icons/index.js';

export interface GraphNodeProps {
  node: GraphNodeType;
  isSelected: boolean;
  zoom: number;
  onSelect: (e: React.MouseEvent | React.KeyboardEvent, id: string) => void;
  onMove: (id: string, dx: number, dy: number) => void;
  onPortMouseDown: (e: React.MouseEvent, nodeId: string, port: PortDefinition) => void;
  onPortMouseUp: (nodeId: string, port: PortDefinition) => void;
  onOpenCodex: (node: GraphNodeType) => void;
  onOpenObservatory?: (node?: GraphNodeType) => void;
}

/** Where a node's n-th port sits, measured down from the node's top edge. The header and ports have fixed heights, so connections always meet their ports. */
export const portY = (index: number): number => 56 + index * 22;

export const GraphNode: React.FC<GraphNodeProps> = ({
  node,
  isSelected,
  zoom,
  onSelect,
  onMove,
  onPortMouseDown,
  onPortMouseUp,
  onOpenCodex,
  onOpenObservatory
}) => {
  const isDragging = useRef(false);
  const dragStartPos = useRef({ x: 0, y: 0 });

  const getNodeIcon = () => {
    switch (node.kind) {
      case 'dataset':
        return <DatasetIcon size={16} />;
      case 'cleaner':
        return <CleanIcon size={16} />;
      case 'tokenizer':
        return <TokenIcon size={16} />;
      case 'model':
        return <ModelIcon size={16} />;
      case 'trainer':
        return <TrainIcon size={16} />;
      case 'evaluator':
        return <EvaluateIcon size={16} />;
    }
  };

  const handleHeaderMouseDown = (e: React.MouseEvent) => {
    e.stopPropagation(); // the click selects it: opening the inspector now would move the node away from the pointer
    isDragging.current = true;
    dragStartPos.current = { x: e.clientX, y: e.clientY };

    const handleMouseMove = (moveEvt: MouseEvent) => {
      if (!isDragging.current) return;
      const dx = (moveEvt.clientX - dragStartPos.current.x) / zoom;
      const dy = (moveEvt.clientY - dragStartPos.current.y) / zoom;
      dragStartPos.current = { x: moveEvt.clientX, y: moveEvt.clientY };
      onMove(node.id, dx, dy);
    };

    const handleMouseUp = () => {
      isDragging.current = false;
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };

    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.target !== e.currentTarget) return; // a button inside the node
    if (e.key === 'Enter') {
      e.preventDefault();
      onSelect(e, node.id);
    }
    const step = e.shiftKey ? 20 : 5;
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      onMove(node.id, step, 0);
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      onMove(node.id, -step, 0);
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      onMove(node.id, 0, step);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      onMove(node.id, 0, -step);
    }
  };

  // Render Compact Face Summary based on kind
  const renderCompactSummary = () => {
    const data = node.data as any;
    switch (node.kind) {
      case 'dataset':
        return (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span style={{ color: 'var(--na-muted)' }}>Shards:</span>
              <span style={{ fontFamily: 'var(--na-font-mono)' }}>{data.shardCount ?? data.sampleCount ?? 0}</span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span style={{ color: 'var(--na-muted)' }}>Tokens:</span>
              <span style={{ fontFamily: 'var(--na-font-mono)' }}>{(data.tokenCount ?? 0).toLocaleString()}</span>
            </div>
            {data.datasetFingerprint && (
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 'var(--na-text-xs)' }}>
                <span style={{ color: 'var(--na-muted)' }}>Fingerprint:</span>
                <span style={{ fontFamily: 'var(--na-font-mono)', color: 'var(--na-accent-cool)' }}>{data.datasetFingerprint.slice(0, 8)}</span>
              </div>
            )}
            {/* Signal mini sparkline */}
            {data.signalDistribution?.dictionaryHitRate && (
              <div style={{ height: '4px', display: 'flex', borderRadius: 'var(--na-radius-sm)', overflow: 'hidden', marginTop: '2px', backgroundColor: 'var(--na-ink)' }}>
                <div style={{ width: `${Math.min(100, (data.signalDistribution.dictionaryHitRate.mean ?? 0.8) * 100)}%`, backgroundColor: 'var(--na-accent-cool)' }} title="Dictionary Hit Rate" />
              </div>
            )}
          </div>
        );

      case 'cleaner':
        return (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span style={{ color: 'var(--na-muted)' }}>Kept:</span>
              <span style={{ fontFamily: 'var(--na-font-mono)' }}>
                {data.afterCount ?? 0} / {data.beforeCount ?? 0}
              </span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span style={{ color: 'var(--na-muted)' }}>Filtered:</span>
              <span style={{ color: (data.beforeCount - data.afterCount) > 0 ? 'var(--na-warning)' : 'var(--na-muted)', fontFamily: 'var(--na-font-mono)' }}>
                {Math.max(0, (data.beforeCount ?? 0) - (data.afterCount ?? 0))} ({data.beforeCount ? (((data.beforeCount - data.afterCount) / data.beforeCount) * 100).toFixed(0) : 0}%)
              </span>
            </div>
          </div>
        );

      case 'tokenizer':
        return (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span style={{ color: 'var(--na-muted)' }}>Vocab:</span>
              <span style={{ fontFamily: 'var(--na-font-mono)' }} data-testid="tokenizer-id">
                {data.forgedJson ? `Forged (${data.vocabSize})` : data.mode === 'custom' ? `Custom (${data.vocabSize})` : 'bpe1024-v2 (fixed)'}
              </span>
            </div>
            <div style={{ fontSize: 'var(--na-text-xs)', color: 'var(--na-accent-cool)' }}>
              {data.forgedJson ? 'Your forged tokenizer' : data.mode === 'custom' ? 'Re-tokenises VAL (nats/char)' : 'trained on Shakespeare'}
            </div>
          </div>
        );

      case 'model': {
        const tokens = data.totalTokens || 0;
        const [chipColor, advice] =
          tokens === 0 ? ['var(--na-muted)', 'Waiting for pages']
          : tokens < 100000 ? ['var(--na-warning)', 'Small vault: expect short memory']
          : tokens < 400000 ? ['var(--na-accent-cool)', 'Good start. More pages still help']
          : ['var(--na-success)', 'Plenty of text for this size'];

        return (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span style={{ color: 'var(--na-muted)' }}>Preset:</span>
              <span style={{ fontFamily: 'var(--na-font-mono)' }}>
                {data.preset} ({(data.paramCount / 1000).toFixed(0)}k)
              </span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span style={{ color: 'var(--na-muted)' }}>Tokens:</span>
              <span style={{ fontFamily: 'var(--na-font-mono)', fontWeight: 600, whiteSpace: 'nowrap' }}>
                {tokens >= 1000000 ? `${(tokens / 1000000).toFixed(2)}M` : `${Math.round(tokens / 1000)}k`}
                <span style={{ fontSize: 'var(--na-text-xs)', color: 'var(--na-muted)', marginLeft: '4px' }}>
                  ({data.tokensPerParam.toFixed(1)} t/p)
                </span>
              </span>
            </div>
            <div style={{ fontSize: 'var(--na-text-xs)', color: chipColor, marginTop: '2px' }}>{advice}</div>
          </div>
        );
      }

      case 'trainer':
        return (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span style={{ color: 'var(--na-muted)' }}>Step:</span>
              <span style={{ fontFamily: 'var(--na-font-mono)' }}>
                {data.currentStep ?? 0} / {data.maxSteps ?? 500}
              </span>
            </div>
            <div style={{ height: '4px', background: 'var(--na-line)', borderRadius: 'var(--na-radius-sm)', overflow: 'hidden' }}>
              <div
                style={{
                  height: '100%',
                  width: `${Math.min(100, ((data.currentStep ?? 0) / (data.maxSteps || 1)) * 100)}%`,
                  backgroundColor: 'var(--na-accent)',
                  transition: 'width 0.1s linear'
                }}
              />
            </div>
            {data.etaSeconds !== undefined && data.etaSeconds > 0 && (
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 'var(--na-text-xs)' }}>
                <span style={{ color: 'var(--na-muted)' }}>ETA:</span>
                <span style={{ fontFamily: 'var(--na-font-mono)' }}>{data.etaSeconds}s</span>
              </div>
            )}
          </div>
        );

      case 'evaluator':
        return (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span style={{ color: 'var(--na-muted)' }}>Val Loss:</span>
              <span style={{ fontFamily: 'var(--na-font-mono)', color: 'var(--na-accent-cool)' }} data-testid="workbench-val-loss">
                {data.valLoss ? data.valLoss.toFixed(4) : '--'}
              </span>
            </div>
            {data.bestValLoss !== undefined && Number.isFinite(data.bestValLoss) && (
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 'var(--na-text-xs)' }}>
                <span style={{ color: 'var(--na-muted)' }}>Best Val:</span>
                <span style={{ fontFamily: 'var(--na-font-mono)', color: 'var(--na-success)' }} data-testid="workbench-best-val">
                  {data.bestValLoss.toFixed(4)} @ {data.bestStep ?? '--'}
                </span>
              </div>
            )}
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span style={{ color: 'var(--na-muted)' }}>Perplexity:</span>
              <span style={{ fontFamily: 'var(--na-font-mono)', color: 'var(--na-success)' }}>
                {data.perplexity ? data.perplexity.toFixed(2) : '--'}
              </span>
            </div>
            {Array.isArray(data.valHistory) && data.valHistory.length > 0 && (
              <div
                data-testid="workbench-val-history"
                style={{ fontSize: 'var(--na-text-xs)', fontFamily: 'var(--na-font-mono)', color: 'var(--na-muted)', maxHeight: '42px', overflowY: 'auto' }}
              >
                {data.valHistory.map((h: any) => `${h.step}:${h.valLoss.toFixed(4)}`).join(' | ')}
              </div>
            )}
            <button
              onClick={(e) => {
                e.stopPropagation();
                onOpenObservatory?.(node);
              }}
              style={{
                marginTop: '4px',
                padding: '3px 6px',
                fontSize: 'var(--na-text-xs)',
                fontWeight: 600,
                backgroundColor: 'var(--na-raised)',
                color: 'var(--na-accent)',
                border: '1px solid var(--na-accent)',
                borderRadius: 'var(--na-radius-sm)',
                cursor: 'pointer',
                textAlign: 'center'
              }}
            >
              Open in Observatory
            </button>
          </div>
        );
    }
  };

  return (
    <div
      tabIndex={0}
      role="group"
      aria-label={`${node.title} Node`}
      onKeyDown={handleKeyDown}
      onClick={(e) => onSelect(e, node.id)}
      className={`na-graph-node na-focusable ${isSelected ? 'is-selected' : ''}`}
      data-kind={node.kind}
      data-state={node.state}
      style={{
        left: `${node.x}px`,
        top: `${node.y}px`,
        width: `${node.width}px`
      }}
    >
      {/* Node Header */}
      <div className="na-graph-node-header" onMouseDown={handleHeaderMouseDown}>
        <div className="na-graph-node-title">
          {getNodeIcon()}
          <span title={node.title}>{node.title}</span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '3px' }}>
          <span className="na-node-state" title={`State: ${node.state}`} />
          <button
            type="button"
            className="na-node-help"
            title="Read Codex entry for this component"
            aria-label={`Read about ${node.title}`}
            onClick={(e) => {
              e.stopPropagation();
              onOpenCodex(node);
            }}
          >
            ?
          </button>
        </div>
      </div>

      {/* Ports Area */}
      <div className="na-graph-node-ports">
        {/* Left Inputs */}
        <div className="na-port-column">
          {node.inputs.map((port) => (
            <div key={port.id} className="na-port-row">
              <div
                id={`port-${node.id}-${port.id}`}
                className={`na-port-dot na-port-type-${port.type}`}
                title={`Input: ${port.name} (${port.type})`}
                onMouseUp={(e) => {
                  e.stopPropagation();
                  onPortMouseUp(node.id, port);
                }}
              />
              <span>{port.name}</span>
            </div>
          ))}
        </div>

        {/* Right Outputs */}
        <div className="na-port-column na-port-column--out">
          {node.outputs.map((port) => (
            <div key={port.id} className="na-port-row">
              <div
                id={`port-${node.id}-${port.id}`}
                className={`na-port-dot na-port-type-${port.type}`}
                title={`Output: ${port.name} (${port.type}) - Drag to connect`}
                onMouseDown={(e) => {
                  e.stopPropagation();
                  onPortMouseDown(e, node.id, port);
                }}
              />
              <span>{port.name}</span>
            </div>
          ))}
        </div>
      </div>

      {/* Node Compact Body */}
      <div className="na-graph-node-body">
        {renderCompactSummary()}
        {node.state === 'stale' && <div className="na-node-stale">Changed since the last run</div>}
      </div>

      {/* Actionable Error Banner if in Error State */}
      {node.state === 'error' && node.errorMessage && (
        <div className="na-node-error-banner">
          ⚠️ {node.errorMessage}
        </div>
      )}
    </div>
  );
};
