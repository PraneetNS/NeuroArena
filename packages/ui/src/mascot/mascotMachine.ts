/**
 * What the lab robot feels, as a pure function of what happens in the game.
 *
 * Each event only updates facts ("the rig is hot", "celebrate until t"). The state is then chosen
 * from the facts by priority, and minimum hold times stop it from flickering between two of them.
 * No DOM, no clock: every call brings its own time in milliseconds.
 */

export type MascotState = 'idle' | 'curious' | 'collecting' | 'working' | 'overheating' | 'dizzy' | 'celebrating' | 'sleepy' | 'sad';

export type MascotEvent =
  /** One training report. `prevLoss` only helps on the first report after a page load. */
  | { type: 'training'; step: number; loss: number; prevLoss?: number; learningRate?: number; stepsPerSec?: number }
  | { type: 'rig'; overheated: boolean }
  /** Loss on unseen text. `best` is the best one before (or including) this check. */
  | { type: 'val'; loss: number; best?: number }
  | { type: 'finished' }
  | { type: 'failed' }
  | { type: 'tokens'; count: number }
  /** Something worth looking at: a new place, an opened tool. `line` replaces the usual remark. */
  | { type: 'curious'; line?: string }
  /** The player is there. Only wakes the robot. */
  | { type: 'active' }
  | { type: 'tick' };

/** Later wins. Trouble beats joy, joy beats routine. */
const PRIORITY: MascotState[] = ['idle', 'sleepy', 'curious', 'working', 'collecting', 'celebrating', 'overheating', 'sad', 'dizzy'];

/** Shortest time in a state before something less important may replace it: long enough to read the face. */
const HOLD: Record<MascotState, number> = {
  idle: 0, sleepy: 0, curious: 1800, working: 1200, collecting: 1100, celebrating: 2600, overheating: 2500, sad: 3000, dizzy: 3000
};
/** Something more important waits only this long, so two events in one frame still show one clean change. */
const URGENT_HOLD = 350;

export const LIMITS = {
  /** The training diagnostics call 0.02 extreme for these small models. The gap to 0.015 keeps a slowly falling schedule from toggling it. */
  hotRate: 0.02, coolRate: 0.015,
  /** Fast average over slow average. Batch noise is around 10%, so 25% above for 3 reports in a row is a real climb. */
  spikeUp: 1.25, spikeDown: 1.1, spikeReports: 3,
  /** The core turns green when the loss is under 60% of where the run began, and back above 66%. */
  lowUnder: 0.6, lowOver: 0.66,
  /** Celebrate unseen-text loss only when it is 8% better than at the last party, and not more often than this. */
  realGain: 0.92, partyEvery: 12_000,
  /** No report for this long means training is paused or over. CPU training can take a second or more per step. */
  trainingSilence: 5000,
  sleepAfter: 75_000
} as const;

export interface Speech { id: number; text: string; until: number }

export interface Mascot {
  state: MascotState;
  since: number;
  /** 0..1, how fast training runs. In steps of 0.1, so animations are not retimed on every report. */
  energy: number;
  lowLoss: boolean;
  speech: Speech | null;

  // Facts
  rigHot: boolean;
  rateHot: boolean;
  spikeHot: boolean;
  spikeCount: number;
  step: number;
  fast: number | null;
  slow: number | null;
  firstLoss: number;
  partyLoss: number | null;
  bestLoss: number;
  trainingUntil: number;
  collectingUntil: number;
  curiousUntil: number;
  partyUntil: number;
  nextParty: number;
  sadUntil: number;
  dizzyUntil: number;
  lastActive: number;
  curiousLine?: string;
  finishedParty: boolean;
  spoken: number;
  lastSpoke: Partial<Record<MascotState, number>>;
}

export const newMascot = (now = 0): Mascot => ({
  state: 'idle', since: now, energy: 0, lowLoss: false, speech: null,
  rigHot: false, rateHot: false, spikeHot: false, spikeCount: 0, step: -1, fast: null, slow: null, firstLoss: 0,
  partyLoss: null, bestLoss: Infinity, trainingUntil: 0, collectingUntil: 0, curiousUntil: 0, partyUntil: 0, nextParty: 0,
  sadUntil: 0, dizzyUntil: 0, lastActive: now, finishedParty: false, spoken: 0, lastSpoke: {}
});

