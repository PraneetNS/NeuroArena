/**
 * NeuroArena Entry Orchestrator & Production Bootstrap:
 * First screen loaded by players (< 3 MB budget).
 * Evaluates platform capabilities, renders the Capability Gate,
 * Data Safety tools, and Playtest Feedback exporter inside a Global Error Boundary,
 * then lazy-loads the 3D game engine and shaders with a real-progress loading screen.
 */

import React, { useState, useEffect, useRef, useCallback, Suspense } from 'react';
import ReactDOM from 'react-dom/client';
import { createPortal } from 'react-dom';
import { ModalFrame } from '@na/ui/components/ModalFrame.js';
import { Button } from '@na/ui';
import '@na/ui/styles';
import { GlobalErrorBoundary } from './landing/ErrorBoundary.js';
import { CapabilityGate } from './landing/CapabilityGate.js';
import { LoadingScreen } from './landing/LoadingScreen.js';
import { exportSaveFile } from './landing/dataSafety.js';
import { Duel, duelFromHash } from '@na/ui/lab/duelLink.js';
import { CapabilityReportModal } from './capability.js';
import { applyInterfaceSettings } from './interface/settings.js';
import { fontUrls } from '@na/ui/design/fonts.js';
import { isCalm } from '@na/ui/motion/ease.js';
import { titleAudio } from './landing/titleAudio.js';
import { getAvatarChoice, saveAvatarChoice, type AvatarId } from './avatarPreference.js';

/** Set before a reload that continues straight into the world with a save that was just replaced. */
const ENTER_KEY = 'na_enter_after_reload';
const entersAfterReload = (() => {
  try {
    const wanted = sessionStorage.getItem(ENTER_KEY);
    sessionStorage.removeItem(ENTER_KEY);
    return wanted;
  } catch { return null; }
})();

const isDirectLaunch = () => {
  if (typeof window === 'undefined') return false;
  if (entersAfterReload) return true;
  return (
    window.location.search.includes('direct=1') ||
    window.location.pathname.startsWith('/workbench') ||
    window.location.pathname.startsWith('/ui-lab') ||
    window.location.hash.startsWith('#/workbench') ||
    window.location.hash.startsWith('#/ui-lab')
  );
};

const DuelPage = React.lazy(() => import('@na/ui/lab/DuelPage.js'));
const CharacterStudio = React.lazy(() => import('./landing/CharacterStudio.js'));

/** Forgets the challenge so a reload does not start it again. */
const clearDuel = () => history.replaceState(null, '', window.location.pathname + window.location.search);
type Game = Awaited<ReturnType<typeof import('./gameWorldBootstrap.js').initApp>>;

