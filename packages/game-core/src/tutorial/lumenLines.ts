/**
 * Lumen's dialogue lines, hints, and feedback messages.
 * Formatted for easy editing and localization.
 * Strict rules:
 * - Never more than two short sentences.
 * - Tone: calm, curious, never condescending.
 * - Max 14 words per line.
 */

export interface LumenLine {
  text: string;
  subtext?: string;
  hint?: string;
}

export const LUMEN_DIALOGUE: Record<string, LumenLine> = {
  arrival: {
    text: 'This world is made of words. Look down across the meadow to see them glow.',
    subtext: 'Move with {KEY_MOVE} and steer your gaze with the mouse.',
    hint: 'Gently explore the quiet ridge. The glowing pages rest in the tall grass ahead.'
  },

  first_harvest: {
    text: 'Gather three nearby pages from the ground. Hold {KEY_HARVEST} to draw the text into your ledger.',
    subtext: 'Each page carries fragments of human thought.',
    hint: 'Step close to any illuminated page and hold {KEY_HARVEST} until the light gathers.'
  },

  lens_inspect: {
    text: 'Press {KEY_LENS} to inspect your findings through the Lens.',
    subtext: 'One page is clean; the other is repeated boilerplate markup.',
    hint: 'Hold {KEY_LENS} to reveal the quality score, repetition rate, and vocabulary distribution.'
  },

  discard_bad_page: {
    text: 'Notice the synthetic repetition in the boilerplate page. Discard it from your vault.',
    subtext: 'Models absorb whatever they read—including noise.',
    hint: 'Select the repetitive boilerplate shard and choose Discard to keep your ledger pristine.'
  },

  tutorial_cache_sweep: {
    text: 'A hidden cache rests ahead. Use the Sweep Net with a simple Lens filter to collect it cleanly.',
    subtext: 'Sixty pages ready for gathering in a single breath.',
    hint: 'Adjust the non-alphabetic slider to filter noise, then sweep the cache into your vault.'
  },

  open_workbench: {
    text: 'Your vault holds enough words. Open the Workbench with {KEY_WORKBENCH} to assemble the pipeline.',
    subtext: 'Here, raw text transforms into living weights.',
    hint: 'Press {KEY_WORKBENCH} or interact with any world terminal to enter the Workbench.'
  },

  connect_nodes: {
    text: 'Six nodes form the architecture. Connect them in order from Dataset to Evaluator.',
    subtext: 'Dataset, Cleaner, Tokenizer, Model, Trainer, and Evaluator.',
    hint: 'Drag cables between the matching ports to complete the pipeline.'
  },

  tokenizer_demo: {
    text: 'Inspect the Tokenizer. Leading spaces attach to pieces, turning words into numbered IDs.',
    subtext: 'Type any thought into the inspection box to watch it fragment into token IDs.',
    hint: 'Click the Tokenizer node to view the Byte-Pair vocabulary split in real time.'
  },

  first_run_risky: {
    text: 'Let us ignite the first training run. The initial setting is daring.',
    subtext: 'Enter the Camp retreat and watch the fire kindle.',
    hint: 'Click Start Training and take a seat by the campfire to observe the loss.'
  },

  camp_mentors_note: {
    text: 'The lantern flickered low as the learning rate (1e-4) made sluggish progress across the landscape.',
    subtext: 'Read the Mentor’s Note on the board for the diagnosed remedy.',
    hint: 'Open the Mentor’s Note finding: increase the learning rate to 0.003 for healthy descent.'
  },

  apply_fix_retrain: {
    text: 'Apply the suggested learning rate (0.003) and reignite the run.',
    subtext: 'Watch the loss descend swiftly as the scroll turns from random noise into frequent words.',
    hint: 'Click Apply Fix or set the learning rate to 0.003, then restart the training run.'
  },

  evaluator_inspection: {
    text: 'Listen to what the fledgling model has learned. Prompt it with a short sentence.',
    subtext: 'It learned which words are common, not how they fit together.',
    hint: 'Generate samples to inspect its frequent-word soup before grammar forms.'
  },

  reward_unlocked: {
    text: 'Your model surpassed the unigram baseline (5.758): it learned common words.',
    subtext: 'Region 1 holds the bigram gate—the true beginning of syntax and grammar.',
    hint: 'Press {KEY_CODEX} anytime to study the Codex, or follow the beacon into Region 1.'
  },

  mentor_checkpoint_safety: {
    text: 'The mathematical currents can be treacherous. I have brought a tuned checkpoint for you.',
    subtext: 'Accept this gift whenever you wish to proceed forward smoothly.',
    hint: 'Click Claim Checkpoint to load Lumen’s verified model weights.'
  },

  fen_beacon: {
    text: 'A beacon flickers north toward the Fen. A mechanical Loom rests among the dark reeds.',
    subtext: 'Follow the light column to discover count-based language modeling.',
    hint: 'Head northwest toward the beacon coordinates [-180, -120] to find the Loom.'
  },

  fen_harvest_150k: {
    text: 'Collect at least 150,000 clean tokens using your Lens rules to feed the Loom.',
    subtext: 'N-grams demand vast corpora: counts vanish without sufficient volume.',
    hint: 'Sweep shards in the Fen while filtering out boilerplate and noise with the Lens.'
  },

  loom_build_bigram: {
    text: 'Weave your vault into a bigram model. Surpass the unigram baseline to master token pairs.',
    subtext: 'Adjacent tokens form syntax, lowering cross-entropy loss well below unigram frequency tables.',
    hint: 'Select Bigram (N=2) in the Loom and click Weave to evaluate on validation text.'
  },

  loom_unseen_context: {
    text: 'Test the trigram on a novel sequence. Watch the thread fray when counts vanish.',
    subtext: 'Discrete tables cannot bridge unseen combinations—they must fall back to lower orders.',
    hint: 'Type an unusual three-word prompt into the Loom to observe backoff and thread fraying.'
  },

  workbench_train_scout: {
    text: 'Where counts fray, neural vectors bridge. Train Scout for 1,500 steps to beat the bigram baseline from your vault.',
    subtext: 'Validation checks every 125 steps, and the best checkpoint is saved automatically. Watch your vault’s live KN bigram gate and KN trigram bonus line on the Camp Slate.',
    hint: 'Open the Workbench with {KEY_WORKBENCH} and train Scout to beat your vault’s KN bigram gate.'
  },

  workbench_scout_bonus: {
    text: 'Extraordinary. Your Scout surpassed the trigram baseline—a feat rare even in the high archives.',
    subtext: 'Continuous representations defeated discrete counts across both pairwise and triadic combinations.',
    hint: 'Proceed to the Observatory to witness your model’s attention streams in full resonance.'
  },

  camp_training_tip: {
    text: 'Rest by the fire at Camp. Train your model in peace while ambient night sounds drift by.',
    subtext: 'The best checkpoint is preserved automatically whenever validation improves.',
    hint: 'Press {KEY_CAMP} or visit Camp to train under the stars with live validation tracking.'
  },

  fen_observatory_unlocked: {
    text: 'The Fen Observatory stands open. Vault Tier II unlocked for deeper exploration.',
    subtext: 'Observe attention heads routing information across continuous space.',
    hint: 'Press {KEY_OBSERVATORY} or enter the Observatory to inspect the neural model.'
  }
};