/** A new or ended run starts with a clean slate, but the rig keeps its temperature. */
const freshRun = { rateHot: false, spikeHot: false, spikeCount: 0, step: -1, fast: null, slow: null, lowLoss: false, partyLoss: null, bestLoss: Infinity };

function onTraining(m: Mascot, e: Extract<MascotEvent, { type: 'training' }>, now: number): Mascot {
  if (!Number.isFinite(e.loss)) return { ...m, dizzyUntil: now + 4000, trainingUntil: 0 };
  let n: Mascot = e.step < m.step ? { ...m, ...freshRun } : { ...m };
  const seed = Number.isFinite(e.prevLoss) ? e.prevLoss! : e.loss;
  // Reports can skip steps, so smooth per step, not per report. A long gap must not make one noisy batch count fully.
  const steps = Math.min(8, Math.max(1, n.step < 0 ? 1 : e.step - n.step));
  const ease = (from: number, rate: number): number => from + (e.loss - from) * (1 - (1 - rate) ** steps);
  if (n.fast === null) n.firstLoss = seed;
  n.fast = ease(n.fast ?? seed, 0.25);
  n.slow = ease(n.slow ?? seed, 0.03);
  n.step = e.step;

  const ratio = n.fast / Math.max(0.05, n.slow); // a loss near zero has a huge ratio and no meaning
  n.spikeCount = ratio > LIMITS.spikeUp ? n.spikeCount + 1 : 0;
  n.spikeHot = n.spikeHot ? ratio > LIMITS.spikeDown : n.spikeCount >= LIMITS.spikeReports;

  if (Number.isFinite(e.learningRate)) n.rateHot = e.learningRate! >= (n.rateHot ? LIMITS.coolRate : LIMITS.hotRate);
  n.lowLoss = n.fast < n.firstLoss * (n.lowLoss ? LIMITS.lowOver : LIMITS.lowUnder);

  // Logarithmic: 1 step a second is a stroll, 60 is a sprint. The dead band stops a speed on the edge from toggling.
  if (Number.isFinite(e.stepsPerSec)) {
    const energy = Math.min(1, Math.max(0, Math.log(Math.max(1, e.stepsPerSec!)) / Math.log(60)));
    if (Math.abs(energy - n.energy) > 0.08) n.energy = Math.round(energy * 10) / 10;
  }
  n.trainingUntil = now + LIMITS.trainingSilence;
  return n;
}

function onVal(m: Mascot, e: Extract<MascotEvent, { type: 'val' }>, now: number): Mascot {
  if (!Number.isFinite(e.loss)) return { ...m, dizzyUntil: now + 4000 };
  const best = Math.min(m.bestLoss, Number.isFinite(e.best) ? e.best! : Infinity);
  const from = m.partyLoss ?? (Number.isFinite(e.best) ? e.best! : e.loss);
  const party = e.loss <= best && e.loss <= from * LIMITS.realGain && now >= m.nextParty;
  return {
    ...m, bestLoss: Math.min(best, e.loss), partyLoss: party ? e.loss : from,
    ...(party && { partyUntil: now + 3200, nextParty: now + LIMITS.partyEvery, finishedParty: false })
  };
}

function facts(m: Mascot, e: MascotEvent, now: number): Mascot {
  switch (e.type) {
    case 'training': return onTraining(m, e, now);
    case 'val': return onVal(m, e, now);
    case 'rig': return { ...m, rigHot: e.overheated };
    case 'finished': return { ...m, ...freshRun, lowLoss: m.lowLoss, rigHot: false, energy: 0, trainingUntil: 0, partyUntil: now + 4500, nextParty: now + LIMITS.partyEvery, finishedParty: true };
    // A diverged run also reports failure: be dizzy first, then sad.
    case 'failed': return { ...m, ...freshRun, rigHot: false, energy: 0, trainingUntil: 0, partyUntil: 0, sadUntil: Math.max(now, m.dizzyUntil) + 6000 };
    case 'tokens': return e.count > 0 ? { ...m, collectingUntil: now + 1300 } : m;
    case 'curious': return { ...m, curiousUntil: now + 3500, curiousLine: e.line };
    default: return m;
  }
}

