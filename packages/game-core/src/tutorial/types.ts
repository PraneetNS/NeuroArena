/**
 * Tutorial Director and Lumen Companion Data-Driven Types.
 */

export type TutorialStepId =
  | 'arrival'
  | 'first_harvest'
  | 'lens_inspect'
  | 'discard_bad_page'
  | 'tutorial_cache_sweep'
  | 'open_workbench'
  | 'connect_nodes'
  | 'tokenizer_demo'
  | 'first_run'
  | 'camp_watch'
  | 'model_ready'
  | 'evaluator_inspection'
  | 'reward_unlocked'
  | 'fen_beacon'
  | 'fen_harvest_150k'
  | 'loom_build_bigram'
  | 'loom_unseen_context'
  | 'workbench_train_scout'
  | 'fen_observatory_unlocked'
  | 'mine_arrival'
  | 'mine_crystal'
  | 'refine_crystals'
  | 'forge_tokenizer'
  | 'reactor_practice'
  | 'ghost_hunt'
  | 'sprint_run'
  | 'rig_cool'
  | 'door_xray';

export type TutorialSectionId = 'harvest' | 'cleaning' | 'workbench' | 'training' | 'evaluation' | 'loom' | 'mines' | 'rig';

/** Where Lumen points while a step is active; the game resolves it to a live world position. */
export type TutorialTarget = 'nearest-page' | 'starter-cache' | 'oracle' | 'loom' | 'mine' | 'refinery' | 'forge' | 'reactor' | 'ghost' | 'door';

export type TutorialEventType =
  | 'player_moved'
  | 'shard_harvested'
  | 'lens_scanned'
  | 'shard_discarded'
  | 'cache_swept'
  | 'workbench_opened'
  | 'node_inspected'
  | 'training_started'
  | 'loss_improved'
  | 'divergence_observed'
  | 'model_trained'
  | 'model_prompted'
  | 'codex_opened'
  | 'fen_arrived'
  | 'loom_opened'
  | 'loom_bigram_beaten'
  | 'loom_context_frayed'
  | 'observatory_entered'
  | 'mine_visited'
  | 'crystal_mined'
  | 'refinery_run'
  | 'tokenizer_forged'
  | 'reactor_practiced'
  | 'ghost_banished'
  | 'mines_clear'
  | 'sprint_started'
  | 'rig_tended'
  | 'goggles_used';

export interface TutorialEvent {
  type: TutorialEventType;
  payload?: Record<string, any>;
}

export interface TutorialStepDef {
  id: TutorialStepId;
  section: TutorialSectionId;
  title: string;
  target?: TutorialTarget;
  completeOn: TutorialEventType | TutorialEventType[];
  /** Extra condition on the event's payload. */
  when?: (payload: Record<string, any>) => boolean;
  /** Must be reached and read; doing it earlier does not count. */
  celebrate?: boolean;
}

export interface TutorialProgress {
  currentStepId: TutorialStepId;
  completedStepIds: TutorialStepId[];
  finished: boolean;
}

export interface StepTelemetryEntry {
  stepId: TutorialStepId;
  startedAt: number;
  completedAt?: number;
  durationSec: number;
  stalled: boolean;
  stallSeconds: number;
  attempts: number;
}

export interface TutorialTelemetrySession {
  sessionId: string;
  startedAt: number;
  completedAt?: number;
  totalDurationSec: number;
  completedSteps: StepTelemetryEntry[];
  stalledStepsCount: number;
  oracleCommunesCount?: number;
  oracleTokensGenerated?: number;
  oracleBranchesForked?: number;
  samplingAdjustmentsCount?: number;
  minPAdjustmentsCount?: number;
  lastMinPSetting?: number;
  oracleTotalLatencyMs?: number;
  oracleMaxBranchDepth?: number;
  oracleAverageSurprise?: number;
  oracleSurpriseSamplesCount?: number;
  hardwareSummary?: string;
}

export interface TutorialState {
  currentStepIndex: number;
  currentStep: TutorialStepDef;
  progress: TutorialProgress;
  activeMentorText: string;
  activeHintText?: string;
  isHintActive: boolean;
  activeSubtitles: string;
  lumenMood: 'calm' | 'guiding' | 'alert' | 'success';
  target?: TutorialTarget;
  totalSteps: number;
  isReplaying: boolean;
}

export interface AccessibilitySettings {
  subtitleSize: 'small' | 'medium' | 'large';
  reducedMotion: boolean;
  deviceType: 'keyboard' | 'gamepad';
}
