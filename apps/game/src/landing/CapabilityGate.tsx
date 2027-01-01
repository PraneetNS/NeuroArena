/**
 * Title screen. Checks what the browser can do, but only mentions it when it changes the game;
 * save tools and hardware details are one click away.
 */

import React, { Suspense, useState, useEffect, useRef } from 'react';
import {
  getStorageEstimate,
  requestStoragePersistence,
  exportSaveFile,
  importSaveFile,
  resetGameData,
  StorageEstimateInfo
} from './dataSafety.js';
import { DUEL_ROUNDS, Duel, scoreOf } from '@na/ui/lab/duelLink.js';
import { ONLINE_URL, loadAccount } from '../online/onlineClient.js';
import { AccountPanel } from '../online/AccountPanel.js';
import { FeedbackModal } from './feedbackExport.js';
import { Button } from '@na/ui/components/Button.js';
import { InterfacePreferences } from '../interface/settings.js';
import './landing.css';

const TitleBit = React.lazy(() => import('./TitleBit.js'));
const DRIFTING = ['To be', 'love', 'crown', 'thou', 'night', 'speak'];

export interface CapabilityAudit {
  webgpu: boolean;
  workerWebgpu: boolean;
  opfs: boolean;
  indexedDB: boolean;
  crossOriginIsolated: boolean;
  isAllPassed: boolean;
  details: {
    adapterVendor?: string;
    adapterDevice?: string;
    missingReasons: string[];
  };
}

export interface CapabilityGateProps {
  /** A friend's challenge from the link that opened the page. */
  duel?: Duel | null;
  onAcceptDuel?: () => void;
  onLaunchGame: (lab?: boolean) => void;
  onChooseCharacter: () => void;
  live?: boolean;
  onPreview?: () => void;
  /** The save in this browser was loaded from elsewhere or deleted. */
  onSaveReplaced?: () => void;
  onOpenDiagnostics?: () => void;
}

