/**
 * Post-processing for the medium and high tiers, and for art styles on every tier (TSL).
 * Works in linear HDR: scene -> bloom -> gentle split-tone grade -> vignette. Tone mapping and
 * sRGB conversion are applied exactly once, by the renderer, so every quality tier matches.
 */
import * as THREE from 'three/webgpu';
import { Fn, If, clamp, float, ivec2, length, luminance, max, mix, mx_noise_float, pass, renderOutput, screenUV, smoothstep, texture3D, textureSize, uniform, vec2, vec3, vec4 } from 'three/tsl';
import { bloom } from 'three/examples/jsm/tsl/display/BloomNode.js';
import { fxaa } from 'three/examples/jsm/tsl/display/FXAANode.js';
import { lut3D } from 'three/examples/jsm/tsl/display/Lut3DNode.js';
import { QualityTier, QUALITY_TIER_TABLE } from '../capability/qualityTiers.js';
import { ArtStyleId, buildArtStyle } from '../art/artStyles.js';
import { TimeOfDayState } from './timeOfDay.js';

const LUT_SIZE = 16;
function makeFilmLut(): THREE.Data3DTexture {
  const data = new Uint8Array(LUT_SIZE ** 3 * 4);
  const clampChannel = (value: number) => Math.round(255 * THREE.MathUtils.clamp(value, 0, 1));
  for (let i = 0; i < LUT_SIZE ** 3; i++) {
    const r = i % LUT_SIZE / (LUT_SIZE - 1);
    const g = Math.floor(i / LUT_SIZE) % LUT_SIZE / (LUT_SIZE - 1);
    const b = Math.floor(i / (LUT_SIZE ** 2)) / (LUT_SIZE - 1);
    const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    const shade = (1 - luma) ** 2;
    const light = luma ** 2;
    data[i * 4] = clampChannel(r + (r - luma) * 0.08 + light * 0.067 - shade * r * 0.1);
    data[i * 4 + 1] = clampChannel(g + (g - luma) * 0.08 + shade * 0.018 + light * 0.026);
    data[i * 4 + 2] = clampChannel(b + (b - luma) * 0.08 + shade * 0.042 - light * b * 0.09);
    data[i * 4 + 3] = 255;
  }
  const lut = new THREE.Data3DTexture(data, LUT_SIZE, LUT_SIZE, LUT_SIZE);
  lut.minFilter = lut.magFilter = THREE.LinearFilter;
  lut.needsUpdate = true;
  return lut;
}

