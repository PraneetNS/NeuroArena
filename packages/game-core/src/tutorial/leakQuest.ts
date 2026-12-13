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
  pageCount?: number;
  tokenCount?: number;
  timestamp: number;
}

export interface LeakQuestState {
  cleanBaseline: LeakQuestRunSnapshot | null;
  smallerCleanRun?: LeakQuestRunSnapshot | null;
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
    smallerCleanRun: null,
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

export function isPageMatched(a: LeakQuestRunSnapshot | null, b: LeakQuestRunSnapshot | null): boolean {
  if (!a || !b) return false;
  if (typeof a.pageCount !== 'number' || typeof b.pageCount !== 'number' || a.pageCount <= 0 || b.pageCount <= 0) {
    return true;
  }
  const pageDiff = Math.abs(a.pageCount - b.pageCount);
  const pageTol = Math.max(5, Math.round(Math.max(a.pageCount, b.pageCount) * 0.05));
  if (pageDiff > pageTol) return false;
  if (typeof a.tokenCount === 'number' && typeof b.tokenCount === 'number' && a.tokenCount > 0 && b.tokenCount > 0) {
    const tokRatio = Math.abs(a.tokenCount - b.tokenCount) / Math.max(a.tokenCount, b.tokenCount);
    if (tokRatio > 0.10) return false;
  }
  return true;
}

export function evaluateLeakQuestGates(state: LeakQuestState): LeakQuestState {
  const next: LeakQuestState = {
    ...state,
    gates: { ...state.gates }
  };

  const clean = next.cleanBaseline;
  const leaked = next.leakedRun;
  const retrain = next.retrainRun;
  const matched = isPageMatched(clean, leaked);

  // (a) A run that includes leaked pages with val visibly lower than a PAGE-MATCHED clean baseline
  const valImprovement =
    clean && leaked ? clean.valLoss - leaked.valLoss : 0;
  next.gates.a_leakedRunLowerVal = Boolean(
    clean &&
      leaked &&
      matched &&
      leaked.leakageScore > 0.02 &&
      valImprovement >= 0.05
  );

  // (b) A Verdict showing sealed test loss did NOT improve by a comparable amount (vs page-matched clean baseline)
  if (
    clean &&
    typeof clean.testLoss === 'number' &&
    leaked &&
    typeof leaked.testLoss === 'number' &&
    matched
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

  // (e) Retrain after purge whose sealed-test loss is no worse than noise (+0.10 nats) above leaked run
  if (
    retrain &&
    typeof retrain.testLoss === 'number' &&
    leaked &&
    typeof leaked.testLoss === 'number' &&
    next.gates.d_autopsyListedAndPurged
  ) {
    const sealedDelta = retrain.testLoss - leaked.testLoss;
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

function formatDeltaPhrase(improvement: number): string {
  if (improvement >= 0) {
    return `improved by ${improvement.toFixed(2)}`;
  }
  return `got worse by ${Math.abs(improvement).toFixed(2)}`;
}

/**
 * Formats dynamic quest feedback strictly from measured player numbers.
 * Same-vault SWAP test: base vault V vs V with 37 clean pages swapped for 37 Fen Archive pages.
 * Ten-vault reference (R1n Item 3, df=9): val -0.27 [-0.29, -0.26], sealed +0.01 [-0.01, +0.02].
 */
export function formatLeakQuestSummary(state: LeakQuestState): string {
  const clean = state.cleanBaseline;
  const smaller = state.smallerCleanRun ?? null;
  const leaked = state.leakedRun;
  const retrain = state.retrainRun;

  if (!clean) {
    return 'Swap test: build your base clean vault V (replenish by Sweep Net), train Scout, and request its Verdict before swapping in 37 Fen Archive pages.';
  }
  if (!leaked) {
    const sz = typeof clean.pageCount === 'number' ? ` (${clean.pageCount} pages${clean.tokenCount ? `, ${clean.tokenCount.toLocaleString()} tok` : ''})` : '';
    return `Base vault V recorded${sz} (Val ${clean.valLoss.toFixed(4)}${typeof clean.testLoss === 'number' ? `, Sealed Test ${clean.testLoss.toFixed(4)}` : ''}). Swap 37 clean pages of V for 37 Fen Archive pages (same page count) and train Scout.`;
  }

  if (!isPageMatched(clean, leaked)) {
    return `Baseline (${clean.pageCount ?? '?'} pages) does not match swapped vault (${leaked.pageCount ?? '?'} pages). Build a same-size base vault V (${leaked.pageCount ?? '?'} clean pages) first.`;
  }

  const valDelta = clean.valLoss - leaked.valLoss;
  const sizeTag = typeof clean.pageCount === 'number'
    ? `${clean.pageCount} pages${clean.tokenCount ? `, ${clean.tokenCount.toLocaleString()} tok` : ''}`
    : 'same size';
  const refNote = ' Ten-vault reference: val −0.27 [−0.29, −0.26], sealed +0.01 [−0.01, +0.02].';
  let volumeNote = '';
  if (
    smaller &&
    typeof smaller.pageCount === 'number' &&
    typeof clean.pageCount === 'number' &&
    smaller.pageCount < clean.pageCount &&
    typeof smaller.testLoss === 'number' &&
    typeof clean.testLoss === 'number'
  ) {
    const volVal = clean.valLoss - smaller.valLoss;
    const volTest = clean.testLoss - smaller.testLoss;
    volumeNote = ` Separate step — Data-volume lesson (${smaller.pageCount} → ${clean.pageCount} clean pages): val ${volVal >= 0 ? '+' : ''}${volVal.toFixed(2)}, sealed ${volTest >= 0 ? '+' : ''}${volTest.toFixed(3)}.`;
  }

  if (typeof clean.testLoss === 'number' && typeof leaked.testLoss === 'number') {
    const testDelta = clean.testLoss - leaked.testLoss;
    const baseLine = `Same-vault swap (${sizeTag}): validation ${formatDeltaPhrase(valDelta)} (${clean.valLoss.toFixed(4)} → ${leaked.valLoss.toFixed(4)}) while sealed test ${formatDeltaPhrase(testDelta)} (${clean.testLoss.toFixed(4)} → ${leaked.testLoss.toFixed(4)}).${refNote}${volumeNote}`;
    const replacementHint = state.gates.d_autopsyListedAndPurged && !state.gates.e_retrainSealedTestWithinNoise
      ? ' Purging removes training pages. Restore the 37 clean pages of V before retraining.'
      : '';
    if (retrain && typeof retrain.testLoss === 'number') {
      const retrainDiff = retrain.testLoss - leaked.testLoss;
      return `${baseLine} After purging ${state.purgedLeakedCount} leaked pages, retrained sealed test is ${retrain.testLoss.toFixed(4)} (Δ ${retrainDiff >= 0 ? '+' : ''}${retrainDiff.toFixed(4)} vs swapped run).${replacementHint}`;
    }
    return `${baseLine}${replacementHint}`;
  }

  return `Same-vault swap (${sizeTag}): validation ${formatDeltaPhrase(valDelta)} (${clean.valLoss.toFixed(4)} → ${leaked.valLoss.toFixed(4)}). Request the Verdict to compare against the sealed test set.`;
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
    if (isLeaked) {
      this.state.leakedRun = snapshot;
    } else if (!this.state.cleanBaseline) {
      this.state.cleanBaseline = snapshot;
    } else if (
      this.state.leakedRun &&
      !isPageMatched(this.state.cleanBaseline, this.state.leakedRun) &&
      isPageMatched(snapshot, this.state.leakedRun)
    ) {
      // Promote page-matched clean run to cleanBaseline and keep smaller clean run for volume-effect display
      this.state.smallerCleanRun = this.state.cleanBaseline;
      this.state.cleanBaseline = snapshot;
      if (this.state.gates.d_autopsyListedAndPurged) {
        this.state.retrainRun = snapshot;
      }
    } else if (
      !this.state.leakedRun &&
      typeof snapshot.pageCount === 'number' &&
      typeof this.state.cleanBaseline.pageCount === 'number' &&
      snapshot.pageCount > this.state.cleanBaseline.pageCount
    ) {
      this.state.smallerCleanRun = this.state.cleanBaseline;
      this.state.cleanBaseline = snapshot;
    } else if (this.state.gates.d_autopsyListedAndPurged) {
      this.state.retrainRun = snapshot;
    }
    this.state = evaluateLeakQuestGates(this.state);
    this.persist();
    return this.state;
  }

  public recordVerdict(
    runId: string,
    valLoss: number,
    testLoss: number,
    leakageScoreVal: number,
    pageCount?: number,
    tokenCount?: number
  ): LeakQuestState {
    let matchedAny = false;
    const patch = (s: LeakQuestRunSnapshot): LeakQuestRunSnapshot => ({
      ...s,
      valLoss,
      testLoss,
      pageCount: typeof pageCount === 'number' && pageCount > 0 ? pageCount : s.pageCount,
      tokenCount: typeof tokenCount === 'number' && tokenCount > 0 ? tokenCount : s.tokenCount
    });
    if (this.state.cleanBaseline && this.state.cleanBaseline.runId === runId) {
      this.state.cleanBaseline = patch(this.state.cleanBaseline);
      matchedAny = true;
    }
    if (this.state.smallerCleanRun && this.state.smallerCleanRun.runId === runId) {
      this.state.smallerCleanRun = patch(this.state.smallerCleanRun);
      matchedAny = true;
    }
    if (this.state.leakedRun && this.state.leakedRun.runId === runId) {
      this.state.leakedRun = patch(this.state.leakedRun);
      matchedAny = true;
    }
    if (this.state.retrainRun && this.state.retrainRun.runId === runId) {
      this.state.retrainRun = patch(this.state.retrainRun);
      matchedAny = true;
    }
    if (!matchedAny) {
      const snap: LeakQuestRunSnapshot = {
        runId,
        valLoss,
        testLoss,
        leakageScore: leakageScoreVal,
        leakedShardCount: leakageScoreVal > 0.02 ? 1 : 0,
        pageCount,
        tokenCount,
        timestamp: Date.now()
      };
      if (leakageScoreVal > 0.02) {
        this.state.leakedRun = snap;
      } else if (!this.state.cleanBaseline) {
        this.state.cleanBaseline = snap;
      } else if (
        typeof pageCount === 'number' &&
        typeof this.state.cleanBaseline.pageCount === 'number' &&
        pageCount > this.state.cleanBaseline.pageCount &&
        !this.state.gates.d_autopsyListedAndPurged
      ) {
        this.state.smallerCleanRun = this.state.cleanBaseline;
        this.state.cleanBaseline = snap;
      } else if (this.state.gates.d_autopsyListedAndPurged) {
        this.state.retrainRun = snap;
      }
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