export const CapabilityGate: React.FC<CapabilityGateProps> = ({
  onLaunchGame,
  onChooseCharacter,
  onOpenDiagnostics,
  duel,
  onAcceptDuel,
  live,
  onPreview,
  onSaveReplaced
}) => {
  const [audit, setAudit] = useState<CapabilityAudit | null>(null);
  const [storage, setStorage] = useState<StorageEstimateInfo | null>(null);
  const [isFeedbackOpen, setIsFeedbackOpen] = useState(false);
  const [resetConfirmText, setResetConfirmText] = useState('');
  const [showResetModal, setShowResetModal] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const saveInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    runAudit();
    loadStorageInfo();
  }, []);

  useEffect(() => {
    if (!duel && audit?.webgpu && /nvidia|amd|apple/i.test(audit.details.adapterVendor ?? '') &&
      navigator.hardwareConcurrency >= 8 && matchMedia('(pointer: fine) and (min-width: 900px) and (prefers-reduced-motion: no-preference)').matches) {
      const timer = window.setTimeout(() => onPreview?.(), 1500);
      return () => window.clearTimeout(timer);
    }
  }, [audit, duel, onPreview]);

  const runAudit = async () => {
    const missingReasons: string[] = [];
    let webgpu = false;
    let workerWebgpu = false;
    let adapterVendor = 'N/A';
    let adapterDevice = 'N/A';

    // 1. WebGPU Check
    if (typeof navigator !== 'undefined' && (navigator as any).gpu) {
      try {
        const adapter = await (navigator as any).gpu.requestAdapter({ powerPreference: 'high-performance' });
        if (adapter) {
          webgpu = true;
          let info = adapter.info || {};
          if (typeof adapter.requestAdapterInfo === 'function') {
            try {
              info = await adapter.requestAdapterInfo();
            } catch {}
          }
          adapterVendor = info.vendor || 'Hardware Vendor';
          adapterDevice = info.device || 'Direct3D12/Vulkan GPU';
        } else {
          missingReasons.push('WebGPU adapter request was rejected or returned null.');
        }
      } catch (err: any) {
        missingReasons.push(`WebGPU error: ${err?.message || 'Access denied'}`);
      }
    } else {
      missingReasons.push('WebGPU (navigator.gpu) is not implemented in this browser.');
    }

    // 2. Cross-Origin Isolation Check
    const crossOriginIsolated = typeof window !== 'undefined' && !!window.crossOriginIsolated;
    if (!crossOriginIsolated) {
      missingReasons.push(
        'Cross-Origin Isolation is missing. Required HTTP response headers (COOP: same-origin, COEP: require-corp) must be served to enable SharedArrayBuffer.'
      );
    }

    // 3. OPFS Check
    let opfs = false;
    try {
      if (typeof navigator.storage?.getDirectory === 'function') {
        const dir = await navigator.storage.getDirectory();
        opfs = !!dir;
      }
    } catch {
      opfs = false;
    }
    if (!opfs) {
      missingReasons.push('Origin Private File System (OPFS) is restricted or disabled.');
    }

    // 4. IndexedDB Check
    let idb = false;
    try {
      idb = typeof indexedDB !== 'undefined';
    } catch {
      idb = false;
    }
    if (!idb) {
      missingReasons.push('IndexedDB is not accessible in this environment.');
    }

    // 5. Worker WebGPU Check
    try {
      if (typeof Worker !== 'undefined') {
        workerWebgpu = webgpu; // In modern Chromium 113+, worker WebGPU matches main thread support
      }
    } catch {
      workerWebgpu = false;
    }

    const isAllPassed = webgpu && crossOriginIsolated && idb;

    setAudit({
      webgpu,
      workerWebgpu,
      opfs,
      indexedDB: idb,
      crossOriginIsolated,
      isAllPassed,
      details: {
        adapterVendor,
        adapterDevice,
        missingReasons
      }
    });
  };

  const loadStorageInfo = async () => {
    const est = await getStorageEstimate();
    setStorage(est);
  };

  const handleRequestPersistence = async () => {
    const granted = await requestStoragePersistence();
    await loadStorageInfo();
    setStatus(granted ? 'Protected. The browser will not clear your save on its own.' : 'The browser declined. Download a save file now and then to be safe.');
  };

  const handleExport = async () => {
    setStatus('Preparing your save file…');
    try {
      const missing = await exportSaveFile();
      setStatus(missing.length === 0 ? 'Save file downloaded.' : `Save file downloaded, but it is missing ${missing.join(', ')}, which could not be read.`);
    } catch (err) {
      setStatus(`The save file could not be created: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setStatus('Loading your save…');
    const res = await importSaveFile(file);
    setStatus(res.success ? 'Save loaded. Press the button above to continue.' : `This save could not be loaded: ${res.error}`);
    if (res.success) {
      onSaveReplaced?.();
      await loadStorageInfo();
    }
  };

  const handleConfirmReset = async () => {
    await resetGameData();
    onSaveReplaced?.();
    setShowResetModal(false);
    setResetConfirmText('');
    await loadStorageInfo();
    setStatus('Everything was deleted.');
  };

  const hasSave = typeof localStorage !== 'undefined' && localStorage.getItem('na_tutorial_progress') !== null;

  return (
    <div className="na-title" data-live={live}>
      <div className="na-title-aurora" aria-hidden="true" />
      <div className="na-title-tokens" aria-hidden="true">{DRIFTING.map((word, i) => <span key={word} style={{ '--i': i } as React.CSSProperties}>{word}</span>)}</div>
      <div className="na-title-shade">
        <main>
          <h1>Neuro<span>Arena</span></h1>
          {duel && (
            <section className="challenge" aria-label="Challenge">
              <h2>{duel.name} challenges you</h2>
              <p>Guess the hidden word in eight lines from plays. {duel.name} got {scoreOf(duel.hits)} of {DUEL_ROUNDS}. It takes about two minutes.</p>
              <Button className="enter" variant="primary" size="lg" onClick={onAcceptDuel} autoFocus>Accept the challenge</Button>
            </section>
          )}
          <p className="lead">Explore a world made of words. Collect pages, train your own language model, then hear what it learned.</p>
          <div className="na-title-actions">
            <Button className="enter" variant={duel ? 'secondary' : 'primary'} size="lg" onClick={() => onLaunchGame()} autoFocus={!duel}>
              {hasSave ? 'Continue' : 'Enter the world'}
            </Button>
            <Button size="lg" onClick={() => onLaunchGame(true)}>Lab</Button>
            <Button size="lg" onClick={onChooseCharacter}>Character</Button>
          </div>
          {audit && !audit.webgpu && (
            <p className="under" data-testid="compatibility-mode-notice">
              This browser has no WebGPU, so training will use the processor with a smaller model. Everything else works the same.
              For the full version, open the game in a recent Chrome or Edge.
            </p>
          )}
          <p className="under">{ONLINE_URL ? 'Free, no account needed. Your pages and models stay in this browser unless you choose to save online.' : 'Free, no account. Your pages and models stay in this browser and are never uploaded.'}</p>

          <div className="more">
            <details name="na-more">
              <summary>Settings</summary>
              <div><InterfacePreferences /></div>
            </details>
            <details name="na-more">
              <summary>Your save</summary>
              <div>
                <div className="row">
                  <button className="na-button na-button--secondary na-button--sm" onClick={() => void handleExport()}>Download save file</button>
                  <Button size="sm" onClick={() => saveInput.current?.click()}>Load save file</Button>
                  <input ref={saveInput} type="file" accept=".json" onChange={handleImportFile} hidden />
                  {storage && !storage.isPersistent && (
                    <button className="na-button na-button--secondary na-button--sm" onClick={() => void handleRequestPersistence()}>Protect from browser clean-up</button>
                  )}
                  <button className="na-button na-button--danger na-button--sm" onClick={() => setShowResetModal(true)}>Delete everything</button>
                </div>
                <span role="status">{status ?? (storage ? `Using ${storage.formattedUsed}. The file contains your pages, models and progress.` : 'The file contains your pages, models and progress.')}</span>
              </div>
            </details>
            <details name="na-more">
              <summary>Credits</summary>
              <div><p>NeuroArena is open source. Character models by Quaternius. Works by Shakespeare and Jane Austen appear in the world.</p></div>
            </details>
            {ONLINE_URL && (
              <details name="na-more">
                <summary>Online save and rankings</summary>
                <div><AccountPanel onLoaded={() => { onSaveReplaced?.(); void loadStorageInfo(); }} /></div>
              </details>
            )}
            <details name="na-more">
              <summary>Technical details</summary>
              <div>
                {audit && (
                  <ul>
                    <li>Graphics and training: {audit.webgpu ? `WebGPU on ${audit.details.adapterVendor} hardware` : 'WebGL 2 and WebAssembly'}</li>
                    <li>Multi-threaded CPU training: {audit.crossOriginIsolated ? 'available' : 'not available (the server does not send COOP and COEP headers)'}</li>
                    <li>Saving: {audit.indexedDB ? 'available' : 'not available in this window'}{audit.opfs ? '' : ', without training checkpoints'}</li>
                  </ul>
                )}
                <div className="row">
                  {onOpenDiagnostics && <button className="na-button na-button--secondary na-button--sm" onClick={onOpenDiagnostics}>Full hardware report</button>}
                  <button className="na-button na-button--secondary na-button--sm" onClick={() => setIsFeedbackOpen(true)}>Write a playtest report</button>
                </div>
              </div>
            </details>
          </div>
        </main>
      </div>

      <div className="na-title-bit" aria-hidden="true"><Suspense fallback={null}><TitleBit /></Suspense></div>

      <FeedbackModal isOpen={isFeedbackOpen} onClose={() => setIsFeedbackOpen(false)} />

      {showResetModal && (
        <div className="na-dialog-back" role="dialog" aria-label="Delete everything">
          <form onSubmit={(e) => { e.preventDefault(); void handleConfirmReset(); }}>
            <h2>Delete everything?</h2>
            <p>This removes your pages, your trained models and your progress from this browser. It cannot be undone.{loadAccount() && ' You will also be signed out: without your recovery code you cannot reach your online save again.'}</p>
            <label>
              Type RESET to confirm
              <input value={resetConfirmText} onChange={(e) => setResetConfirmText(e.target.value)} autoFocus />
            </label>
            <div className="row end">
              <button type="button" className="na-button na-button--secondary na-button--sm" onClick={() => { setShowResetModal(false); setResetConfirmText(''); }}>Keep my save</button>
              <button type="submit" className="na-button na-button--danger na-button--sm" disabled={resetConfirmText.trim().toUpperCase() !== 'RESET'}>Delete everything</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
