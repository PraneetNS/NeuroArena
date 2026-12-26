/**
 * Hallucination Ghosts. A ghost haunts a mine when the player's model is badly surprised by that
 * mine's kind of text: it needs more than HAUNTED_ABOVE_BITS bits to guess each character. The
 * measurement is real, on text no crystal and no training page contains.
 */
import { ByteBPE, PlayerModel, toTinyGPT } from '@na/ml-core';
import { HAUNTED_ABOVE_BITS, MineId, mineExam } from '@na/game-core';

/** Bits the model needs per character of `text`: its loss, spread over letters rather than pieces. */
export function bitsPerChar(model: PlayerModel, text: string): number {
  const net = toTinyGPT(model);
  const ids = Array.from(ByteBPE.fromJSON(model.tokenizerJson).encode(text));
  const T = model.config.contextLen;
  let nats = 0;
  for (let i = 0; i + 1 < ids.length; i += T) {
    const targets = ids.slice(i + 1, i + 1 + T);
    const inputs = ids.slice(i, i + targets.length);
    nats += (net.forward(inputs, 1, inputs.length, Uint16Array.from(targets)).loss ?? 0) * inputs.length;
  }
  return nats / Math.LN2 / Math.max(1, text.length);
}

export interface Haunting {
  mine: MineId;
  bits: number;
  haunted: boolean;
}

/** `unseenPlays` is held-out play text; the other two mines bring their own. */
export function measureHauntings(model: PlayerModel, unseenPlays: string, banished: Partial<Record<MineId, string>>): Haunting[] {
  return (['forest', 'swamp', 'ruins'] as const).map((mine) => {
    const bits = bitsPerChar(model, mine === 'forest' ? unseenPlays : mineExam(mine));
    return { mine, bits, haunted: bits > HAUNTED_ABOVE_BITS && banished[mine] !== model.id };
  });
}
