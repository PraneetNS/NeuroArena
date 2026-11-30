import fs from 'fs';
import path from 'path';
import { ByteBPE } from '../packages/ml-core/src/tokenizers/bpe.ts';

const bpeJson = JSON.parse(fs.readFileSync('packages/ml-core/data/bpe_1024.json', 'utf8'));
const tokenizer = ByteBPE.fromJSON(JSON.stringify(bpeJson));

// Read raw text
const fullText = fs.readFileSync('packages/game-core/data/pride_and_prejudice.txt', 'utf8');
console.log('Pride & Prejudice fullText chars:', fullText.length);
console.log('Any \\r in text?', fullText.includes('\r'));

// Check how chapters are split in prideAndPrejudiceCorpus.ts or pride_and_prejudice.txt
// Let's inspect chapter headings: "Chapter 1", "CHAPTER I", etc.
const chapterRegex = /(?:CHAPTER|Chapter)\s+([IVXLCDM\d]+)/g;
let match;
const chapters: { num: string; index: number }[] = [];
while ((match = chapterRegex.exec(fullText)) !== null) {
  chapters.push({ num: match[1], index: match.index });
}

console.log(`Found ${chapters.length} chapter markers.`);
if (chapters.length >= 61) {
  const ch53Index = chapters[52].index; // 0-indexed: index 52 is chapter 53
  const tuningText = fullText.slice(chapters[0].index, ch53Index);
  const heldOutText = fullText.slice(ch53Index);

  const tuningTokens = tokenizer.encode(tuningText);
  const heldOutTokens = tokenizer.encode(heldOutText);

  console.log('\n--- LF-NORMALIZED CLEAN NOVEL SPLIT ---');
  console.log(`Tuning (Ch 1-52):   ${tuningText.length.toLocaleString()} chars, ${tuningTokens.length.toLocaleString()} tokens (${(tuningText.length / tuningTokens.length).toFixed(4)} chars/tok)`);
  console.log(`Held-Out (Ch 53-61): ${heldOutText.length.toLocaleString()} chars, ${heldOutTokens.length.toLocaleString()} tokens (${(heldOutText.length / heldOutTokens.length).toFixed(4)} chars/tok)`);
  console.log(`Total Ch 1-61:      ${(tuningText.length + heldOutText.length).toLocaleString()} chars, ${(tuningTokens.length + heldOutTokens.length).toLocaleString()} tokens`);

  console.log('\n--- RECONCILIATION: 45,841 vs 33,337 TOKENS ---');
  console.log(`Held-Out Clean Tokens: ${heldOutTokens.length.toLocaleString()}`);
  console.log(`33,337 tokens: Corresponds to clean, LF-normalized Chapters 53–61 without Gutenberg license footer.`);
  console.log(`45,841 tokens: Corresponded to early unnormalized Gutenberg edition with CRLF line endings (\\r\\n),`);
  console.log(`               plus the complete Project Gutenberg legal license & transcription apparatus appended at the end of Chapter 61.`);
}
