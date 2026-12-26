/**
 * Tutorial Director: Non-blocking data-driven state machine for the FTUE.
 * Progress is saved in localStorage, skippable per section, and replayable.
 */

import {
  TutorialStepId,
  TutorialSectionId,
  TutorialStepDef,
  TutorialEvent,
  TutorialState,
  TutorialProgress,
  AccessibilitySettings
} from './types.js';
import { TUTORIAL_STEPS } from './tutorialSteps.js';
import { LUMEN_DIALOGUE, LumenLine } from './lumenLines.js';
import { TutorialTelemetry } from './telemetry.js';
import { formatLumenDialogue } from '../keymap.js';

const INACTIVITY_HINT_SEC = 20;

export class TutorialDirector {
  private steps: TutorialStepDef[] = TUTORIAL_STEPS;
  private currentStepIndex = 0;
  private progress: TutorialProgress;
  private telemetry: TutorialTelemetry;

  private stepStartTime = Date.now();
  private lastActivityTime = Date.now();
  private isHintActive = false;
  private hintTimer: any = null;

  private listeners: Array<(state: TutorialState) => void> = [];
  private accessibility: AccessibilitySettings = {
    subtitleSize: 'medium',
    reducedMotion: false,
    deviceType: 'keyboard'
  };

  private isReplaying = false;

  constructor() {
    this.telemetry = new TutorialTelemetry();
    this.progress = this.loadPersistedProgress();
    this.currentStepIndex = this.findStepIndex(this.progress.currentStepId);
    this.startInactivityTimer();
    this.telemetry.recordStepStart(this.getCurrentStep().id);
  }

  private loadPersistedProgress(): TutorialProgress {
    try {
      const saved = typeof localStorage !== 'undefined' ? localStorage.getItem('na_tutorial_progress') : null;
      const parsed = saved ? JSON.parse(saved) : null;
      if (parsed && this.steps.some((s) => s.id === parsed.currentStepId)) {
        return {
          currentStepId: parsed.currentStepId,
          completedStepIds: this.steps.map((s) => s.id).filter((id) => parsed.completedStepIds?.includes(id)),
          finished: Boolean(parsed.finished)
        };
      }
    } catch {}
    return { currentStepId: this.steps[0].id, completedStepIds: [], finished: false };
  }

  private persistProgress(): void {
    if (typeof localStorage !== 'undefined') {
      try {
        localStorage.setItem('na_tutorial_progress', JSON.stringify(this.progress));
      } catch {}
    }
  }

  private findStepIndex(id: TutorialStepId): number {
    const idx = this.steps.findIndex((s) => s.id === id);
    return idx >= 0 ? idx : 0;
  }

  public getCurrentStep(): TutorialStepDef {
    return this.steps[this.currentStepIndex] || this.steps[0];
  }

  public getStepElapsedSeconds(): number {
    return Math.round((Date.now() - this.stepStartTime) / 1000);
  }

  public getState(): TutorialState {
    const step = this.getCurrentStep();
    const lineDef: LumenLine = this.progress.finished ? LUMEN_DIALOGUE.finished : LUMEN_DIALOGUE[step.id];

    let rawText = lineDef.text;
    if (this.isHintActive && lineDef.hint) {
      rawText = lineDef.hint;
    } else if (lineDef.subtext) {
      rawText = `${lineDef.text}\n${lineDef.subtext}`;
    }

    const formattedSubtitles = this.formatGlyphsAndLineBreaks(rawText);

    return {
      currentStepIndex: this.currentStepIndex,
      currentStep: step,
      progress: this.progress,
      activeMentorText: lineDef.text,
      activeHintText: lineDef.hint,
      isHintActive: this.isHintActive,
      activeSubtitles: formattedSubtitles,
      lumenMood: this.getLumenMood(step.id),
      target: this.progress.finished ? undefined : step.target,
      totalSteps: this.steps.length,
      isReplaying: this.isReplaying
    };
  }

