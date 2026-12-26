/** Checks on everything a browser sends. Each returns the clean value or throws a BadRequest that says what is wrong. */
export class BadRequest extends Error {}

export const GAMES = ['purified', 'ghosts'] as const;
/** The largest score the game itself can produce, where there is one. */
const TOP_SCORE = { purified: 85, ghosts: 100_000 } as const;

/** Letters of any language, without invisible or direction-changing characters. */
export function cleanName(value: unknown, least = 2, most = 24): string {
  if (typeof value !== 'string') throw new BadRequest('A name is missing.');
  const name = value.normalize('NFKC').replace(/[\p{C}\p{Zl}\p{Zp}]/gu, '').replace(/\s+/g, ' ').trim();
  if ([...name].length < least || [...name].length > most) throw new BadRequest(`Names have ${least} to ${most} characters.`);
  return name;
}

const number = (value: unknown, what: string, min: number, max: number, whole = false): number => {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max || (whole && !Number.isInteger(value))) {
    throw new BadRequest(`${what} must be ${whole ? 'a whole number' : 'a number'} from ${min} to ${max}.`);
  }
  return value;
};

export interface Evaluation {
  modelId: string; modelName: string; params: number; trainTokens: number; backend: 'webgpu' | 'cpu-wasm';
  plays: number; python: number; wiki: number;
}

/**
 * No model this small gets near half a bit per character on text it has not seen, and guessing
 * bytes at random costs eight. Anything outside is a mistake or an invention.
 */
const bits = (value: unknown, what: string): number => number(value, what, 0.5, 16);

export function cleanEvaluation(body: any): Evaluation {
  if (typeof body?.modelId !== 'string' || !/^[\w-]{1,64}$/.test(body.modelId)) throw new BadRequest('modelId is missing.');
  if (body.backend !== 'webgpu' && body.backend !== 'cpu-wasm') throw new BadRequest('backend must be webgpu or cpu-wasm.');
  return {
    modelId: body.modelId, modelName: cleanName(body.modelName, 1, 40), backend: body.backend,
    params: number(body.params, 'params', 1_000, 10_000_000, true), trainTokens: number(body.trainTokens, 'trainTokens', 0, 100_000_000, true),
    plays: bits(body.plays, 'plays'), python: bits(body.python, 'python'), wiki: bits(body.wiki, 'wiki')
  };
}

export function cleanScore(body: any): { game: (typeof GAMES)[number]; score: number } {
  if (!GAMES.includes(body?.game)) throw new BadRequest(`game must be one of ${GAMES.join(', ')}.`);
  const game = body.game as (typeof GAMES)[number];
  return { game, score: number(body.score, 'score', 0, TOP_SCORE[game], true) };
}

// ---------------------------------------------------------------- Adapters, habits and memories

export const MAX_WEIGHTS = { bytes: 5 * 1024 * 1024, files: 20 } as const;
export type WeightsKind = 'adapter' | 'habits';

export function cleanWeightsPath({ kind, id }: Record<string, string>): { kind: WeightsKind; id: string } {
  if ((kind !== 'adapter' && kind !== 'habits') || !/^[\w-]{1,64}$/.test(id)) throw new BadRequest('There is no such file.');
  return { kind, id };
}

/** An adapter starts with NALR; habits are gzipped. Keeps the store from becoming anyone's file host. */
export const looksLikeWeights = (kind: WeightsKind, d: Uint8Array): boolean =>
  d.length > 20 && (kind === 'adapter' ? String.fromCharCode(...d.subarray(0, 4)) === 'NALR' : d[0] === 0x1f && d[1] === 0x8b);

export const VECTOR_SIZE = 384;
export function cleanVector(value: unknown): number[] {
  if (!Array.isArray(value) || value.length !== VECTOR_SIZE || !value.every((v) => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= 1.001) || value.every((v) => v === 0)) throw new BadRequest(`vector must be ${VECTOR_SIZE} numbers from -1 to 1.`);
  return value.map((v) => Number(v.toFixed(5)));
}

export function cleanMemories(body: any): Array<{ id: string; text: string; at: number; vector: number[] }> {
  const list = body?.memories;
  if (!Array.isArray(list) || list.length === 0 || list.length > 50) throw new BadRequest('Send 1 to 50 memories.');
  return list.map((m) => {
    if (typeof m?.id !== 'string' || !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(m.id)) throw new BadRequest('A memory has no valid id.');
    if (typeof m.text !== 'string') throw new BadRequest('A memory has no text.');
    const text = m.text.replace(/[\p{Cc}\p{Cf}]/gu, ' ').trim();
    if (text === '' || [...text].length > 400) throw new BadRequest('A memory has 1 to 400 characters.');
    return { id: m.id, text, at: number(m.at, 'at', 0, 4e12), vector: cleanVector(m.vector) };
  });
}
