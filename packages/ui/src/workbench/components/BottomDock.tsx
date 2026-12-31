import React, { useRef, useEffect, useState } from 'react';
import { TrainingStepStats, GeneratedSample } from '../types.js';
import { Button } from '../../components/Button.js';
import { Toggle } from '../../components/Toggle.js';
import { Badge } from '../../components/Badge.js';

import { Finding, SuggestedFix, BASELINES } from '@na/ml-core';

export interface BottomDockProps {
  history: TrainingStepStats[];
  samples: GeneratedSample[];
  findings?: Finding[];
  isRunning: boolean;
  onApplyFix?: (fix: SuggestedFix, finding: Finding) => void;
}

export const BottomDock: React.FC<BottomDockProps> = ({
  history,
  samples,
  findings = [],
  isRunning,
  onApplyFix
}) => {
  const [activeTab, setActiveTab] = useState<'chart' | 'samples' | 'findings'>('chart');
  const [isCollapsed, setIsCollapsed] = useState(false);
  const smoothing = 0.65;
  const [isLogScale, setIsLogScale] = useState(false);
  const [selectedSampleIndex, setSelectedSampleIndex] = useState(0);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  /** With nothing to plot yet the dock takes less room. */
  const isEmpty = activeTab === 'chart' && history.length < 2;

  /** The canvas has no size while the Workbench is closed, so draw again whenever it gets one. */
  const [canvasSize, setCanvasSize] = useState('');
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const watch = new ResizeObserver(() => setCanvasSize(`${canvas.clientWidth}x${canvas.clientHeight}`));
    watch.observe(canvas);
    return () => watch.disconnect();
  }, [activeTab, isCollapsed]);

  // High-performance Canvas rendering of Live Loss Chart
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || activeTab !== 'chart' || isCollapsed) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    // Handle high-DPI displays
    const dpr = window.devicePixelRatio || 1;
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    canvas.width = width * dpr;
    canvas.height = height * dpr;
    ctx.scale(dpr, dpr);

    // Clear background
    ctx.clearRect(0, 0, width, height); // the panel's glass shows through

    const padLeft = 45;
    const padRight = 20;
    const padTop = 15;
    const padBottom = 25;
    const plotW = width - padLeft - padRight;
    const plotH = height - padTop - padBottom;

    if (history.length < 2) {
      ctx.fillStyle = '#93A1B0';
      ctx.font = '13px "IBM Plex Sans", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(isRunning ? 'Waiting for the first steps…' : 'Start training to see the loss fall', width / 2, height / 2 + 4);
      return;
    }

    // Grid lines
    ctx.strokeStyle = '#232B36'; // --na-line
    ctx.lineWidth = 1;
    ctx.beginPath();

    // 4 Horizontal grid lines
    for (let i = 0; i <= 4; i++) {
      const y = padTop + (plotH / 4) * i;
      ctx.moveTo(padLeft, y);
      ctx.lineTo(width - padRight, y);
    }
    ctx.stroke();

    // Min and Max values
    let minLoss = Infinity;
    let maxLoss = -Infinity;
    // A validation loss of 0 means "not measured yet", never a real value.
    for (const h of history) {
      for (const loss of [h.trainLoss, h.valLoss]) {
        if (loss <= 0) continue;
        minLoss = Math.min(minLoss, loss);
        maxLoss = Math.max(maxLoss, loss);
      }
    }

    minLoss = Math.max(0.1, minLoss * 0.9);
    maxLoss = Math.max(minLoss + 0.5, maxLoss * 1.1, 4.6);

    const getY = (loss: number) => {
      let norm: number;
      if (isLogScale) {
        norm = (Math.log(loss) - Math.log(minLoss)) / (Math.log(maxLoss) - Math.log(minLoss));
      } else {
        norm = (loss - minLoss) / (maxLoss - minLoss);
      }
      return padTop + plotH * (1 - Math.max(0, Math.min(1, norm)));
    };

    const getX = (stepIndex: number) => {
      return padLeft + (stepIndex / (history.length - 1)) * plotW;
    };

    // Y-Axis Labels
    ctx.fillStyle = '#93A1B0';
    ctx.font = '10px "IBM Plex Mono", monospace';
    ctx.textAlign = 'right';
    for (let i = 0; i <= 4; i++) {
      const lossVal = isLogScale
        ? Math.exp(Math.log(minLoss) + ((Math.log(maxLoss) - Math.log(minLoss)) / 4) * (4 - i))
        : minLoss + ((maxLoss - minLoss) / 4) * (4 - i);
      const y = padTop + (plotH / 4) * i;
      ctx.fillText(lossVal.toFixed(2), padLeft - 6, y + 3);
    }

    // EMA Smoothing computation
    // An unseen-text result can arrive before the first training report; its training loss is 0, meaning "none yet".
    const smoothedTrain: number[] = [];
    let prevT = 0;

    for (const h of history) {
      if (h.trainLoss > 0) prevT = prevT === 0 ? h.trainLoss : smoothing * prevT + (1 - smoothing) * h.trainLoss;
      smoothedTrain.push(prevT);
    }
    const firstTrain = history.findIndex((h) => h.trainLoss > 0);

    // Draw Baseline Target Lines (Unigram, Bigram [Tier 2], Trigram [Tier 3])
    const baselines = [
      { name: 'TRIGRAM (Tier 3 Gate)', val: BASELINES.trigram, color: 'var(--na-accent)' },
      { name: 'BIGRAM (Tier 2 Gate)', val: BASELINES.bigram, color: 'var(--na-warning)' },
      { name: 'UNIGRAM', val: BASELINES.unigram, color: 'var(--na-muted)' }
    ];

    for (const b of baselines) {
      if (b.val >= minLoss && b.val <= maxLoss) {
        const y = getY(b.val);
        ctx.strokeStyle = b.color;
        ctx.setLineDash([5, 4]);
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(padLeft, y);
        ctx.lineTo(padLeft + plotW, y);
        ctx.stroke();
        ctx.setLineDash([]);

        // Label on the right
        ctx.fillStyle = b.color;
        ctx.font = '9px "IBM Plex Mono", monospace';
        ctx.textAlign = 'right';
        ctx.fillText(`${b.name} ${b.val.toFixed(3)}`, padLeft + plotW - 4, y - 3);
      }
    }

    // Draw Raw Train Loss Line (faint)
    ctx.strokeStyle = 'rgba(34, 211, 238, 0.25)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    history.forEach((h, idx) => {
      const x = getX(idx);
      if (h.trainLoss <= 0) return;
      const y = getY(h.trainLoss);
      if (idx === firstTrain) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.stroke();

    // Draw Smoothed Train Loss Line (Amber)
    ctx.strokeStyle = '#22D3EE';
    ctx.lineWidth = 2;
    ctx.beginPath();
    smoothedTrain.forEach((val, idx) => {
      const x = getX(idx);
      if (val <= 0) return;
      const y = getY(val);
      if (idx === firstTrain) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.stroke();

    // Draw measured validation loss (Signal Teal)
    ctx.strokeStyle = '#A78BFA';
    ctx.lineWidth = 2;
    ctx.beginPath();
    let started = false;
    history.forEach((h, idx) => {
      if (h.valLoss <= 0) return;
      if (started) ctx.lineTo(getX(idx), getY(h.valLoss));
      else ctx.moveTo(getX(idx), getY(h.valLoss));
      started = true;
    });
    ctx.stroke();

    // Draw Event Annotation Markers (loss spike, warmup, checkpoint)
    history.forEach((h, idx) => {
      if (h.annotations && h.annotations.length > 0) {
        const x = getX(idx);
        ctx.strokeStyle = '#FB6A6A';
        ctx.setLineDash([3, 3]);
        ctx.beginPath();
        ctx.moveTo(x, padTop);
        ctx.lineTo(x, padTop + plotH);
        ctx.stroke();
        ctx.setLineDash([]);

        // Event pin dot
        ctx.fillStyle = '#FB6A6A';
        ctx.beginPath();
        ctx.arc(x, padTop + 4, 3, 0, Math.PI * 2);
        ctx.fill();

        // Event text
        ctx.fillStyle = '#E6EDF3';
        ctx.font = '9px "IBM Plex Sans", sans-serif';
        ctx.textAlign = 'left';
        ctx.fillText(h.annotations[0], x + 4, padTop + 14);
      }
    });

    // Step Axis Labels
    ctx.fillStyle = '#93A1B0';
    ctx.textAlign = 'left';
    ctx.fillText(`Step ${history[0].step}`, padLeft, height - 8);
    ctx.textAlign = 'right';
    ctx.fillText(`Step ${history[history.length - 1].step}`, width - padRight, height - 8);

  }, [history, activeTab, isCollapsed, smoothing, isLogScale, isRunning, canvasSize]);

  return (
    <div className={`na-workbench-bottom-dock ${isCollapsed ? 'is-collapsed' : isEmpty ? 'is-empty' : ''}`}>
      {/* Dock Header Tabs & Controls */}
      <div className="na-dock-header">
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <button
            type="button"
            className={`na-tab ${activeTab === 'chart' ? 'is-selected' : ''}`}
            onClick={() => setActiveTab('chart')}
            style={{
              padding: '4px 10px',
              fontFamily: 'var(--na-font-mono)',
              fontSize: 'var(--na-text-xs)',
              borderBottom: activeTab === 'chart' ? '2px solid var(--na-accent)' : 'none',
              color: activeTab === 'chart' ? 'var(--na-accent)' : 'var(--na-muted)'
            }}
          >
            Loss
          </button>
          <button
            type="button"
            className={`na-tab ${activeTab === 'samples' ? 'is-selected' : ''}`}
            onClick={() => setActiveTab('samples')}
            style={{
              padding: '4px 10px',
              fontFamily: 'var(--na-font-mono)',
              fontSize: 'var(--na-text-xs)',
              borderBottom: activeTab === 'samples' ? '2px solid var(--na-accent)' : 'none',
              color: activeTab === 'samples' ? 'var(--na-accent)' : 'var(--na-muted)'
            }}
          >
            Samples ({samples.length})
          </button>
          <button
            type="button"
            className={`na-tab ${activeTab === 'findings' ? 'is-selected' : ''}`}
            onClick={() => setActiveTab('findings')}
            style={{
              padding: '4px 10px',
              fontFamily: 'var(--na-font-mono)',
              fontSize: 'var(--na-text-xs)',
              borderBottom: activeTab === 'findings' ? '2px solid var(--na-accent)' : 'none',
              color: activeTab === 'findings' ? 'var(--na-accent)' : 'var(--na-muted)'
            }}
          >
            Findings ({findings.length})
          </button>
        </div>

        {/* Live Controls and Telemetry Readout */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
          {history.length > 0 && (() => {
            const last20 = history.filter((h) => h.trainLoss > 0).slice(-20);
            const meanLast20 = last20.reduce((acc, h) => acc + h.trainLoss, 0) / Math.max(1, last20.length);
            return (
              <div style={{ display: 'flex', gap: '10px', fontSize: 'var(--na-text-xs)', fontFamily: 'var(--na-font-mono)', alignItems: 'center' }}>
                <span>Step: <strong>{history[history.length - 1].step}</strong></span>
                <span>Train (last 20): <strong style={{ color: 'var(--na-accent)' }}>{meanLast20.toFixed(3)}</strong></span>
                <span>Val: <strong style={{ color: 'var(--na-accent-cool)' }}>{history[history.length - 1].valLoss > 0 ? history[history.length - 1].valLoss.toFixed(3) : '–'}</strong></span>
                <span>Grad: <strong style={{ color: '#ec4899' }}>{(history[history.length - 1].gradNorm ?? 0).toFixed(2)}</strong></span>
                <span>LR: <strong style={{ color: 'var(--na-accent)' }}>{history[history.length - 1].learningRate.toExponential(2)}</strong></span>
              </div>
            );
          })()}

          {activeTab === 'chart' && !isEmpty && (
            <>
              <Toggle
                label="Log Scale"
                checked={isLogScale}
                onChange={setIsLogScale}
              />

              <div style={{ display: 'flex', gap: '8px', fontSize: 'var(--na-text-xs)', fontFamily: 'var(--na-font-mono)' }}>
                <span style={{ color: 'var(--na-accent)' }}>● Train Loss</span>
                <span style={{ color: 'var(--na-accent-cool)' }}>● Val Loss</span>
              </div>
            </>
          )}

          <Button
            variant="ghost"
            size="sm"
            onClick={() => setIsCollapsed(!isCollapsed)}
            style={{ padding: '2px 8px', fontSize: 'var(--na-text-xs)' }}
          >
            {isCollapsed ? '▲ Expand' : '▼ Collapse'}
          </Button>
        </div>
      </div>

      {/* Dock Content Body */}
      {!isCollapsed && (
        <div className="na-dock-body">
          {activeTab === 'chart' ? (
            <canvas ref={canvasRef} style={{ width: '100%', height: '100%' }} />
          ) : activeTab === 'findings' ? (
            /* Findings Panel */
            <div style={{ padding: '12px', overflowY: 'auto', width: '100%', height: '100%', display: 'flex', flexDirection: 'column', gap: '10px' }}>
              {findings.length === 0 ? (
                <div style={{ color: 'var(--na-muted)', fontSize: 'var(--na-text-xs)', textAlign: 'center', marginTop: '20px' }}>
                  No training anomalies detected. diagnose() runs every 25 steps to evaluate health.
                </div>
              ) : (
                findings.map((f, idx) => {
                  const badgeVariant = f.severity === 'critical' ? 'danger' : f.severity === 'warn' ? 'warning' : 'accent';
                  const primaryFix = f.suggestedFixes && f.suggestedFixes.length > 0 ? f.suggestedFixes[0] : undefined;
                  return (
                    <div
                      key={f.id || idx}
                      style={{
                        backgroundColor: 'var(--na-surface)',
                        border: `1px solid ${f.severity === 'critical' ? '#ef4444' : f.severity === 'warn' ? '#f59e0b' : 'var(--na-line)'}`,
                        borderRadius: 'var(--na-radius-md)',
                        padding: '12px 14px',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '8px'
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                          <Badge variant={badgeVariant as any}>{f.severity.toUpperCase()}</Badge>
                          <span style={{ fontWeight: 600, fontSize: 'var(--na-text-sm)', color: 'var(--na-text)' }}>{f.title}</span>
                          {f.conceptId && (
                            <span style={{ fontSize: 'var(--na-text-xs)', color: 'var(--na-muted)', fontFamily: 'var(--na-font-mono)' }}>[{f.conceptId}]</span>
                          )}
                        </div>
                        {primaryFix && onApplyFix && (
                          <Button
                            variant="primary"
                            size="sm"
                            onClick={() => onApplyFix(primaryFix, f)}
                            style={{ padding: '4px 10px', fontSize: 'var(--na-text-xs)', backgroundColor: 'var(--na-accent)', color: '#000' }}
                          >
                            Apply Fix: {primaryFix.label || primaryFix.parameterChange?.parameter || 'Fix'}
                          </Button>
                        )}
                      </div>

                      <div style={{ fontSize: 'var(--na-text-xs)', color: 'var(--na-text-secondary)', lineHeight: 1.4 }}>
                        {f.plainExplanation}
                      </div>

                      {f.evidence && f.evidence.length > 0 && (
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', marginTop: '4px' }}>
                          {f.evidence.map((ev, eIdx) => (
                            <div
                              key={eIdx}
                              style={{
                                backgroundColor: 'var(--na-ink)',
                                padding: '4px 8px',
                                borderRadius: 'var(--na-radius-base)',
                                border: '1px solid var(--na-line)',
                                fontSize: 'var(--na-text-xs)',
                                fontFamily: 'var(--na-font-mono)',
                                display: 'flex',
                                gap: '6px'
                              }}
                            >
                              <span style={{ color: 'var(--na-muted)' }}>{ev.metric}:</span>
                              <span style={{ color: 'var(--na-accent)', fontWeight: 600 }}>{typeof ev.value === 'number' ? ev.value.toFixed(4) : ev.value}</span>
                              <span style={{ color: 'var(--na-muted)' }}>(threshold: {typeof ev.threshold === 'number' ? ev.threshold.toFixed(4) : ev.threshold})</span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          ) : (
            /* Checkpoint Sample Viewer */
            <div style={{ display: 'flex', width: '100%', height: '100%' }}>
              {/* Checkpoint Tabs on Left */}
              <div
                style={{
                  width: '160px',
                  borderRight: '1px solid var(--na-line)',
                  backgroundColor: 'var(--na-raised)',
                  overflowY: 'auto'
                }}
              >
                {samples.length === 0 ? (
                  <div style={{ padding: '12px', fontSize: 'var(--na-text-xs)', color: 'var(--na-muted)' }}>
                    No checkpoints recorded yet.
                  </div>
                ) : (
                  samples.map((s, idx) => (
                    <div
                      key={idx}
                      onClick={() => setSelectedSampleIndex(idx)}
                      style={{
                        padding: '8px 12px',
                        cursor: 'pointer',
                        fontSize: 'var(--na-text-xs)',
                        fontFamily: 'var(--na-font-mono)',
                        borderBottom: '1px solid var(--na-line)',
                        backgroundColor: selectedSampleIndex === idx ? 'var(--na-surface)' : 'transparent',
                        color: selectedSampleIndex === idx ? 'var(--na-accent)' : 'var(--na-text)'
                      }}
                    >
                      Step {s.checkpointStep} (PPL: {s.perplexity.toFixed(1)})
                    </div>
                  ))
                )}
              </div>

              {/* Sample Detail Card on Right */}
              <div style={{ flex: 1, padding: '12px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                {samples[selectedSampleIndex] ? (
                  <>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <Badge variant="accent">
                        Checkpoint @ Step {samples[selectedSampleIndex].checkpointStep}
                      </Badge>
                      <span style={{ fontSize: 'var(--na-text-xs)', color: 'var(--na-muted)' }}>
                        Perplexity: <strong style={{ color: 'var(--na-success)' }}>{samples[selectedSampleIndex].perplexity.toFixed(2)}</strong>
                      </span>
                    </div>

                    <div style={{ fontSize: 'var(--na-text-xs)', color: 'var(--na-muted)' }}>PROMPT</div>
                    <div
                      style={{
                        backgroundColor: 'var(--na-ink)',
                        padding: '8px 12px',
                        borderRadius: 'var(--na-radius-base)',
                        border: '1px solid var(--na-line)',
                        fontFamily: 'var(--na-font-mono)',
                        fontSize: 'var(--na-text-xs)'
                      }}
                    >
                      "{samples[selectedSampleIndex].prompt}"
                    </div>

                    <div style={{ fontSize: 'var(--na-text-xs)', color: 'var(--na-muted)', marginTop: '4px' }}>
                      MODEL GENERATION (AUTOREGRESSIVE SAMPLING)
                    </div>
                    <div
                      style={{
                        backgroundColor: 'var(--na-surface)',
                        padding: '10px 12px',
                        borderRadius: 'var(--na-radius-base)',
                        border: '1px solid var(--na-line-strong)',
                        fontFamily: 'var(--na-font-mono)',
                        fontSize: 'var(--na-text-sm)',
                        color: 'var(--na-text)',
                        lineHeight: 1.4
                      }}
                    >
                      {samples[selectedSampleIndex].output}
                    </div>
                  </>
                ) : (
                  <div style={{ color: 'var(--na-muted)', fontSize: 'var(--na-text-xs)' }}>
                    Start training to generate autoregressive text completions at intervals.
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
