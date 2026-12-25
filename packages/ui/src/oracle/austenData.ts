/**
 * Jane Austen Domain Adaptation UI Constants & Calibration Data.
 * 
 * Recorded sweep results and before/after generations for the Oracle's adaptation tab.
 * Per-token losses live in austenHeatmap.generated.ts.
 */

export interface BeforeAfterPair {
  prompt: string;
  sourceChapter: string;
  baseElder: string;
  adaptedElder: string;
  notes: string;
}

export const CANONICAL_AUSTEN_COMPARISONS: BeforeAfterPair[] = [
  {
    prompt: 'HAMLET.\nTo be, or not to be:',
    sourceChapter: 'Shakespeare Prompt (General VAL check)',
    baseElder: '’Tis not the betters, for all the coals are\nThat sightless senses of their fame. Present!\n\nFENTON.\nI’ll do’t.\n\nFABIAN.\nA wind or hither, and I’ll run away.',
    adaptedElder: '’Tis not the work, it should be full of less.\n\nJULIET.\nWhy, I am sensible, but the subject\nIs like the sense of the people’s pity;\nWhich, for the family, the benefit which he sought,',
    notes: 'Measured directly from canonical Elder-H (SHA-256 2546232a) and Austen-adapted (100 steps, 25% replay, SHA-256 b473198a), 0 \\r characters. Replay preserves Shakespearean dramatic turns (+0.0923 GenVAL drift).'
  },
  {
    prompt: 'It is a truth universally acknowledged, that a single man in possession of a good fortune,',
    sourceChapter: 'Pride and Prejudice (Austen Domain Prompt)',
    baseElder: 'thou tempering a bawd of me.\n\nPISTOL.\nTheir cabinet, my drowsy-coil. And I think thou wouldst do\nhimself beards battle; for that art thou born, or else to do.',
    adaptedElder: 'afterducement, and his own discovery of the fiend.”\n\n“How should you count her overmortune her, she looked it,”\nhe was _tii_ that my own conscience hath recoiled to be',
    notes: 'Base clean Elder-H immediately switches into Shakespearean speaker tags (PISTOL.); 100-step 25% replay shifts toward prose dialogue punctuation while holding General VAL drift <= +0.10.'
  },
  {
    prompt: 'ANTONY.\nLet Rome in Tiber melt, and the wide arch',
    sourceChapter: 'Antony and Cleopatra (Held-Out General VAL)',
    baseElder: ' to hunt—\n\n[_Exeunt._]\n\n\n\n\nACT II\n\nSCENE I. Athens. A street in Achbody’s house.\n\n\nEnter Othello, Pistol, Oxford, Goneril...',
    adaptedElder: ' be i’ the general’s counterfeits,\nand I was to do him. Stay, where was a fool...',
    notes: 'Measured directly from splitId shakespeare-4play-v2 checkpoints (0% overlap with Antony & Cleopatra).'
  }
];

export interface MeasuredAustenCell {
  lr: number;
  steps: number;
  replayPct: number;
  austenHeldTok: number;
  austenHeldChar: number;
  austenTuneTok: number;
  shakeGenValTok: number;
  genValDrift: number;
  passes: boolean;
  logPath: string;
}

export const CANONICAL_AUSTEN_6CELLS: MeasuredAustenCell[] = [
  { lr: 3e-4, steps: 100, replayPct: 0, austenHeldTok: 2.9804, austenHeldChar: 1.2127, austenTuneTok: 2.8808, shakeGenValTok: 3.4123, genValDrift: 0.2946, passes: false, logPath: 'docs/results/runs/logs/austen_canonical_lr3e-4_steps100_replay0.jsonl' },
  { lr: 3e-4, steps: 300, replayPct: 0, austenHeldTok: 2.8146, austenHeldChar: 1.1453, austenTuneTok: 2.6525, shakeGenValTok: 3.6249, genValDrift: 0.5072, passes: false, logPath: 'docs/results/runs/logs/austen_canonical_lr3e-4_steps300_replay0.jsonl' },
  { lr: 3e-4, steps: 1000, replayPct: 0, austenHeldTok: 2.6915, austenHeldChar: 1.0952, austenTuneTok: 2.3972, shakeGenValTok: 3.9871, genValDrift: 0.8693, passes: false, logPath: 'docs/results/runs/logs/austen_canonical_lr3e-4_steps1000_replay0.jsonl' },
  { lr: 3e-4, steps: 100, replayPct: 25, austenHeldTok: 3.0445, austenHeldChar: 1.2388, austenTuneTok: 2.9582, shakeGenValTok: 3.2100, genValDrift: 0.0923, passes: true, logPath: 'docs/results/runs/logs/austen_canonical_lr3e-4_steps100_replay25.jsonl' },
  { lr: 3e-4, steps: 300, replayPct: 25, austenHeldTok: 2.8744, austenHeldChar: 1.1696, austenTuneTok: 2.7348, shakeGenValTok: 3.2471, genValDrift: 0.1293, passes: false, logPath: 'docs/results/runs/logs/austen_canonical_lr3e-4_steps300_replay25.jsonl' },
  { lr: 3e-4, steps: 1000, replayPct: 25, austenHeldTok: 2.7296, austenHeldChar: 1.1107, austenTuneTok: 2.4997, shakeGenValTok: 3.2913, genValDrift: 0.1736, passes: false, logPath: 'docs/results/runs/logs/austen_canonical_lr3e-4_steps1000_replay25.jsonl' }
];
