import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  cleanShards,
  extract3Grams,
  jaccardSimilarity
} from '../packages/game-core/src/cleaner.ts';
import type { Shard } from '../packages/game-core/src/types.ts';
import { SHAKESPEARE_CLEAN_CORPUS } from '../packages/game-core/src/data/shakespeare.ts';

function makeShard(id: string, text: string): Shard {
  return {
    id,
    text,
    sourceId: `src-${id}`,
    position: { x: 0, y: 10, z: 0 },
    tag: 'clean',
    regionId: 'test',
    length: text.length
  };
}

/** Pulls non-overlapping clean prose slices from the real training corpus so dictionary hits are authentic. */
function cleanSlices(count: number, length = 300): string[] {
  const out: string[] = [];
  for (let i = 0; i < count; i++) {
    let text = SHAKESPEARE_CLEAN_CORPUS[i % SHAKESPEARE_CLEAN_CORPUS.length];
    let idx = i + 1;
    while (text.length < length) {
      text += ' ' + SHAKESPEARE_CLEAN_CORPUS[idx % SHAKESPEARE_CLEAN_CORPUS.length];
      idx++;
    }
    out.push(text.slice(0, length).trim());
  }
  return out;
}

const LENIENT_LEN = { minTextLength: 50, maxTextLength: 5000 };

test('cleanShards keeps clean text and preserves input order', () => {
  const texts = cleanSlices(3, 300);
  const shards = texts.map((t, i) => makeShard(`clean-${i}`, t));
  const result = cleanShards(shards, { ...LENIENT_LEN, minDictionaryHitRate: 0.7 });

  assert.equal(result.beforeCount, 3);
  assert.equal(result.afterCount, 3);
  assert.equal(result.droppedCount, 0);
  assert.deepEqual(result.kept.map((s) => s.id), ['clean-0', 'clean-1', 'clean-2']);
  assert.deepEqual(result.removed, []);
});

test('cleanShards rejects text outside length bounds and accepts exact boundaries', () => {
  const [base] = cleanSlices(1, 300);
  const exactMin = base.slice(0, 120);
  const tooShort = base.slice(0, 119);
  const exactMax = base.slice(0, 180);
  const tooLong = base.slice(0, 181);

  const result = cleanShards(
    [
      makeShard('too-short', tooShort),
      makeShard('exact-min', exactMin),
      makeShard('exact-max', exactMax),
      makeShard('too-long', tooLong)
    ],
    {
      minTextLength: 120,
      maxTextLength: 180,
      minDictionaryHitRate: 0,
      maxNonAlphaRatio: 1,
      maxUppercaseRatio: 1,
      dedupeEnabled: false
    }
  );

  assert.deepEqual(result.kept.map((s) => s.id), ['exact-min', 'exact-max']);
  assert.deepEqual(result.removed.map((r) => r.shard.id), ['too-short', 'too-long']);
  for (const item of result.removed) {
    assert.match(item.reason, /Length/);
  }
});

test('cleanShards rejects junk based on non-alpha, uppercase, and dictionary hit rate', () => {
  const [normal] = cleanSlices(1, 250);
  const noisy = '### @@@ $$$ %%% ^^^ &&& *** ((( ))) !!! ??? 123 456 789 --- === +++ ~~~ ||| ::: ;;; <<< >>>';
  const shouting = normal.toUpperCase();
  const gibberish = 'zqxjkvp qwrtypl mnbvcxz fghjkld poiuytre lkjhgfd mnbvcxza qazwsxed rfvtgbyh nujmikol pwertqaz';

  const result = cleanShards(
    [
      makeShard('normal', normal),
      makeShard('noisy', noisy),
      makeShard('shouting', shouting),
      makeShard('gibberish', gibberish)
    ],
    {
      minTextLength: 50,
      maxTextLength: 500,
      minDictionaryHitRate: 0.7,
      maxNonAlphaRatio: 0.35,
      maxUppercaseRatio: 0.2
    }
  );

  assert.deepEqual(result.kept.map((s) => s.id), ['normal']);
  const reasons = new Map(result.removed.map((r) => [r.shard.id, r.reason]));
  assert.match(reasons.get('noisy')!, /nonAlphaRatio/);
  assert.match(reasons.get('shouting')!, /uppercaseRatio/);
  assert.match(reasons.get('gibberish')!, /dictionaryHitRate/);
});

test('cleanShards deduplicates exact and near-duplicate shards unless dedupe is disabled', () => {
  const [base, distinct] = cleanSlices(2, 320);
  const nearDup = `${base} extra`;
  const sim = jaccardSimilarity(extract3Grams(base), extract3Grams(nearDup));
  assert.ok(sim > 0.8 && sim < 1.0, `Expected near-duplicate similarity in (0.8, 1), got ${sim}`);

  const shards = [
    makeShard('orig', base),
    makeShard('exact', base),
    makeShard('near', nearDup),
    makeShard('distinct', distinct)
  ];

  const deduped = cleanShards(shards, {
    ...LENIENT_LEN,
    minDictionaryHitRate: 0.7,
    nearDedupeThreshold: sim
  });
  assert.deepEqual(deduped.kept.map((s) => s.id), ['orig', 'distinct']);
  assert.deepEqual(deduped.removed.map((r) => r.shard.id), ['exact', 'near']);
  for (const item of deduped.removed) {
    assert.match(item.reason, /Near duplicate/);
  }

  const relaxed = cleanShards(shards, {
    ...LENIENT_LEN,
    minDictionaryHitRate: 0.7,
    nearDedupeThreshold: sim + 0.01
  });
  assert.deepEqual(relaxed.kept.map((s) => s.id), ['orig', 'near', 'distinct']);

  const noDedupe = cleanShards(shards, {
    ...LENIENT_LEN,
    minDictionaryHitRate: 0.7,
    dedupeEnabled: false
  });
  assert.equal(noDedupe.afterCount, 4);
  assert.equal(noDedupe.droppedCount, 0);
});

test('cleanShards handles empty inputs and default thresholds', () => {
  assert.deepEqual(cleanShards([], {}), {
    beforeCount: 0,
    afterCount: 0,
    droppedCount: 0,
    kept: [],
    removed: []
  });

  const [shortClean] = cleanSlices(1, 200);
  const defaultResult = cleanShards([makeShard('short', shortClean)], {});
  assert.equal(defaultResult.afterCount, 0);
  assert.equal(defaultResult.droppedCount, 1);
  assert.match(defaultResult.removed[0].reason, /\[1200, 3800\]/);
});

test('extract3Grams and jaccardSimilarity handle short and empty texts', () => {
  assert.deepEqual([...extract3Grams('')], []);
  assert.deepEqual([...extract3Grams('Hello world')], ['hello world']);
  assert.equal(jaccardSimilarity(new Set(), new Set()), 1.0);
  assert.equal(jaccardSimilarity(new Set(['a b c']), new Set()), 0.0);
  assert.equal(jaccardSimilarity(new Set(['a', 'b']), new Set(['b', 'c'])), 1 / 3);
});
