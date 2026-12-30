/**
 * In-Game Benchmark Modal & Feature Cost Dashboard.
 * 
 * Provides:
 * - Scripted camera path through the five photo spots (20s each at fixed times of day)
 * - 60s player walking path
 * - Current tier or all three tiers in sequence
 * - Comprehensive telemetry (Adapter, powerPreference, UA, webdriver, headless check, DPR, VSync lock)
 * - Invalidation notification for headless/software/hidden runs
 * - 5 Photo Spots metrics table (Draw calls, Triangles, Avg FPS, 1% Low, p50, p95)
 * - Feature Cost Table (Delta ms and share of frame per feature)
 * - B1 triangle and draw call evolution comparison
 * - "Copy JSON" and "Download JSON" buttons
 */

import React, { useState } from 'react';
import {
  BenchmarkHarness,
  BenchmarkSuiteResult,
  BenchmarkRunReport,
  QualityTier
} from '@na/engine';
import { Button } from '../components/Button.js';
import { Badge } from '../components/Badge.js';

export interface BenchmarkModalProps {
  isOpen: boolean;
  onClose: () => void;
  harness: BenchmarkHarness | null;
  currentTier: QualityTier;
}

export const BenchmarkModal: React.FC<BenchmarkModalProps> = ({
  isOpen,
  onClose,
  harness,
  currentTier
}) => {
  const [selectedMode, setSelectedMode] = useState<'current' | 'all'>('current');
  const [quickMode, setQuickMode] = useState<boolean>(false);
  const [isRunning, setIsRunning] = useState<boolean>(false);
  const [progress, setProgress] = useState<number>(0);
  const [statusMessage, setStatusMessage] = useState<string>('Ready to benchmark');
  const [suiteResult, setSuiteResult] = useState<BenchmarkSuiteResult | null>(null);
  const [activeTabTier, setActiveTabTier] = useState<QualityTier>(currentTier);
  const [copyFeedback, setCopyFeedback] = useState<string>('');

  if (!isOpen) return null;

  const handleStartBenchmark = async () => {
    if (!harness || isRunning) return;

    setIsRunning(true);
    setProgress(0);
    setStatusMessage('Initializing benchmark harness...');
    setCopyFeedback('');

    const targetTier = selectedMode === 'all' ? 'all' : currentTier;
    // Standard durations: 20s per spot + 60s walk = 160s per tier
    // Quick test mode for rapid validation: 3s per spot + 5s walk
    const spotDuration = quickMode ? 3 : 20;
    const walkDuration = quickMode ? 5 : 60;

    try {
      const result = await harness.runBenchmark(
        targetTier,
        spotDuration,
        walkDuration,
        (p, status) => {
          setProgress(p);
          setStatusMessage(status);
        }
      );
      setSuiteResult(result);
      if (result.reports[currentTier]) {
        setActiveTabTier(currentTier);
      } else if (result.activeTiersTested.length > 0) {
        setActiveTabTier(result.activeTiersTested[0]);
      }
      setStatusMessage('Benchmark completed successfully');
    } catch (err) {
      console.error('Benchmark execution error:', err);
      setStatusMessage(`Benchmark failed: ${String(err)}`);
    } finally {
      setIsRunning(false);
    }
  };

  const handleAbort = () => {
    if (harness) {
      harness.abort();
      setIsRunning(false);
      setStatusMessage('Benchmark aborted by user');
    }
  };

  const activeReport: BenchmarkRunReport | null = suiteResult
    ? suiteResult.reports[activeTabTier]
    : null;

  const handleCopyJson = () => {
    if (!suiteResult) return;
    const jsonStr = JSON.stringify(suiteResult, null, 2);
    if (navigator?.clipboard?.writeText) {
      navigator.clipboard.writeText(jsonStr).then(() => {
        setCopyFeedback('JSON copied to clipboard!');
        setTimeout(() => setCopyFeedback(''), 3000);
      });
    }
  };

  const handleDownloadJson = () => {
    if (!suiteResult) return;
    const jsonStr = JSON.stringify(suiteResult, null, 2);
    const blob = new Blob([jsonStr], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `neuroarena-benchmark-${new Date().toISOString().replace(/[:.]/g, '-')}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    setCopyFeedback('Downloaded JSON report');
    setTimeout(() => setCopyFeedback(''), 3000);
  };

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        backgroundColor: 'var(--na-overlay)',
        backdropFilter: 'blur(16px)',
        zIndex: 250,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 'var(--na-space-5)',
        fontFamily: 'var(--na-font-ui)',
        color: 'var(--na-text)'
      }}
    >
      <div
        style={{
          width: '100%',
          maxWidth: '1080px',
          maxHeight: '92vh',
          backgroundColor: 'var(--na-ink)',
          border: '1px solid var(--na-line)',
          borderRadius: 'var(--na-radius-md)',
          display: 'flex',
          flexDirection: 'column',
          boxShadow: 'var(--na-elevation-3)',
          overflow: 'hidden'
        }}
      >
        {/* Header */}
        <div
          style={{
            padding: 'var(--na-space-4) var(--na-space-5)',
            borderBottom: '1px solid var(--na-line)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            background: 'var(--na-surface)'
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--na-space-3)' }}>
            <span
              style={{
                width: '10px',
                height: '10px',
                borderRadius: 'var(--na-radius-circle)',
                backgroundColor: isRunning ? 'var(--na-accent)' : 'var(--na-accent-cool)',
                boxShadow: `0 0 10px ${isRunning ? 'var(--na-accent)' : 'var(--na-accent-cool)'}`
              }}
            />
            <div>
              <div
                style={{
                  fontSize: 'var(--na-text-base)',
                  fontWeight: 700,
                  letterSpacing: '0.04em',
                  color: 'var(--na-text)'
                }}
              >
                OPEN-WORLD BENCHMARK & FEATURE COST PROFILER
              </div>
              <div
                style={{
                  fontSize: 'var(--na-text-xs)',
                  color: 'var(--na-muted)',
                  fontFamily: 'var(--na-font-mono)'
                }}
              >
                Route: /#/bench-world • Standard 160s Path (5 Photo Spots + Walking Tour)
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--na-space-2)' }}>
            {copyFeedback && (
              <span
                style={{
                  fontSize: 'var(--na-text-xs)',
                  color: 'var(--na-accent-cool)',
                  fontFamily: 'var(--na-font-mono)'
                }}
              >
                {copyFeedback}
              </span>
            )}
            <button
              onClick={onClose}
              style={{
                background: 'transparent',
                border: '1px solid var(--na-line)',
                borderRadius: 'var(--na-radius-sm)',
                color: 'var(--na-muted)',
                padding: 'var(--na-space-1) var(--na-space-3)',
                cursor: 'pointer',
                fontSize: 'var(--na-text-sm)'
              }}
            >
              ✕ Close
            </button>
          </div>
        </div>

        {/* Scrollable Body */}
        <div
          style={{
            flex: 1,
            overflowY: 'auto',
            padding: 'var(--na-space-4) var(--na-space-5)',
            display: 'flex',
            flexDirection: 'column',
            gap: 'var(--na-space-4)'
          }}
        >
          {/* Controls Bar */}
          <div
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 'var(--na-space-3)',
              backgroundColor: 'var(--na-surface)',
              padding: 'var(--na-space-3) var(--na-space-4)',
              borderRadius: 'var(--na-radius-sm)',
              border: '1px solid var(--na-line)'
            }}
          >
            {/* Mode Selector */}
            <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--na-space-2)' }}>
              <span style={{ fontSize: 'var(--na-text-xs)', color: 'var(--na-muted)', fontWeight: 600 }}>
                MODE:
              </span>
              <button
                disabled={isRunning}
                onClick={() => setSelectedMode('current')}
                style={{
                  padding: 'var(--na-space-1) var(--na-space-3)',
                  fontSize: 'var(--na-text-xs)',
                  borderRadius: 'var(--na-radius-sm)',
                  border: '1px solid',
                  borderColor: selectedMode === 'current' ? 'var(--na-accent)' : 'var(--na-line)',
                  backgroundColor:
                    selectedMode === 'current' ? 'var(--na-accent-muted)' : 'transparent',
                  color: selectedMode === 'current' ? 'var(--na-accent)' : 'var(--na-muted)',
                  cursor: isRunning ? 'not-allowed' : 'pointer'
                }}
              >
                Current Tier ({currentTier.toUpperCase()})
              </button>
              <button
                disabled={isRunning}
                onClick={() => setSelectedMode('all')}
                style={{
                  padding: 'var(--na-space-1) var(--na-space-3)',
                  fontSize: 'var(--na-text-xs)',
                  borderRadius: 'var(--na-radius-sm)',
                  border: '1px solid',
                  borderColor: selectedMode === 'all' ? 'var(--na-accent)' : 'var(--na-line)',
                  backgroundColor:
                    selectedMode === 'all' ? 'var(--na-accent-muted)' : 'transparent',
                  color: selectedMode === 'all' ? 'var(--na-accent)' : 'var(--na-muted)',
                  cursor: isRunning ? 'not-allowed' : 'pointer'
                }}
              >
                All 3 Tiers (High → Med → Low)
              </button>

              <label
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.35rem',
                  marginLeft: '0.5rem',
                  fontSize: 'var(--na-text-xs)',
                  color: 'var(--na-muted)',
                  cursor: 'pointer'
                }}
              >
                <input
                  type="checkbox"
                  checked={quickMode}
                  disabled={isRunning}
                  onChange={(e) => setQuickMode(e.target.checked)}
                />
                Fast Verification (3s/spot, 5s walk)
              </label>
            </div>

            {/* Run / Abort Actions */}
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              {!isRunning ? (
                <Button variant="primary" size="sm" onClick={handleStartBenchmark}>
                  ▶ Start Benchmark
                </Button>
              ) : (
                <Button variant="danger" size="sm" onClick={handleAbort}>
                  ⏹ Abort Run
                </Button>
              )}

              {suiteResult && (
                <>
                  <Button variant="secondary" size="sm" onClick={handleCopyJson}>
                    📋 Copy JSON
                  </Button>
                  <Button variant="secondary" size="sm" onClick={handleDownloadJson}>
                    💾 Download JSON
                  </Button>
                </>
              )}
            </div>
          </div>

          {/* Live Progress Bar */}
          {isRunning && (
            <div
              style={{
                backgroundColor: 'var(--na-surface)',
                padding: '0.85rem 1rem',
                borderRadius: 'var(--na-radius-md)',
                border: '1px solid #232B36',
                display: 'flex',
                flexDirection: 'column',
                gap: '0.45rem'
              }}
            >
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  fontSize: 'var(--na-text-xs)',
                  fontFamily: 'var(--na-font-mono)'
                }}
              >
                <span style={{ color: 'var(--na-accent)', fontWeight: 600 }}>{statusMessage}</span>
                <span style={{ color: 'var(--na-text)' }}>{Math.round(progress * 100)}%</span>
              </div>
              <div
                style={{
                  width: '100%',
                  height: '6px',
                  backgroundColor: 'var(--na-line)',
                  borderRadius: 'var(--na-radius-sm)',
                  overflow: 'hidden'
                }}
              >
                <div
                  style={{
                    width: `${Math.round(progress * 100)}%`,
                    height: '100%',
                    backgroundColor: 'var(--na-accent)',
                    transition: 'width 0.2s ease'
                  }}
                />
              </div>
            </div>
          )}

          {/* Results View */}
          {activeReport && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
              {/* Tier Selection Tabs if Multiple Tiers Tested */}
              {suiteResult && suiteResult.activeTiersTested.length > 1 && (
                <div style={{ display: 'flex', gap: '0.4rem', borderBottom: '1px solid #232B36', paddingBottom: '0.5rem' }}>
                  {suiteResult.activeTiersTested.map((tier) => (
                    <button
                      key={tier}
                      onClick={() => setActiveTabTier(tier)}
                      style={{
                        padding: '0.4rem 0.9rem',
                        fontSize: 'var(--na-text-xs)',
                        fontWeight: 600,
                        borderRadius: 'var(--na-radius-base)',
                        border: 'none',
                        cursor: 'pointer',
                        backgroundColor: activeTabTier === tier ? '#22D3EE' : '#1E293B',
                        color: activeTabTier === tier ? '#0E1217' : '#94A3B8'
                      }}
                    >
                      {tier.toUpperCase()} TIER
                    </button>
                  ))}
                </div>
              )}

              {/* Invalidation Banner */}
              <div
                style={{
                  padding: '0.75rem 1rem',
                  borderRadius: 'var(--na-radius-md)',
                  border: '1px solid',
                  borderColor: activeReport.isValid ? 'rgba(167, 139, 250, 0.4)' : 'rgba(239, 68, 68, 0.4)',
                  backgroundColor: activeReport.isValid ? 'rgba(167, 139, 250, 0.08)' : 'rgba(239, 68, 68, 0.08)',
                  display: 'flex',
                  alignItems: 'flex-start',
                  justifyContent: 'space-between',
                  gap: '1rem'
                }}
              >
                <div>
                  <div
                    style={{
                      fontSize: 'var(--na-text-sm)',
                      fontWeight: 700,
                      color: activeReport.isValid ? '#A78BFA' : '#EF4444',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '0.4rem'
                    }}
                  >
                    <span>{activeReport.isValid ? '● VALID RUN' : '▲ INVALID RUN FOR PERFORMANCE CLAIMS'}</span>
                    <Badge variant={activeReport.isValid ? 'success' : 'danger'}>
                      {activeReport.isValid ? 'CERTIFIED' : 'INVALIDATED'}
                    </Badge>
                  </div>
                  {!activeReport.isValid && (
                    <div style={{ fontSize: 'var(--na-text-xs)', color: 'var(--na-danger)', marginTop: '0.35rem', lineHeight: 1.4 }}>
                      {activeReport.invalidationReasons.map((r, idx) => (
                        <div key={idx}>• {r}</div>
                      ))}
                      <div style={{ marginTop: '0.2rem', color: 'var(--na-text-secondary)', fontStyle: 'italic' }}>
                        Performance numbers are uncertified for headless / software / background runs. Deliver report with draw calls & geometry budgets.
                      </div>
                    </div>
                  )}
                </div>

                <div style={{ textAlign: 'right', fontFamily: 'var(--na-font-mono)', fontSize: 'var(--na-text-xs)', color: 'var(--na-muted)' }}>
                  <div>VSYNC LOCKED: <strong style={{ color: activeReport.vsyncLocked ? '#A78BFA' : '#F59E0B' }}>{activeReport.vsyncLocked ? 'YES' : 'NO'}</strong></div>
                  <div>DPR: {activeReport.devicePixelRatio}x ({activeReport.canvasWidth}x{activeReport.canvasHeight})</div>
                </div>
              </div>

              {/* Telemetry Summary Cards */}
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))',
                  gap: '0.75rem'
                }}
              >
                <div style={{ backgroundColor: 'var(--na-surface)', padding: '0.75rem', borderRadius: 'var(--na-radius-md)', border: '1px solid #232B36' }}>
                  <div style={{ fontSize: 'var(--na-text-xs)', color: 'var(--na-muted)', textTransform: 'uppercase' }}>Average FPS</div>
                  <div style={{ fontSize: 'var(--na-text-xl)', fontWeight: 700, color: activeReport.isValid ? '#A78BFA' : '#64748B' }}>
                    {activeReport.isValid ? `${activeReport.avgFps} FPS` : 'N/A (Headless)'}
                  </div>
                  <div style={{ fontSize: 'var(--na-text-xs)', color: 'var(--na-muted)' }}>1% Low: {activeReport.isValid ? `${activeReport.onePercentLowFps} FPS` : '--'}</div>
                </div>

                <div style={{ backgroundColor: 'var(--na-surface)', padding: '0.75rem', borderRadius: 'var(--na-radius-md)', border: '1px solid #232B36' }}>
                  <div style={{ fontSize: 'var(--na-text-xs)', color: 'var(--na-muted)', textTransform: 'uppercase' }}>Frame Time Percentiles</div>
                  <div style={{ fontSize: 'var(--na-text-sm)', fontFamily: 'var(--na-font-mono)', color: 'var(--na-text)', marginTop: '0.2rem' }}>
                    p50: <strong>{activeReport.isValid ? `${activeReport.p50Ms}ms` : '--'}</strong>
                  </div>
                  <div style={{ fontSize: 'var(--na-text-xs)', fontFamily: 'var(--na-font-mono)', color: 'var(--na-muted)' }}>
                    p95: {activeReport.isValid ? `${activeReport.p95Ms}ms` : '--'} • p99: {activeReport.isValid ? `${activeReport.p99Ms}ms` : '--'}
                  </div>
                </div>

                <div style={{ backgroundColor: 'var(--na-surface)', padding: '0.75rem', borderRadius: 'var(--na-radius-md)', border: '1px solid #232B36' }}>
                  <div style={{ fontSize: 'var(--na-text-xs)', color: 'var(--na-muted)', textTransform: 'uppercase' }}>Peak Draw Calls</div>
                  <div style={{ fontSize: 'var(--na-text-xl)', fontWeight: 700, color: 'var(--na-accent)' }}>
                    {activeReport.drawCallsPeak}
                  </div>
                  <div style={{ fontSize: 'var(--na-text-xs)', color: 'var(--na-muted)' }}>
                    Budget: {activeReport.tier === 'low' ? '120' : activeReport.tier === 'medium' ? '250' : '500'}
                  </div>
                </div>

                <div style={{ backgroundColor: 'var(--na-surface)', padding: '0.75rem', borderRadius: 'var(--na-radius-md)', border: '1px solid #232B36' }}>
                  <div style={{ fontSize: 'var(--na-text-xs)', color: 'var(--na-muted)', textTransform: 'uppercase' }}>Peak Triangles</div>
                  <div style={{ fontSize: 'var(--na-text-xl)', fontWeight: 700, color: 'var(--na-accent)' }}>
                    {Math.round(activeReport.trianglesPeak / 1000)}k
                  </div>
                  <div style={{ fontSize: 'var(--na-text-xs)', color: 'var(--na-muted)' }}>
                    Budget: {activeReport.tier === 'low' ? '150k' : activeReport.tier === 'medium' ? '400k' : '900k'}
                  </div>
                </div>

                <div style={{ backgroundColor: 'var(--na-surface)', padding: '0.75rem', borderRadius: 'var(--na-radius-md)', border: '1px solid #232B36' }}>
                  <div style={{ fontSize: 'var(--na-text-xs)', color: 'var(--na-muted)', textTransform: 'uppercase' }}>GPU Memory (Estimate)</div>
                  <div style={{ fontSize: 'var(--na-text-xl)', fontWeight: 700, color: 'var(--na-accent)' }}>
                    {activeReport.gpuMemoryMB} MB
                  </div>
                  <div style={{ fontSize: 'var(--na-text-xs)', color: 'var(--na-muted)' }}>Explicitly marked "estimate"</div>
                </div>
              </div>

              {/* Hardware Device Telemetry */}
              <div
                style={{
                  backgroundColor: 'var(--na-surface)',
                  padding: '0.85rem 1rem',
                  borderRadius: 'var(--na-radius-md)',
                  border: '1px solid #232B36',
                  fontSize: 'var(--na-text-xs)',
                  fontFamily: 'var(--na-font-mono)',
                  color: 'var(--na-muted)',
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))',
                  gap: '0.5rem'
                }}
              >
                <div>GPU DEVICE: <span style={{ color: 'var(--na-text)' }}>{activeReport.adapterInfo.vendor} {activeReport.adapterInfo.device} ({activeReport.adapterInfo.backend})</span></div>
                <div>POWER PREFERENCE: <span style={{ color: 'var(--na-accent)' }}>{activeReport.powerPreference}</span></div>
                <div>USER AGENT: <span style={{ color: 'var(--na-text-secondary)' }}>{activeReport.userAgent.slice(0, 48)}...</span></div>
                <div>HEADLESS UA: <span style={{ color: activeReport.isHeadless ? '#EF4444' : '#A78BFA' }}>{String(activeReport.isHeadless)}</span> | WEBDRIVER: <span style={{ color: activeReport.webdriver ? '#EF4444' : '#A78BFA' }}>{String(activeReport.webdriver)}</span></div>
              </div>

              {/* Five Photo Spots Metrics Table */}
              <div
                style={{
                  backgroundColor: 'var(--na-surface)',
                  borderRadius: 'var(--na-radius-md)',
                  border: '1px solid #232B36',
                  overflow: 'hidden'
                }}
              >
                <div
                  style={{
                    padding: '0.65rem 1rem',
                    backgroundColor: '#18202C',
                    fontSize: 'var(--na-text-xs)',
                    fontWeight: 700,
                    letterSpacing: '0.04em',
                    color: 'var(--na-accent)',
                    textTransform: 'uppercase'
                  }}
                >
                  Five Photo Spots Telemetry
                </div>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 'var(--na-text-xs)', textAlign: 'left' }}>
                  <thead>
                    <tr style={{ borderBottom: '1px solid #232B36', color: 'var(--na-muted)' }}>
                      <th style={{ padding: '0.5rem 1rem' }}>PHOTO SPOT</th>
                      <th style={{ padding: '0.5rem 0.5rem' }}>TIME</th>
                      <th style={{ padding: '0.5rem 0.5rem' }}>DRAW CALLS</th>
                      <th style={{ padding: '0.5rem 0.5rem' }}>TRIANGLES</th>
                      <th style={{ padding: '0.5rem 0.5rem' }}>AVG FPS</th>
                      <th style={{ padding: '0.5rem 0.5rem' }}>1% LOW</th>
                      <th style={{ padding: '0.5rem 1rem' }}>p95 (MS)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {activeReport.photoSpotMetrics.map((spot) => (
                      <tr key={spot.spotId} style={{ borderBottom: '1px solid #1A222F', color: 'var(--na-text-secondary)' }}>
                        <td style={{ padding: '0.5rem 1rem', fontWeight: 600, color: 'var(--na-text)' }}>{spot.spotName}</td>
                        <td style={{ padding: '0.5rem 0.5rem', fontFamily: 'var(--na-font-mono)' }}>{spot.timeHours.toFixed(2)}h</td>
                        <td style={{ padding: '0.5rem 0.5rem', fontFamily: 'var(--na-font-mono)', color: 'var(--na-accent)' }}>{spot.drawCalls}</td>
                        <td style={{ padding: '0.5rem 0.5rem', fontFamily: 'var(--na-font-mono)' }}>{Math.round(spot.triangles / 1000)}k</td>
                        <td style={{ padding: '0.5rem 0.5rem', fontFamily: 'var(--na-font-mono)', color: activeReport.isValid ? '#A78BFA' : '#64748B' }}>
                          {activeReport.isValid ? `${spot.avgFps} FPS` : 'N/A (Headless)'}
                        </td>
                        <td style={{ padding: '0.5rem 0.5rem', fontFamily: 'var(--na-font-mono)' }}>
                          {activeReport.isValid ? `${spot.onePercentLowFps} FPS` : '--'}
                        </td>
                        <td style={{ padding: '0.5rem 1rem', fontFamily: 'var(--na-font-mono)' }}>
                          {activeReport.isValid ? `${spot.p95Ms}ms` : '--'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Feature Cost Table */}
              <div
                style={{
                  backgroundColor: 'var(--na-surface)',
                  borderRadius: 'var(--na-radius-md)',
                  border: '1px solid #232B36',
                  overflow: 'hidden'
                }}
              >
                <div
                  style={{
                    padding: '0.65rem 1rem',
                    backgroundColor: '#18202C',
                    fontSize: 'var(--na-text-xs)',
                    fontWeight: 700,
                    letterSpacing: '0.04em',
                    color: 'var(--na-accent-cool)',
                    textTransform: 'uppercase'
                  }}
                >
                  Feature Cost Differential Table (A/B Profiling)
                </div>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 'var(--na-text-xs)', textAlign: 'left' }}>
                  <thead>
                    <tr style={{ borderBottom: '1px solid #232B36', color: 'var(--na-muted)' }}>
                      <th style={{ padding: '0.5rem 1rem' }}>FEATURE</th>
                      <th style={{ padding: '0.5rem 0.5rem' }}>BASELINE (MS)</th>
                      <th style={{ padding: '0.5rem 0.5rem' }}>TOGGLED (MS)</th>
                      <th style={{ padding: '0.5rem 0.5rem' }}>DIFF (MS)</th>
                      <th style={{ padding: '0.5rem 1rem' }}>SHARE OF FRAME (%)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {activeReport.featureCostMetrics.map((feat) => (
                      <tr key={feat.feature} style={{ borderBottom: '1px solid #1A222F', color: 'var(--na-text-secondary)' }}>
                        <td style={{ padding: '0.5rem 1rem', fontWeight: 600, color: 'var(--na-text)' }}>{feat.feature}</td>
                        <td style={{ padding: '0.5rem 0.5rem', fontFamily: 'var(--na-font-mono)' }}>{feat.baselineMs.toFixed(2)}</td>
                        <td style={{ padding: '0.5rem 0.5rem', fontFamily: 'var(--na-font-mono)' }}>{feat.toggledMs.toFixed(2)}</td>
                        <td style={{ padding: '0.5rem 0.5rem', fontFamily: 'var(--na-font-mono)', color: feat.deltaMs > 1.0 ? '#F59E0B' : '#CBD5E1', fontWeight: 600 }}>
                          +{feat.deltaMs.toFixed(2)} ms
                        </td>
                        <td style={{ padding: '0.5rem 1rem', fontFamily: 'var(--na-font-mono)', color: feat.shareOfFramePercent > 8.0 ? '#22D3EE' : '#A78BFA' }}>
                          {feat.shareOfFramePercent.toFixed(1)}%
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* B1 Evolution Comparison Card */}
              <div
                style={{
                  backgroundColor: 'var(--na-surface)',
                  padding: '1rem',
                  borderRadius: 'var(--na-radius-md)',
                  border: '1px solid #232B36',
                  fontSize: 'var(--na-text-xs)',
                  lineHeight: 1.5
                }}
              >
                <div style={{ fontWeight: 700, color: 'var(--na-accent)', marginBottom: '0.4rem', textTransform: 'uppercase' }}>
                  B1 Baseline Evolution & Growth Analysis
                </div>
                <div style={{ color: 'var(--na-muted)' }}>
                  NeuroArena B1 Baseline: <strong style={{ color: 'var(--na-text)' }}>75,000 triangles</strong> across <strong style={{ color: 'var(--na-text)' }}>56 draw calls</strong>.
                </div>
                <div style={{ color: 'var(--na-muted)', marginTop: '0.2rem' }}>
                  Current Measured Peak ({activeReport.tier.toUpperCase()} Tier): <strong style={{ color: 'var(--na-accent-cool)' }}>{activeReport.b1Comparison.measuredPeakTriangles.toLocaleString()} triangles ({activeReport.b1Comparison.triangleGrowthRatio}x growth)</strong> across <strong style={{ color: 'var(--na-accent-cool)' }}>{activeReport.b1Comparison.measuredPeakDrawCalls} draw calls ({activeReport.b1Comparison.drawCallGrowthRatio}x growth)</strong>.
                </div>
                <div style={{ color: 'var(--na-text-secondary)', marginTop: '0.35rem' }}>
                  Features adding the greatest frame cost: <strong style={{ color: 'var(--na-warning)' }}>{activeReport.b1Comparison.highestCostFeatures.join(', ')}</strong>.
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