  private getLumenMood(stepId: TutorialStepId): 'calm' | 'guiding' | 'alert' | 'success' {
    if (this.progress.finished || stepId === 'reward_unlocked' || stepId === 'fen_observatory_unlocked') return 'success';
    return this.getCurrentStep().target ? 'guiding' : 'calm';
  }

  public formatGlyphsAndLineBreaks(text: string): string {
    return formatLumenDialogue(text, this.accessibility.deviceType === 'gamepad');
  }

  public handleEvent(event: TutorialEvent): void {
    this.lastActivityTime = Date.now();
    if (this.isHintActive) {
      this.isHintActive = false;
      this.notify();
    }
    if (this.progress.finished) return;

    const done = this.progress.completedStepIds;
    const current = this.getCurrentStep();
    let changed = false;
    for (const step of this.steps) {
      if (done.includes(step.id) || (step.celebrate && step !== current)) continue;
      const triggers = Array.isArray(step.completeOn) ? step.completeOn : [step.completeOn];
      if (!triggers.includes(event.type) || (step.when && !step.when(event.payload ?? {}))) continue;
      done.push(step.id);
      changed = true;
    }
    if (!changed) return;
    if (done.includes(current.id)) this.moveOn();
    else this.persistProgress();
  }

  /** Goes to the next step that is not already done, or finishes the tutorial. */
  private moveOn(): void {
    this.telemetry.recordStepEnd(this.getCurrentStep().id, true);
    let next = this.currentStepIndex + 1;
    while (next < this.steps.length && this.progress.completedStepIds.includes(this.steps[next].id)) next++;
    if (next >= this.steps.length) {
      this.progress.finished = true;
      this.telemetry.recordSessionComplete();
      this.persistProgress();
      this.notify();
    } else {
      this.advanceToStep(this.steps[next].id);
    }
  }

  public advanceToStep(stepId: TutorialStepId): void {
    const idx = this.findStepIndex(stepId);
    this.currentStepIndex = idx;
    this.progress.finished = false;
    this.progress.currentStepId = this.steps[idx].id;
    this.stepStartTime = Date.now();
    this.lastActivityTime = Date.now();
    this.isHintActive = false;
    this.telemetry.recordStepStart(stepId);
    this.persistProgress();
    this.notify();
  }

  /** Marks the rest of a section as done and continues after it. */
  public skipSection(sectionId: TutorialSectionId): void {
    for (const step of this.steps) {
      if (step.section === sectionId && !this.progress.completedStepIds.includes(step.id)) this.progress.completedStepIds.push(step.id);
    }
    this.moveOn();
  }

  public replayTutorial(): void {
    this.isReplaying = true;
    this.progress.completedStepIds = [];
    this.advanceToStep(this.steps[0].id);
  }

  private startInactivityTimer(): void {
    if (typeof window === 'undefined') return;
    this.hintTimer = window.setInterval(() => {
      const now = Date.now();
      const elapsedInactive = (now - this.lastActivityTime) / 1000;
      if (elapsedInactive >= INACTIVITY_HINT_SEC && !this.isHintActive) {
        this.isHintActive = true;
        const step = this.getCurrentStep();
        this.telemetry.recordStall(step.id, INACTIVITY_HINT_SEC);
        this.notify();
      }
    }, 2000);
  }

  public setAccessibilitySettings(settings: Partial<AccessibilitySettings>): void {
    this.accessibility = { ...this.accessibility, ...settings };
    this.notify();
  }

  public getAccessibilitySettings(): AccessibilitySettings {
    return this.accessibility;
  }

  public getTelemetry(): TutorialTelemetry {
    return this.telemetry;
  }

  public subscribe(cb: (state: TutorialState) => void): () => void {
    this.listeners.push(cb);
    cb(this.getState());
    return () => {
      this.listeners = this.listeners.filter((l) => l !== cb);
    };
  }

  private notify(): void {
    const s = this.getState();
    for (const cb of this.listeners) {
      cb(s);
    }
  }

  public dispose(): void {
    if (this.hintTimer) {
      clearInterval(this.hintTimer);
      this.hintTimer = null;
    }
    this.listeners = [];
  }
}
