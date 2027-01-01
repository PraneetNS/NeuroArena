/**
 * Playtest Support & Diagnostic Feedback Exporter:
 * Generates an all-in-one local JSON diagnostic bundle containing hardware info,
 * WebGPU adapter profile, benchmark summary, tutorial step times, error logs,
 * and player impressions. Transmits zero network data.
 */

import React, { useState } from 'react';
import './landing.css';

export interface FeedbackBundle {
  exportedAt: string;
  app: string;
  playerNotes: string;
  category: string;
  rating: number;
  environment: {
    userAgent: string;
    platform: string;
    language: string;
    screenResolution: string;
    windowInnerSize: string;
    devicePixelRatio: number;
    hardwareConcurrency: number;
    deviceMemory: number | string;
    crossOriginIsolated: boolean;
  };
  webgpu: {
    available: boolean;
    adapterVendor: string;
    adapterDevice: string;
    adapterArchitecture: string;
    adapterDescription: string;
    limits: Record<string, number>;
  };
  storage: {
    usedBytes: number;
    totalBytes: number;
  };
  tutorialProgress: any;
  benchmarkSummary: any;
  errorLog: any[];
}

export async function generateFeedbackPackage(
  playerNotes: string,
  category = 'General Gameplay',
  rating = 5
): Promise<FeedbackBundle> {
  let gpuInfo = {
    available: false,
    adapterVendor: 'N/A',
    adapterDevice: 'N/A',
    adapterArchitecture: 'N/A',
    adapterDescription: 'N/A',
    limits: {} as Record<string, number>
  };

  if (typeof navigator !== 'undefined' && (navigator as any).gpu) {
    try {
      const adapter = await (navigator as any).gpu.requestAdapter({ powerPreference: 'high-performance' });
      if (adapter) {
        gpuInfo.available = true;
        let info = adapter.info || {};
        if (typeof adapter.requestAdapterInfo === 'function') {
          try {
            info = await adapter.requestAdapterInfo();
          } catch {}
        }
        gpuInfo.adapterVendor = info.vendor || 'Unknown Vendor';
        gpuInfo.adapterDevice = info.device || 'Direct3D12/Vulkan Device';
        gpuInfo.adapterArchitecture = info.architecture || 'Modern GPU Architecture';
        gpuInfo.adapterDescription = info.description || 'Hardware WebGPU Device';

        if (adapter.limits) {
          gpuInfo.limits = {
            maxBufferSize: adapter.limits.maxBufferSize,
            maxStorageBufferBindingSize: adapter.limits.maxStorageBufferBindingSize,
            maxComputeWorkgroupStorageSize: adapter.limits.maxComputeWorkgroupStorageSize
          };
        }
      }
    } catch {}
  }

  let storageEstimate = { usedBytes: 0, totalBytes: 0 };
  if (typeof navigator !== 'undefined' && navigator.storage && navigator.storage.estimate) {
    try {
      const est = await navigator.storage.estimate();
      storageEstimate.usedBytes = est.usage || 0;
      storageEstimate.totalBytes = est.quota || 0;
    } catch {}
  }

  // Load tutorial progress from localStorage if available
  let tutorialProgress = null;
  try {
    const rawTut = localStorage.getItem('na_tutorial_state') || localStorage.getItem('na_tutorial_history');
    if (rawTut) tutorialProgress = JSON.parse(rawTut);
  } catch {}

  // Load benchmark summary if available
  let benchmarkSummary = null;
  try {
    const rawBench = localStorage.getItem('na_benchmark_last_run');
    if (rawBench) benchmarkSummary = JSON.parse(rawBench);
  } catch {}

  const errorLog = (window as any).__na_error_log || [];

  return {
    exportedAt: new Date().toISOString(),
    app: 'NeuroArena',
    playerNotes,
    category,
    rating,
    environment: {
      userAgent: navigator.userAgent,
      platform: navigator.platform || 'N/A',
      language: navigator.language || 'en',
      screenResolution: `${window.screen?.width || 0}x${window.screen?.height || 0}`,
      windowInnerSize: `${window.innerWidth}x${window.innerHeight}`,
      devicePixelRatio: window.devicePixelRatio || 1,
      hardwareConcurrency: navigator.hardwareConcurrency || 4,
      deviceMemory: (navigator as any).deviceMemory || 'Not exposed',
      crossOriginIsolated: window.crossOriginIsolated || false
    },
    webgpu: gpuInfo,
    storage: storageEstimate,
    tutorialProgress,
    benchmarkSummary,
    errorLog
  };
}

export function downloadFeedbackFile(bundle: FeedbackBundle): void {
  const jsonStr = JSON.stringify(bundle, null, 2);
  const blob = new Blob([jsonStr], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);

  const a = document.createElement('a');
  a.href = url;
  a.download = `neuroarena_feedback_${timestamp}.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export interface FeedbackModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const FeedbackModal: React.FC<FeedbackModalProps> = ({ isOpen, onClose }) => {
  const [notes, setNotes] = useState('');
  const [category, setCategory] = useState('Gameplay Experience');
  const [rating, setRating] = useState(5);
  const [isExporting, setIsExporting] = useState(false);
  const [exported, setExported] = useState(false);

  if (!isOpen) return null;

  const handleExport = async () => {
    setIsExporting(true);
    const bundle = await generateFeedbackPackage(notes, category, rating);
    downloadFeedbackFile(bundle);
    setIsExporting(false);
    setExported(true);
    setTimeout(() => {
      setExported(false);
      onClose();
    }, 1500);
  };

  return (
    <div lang="en" className="na-dialog-back" role="dialog" aria-modal="true" aria-label="Playtest report" onKeyDown={(e) => { if (e.key === 'Escape') onClose(); }}>
      <form onSubmit={(e) => { e.preventDefault(); void handleExport(); }}>
        <h2>Playtest report</h2>
        <p>This makes a file on your computer. Nothing is sent: you decide who gets it.</p>
        <label>
          What is it about?
          <select value={category} onChange={(e) => setCategory(e.target.value)}>
            <option>Gameplay Experience</option>
            <option>Performance &amp; FPS</option>
            <option>WebGPU / Hardware Compatibility</option>
            <option>Machine Learning &amp; Tutorial Concepts</option>
            <option>Bug Report</option>
          </select>
        </label>
        <div role="group" aria-label="Your rating" className="row">
          <span>Your rating</span>
          {[1, 2, 3, 4, 5].map((s) => <button key={s} type="button" className="na-chip" aria-pressed={rating === s} aria-label={`${s} of 5`} onClick={() => setRating(s)}>{s}</button>)}
        </div>
        <label>
          What happened, or what would you change?
          <textarea autoFocus rows={5} value={notes} onChange={(e) => setNotes(e.target.value)} />
        </label>
        <p><small>The file also holds your browser and graphics card model, screen size, guide progress, benchmark results and recent errors.</small></p>
        <div className="row end">
          <button type="button" className="na-button na-button--secondary na-button--md" onClick={onClose}>Cancel</button>
          <button type="submit" className="na-button na-button--primary na-button--md" disabled={isExporting}>{exported ? 'Downloaded' : isExporting ? 'Preparing…' : 'Download report'}</button>
        </div>
      </form>
    </div>
  );
};
