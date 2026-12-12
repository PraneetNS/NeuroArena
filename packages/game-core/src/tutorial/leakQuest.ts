/**
 * L1 Item 3: The Leak Quest (Fen Side-Area Archive Cache).
 *
 * Tracks all five measured gates purely from the player's own real training runs,
 * Sealed Test Verdicts, train-val-leakage Finding, and Autopsy purge.
 * Zero numbers are hardcoded; all wording is computed from measured values.
 */

export interface LeakQuestRunSnapshot {
  runId: string;
  valLoss: number;
  testLoss?: number;
  leakageScore: number;
  leakedShardCount: number;
  timestamp: number;
}

export interface LeakQuestState {
  cleanBaseline: LeakQuestRunSnapshot | null;
  leakedRun: LeakQuestRunSnapshot | null;
  leakageFindingEvidence: {
    runId: string;
    leakageScore: number;
    valLoss: number;
    probeLoss: number;
    exampleOverlap?: string;
  } | null;
  autopsyListedLeakedCount: number;
  purgedLeakedCount: number;
  retrainRun: LeakQuestRunSnapshot | null;
  gates: {
    a_leakedRunLowerVal: boolean;
    b_verdictNoComparableTestGain: boolean;
    c_leakageFindingWithEvidence: boolean;
    d_autopsyListedAndPurged: boolean;
    e_retrainSealedTestWithinNoise: boolean;
  };
  completed: boolean;
}

const STORAGE_KEY = 'na_leak_quest_v1';

export function createInitialLeakQuestState(): LeakQuestState {
  return {
    cleanBaseline: null,
    leakedRun: null,
    leakageFindingEvidence: null,
    autopsyListedLeakedCount: 0,
    purgedLeakedCount: 0,
    retrainRun: null,
    gates: {
      a_leakedRunLowerVal: false,
      b_verdictNoComparableTestGain: false,
      c_leakageFindingWithEvidence: false,
      d_autopsyListedAndPurged: false,
      e_retrainSealedTestWithinNoise: false
    },
    completed: false
  };
}

export function evaluateLeakQuestGates(state: LeakQuestState): LeakQuestState {
  const next: LeakQuestState = {
    ...state,
    gates: { ...state.gates }
  };

  const clean = next.cleanBaseline;
  const leaked = next.leakedRun;
  const retrain = next.retrainRun;

  // (a) A run that includes leaked pages with val visibly lower than clean baseline
  const valImprovement =
    clean && leaked ? clean.valLoss - leaked.valLoss : 0;
  next.gates.a_leakedRunLowerVal = Boolean(
    clean &&
      leaked &&
      leaked.leakageScore > 0.02 &&
      valImprovement >= 0.05
  );

  // (b) A Verdict showing sealed test loss did NOT improve by a comparable amount
  if (
    clean &&
    typeof clean.testLoss === 'number' &&
    leaked &&
    typeof leaked.testLoss === 'number'
  ) {
    const testImprovement = clean.testLoss - leaked.testLoss;
    const leakedGap = leaked.testLoss - leaked.valLoss;
    next.gates.b_verdictNoComparableTestGain =
      next.gates.a_leakedRunLowerVal &&
      (testImprovement < valImprovement * 0.5 || leakedGap > 0.15);
  } else {
    next.gates.b_verdictNoComparableTestGain = false;
  }

  // (c) train-val-leakage Finding fired with its live evidence
  next.gates.c_leakageFindingWithEvidence = Boolean(
    next.leakageFindingEvidence && next.leakageFindingEvidence.leakageScore > 0.02
  );

  // (d) Autopsy listed leaked pages and player purged them
  next.gates.d_autopsyListedAndPurged =
    next.autopsyListedLeakedCount > 0 && next.purgedLeakedCount >= next.autopsyListedLeakedCount;

  // (e) Retrain after purge whose sealed-test loss is within noise (<= 0.10 nats) of leaked run
  if (
    retrain &&
    typeof retrain.testLoss === 'number' &&
    leaked &&
    typeof leaked.testLoss === 'number' &&
    next.gates.d_autopsyListedAndPurged
  ) {
    const sealedDelta = Math.abs(retrain.testLoss - leaked.testLoss);
    next.gates.e_retrainSealedTestWithinNoise =
      retrain.leakageScore <= 0.02 && sealedDelta <= 0.10;
  } else {
    next.gates.e_retrainSealedTestWithinNoise = false;
  }

  next.completed =
    next.gates.a_leakedRunLowerVal &&
    next.gates.b_verdictNoComparableTestGain &&
    next.gates.c_leakageFindingWithEvidence &&
    next.gates.d_autopsyListedAndPurged &&
    next.gates.e_retrainSealedTestWithinNoise;

  return next;
}

/**
 * Formats dynamic quest feedback strictly from measured player numbers.
 * Nothing is typed in.
 */
