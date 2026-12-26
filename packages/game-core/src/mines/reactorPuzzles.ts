/**
 * Attention puzzles. One word (the query) needs information from exactly one earlier word (the
 * key). Every key comes before its query, because a language model can only look back.
 */
import { MineId } from './mines.js';

export interface ReactorPuzzle {
  mine: MineId;
  words: string[];
  query: number;
  key: number;
  /** What the query is looking for. */
  ask: string;
  /** What the value carries back. */
  why: string;
}

const p = (mine: MineId, text: string, query: number, key: number, ask: string, why: string): ReactorPuzzle => ({ mine, words: text.split(' '), query, key, ask, why });

export const REACTOR_PUZZLES: readonly ReactorPuzzle[] = [
  p('forest', 'Romeo loves Juliet and she loves him', 4, 2, 'Who is "she"?', '"she" takes its meaning from Juliet.'),
  p('forest', 'The king is old but his crown shines', 5, 1, 'Whose crown is "his"?', '"his" points back to the king.'),
  p('forest', 'Hamlet saw the ghost and it spoke', 5, 3, 'What is "it"?', '"it" is the ghost, not Hamlet.'),
  p('forest', 'The queen drank the wine and she fell', 6, 1, 'Who is "she"?', '"she" is the queen.'),
  p('forest', 'My sword is sharp so draw it not', 6, 1, 'What is "it"?', '"it" is the sword.'),
  p('swamp', 'name = "Ada" size = 4 print( name )', 7, 2, 'Which value does this "name" hold?', 'The name was set to "Ada" at the start.'),
  p('swamp', 'def add(a, b): return a + b', 6, 2, 'Where was this "b" introduced?', '"b" is the second thing add receives.'),
  p('swamp', 'if x > 0: print(x) else: print(0)', 5, 0, 'Which word does "else:" belong to?', 'Every else answers an earlier if.'),
  p('swamp', 'open ( name [ 0 ] )', 6, 1, 'Which bracket does the last one close?', 'The last ) closes the first (.'),
  p('swamp', 'count = 3 price = 2 count * price', 8, 5, 'What number does this "price" hold?', 'price was set to 2.'),
  p('ruins', 'Helium is a gas and it is light', 5, 0, 'What is "it"?', '"it" is helium.'),
  p('ruins', 'Curie found radium and she won prizes', 4, 0, 'Who is "she"?', '"she" is Curie.'),
  p('ruins', 'Mars looks red because its dust has iron', 4, 0, 'Whose dust is "its"?', '"its" points back to Mars.'),
  p('ruins', 'A bee visits flowers and it makes honey', 5, 1, 'What is "it"?', 'The bee makes honey, not the flowers.'),
  p('ruins', 'The [[ Nile ]] is a river', 3, 1, 'Which mark does "]]" close?', 'Wiki links open with [[ and close with ]].')
];

/** `count` different puzzles, from one mine or from all of them. */
export function drawPuzzles(count: number, mine: MineId | null, random: () => number = Math.random): ReactorPuzzle[] {
  const pool = REACTOR_PUZZLES.filter((x) => mine === null || x.mine === mine);
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool.slice(0, count);
}
