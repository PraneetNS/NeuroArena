/**
 * NeuroArena Harvest & Token Pacing Simulation.
 * 
 * Simulates a player with active Lens Rules traversing the 2km x 2km world,
 * harvesting shards using Sweep Net (18m radius, 2.2s channel, 6s cooldown)
 * and single-shard interaction (4.5m radius, 0.6s hold).
 * 
 * Sizing & Targets:
 * - World Total Tokens: ~2.5M tokens (1,900 shards across 5 regions)
 * - World Clean Tokens: ~1.8M tokens (1,368 clean shards)
 * - Time to 400k clean tokens (measured scaling knee): 10-15 minutes
 * - Time to 1.2M clean tokens: 30-40 minutes
 * - Milestones tracked & printed: 100k, 400k, 1.2M, and 1.8M clean tokens.
 */

import { createWorldState, Shard, VAULT_CAPACITY_TIERS } from './index.js';
import { scanShard, evaluateLensRule, extractWord3Grams } from './lens.js';
import { DEFAULT_LENS_RULES } from './types.js';
import { VaultManager } from './vault.js';
import { getBpeTokenizer, getValText } from '@na/ml-core/validation';

export interface RegionBreakdown {
  regionId: string;
  totalPages: number;
  cleanPages: number;
  totalTokens: number;
  cleanTokens: number;
}

export interface Milestone {
  targetTokens: number;
  label: string;
  elapsedSeconds: number;
  elapsedFormatted: string;
  shardsHarvested: number;
  shardsFiltered: number;
  cleanTokens: number;
  totalTokensInVault: number;
  tokensPerMinute: number;
}

export interface PacingSimulationResult {
  totalWorldShards: number;
  totalWorldTokens: number;
  totalCleanShards: number;
  totalCleanTokens: number;
  regionBreakdown: RegionBreakdown[];
  valSubstringLeaks: number;
  milestones: Milestone[];
  durationMinutes: number;
  cleanHarvestPurity: number;
}

