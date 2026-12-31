export { elevation, paletteDark, paletteLight, radii, spacing, typography, zIndex } from '../tokens/index.js';

export const semantics = {
  data: { color: '#22D3EE', onColor: '#070A0F', symbol: '◆', label: 'Data' },
  weights: { color: '#A78BFA', onColor: '#070A0F', symbol: '■', label: 'Weights' },
  healthy: { color: '#34D399', onColor: '#070A0F', symbol: '✓', label: 'Low loss' },
  gradients: { color: '#E8A33D', onColor: '#070A0F', symbol: '▲', label: 'Loss and gradients' },
  attention: { color: '#C4B5FD', onColor: '#070A0F', symbol: '◎', label: 'Attention' },
  divergence: { color: '#E11D74', onColor: '#FFFFFF', symbol: '✕', label: 'Leakage or divergence' },
  checkpoint: { color: '#FFF0C2', onColor: '#070A0F', symbol: '✦', label: 'Checkpoint or verdict' }
} as const;

export type SemanticTone = keyof typeof semantics;

export const durations = { instant: 90, quick: 160, base: 240, slow: 400, cinematic: 700 } as const;
export const easings = {
  standard: 'cubic-bezier(0.2, 0, 0, 1)',
  decelerate: 'cubic-bezier(0.05, 0.7, 0.1, 1)',
  accelerate: 'cubic-bezier(0.3, 0, 0.8, 0.15)',
  spring: 'linear(0, 0.102, 0.314, 0.54, 0.732, 0.872, 0.962, 1.012, 1.034, 1.038, 1.033, 1.025, 1.016, 1.009, 1.004, 1.001, 1)'
} as const;

export const touchTarget = 44;
export const animationLimits = { concurrent: 12, staggered: 8 } as const;
