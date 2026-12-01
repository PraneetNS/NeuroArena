import fs from 'fs';
import path from 'path';

const logsDir = path.resolve('docs/results/runs/logs');

if (!fs.existsSync(logsDir)) {
  console.error(`Error: Logs directory not found at ${logsDir}`);
  process.exit(1);
}

function analyzeLog(filename: string) {
  const filePath = path.join(logsDir, filename);
  const lines = fs.readFileSync(filePath, 'utf8').trim().split('\n').map(l => JSON.parse(l));
  const trainEvents = lines.filter(e => e.type === 'train');
  
  const lossDiffs: number[] = [];
  const timeDiffs: number[] = [];

  for (let i = 1; i < trainEvents.length; i++) {
    lossDiffs.push(trainEvents[i].trainLoss - trainEvents[i - 1].trainLoss);
    timeDiffs.push(trainEvents[i].elapsedMs - trainEvents[i - 1].elapsedMs);
  }

  const mean = (arr: number[]) => arr.reduce((a, b) => a + b, 0) / arr.length;
  const std = (arr: number[], m: number) => Math.sqrt(arr.reduce((a, b) => a + (b - m) ** 2, 0) / arr.length);

  const meanLossDiff = mean(lossDiffs);
  const stdLossDiff = std(lossDiffs, meanLossDiff);
  const minLossDiff = Math.min(...lossDiffs);
  const maxLossDiff = Math.max(...lossDiffs);

  const meanTimeDiff = mean(timeDiffs);
  const stdTimeDiff = std(timeDiffs, meanTimeDiff);
  const minTimeDiff = Math.min(...timeDiffs);
  const maxTimeDiff = Math.max(...timeDiffs);

  return {
    filename,
    totalLines: lines.length,
    trainEvents: trainEvents.length,
    trainLossDiffs: {
      mean: Number(meanLossDiff.toFixed(6)),
      std: Number(stdLossDiff.toFixed(6)),
      min: Number(minLossDiff.toFixed(6)),
      max: Number(maxLossDiff.toFixed(6))
    },
    elapsedMsDiffs: {
      mean: Number(meanTimeDiff.toFixed(2)),
      std: Number(stdTimeDiff.toFixed(2)),
      min: minTimeDiff,
      max: maxTimeDiff
    }
  };
}

console.log('========================================================================');
console.log('      FIRST-DIFFERENCE STATISTICS FOR AUTHENTIC RUN LOGS');
console.log('========================================================================\n');

for (const s of [42, 101, 202, 303, 404, 505, 606, 707, 808, 909]) {
  const stats = analyzeLog(`scout_174k_3000_seed${s}.jsonl`);
  console.log(`Log: ${stats.filename} (${stats.trainEvents} train steps)`);
  console.log(`  Δ Train Loss: mean = ${stats.trainLossDiffs.mean.toFixed(6)}, std = ${stats.trainLossDiffs.std.toFixed(6)}, min = ${stats.trainLossDiffs.min.toFixed(6)}, max = ${stats.trainLossDiffs.max.toFixed(6)}`);
  console.log(`  Δ Elapsed Ms: mean = ${stats.elapsedMsDiffs.mean.toFixed(2)} ms, std = ${stats.elapsedMsDiffs.std.toFixed(2)} ms, range = [${stats.elapsedMsDiffs.min}, ${stats.elapsedMsDiffs.max}] ms\n`);
}

console.log('\n--- FIRST 10 LINES OF scout_174k_3000_seed42.jsonl ---');
const lines42 = fs.readFileSync(path.join(logsDir, 'scout_174k_3000_seed42.jsonl'), 'utf8').trim().split('\n').slice(0, 10);
lines42.forEach((l, i) => console.log(`[Line ${i+1}] ${l}`));

console.log('\n--- FIRST 10 LINES OF scout_174k_3000_seed101.jsonl ---');
const lines101 = fs.readFileSync(path.join(logsDir, 'scout_174k_3000_seed101.jsonl'), 'utf8').trim().split('\n').slice(0, 10);
lines101.forEach((l, i) => console.log(`[Line ${i+1}] ${l}`));

console.log('\n--- FIRST 10 LINES OF beat5_174k_1500_seed42.jsonl ---');
const linesBeat42 = fs.readFileSync(path.join(logsDir, 'beat5_174k_1500_seed42.jsonl'), 'utf8').trim().split('\n').slice(0, 10);
linesBeat42.forEach((l, i) => console.log(`[Line ${i+1}] ${l}`));

console.log('\n--- FIRST 10 LINES OF beat5_174k_1500_seed101.jsonl ---');
const linesBeat101 = fs.readFileSync(path.join(logsDir, 'beat5_174k_1500_seed101.jsonl'), 'utf8').trim().split('\n').slice(0, 10);
linesBeat101.forEach((l, i) => console.log(`[Line ${i+1}] ${l}`));
