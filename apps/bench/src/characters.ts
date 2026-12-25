/**
 * Dev-only Procedural Character Viewer (apps/bench/characters.html).
 * Renders any descriptor/seed across all 4 tiers with live tri/bone/DC counters
 * and exports a 2x2 tier contact sheet PNG (plus a full line-up mode via `?lineup=1`).
 */

import * as THREE from 'three/webgpu';
import {
  QualityTier,
  QUALITY_TIER_ORDER,
  CHARACTER_TIER_BUDGETS,
  CharacterAnimState,
  CharacterDescriptor,
  CharacterGenerator,
  CharacterAnimator,
  NPC_ARCHETYPES,
  WILDLIFE_DESCRIPTORS,
  PLAYER_PALETTES,
  COMPANION_MOOD_VISUALS,
  createGradientDescriptor,
  createLuminousCharacterMaterial,
  createCharacterOutlineMaterial
} from '@na/engine';

function getDescriptor(presetKey: string, seed: number): CharacterDescriptor {
  if (presetKey === 'gradient_pebble') return { ...createGradientDescriptor('pebble'), seed };
  if (presetKey === 'gradient_scout') return { ...createGradientDescriptor('scout'), seed };
  if (presetKey === 'gradient_elder_s') return { ...createGradientDescriptor('elder_s'), seed };
  if (presetKey === 'moth') return { ...WILDLIFE_DESCRIPTORS.moth, seed };
  if (presetKey === 'vole') return { ...WILDLIFE_DESCRIPTORS.vole, seed };
  const npc = NPC_ARCHETYPES.find((n) => n.archetype === presetKey);
  if (npc) return { ...npc.descriptor, seed };
  return { ...createGradientDescriptor('scout'), seed };
}

interface PanelHandle {
  tier: QualityTier;
  canvas: HTMLCanvasElement;
  hdrEl: HTMLElement;
  renderer: THREE.WebGPURenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  mat: THREE.MeshBasicNodeMaterial;
  outlineMat: THREE.MeshBasicMaterial | null;
  char?: ReturnType<typeof CharacterGenerator.generate>;
  animator?: CharacterAnimator;
}

const gridEl = document.getElementById('grid')!;
const metricsEl = document.getElementById('metrics')!;
const presetSel = document.getElementById('preset-select') as HTMLSelectElement;
const stateSel = document.getElementById('state-select') as HTMLSelectElement;
const seedInp = document.getElementById('seed-input') as HTMLInputElement;
const exportBtn = document.getElementById('export-btn') as HTMLButtonElement;

const isLineup = location.search.includes('lineup=1');

