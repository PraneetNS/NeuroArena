import React, { useState } from 'react';
import { RunSummary, VerdictRecord } from '../types.js';
import { Button } from '../../components/Button.js';
import { Badge } from '../../components/Badge.js';
import { getGapSymbol } from '../../components/badgeSymbols.js';

export interface RunManagerModalProps {
  isOpen: boolean;
  onClose: () => void;
  runs: RunSummary[];
  verdictHistory?: VerdictRecord[];
  onDeleteRun?: (runId: string) => Promise<void>;
  onResumeRun?: (runId: string) => void;
  onRunAutopsy?: (runId: string) => void;
}

export const RunManagerModal: React.FC<RunManagerModalProps> = ({
  isOpen,
  onClose,
  runs,
  verdictHistory = [],
  onDeleteRun,
  onResumeRun,
  onRunAutopsy
}) => {
  const [selectedRunIds, setSelectedRunIds] = useState<string[]>([]);

  if (!isOpen) return null;

  const toggleSelectRun = (runId: string) => {
    setSelectedRunIds((prev) => {
      if (prev.includes(runId)) {
        return prev.filter((id) => id !== runId);
      }
      if (prev.length >= 2) {
        return [prev[1], runId]; // Keep max 2 for comparison
      }
      return [...prev, runId];
    });
  };

  const runA = runs.find((r) => r.runId === selectedRunIds[0]);
  const runB = runs.find((r) => r.runId === selectedRunIds[1]);

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        backgroundColor: 'rgba(0, 0, 0, 0.75)',
        backdropFilter: 'blur(4px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 200,
        padding: '20px'
      }}
      onClick={onClose}
    >
      <div
        style={{
          width: '940px',
          maxWidth: '95vw',
          maxHeight: '90vh',
          backgroundColor: 'var(--na-surface)',
          border: '1px solid var(--na-line-strong)',
          borderRadius: 'var(--na-radius-lg)',
          boxShadow: 'var(--na-elevation-3)',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden'
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div
          style={{
            padding: '16px 20px',
            borderBottom: '1px solid var(--na-line)',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            backgroundColor: 'var(--na-raised)'
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <span style={{ fontSize: 'var(--na-text-md)' }}>📁</span>
            <div>
              <div style={{ fontWeight: 600, fontSize: 'var(--na-text-base)', color: 'var(--na-text)' }}>
                OPFS Run Manager & Side-by-Side Comparison
              </div>
              <div style={{ fontSize: 'var(--na-text-xs)', color: 'var(--na-muted)' }}>
                {runs.length} runs saved in Origin Private File System (`neuroarena_runs`)
              </div>
            </div>
          </div>
          <Button variant="ghost" size="sm" onClick={onClose}>
            ✕
          </Button>
        </div>

        {/* Content */}
        <div style={{ padding: '20px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '16px' }}>
          {/* List of Runs */}
          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
              <span style={{ fontSize: 'var(--na-text-xs)', color: 'var(--na-muted)', textTransform: 'uppercase' }}>
                Stored Checkpoints ({selectedRunIds.length}/2 selected for comparison)
              </span>
            </div>

            {runs.length === 0 ? (
              <div style={{ padding: '30px', textAlign: 'center', color: 'var(--na-muted)', backgroundColor: 'var(--na-ink)', borderRadius: 'var(--na-radius-md)' }}>
                No training runs found in OPFS. Complete a training run on the canvas to save checkpoints and metrics.
              </div>
            ) : (
              <div style={{ border: '1px solid var(--na-line)', borderRadius: 'var(--na-radius-md)', overflow: 'hidden' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 'var(--na-text-xs)', textAlign: 'left' }}>
                  <thead>
                    <tr style={{ backgroundColor: 'var(--na-raised)', borderBottom: '1px solid var(--na-line)', color: 'var(--na-muted)' }}>
                      <th style={{ padding: '8px 10px', width: '32px' }}>Compare</th>
                      <th style={{ padding: '8px 10px' }}>Run ID</th>
                      <th style={{ padding: '8px 10px' }}>Preset</th>
                      <th style={{ padding: '8px 10px' }}>Fingerprint</th>
                      <th style={{ padding: '8px 10px' }}>Steps</th>
                      <th style={{ padding: '8px 10px' }}>Train / Val Loss</th>
                      <th style={{ padding: '8px 10px' }}>Sealed Verdict</th>
                      <th style={{ padding: '8px 10px', textAlign: 'right' }}>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {runs.map((r, idx) => {
                      const isSelected = selectedRunIds.includes(r.runId);
                      return (
                        <tr
                          key={r.runId || idx}
                          style={{
                            borderBottom: '1px solid var(--na-line)',
                            backgroundColor: isSelected ? 'rgba(167, 139, 250, 0.12)' : idx % 2 === 0 ? 'transparent' : 'var(--na-raised)'
                          }}
                        >
                          <td style={{ padding: '8px 10px', textAlign: 'center' }}>
                            <input
                              type="checkbox"
                              checked={isSelected}
                              onChange={() => toggleSelectRun(r.runId)}
                              style={{ cursor: 'pointer' }}
                            />
                          </td>
                          <td style={{ padding: '8px 10px', fontFamily: 'var(--na-font-mono)', fontWeight: 600, color: 'var(--na-accent)' }}>
                            {r.runId.length > 24 ? `${r.runId.slice(0, 24)}...` : r.runId}
                          </td>
                          <td style={{ padding: '8px 10px' }}>
                            <Badge variant="neutral">{r.preset || 'S'}</Badge>
                          </td>
                          <td style={{ padding: '8px 10px', fontFamily: 'var(--na-font-mono)', fontSize: 'var(--na-text-xs)', color: 'var(--na-accent-cool)' }}>
                            {r.datasetFingerprint ? r.datasetFingerprint.slice(0, 10) : 'none'}
                          </td>
                          <td style={{ padding: '8px 10px', fontFamily: 'var(--na-font-mono)' }}>
                            {r.step} steps
                          </td>
                          <td style={{ padding: '8px 10px', fontFamily: 'var(--na-font-mono)' }}>
                            <span style={{ color: 'var(--na-accent)' }}>{r.finalTrainLoss?.toFixed(2) ?? '--'}</span>
                            {' / '}
                            <span style={{ color: 'var(--na-accent-cool)' }}>{r.finalValLoss?.toFixed(2) ?? '--'}</span>
                          </td>
                          <td style={{ padding: '8px 10px', fontFamily: 'var(--na-font-mono)', fontSize: 'var(--na-text-xs)' }}>
                            {r.verdict ? (
                              <span>
                                <strong style={{ color: 'var(--na-accent)' }}>{r.verdict.testLoss.toFixed(3)}</strong>
                                {' '}
                                <span style={{ color: r.verdict.gap > 0.15 ? 'var(--na-danger)' : 'var(--na-muted)' }}>
                                  (<span aria-hidden="true">{getGapSymbol(r.verdict.gap)}</span> {r.verdict.gap >= 0 ? '+' : ''}{r.verdict.gap.toFixed(3)})
                                </span>
                              </span>
                            ) : (
                              <span style={{ color: 'var(--na-muted)' }}>—</span>
                            )}
                          </td>
                          <td style={{ padding: '8px 10px', textAlign: 'right', display: 'flex', gap: '6px', justifyContent: 'flex-end' }}>
                            {onRunAutopsy && (
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={() => onRunAutopsy(r.runId)}
                                style={{ padding: '2px 8px', fontSize: 'var(--na-text-xs)' }}
                              >
                                🔬 Autopsy
                              </Button>
                            )}
                            {onResumeRun && (
                              <Button
                                variant="secondary"
                                size="sm"
                                onClick={() => onResumeRun(r.runId)}
                                style={{ padding: '2px 8px', fontSize: 'var(--na-text-xs)' }}
                              >
                                Resume
                              </Button>
                            )}
                            {onDeleteRun && (
                              <Button
                                variant="danger"
                                size="sm"
                                onClick={() => onDeleteRun(r.runId)}
                                style={{ padding: '2px 8px', fontSize: 'var(--na-text-xs)' }}
                              >
                                🗑️
                              </Button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Verdict History Ledger */}
          {verdictHistory.length > 0 && (
            <div style={{ backgroundColor: 'var(--na-raised)', border: '1px solid var(--na-line)', borderRadius: 'var(--na-radius-md)', padding: '14px' }}>
              <div style={{ fontSize: 'var(--na-text-xs)', color: 'var(--na-muted)', marginBottom: '8px', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                ⚖ Sealed Verdict History ({verdictHistory.length} recorded)
              </div>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 'var(--na-text-xs)', fontFamily: 'var(--na-font-mono)' }}>
                <thead>
                  <tr style={{ borderBottom: '1px solid var(--na-line)', color: 'var(--na-muted)', textAlign: 'left' }}>
                    <th style={{ padding: '6px 8px' }}>Run</th>
                    <th style={{ padding: '6px 8px' }}>Tier</th>
                    <th style={{ padding: '6px 8px' }}>Best Step</th>
                    <th style={{ padding: '6px 8px' }}>Val Loss</th>
                    <th style={{ padding: '6px 8px' }}>Sealed Test</th>
                    <th style={{ padding: '6px 8px' }}>Gap (Test − Val)</th>
                  </tr>
                </thead>
                <tbody>
                  {verdictHistory.map((v, i) => (
                    <tr key={`${v.runId}-${i}`} style={{ borderBottom: '1px solid var(--na-line)' }}>
                      <td style={{ padding: '6px 8px', color: 'var(--na-accent)' }}>{v.runId.slice(0, 20)}</td>
                      <td style={{ padding: '6px 8px' }}>T{v.tier}</td>
                      <td style={{ padding: '6px 8px' }}>{v.step}</td>
                      <td style={{ padding: '6px 8px', color: 'var(--na-accent-cool)' }}>{v.valLoss.toFixed(4)}</td>
                      <td style={{ padding: '6px 8px', color: 'var(--na-accent)', fontWeight: 700 }}>{v.testLoss.toFixed(4)}</td>
                      <td style={{ padding: '6px 8px', color: v.gap > 0.15 ? 'var(--na-danger)' : 'var(--na-success)', fontWeight: 600 }}>
                        <span aria-hidden="true">{getGapSymbol(v.gap)}</span> {v.gap >= 0 ? '+' : ''}{v.gap.toFixed(4)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* Side-by-Side Comparison Area */}
          {selectedRunIds.length === 2 && runA && runB && (
            <div style={{ backgroundColor: 'var(--na-raised)', border: '1px solid var(--na-line)', borderRadius: 'var(--na-radius-md)', padding: '16px' }}>
              <div style={{ fontSize: 'var(--na-text-xs)', color: 'var(--na-muted)', marginBottom: '12px', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                Side-by-Side Run Comparison
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px' }}>
                {/* Run A Card */}
                <div style={{ backgroundColor: 'var(--na-ink)', border: '1px solid #A78BFA', borderRadius: 'var(--na-radius-md)', padding: '12px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <Badge variant="accent-cool">Run A</Badge>
                    <span style={{ fontFamily: 'var(--na-font-mono)', fontSize: 'var(--na-text-xs)', color: 'var(--na-accent)' }}>{runA.runId.slice(0, 16)}</span>
                  </div>
                  <div style={{ fontSize: 'var(--na-text-xs)', display: 'flex', justifyContent: 'space-between' }}>
                    <span style={{ color: 'var(--na-muted)' }}>Architecture:</span>
                    <span>Preset {runA.preset}</span>
                  </div>
                  <div style={{ fontSize: 'var(--na-text-xs)', display: 'flex', justifyContent: 'space-between' }}>
                    <span style={{ color: 'var(--na-muted)' }}>Final Val Loss:</span>
                    <span style={{ fontFamily: 'var(--na-font-mono)', color: 'var(--na-accent-cool)', fontWeight: 600 }}>{runA.finalValLoss?.toFixed(3) ?? '--'}</span>
                  </div>
                  <div style={{ fontSize: 'var(--na-text-xs)', display: 'flex', justifyContent: 'space-between' }}>
                    <span style={{ color: 'var(--na-muted)' }}>Perplexity:</span>
                    <span style={{ fontFamily: 'var(--na-font-mono)', color: 'var(--na-success)', fontWeight: 600 }}>{runA.finalPerplexity?.toFixed(2) ?? '--'}</span>
                  </div>
                  <div style={{ fontSize: 'var(--na-text-xs)', display: 'flex', justifyContent: 'space-between' }}>
                    <span style={{ color: 'var(--na-muted)' }}>Dataset Fingerprint:</span>
                    <span style={{ fontFamily: 'var(--na-font-mono)', fontSize: 'var(--na-text-xs)' }}>{runA.datasetFingerprint?.slice(0, 12)}</span>
                  </div>
                </div>

                {/* Run B Card */}
                <div style={{ backgroundColor: 'var(--na-ink)', border: '1px solid #22D3EE', borderRadius: 'var(--na-radius-md)', padding: '12px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <Badge variant="accent">Run B</Badge>
                    <span style={{ fontFamily: 'var(--na-font-mono)', fontSize: 'var(--na-text-xs)', color: 'var(--na-accent)' }}>{runB.runId.slice(0, 16)}</span>
                  </div>
                  <div style={{ fontSize: 'var(--na-text-xs)', display: 'flex', justifyContent: 'space-between' }}>
                    <span style={{ color: 'var(--na-muted)' }}>Architecture:</span>
                    <span>Preset {runB.preset}</span>
                  </div>
                  <div style={{ fontSize: 'var(--na-text-xs)', display: 'flex', justifyContent: 'space-between' }}>
                    <span style={{ color: 'var(--na-muted)' }}>Final Val Loss:</span>
                    <span style={{ fontFamily: 'var(--na-font-mono)', color: 'var(--na-accent-cool)', fontWeight: 600 }}>{runB.finalValLoss?.toFixed(3) ?? '--'}</span>
                  </div>
                  <div style={{ fontSize: 'var(--na-text-xs)', display: 'flex', justifyContent: 'space-between' }}>
                    <span style={{ color: 'var(--na-muted)' }}>Perplexity:</span>
                    <span style={{ fontFamily: 'var(--na-font-mono)', color: 'var(--na-success)', fontWeight: 600 }}>{runB.finalPerplexity?.toFixed(2) ?? '--'}</span>
                  </div>
                  <div style={{ fontSize: 'var(--na-text-xs)', display: 'flex', justifyContent: 'space-between' }}>
                    <span style={{ color: 'var(--na-muted)' }}>Dataset Fingerprint:</span>
                    <span style={{ fontFamily: 'var(--na-font-mono)', fontSize: 'var(--na-text-xs)' }}>{runB.datasetFingerprint?.slice(0, 12)}</span>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div style={{ padding: '12px 20px', borderTop: '1px solid var(--na-line)', display: 'flex', justifyContent: 'flex-end', backgroundColor: 'var(--na-raised)' }}>
          <Button variant="secondary" onClick={onClose}>
            Close
          </Button>
        </div>
      </div>
    </div>
  );
};
