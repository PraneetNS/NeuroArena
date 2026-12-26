/**
 * The learning side of the companions: what this player tends to do, what is worth remembering,
 * the adapters taught to the Elder, and keeping the small results in the online account.
 */
import { PlaystyleLearner } from '@na/game-core';
import type { Activity, Habits, PlayerState } from '@na/game-core';
import { deleteAdapter, listAdapters, loraLayout, mergeAdapter, saveAdapter, trainAdapter } from '@na/ml-core';
import type { ByteBPE, GPTConfig, LoraAdapter, LoraAdapterInfo, LoraBase, LoraProgress, PlayerModel } from '@na/ml-core';
import { Mind } from './mind/mind.js';
import { loadState, saveState } from './mind/memory.js';
import type { Memory } from './mind/memory.js';
import { SYNC_EVERY, WeightsSync } from './online/weightsSync.js';
import { ONLINE_URL, loadAccount, onAccountChange, request } from './online/onlineClient.js';

export interface ElderWeights { base: LoraBase; config: GPTConfig; weights: Float32Array; tokenizer: ByteBPE }

export interface CompanionsHost {
  state(): Omit<PlayerState, 'recent'>;
  /** Kept pages, as text. */
  pages(): string[];
  /** The weights an adapter sits on; without a name, the Elder that speaks on this computer. */
  elder(base?: LoraBase): Promise<ElderWeights>;
  /** Plays that no page contains. */
  unseenPlays(): Uint16Array;
  usesProcessor(): boolean;
  /** Bit has an idea. Returns false when this is a bad moment. */
  suggest(line: string): boolean;
  adaptersChanged(): void;
}

const HABITS = 'habits';
const RANK = 8;
/** How long after a change of activity Bit speaks up, and how long a suggestion counts. */
const THINK_MS = 25_000;
const SUGGESTION_MS = 150_000;

const IDEAS: Record<Activity, string> = {
  collect: 'You usually collect some pages now. Press F to sweep.', mine: 'Time for the mines? You often go there next.', refine: 'You like to clean your crystals now. Press C.',
  forge: 'You often visit the Tokenizer Forge next.', train: 'This is when you usually train. Press B.', talk: 'Shall we hear what your model says? Press R.',
  learn: 'You often drop by the Lab now. Press K.', fight: 'Ready for a round at the Attention Reactor?'
};

export class Companions {
  public readonly mind = new Mind();
  private learner = new PlaystyleLearner();
  private recent: Activity[] = [];
  private suggested: { state: PlayerState; activity: Activity; until: number } | null = null;
  private thinking: ReturnType<typeof setTimeout> | undefined;
  public adapters: LoraAdapter[] = [];
  private readonly merged = new Map<string, PlayerModel>();
  private readonly sync = new WeightsSync({
    adapters: () => this.adapters,
    habits: () => this.learner.habits,
    addAdapter: async (a) => { await saveAdapter(a); this.setAdapters([a, ...this.adapters]); },
    useHabits: (h) => { this.learner = new PlaystyleLearner(h); void saveState(HABITS, h).catch(() => {}); }
  });