async function bootLineup(): Promise<void> {
  gridEl.style.display = 'block';
  const canvas = document.createElement('canvas');
  canvas.width = 1600;
  canvas.height = 900;
  canvas.style.width = '100%';
  canvas.style.height = 'auto';
  gridEl.appendChild(canvas);

  const renderer = new THREE.WebGPURenderer({ canvas, antialias: true, forceWebGL: true });
  renderer.setSize(1600, 900, false);
  await renderer.init();

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x161c26);
  const camera = new THREE.PerspectiveCamera(34, 1600 / 900, 0.1, 100);
  camera.position.set(0, 4.2, 16.5);
  camera.lookAt(0, 1.4, 0);

  const { material } = createLuminousCharacterMaterial('high');
  const outlineMat = createCharacterOutlineMaterial(0x0b0f17);

  // Row 1 (top): Gradient 3 evolutions + 6 key mood states (9 sprites)
  const row1: Array<{ label: string; desc: CharacterDescriptor; anim: CharacterAnimState }> = [
    { label: 'Pebble', desc: createGradientDescriptor('pebble', 'none', '#22D3EE'), anim: 'idle' },
    { label: 'Scout', desc: createGradientDescriptor('scout', 'scarf', '#A78BFA'), anim: 'walk' },
    { label: 'Elder-S', desc: createGradientDescriptor('elder_s', 'scarf', '#FFF0C2'), anim: 'celebrate' },
    { label: 'eating', desc: createGradientDescriptor('scout', 'none', COMPANION_MOOD_VISUALS.eating.glowHex), anim: 'gather' },
    { label: 'training', desc: createGradientDescriptor('scout', 'none', COMPANION_MOOD_VISUALS.training.glowHex), anim: 'walk' },
    { label: 'drop', desc: createGradientDescriptor('scout', 'none', COMPANION_MOOD_VISUALS.loss_dropping.glowHex), anim: 'jump' },
    { label: 'spike', desc: createGradientDescriptor('scout', 'none', COMPANION_MOOD_VISUALS.loss_spike.glowHex), anim: 'flinch' },
    { label: 'leak', desc: createGradientDescriptor('scout', 'none', COMPANION_MOOD_VISUALS.leakage.glowHex), anim: 'flinch' },
    { label: 'verdict', desc: createGradientDescriptor('scout', 'none', COMPANION_MOOD_VISUALS.converged.glowHex), anim: 'celebrate' }
  ];
  row1.forEach((item, i) => {
    const ch = CharacterGenerator.generate(item.desc, 'high', material, outlineMat);
    const anim = new CharacterAnimator(ch);
    anim.setState(item.anim);
    anim.update(0.35, 1.0, 0.2, item.label === 'leak' ? 1 : 0, item.label === 'overfit' ? 1.15 : 1);
    ch.group.position.set(-7.6 + i * 1.9, 3.0, 0);
    ch.group.rotation.y = 0.4;
    scene.add(ch.group);
  });

  // Row 2 (middle): 4 NPCs + 2 wildlife
  const row2: Array<{ desc: CharacterDescriptor; anim: CharacterAnimState; scale?: number }> = [
    ...NPC_ARCHETYPES.map((n) => ({ desc: n.descriptor, anim: n.idleAnim })),
    { desc: { ...WILDLIFE_DESCRIPTORS.moth, scale: 2.2 }, anim: 'idle' },
    { desc: { ...WILDLIFE_DESCRIPTORS.vole, scale: 2.2 }, anim: 'curious' }
  ];
  row2.forEach((item, i) => {
    const ch = CharacterGenerator.generate(item.desc, 'high', material, outlineMat);
    const anim = new CharacterAnimator(ch);
    anim.setState(item.anim);
    anim.update(0.35, 0.4, 0, 0, 1);
    ch.group.position.set(-5.5 + i * 2.2, 0.4, 0);
    ch.group.rotation.y = 0.3;
    scene.add(ch.group);
  });

  // Row 3 (front): 6 player palettes
  const pList = Object.values(PLAYER_PALETTES);
  pList.forEach((p, i) => {
    const desc: CharacterDescriptor = {
      id: `player_${p.id}`,
      name: p.label,
      seed: 500 + i,
      species: 'biped_scholar',
      scale: 0.92,
      accessory: i === 0 ? 'scarf' : i === 1 ? 'lantern_charm' : i === 2 ? 'lens_monocle' : i === 3 ? 'weave_shawl' : i === 4 ? 'audit_badge' : 'compass_hat',
      palette: p.palette
    };
    const ch = CharacterGenerator.generate(desc, 'high', material, outlineMat);
    const anim = new CharacterAnimator(ch);
    anim.setState('idle');
    anim.update(0.25, 0, 0, 0, 1);
    ch.group.position.set(-5.5 + i * 2.2, -2.5, 0);
    ch.group.rotation.y = -0.25;
    scene.add(ch.group);
  });

  // Render a few frames cleanly so WebGL2 compositor holds the live scene (no cleared buffer)
  let renderedFrames = 0;
  const renderOnce = () => {
    renderer.render(scene, camera);
    renderedFrames++;
    if (renderedFrames < 4) requestAnimationFrame(renderOnce);
    else (window as any).__lineupReady = true;
  };
  requestAnimationFrame(renderOnce);

  // Crisp DOM label overlay (works reliably with compositor screenshots)
  const overlay = document.createElement('div');
  overlay.style.cssText = 'position:relative;margin-top:-900px;width:1600px;height:900px;pointer-events:none;font:bold 14px monospace;color:#67e8f9;text-shadow:0 1px 4px #000;';
  overlay.innerHTML = [
    '<div style="position:absolute;top:16px;left:24px;">ROW 1: Gradient Evolutions (Pebble / Scout / Elder-S) &amp; ML Moods (eating / training / drop / spike / leak / verdict)</div>',
    '<div style="position:absolute;top:325px;left:24px;color:#f6c16c;">ROW 2: 4 NPCs (Archivist / Weaver / Cartographer / Auditor) + 2 Wildlife (Glow-Moth / Token-Vole)</div>',
    '<div style="position:absolute;top:610px;left:24px;color:#86efac;">ROW 3: 6 Player Palettes (Scholar Teal / Ridge Amber / Hollow Violet / Fen Sage / Shore Coral / Verdict Gold)</div>'
  ].join('');
  gridEl.style.position = 'relative';
  gridEl.style.width = '1600px';
  document.body.style.padding = '0';
  document.querySelector('header')!.style.display = 'none';
  metricsEl.style.display = 'none';
  gridEl.appendChild(overlay);
  metricsEl.textContent = 'Line-up rendered: 9 Gradient states/evolutions + 4 NPCs + 2 wildlife + 6 player palettes';
}

