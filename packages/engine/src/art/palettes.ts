/**
 * NeuroArena Art Direction — Single Source of Truth for:
 *  - 6 Biome Palettes ("Luminous Diorama")
 *  - ML Semantic Color Language (cyan/amber/violet/green/red-magenta/white-gold)
 *  - Cheap 3-4 band gradient-ramp lighting helper in TSL (zero extra per-pixel lights)
 *
 * Mirrors docs/ART_BIBLE.md. Zero textures, zero extra passes.
 */

import * as THREE from 'three/webgpu';
import {
  Fn,
  vec3,
  float,
  mix,
  dot,
  max,
  pow,
  smoothstep,
  normalWorld,
  positionViewDirection,
  uniform,
  attribute,
  clamp
} from 'three/tsl';
import { QualityTier } from '../capability/qualityTiers.js';

export type BiomeId =
  | 'meadow_of_verse'
  | 'weathered_archive'
  | 'billboard_flats'
  | 'foreign_shore'
  | 'echo_hollow'
  | 'the_fen';

export interface BiomePalette {
  id: BiomeId;
  name: string;
  sky: string;
  fog: string;
  ground: string;
  foliage: string;
  shadow: string;
  secondary: string;
  accent: string;
}

export const BIOME_PALETTES: Record<BiomeId, BiomePalette> = {
  meadow_of_verse: {
    id: 'meadow_of_verse',
    name: 'Meadow of Verse',
    sky: '#5B9BD5',
    fog: '#F4D9A0',
    ground: '#5DA65E',
    foliage: '#3F7F48',
    shadow: '#2E4A52',
    secondary: '#89C98E',
    accent: '#4FB3A9'
  },
  weathered_archive: {
    id: 'weathered_archive',
    name: 'Weathered Archive',
    sky: '#6E7DA6',
    fog: '#CBB59B',
    ground: '#9E886B',
    foliage: '#6F5D4A',
    shadow: '#342F3B',
    secondary: '#BDA888',
    accent: '#E8A33D'
  },
  billboard_flats: {
    id: 'billboard_flats',
    name: 'Billboard Flats',
    sky: '#4F80B8',
    fog: '#D7C4AD',
    ground: '#C79A6B',
    foliage: '#8F6A4A',
    shadow: '#3E3B4F',
    secondary: '#E0BE96',
    accent: '#F2C96B'
  },
  foreign_shore: {
    id: 'foreign_shore',
    name: 'Foreign Shore',
    sky: '#3B8EA5',
    fog: '#B8E3E8',
    ground: '#DFC89E',
    foliage: '#2A7B88',
    shadow: '#163A59',
    secondary: '#2DD4BF',
    accent: '#22D3EE'
  },
  echo_hollow: {
    id: 'echo_hollow',
    name: 'Echo Hollow',
    sky: '#262A56',
    fog: '#5C5482',
    ground: '#46456A',
    foliage: '#333252',
    shadow: '#181830',
    secondary: '#6E63A1',
    accent: '#A78BFA'
  },
  the_fen: {
    id: 'the_fen',
    name: 'The Fen',
    sky: '#3C4B6E',
    fog: '#8AA6B8',
    ground: '#4F6B5E',
    foliage: '#354C46',
    shadow: '#1E2C36',
    secondary: '#6E8F85',
    accent: '#6BBF7A'
  }
};

export interface SemanticColorSpec {
  id: 'data' | 'loss' | 'attention' | 'validated' | 'leakage' | 'checkpoint';
  label: string;
  hex: string;
  hexNum: number;
  textHex: string;
  symbol: string;
  pattern: string;
  contrastVsGround: number;
}

/**
 * ML Semantic Color Language — used identically across world, characters, HUD, and Codex.
 * Every color pairs with a distinct shape/symbol for color-blind safety.
 */
export const ML_COLOR_LANGUAGE: Record<SemanticColorSpec['id'], SemanticColorSpec> = {
  data: {
    id: 'data',
    label: 'Data / Tokens',
    hex: '#22D3EE',
    hexNum: 0x22d3ee,
    textHex: '#67E8F9',
    symbol: '◆',
    pattern: 'dotted',
    contrastVsGround: 13.5
  },
  loss: {
    id: 'loss',
    label: 'Loss / Gradients',
    hex: '#E8A33D',
    hexNum: 0xe8a33d,
    textHex: '#F6C16C',
    symbol: '▲',
    pattern: 'chevron',
    contrastVsGround: 11.1
  },
  attention: {
    id: 'attention',
    label: 'Attention',
    hex: '#A78BFA',
    hexNum: 0xa78bfa,
    textHex: '#C4B5FD',
    symbol: '◎',
    pattern: 'rings',
    contrastVsGround: 9.8
  },
  validated: {
    id: 'validated',
    label: 'Validated / Healthy',
    hex: '#6BBF7A',
    hexNum: 0x6bbf7a,
    textHex: '#86EFAC',
    symbol: '✓',
    pattern: 'solid',
    contrastVsGround: 12.4
  },
  leakage: {
    id: 'leakage',
    label: 'Leakage / Divergence',
    hex: '#E11D74',
    hexNum: 0xe11d74,
    textHex: '#F472B6',
    symbol: '✖',
    pattern: 'hatched',
    contrastVsGround: 7.1
  },
  checkpoint: {
    id: 'checkpoint',
    label: 'Checkpoints / Verdicts',
    hex: '#FFF0C2',
    hexNum: 0xfff0c2,
    textHex: '#FFF6D6',
    symbol: '✦',
    pattern: 'double-border',
    contrastVsGround: 17.6
  }
};

