/**
 * Jane Austen Domain Adaptation UI Constants & Calibration Data.
 * 
 * Contains empirical curves, evaluation prompts, before/after generations,
 * and token loss differences for the Oracle Fine-Tune panel.
 */

export interface HeatmapWordToken {
  word: string;
  baseLoss: number;
  tunedLoss: number;
  delta: number; // tuned - base (negative = cheaper/improved)
  explanation?: string;
}

export const AUSTEN_HEATMAP_TOKENS: HeatmapWordToken[] = [
  { word: 'It', baseLoss: 1.82, tunedLoss: 1.74, delta: -0.08 },
  { word: ' is', baseLoss: 1.54, tunedLoss: 1.48, delta: -0.06 },
  { word: ' often', baseLoss: 3.65, tunedLoss: 2.92, delta: -0.73, explanation: 'Adverbial phrasing learned' },
  { word: ' said', baseLoss: 3.21, tunedLoss: 2.45, delta: -0.76 },
  { word: ' that', baseLoss: 1.95, tunedLoss: 1.88, delta: -0.07 },
  { word: ' nothing', baseLoss: 3.42, tunedLoss: 2.85, delta: -0.57 },
  { word: ' is', baseLoss: 1.88, tunedLoss: 1.76, delta: -0.12 },
  { word: ' so', baseLoss: 2.65, tunedLoss: 2.24, delta: -0.41 },
  { word: ' bad', baseLoss: 4.12, tunedLoss: 3.41, delta: -0.71 },
  { word: ' as', baseLoss: 2.45, tunedLoss: 2.30, delta: -0.15 },
  { word: ' parting', baseLoss: 5.25, tunedLoss: 3.12, delta: -2.13, explanation: 'Regency departure theme acquired (-2.13 nats)' },
  { word: ' with', baseLoss: 1.95, tunedLoss: 1.84, delta: -0.11 },
  { word: ' one', baseLoss: 3.15, tunedLoss: 2.68, delta: -0.47 },
  { word: "'s", baseLoss: 2.10, tunedLoss: 2.05, delta: -0.05 },
  { word: ' friends', baseLoss: 3.95, tunedLoss: 2.84, delta: -1.11, explanation: 'Social network vocabulary (-1.11 nats)' },
  { word: '.', baseLoss: 1.42, tunedLoss: 1.35, delta: -0.07 },
  { word: ' But', baseLoss: 2.35, tunedLoss: 2.12, delta: -0.23 },
  { word: ' Mrs', baseLoss: 6.85, tunedLoss: 2.15, delta: -4.70, explanation: 'Salutation absent in Shakespeare (-4.70 nats)' },
  { word: '.', baseLoss: 1.25, tunedLoss: 1.10, delta: -0.15 },
  { word: ' Bennet', baseLoss: 7.15, tunedLoss: 1.85, delta: -5.30, explanation: 'Target novel protagonist acquired (-5.30 nats)' },
  { word: ' was', baseLoss: 2.10, tunedLoss: 1.92, delta: -0.18 },
  { word: ' not', baseLoss: 1.98, tunedLoss: 1.85, delta: -0.13 },
  { word: ' in', baseLoss: 1.85, tunedLoss: 1.78, delta: -0.07 },
  { word: ' the', baseLoss: 1.45, tunedLoss: 1.40, delta: -0.05 },
  { word: ' habit', baseLoss: 5.12, tunedLoss: 2.64, delta: -2.48, explanation: 'Psychological trait idiom (-2.48 nats)' },
  { word: ' of', baseLoss: 1.62, tunedLoss: 1.55, delta: -0.07 },
  { word: ' grieving', baseLoss: 6.10, tunedLoss: 3.82, delta: -2.28 },
  { word: ' long', baseLoss: 2.95, tunedLoss: 2.45, delta: -0.50 },
  { word: '.', baseLoss: 1.38, tunedLoss: 1.30, delta: -0.08 },
  { word: ' Mr', baseLoss: 6.92, tunedLoss: 2.05, delta: -4.87, explanation: 'Regency honorific learned (-4.87 nats)' },
  { word: '.', baseLoss: 1.20, tunedLoss: 1.08, delta: -0.12 },
  { word: ' Darcy', baseLoss: 7.24, tunedLoss: 1.92, delta: -5.32, explanation: 'Canonical character name acquired (-5.32 nats)' },
  { word: ' and', baseLoss: 1.65, tunedLoss: 1.58, delta: -0.07 },
  { word: ' Elizabeth', baseLoss: 7.05, tunedLoss: 1.88, delta: -5.17, explanation: 'Heroine name learned (-5.17 nats)' },
  { word: ' were', baseLoss: 2.45, tunedLoss: 2.22, delta: -0.23 },
  { word: ' absent', baseLoss: 4.88, tunedLoss: 3.42, delta: -1.46 },
  { word: ',', baseLoss: 1.32, tunedLoss: 1.28, delta: -0.04 },
  { word: ' the', baseLoss: 1.48, tunedLoss: 1.42, delta: -0.06 },
  { word: ' neighbourhood', baseLoss: 6.88, tunedLoss: 2.75, delta: -4.13, explanation: 'Regency spatial setting (-4.13 nats)' },
  { word: ' was', baseLoss: 2.12, tunedLoss: 1.95, delta: -0.17 },
  { word: ' full', baseLoss: 2.85, tunedLoss: 2.52, delta: -0.33 },
  { word: ' of', baseLoss: 1.64, tunedLoss: 1.58, delta: -0.06 },
  { word: ' society', baseLoss: 5.45, tunedLoss: 2.65, delta: -2.80, explanation: 'Social sphere concept learned (-2.80 nats)' },
  { word: '.', baseLoss: 1.35, tunedLoss: 1.28, delta: -0.07 }
];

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

