/** The companions' mind: model, knowledge and memories behind one small interface. Everything heavy runs in mind.worker.ts. */
import { FACTS } from './facts.js';
import { LOCAL_LIMIT, dropMemories, forgetEverything, loadMemories, loadState, recall, saveMemories, saveState } from './memory.js';
import type { Memory } from './memory.js';
import { EMBEDDER, chooseModel, mindHardware } from './models.js';
import type { MindModel } from './models.js';
import type { ChatMessage, MindReply, MindRequest } from './mind.worker.js';

export interface Persona { id: string; name: string; character: string; opening: string }
export interface Turn { from: 'player' | 'companion'; text: string }
export interface MindView {
  status: 'off' | 'loading' | 'ready' | 'failed';
  progress: number;
  /** What would be, or was, downloaded. */
  model: MindModel | null;
  problem: string;
  memories: readonly Memory[];
}

export const BIT: Persona = {
  id: 'bit', name: 'Bit', opening: 'Hi! Ask me about this world, or about how your model learns.',
  character: 'You are Bit, a small cheerful robot who helps the player in the game NeuroArena.'
};

const WANTED_KEY = 'na_mind_v1';
const HOST = String((import.meta as { env?: Record<string, unknown> }).env?.VITE_MODEL_HOST ?? '') || undefined;
type Ask = MindRequest extends infer R ? R extends { id: number } ? Omit<R, 'id'> : never : never;

/**
 * Exactly what the model is told. A model this small follows what stands closest to the question, so the
 * facts stand right before it, best one first, and the instructions stay short.
 */
export function buildPrompt(persona: Persona, situation: string, facts: readonly string[], memories: readonly string[], turns: readonly Turn[], question: string): ChatMessage[] {
  const known = [...memories.map((m) => `You remember: ${m}`), ...facts];
  const task = known.length > 0
    ? `${known.join('\n')}\n\nUsing only the text above, answer in one or two short sentences: ${question}`
    : `You know nothing about this. Say so kindly, in one sentence: ${question}`;
  // Earlier answers mislead it more than they help, except when the question makes no sense without them.
  const followUp = question.trim().split(/\s+/).length <= 3;
  return [
    { role: 'system', content: `${persona.character} You speak to the player as "you". ${situation}` },
    ...(followUp ? turns.slice(-2) : []).map((t): ChatMessage => ({ role: t.from === 'player' ? 'user' : 'assistant', content: t.text.slice(0, 200) })),
    { role: 'user', content: task }
  ];
}

export class Mind {
  private worker: Worker | null = null;
  private next = 1;
  private readonly waiting = new Map<number, { reply: (r: MindReply) => void; fail: (e: Error) => void }>();
  private readonly listeners = new Set<() => void>();
  private view: MindView = { status: 'off', progress: 0, model: null, problem: '', memories: [] };
  private facts: Array<{ text: string; vector?: Float32Array }> = FACTS.map((text) => ({ text }));
  private writing = Promise.resolve();
  /** Moves memories that no longer fit into the online account. Resolves to false when there is none. */
  public onOverflow: ((memories: Memory[]) => Promise<boolean>) | null = null;
  /** Finds memories that live online. */
  public recallOnline: ((vector: Float32Array) => Promise<string[]>) | null = null;

  constructor() {
    void loadMemories().then((memories) => this.set({ memories: [...memories, ...this.view.memories] }), () => { /* private window: remembers until the tab closes */ });
    void mindHardware().then((h) => { if (!this.view.model) this.set({ model: chooseModel(h) }); });
  }

  public readonly getSnapshot = (): MindView => this.view;
  public readonly subscribe = (listener: () => void): (() => void) => { this.listeners.add(listener); return () => void this.listeners.delete(listener); };
  private set(part: Partial<MindView>): void { this.view = { ...this.view, ...part }; this.listeners.forEach((l) => l()); }

  /** The player agreed to the download before, so the files are already in this browser. */
  public get wanted(): boolean { try { return localStorage.getItem(WANTED_KEY) === 'on'; } catch { return false; } }

  // ------------------------------------------------------------ The worker