// TSL proxies in Three r170 have incomplete chaining types.
type Node = any;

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
  private readonly lut = makeFilmLut();
  private readonly uCamp = uniform(0);
  private readonly uClip = uniform(new THREE.Vector2());
  private readonly uPortal = uniform(0);
  private readonly uSpeedFringe = uniform(0);
  private readonly uSunPosition = uniform(new THREE.Vector2());
  private readonly uSunColor = uniform(new THREE.Color());
  private readonly uSunStrength = uniform(0);
  private highQuality = false;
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
      const scenePass = styled || this.highQuality ? pass(this.scene, this.camera, { samples: 0 }) : pass(this.scene, this.camera);
      this.scenePass = scenePass as unknown as typeof this.scenePass;
      const sceneColor: Node = scenePass.getTextureNode();
      const depth: Node = scenePass.getTextureNode('depth');
      const isWebGL = Boolean((this.renderer.backend as { isWebGLBackend?: boolean }).isWebGLBackend);
      const glow = this.config.enableBloom && !styled
        ? bloom(sceneColor, this.config.bloomStrength, 0.55, this.config.bloomThreshold)
        : null;
      this.disposables.push(scenePass as { dispose?: () => void });
      if (glow) this.disposables.push(glow as { dispose?: () => void });

      const size: Node = vec2((textureSize as Node)(depth, 0));
      const readDepth = (uv: Node): Node => {
        const p = clamp(uv, 0, 0.9999);
        return isWebGL ? depth.uv(p).x : depth.uv(ivec2(p.mul(size))).setSampler(false).x;
      };
      const occlusion = this.usesDepthEffects ? (Fn as Node)(() => {
        const depthAt = (uv: Node): Node => {
          const d = readDepth(uv);
          return this.uClip.x.mul(this.uClip.y).div(this.uClip.y.sub(d.mul(this.uClip.y.sub(this.uClip.x))));
        };
        const z = depthAt(screenUV).toVar();
        const shadow = float(0).toVar();
        If(z.lessThan(85), () => {
          const reach = float(0.49).div(z).clamp(0.0025, 0.033);
          const scale = vec2(size.y.div(size.x), 1).mul(reach);
          for (const [x, y] of [[1, 0], [0.5, 0.866], [-0.5, 0.866]]) {
            const offset = scale.mul(vec2(x, y));
            const a = z.sub(depthAt(screenUV.add(offset)));
            const b = z.sub(depthAt(screenUV.sub(offset)));
            // Cancel the depth gradient on a flat slope. Ignore far silhouettes and sky.
            const crease = max(a.add(b), 0).mul(0.65);
            const neighboring = float(1).sub(smoothstep(0.24, 1.0, max(a.abs(), b.abs())));
            shadow.addAssign(smoothstep(0.025, 0.24, crease).mul(neighboring));
          }
        });
        return float(1).sub(shadow.mul(0.12));
      })() : float(1);

      const shafts = this.usesDepthEffects ? (Fn as Node)(() => {
        const shafts = float(0).toVar();
        If(this.uSunStrength.greaterThan(0.001).and(this.uCamp.lessThan(0.5)), () => {
          const delta = this.uSunPosition.sub(screenUV);
          const spread = length(delta.mul(vec2(1.35, 1)));
          const radius = float(1).sub(smoothstep(0.06, 0.69, spread));
          for (let i = 1; i <= 7; i++) {
            const uv = screenUV.add(delta.mul(i / 8));
            shafts.addAssign(smoothstep(0.9994, 0.99998, readDepth(uv)).mul(1 - i * 0.055));
          }
          shafts.mulAssign(radius.mul(radius).mul(this.uSunStrength).mul(0.035));
        });
        return this.uSunColor.mul(shafts);
      })() : vec3(0);

      const graded = Fn(() => {
        const source = sceneColor.rgb.toVar();
        const fringe = max(this.uSpeedFringe, this.uPortal.mul(0.006));
        If(fringe.greaterThan(0.0001), () => {
          const delta = screenUV.sub(0.5).mul(fringe);
          source.r.assign(sceneColor.uv(screenUV.add(delta)).r);
          source.b.assign(sceneColor.uv(screenUV.sub(delta)).b);
        });
        let col: Node = source.mul(occlusion).add(shafts);
        if (glow) col = col.add((glow as unknown as typeof sceneColor).rgb);
        if (this.config.enableColorGrade) {
          const l = luminance(col);
          col = col.mul(mix(this.uCool, this.uWarm, smoothstep(float(0.05), float(0.6), l)));
          col = max(mix(vec3(l), col, float(1.08)), vec3(0));
        }
        if (this.config.enableVignette) {
          const edge = smoothstep(float(0.35), float(0.85), length(screenUV.sub(vec2(0.5))));
          col = col.mul(float(1).sub(edge.mul(float(this.config.vignetteDarkness).add(this.uSpeedFringe.mul(16)))));
        }
        return vec4(col, 1);
      })();

      const post = new THREE.PostProcessing(this.renderer);
      const art = buildArtStyle(this.style, sceneColor, depth, isWebGL,
        this.config.enableBloom ? (light) => {
          const halo = bloom(light, 0.55, 0.35, 0);
          this.disposables.push(halo as { dispose?: () => void });
          return halo;
        } : undefined);
      const filmic = (Fn as Node)(() => {
        const linear = graded.toVar();
        const color = renderOutput(linear).toVar();
        If(this.uCamp.greaterThan(0.5), () => { color.assign(renderOutput(linear, THREE.ACESFilmicToneMapping)); });
        return color;
      });
      const display = art ?? lut3D(filmic(), texture3D(this.lut), LUT_SIZE,
        this.config.enableColorGrade ? mix(float(0.25), float(0.62), this.uCamp) : float(0));
      post.outputColorTransform = false;
      const image: Node = this.config.enableAntialiasing && this.style !== 'pixel' ? fxaa(display) : display;
      post.outputNode = (Fn as Node)(() => {
        const color = image.rgb.toVar();
        If(this.uPortal.greaterThan(0), () => {
          const p = screenUV.sub(0.5).mul(vec2(1.45, 1));
          const fog = (mx_noise_float as Node)(vec3(p.mul(6), this.uPortal.mul(1.7))).mul(0.19);
          const field = length(p).mul(0.65).add(fog);
          const front = float(1).sub(this.uPortal).mul(0.95);
          const cover = max(smoothstep(front.sub(0.11), front.add(0.035), field), smoothstep(0.78, 1, this.uPortal));
          const rim = smoothstep(front.sub(0.16), front, field).mul(float(1).sub(cover));
          color.assign(mix(color.add(vec3(0.14, 0.39, 0.44).mul(rim)), vec3(0.028, 0.045, 0.078), cover));
        });
        return vec4(color, 1);
      })();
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
    const camera = (this.scenePass?.camera ?? this.camera) as THREE.PerspectiveCamera;
    this.uClip.value.set(camera.near, camera.far);
    if (this.postProcessing && this.isSupported) this.postProcessing.render();
    else this.renderer.render(this.scene, this.camera);
  }

  /** Draws another scene through the same pipeline (the Camp shares the player's art style). */
  public renderScene(scene: THREE.Scene, camera: THREE.Camera): void {
    if (!this.scenePass) return void this.renderer.render(scene, camera);
    this.scenePass.scene = scene;
    this.scenePass.camera = camera;
    this.uCamp.value = 1;
    try {
      this.render();
    } finally {
      this.scenePass.scene = this.scene;
      this.scenePass.camera = this.camera;
      this.uCamp.value = 0;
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

  public get isBlueprint(): boolean {
    return this.style === 'blueprint';
  }

  public get isTransitioning(): boolean {
    return this.uPortal.value > 0;
  }

  public get usesDepthEffects(): boolean {
    return this.highQuality && this.style === 'diorama';
  }

  public setSunShafts(position: THREE.Vector2, color: THREE.Color, strength: number): void {
    this.uSunPosition.value.set(position.x, 1 - position.y);
    this.uSunColor.value.copy(color);
    this.uSunStrength.value = strength;
  }

  public setMotionEffects(cover: number, sprint: boolean, dt: number): void {
    this.uPortal.value = cover;
    const fringe = this.highQuality && sprint ? 0.003 : 0;
    this.uSpeedFringe.value = THREE.MathUtils.lerp(this.uSpeedFringe.value, fringe, 1 - Math.exp(-dt * 8));
  }

  public setQuality(tier: QualityTier): void {
    const { bloom: enableBloom, antialiasing } = QUALITY_TIER_TABLE[tier].postProcessing;
    const high = tier === 'high';
    if (this.highQuality === high && this.config.enableBloom === enableBloom && this.config.enableAntialiasing === antialiasing) return;
    this.highQuality = high;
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
    return [c.enableBloom, c.enableColorGrade, c.enableVignette, c.enableAntialiasing, this.highQuality && !this.isStyled].filter(Boolean).length;
  }
}