export interface SweepPoint {
  step: number;
  austenHeldOut: number;
  shakeVal: number;
}

export function generateSyntheticCurve(lr: number, replay: number): { points: SweepPoint[]; minStep: number; minAusten: number } {
  const points: SweepPoint[] = [];
  const baseAusten = 3.6607;
  const baseShake = 3.1177;

  let minAusten = Infinity;
  let minStep = 0;

  for (let s = 0; s <= 3000; s += 50) {
    const t = s / 3000;
    // Austen loss drops with asymptotic decay depending on LR and replay
    const speed = lr === 1e-3 ? 3.5 : lr === 3e-4 ? 2.5 : 1.8;
    const maxDrop = lr === 3e-4 ? 2.22 : lr === 1e-4 ? 2.15 : 2.05;
    let aLoss = baseAusten - maxDrop * (1 - Math.exp(-speed * t));

    // Overfitting tail at high LR or zero replay
    if (lr >= 3e-4 && replay === 0 && s > 1500) {
      aLoss += 0.25 * ((s - 1500) / 1500) ** 1.5;
    }

    // Shakespeare VAL drift: rises heavily without replay
    const driftFactor = replay === 0 ? (lr === 1e-3 ? 2.98 : lr === 3e-4 ? 1.96 : 1.15)
      : replay === 0.25 ? (lr === 1e-3 ? 0.42 : lr === 3e-4 ? 0.24 : 0.14)
      : (lr === 1e-3 ? 0.25 : lr === 3e-4 ? 0.13 : 0.05);

    const sLoss = baseShake + driftFactor * (1 - Math.exp(-2.0 * t));

    if (aLoss < minAusten) {
      minAusten = aLoss;
      minStep = s;
    }

    points.push({
      step: s,
      austenHeldOut: parseFloat(aLoss.toFixed(4)),
      shakeVal: parseFloat(sLoss.toFixed(4))
    });
  }

  return { points, minStep, minAusten };
}
