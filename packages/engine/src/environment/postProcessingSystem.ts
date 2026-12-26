/**
 * Post-processing for the medium and high tiers, and for art styles on every tier (TSL).
 * Works in linear HDR: scene -> bloom -> gentle split-tone grade -> vignette. Tone mapping and
 * sRGB conversion are applied exactly once, by the renderer, so every quality tier matches.
 */
import * as THREE from 'three/webgpu';
import { Fn, float, length, luminance, max, mix, pass, renderOutput, screenUV, smoothstep, uniform, vec2, vec3, vec4 } from 'three/tsl';
import { bloom } from 'three/examples/jsm/tsl/display/BloomNode.js';
import { fxaa } from 'three/examples/jsm/tsl/display/FXAANode.js';
import { QualityTier, QUALITY_TIER_TABLE } from '../capability/qualityTiers.js';
import { ArtStyleId, buildArtStyle } from '../art/artStyles.js';
import { TimeOfDayState } from './timeOfDay.js';

export interface PostProcessingConfig {
  enableBloom: boolean;
  enableColorGrade: boolean;
  enableVignette: boolean;
  enableAntialiasing: boolean;
  bloomStrength: number;
  bloomThreshold: number;
  vignetteDarkness: number;
}

export class PostProcessingSystem {
  public postProcessing: THREE.PostProcessing | null = null;
  public config: PostProcessingConfig;
  public isSupported = true;

  private uWarm = uniform(new THREE.Color(1.02, 1.01, 0.98));
  private uCool = uniform(new THREE.Color(0.99, 1, 1.02));
  private style: ArtStyleId = 'diorama';
  private scenePass: { scene: THREE.Scene; camera: THREE.Camera } | null = null;
  private disposables: Array<{ dispose?: () => void }> = [];

  constructor(
    public renderer: THREE.WebGPURenderer,
    public scene: THREE.Scene,
    public camera: THREE.PerspectiveCamera,
    config: Partial<PostProcessingConfig> = {}
  ) {
    this.config = {
      enableBloom: true,
      enableColorGrade: true,
      enableVignette: true,
      enableAntialiasing: true,
      bloomStrength: 0.2,
      bloomThreshold: 1.0,
      vignetteDarkness: 0.22,
      ...config
    };
    this.initPipeline();
  }

  public initPipeline(): void {
    for (const d of this.disposables) d.dispose?.();
    this.disposables = [];
    try {
      const styled = this.style !== 'diorama';
      // Styles read the depth buffer, which cannot be sampled while multisampled.
      const scenePass = styled ? pass(this.scene, this.camera, { samples: 0 }) : pass(this.scene, this.camera);
      this.scenePass = scenePass as unknown as typeof this.scenePass;
      const sceneColor = scenePass.getTextureNode();
      const glow = this.config.enableBloom && !styled
        ? bloom(sceneColor, this.config.bloomStrength, 0.55, this.config.bloomThreshold)
        : null;
      this.disposables.push(scenePass as { dispose?: () => void });
      if (glow) this.disposables.push(glow as { dispose?: () => void });

      const graded = Fn(() => {
        let col = sceneColor.rgb;
        if (glow) col = col.add((glow as unknown as typeof sceneColor).rgb);
        if (this.config.enableColorGrade) {
          const l = luminance(col);
          col = col.mul(mix(this.uCool, this.uWarm, smoothstep(float(0.05), float(0.6), l)));
          col = max(mix(vec3(l), col, float(1.08)), vec3(0));
        }
        if (this.config.enableVignette) {
          const edge = smoothstep(float(0.35), float(0.85), length(screenUV.sub(vec2(0.5))));
          col = col.mul(float(1).sub(edge.mul(this.config.vignetteDarkness)));
        }
        return vec4(col, 1);
      })();

      const post = new THREE.PostProcessing(this.renderer);
      const art = buildArtStyle(this.style, sceneColor, scenePass.getTextureNode('depth'),
        Boolean((this.renderer.backend as { isWebGLBackend?: boolean }).isWebGLBackend),
        this.config.enableBloom ? (light) => {
          const halo = bloom(light, 0.55, 0.35, 0);
          this.disposables.push(halo as { dispose?: () => void });
          return halo;
        } : undefined);
      if (art) {
        post.outputColorTransform = false;
        post.outputNode = this.config.enableAntialiasing && this.style !== 'pixel' ? fxaa(art) : art;
      } else if (this.config.enableAntialiasing) {
        // FXAA needs display-referred colour, so output conversion moves in front of it.
        post.outputColorTransform = false;
        post.outputNode = fxaa(renderOutput(graded));
      } else {
        post.outputNode = graded;
      }
      this.postProcessing = post;
      this.isSupported = true;
    } catch (err) {
      console.warn('PostProcessing unavailable, rendering directly:', err);
      this.isSupported = false;
      this.postProcessing = null;
    }
  }

  public updateTimeOfDayGrade(state: TimeOfDayState): void {
    this.uWarm.value.copy(state.lutWarmTint);
    this.uCool.value.copy(state.lutShadowCool);
  }

  public render(): void {
    if (this.postProcessing && this.isSupported) this.postProcessing.render();
    else this.renderer.render(this.scene, this.camera);
  }

  /** Draws another scene through the same pipeline (the Camp shares the player's art style). */
  public renderScene(scene: THREE.Scene, camera: THREE.Camera): void {
    if (!this.scenePass) return void this.renderer.render(scene, camera);
    this.scenePass.scene = scene;
    this.scenePass.camera = camera;
    try {
      this.render();
    } finally {
      this.scenePass.scene = this.scene;
      this.scenePass.camera = this.camera;
    }
  }

  public setStyle(style: ArtStyleId): void {
    if (style === this.style) return;
    this.style = style;
    this.initPipeline();
  }

  public get isStyled(): boolean {
    return this.style !== 'diorama' && this.isSupported;
  }

  public setQuality(tier: QualityTier): void {
    const { bloom: enableBloom, antialiasing } = QUALITY_TIER_TABLE[tier].postProcessing;
    if (this.config.enableBloom === enableBloom && this.config.enableAntialiasing === antialiasing) return;
    this.config.enableBloom = enableBloom;
    this.config.enableAntialiasing = antialiasing;
    this.initPipeline();
  }

  public toggleEffect(effect: keyof PostProcessingConfig, value?: boolean): void {
    if (typeof this.config[effect] !== 'boolean') return;
    (this.config as unknown as Record<string, unknown>)[effect] = value ?? !this.config[effect];
    this.initPipeline();
  }

  public getActivePassCount(): number {
    const c = this.config;
    return [c.enableBloom, c.enableColorGrade, c.enableVignette, c.enableAntialiasing].filter(Boolean).length;
  }
}
