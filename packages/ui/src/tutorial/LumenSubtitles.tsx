/**
 * Lumen, the guide: one short instruction at a time, plus game settings behind the gear.
 */
import React, { useEffect, useState } from 'react';
import { TutorialDirector, TutorialState } from '@na/game-core';
import { Button } from '../components/Button.js';
import { MotionRoot } from '../motion/index.js';

export type PerformanceQualityTier = 'ultra-low' | 'low' | 'medium' | 'high';
export type PerformanceOverrideMode = 'auto' | PerformanceQualityTier;
export type PerformanceTrainerOverride = 'auto' | 'webgpu' | 'cpu';

export interface PerformanceSettingsProps {
  currentTier: PerformanceQualityTier;
  overrideMode: PerformanceOverrideMode;
  recommendedTier: PerformanceQualityTier;
  showFpsCounter: boolean;
  trainingBackend: 'webgpu' | 'cpu-wasm' | 'none';
  trainerOverride?: PerformanceTrainerOverride;
  estimatedRunSec?: number;
  onChangeOverride: (mode: PerformanceOverrideMode) => void;
  onChangeTrainerOverride?: (mode: PerformanceTrainerOverride) => void;
  onToggleFpsCounter: (show: boolean) => void;
}

export interface LumenSubtitlesProps {
  director: TutorialDirector;
  onExportTelemetry?: () => void;
  performanceSettings?: PerformanceSettingsProps;
  /** Suit colours, some still locked. */
  looks?: { value: string; options: Array<{ id: string; label: string; hint: string; unlocked: boolean }>; onPick: (id: string) => void };
  accessories?: { value: string; options: Array<{ id: string; label: string; unlocked: boolean; pageTitle?: string }>; onPick: (id: string) => void };
  /** Ways to draw the world. */
  artStyles?: { value: string; options: ReadonlyArray<{ id: string; label: string; hint: string }>; onPick: (id: string) => void };
  /** A panel is open: shrink to one line along the bottom so the instruction stays readable. */
  compact?: boolean;
  onOpenSettings?: () => void;
}

const TONE: Record<TutorialState['lumenMood'], string> = {
  calm: 'var(--na-accent)', guiding: 'var(--na-accent)', alert: 'var(--na-danger)', success: 'var(--na-success)'
};
const TEXT_SIZE = { small: 14, medium: 16, large: 19 } as const;
const QUALITY: Array<[PerformanceOverrideMode, string]> = [['auto', 'Auto'], ['ultra-low', 'Very low'], ['low', 'Low'], ['medium', 'Medium'], ['high', 'High']];
const TRAINER: Array<[PerformanceTrainerOverride, string]> = [['auto', 'Auto'], ['webgpu', 'GPU'], ['cpu', 'CPU']];

const Chips = <T extends string>({ label, id, value, options, onPick }: { label: string; id: string; value: T; options: ReadonlyArray<readonly [T, string]>; onPick: (v: T) => void }) => (
  <fieldset data-setting={id}>
    <legend>{label}</legend>
    {options.map(([id, text]) => (
      <button key={id} className="na-chip" aria-pressed={value === id} onClick={() => onPick(id)}>{text}</button>
    ))}
  </fieldset>
);

export const LumenSubtitles: React.FC<LumenSubtitlesProps> = ({ director, onOpenSettings, compact = false }) => {
  const [state, setState] = useState<TutorialState>(() => director.getState());

  const [minimised, setMinimised] = useState(false);
  const size = director.getAccessibilitySettings().subtitleSize;

  useEffect(() => director.subscribe(setState), [director]);

  const { progress } = state;
  const lines = state.activeSubtitles.split('\n');

  if (compact) {
    if (progress.finished) return null;
    return (
      <aside className="na-lumen na-lumen--bar" aria-label="Lumen, your guide" style={{ '--lumen-tone': TONE[state.lumenMood] } as React.CSSProperties}>
        <b>{state.currentStep.title}</b> {lines[0]}
      </aside>
    );
  }

  return (
    <MotionRoot><aside className="na-lumen" aria-label="Lumen, your guide">

      <div className="na-hud-panel na-frosted na-lumen-card" style={{ '--lumen-tone': TONE[state.lumenMood] } as React.CSSProperties}>
        <div className="na-lumen-head">
          <b>{progress.finished ? 'Lumen' : state.currentStep.title}</b>
          {!progress.finished && <span>{Math.min(progress.completedStepIds.length + 1, state.totalSteps)} of {state.totalSteps}</span>}
          <span style={{ flex: 1 }} />
          {!progress.finished && !minimised && <button onClick={() => director.skipSection(state.currentStep.section)}>Skip</button>}
          {onOpenSettings && <button aria-label="Settings" onClick={onOpenSettings}>Settings</button>}
          <button aria-label={minimised ? 'Show guide' : 'Hide guide'} onClick={() => setMinimised(!minimised)}>{minimised ? '▴' : '▾'}</button>
        </div>
        {!minimised && <div className="na-lumen-text" key={state.currentStep.id} style={{ fontSize: TEXT_SIZE[size] }} aria-live="polite">{lines.map((line, i) => <p key={i}>{line}</p>)}</div>}
        {!progress.finished && <div className="na-lumen-steps"><i style={{ transform: `scaleX(${Math.min(1, progress.completedStepIds.length / Math.max(1, state.totalSteps))})` }} /></div>}
      </div>
    </aside></MotionRoot>
  );
};

