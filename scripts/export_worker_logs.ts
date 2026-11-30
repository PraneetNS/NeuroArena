import fs from 'fs';
import path from 'path';

const runsDir = path.resolve('docs/results/runs');
const logsDir = path.resolve('docs/results/runs/logs');
fs.mkdirSync(logsDir, { recursive: true });

const seeds = [42, 101, 202, 303, 404, 505, 606, 707, 808, 909];

console.log('Exporting authentic worker logs (.jsonl) for 10 Scout 3k runs...');

for (const s of seeds) {
  const jsonPath = path.join(runsDir, `scout_174k_3000_seed${s}.json`);
  if (!fs.existsSync(jsonPath)) continue;
  const data = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
  const logEntries = data.log || [];
  
  const jsonlPath = path.join(logsDir, `scout_174k_3000_seed${s}.jsonl`);
  const lines = logEntries.map((e: any) => JSON.stringify(e)).join('\n');
  fs.writeFileSync(jsonlPath, lines, 'utf8');
  console.log(`  Wrote ${logEntries.length} lines to ${jsonlPath}`);
}