export function formatLeakQuestSummary(state: LeakQuestState): string {
  const clean = state.cleanBaseline;
  const leaked = state.leakedRun;
  const retrain = state.retrainRun;

  if (!clean) {
    return 'Train a clean Scout baseline and request its Verdict before harvesting the Fen Archive Cache.';
  }
  if (!leaked) {
    return `Clean baseline recorded (Val ${clean.valLoss.toFixed(4)}${typeof clean.testLoss === 'number' ? `, Sealed Test ${clean.testLoss.toFixed(4)}` : ''}). Harvest the Fen Archive test pages and train Scout.`;
  }

  const valDelta = clean.valLoss - leaked.valLoss;
  if (typeof clean.testLoss === 'number' && typeof leaked.testLoss === 'number') {
    const testDelta = clean.testLoss - leaked.testLoss;
    const baseLine = `Validation improved by ${valDelta.toFixed(2)} (${clean.valLoss.toFixed(4)} → ${leaked.valLoss.toFixed(4)}) but the sealed test by ${testDelta.toFixed(2)} (${clean.testLoss.toFixed(4)} → ${leaked.testLoss.toFixed(4)}).`;
    const replacementHint = state.gates.d_autopsyListedAndPurged && !state.gates.e_retrainSealedTestWithinNoise
      ? ' Purging removes training pages. Collect clean replacements to match the leaked vault’s size before retraining.'
      : '';
    if (retrain && typeof retrain.testLoss === 'number') {
      const retrainDiff = retrain.testLoss - leaked.testLoss;
      return `${baseLine} After purging ${state.purgedLeakedCount} leaked pages, retrained sealed test is ${retrain.testLoss.toFixed(4)} (Δ ${retrainDiff >= 0 ? '+' : ''}${retrainDiff.toFixed(4)} vs leaked run).${replacementHint}`;
    }
    return `${baseLine}${replacementHint}`;
  }

  return `Leaked run validation dropped by ${valDelta.toFixed(2)} (${clean.valLoss.toFixed(4)} → ${leaked.valLoss.toFixed(4)}). Request the Verdict to compare against the sealed test set.`;
}

export class LeakQuestManager {
  private state: LeakQuestState;

  constructor() {
    this.state = this.load();
  }

  private load(): LeakQuestState {
    if (typeof localStorage !== 'undefined') {
      try {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (raw) {
          return evaluateLeakQuestGates(JSON.parse(raw) as LeakQuestState);
        }
      } catch {
        // Ignore parse errors
      }
    }
    return createInitialLeakQuestState();
  }

  private persist(): void {
    if (typeof localStorage !== 'undefined') {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(this.state));
      } catch {
        // Ignore storage errors
      }
    }
  }

  public getState(): LeakQuestState {
    return this.state;
  }

  public reset(): LeakQuestState {
    this.state = createInitialLeakQuestState();
    this.persist();
    return this.state;
  }

  public recordRun(snapshot: LeakQuestRunSnapshot): LeakQuestState {
    const isLeaked = snapshot.leakageScore > 0.02 || snapshot.leakedShardCount > 0;
    if (!isLeaked && !this.state.cleanBaseline) {
      this.state.cleanBaseline = snapshot;
    } else if (isLeaked) {
      this.state.leakedRun = snapshot;
    } else if (!isLeaked && this.state.gates.d_autopsyListedAndPurged) {
      this.state.retrainRun = snapshot;
    }
    this.state = evaluateLeakQuestGates(this.state);
    this.persist();
    return this.state;
  }

  public recordVerdict(runId: string, valLoss: number, testLoss: number, leakageScoreVal: number): LeakQuestState {
    if (this.state.cleanBaseline && this.state.cleanBaseline.runId === runId) {
      this.state.cleanBaseline = { ...this.state.cleanBaseline, valLoss, testLoss };
    } else if (this.state.leakedRun && this.state.leakedRun.runId === runId) {
      this.state.leakedRun = { ...this.state.leakedRun, valLoss, testLoss };
    } else if (this.state.retrainRun && this.state.retrainRun.runId === runId) {
      this.state.retrainRun = { ...this.state.retrainRun, valLoss, testLoss };
    } else if (leakageScoreVal > 0.02) {
      this.state.leakedRun = {
        runId,
        valLoss,
        testLoss,
        leakageScore: leakageScoreVal,
        leakedShardCount: 1,
        timestamp: Date.now()
      };
    } else if (!this.state.cleanBaseline) {
      this.state.cleanBaseline = {
        runId,
        valLoss,
        testLoss,
        leakageScore: leakageScoreVal,
        leakedShardCount: 0,
        timestamp: Date.now()
      };
    } else if (this.state.gates.d_autopsyListedAndPurged) {
      this.state.retrainRun = {
        runId,
        valLoss,
        testLoss,
        leakageScore: leakageScoreVal,
        leakedShardCount: 0,
        timestamp: Date.now()
      };
    }
    this.state = evaluateLeakQuestGates(this.state);
    this.persist();
    return this.state;
  }

  public recordLeakageFinding(evidence: {
    runId: string;
    leakageScore: number;
    valLoss: number;
    probeLoss: number;
    exampleOverlap?: string;
  }): LeakQuestState {
    this.state.leakageFindingEvidence = evidence;
    this.state = evaluateLeakQuestGates(this.state);
    this.persist();
    return this.state;
  }

  public recordAutopsyLeaked(leakedCount: number): LeakQuestState {
    if (leakedCount > 0) {
      this.state.autopsyListedLeakedCount = Math.max(this.state.autopsyListedLeakedCount, leakedCount);
    }
    this.state = evaluateLeakQuestGates(this.state);
    this.persist();
    return this.state;
  }

  public recordPurgeLeaked(purgedCount: number): LeakQuestState {
    this.state.purgedLeakedCount += purgedCount;
    this.state = evaluateLeakQuestGates(this.state);
    this.persist();
    return this.state;
  }
}