export const WorldPreferences: React.FC<LumenSubtitlesProps & { translate?: (text: string) => string }> = ({ director, onExportTelemetry, performanceSettings: perf, looks, accessories, artStyles, translate: t = text => text }) => (
  <div className="na-world-preferences">{perf && (
            <>
              <Chips id="quality" label={t('Quality')} value={perf.overrideMode} options={QUALITY.map(([id, text]) => [id, t(text)] as const)} onPick={perf.onChangeOverride} />
              {perf.onChangeTrainerOverride && <Chips id="trainer" label={t('Train on')} value={perf.trainerOverride ?? 'auto'} options={TRAINER.map(([id, text]) => [id, t(text)] as const)} onPick={perf.onChangeTrainerOverride} />}
              {(perf.trainingBackend !== 'webgpu' || perf.trainerOverride === 'cpu') && (
                <p data-testid="settings-compatibility-mode-banner">
                  {t('Training on the CPU uses a smaller model and takes about {minutes} min per run.').replace('{minutes}', String(Math.max(1, Math.round((perf.estimatedRunSec ?? 60) / 60))))}
                </p>
              )}
            </>
          )}
          {artStyles && (
            <fieldset data-setting="art">
              <legend>{t('Art style')}</legend>
              {artStyles.options.map((o) => <button key={o.id} className="na-chip" aria-pressed={artStyles.value === o.id} title={t(o.hint)} onClick={() => artStyles.onPick(o.id)}>{t(o.label)}</button>)}
            </fieldset>
          )}
          {looks && (
            <fieldset data-setting="suit">
              <legend>{t('Suit')}</legend>
              {looks.options.map((o) => (
                <button key={o.id} className="na-chip" aria-pressed={looks.value === o.id} disabled={!o.unlocked} title={t(o.hint)} onClick={() => looks.onPick(o.id)}>
                  {t(o.label)}{o.unlocked ? '' : ` (${t('Locked')})`}
                </button>
              ))}
            </fieldset>
          )}
          {accessories && (
            <fieldset data-setting="accessory">
              <legend>{t('Accessory')}</legend>
              {accessories.options.map(({ id, label, unlocked, pageTitle }) => {
                const hint = !unlocked && pageTitle
                  ? t('Open “{page}” in the Codex').replace('{page}', () => t(pageTitle))
                  : '';
                return (
                  <button key={id} type="button" className="na-chip" aria-pressed={accessories.value === id} aria-disabled={!unlocked} onClick={() => {
                    if (unlocked) accessories.onPick(id);
                  }}>
                    {t(label)}{hint ? ` (${hint})` : ''}
                  </button>
                );
              })}
            </fieldset>
          )}
          {perf && (
            <label>
              <input data-setting="diagnostics" type="checkbox" checked={perf.showFpsCounter} onChange={(e) => perf.onToggleFpsCounter(e.target.checked)} /> {t('Show frame rate and engine diagnostics')}
            </label>
          )}
          <div>
            <Button size="sm" onClick={() => director.replayTutorial()}>{t('Restart the guide')}</Button>{' '}
            {onExportTelemetry && <Button size="sm" onClick={onExportTelemetry}>{t('Export session log')}</Button>}
          </div>

  </div>
);