const wanted = (m: Mascot, now: number): MascotState => {
  if (now < m.dizzyUntil) return 'dizzy';
  if (now < m.sadUntil) return 'sad';
  const training = now < m.trainingUntil;
  if (m.rigHot || (training && (m.rateHot || m.spikeHot))) return 'overheating';
  if (now < m.partyUntil) return 'celebrating';
  if (now < m.collectingUntil) return 'collecting';
  if (training) return 'working';
  if (now < m.curiousUntil) return 'curious';
  return now - m.lastActive > LIMITS.sleepAfter ? 'sleepy' : 'idle';
};

const LINES: Record<MascotState, string[]> = {
  idle: ['Ready when you are.', 'Clean pages make a clever model.', 'More text shards, more to learn from.'],
  curious: ['Ooh, what is this?', 'Let me take a closer look.'],
  collecting: ['Tokens! Straight into the backpack.', 'Yum, fresh tokens.', 'Every token teaches it something.'],
  working: ['Turning the weights, a little each step.', 'Guess, check, correct. Again!', 'Watch the loss: down is good.'],
  overheating: [],
  dizzy: ['The loss is not a number! Try a lower learning rate.', 'Whoa, the weights blew up. Lower the learning rate.'],
  celebrating: ['New best on text it never read!', 'It is really learning, not just memorising!'],
  sleepy: ['Zzz… wake me when we train.'],
  sad: ['That run did not work. Shall we try again?', 'It happens to every lab. Change one thing and retry.']
};
/** Say which of the three kinds of heat it is, because each has its own cure. */
const heatLine = (m: Mascot): string => m.rigHot
  ? 'Too hot! Vent the rig to get back to full speed.'
  : m.rateHot ? 'Too hot! Lower the learning rate.' : 'The loss is climbing! Try a lower learning rate.';

const URGENT: MascotState[] = ['overheating', 'dizzy', 'sad', 'celebrating'];

function speak(m: Mascot, now: number): Mascot {
  const urgent = URGENT.includes(m.state);
  // Small talk waits for quiet, and no state repeats itself for a while (warnings may, sooner).
  if (!urgent && m.speech && now < m.speech.until + 5000) return m;
  if (now - (m.lastSpoke[m.state] ?? -Infinity) < (urgent ? 10_000 : 45_000)) return m;
  const text = m.state === 'overheating' ? heatLine(m)
    : m.state === 'curious' && m.curiousLine ? m.curiousLine
    : m.state === 'celebrating' && m.finishedParty ? 'Training finished! Go and talk to your model.'
    : LINES[m.state][m.spoken % LINES[m.state].length];
  // About 15 characters a second is a comfortable reading speed, plus time to notice the bubble.
  return { ...m, spoken: m.spoken + 1, lastSpoke: { ...m.lastSpoke, [m.state]: now }, speech: { id: m.spoken + 1, text, until: now + 2200 + text.length * 65 } };
}

export function mascotReducer(before: Mascot, event: MascotEvent, now: number): Mascot {
  let m = facts(before, event, now);
  // A cool rig is not news; everything else means something is going on.
  if (event.type !== 'tick' && !(event.type === 'rig' && !event.overheated)) m = { ...m, lastActive: now };

  const next = wanted(m, now);
  if (next !== m.state) {
    const held = now - m.since;
    const higher = PRIORITY.indexOf(next) > PRIORITY.indexOf(m.state);
    if (held >= (higher ? Math.min(URGENT_HOLD, HOLD[m.state]) : HOLD[m.state])) m = speak({ ...m, state: next, since: now }, now);
  }
  // Keep the last speech for its timing until the quiet period is over; readers check `until`.
  return m;
}

/** The sentence to show now, if any. */
export const spokenLine = (m: Mascot, now: number): Speech | null => (m.speech && now < m.speech.until ? m.speech : null);