  private start(): Worker {
    const worker = new Worker(new URL('./mind.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data }: MessageEvent<MindReply>) => {
      const w = this.waiting.get(data.id);
      if (!w) return;
      if ('progress' in data || 'token' in data) return w.reply(data);
      this.waiting.delete(data.id);
      if ('error' in data) w.fail(new Error(data.error));
      else w.reply(data);
    };
    worker.onerror = () => this.end('The model could not run in this browser.');
    return worker;
  }
  private end(reason: string): void {
    this.worker?.terminate();
    this.worker = null;
    for (const w of this.waiting.values()) w.fail(new Error(reason));
    this.waiting.clear();
  }
  private ask(request: Ask, onPart?: (r: MindReply) => void): Promise<Extract<MindReply, { done: true }>> {
    this.worker ??= this.start();
    const id = this.next++;
    return new Promise((resolve, reject) => {
      this.waiting.set(id, { reply: (r) => ('done' in r ? resolve(r) : onPart?.(r)), fail: reject });
      this.worker!.postMessage({ ...request, id });
    });
  }

  /** Downloads the model on first use, or opens it from this browser. */
  public async enable(): Promise<void> {
    if (this.view.status === 'loading' || this.view.status === 'ready') return;
    this.set({ status: 'loading', progress: 0, problem: '' });
    let model = this.view.model ?? chooseModel(await mindHardware());
    try {
      const load = (m: MindModel) => this.ask({ kind: 'load', model: m, host: HOST }, (r) => 'progress' in r && this.set({ progress: r.progress }));
      try {
        await load(model);
      } catch (err) {
        if (model.device !== 'webgpu') throw err;
        console.warn('[Mind] The graphics card cannot run this model, using WebAssembly:', err);
        this.end('restarting');
        model = chooseModel({ webgpu: false, f16: false });
        this.set({ progress: 0, model });
        await load(model);
      }
      try { localStorage.setItem(WANTED_KEY, 'on'); } catch { /* asked again next time */ }
      await this.prepare();
      this.set({ status: 'ready', progress: 1, model });
    } catch (err) {
      this.end('failed');
      this.set({ status: 'failed', problem: navigator.onLine ? `The model could not be loaded: ${err instanceof Error ? err.message : String(err)}` : 'You are offline, and the model is not in this browser yet.' });
    }
  }

  /** Meaning vectors for the facts (kept between visits) and for memories made while the model was off. */
  private async prepare(): Promise<void> {
    const key = `facts ${EMBEDDER.revision}`;
    const saved = await loadState<Array<{ text: string; vector: Float32Array }>>(key).catch(() => undefined);
    if (saved?.length === FACTS.length && saved.every((f, i) => f.text === FACTS[i])) this.facts = saved;
    else {
      const { vectors } = await this.ask({ kind: 'embed', texts: [...FACTS] });
      this.facts = FACTS.map((text, i) => ({ text, vector: vectors![i] }));
      await saveState(key, this.facts).catch(() => {});
    }
    await this.embedMemories();
  }

  private async embedMemories(): Promise<void> {
    const bare = this.view.memories.filter((m) => !m.vector);
    if (bare.length === 0) return;
    const { vectors } = await this.ask({ kind: 'embed', texts: bare.map((m) => m.text) });
    const done = new Map(bare.map((m, i) => [m.id, { ...m, vector: vectors![i] }]));
    this.set({ memories: this.view.memories.map((m) => done.get(m.id) ?? m) });
    await saveMemories([...done.values()]).catch(() => {});
  }

  // ------------------------------------------------------------ Talking

  /** Streams an answer. Returns it with the facts and memories it was given, so the player can check it. */
  public async talk(persona: Persona, situation: string, turns: readonly Turn[], question: string, onText: (text: string) => void): Promise<{ text: string; fact?: string; used: string[]; tokensPerSecond: number }> {
    const { vectors } = await this.ask({ kind: 'embed', texts: [question] });
    const query = vectors![0];
    // When one fact clearly answers the question it goes alone, and the player sees it word for word.
    const [sure] = recall(query, this.facts, 1, 0.42).map((f) => f.text);
    const facts = sure ? [sure] : recall(query, this.facts, 2).map((f) => f.text);
    const online = this.recallOnline ? await Promise.race([this.recallOnline(query).catch(() => []), new Promise<string[]>((r) => setTimeout(() => r([]), 1200))]) : [];
    const memories = [...recall(query, this.view.memories, 2).map((m) => m.text), ...online].slice(0, 3);
    let text = '';
    const { tokensPerSecond = 0 } = await this.ask({ kind: 'chat', messages: buildPrompt(persona, situation, facts, memories, turns, question), maxTokens: 70 }, (r) => {
      if ('token' in r) onText((text += r.token).trimStart());
    });
    return { text: text.trim(), fact: sure, used: [...facts, ...memories], tokensPerSecond };
  }
  public stop(): void { this.worker?.postMessage({ id: 0, kind: 'stop' } satisfies MindRequest); }

  // ------------------------------------------------------------ Remembering

  /** Something worth remembering happened. One sentence, written in the third person. */
  public remember(text: string): void {
    const memory: Memory = { id: crypto.randomUUID(), text, at: Date.now() };
    this.set({ memories: [...this.view.memories, memory] });
    this.writing = this.writing.then(async () => {
      await saveMemories([memory]);
      if (this.view.status === 'ready') await this.embedMemories();
      await this.trim();
    }).catch((err) => console.warn('[Mind] A memory could not be stored:', err));
  }

  private async trim(): Promise<void> {
    const extra = this.view.memories.slice(0, Math.max(0, this.view.memories.length - LOCAL_LIMIT));
    if (extra.length === 0) return;
    const withMeaning = extra.filter((m) => m.vector);
    if (withMeaning.length > 0 && this.onOverflow) await this.onOverflow(withMeaning).catch(() => false);
    await this.forget(extra.map((m) => m.id));
  }

  public async forget(ids: readonly string[]): Promise<void> {
    const gone = new Set(ids);
    this.set({ memories: this.view.memories.filter((m) => !gone.has(m.id)) });
    await dropMemories(ids);
  }
  public async forgetAll(): Promise<void> {
    this.set({ memories: [] });
    await forgetEverything();
  }
}