export interface RampLightingUniforms {
  uSunDir: { value: THREE.Vector3 };
  uSunColor: { value: THREE.Color };
  uAmbientColor: { value: THREE.Color };
  uRimColor: { value: THREE.Color };
  uRimStrength: { value: number };
}

/**
 * Shared vertex-color gradient-ramp material for ALL procedural characters (1 material / tier).
 * Uses ONLY:
 *  - vertex `color` attribute (RGB albedo + baked AO)
 *  - optional vertex `aEmissive` (vec3) for glowing cores/eyes/tips without extra draw calls
 *  - 3-band ramp on ultra-low/low, 4-band + Fresnel rim light on medium/high
 *  - GPU skinning natively supported by Three.js NodeMaterial
 */
export function createLuminousCharacterMaterial(tier: QualityTier): {
  material: THREE.MeshBasicNodeMaterial;
  uniforms: RampLightingUniforms;
} {
  const isHighBand = tier === 'medium' || tier === 'high';
  const rimDefault = tier === 'high' ? 0.55 : tier === 'medium' ? 0.38 : 0.0;

  const uSunDir = uniform(new THREE.Vector3(0.45, 0.72, 0.52).normalize());
  const uSunColor = uniform(new THREE.Color(0xfff1d6));
  const uAmbientColor = uniform(new THREE.Color(0x5b7fa6));
  const uRimColor = uniform(new THREE.Color(0x4fb3a9));
  const uRimStrength = uniform(rimDefault);

  const aColor = attribute('color', 'vec3');
  const aGlow = attribute('aGlow', 'float'); // 0 = matte body, 1 = emissive accent

  const shadeNode = Fn(() => {
    const n = normalWorld.normalize();
    const ndl = clamp(dot(n, uSunDir).mul(0.5).add(0.5), 0.0, 1.0);

    // Cheap 3-band (ultra-low/low) or 4-band (medium/high) analytic ramp
    const ramp = isHighBand
      ? float(0.38)
          .add(smoothstep(float(0.28), float(0.34), ndl).mul(0.22))
          .add(smoothstep(float(0.55), float(0.61), ndl).mul(0.24))
          .add(smoothstep(float(0.80), float(0.86), ndl).mul(0.22))
      : float(0.44)
          .add(smoothstep(float(0.33), float(0.42), ndl).mul(0.30))
          .add(smoothstep(float(0.70), float(0.78), ndl).mul(0.28));

    const litTint = mix(uAmbientColor, uSunColor, clamp(ndl.mul(1.15), 0.0, 1.0));
    const matteColor = aColor.mul(mix(vec3(0.62, 0.65, 0.72), litTint, float(0.55))).mul(ramp);

    // Rim light on medium/high only (zero extra pass)
    const finalLit = isHighBand
      ? (() => {
          const ndv = max(float(0.0), dot(n, positionViewDirection.normalize()));
          const rim = pow(float(1.0).sub(ndv), float(2.8)).mul(uRimStrength);
          return matteColor.add(uRimColor.mul(rim).mul(aColor.length().mul(0.35).add(0.5)));
        })()
      : matteColor;

    // Self-lit emissive accents (eyes, core, tail tip, runes)
    const emissiveColor = aColor.mul(1.45);
    return mix(finalLit, emissiveColor, clamp(aGlow, 0.0, 1.0));
  });

  const material = new THREE.MeshBasicNodeMaterial({
    side: THREE.FrontSide
  });
  material.colorNode = shadeNode();
  // Ensure Three.js knows it's vertex-colored (node attribute already pulls `color`).
  material.userData.rampUniforms = { uSunDir, uSunColor, uAmbientColor, uRimColor, uRimStrength };

  return {
    material,
    uniforms: { uSunDir, uSunColor, uAmbientColor, uRimColor, uRimStrength }
  };
}

/**
 * Optional inverted-hull outline material used ONLY on `high` tier for hero characters.
 */
export function createCharacterOutlineMaterial(colorHex = 0x151a21): THREE.MeshBasicMaterial {
  return new THREE.MeshBasicMaterial({
    color: colorHex,
    side: THREE.BackSide
  });
}

/**
 * Helper to look up the active biome palette for a given biome ID (fallback: Meadow of Verse).
 */
export function getBiomePalette(biomeId: string): BiomePalette {
  return BIOME_PALETTES[biomeId as BiomeId] || BIOME_PALETTES.meadow_of_verse;
}
