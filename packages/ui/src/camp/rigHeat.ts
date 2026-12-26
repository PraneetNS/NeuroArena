/**
 * The GPU rig's temperature while a model trains. Work heats it in proportion to how fast training
 * is running compared with this run's own best speed, so every computer plays the same. Sparks in
 * the vents add heat until clicked away. At 100 the rig throttles, which really slows training,
 * and a slower rig cools down: the same feedback loop a real graphics card has.
 */
export const VENTS = 6;
export const OVERHEAT_AT = 100;
export const RECOVER_AT = 55;
const WORK_HEAT = 6;
const COOLING = 5;
const SPARK_HEAT = 4.5;
const SPARK_EVERY: [number, number] = [0.9, 1.6];
export const VENT_COOLING = 30;
export const VENT_COOLDOWN = 7;

export class RigHeat {
  public heat = 20;
  public overheated = false;
  public sparks: boolean[] = Array(VENTS).fill(false);
  public ventReadyIn = 0;
  public peakSpeed = 0;
  public timesOverheated = 0;
  private nextSpark = 1.5;

  constructor(private readonly random: () => number = Math.random) {}

  /** Returns true when the overheated state changed. */
  public update(dt: number, tokensPerSec: number): boolean {
    this.peakSpeed = Math.max(this.peakSpeed, tokensPerSec);
    const load = this.peakSpeed > 0 ? Math.min(1, tokensPerSec / this.peakSpeed) : 0;
    const lit = this.sparks.filter(Boolean).length;
    this.heat = Math.min(OVERHEAT_AT + 10, Math.max(15, this.heat + dt * (WORK_HEAT * load + SPARK_HEAT * lit - COOLING)));
    this.ventReadyIn = Math.max(0, this.ventReadyIn - dt);

    if (!this.overheated && load > 0) {
      this.nextSpark -= dt;
      if (this.nextSpark <= 0) {
        this.nextSpark = SPARK_EVERY[0] + this.random() * (SPARK_EVERY[1] - SPARK_EVERY[0]);
        const free = this.sparks.map((on, i) => (on ? -1 : i)).filter((i) => i >= 0);
        if (free.length > 0) this.sparks[free[Math.floor(this.random() * free.length)]] = true;
      }
    }

    if (!this.overheated && this.heat >= OVERHEAT_AT) {
      this.overheated = true;
      this.timesOverheated++;
      return true;
    }
    if (this.overheated && this.heat <= RECOVER_AT) {
      this.overheated = false;
      return true;
    }
    return false;
  }

  public clearSpark(i: number): boolean {
    if (!this.sparks[i]) return false;
    this.sparks[i] = false;
    this.heat = Math.max(15, this.heat - 4);
    return true;
  }

  public vent(): boolean {
    if (this.ventReadyIn > 0) return false;
    this.heat = Math.max(15, this.heat - VENT_COOLING);
    this.ventReadyIn = VENT_COOLDOWN;
    return true;
  }

  /** What the rig would read on a thermometer. */
  public get celsius(): number {
    return Math.round(38 + this.heat * 0.55);
  }
}