  constructor(private readonly host: CompanionsHost) {
    const ready = Promise.all([
      loadState<Habits>(HABITS).then((h) => { if (h) this.learner = new PlaystyleLearner(h); }).catch((err) => console.warn('[Companions] Habits start over:', err)),
      listAdapters().then((found) => { if (found.length > 0) this.setAdapters(found); }).catch(() => { /* private window */ })
    ]);
    if (!ONLINE_URL) return;
    this.mind.onOverflow = async (memories) => { if (!loadAccount()) return false; await uploadMemories(memories); return true; };
    this.mind.recallOnline = async (vector) => {
      if (!loadAccount()) return [];
      const res = await request('/v1/memories/search', { method: 'POST', body: JSON.stringify({ vector: Array.from(vector) }) });
      return ((await res.json()) as { rows: Array<{ text: string }> }).rows.map((r) => r.text);
    };
    void ready.then(() => this.syncQuietly());
    setInterval(() => this.syncQuietly(), SYNC_EVERY);
    onAccountChange(() => this.syncQuietly());
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.syncQuietly(); });
  }

  /** Also called before signing out. */
  public syncNow(): Promise<void> { return this.sync.sync(); }
  private syncQuietly(): void { if (loadAccount()) void this.sync.sync().catch((err) => console.warn('[Sync] Later:', err)); }

  // ------------------------------------------------------------ Habits

  public get habits(): Habits { return this.learner.habits; }

  /** The player started doing something. Only changes count: collecting ten pages is one activity. */
  public did(activity: Activity): void {
    if (this.recent[0] === activity) return;
    const state = this.snapshot();
    if (this.suggested) this.settle(performance.now() < this.suggested.until && this.suggested.activity === activity);
    if (this.recent.length > 0) this.learner.observe(state, activity);
    this.recent = [activity, ...this.recent].slice(0, 2);
    void saveState(HABITS, this.learner.habits).catch(() => {});
    clearTimeout(this.thinking);
    this.thinking = setTimeout(() => this.think(), THINK_MS);
  }

  private snapshot(): PlayerState { return { ...this.host.state(), recent: this.recent }; }

  private think(): void {
    const state = this.snapshot();
    const idea = this.learner.suggest(state);
    if (!idea || !this.host.suggest(IDEAS[idea.activity])) return;
    const until = performance.now() + SUGGESTION_MS;
    this.suggested = { state, activity: idea.activity, until };
    this.thinking = setTimeout(() => { if (this.suggested?.until === until) this.settle(false); }, SUGGESTION_MS);
  }

  private settle(followed: boolean): void {
    const { state, activity } = this.suggested!;
    this.suggested = null;
    this.learner.feedback(state, activity, followed);
  }

  // ------------------------------------------------------------ Teaching the Elder

  private setAdapters(list: LoraAdapter[]): void {
    this.adapters = list.filter((a, i) => list.findIndex((b) => b.id === a.id) === i).sort((a, b) => b.trainedAt - a.trainedAt);
    this.host.adaptersChanged();
  }

  public async teach(report: (p: LoraProgress) => void, signal: AbortSignal): Promise<LoraAdapterInfo> {
    const elder = await this.host.elder();
    const pages = this.host.pages();
    // Every eighth page is held back: progress on text the adapter saw would prove nothing.
    const cut = (of: (i: number) => boolean): Uint16Array => elder.tokenizer.encode(pages.filter((_, i) => of(i)).join('\n\n'));
    const [train, held] = [cut((i) => i % 8 !== 3), cut((i) => i % 8 === 3)];
    if (train.length < 200 || held.length < 40) throw new Error('These pages are too short. Collect a few more.');
    const cpu = this.host.usesProcessor();
    const alpha = RANK * 2;
    const steps = cpu ? 100 : 240;
    const { data, before, after, playsBefore, playsAfter, backend } = await trainAdapter(
      { config: elder.config, base: elder.weights, train, held, plays: this.host.unseenPlays(), rank: RANK, alpha, steps, lr: 3e-3, cpu }, report, signal);
    const adapter: LoraAdapter = {
      id: `lora-${Date.now().toString(36)}`, name: `The Elder, lesson ${this.adapters.length + 1}`, base: elder.base, rank: RANK, alpha, steps, pages: pages.length, trainTokens: train.length,
      before, after, playsBefore, playsAfter, backend, trainedAt: Date.now(), data
    };
    await saveAdapter(adapter).catch((err) => console.warn('[Companions] The lesson works for this visit but could not be stored:', err));
    this.setAdapters([adapter, ...this.adapters]);
    this.mind.remember(`The player taught the Elder ${pages.length} pages. Its loss on such pages fell from ${before.toFixed(2)} to ${after.toFixed(2)}.`);
    this.syncQuietly();
    return adapter;
  }

  /** A speaking model made of the frozen Elder and one adapter. */
  public async speaker(id: string): Promise<PlayerModel | null> {
    const a = this.adapters.find((x) => x.id === id);
    if (!a) return null;
    let model = this.merged.get(id);
    if (!model) {
      const { config, weights, tokenizer } = await this.host.elder(a.base);
      model = {
        id, name: a.name, config, tokenizerJson: tokenizer.toJSON(), tokenizerId: 'bpe1024-v2', params: weights.length, bestValLoss: a.playsAfter, bestStep: a.steps, steps: a.steps, trainTokens: a.trainTokens,
        pages: a.pages, backend: a.backend, trainedAt: a.trainedAt, weights: mergeAdapter(weights, a.data, loraLayout(config, a.rank, a.alpha))
      };
      this.merged.clear(); // one at a time: each is as large as the Elder
      this.merged.set(id, model);
    }
    return model;
  }

  public async rename(id: string, name: string): Promise<void> {
    const a = this.adapters.find((x) => x.id === id);
    if (!a || a.name === name) return;
    a.name = name;
    await saveAdapter(a);
    this.host.adaptersChanged();
  }

  public async forgetLesson(id: string): Promise<void> {
    this.merged.delete(id);
    this.setAdapters(this.adapters.filter((a) => a.id !== id));
    await deleteAdapter(id);
    await this.sync.remove(id).catch((err) => console.warn('[Sync] The online copy stays for now:', err));
  }
}

async function uploadMemories(memories: Memory[]): Promise<void> {
  for (let i = 0; i < memories.length; i += 50) {
    const part = memories.slice(i, i + 50).map((m) => ({ id: m.id, text: m.text.slice(0, 400), at: m.at, vector: Array.from(m.vector!, (v) => Number(v.toFixed(5))) }));
    await request('/v1/memories', { method: 'POST', body: JSON.stringify({ memories: part }) });
  }
}