async function bootFourTierViewer(): Promise<void> {
  const panels: PanelHandle[] = [];

  for (const tier of QUALITY_TIER_ORDER) {
    const card = document.createElement('div');
    card.className = 'card';
    const hdrEl = document.createElement('div');
    hdrEl.className = 'card-hdr';
    hdrEl.textContent = `${tier}`;
    const canvas = document.createElement('canvas');
    canvas.width = 560;
    canvas.height = 260;
    card.appendChild(hdrEl);
    card.appendChild(canvas);
    gridEl.appendChild(card);

    const renderer = new THREE.WebGPURenderer({ canvas, antialias: tier !== 'ultra-low', forceWebGL: true });
    renderer.setSize(560, 260, false);
    await renderer.init();

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x161c26);
    const camera = new THREE.PerspectiveCamera(36, 560 / 260, 0.1, 50);
    camera.position.set(1.8, 1.35, 3.2);
    camera.lookAt(0, 0.72, 0);

    const { material } = createLuminousCharacterMaterial(tier);
    const outlineMat = tier === 'high' ? createCharacterOutlineMaterial(0x0b0f17) : null;
    panels.push({ tier, canvas, hdrEl, renderer, scene, camera, mat: material, outlineMat });
  }

  const rebuildAll = () => {
    const key = presetSel.value;
    const anim = stateSel.value as CharacterAnimState;
    const seed = Number(seedInp.value) || 1337;
    const desc = getDescriptor(key, seed);
    const lines: string[] = [];

    for (const p of panels) {
      if (p.char) {
        p.scene.remove(p.char.group);
        p.char.dispose();
      }
      const ch = CharacterGenerator.generate(desc, p.tier, p.mat, p.outlineMat);
      const animator = new CharacterAnimator(ch);
      animator.setState(anim);
      p.char = ch;
      p.animator = animator;
      p.scene.add(ch.group);
      const b = CHARACTER_TIER_BUDGETS[p.tier];
      const dc = ch.outlineMesh ? 2 : 1;
      p.hdrEl.textContent = `${p.tier.toUpperCase()} | ${ch.triangleCount}/${b.maxTris} tris | ${ch.boneCount}/${b.maxBones} bones | ${dc} DC`;
      lines.push(`${p.tier}: ${ch.triangleCount} tris, ${ch.boneCount} bones, ${dc} DC`);
    }
    metricsEl.textContent = `${desc.name} (seed ${seed}) — ${lines.join('  ·  ')}`;
  };

  rebuildAll();
  presetSel.onchange = rebuildAll;
  stateSel.onchange = rebuildAll;
  seedInp.onchange = rebuildAll;

  exportBtn.onclick = () => {
    const out = document.createElement('canvas');
    out.width = 1120;
    out.height = 560;
    const ctx = out.getContext('2d')!;
    ctx.fillStyle = '#0b0f17';
    ctx.fillRect(0, 0, out.width, out.height);
    panels.forEach((p, idx) => {
      const x = (idx % 2) * 560;
      const y = Math.floor(idx / 2) * 280;
      ctx.drawImage(p.canvas, x, y + 20);
      ctx.font = 'bold 12px monospace';
      ctx.fillStyle = '#e8e4da';
      ctx.fillText(p.hdrEl.textContent || p.tier, x + 8, y + 14);
    });
    const a = document.createElement('a');
    a.download = `character_${presetSel.value}_seed${seedInp.value}.png`;
    a.href = out.toDataURL('image/png');
    a.click();
  };

  let last = performance.now();
  const loop = (now: number) => {
    const dt = (now - last) / 1000;
    last = now;
    for (const p of panels) {
      if (p.char && p.animator) {
        p.char.group.rotation.y += dt * 0.65;
        p.animator.update(dt, 0.5, 0, 0, 1);
      }
      p.renderer.render(p.scene, p.camera);
    }
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
}

if (isLineup) void bootLineup();
else void bootFourTierViewer();