export const AppRoot: React.FC = () => {
  const [duel, setDuel] = useState<Duel | null>(() => duelFromHash(window.location.hash));
  const [appState, setAppState] = useState<'gate' | 'avatar' | 'loading' | 'running' | 'duel'>(
    isDirectLaunch() ? 'loading' : 'gate'
  );
  const [loadProgress, setLoadProgress] = useState(10);
  const [loadStepLabel, setLoadStepLabel] = useState('Loading');
  const [diagModal, setDiagModal] = useState<CapabilityReportModal | null>(null);
  const [previewLive, setPreviewLive] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const avatar = useRef(getAvatarChoice());
  const boot = useRef<Promise<Game> | null>(null);
  const entering = useRef(false);
  const saveReplaced = useRef(false);
  const [graphicsNoticeOpen, setGraphicsNoticeOpen] = useState(false);
  const startBoot = useCallback((preview: boolean) => {
    if (!boot.current) boot.current = import('./gameWorldBootstrap.js').then(({ initApp }) => initApp((percent, label) => {
      setLoadProgress(percent);
      setLoadStepLabel(label);
    }, preview));
    return boot.current;
  }, []);

  const previewWorld = useCallback(() => {
    if (entering.current || isCalm()) return;
    void startBoot(true).then(game => {
      if (!entering.current) setPreviewLive(Boolean(game?.isTitlePreviewLive));
    }, () => { /* Keep the still while the player is at the title. */ });
  }, [startBoot]);

  useEffect(() => {
    if (appState === 'gate') return titleAudio();
  }, [appState]);

  useEffect(() => {
    let current = true;
    void boot.current?.then(game => { if (current) game?.pauseTitlePreview(appState === 'avatar'); }, () => {});
    return () => { current = false; };
  }, [appState]);

  useEffect(() => {
    // Set up diagnostics modal container
    const diagContainer = document.createElement('div');
    diagContainer.id = 'na-diag-modal-container';
    document.body.appendChild(diagContainer);
    const modal = new CapabilityReportModal(diagContainer);
    setDiagModal(modal);

    if (isDirectLaunch()) {
      launchEngine(entersAfterReload === 'lab');
    }
  }, []);

  useEffect(() => {
    // Pasting a challenge into an open tab changes only the part after the #, which does not reload the page.
    const onHash = () => {
      const next = duelFromHash(window.location.hash);
      if (!next) return;
      if (appState === 'gate' || appState === 'duel' || appState === 'avatar') {
        setDuel(next);
        setAppState('gate');
      } else if (window.confirm(`Leave the world to play ${next.name}'s challenge? Your pages and finished models are saved; a model still in training is not.`)) window.location.reload();
      else clearDuel();
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, [appState]);

  const launchEngine = async (lab = false) => {
    if (entering.current) return;
    entering.current = true;
    // The world behind the title has already read the old save, and would go on to write it back.
    if (saveReplaced.current && boot.current) {
      setAppState('loading');
      try { sessionStorage.setItem(ENTER_KEY, lab ? 'lab' : 'world'); } catch {}
      window.location.reload();
      return;
    }
    if (duelFromHash(window.location.hash)) clearDuel();
    setAppState('loading');
    if (!boot.current) {
      setLoadProgress(35);
      setLoadStepLabel('Loading the engine');
    }

    try {
      const game = await startBoot(false);
      await game?.selectAvatar(avatar.current);
      game?.enterFromTitle(appState === 'avatar');
      setLoadProgress(100);
      setLoadStepLabel('Ready');

      window.setTimeout(() => {
        setAppState('running');
        if (lab) game?.toggleLab(true);
      }, isCalm() ? 90 : 160);

      // Hook WebGPU device loss recovery
      if (typeof navigator !== 'undefined' && (navigator as any).gpu) {
        try {
          const adapter = await (navigator as any).gpu.requestAdapter({ powerPreference: 'high-performance' });
          if (adapter) {
            const device = await adapter.requestDevice();
            device.lost?.then((info: any) => {
              console.warn('[WebGPU] Hardware device lost:', info.reason, info.message);
              // Save emergency training checkpoint
              try {
                localStorage.setItem('na_device_lost_timestamp', new Date().toISOString());
              } catch {}
              setGraphicsNoticeOpen(true);
            });
          }
        } catch {}
      }
    } catch (err: any) {
      console.error('[NeuroArena] Failed during engine bootstrap:', err);
      setLoadStepLabel('The world could not finish loading. Reload to try again.');
      setLoadError(true);
    }
  };

  const handleOpenDiagnostics = () => {
    diagModal?.open();
  };

  return (
    <GlobalErrorBoundary
      onExportEmergencySave={() => void exportSaveFile()}
      onOpenDiagnostics={handleOpenDiagnostics}
    >
      {appState === 'gate' && (
        <CapabilityGate
          onLaunchGame={launchEngine}
          onChooseCharacter={() => setAppState('avatar')}
          live={previewLive}
          onPreview={previewWorld}
          onSaveReplaced={() => { saveReplaced.current = true; }}
          duel={duel}
          onAcceptDuel={() => setAppState('duel')}
          onOpenDiagnostics={handleOpenDiagnostics}
        />
      )}

      {appState === 'avatar' && (
        <Suspense fallback={<LoadingScreen progress={35} stepLabel="Opening character studio" />}>
          <CharacterStudio
            initial={avatar.current}
            onBack={() => setAppState('gate')}
            onEnter={(choice: AvatarId) => {
              avatar.current = choice;
              saveAvatarChoice(choice);
              void launchEngine();
            }}
          />
        </Suspense>
      )}

      {appState === 'duel' && duel && (
        <Suspense fallback={<LoadingScreen progress={40} stepLabel="Fetching the challenge" />}>
          <DuelPage duel={duel} onEnterWorld={() => launchEngine()} onClose={() => { clearDuel(); setDuel(null); setAppState('gate'); }} />
        </Suspense>
      )}

      {appState === 'loading' && (
        <LoadingScreen progress={loadProgress} stepLabel={loadStepLabel} error={loadError} />
      )}
      {graphicsNoticeOpen && createPortal(
        <ModalFrame
          panel="graphics-lost"
          label="Game graphics reset"
          onClose={() => setGraphicsNoticeOpen(false)}
        >
          <header className="na-panel-head">
            <h2>Game graphics reset</h2>
          </header>
          <div className="na-dialog-body">
            <p>Your pages and finished models are safe.</p>
            <p>
              If the screen is frozen, reload the page.
              You may lose any training still in progress.
            </p>
            <div className="na-lab-row">
              <Button variant="primary" onClick={() => setGraphicsNoticeOpen(false)}>
                Got it
              </Button>
            </div>
          </div>
        </ModalFrame>,
        document.body
      )}
    </GlobalErrorBoundary>
  );
};

function bootstrap() {
  // The landing screens own #app-shell; the game owns #app-ui-container. Sharing one node broke React's cleanup.
  const container = document.getElementById('app-shell');
  if (!container) return;
  applyInterfaceSettings();
  for (const href of fontUrls) {
    const link = document.createElement('link');
    link.rel = 'preload';
    link.as = 'font';
    link.type = 'font/woff2';
    link.crossOrigin = 'anonymous';
    link.href = href;
    document.head.append(link);
  }

  if ((import.meta as any).env?.PROD && typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('/sw.js').catch((err) => {
        console.warn('[SW] Registration skipped:', err);
      });
    }, { once: true });
  }

  const root = ReactDOM.createRoot(container);
  root.render(React.createElement(AppRoot));
}

if (document.readyState === 'loading') {
  window.addEventListener('DOMContentLoaded', bootstrap);
} else {
  bootstrap();
}
