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
  pageIds?: string[];
  removedPageIds?: string[];
  swapSeed?: number;
  timestamp: number;
}

export const QUEST_VERDICT_ALLOWANCE = 5; // 1 base V + 3 random swaps + 1 post-purge retrain

/**
 * Deterministic seeded Fisher-Yates selection of `count` clean shard IDs to swap out
 * of base vault V. Never slices the tail.
 */
export function pickRandomSwapRemovalIds(
  cleanShardIds: string[],
  count: number,
  seed: number
): string[] {
  const pool = [...cleanShardIds];
  let s = (seed >>> 0) || 1;
  const nextRand = () => {
    // Mulberry32 deterministic PRNG
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(nextRand() * (i + 1));
    const tmp = pool[i];
    pool[i] = pool[j];
    pool[j] = tmp;
  }
  return pool.slice(0, Math.min(count, pool.length));
}

export interface LeakQuestState {
  cleanBaseline: LeakQuestRunSnapshot | null;
  baseVaultPageIds: string[];
  smallerCleanRun?: LeakQuestRunSnapshot | null;
  leakedRun: LeakQuestRunSnapshot | null;
  swapAttempts: LeakQuestRunSnapshot[];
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
  compatibilityMode?: boolean; // CPU/WASM Pebble 800-step variant (WebGPU thresholds untouched)
  retrainNewPageCount: number;
  questVerdictsConsumed: number;
  gates: {
    a_leakedRunLowerVal: boolean;
    b_verdictNoComparableTestGain: boolean;
    c_leakageFindingWithEvidence: boolean;
    d_autopsyListedAndPurged: boolean;
    e_retrainSealedTestWithinNoise: boolean;
  };
  completed: boolean;
}

const STORAGE_KEY = 'na_leak_quest_v2';

