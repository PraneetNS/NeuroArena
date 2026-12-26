/** Runs the player's own patterns away from the game, so a pattern that never finishes can be stopped. */
import { MatchRange, RefineryItem, RefineryOutcome, RefineryPipeline, findMatches, refine } from '@na/game-core/refinery';

export type RefineryRequest =
  | { id: number; kind: 'refine'; items: RefineryItem[]; pipeline: RefineryPipeline }
  | { id: number; kind: 'find'; text: string; pipeline: RefineryPipeline };
export type RefineryReply = { id: number; outcomes?: RefineryOutcome[]; matches?: MatchRange[]; error?: string };

self.onmessage = ({ data }: MessageEvent<RefineryRequest>) => {
  try {
    self.postMessage(data.kind === 'refine'
      ? { id: data.id, outcomes: refine(data.items, data.pipeline) }
      : { id: data.id, matches: findMatches(data.text, data.pipeline) });
  } catch (err) {
    self.postMessage({ id: data.id, error: err instanceof Error ? err.message : String(err) });
  }
};
