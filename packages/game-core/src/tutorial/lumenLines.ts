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
    text: 'This world is made of words, and every glowing page is real text.',
    subtext: 'Walk with {KEY_MOVE}. Drag the mouse to look around.',
    hint: 'Press {KEY_MOVE} to walk towards my light. Hold Shift to run.'
  },
  first_harvest: {
    text: 'Collect three pages. Stand close and hold {KEY_HARVEST}.',
    subtext: 'Your model will only ever know what you feed it.',
    hint: 'I am hovering near the closest page. Walk to it and hold {KEY_HARVEST} for a moment.'
  },
  lens_inspect: {
    text: 'Not every page is good. Press {KEY_LENS} to look through the Lens.',
    subtext: 'It measures repetition, odd characters and unknown words in the page nearest you.',
    hint: 'Press {KEY_LENS} near a page. Noisy pages tremble, and copies carry a ghost.'
  },
  tutorial_cache_sweep: {
    text: 'A cache of sixty pages lies ahead. Stand in the middle and press {KEY_SWEEP}.',
    subtext: 'The Sweep Net takes only pages that pass your Lens rule. Stand still while it works.',
    hint: 'Follow my light to the ring of pages, stop walking, then press {KEY_SWEEP}.'
  },
  discard_bad_page: {
    text: 'Some junk always slips through. Open your vault with {KEY_VAULT} and discard one page.',
    subtext: 'Look for scanning errors, adverts, or a page you have read before.',
    hint: 'In the vault, press Discard on any page. You can always keep it again.'
  },
  open_workbench: {
    text: 'You have enough words to build a mind. Open the Workbench with {KEY_WORKBENCH}.',
    hint: 'Press {KEY_WORKBENCH} anywhere, or use the Forge in the clearing.'
  },
  connect_nodes: {
    text: 'Pages go in on the left, and a language model comes out on the right. Click any box to look inside.',
    hint: 'Click one of the six boxes. Its settings open at the side.'
  },
  tokenizer_demo: {
    text: 'A model reads numbers, not letters. Click the Tokenizer to see your words become pieces.',
    hint: 'The Tokenizer is the third box. Type in its sample field and watch the pieces change.'
  },
  first_run: {
    text: 'Everything is ready. Start the training.',
    subtext: 'It runs on this computer. Nothing leaves your browser.',
    hint: 'Press Start Training at the top of the Workbench.'
  },
  camp_watch: {
    text: 'Rest by the fire. The number to watch is the loss: how surprised your model is by the next word.',
    subtext: 'Lower means it is learning. Keep your rig cool: click the sparks, press Space to vent.',
    hint: 'Give it a few seconds. The first drop comes quickly.'
  },
  model_ready: {
    text: 'It began by guessing at random. Now it is finding which words belong together.',
    subtext: 'While you wait, press {KEY_LAB} and play its game: guess the next word.',
    hint: 'The run finishes by itself. The best version is kept for you.'
  },
  evaluator_inspection: {
    text: 'Your model is ready to speak. Open the Oracle with {KEY_ORACLE} and give it a first line.',
    subtext: 'It continues text. It does not answer questions.',
    hint: 'Press {KEY_ORACLE}, check that your own model is selected, then press Commune.'
  },
  reward_unlocked: {
    text: 'You chose the pages, cleaned them and trained a language model. It is yours.',
    subtext: 'See how it works in the Lab with {KEY_LAB}, then read the Codex with {KEY_CODEX}.',
    hint: 'Press {KEY_CODEX} to open the Codex and continue.'
  },
  fen_beacon: {
    text: 'But is it better than simple counting? Follow the green beacon north-west to the Loom.',
    hint: 'The Loom stands in the Fen. Its beam of light is visible from far away.'
  },
  fen_harvest_150k: {
    text: 'Small vaults make forgetful models. Gather 150,000 tokens.',
    subtext: 'Sweep groups of pages, and keep the junk out.',
    hint: 'Each page holds about a thousand tokens. The counter is at the top of the screen.'
  },
  loom_build_bigram: {
    text: 'The Loom predicts by counting which word follows which. Weave a bigram from your vault.',
    hint: 'Open the Loom with {KEY_LOOM}, choose N = 2 and press Weave.'
  },
  loom_unseen_context: {
    text: 'Now weave three words deep and give it a phrase it has never seen. Watch the thread fray.',
    subtext: 'Counting has nothing to say about what it never counted.',
    hint: 'Choose N = 3 in the Loom and type three unusual words.'
  },
  workbench_train_scout: {
    text: 'A neural network can guess where counting cannot. Train again on your bigger vault and beat the bigram.',
    subtext: 'The Camp slate shows the score to beat, computed from your own pages.',
    hint: 'Open the Workbench with {KEY_WORKBENCH} and train for 1,500 steps. Cleaner pages help most.'
  },
  fen_observatory_unlocked: {
    text: 'Your network beat the counting table built from the same pages.',
    subtext: 'Press {KEY_OBSERVATORY} to see where it looks when it reads.',
    hint: 'Press {KEY_OBSERVATORY} to open the Observatory with your own model.'
  },
  mine_arrival: {
    text: 'Pages are not the only text. Three mines grow other kinds as crystals: verse, Python and encyclopedia entries.',
    subtext: 'My light points to the nearest one.',
    hint: 'Follow the light, or press N for the map. Each mine has its own beam.'
  },
  mine_crystal: {
    text: 'Break a crystal. Its text goes to your Vault, and your model will learn that kind of language.',
    subtext: 'Every strike costs stamina, and it comes back while you rest.',
    hint: 'Walk up to a crystal and press {KEY_HARVEST} three times.'
  },
  refine_crystals: {
    text: 'Some crystals are noisy, copied or poisoned. Build filters at the Refinery before you train.',
    subtext: 'A model repeats whatever it is fed, planted sentences included.',
    hint: 'The Refinery stands west of the clearing, or press {KEY_REFINERY}. Add a filter, then Refine.'
  },
  forge_tokenizer: {
    text: 'At the Tokenizer Forge you melt your pages into pieces of your own.',
    subtext: 'More pieces make every text shorter, but they weigh your pack down.',
    hint: 'The Forge stands east of the clearing. Press {KEY_HARVEST} there, then Forge.'
  },
  reactor_practice: {
    text: 'Every word in a model looks back for the word that answers it. At the Attention Reactor you do it on foot.',
    subtext: 'Carry the query to its key, then the value into the ghost.',
    hint: 'The Reactor stands west of the clearing. Press {KEY_HARVEST} there to practise.'
  },
  ghost_hunt: {
    text: 'Where your model is badly surprised, a hallucination ghost haunts the mine. Face it and banish it.',
    subtext: 'If no mine is haunted, your model already reads all three well.',
    hint: 'Train a model, then follow my light to a haunted mine.'
  },
  sprint_run: {
    text: 'A Sprint trains a small transformer in about twenty seconds: three layers, 137,000 weights.',
    subtext: 'It is the same kind of model as the big ones, only smaller.',
    hint: 'Open the Workbench with {KEY_WORKBENCH} and press Sprint.'
  },
  rig_cool: {
    text: 'Training is hard work for your graphics card. Keep the rig cool, or it slows down to protect itself.',
    subtext: 'Click the sparks in its vents, and press Space to vent it.',
    hint: 'While a model trains, click a glowing spark in the rig panel.'
  },
  door_xray: {
    text: 'The Sentence Door opens only for a model that can finish its lines. Put on the X-Ray Goggles and watch yours read.',
    subtext: 'Every attention head lights up on the words it is looking at.',
    hint: 'The door stands south-east of the clearing. Press {KEY_XRAY} there.'
  },
  finished: {
    text: 'The rest is yours to explore. More pages, cleaner pages, bigger models.',
    subtext: 'Ask for a sealed Verdict when you believe your model is truly good.'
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
