/**
 * The guided path from an empty vault to a language model that beats counting.
 *
 * Steps finish on facts, not on order: anything the player already did while following their own
 * curiosity counts when its step comes up (see TutorialDirector.handleEvent). Steps marked
 * `celebrate` are the exception, because they exist to be read.
 */
import { TutorialStepDef } from './types.js';

/** Enough to beat the vault's own bigram table (measured: 174k tokens, 10 of 10 seeds). */
export const CROSSOVER_TOKENS = 150_000;

export const TUTORIAL_STEPS: TutorialStepDef[] = [
  { id: 'arrival', section: 'harvest', title: 'Arrival', target: 'nearest-page', completeOn: 'player_moved' },
  {
    id: 'first_harvest', section: 'harvest', title: 'Your first pages', target: 'nearest-page',
    completeOn: 'shard_harvested', when: (p) => p.keptPages >= 3
  },
  { id: 'lens_inspect', section: 'cleaning', title: 'The Lens', target: 'nearest-page', completeOn: 'lens_scanned' },
  {
    id: 'tutorial_cache_sweep', section: 'cleaning', title: 'The Sweep Net', target: 'starter-cache',
    completeOn: 'cache_swept', when: (p) => p.pages > 0
  },
  { id: 'discard_bad_page', section: 'cleaning', title: 'Throwing pages away', completeOn: 'shard_discarded' },
  { id: 'open_workbench', section: 'workbench', title: 'The Workbench', completeOn: 'workbench_opened' },
  { id: 'connect_nodes', section: 'workbench', title: 'Inside the pipeline', completeOn: 'node_inspected' },
  {
    id: 'tokenizer_demo', section: 'workbench', title: 'Numbers, not letters',
    completeOn: 'node_inspected', when: (p) => p.kind === 'tokenizer'
  },
  { id: 'first_run', section: 'training', title: 'First light', completeOn: 'training_started' },
  { id: 'camp_watch', section: 'training', title: 'By the fire', completeOn: ['loss_improved', 'divergence_observed'] },
  { id: 'model_ready', section: 'training', title: 'It is learning', completeOn: 'model_trained' },
  { id: 'evaluator_inspection', section: 'evaluation', title: 'First words', target: 'oracle', completeOn: 'model_prompted' },
  { id: 'reward_unlocked', section: 'evaluation', title: 'Your own model', completeOn: 'codex_opened', celebrate: true },
  { id: 'fen_beacon', section: 'loom', title: 'North-west, to the Fen', target: 'loom', completeOn: 'fen_arrived' },
  {
    id: 'fen_harvest_150k', section: 'loom', title: 'A bigger vault', target: 'nearest-page',
    completeOn: 'shard_harvested', when: (p) => p.tokens >= CROSSOVER_TOKENS
  },
  {
    id: 'loom_build_bigram', section: 'loom', title: 'Counting pairs', target: 'loom',
    completeOn: 'loom_bigram_beaten', when: (p) => p.loss < p.unigramLoss
  },
  { id: 'loom_unseen_context', section: 'loom', title: 'The frayed thread', target: 'loom', completeOn: 'loom_context_frayed' },
  {
    id: 'workbench_train_scout', section: 'loom', title: 'Beat the Loom',
    completeOn: 'model_trained', when: (p) => p.bestValLoss < p.bigramLoss && p.tokens >= CROSSOVER_TOKENS * 0.8
  },
  { id: 'fen_observatory_unlocked', section: 'loom', title: 'Look inside', completeOn: 'observatory_entered', celebrate: true },
  { id: 'mine_arrival', section: 'mines', title: 'The Data Mines', target: 'mine', completeOn: 'mine_visited' },
  { id: 'mine_crystal', section: 'mines', title: 'Text as crystals', target: 'mine', completeOn: 'crystal_mined' },
  { id: 'refine_crystals', section: 'mines', title: 'The Refinery', target: 'refinery', completeOn: 'refinery_run' },
  { id: 'forge_tokenizer', section: 'mines', title: 'The Tokenizer Forge', target: 'forge', completeOn: 'tokenizer_forged' },
  { id: 'reactor_practice', section: 'mines', title: 'Looking back', target: 'reactor', completeOn: 'reactor_practiced' },
  { id: 'ghost_hunt', section: 'mines', title: 'Hallucination ghosts', target: 'ghost', completeOn: ['ghost_banished', 'mines_clear'] },
  { id: 'sprint_run', section: 'rig', title: 'A Sprint', completeOn: 'sprint_started' },
  { id: 'rig_cool', section: 'rig', title: 'Keep the rig cool', completeOn: 'rig_tended' },
  { id: 'door_xray', section: 'rig', title: 'The Sentence Door', target: 'door', completeOn: 'goggles_used' }
];
