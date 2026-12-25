import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ByteBPE } from '../packages/ml-core/src/tokenizers/bpe.ts';
import { NGramEngine } from '../packages/ml-core/src/ngram/ngramEngine.ts';

const tokenizer = ByteBPE.fromJSON(readFileSync('apps/game/public/data/bpe_1024.json', 'utf8'));

test('the Loom repeats what it counted and frays on what it never saw', () => {
  const engine = new NGramEngine(tokenizer, tokenizer.vocabSize);
  engine.build(Uint16Array.from(tokenizer.encode('the good lord speaks to the good lord again. '.repeat(40))), 3);

  const known = engine.generate('the good', 3, 1, 0, 'kn');
  assert.equal(known.text, 'the good lord');
  assert.ok(!known.backoffEvents[0].frayed);

  const unknown = engine.generate('zebra xylophone', 3, 1, 0, 'kn');
  assert.ok(unknown.backoffEvents[0].frayed);
  assert.ok(unknown.backoffEvents[0].resolvedOrder < 3);
});
