/**
 * Everything the game can tell the tutorial. The game and the tests both build events here, so a
 * step can never wait for a payload nobody sends.
 */
import type { TutorialEvent } from './types.js';

export const tutorialEvents = {
  moved: (): TutorialEvent => ({ type: 'player_moved' }),
  harvested: (keptPages: number, tokens: number): TutorialEvent => ({ type: 'shard_harvested', payload: { keptPages, tokens } }),
  lensUsed: (): TutorialEvent => ({ type: 'lens_scanned' }),
  discarded: (): TutorialEvent => ({ type: 'shard_discarded' }),
  swept: (pages: number, tokens: number): TutorialEvent => ({ type: 'cache_swept', payload: { pages, tokens } }),
  workbenchOpened: (): TutorialEvent => ({ type: 'workbench_opened' }),
  nodeInspected: (kind: string): TutorialEvent => ({ type: 'node_inspected', payload: { kind } }),
  trainingStarted: (): TutorialEvent => ({ type: 'training_started' }),
  lossImproved: (step: number): TutorialEvent => ({ type: 'loss_improved', payload: { step } }),
  troubleSeen: (findingId: string): TutorialEvent => ({ type: 'divergence_observed', payload: { findingId } }),
  modelTrained: (bestValLoss: number, bigramLoss: number, tokens: number): TutorialEvent => ({ type: 'model_trained', payload: { bestValLoss, bigramLoss, tokens } }),
  modelPrompted: (): TutorialEvent => ({ type: 'model_prompted' }),
  codexOpened: (): TutorialEvent => ({ type: 'codex_opened' }),
  fenReached: (): TutorialEvent => ({ type: 'fen_arrived' }),
  loomOpened: (): TutorialEvent => ({ type: 'loom_opened' }),
  bigramWoven: (loss: number, unigramLoss: number): TutorialEvent => ({ type: 'loom_bigram_beaten', payload: { loss, unigramLoss } }),
  contextFrayed: (): TutorialEvent => ({ type: 'loom_context_frayed' }),
  observatoryEntered: (): TutorialEvent => ({ type: 'observatory_entered' }),
  mineVisited: (): TutorialEvent => ({ type: 'mine_visited' }),
  crystalMined: (): TutorialEvent => ({ type: 'crystal_mined' }),
  /** The player ran at least one filter or the Deduplicator over their pages. */
  refineryRun: (): TutorialEvent => ({ type: 'refinery_run' }),
  tokenizerForged: (): TutorialEvent => ({ type: 'tokenizer_forged' }),
  reactorPracticed: (): TutorialEvent => ({ type: 'reactor_practiced' }),
  ghostBanished: (): TutorialEvent => ({ type: 'ghost_banished' }),
  /** The newest model reads every mine's text well enough that no ghost haunts it. */
  minesClear: (): TutorialEvent => ({ type: 'mines_clear' }),
  sprintStarted: (): TutorialEvent => ({ type: 'sprint_started' }),
  /** Cleared a spark or vented the rig while a model trained. */
  rigTended: (): TutorialEvent => ({ type: 'rig_tended' }),
  /** Watched a model read a lock through the X-Ray Goggles, whether or not it opened. */
  gogglesUsed: (opened: boolean): TutorialEvent => ({ type: 'goggles_used', payload: { opened } })
};
