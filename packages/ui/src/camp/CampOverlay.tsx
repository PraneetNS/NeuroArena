/**
 * The Camp: what you see while your model trains, and the moment it is finished.
 */
import React, { useEffect, useState } from 'react';
import { CameraMode, FpsTargetSetting, CampThrottleState, CampSample as GeneratedSample } from '@na/engine';
import { Finding } from '@na/ml-core';
import { RigDefense } from './RigDefense.js';

export interface CampResult {
  name: string;
  params: number;
  pages: number;
  tokens: number;
  bestValLoss: number;
  bestStep: number;
  steps: number;
  finalValLoss: number;
  bigramLoss?: number;
}

export interface CampOverlayProps {
  onReturnToWorld: () => void;
  onOpenAutopsy?: () => void;
  onOpenOracle?: () => void;
  /** Something to do, and learn, while the model trains. */
  onOpenLab?: () => void;
  /** Training speed now, for the rig's heat. */
  tokensPerSec?: number;
  onOverheat?: (on: boolean) => void;
  onRigSound?: (kind: 'spark' | 'vent' | 'overheat' | 'cooled') => void;
  onNameModel?: (name: string) => void;
  cameraMode: CameraMode;
  onChangeCameraMode: (mode: CameraMode) => void;
  fpsSetting: FpsTargetSetting;
  onChangeFpsSetting: (fps: FpsTargetSetting) => void;
  isMuted: boolean;
  onToggleMute: () => void;
  throttleState: CampThrottleState;
  step?: number;
  maxSteps?: number;
  trainLoss?: number;
  valLoss?: number;
  etaSeconds?: number;
  findings?: Finding[];
  isCompleted?: boolean;
  finalSample?: GeneratedSample;
  result?: CampResult;
}

const CAMERAS: Array<[CameraMode, string]> = [['drift', 'Drift'], ['sit', 'Sit by the fire'], ['free', 'Look around']];

const Chip: React.FC<{ on: boolean; onClick: () => void; children: React.ReactNode }> = ({ on, onClick, children }) => (
  <button className="na-chip" aria-pressed={on} onClick={onClick}>{children}</button>
);

/** One plain sentence about what the validation curve did. */
function explain(r: CampResult): string {
  const beat = r.bigramLoss !== undefined ? r.bestValLoss < r.bigramLoss : undefined;
  const score = `Its loss on plays it has never read is ${r.bestValLoss.toFixed(2)}.`;
  const versus = beat === undefined ? '' : beat
    ? ` Counting word pairs in the same pages scores ${r.bigramLoss!.toFixed(2)}, so your network learned something counting cannot.`
    : ` Counting word pairs in the same pages scores ${r.bigramLoss!.toFixed(2)}, so counting still wins. More clean pages will change that.`;
  const overfit = r.finalValLoss > r.bestValLoss + 0.1
    ? ` It was best at step ${r.bestStep.toLocaleString('en-US')} and then began memorising, so that version was kept.`
    : '';
  return score + versus + overfit;
}

export const CampOverlay: React.FC<CampOverlayProps> = (p) => {
  const { step = 0, maxSteps = 1500, findings = [], result } = p;
  const [notesOpen, setNotesOpen] = useState(false);
  const [name, setName] = useState(result?.name ?? '');
  useEffect(() => { if (result) setName(result.name); }, [result?.name]);
  const progress = maxSteps > 0 ? Math.min(1, step / maxSteps) : 0;

  return (
    <div className="na-camp">
      <header className="na-camp-top">
        <button className="na-button na-button--secondary na-button--sm" onClick={p.onReturnToWorld} title="Training keeps going while you explore">Back to the world</button>
        <div className="na-hud-panel na-camp-meter" role="status">
          <div><b>{p.isCompleted ? 'Finished' : step === 0 ? 'Preparing…' : `Step ${step.toLocaleString('en-US')} of ${maxSteps.toLocaleString('en-US')}`}</b>
            {!p.isCompleted && p.etaSeconds !== undefined && p.etaSeconds > 1 && <span>about {p.etaSeconds} s left</span>}</div>
          <div><b>{p.trainLoss ? p.trainLoss.toFixed(2) : '–'}</b><span>loss on your pages</span></div>
          <div><b>{p.valLoss ? p.valLoss.toFixed(2) : '–'}</b><span>loss on unseen plays</span></div>
          <i style={{ width: `${progress * 100}%` }} />
        </div>
        {findings.length > 0 && !p.isCompleted && (
          <button className="na-button na-button--secondary na-button--sm" aria-expanded={notesOpen} onClick={() => setNotesOpen(!notesOpen)}>
            Mentor's notes ({findings.length})
          </button>
        )}
      </header>

      {notesOpen && !p.isCompleted && (
        <aside className="na-hud-panel na-camp-notes">
          {findings.map((f, i) => (
            <article key={f.id || i}>
              <b>{f.title}</b>
              <p>{f.plainExplanation}</p>
              {f.suggestedFixes?.[0] && <p>Try: {f.suggestedFixes[0].label}</p>}
            </article>
          ))}
        </aside>
      )}

      {!p.isCompleted && p.onOverheat && (
        <RigDefense tokensPerSec={p.tokensPerSec ?? 0} running={step > 0} onOverheat={p.onOverheat} onSound={p.onRigSound} />
      )}

      {!p.isCompleted && p.finalSample && (
        <div className="na-hud-panel na-camp-sample">
          <span>What it writes at step {p.finalSample.checkpointStep.toLocaleString('en-US')}</span>
          <p>{p.finalSample.output.trim().slice(0, 160)}</p>
        </div>
      )}

      {!p.isCompleted && (
        <footer className="na-hud-panel na-camp-controls">
          {p.onOpenLab && <button className="na-chip na-chip--call" onClick={p.onOpenLab}>While you wait: guess the next word</button>}
          {CAMERAS.map(([mode, label]) => <Chip key={mode} on={p.cameraMode === mode} onClick={() => p.onChangeCameraMode(mode)}>{label}</Chip>)}
          <Chip on={!p.isMuted} onClick={p.onToggleMute}>Sound</Chip>
        </footer>
      )}

      {p.isCompleted && (
        <div className="na-camp-done">
          <section role="dialog" aria-label="Training finished">
            <h2>Your model is alive</h2>
            {result && (
              <>
                <label>
                  <span>Give it a name</span>
                  <input
                    value={name} maxLength={40} data-testid="camp-model-name"
                    onChange={(e) => setName(e.target.value)}
                    onBlur={() => name.trim() && p.onNameModel?.(name.trim())}
                    onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
                  />
                </label>
                <p>
                  {result.params.toLocaleString('en-US')} weights, trained here on {result.pages} pages you chose. {explain(result)}
                </p>
              </>
            )}
            <blockquote>{p.finalSample ? p.finalSample.output.trim() : 'Listening for its first words…'}</blockquote>
            <div>
              {p.onOpenOracle && <button className="na-button na-button--primary na-button--md" onClick={p.onOpenOracle}>Talk to it</button>}
              {p.onOpenAutopsy && <button className="na-button na-button--secondary na-button--md" onClick={p.onOpenAutopsy}>See which pages hurt</button>}
              <button className="na-button na-button--secondary na-button--md" onClick={p.onReturnToWorld}>Back to the world</button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
};