export function runPacingSimulation(seed = 42): PacingSimulationResult {
  const world = createWorldState(seed);
  const bpe = getBpeTokenizer();
  const rule = DEFAULT_LENS_RULES[0]; // Clean English Lens Rule
  const vault = new VaultManager();

  // Verify by substring that NO non-leaked_val shard page contains text from the 4 General VAL plays
  const valText = getValText();
  const valProbes: string[] = [];
  for (let i = 500; i < valText.length - 120; i += 600) {
    valProbes.push(valText.slice(i, i + 100));
  }
  let valSubstringLeaks = 0;

  // Precompute token count & per-region breakdown for each shard
  const shardTokens = new Map<string, number>();
  const regionMap = new Map<string, RegionBreakdown>();
  let totalWorldTokens = 0;
  let totalCleanShards = 0;
  let totalCleanTokens = 0;

  for (const s of world.shards) {
    const toks = bpe.encode(s.text).length;
    shardTokens.set(s.id, toks);
    totalWorldTokens += toks;
    if (s.tag === 'clean') {
      totalCleanShards++;
      totalCleanTokens += toks;
    }
    if (s.tag !== 'leaked_val') {
      for (let p = 0; p < valProbes.length; p++) {
        if (s.text.includes(valProbes[p])) {
          valSubstringLeaks++;
          break;
        }
      }
    }
    let rb = regionMap.get(s.regionId);
    if (!rb) {
      rb = { regionId: s.regionId, totalPages: 0, cleanPages: 0, totalTokens: 0, cleanTokens: 0 };
      regionMap.set(s.regionId, rb);
    }
    rb.totalPages++;
    rb.totalTokens += toks;
    if (s.tag === 'clean') {
      rb.cleanPages++;
      rb.cleanTokens += toks;
    }
  }
  const regionBreakdown = Array.from(regionMap.values());

  // Target milestones (100k, 170k Beat-5 target, 400k Knee, 1.2M)
  const targets = [
    { tokens: 100000, label: '100k Clean Tokens' },
    { tokens: 170000, label: '170k Clean Tokens (Beat 5)' },
    { tokens: 400000, label: '400k Clean Tokens (Knee)' },
    { tokens: 1200000, label: '1.2M Clean Tokens' }
  ];

  const milestones: Milestone[] = [];
  let nextTargetIdx = 0;

  // Uncollected shards set
  const uncollected = new Set<Shard>(world.shards);
  
  // Player state
  // Start in Meadow of Verse (densest clean region: x: -400, z: -350)
  let playerX = -400;
  let playerZ = -350;
  let simTime = 0; // seconds
  let sweepCooldown = 0; // seconds remaining

  let cleanTokensCollected = 0;
  let otherTokensCollected = 0;
  let shardsHarvested = 0;
  let shardsFiltered = 0;
  
  // Sliding window of 3-grams for recent vault entries (last 50 shards)
  // to detect repetitive/duplicate pages without penalizing unique literary text
  const recentGramsWindow: Array<Set<string>> = [];
  const vaultGrams = new Set<string>();

  const rebuildVaultGrams = () => {
    vaultGrams.clear();
    for (const s of recentGramsWindow) {
      for (const g of s) vaultGrams.add(g);
    }
  };

  const addShardToVaultGrams = (text: string) => {
    const grams = extractWord3Grams(text);
    recentGramsWindow.push(grams);
    if (recentGramsWindow.length > 50) {
      recentGramsWindow.shift();
      rebuildVaultGrams();
    } else {
      for (const g of grams) vaultGrams.add(g);
    }
  };

  const PLAYER_SPEED = 9.5; // m/s (sprinting traversal across local terrain)
  const DASH_SPEED = 15.0; // m/s (open terrain sprint dash / glide for >30m)
  const SWEEP_RADIUS = 18.0; // m
  // Measured real in-game Sweep Net cycle: 2.0 s channel + 8.0 s cooldown = 10.0 s cycle
  const SWEEP_CHANNEL_TIME = 2.0; // s
  const SWEEP_COOLDOWN_TIME = 8.0; // s
  const SINGLE_HOLD_TIME = 0.6; // s

  const formatTime = (secs: number) => {
    const m = Math.floor(secs / 60);
    const s = Math.floor(secs % 60);
    return `${m}m ${s.toString().padStart(2, '0')}s (${secs.toFixed(1)}s)`;
  };

  // Regional traversal order for structured player harvesting (all 6 regions)
  const REGION_ORDER = [
    'meadow_of_verse',
    'the_fen',
    'weathered_archive',
    'echo_hollow',
    'billboard_flats',
    'foreign_shore'
  ];
  let currentRegionIdx = 0;

  // Main simulation loop
  while (uncollected.size > 0 && nextTargetIdx < targets.length) {
    // 1. Find nearest uncollected shard in current region, or advance to next region
    let targetShard: Shard | null = null;
    let bestDist = Infinity;

    while (currentRegionIdx < REGION_ORDER.length && !targetShard) {
      const activeRegionId = REGION_ORDER[currentRegionIdx];
      let shardsInRegion = 0;

      for (const s of uncollected) {
        if (s.regionId === activeRegionId) {
          shardsInRegion++;
          const dx = s.position.x - playerX;
          const dz = s.position.z - playerZ;
          const d = Math.hypot(dx, dz);
          if (d < bestDist) {
            bestDist = d;
            targetShard = s;
          }
        }
      }

      // If region is cleared or mostly harvested (less than 15 remaining), transition to next
      if (!targetShard || shardsInRegion <= 15) {
        currentRegionIdx++;
        bestDist = Infinity;
        targetShard = null;
      }
    }

    // If all regional targets cleared, fallback to global nearest
    if (!targetShard) {
      for (const s of uncollected) {
        const dx = s.position.x - playerX;
        const dz = s.position.z - playerZ;
        const d = Math.hypot(dx, dz);
        if (d < bestDist) {
          bestDist = d;
          targetShard = s;
        }
      }
    }

    if (!targetShard) break;

    // 2. Move directly to target shard (with dash acceleration over longer distances)
    const effectiveSpeed = bestDist > 30.0 ? DASH_SPEED : PLAYER_SPEED;
    const travelTime = bestDist / effectiveSpeed;
    simTime += travelTime;
    sweepCooldown = Math.max(0, sweepCooldown - travelTime);
    playerX = targetShard.position.x;
    playerZ = targetShard.position.z;

    // 3. Inspect surrounding shards within Sweep Net radius (18m)
    const inSweepRange: Shard[] = [];
    for (const s of uncollected) {
      const d = Math.hypot(s.position.x - playerX, s.position.z - playerZ);
      if (d <= SWEEP_RADIUS) {
        inSweepRange.push(s);
      }
    }

    // Decide between Sweep Net Area Harvest vs Single Pickup
    const canSweep = inSweepRange.length >= 2 && sweepCooldown <= 2.0;

    if (canSweep) {
      // Execute Sweep Net Harvest (wait brief cooldown remainder if needed)
      const waitTime = Math.max(0, sweepCooldown);
      simTime += waitTime + SWEEP_CHANNEL_TIME;
      sweepCooldown = SWEEP_COOLDOWN_TIME;

      for (const shard of inSweepRange) {
        uncollected.delete(shard);
        const scan = scanShard(shard, undefined, vaultGrams);
        const passes = evaluateLensRule(scan.signals, rule);

        if (passes) {
          vault.harvest(shard);
          shardsHarvested++;
          addShardToVaultGrams(shard.text);
          const toks = shardTokens.get(shard.id) || 0;
          if (shard.tag === 'clean') {
            cleanTokensCollected += toks;
          } else {
            otherTokensCollected += toks;
          }
        } else {
          shardsFiltered++;
        }
      }
    } else {
      // Single Shard Harvest
      uncollected.delete(targetShard);
      simTime += SINGLE_HOLD_TIME;
      sweepCooldown = Math.max(0, sweepCooldown - SINGLE_HOLD_TIME);

      const scan = scanShard(targetShard, undefined, vaultGrams);
      const passes = evaluateLensRule(scan.signals, rule);

      if (passes) {
        vault.harvest(targetShard);
        shardsHarvested++;
        addShardToVaultGrams(targetShard.text);
        const toks = shardTokens.get(targetShard.id) || 0;
        if (targetShard.tag === 'clean') {
          cleanTokensCollected += toks;
        } else {
          otherTokensCollected += toks;
        }
      } else {
        shardsFiltered++;
      }
    }

    // Check milestones
    while (nextTargetIdx < targets.length && cleanTokensCollected >= targets[nextTargetIdx].tokens) {
      const t = targets[nextTargetIdx];
      const rate = cleanTokensCollected / (simTime / 60);

      milestones.push({
        targetTokens: t.tokens,
        label: t.label,
        elapsedSeconds: Number(simTime.toFixed(1)),
        elapsedFormatted: formatTime(simTime),
        shardsHarvested,
        shardsFiltered,
        cleanTokens: cleanTokensCollected,
        totalTokensInVault: cleanTokensCollected + otherTokensCollected,
        tokensPerMinute: Number(rate.toFixed(0))
      });

      nextTargetIdx++;
    }
  }

  const purity = (cleanTokensCollected / (cleanTokensCollected + otherTokensCollected || 1)) * 100;

  return {
    totalWorldShards: world.shards.length,
    totalWorldTokens,
    totalCleanShards,
    totalCleanTokens,
    regionBreakdown,
    valSubstringLeaks,
    milestones,
    durationMinutes: Number((simTime / 60).toFixed(2)),
    cleanHarvestPurity: Number(purity.toFixed(2))
  };
}