/**
 * Returns dynamic Mentor/Lumen line reflecting exact observed finding ID and real numbers.
 */
export function getCampMentorsNoteLine(findingId?: string, loss?: number, lr?: number, step?: number): LumenLine {
  if (findingId === 'overfit' || findingId === 'overfitting') {
    const valRiseStr = loss !== undefined ? `+${loss.toFixed(3)}` : '+0.05';
    return {
      text: `The validation loss climbed while training loss fell. The model began memorizing passages instead of learning general grammar.`,
      subtext: `Finding: [${findingId}] at step ${step ?? 750} (val rose by ${valRiseStr}). Read the Mentor’s Note on the board.`,
      hint: 'Click "Restore Best Checkpoint" on the Mentor’s Note to rewind weights to the point of lowest validation loss.'
    };
  }
  if (findingId === 'slow-progress') {
    const curLoss = loss ?? 6.499;
    const curStep = step ?? 150;
    const curLR = lr ?? 0.0001;
    const lossDrop = Math.max(0, 6.931 - curLoss).toFixed(3);
    const unigramGap = Math.max(0, curLoss - 5.758).toFixed(3);
    const lrStr = curLR.toExponential(1);
    return {
      text: `At learning rate ${lrStr}, the loss dropped by ${lossDrop} over ${curStep} steps to ${curLoss.toFixed(3)}, still ${unigramGap} above the unigram baseline.`,
      subtext: `Finding: [slow-progress] at step ${curStep} (LR: ${lrStr}). Read the Mentor’s Note on the board.`,
      hint: 'Adjust learning rate to 0.003 on the Workbench to reach the unigram baseline in time.'
    };
  }
  if (findingId === 'stall') {
    const curLoss = loss ?? 6.820;
    const curStep = step ?? 150;
    const curLR = lr ?? 0.00003;
    const lossDelta = Math.abs(6.931 - curLoss).toFixed(3);
    const lrStr = curLR.toExponential(1);
    return {
      text: `At learning rate ${lrStr}, the loss only moved by ${lossDelta} over ${curStep} steps to ${curLoss.toFixed(3)}. Progress is insufficient to escape initial loss.`,
      subtext: `Finding: [stall] at step ${curStep} (LR: ${lrStr}). Read the Mentor’s Note on the board.`,
      hint: 'The learning rate is too low to escape initial loss. Increase learning rate on the Workbench.'
    };
  }
  const lossStr = loss !== undefined && isFinite(loss) ? loss.toFixed(2) : 'numerical bound';
  const lrStr = lr !== undefined ? lr.toString() : '0.10';
  return {
    text: `The lantern flared as learning rate ${lrStr} drove loss to ${lossStr}. Parameter updates destabilized.`,
    subtext: `Finding: [${findingId || 'lr-too-high'}] at step ${step ?? 25}. Read the board note for the remedy.`,
    hint: 'Open the Mentor’s Note finding: reduce learning rate to 0.003 to stabilize gradient descent.'
  };
}

