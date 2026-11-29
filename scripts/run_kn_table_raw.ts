import crypto from 'crypto';
import { getTrainTokens, getValTokens, CORPUS_PROVENANCE } from '../packages/ml-core/src/data/validation.ts';
import { NGramEngine } from '../packages/ml-core/src/ngram/ngramEngine.ts';

async function main() {
  console.log('========================================================================');
  console.log('  DISCRETE N-GRAM ENGINE BENCHMARK TABLE (ORDERS 1..5)');
  console.log('========================================================================\n');

  const allTrainTokens = getTrainTokens();
  const valTokens = getValTokens();
  const charsPerTokenVal = CORPUS_PROVENANCE.charsPerToken.val;

  const valHash = crypto
    .createHash('sha256')
    .update(Buffer.from(valTokens.buffer, valTokens.byteOffset, valTokens.byteLength))
    .digest('hex');

  console.log(`Validation Set: 214,980 tokens (SHA-256: ${valHash})`);
  console.log(`Characters per token (Val): ${charsPerTokenVal.toFixed(6)}\n`);

  const vaultSizes = [
    { name: '25k', count: 25000 },
    { name: '100k', count: 100000 },
    { name: '174k', count: 174151 },
    { name: '400k', count: 400000 },
    { name: 'full', count: allTrainTokens.length }
  ];

  console.log('--- VAULT ARRAY HASHES ---');
  for (const vs of vaultSizes) {
    const slice = allTrainTokens.subarray(0, vs.count);
    const hash = crypto
      .createHash('sha256')
      .update(Buffer.from(slice.buffer, slice.byteOffset, slice.byteLength))
      .digest('hex');
    console.log(`Vault ${vs.name.padEnd(8)}: ${vs.count.toLocaleString().padStart(9)} tokens | SHA-256: ${hash}`);
  }

  const engine = new NGramEngine();
  console.log(`\nDiscounts used (KN D1..D5): [${engine.discounts.join(', ')}]`);
  console.log(`Naive Add-k used (k1..k5): [${engine.naiveK.join(', ')}]\n`);

  console.log('--------------------------------------------------------------------------------------------------------------------------------');
  console.log('| Vault     | N | KN Val (nats/tok) | KN Val (nats/char) | Naive Val (tok) | Naive Val (char) | Entries    | Seen %   | Build Ms |');
  console.log('--------------------------------------------------------------------------------------------------------------------------------');

  for (const vs of vaultSizes) {
    const slice = allTrainTokens.subarray(0, vs.count);
    const eng = new NGramEngine();
    const buildMs = eng.build(slice, 5);

    for (let n = 1; n <= 5; n++) {
      const knRes = eng.valLoss(n, valTokens, charsPerTokenVal, 'kn');
      const naiveRes = eng.valLoss(n, valTokens, charsPerTokenVal, 'naive');
      const mem = eng.getMemoryStats(n);
      const seen = eng.calculateValSeenFraction(n, valTokens);

      const vName = n === 1 ? vs.name.padEnd(9) : '         ';
      const nStr = String(n).padStart(1);
      const knTok = knRes.valLossPerToken.toFixed(4).padStart(17);
      const knChar = knRes.valLossPerChar.toFixed(4).padStart(18);
      const naiveTok = naiveRes.valLossPerToken.toFixed(4).padStart(15);
      const naiveChar = naiveRes.valLossPerChar.toFixed(4).padStart(16);
      const entries = mem.entries.toLocaleString().padStart(10);
      const seenPct = (seen * 100).toFixed(2).padStart(7) + '%';
      const bMs = (n === 1 ? buildMs.toFixed(1) : '-').padStart(8);

      console.log(`| ${vName} | ${nStr} | ${knTok} | ${knChar} | ${naiveTok} | ${naiveChar} | ${entries} | ${seenPct} | ${bMs} |`);
    }
    console.log('--------------------------------------------------------------------------------------------------------------------------------');
  }
}

main().catch(console.error);
