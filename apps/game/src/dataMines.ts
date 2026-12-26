/**
 * The three Data Mines in play. Walk up to a crystal, press E three times, and its text goes to the
 * Vault like any page. Each mine has its own kind of text, so what you mine shapes what your model
 * can write.
 */
import * as THREE from 'three/webgpu';
import { MineSite, STRIKES_PER_CRYSTAL } from '@na/engine';
import { INGOTS, MINES, MineDef, MineId, MinesProgress, VaultManager, crystalFault, crystalPage, loadMinesProgress, mineTexts, saveMinesProgress } from '@na/game-core';

export const MAX_STAMINA = 100;
const STAMINA_PER_SECOND = 5;

export interface MineStrike {
  mine: MineDef;
  /** The crystal broke and its text went to the Vault. */
  broke: boolean;
  /** The Vault was full, so nothing was added. */
  full: boolean;
  /** This mine has given everything it has. */
  emptied: boolean;
  /** Not enough stamina for this strike. */
  tired: boolean;
  cost: number;
  /** The broken crystal carries noise, a copy or poison. */
  faulty: boolean;
}

export class DataMines {
  public readonly progress: MinesProgress = loadMinesProgress();
  private readonly sites: MineSite[];
  public stamina = MAX_STAMINA;

  /** `cost` gives the stamina one strike takes in a mine, which depends on the tokenizer in use. */
  constructor(scene: THREE.Scene, ground: (x: number, z: number) => number, private readonly vault: VaultManager, private readonly cost: (id: MineId) => number) {
    this.sites = MINES.map((m) => new MineSite(m.id, m.x, m.z, m.color, ground));
    for (const site of this.sites) scene.add(site.group);
  }

  /** The mine the player is standing in, if any. */
  public mineAt(p: THREE.Vector3): MineDef | null {
    return MINES.find((m) => (p.x - m.x) ** 2 + (p.z - m.z) ** 2 < m.radius * m.radius) ?? null;
  }

  /** Crystals not yet taken from this mine. */
  public remaining(id: MineId): number {
    return Math.max(0, mineTexts(id).length - this.progress.mined[id]);
  }

  /** The crystal within reach and its mine, if any. */
  private target(p: THREE.Vector3): { site: MineSite; mine: MineDef; index: number } | null {
    for (let i = 0; i < this.sites.length; i++) {
      const index = this.sites[i].nearest(p);
      if (index >= 0 && this.remaining(MINES[i].id) > 0) return { site: this.sites[i], mine: MINES[i], index };
    }
    return null;
  }

  public prompt(p: THREE.Vector3): string | null {
    const t = this.target(p);
    if (!t) return null;
    const left = t.site.crystals[t.index].strength;
    const cost = this.cost(t.mine.id);
    if (this.stamina < cost) return `Catch your breath (${Math.floor(this.stamina)} of ${cost} stamina)`;
    return `${left === STRIKES_PER_CRYSTAL ? 'Break the crystal' : `Strike again (${left} left)`}, ${cost} stamina`;
  }

  /** Records that the player arrived. Returns true the first time. */
  public visit(id: MineId): boolean {
    if (this.progress.visited.includes(id)) return false;
    this.progress.visited.push(id);
    saveMinesProgress(this.progress);
    return true;
  }

  public strike(p: THREE.Vector3): MineStrike | null {
    const t = this.target(p);
    if (!t) return null;
    const cost = this.cost(t.mine.id);
    const result: MineStrike = { mine: t.mine, broke: false, full: false, emptied: false, tired: false, cost, faulty: false };
    if (this.stamina < cost) {
      result.tired = true;
      return result;
    }
    this.stamina -= cost;
    if (!t.site.strike(t.index)) return result;
    const page = crystalPage(t.mine.id, this.progress.mined[t.mine.id]);
    if (!page || !this.vault.harvest(page)) {
      result.full = Boolean(page);
      t.site.crystals[t.index].strength = STRIKES_PER_CRYSTAL; // nothing was taken, so it stays
      t.site.crystals[t.index].grown = 1;
      return result;
    }
    result.broke = true;
    result.faulty = crystalFault(this.progress.mined[t.mine.id]) !== null;
    this.progress.mined[t.mine.id]++;
    this.progress.ingots += INGOTS.crystal;
    result.emptied = this.remaining(t.mine.id) === 0;
    saveMinesProgress(this.progress);
    return result;
  }

  public update(dt: number, time: number, p: THREE.Vector3): void {
    this.stamina = Math.min(MAX_STAMINA, this.stamina + STAMINA_PER_SECOND * dt);
    this.sites.forEach((site, i) => site.update(dt, time, p, this.remaining(MINES[i].id)));
  }
}