export interface Beat5RunMetrics {
  bestVal: number;
  bestStep: number;
  finalVal: number;
  vaultBigram: number;
  vaultTrigram: number;
  vaultTokens?: number;
}

/**
 * Computes Lumen's Beat 5 completion dialogue strictly from the measured run metrics
 * (never hardcoded strings). Gate = player's vault KN bigram; trigram shown as live bonus.
 */
export function formatBeat5LumenLine(m: Beat5RunMetrics): LumenLine {
  const bigramGap = m.vaultBigram - m.bestVal;
  const trigramDelta = m.bestVal - m.vaultTrigram;
  const tailRise = m.finalVal - m.bestVal;
  const passedGate = m.bestVal < m.vaultBigram;
  const beatTrigram = m.bestVal < m.vaultTrigram;

  const trigramClause = beatTrigram
    ? `surpassed your vault’s KN trigram (${m.vaultTrigram.toFixed(3)}) by ${Math.abs(trigramDelta).toFixed(3)} nats`
    : `came within ${trigramDelta.toFixed(3)} nats of your vault’s KN trigram (${m.vaultTrigram.toFixed(3)})`;

  const tailClause =
    tailRise > 0.005
      ? `After the best checkpoint at step ${m.bestStep}, validation rose +${tailRise.toFixed(3)} nats to ${m.finalVal.toFixed(3)} as the finite vault began to overfit.`
      : `Validation reached its best value at step ${m.bestStep} (final ${m.finalVal.toFixed(3)}).`;

  if (passedGate) {
    return {
      text: `Scout reached ${m.bestVal.toFixed(3)} nats/tok at step ${m.bestStep}, beating your vault’s KN bigram gate (${m.vaultBigram.toFixed(3)}) by ${bigramGap.toFixed(3)} nats and ${trigramClause}.`,
      subtext: tailClause,
      hint: beatTrigram
        ? 'Both the bigram gate and trigram bonus line fell. Proceed to the Observatory.'
        : 'Bigram gate cleared. Collect more diverse pages or inspect attention heads in the Observatory.'
    };
  }

  return {
    text: `Scout reached ${m.bestVal.toFixed(3)} nats/tok at step ${m.bestStep}, still ${Math.abs(bigramGap).toFixed(3)} nats above your vault’s KN bigram gate (${m.vaultBigram.toFixed(3)}).`,
    subtext: tailClause,
    hint: 'Harvest cleaner pages or restore the best checkpoint before retrying Beat 5.'
  };
}

/**
 * Computes a single-line Codex summary for Beat 5 strictly from measured numbers.
 */
export function formatBeat5CodexSummary(m: Beat5RunMetrics): string {
  const bigramGap = m.vaultBigram - m.bestVal;
  const trigramDelta = m.bestVal - m.vaultTrigram;
  const trigramText =
    trigramDelta <= 0
      ? `beat vault KN trigram (${m.vaultTrigram.toFixed(4)}) by ${Math.abs(trigramDelta).toFixed(4)} nats`
      : `within ${trigramDelta.toFixed(4)} nats of vault KN trigram (${m.vaultTrigram.toFixed(4)})`;
  const tokLabel = m.vaultTokens ? `${m.vaultTokens.toLocaleString()}-token vault` : 'player vault';
  return `On ${tokLabel}: Scout best val ${m.bestVal.toFixed(4)} @ step ${m.bestStep} (final ${m.finalVal.toFixed(4)}) — ${
    bigramGap > 0
      ? `beat vault KN bigram (${m.vaultBigram.toFixed(4)}) by ${bigramGap.toFixed(4)} nats`
      : `${Math.abs(bigramGap).toFixed(4)} nats above vault KN bigram (${m.vaultBigram.toFixed(4)})`
  }, ${trigramText}.`;
}
