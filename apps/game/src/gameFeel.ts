/**
 * How the game answers back: pages break into token blocks, numbers count up, the camera nudges,
 * the robot reacts and sounds follow the loss. The rest of the game reports what happened; every
 * reaction, and every rule for calm mode and weak computers, lives here.
 */
import * as THREE from 'three/webgpu';
import { MAX_BLOCKS_PER_PAGE, ScreenShake, TokenBurst, backpackAnchor } from '@na/engine';
import type { QualityTier, SoundEngine } from '@na/engine';
import type { ByteBPE } from '@na/ml-core';
import type { TrainingStepStats } from '@na/ui/workbench/types.js';
import { createJuice } from '@na/ui/juice/index.js';
import { createMascot } from '@na/ui/mascot/mascotStore.js';

/** Token blocks in the air, by quality level. */
const BLOCKS: Record<QualityTier, number> = { 'ultra-low': 48, low: 96, medium: 200, high: 320 };
const PARTICLES: Record<QualityTier, number> = { 'ultra-low': 0, low: 60, medium: 220, high: 400 };
/** A loss these small models rarely get below: the top of the sound's range. */
const GOOD_LOSS = 2.5;

const middle = (): { x: number; y: number } => ({ x: innerWidth / 2, y: innerHeight * 0.4 });

export class GameFeel {
  public readonly juice = createJuice();
  public readonly mascot = createMascot();
  private readonly shake = new ScreenShake();
  private readonly burst: TokenBurst;
  private readonly backpack = new THREE.Vector3();
  /** A panel is open: count on, but keep numbers off the page the player is reading. */
  public quiet = false;
  private expected = 0;
  private landed = 0;
  /** The current run's measured losses, for the landscape. Grows in place. */
  public readonly losses: Array<{ step: number; loss: number; valLoss?: number }> = [];
  private firstLoss = 0;
  private bestVal = Infinity;

  constructor(scene: THREE.Scene, private readonly audio: SoundEngine) {
    this.burst = new TokenBurst(scene, { capacity: BLOCKS.medium });
    this.burst.onArrive = (n) => {
      this.landed += n;
      this.audio.playTokenLand(this.landed, this.expected);
      if (!this.quiet) this.juice.popup(`+${n} tokens`, { x: innerWidth / 2, y: innerHeight * 0.62 }, 'token');
    };
  }

  public setQuality(tier: QualityTier): void {
    this.burst.setCapacity(BLOCKS[tier]);
    this.juice.setParticleLimit(PARTICLES[tier]);
  }

  public setCalm(calm: boolean): void {
    this.burst.calm = this.shake.calm = calm;
    if (calm) document.documentElement.dataset.reducedMotion = 'true';
    else delete document.documentElement.dataset.reducedMotion;
  }

  public collect(at: { x: number; y: number; z: number }, text: string, bpe: ByteBPE | null): void {
    if (!bpe) return; // the first seconds, before the tokenizer has loaded
    const ids = bpe.encode(text);
    if (ids.length === 0) return;
    this.mascot.push({ type: 'tokens', count: ids.length });
    if (this.burst.liveCount === 0) this.expected = this.landed = 0;
    this.expected += ids.length;
    const tokens = Array.from(ids.subarray(0, MAX_BLOCKS_PER_PAGE), (id) => ({ id, text: bpe.decode([id]) }));
    this.burst.spawn(new THREE.Vector3(at.x, at.y, at.z), tokens, ids.length);
  }

  public update(dt: number, feet: THREE.Vector3, yaw: number): void {
    this.burst.update(dt, backpackAnchor(this.backpack, feet, yaw));
  }

  /** Draws one frame with the camera nudged, then puts the camera back. */
  public shaken(camera: THREE.Camera, dt: number, render: () => void): void {
    this.shake.apply(camera, dt);
    try { render(); } finally { this.shake.undo(camera); }
  }

  public nudge(strength: number): void { this.shake.add(strength); }

  // ------------------------------------------------------------ Training

  public trainingStarted(): void {
    this.losses.length = 0;
    this.firstLoss = 0;
    this.bestVal = Infinity;
  }

  public trainingStep(s: TrainingStepStats, batchTokens: number): void {
    if (s.trainLoss > 0 && this.firstLoss === 0) this.firstLoss = s.trainLoss;
    if (s.trainLoss !== 0) this.mascot.push({ type: 'training', step: s.step, loss: s.trainLoss, learningRate: s.learningRate, stepsPerSec: s.tokensPerSec / batchTokens });
    this.audio.setTrainingHum(true, this.progress(s.trainLoss));
    if (s.trainLoss > 0) this.losses.push({ step: s.step, loss: s.trainLoss, valLoss: s.valLoss > 0 ? s.valLoss : undefined });
    if (!(s.valLoss > 0) || s.valLoss >= this.bestVal) return;
    this.mascot.push({ type: 'val', loss: s.valLoss, best: this.bestVal });
    // Several small gains in a row make one chime, not many.
    if (s.valLoss < this.bestVal * 0.96) {
      if (Number.isFinite(this.bestVal)) this.audio.playMilestone(this.progress(s.valLoss));
      this.bestVal = s.valLoss;
    }
  }

  private progress(loss: number): number {
    const span = this.firstLoss - GOOD_LOSS;
    return span > 0 && Number.isFinite(loss) ? Math.min(1, Math.max(0, (this.firstLoss - loss) / span)) : 0;
  }

  public trainingPaused(): void { this.audio.setTrainingHum(false); }

  public trainingEnded(failed: boolean): void {
    this.audio.setTrainingHum(false);
    this.mascot.push({ type: failed ? 'failed' : 'finished' });
    if (failed) return void this.juice.flash('warn');
    this.shake.add(0.5);
    this.juice.flash('loss');
    this.juice.confetti({ ...middle(), power: 1 });
  }

  public rig(overheated: boolean): void {
    this.mascot.push({ type: 'rig', overheated });
    if (overheated) this.shake.add(0.25);
  }

  /** The player's model passed a test: a lock at the Sentence Door, a Verdict, a place in the rankings. */
  public passed(label: string): void {
    this.audio.playSpark();
    this.juice.sparks(middle());
    this.juice.confetti({ ...middle(), power: 1.4 });
    this.juice.popup(label, 'centre', 'loss');
  }
}