export function createInitialLeakQuestState(): LeakQuestState {
  return {
    cleanBaseline: null,
    baseVaultPageIds: [],
    smallerCleanRun: null,
    leakedRun: null,
    swapAttempts: [],
    leakageFindingEvidence: null,
    autopsyListedLeakedCount: 0,
    purgedLeakedCount: 0,
    retrainRun: null,
    retrainNewPageCount: 0,
    questVerdictsConsumed: 0,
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
  const swaps = Array.isArray(next.swapAttempts) ? next.swapAttempts : [];
  const retrain = next.retrainRun;
  const matchedSwaps = clean ? swaps.filter((s) => isPageMatched(clean, s) && s.leakageScore > 0.02) : [];

  // (a) Three random swap attempts on base V, each with val visibly lower than V
  const minValImp = next.compatibilityMode ? 0.04 : 0.05;
  const valImprovements = clean ? matchedSwaps.map((s) => clean.valLoss - s.valLoss) : [];
  const meanValImp = valImprovements.length > 0
    ? valImprovements.reduce((a, b) => a + b, 0) / valImprovements.length
    : 0;
  next.gates.a_leakedRunLowerVal = Boolean(
    clean &&
      matchedSwaps.length >= 3 &&
      valImprovements.every((d) => d >= minValImp) &&
      meanValImp >= minValImp
  );

  // (b) Verdicts across the 3 random swaps show sealed test did NOT match val gain
  const verdictSwaps = matchedSwaps.filter((s) => typeof s.testLoss === 'number');
  let swapSealedSpread = 0.10;
  if (clean && typeof clean.testLoss === 'number' && verdictSwaps.length >= 3) {
    const testImprovements = verdictSwaps.map((s) => clean.testLoss! - s.testLoss!);
    const meanTestImp = testImprovements.reduce((a, b) => a + b, 0) / testImprovements.length;
    const minT = Math.min(...testImprovements);
    const maxT = Math.max(...testImprovements);
    swapSealedSpread = Math.max(0.10, (maxT - minT) * 1.5);
    const meanGap = verdictSwaps.reduce((a, s) => a + (s.testLoss! - s.valLoss), 0) / verdictSwaps.length;
    next.gates.b_verdictNoComparableTestGain =
      next.gates.a_leakedRunLowerVal &&
      (meanTestImp < meanValImp * 0.5 || meanGap > 0.15);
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

  // (e) Retrain after purge uses 37 clean pages NOT in V (replenished via Sweep Net)
  //     and its sealed-test loss matches base V within the measured spread.
  if (
    retrain &&
    typeof retrain.testLoss === 'number' &&
    clean &&
    typeof clean.testLoss === 'number' &&
    next.gates.d_autopsyListedAndPurged
  ) {
    const baseSet = new Set(next.baseVaultPageIds || []);
    if (Array.isArray(retrain.pageIds) && baseSet.size > 0) {
      next.retrainNewPageCount = retrain.pageIds.filter((id) => !baseSet.has(id)).length;
    }
    const usesNewPages = baseSet.size === 0 ? true : next.retrainNewPageCount >= 37;
    const diffVsBaseV = Math.abs(retrain.testLoss - clean.testLoss);
    next.gates.e_retrainSealedTestWithinNoise =
      retrain.leakageScore <= 0.02 && usesNewPages && diffVsBaseV <= swapSealedSpread;
  } else {
    next.gates.e_retrainSealedTestWithinNoise = false;
  }

  // Track total quest verdicts consumed (base V + up to 3 swaps + retrain)
  let consumed = 0;
  if (clean && typeof clean.testLoss === 'number') consumed++;
  consumed += verdictSwaps.length;
  if (retrain && typeof retrain.testLoss === 'number') consumed++;
  next.questVerdictsConsumed = consumed;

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
  const swaps = Array.isArray(state.swapAttempts) ? state.swapAttempts : [];
  const retrain = state.retrainRun;
  const allowanceNote = ` [Quest Verdicts: ${state.questVerdictsConsumed}/${QUEST_VERDICT_ALLOWANCE}]`;

  if (!clean) {
    return `Randomised swap test: build base clean vault V, train Scout, and request its Verdict before running 3 random 37-page Fen Archive swaps.${allowanceNote}`;
  }
  const sz = typeof clean.pageCount === 'number'
    ? `${clean.pageCount} pages${clean.tokenCount ? `, ${clean.tokenCount.toLocaleString()} tok` : ''}`
    : 'same size';
  if (swaps.length === 0) {
    return `Base vault V recorded (${sz}, Val ${clean.valLoss.toFixed(4)}${typeof clean.testLoss === 'number' ? `, Sealed Test ${clean.testLoss.toFixed(4)}` : ''}). Run 3 random swaps (37 random clean pages replaced by 37 Fen Archive pages) and request each Verdict.${allowanceNote}`;
  }

  const refNote = ' Ten-vault reference: val −0.27 [−0.29, −0.26], sealed +0.01 [−0.01, +0.02]. Data-volume reference (121 → 158 random subsets, 5 draws): val −0.111 ± 0.017, sealed −0.125 ± 0.031 (earlier −0.344 was composition-dependent).';
  const verdictSwaps = swaps.filter((s) => typeof s.testLoss === 'number');
  if (typeof clean.testLoss === 'number' && verdictSwaps.length > 0) {
    const pairStrs = verdictSwaps.map((s, idx) => {
      const dVal = s.valLoss - clean.valLoss;
      const dTest = s.testLoss! - clean.testLoss!;
      return `#${idx + 1}(val ${dVal >= 0 ? '+' : ''}${dVal.toFixed(3)}, sealed ${dTest >= 0 ? '+' : ''}${dTest.toFixed(3)})`;
    });
    const dVals = verdictSwaps.map((s) => s.valLoss - clean.valLoss);
    const dTests = verdictSwaps.map((s) => s.testLoss! - clean.testLoss!);
    const meanVal = dVals.reduce((a, b) => a + b, 0) / dVals.length;
    const meanTest = dTests.reduce((a, b) => a + b, 0) / dTests.length;
    const valSpread = `[${Math.min(...dVals).toFixed(3)}..${Math.max(...dVals).toFixed(3)}]`;
    const testSpread = `[${Math.min(...dTests).toFixed(3)}..${Math.max(...dTests).toFixed(3)}]`;
    const baseLine = `Randomised swap (${verdictSwaps.length}/3 on ${sz}): ${pairStrs.join(', ')} → mean val ${formatDeltaPhrase(-meanVal)} (${meanVal >= 0 ? '+' : ''}${meanVal.toFixed(3)}, spread ${valSpread}) while sealed test ${formatDeltaPhrase(-meanTest)} (${meanTest >= 0 ? '+' : ''}${meanTest.toFixed(3)}, spread ${testSpread}).${refNote}`;

    if (retrain && typeof retrain.testLoss === 'number') {
      const diffVsV = retrain.testLoss - clean.testLoss;
      const newNote = state.retrainNewPageCount > 0 ? ` using ${state.retrainNewPageCount} fresh clean pages not in V` : '';
      return `${baseLine} After purging ${state.purgedLeakedCount} leaked pages and replenishing${newNote}, retrained sealed test is ${retrain.testLoss.toFixed(4)} (Δ ${diffVsV >= 0 ? '+' : ''}${diffVsV.toFixed(4)} vs base V).${allowanceNote}`;
    }
    const hint = state.gates.d_autopsyListedAndPurged
      ? ' Replenish 37 fresh clean pages NOT in base V via Sweep Net before retraining.'
      : verdictSwaps.length < 3
        ? ` Complete swap ${verdictSwaps.length + 1}/3 with a fresh random 37-page removal.`
        : '';
    return `${baseLine}${hint}${allowanceNote}`;
  }

  const latest = swaps[swaps.length - 1];
  const valDelta = clean.valLoss - latest.valLoss;
  return `Randomised swap (${swaps.length}/3 on ${sz}): validation ${formatDeltaPhrase(valDelta)} (${clean.valLoss.toFixed(4)} → ${latest.valLoss.toFixed(4)}). Request the Verdict to score on the sealed test set.${allowanceNote}`;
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
    if (!Array.isArray(this.state.swapAttempts)) this.state.swapAttempts = [];
    if (!Array.isArray(this.state.baseVaultPageIds)) this.state.baseVaultPageIds = [];
    const isLeaked = snapshot.leakageScore > 0.02 || snapshot.leakedShardCount > 0;
    if (isLeaked) {
      this.state.leakedRun = snapshot;
      const existingIdx = this.state.swapAttempts.findIndex((s) => s.runId === snapshot.runId);
      if (existingIdx >= 0) {
        this.state.swapAttempts[existingIdx] = snapshot;
      } else if (this.state.swapAttempts.length < 3) {
        this.state.swapAttempts.push(snapshot);
      } else {
        this.state.swapAttempts[2] = snapshot;
      }
    } else if (!this.state.cleanBaseline) {
      this.state.cleanBaseline = snapshot;
      if (Array.isArray(snapshot.pageIds)) this.state.baseVaultPageIds = [...snapshot.pageIds];
    } else if (this.state.gates.d_autopsyListedAndPurged) {
      this.state.retrainRun = snapshot;
    } else if (
      this.state.swapAttempts.length === 0 &&
      typeof snapshot.pageCount === 'number' &&
      typeof this.state.cleanBaseline.pageCount === 'number' &&
      snapshot.pageCount > this.state.cleanBaseline.pageCount
    ) {
      this.state.smallerCleanRun = this.state.cleanBaseline;
      this.state.cleanBaseline = snapshot;
      if (Array.isArray(snapshot.pageIds)) this.state.baseVaultPageIds = [...snapshot.pageIds];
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
    tokenCount?: number,
    pageIds?: string[]
  ): LeakQuestState {
    if (!Array.isArray(this.state.swapAttempts)) this.state.swapAttempts = [];
    if (!Array.isArray(this.state.baseVaultPageIds)) this.state.baseVaultPageIds = [];
    let matchedAny = false;
    const patch = (s: LeakQuestRunSnapshot): LeakQuestRunSnapshot => ({
      ...s,
      valLoss,
      testLoss,
      pageCount: typeof pageCount === 'number' && pageCount > 0 ? pageCount : s.pageCount,
      tokenCount: typeof tokenCount === 'number' && tokenCount > 0 ? tokenCount : s.tokenCount,
      pageIds: Array.isArray(pageIds) && pageIds.length > 0 ? pageIds : s.pageIds
    });
    if (this.state.cleanBaseline && this.state.cleanBaseline.runId === runId) {
      this.state.cleanBaseline = patch(this.state.cleanBaseline);
      if (Array.isArray(pageIds) && pageIds.length > 0) this.state.baseVaultPageIds = [...pageIds];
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
    for (let i = 0; i < this.state.swapAttempts.length; i++) {
      if (this.state.swapAttempts[i].runId === runId) {
        this.state.swapAttempts[i] = patch(this.state.swapAttempts[i]);
        matchedAny = true;
      }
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
        pageIds,
        timestamp: Date.now()
      };
      if (leakageScoreVal > 0.02) {
        this.state.leakedRun = snap;
        if (this.state.swapAttempts.length < 3) this.state.swapAttempts.push(snap);
        else this.state.swapAttempts[2] = snap;
      } else if (!this.state.cleanBaseline) {
        this.state.cleanBaseline = snap;
        if (Array.isArray(pageIds)) this.state.baseVaultPageIds = [...pageIds];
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