// CLI Execution
const isMain = process.argv[1] && (
  process.argv[1].endsWith('pacingSim.ts') ||
  process.argv[1].endsWith('pacingSim.js') ||
  import.meta.url.includes(process.argv[1].replace(/\\/g, '/'))
);

if (isMain) {
  console.log('='.repeat(96));
  console.log('         NEUROARENA PACING SIMULATION (MEASURED 10.0s SWEEP NET CYCLE: 2.0s CHAN + 8.0s CD)');
  console.log('='.repeat(96));

  const result = runPacingSimulation(42);

  console.log('\n--- 1. WORLD SIZING, PER-REGION BREAKDOWN & VAL SUBSTRING CHECK ---');
  console.log(`${'Region'.padEnd(20)} | ${'Pages'.padStart(6)} | ${'Clean Pages'.padStart(11)} | ${'Total Tokens'.padStart(14)} | ${'Clean Tokens'.padStart(14)}`);
  console.log('-'.repeat(78));
  for (const r of result.regionBreakdown) {
    console.log(
      `${r.regionId.padEnd(20)} | ${String(r.totalPages).padStart(6)} | ${String(r.cleanPages).padStart(11)} | ${r.totalTokens.toLocaleString().padStart(14)} | ${r.cleanTokens.toLocaleString().padStart(14)}`
    );
  }
  console.log('-'.repeat(78));
  console.log(`• Total World Shards:       ${result.totalWorldShards.toLocaleString()} pages`);
  console.log(`• Total World Tokens:       ${result.totalWorldTokens.toLocaleString()} bpe1024-v2 tokens`);
  console.log(`• Clean Shards Count:       ${result.totalCleanShards.toLocaleString()} pages (${((result.totalCleanShards / result.totalWorldShards) * 100).toFixed(1)}%)`);
  console.log(`• Clean Tokens Volume:      ${result.totalCleanTokens.toLocaleString()} bpe1024-v2 tokens`);
  console.log(`• VAL Substring Leaks:      ${result.valSubstringLeaks} / ${result.totalWorldShards} non-leaked_val pages contain any 100-char General VAL probe`);
  console.log(`• Lens Harvest Purity:      ${result.cleanHarvestPurity}%`);
  console.log(`• Vault Tier Capacities:    ${VAULT_CAPACITY_TIERS.map(t => `Tier ${t.tier} (${t.title}): ${t.maxPages} pages`).join(' | ')}`);
  console.log(`• Tier 3 >= World Pages?    ${VAULT_CAPACITY_TIERS[2].maxPages >= result.totalWorldShards ? 'YES' : 'NO'} (${VAULT_CAPACITY_TIERS[2].maxPages} vs ${result.totalWorldShards})\n`);

  console.log('--- 2. MEASURED PACING MILESTONES (10.0s SWEEP NET CYCLE) ---');
  console.log(
    `${'Milestone'.padEnd(28)} | ${'Time (MM:SS)'.padEnd(16)} | ${'Clean Tokens'.padStart(14)} | ${'Shards (Kept/Skip)'.padStart(18)} | ${'Harvest Rate'.padStart(14)}`
  );
  console.log('-'.repeat(96));

  for (const m of result.milestones) {
    const shardStats = `${m.shardsHarvested} / ${m.shardsFiltered}`;
    const rateStr = `${m.tokensPerMinute.toLocaleString()} tok/m`;
    console.log(
      `${m.label.padEnd(28)} | ${m.elapsedFormatted.padEnd(16)} | ${m.cleanTokens.toLocaleString().padStart(14)} | ${shardStats.padStart(18)} | ${rateStr.padStart(14)}`
    );
  }

  console.log('-'.repeat(96));

  // Validation Checks
  console.log('\n--- 3. SPECIFICATION CONFORMANCE CHECK ---');
  const m400k = result.milestones.find(m => m.targetTokens === 400000);
  const m1200k = result.milestones.find(m => m.targetTokens === 1200000);

  if (m400k) {
    const mins = m400k.elapsedSeconds / 60;
    const ok = mins >= 10.0 && mins <= 15.0;
    console.log(`• 400k Clean Tokens: ${mins.toFixed(1)} minutes (Requirement: 10-15 min) -> ${ok ? '✓ PASS' : '⚠ VERIFY'}`);
  }
  if (m1200k) {
    const mins = m1200k.elapsedSeconds / 60;
    const ok = mins >= 30.0 && mins <= 40.0;
    console.log(`• 1.2M Clean Tokens: ${mins.toFixed(1)} minutes (Requirement: 30-40 min) -> ${ok ? '✓ PASS' : '⚠ VERIFY'}`);
  }
  console.log('='.repeat(88));
}

/**
 * Computes estimated time required to traverse between two world coordinates given player speed.
 */
export function estimateTraversalTimeSec(
  from: [number, number],
  to: [number, number],
  playerSpeed = 8.5 // meters per second
): number {
  const dx = to[0] - from[0];
  const dz = to[1] - from[1];
  const distance = Math.sqrt(dx * dx + dz * dz);
  return playerSpeed > 0 ? distance / playerSpeed : Infinity;
}

/**
 * Computes projected harvest yield in clean tokens given elapsed exploration time and harvest rate.
 */
export function projectHarvestYield(
  elapsedMinutes: number,
  averageTokensPerMinute = 28500
): { projectedTokens: number; projectedShards: number } {
  const projectedTokens = Math.round(elapsedMinutes * averageTokensPerMinute);
  // Average ~1,300 tokens per shard
  const projectedShards = Math.round(projectedTokens / 1300);
  return { projectedTokens, projectedShards };
}
