# Offline Integrity, Deterministic Seeding & Anti-Cheat Architecture

This document describes the 100% offline security and anti-tamper architecture used in NeuroArena.

---

## 1. Zero Network Dependency
- NeuroArena does not require any active internet connection or backend server to execute gameplay, training, daily challenges, or ghost multiplayer duels.
- Airplane mode testing validates zero telemetry or dropped frames.

## 2. Seed-Deterministic PRNG Simulation
- All biome terrain parameters (noise level $\sigma$, class overlap $\rho$, outlier rate $\epsilon$, feature scales) are derived deterministically using a custom Lehmer Linear Congruential PRNG (`SeedPRNG`).
- Daily challenges generate an identical reproducible test distribution worldwide based solely on the current UTC date string.

## 3. Atomic Dual-Layer Save System
- Saves are serialized as versioned JSON.
- Every save operation writes to an atomic `.bak` copy before overwriting the main save file. If an abrupt application termination occurs mid-training, the fallback loader gracefully restores from the `.bak` file with zero data corruption.

## 4. Rolling SHA-256 Training Log Chains & Reproduction Guard
- Worker JSONL logs emitted by `packages/ml-core/src/gpu/trainer.worker.ts` and `scripts/run_beat5_10seeds.mjs` chain every line through `RollingLogChain` (`packages/ml-core/src/logChain.ts`), recording `commit`, `configHash`, `prevHash`, and `lineHash = SHA-256(prevHash + "\n" + canonicalJson(payload))`.
- Completed runs emit a sealing `type: "footer"` line binding `sealedLines`, `bestValTok`, `finalValTok`, `wallClockMs`, and the terminal `lineHash`.
- `pnpm results --reproduce 2` verifies every Beat 5 log chain via `verifyChainedJsonl` and live-re-runs 2 randomly chosen seeds on WebGPU, failing non-zero if final validation loss drifts by more than `0.03` nats/tok.
