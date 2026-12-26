/** Draws the other players: a simple glowing figure with its name, gliding between the positions that arrive. */
import * as THREE from 'three/webgpu';
import { tokenRgb } from '@na/ml-core';
import type { LiveClient } from './liveClient.js';

const body = new THREE.ConeGeometry(0.42, 1.15, 6);
const head = new THREE.IcosahedronGeometry(0.3, 0);

interface Figure { group: THREE.Group; material: THREE.MeshStandardMaterial; label: THREE.Sprite; seen: boolean }

function nameTag(name: string): THREE.Sprite {
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [384, 72];
  const ctx = canvas.getContext('2d')!;
  ctx.font = '600 34px "Chakra Petch", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineWidth = 8;
  ctx.strokeStyle = 'rgba(7, 10, 15, 0.9)';
  ctx.strokeText(name, 192, 36, 370);
  ctx.fillStyle = '#7DEBFF';
  ctx.fillText(name, 192, 36, 370);
  // Brighter than white: the darker art styles would otherwise sink it into the ground.
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(canvas), color: new THREE.Color(4, 4, 4), transparent: true, depthTest: false, depthWrite: false, fog: false }));
  sprite.renderOrder = 10;
  sprite.scale.set(4.2, 0.79, 1);
  sprite.position.y = 2.35;
  return sprite;
}

export class OtherPlayers {
  private readonly figures = new Map<number, Figure>();
  constructor(private readonly scene: THREE.Scene, private readonly live: LiveClient, private readonly ground: (x: number, z: number) => number) {}

  public update(dt: number, time: number): void {
    for (const [id, f] of this.figures) if (!this.live.others.has(id)) this.remove(id, f);
    const ease = 1 - Math.exp(-dt * 9);
    for (const { id, name, at } of this.live.others.values()) {
      if (!at) continue;
      const f = this.figures.get(id) ?? this.add(id, name);
      const p = f.group.position;
      const [x, z, turn, moving] = at;
      // Far away means a jump, not a walk.
      const k = !f.seen || Math.hypot(x - p.x, z - p.z) > 15 ? 1 : ease;
      f.seen = true;
      p.x += (x - p.x) * k;
      p.z += (z - p.z) * k;
      p.y = this.ground(p.x, p.z) + (moving ? Math.abs(Math.sin(time * 9 + id)) * 0.12 : 0);
      const gap = turn - f.group.rotation.y;
      f.group.rotation.y += Math.atan2(Math.sin(gap), Math.cos(gap)) * k;
    }
  }

  private add(id: number, name: string): Figure {
    const colour = new THREE.Color(...tokenRgb(id));
    const material = new THREE.MeshStandardMaterial({ color: colour, emissive: colour, emissiveIntensity: 1.1, flatShading: true });
    const group = new THREE.Group();
    const torso = new THREE.Mesh(body, material);
    torso.position.y = 0.6;
    const top = new THREE.Mesh(head, material);
    top.position.y = 1.42;
    const label = nameTag(name);
    group.add(torso, top, label);
    this.scene.add(group);
    const figure = { group, material, label, seen: false };
    this.figures.set(id, figure);
    return figure;
  }

  private remove(id: number, { group, material, label }: Figure): void {
    this.scene.remove(group);
    material.dispose();
    label.material.map?.dispose();
    label.material.dispose();
    this.figures.delete(id);
  }
}
