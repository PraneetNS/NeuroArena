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
import type { Translate } from '../interface/translate.js';
import { InterfacePreferences, useMessages } from '../interface/settings.js';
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
  const { t, language } = useMessages();
  const [audit, setAudit] = useState<CapabilityAudit | null>(null);
  const [storage, setStorage] = useState<StorageEstimateInfo | null>(null);
  const [isFeedbackOpen, setIsFeedbackOpen] = useState(false);
  const [resetConfirmText, setResetConfirmText] = useState('');
  const [showResetModal, setShowResetModal] = useState(false);
  const [status, setStatus] = useState<((translate: Translate) => string) | null>(null);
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
    setStatus(() => (t: Translate) => granted ? t('protected') : t('denied'));
  };

  const handleExport = async () => {
    setStatus(() => (t: Translate) => t('preparing'));
    try {
      const missing = await exportSaveFile();
      setStatus(() => (t: Translate) => missing.length === 0 ? t('downloaded') : t('partial', { items: missing.join(', ') }));
    } catch (err) {
      setStatus(() => (t: Translate) => t('exportError', { error: err instanceof Error ? err.message : String(err) }));
    }
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setStatus(() => (t: Translate) => t('loading'));
    const res = await importSaveFile(file);
    setStatus(() => (t: Translate) => res.success ? t('loaded') : t('importError', { error: String(res.error) }));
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
    setStatus(() => (t: Translate) => t('deleted'));
  };

  const hasSave = typeof localStorage !== 'undefined' && localStorage.getItem('na_tutorial_progress') !== null;

  return (
    <div lang={language} className="na-title" data-live={live}>
      <div className="na-title-aurora" aria-hidden="true" />
      <div className="na-title-tokens" aria-hidden="true">{DRIFTING.map((word, i) => <span key={word} style={{ '--i': i } as React.CSSProperties}>{word}</span>)}</div>
      <div className="na-title-shade">
        <main>
          <h1>Neuro<span>Arena</span></h1>
          {duel && (
            <section className="challenge" aria-label={t('challenge')}>
              <h2>{t('challengesYou', { name: duel.name })}</h2>
              <p>{t('challengeInfo', { name: duel.name, score: scoreOf(duel.hits), rounds: DUEL_ROUNDS })}</p>
              <Button className="enter" variant="primary" size="lg" onClick={onAcceptDuel} autoFocus>{t('accept')}</Button>
            </section>
          )}
          <p className="lead">{t('lead')}</p>
          <div className="na-title-actions">
            <Button className="enter" variant={duel ? 'secondary' : 'primary'} size="lg" onClick={() => onLaunchGame()} autoFocus={!duel}>
              {hasSave ? t('continueGame') : t('enter')}
            </Button>
            <Button size="lg" onClick={() => onLaunchGame(true)}>{t('lab')}</Button>
            <Button size="lg" onClick={onChooseCharacter}>{t('character')}</Button>
          </div>
          {audit && !audit.webgpu && (
            <p className="under" data-testid="compatibility-mode-notice">
              {t('compatibility')}
            </p>
          )}
          <p className="under">{ONLINE_URL ? t('onlinePrivacy') : t('privacy')}</p>

          <div className="more">
            <details name="na-more">
              <summary>{t('settings')}</summary>
              <div><InterfacePreferences /></div>
            </details>
            <details name="na-more">
              <summary>{t('save')}</summary>
              <div>
                <div className="row">
                  <button className="na-button na-button--secondary na-button--sm" onClick={() => void handleExport()}>{t('download')}</button>
                  <Button size="sm" onClick={() => saveInput.current?.click()}>{t('load')}</Button>
                  <input ref={saveInput} type="file" accept=".json" onChange={handleImportFile} hidden />
                  {storage && !storage.isPersistent && (
                    <button className="na-button na-button--secondary na-button--sm" onClick={() => void handleRequestPersistence()}>{t('protect')}</button>
                  )}
                  <button className="na-button na-button--danger na-button--sm" onClick={() => setShowResetModal(true)}>{t('deleteAll')}</button>
                </div>
                <span role="status">{status?.(t) ?? (storage ? t('usingSpace', { space: storage.formattedUsed }) + ' ' + t('contents') : t('contents'))}</span>
              </div>
            </details>
            <details name="na-more">
              <summary>{t('credits')}</summary>
              <div><p>{t('creditsInfo')}</p></div>
            </details>
            {ONLINE_URL && (
              <details name="na-more">
                <summary>{t('online')}</summary>
                <div lang="en"><AccountPanel onLoaded={() => { onSaveReplaced?.(); void loadStorageInfo(); }} /></div>
              </details>
            )}
            <details name="na-more">
              <summary>{t('details')}</summary>
              <div>
                {audit && (
                  <ul>
                    <li>{t('graphics')} {audit.webgpu ? t('hardware', { vendor: audit.details.adapterVendor ?? 'N/A' }) : t('webgl')}</li>
                    <li>{t('threads')} {audit.crossOriginIsolated ? t('available') : t('noThreads')}</li>
                    <li>{t('saving')} {audit.indexedDB ? t('available') : t('noSave')}{audit.opfs ? '' : t('noCheckpoints')}</li>
                  </ul>
                )}
                <div className="row">
                  {onOpenDiagnostics && <button className="na-button na-button--secondary na-button--sm" onClick={onOpenDiagnostics}>{t('report')}</button>}
                  <button className="na-button na-button--secondary na-button--sm" onClick={() => setIsFeedbackOpen(true)}>{t('feedback')}</button>
                </div>
              </div>
            </details>
          </div>
        </main>
      </div>

      <div className="na-title-bit" aria-hidden="true"><Suspense fallback={null}><TitleBit /></Suspense></div>

      <FeedbackModal isOpen={isFeedbackOpen} onClose={() => setIsFeedbackOpen(false)} />

      {showResetModal && (
        <div className="na-dialog-back" role="dialog" aria-label={t('deleteAll')}>
          <form onSubmit={(e) => { e.preventDefault(); void handleConfirmReset(); }}>
            <h2>{t('confirm')}</h2>
            <p>{t('warning')}{loadAccount() && ' ' + t('signOut')}</p>
            <label>
              {t('reset')}
              <input value={resetConfirmText} onChange={(e) => setResetConfirmText(e.target.value)} autoFocus />
            </label>
            <div className="row end">
              <button type="button" className="na-button na-button--secondary na-button--sm" onClick={() => { setShowResetModal(false); setResetConfirmText(''); }}>{t('keep')}</button>
              <button type="submit" className="na-button na-button--danger na-button--sm" disabled={resetConfirmText.trim().toUpperCase() !== 'RESET'}>{t('deleteAll')}</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
