/** Talks to the Refinery worker. A pattern that takes too long ends the worker, never the game. */
import type { MatchRange, RefineryItem, RefineryOutcome, RefineryPipeline } from '@na/game-core';
import type { RefineryReply, RefineryRequest } from './refinery.worker.js';

type Ask = { kind: 'refine'; items: RefineryItem[]; pipeline: RefineryPipeline } | { kind: 'find'; text: string; pipeline: RefineryPipeline };

export class RefineryClient {
  private worker: Worker | null = null;
  private next = 1;
  private readonly waiting = new Map<number, { resolve: (r: RefineryReply) => void; reject: (e: Error) => void; timer: ReturnType<typeof setTimeout> }>();

  private ask(request: Ask, seconds: number): Promise<RefineryReply> {
    this.worker ??= this.start();
    const id = this.next++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => this.stop('One of your patterns takes too long. Repeats inside repeats, such as (a+)+, are the usual reason.'), seconds * 1000);
      this.waiting.set(id, { resolve, reject, timer });
      this.worker!.postMessage({ ...request, id } satisfies RefineryRequest);
    });
  }

  private start(): Worker {
    const worker = new Worker(new URL('./refinery.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data }: MessageEvent<RefineryReply>) => {
      const w = this.waiting.get(data.id);
      if (!w) return;
      this.waiting.delete(data.id);
      clearTimeout(w.timer);
      if (data.error) w.reject(new Error(data.error));
      else w.resolve(data);
    };
    worker.onerror = () => this.stop('The Refinery could not start in this browser.');
    return worker;
  }

  /** Ends the worker; whoever is waiting is told why. */
  public stop(reason = 'Stopped.'): void {
    this.worker?.terminate();
    this.worker = null;
    for (const w of this.waiting.values()) {
      clearTimeout(w.timer);
      w.reject(new Error(reason));
    }
    this.waiting.clear();
  }

  public async refine(items: RefineryItem[], pipeline: RefineryPipeline): Promise<RefineryOutcome[]> {
    return (await this.ask({ kind: 'refine', items, pipeline }, 8)).outcomes!;
  }

  public async find(text: string, pipeline: RefineryPipeline): Promise<MatchRange[]> {
    return (await this.ask({ kind: 'find', text, pipeline }, 3)).matches!;
  }
}
