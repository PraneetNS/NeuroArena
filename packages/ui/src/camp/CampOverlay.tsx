/**
 * The Camp: what you see while your model trains, and the moment it is finished.
 */
import React, { useEffect, useState } from 'react';
import { CameraMode, FpsTargetSetting, CampThrottleState, CampSample as GeneratedSample } from '@na/engine';
import { Finding } from '@na/ml-core';
import * as m from 'motion/react-m';
import { Reveal } from '../components/Reveal.js';
import { MotionRoot, spring } from '../motion/index.js';
import { RigDefense } from './RigDefense.js';
import { Button } from '../components/Button.js';
import { TrainingCurve } from './TrainingCurve.js';
import type { TrainingStepStats } from '../workbench/types.js';
import { StatCard } from '../design/feedback.js';
import { motionSettings } from '../design/motion.js';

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
  history?: readonly TrainingStepStats[];
  bestStep?: number;
  bestLoss?: number;
  paused?: boolean;
  onPause?: () => void;
  onResume?: () => void;
  onStop?: () => void;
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
  /** Something the player should know about this run. */
  notice?: string;
  finalSample?: GeneratedSample;
  result?: CampResult;
  /** A companion, about 116 px square. It speaks the model's samples, and stands beside the title when training is done. */
  mascot?: React.ReactNode;
  /** The loss as a landscape, top right while training runs. The mentor's notes open below it. */
  landscape?: React.ReactNode;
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
  const [confirmStop, setConfirmStop] = useState(false);
  // It draws a second 3D scene, so weak computers and short windows start with it closed.
  const [showLandscape, setShowLandscape] = useState(() => motionSettings().enhanced && window.innerHeight >= 700);
  useEffect(() => { if (result) setName(result.name); }, [result?.name]);
  const progress = maxSteps > 0 ? Math.min(1, step / maxSteps) : 0;

  const beatsCounting = result?.bigramLoss !== undefined && result.bestValLoss < result.bigramLoss;

  return (
    <MotionRoot>
      <div className="na-camp">
        <header className="na-camp-top">
          <button className="na-button na-button--secondary na-button--md" onClick={p.onReturnToWorld} title="Training keeps going while you explore">Back to the world</button>
          <div className="na-hud-panel na-frosted na-camp-meter" role="status">
            <div><b>{p.isCompleted ? 'Finished' : p.paused ? 'Paused' : step === 0 ? 'Preparing…' : `Step ${step.toLocaleString('en-US')} of ${maxSteps.toLocaleString('en-US')}`}</b>
              {!p.isCompleted && !p.paused && p.etaSeconds !== undefined && p.etaSeconds > 1 && <span>about {p.etaSeconds} s left</span>}
              {!p.isCompleted && !p.paused && Boolean(p.tokensPerSec) && <span>{Math.round(p.tokensPerSec!).toLocaleString('en-US')} tokens/s</span>}</div>
            <StatCard value={p.trainLoss ? p.trainLoss.toFixed(2) : '–'} label="loss on your pages" />
            <StatCard value={p.valLoss ? p.valLoss.toFixed(2) : '–'} label="loss on unseen plays" highlight={Boolean(p.valLoss && p.valLoss < 4.5)} />
            <i style={{ transform: `scaleX(${progress})` }} />
          </div>
          {findings.length > 0 && !p.isCompleted && (
            <button className="na-button na-button--secondary na-button--md" aria-expanded={notesOpen} onClick={() => setNotesOpen(!notesOpen)}>
              Mentor's notes ({findings.length})
            </button>
          )}
        </header>

        {p.notice && !p.isCompleted && <p className="na-hud-panel na-camp-notice" role="status">{p.notice}</p>}

        {!p.isCompleted && (
          <>
            <div className="na-camp-left">
              {p.onOverheat && <RigDefense tokensPerSec={p.tokensPerSec ?? 0} running={step > 0 && !p.paused} onOverheat={p.onOverheat} onSound={p.onRigSound} />}
              {(p.mascot || p.finalSample) && (
                <div className="na-camp-says">
                  {p.mascot && <div className="na-camp-mascot">{p.mascot}</div>}
                  {p.finalSample && (
                    <div className="na-hud-panel na-camp-sample">
                      <span>What it writes at step {p.finalSample.checkpointStep.toLocaleString('en-US')}</span>
                      <p>{p.finalSample.output.trim().slice(0, 160)}</p>
                    </div>
                  )}
                </div>
              )}
            </div>
            <div className="na-camp-right">
              {p.history && <div className="na-hud-panel na-camp-chart">
                <TrainingCurve history={p.history} maximum={maxSteps} bestStep={p.bestStep} bestLoss={p.bestLoss} />
              </div>}
              {p.landscape && <details className="na-camp-landscape" open={showLandscape} onToggle={(e) => setShowLandscape(e.currentTarget.open)}><summary>Loss landscape</summary>{p.landscape}</details>}
              <Reveal show={notesOpen} from="right" className="na-hud-panel na-camp-notes">
                {findings.map((f, i) => (
                  <article key={f.id || i}>
                    <b>{f.title}</b>
                    <p>{f.plainExplanation}</p>
                    {f.suggestedFixes?.[0] && <p>Try: {f.suggestedFixes[0].label}</p>}
                  </article>
                ))}
              </Reveal>
            </div>
            <footer className="na-hud-panel na-camp-controls">
              {p.onPause && p.onResume && <Button size="sm" onClick={p.paused ? p.onResume : p.onPause}>{p.paused ? 'Resume' : 'Pause'}</Button>}
              {p.onStop && (confirmStop ? <>
                <Button size="sm" variant="danger" onClick={p.onStop}>Stop this run</Button>
                <Button size="sm" variant="ghost" onClick={() => setConfirmStop(false)}>Keep training</Button>
              </> : <Button size="sm" variant="ghost" onClick={() => setConfirmStop(true)}>Stop</Button>)}
              {p.onOpenLab && <button className="na-chip na-chip--call" onClick={p.onOpenLab}>While you wait: guess the next word</button>}
              {CAMERAS.map(([mode, label]) => <Chip key={mode} on={p.cameraMode === mode} onClick={() => p.onChangeCameraMode(mode)}>{label}</Chip>)}
              <Chip on={!p.isMuted} onClick={p.onToggleMute}>Sound</Chip>
            </footer>
          </>
        )}

        {p.isCompleted && (
          <div className="na-camp-done">
            <m.section role="dialog" aria-label="Training finished" initial={{ opacity: 0, y: 30, scale: 0.94 }} animate={{ opacity: 1, y: 0, scale: 1 }} transition={spring.panel}>
              <header>
                {p.mascot && <div className="na-camp-mascot">{p.mascot}</div>}
                <h2>Your model is alive</h2>
              </header>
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
                  <dl className="na-camp-figures">
                    <div><dt>Weights</dt><dd>{result.params.toLocaleString('en-US')}</dd></div>
                    <div><dt>Pages it learned from</dt><dd>{result.pages}</dd></div>
                    <div data-good={beatsCounting}><dt>Loss on unseen plays</dt><dd>{result.bestValLoss.toFixed(2)}</dd></div>
                  </dl>
                  <p>{explain(result)}</p>
                </>
              )}
              <blockquote>{p.finalSample ? p.finalSample.output.trim() : 'Listening for its first words…'}</blockquote>
              <div className="na-camp-buttons">
                {p.onOpenOracle && <button className="na-button na-button--primary na-button--lg" onClick={p.onOpenOracle}>Talk to it</button>}
                {p.onOpenAutopsy && <button className="na-button na-button--secondary na-button--lg" onClick={p.onOpenAutopsy}>See which pages hurt</button>}
                <button className="na-button na-button--ghost na-button--lg" onClick={p.onReturnToWorld}>Back to the world</button>
              </div>
            </m.section>
          </div>
        )}
      </div>
    </MotionRoot>
  );
};
