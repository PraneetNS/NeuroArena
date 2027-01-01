/**
 * Master Environment Manager for NeuroArena.
 * Orchestrates Sky, Time of Day, Exponential Fog, Light Shafts, GPU Grass,
 * Low-Poly Foliage & Boulders, Painterly Water, and Post-Processing.
 * Manages Quality Tiers (Low, Medium, High) and enforces budgets:
 * Draw Calls < 800, Triangles < 2M, GPU Memory < 1 GB.
 */

import * as THREE from 'three/webgpu';
import { TimeOfDayController } from './timeOfDay.js';
import { SkySystem } from './skySystem.js';
import { FogSystem } from './fogSystem.js';
import { GrassSystem } from './grassSystem.js';
import { FoliageSystem, FoliageObject } from './foliageSystem.js';
import { WaterSystem } from './waterSystem.js';
import { PostProcessingSystem } from './postProcessingSystem.js';
import { AtmosphereParticles } from './atmosphereParticles.js';
import { QualityTier, QUALITY_TIER_TABLE } from '../capability/qualityTiers.js';

export interface EnvironmentFeatures {
  sky: boolean;
  clouds: boolean;
  sun: boolean;
  fog: boolean;
  lightShafts: boolean;
  grass: boolean;
  foliage: boolean;
  trees: boolean;
  rocks: boolean;
  water: boolean;
  shadows: boolean;
  particles: boolean;
  postProcessing: boolean;
}

export interface EnvironmentStats {
  fps: number;
  qualityTier: QualityTier;
  drawCalls: number;
  totalTriangles: number;
  gpuMemoryMB: number;
  timeOfDayHours: number;
  isGoldenHour: boolean;
  terrainTris: number;
  terrainDrawCalls: number;
  grassBlades: number;
  grassTris: number;
  grassDrawCalls: number;
  foliageInstances: number;
  foliageTris: number;
  foliageDrawCalls: number;
  waterTris: number;
  waterDrawCalls: number;
  activePostPasses: number;
}

export class EnvironmentManager {
  private softwareRendering = false;
  public scene: THREE.Scene;
  public camera: THREE.PerspectiveCamera;
  public renderer: THREE.WebGPURenderer;

  // Subsystems
  public timeOfDay: TimeOfDayController;
  public sky: SkySystem;
  public fog: FogSystem;
  public grass: GrassSystem;
  public foliage: FoliageSystem;
  public water: WaterSystem;
  public postProcessing: PostProcessingSystem;
  public particles: AtmosphereParticles;

  // Lighting references
  public sunLight: THREE.DirectionalLight;
  public hemiLight: THREE.HemisphereLight;

  // Feature toggles
  public features: EnvironmentFeatures = {
    sky: true,
    clouds: true,
    sun: true,
    fog: true,
    lightShafts: true,
    grass: true,
    foliage: true,
    trees: true,
    rocks: true,
    water: true,
    shadows: true,
    particles: true,
    postProcessing: true
  };

  public windStrength: number = 0.65;
  private currentQuality: QualityTier = 'high';

  constructor(
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    renderer: THREE.WebGPURenderer,
    sunLight: THREE.DirectionalLight,
    hemiLight: THREE.HemisphereLight,
    initialTier: QualityTier = 'high'
  ) {
    this.scene = scene;
    this.camera = camera;
    this.renderer = renderer;
    this.sunLight = sunLight;
    this.hemiLight = hemiLight;

    // 1. Initialize Time of Day 
    this.timeOfDay = new TimeOfDayController();

    // 2. Initialize Sky & Atmosphere
    this.sky = new SkySystem();
    this.scene.add(this.sky.mesh);

    // 3. Initialize Fog & Light Shafts
    this.fog = new FogSystem(this.scene, this.camera);

    // 4. Initialize GPU Instanced Grass
    this.grass = new GrassSystem(initialTier);
    this.scene.add(this.grass.group);

    // 5. Initialize Low-Poly Foliage & Rocks
    this.foliage = new FoliageSystem();
    this.scene.add(this.foliage.group);

    // 6. Initialize Painterly Water Plane
    this.water = new WaterSystem();
    this.scene.add(this.water.group);

    // 7. Initialize Atmosphere Particles (Pollen / Dust Motes / Spores)
    this.particles = new AtmosphereParticles();
    this.scene.add(this.particles.group);

    // 8. Initialize Post-Processing Pipeline
    this.postProcessing = new PostProcessingSystem(
      this.renderer,
      this.scene,
      this.camera
    );

    // Apply default quality settings
    this.setQualityTier(initialTier);
  }

  public update(dt: number, elapsedTime: number, playerPos: THREE.Vector3): void {
    // 1. Update Time of Day Cycle & Astronomical Orientations
    const timeState = this.timeOfDay.update(dt);

    // 2. Update Dynamic Lighting
    if (this.features.sun) {
      this.sunLight.visible = true;
      this.sunLight.color.copy(timeState.keyColor);
      this.sunLight.intensity = timeState.keyIntensity;

      // Snap the shadow frustum to a coarse grid so shadow edges do not crawl while walking.
      const snap = 8;
      this.sunLight.target.position.set(
        Math.round(playerPos.x / snap) * snap, Math.round(playerPos.y / snap) * snap, Math.round(playerPos.z / snap) * snap
      );
      this.sunLight.position.copy(this.sunLight.target.position).addScaledVector(timeState.keyDirection, 260);
      this.sunLight.target.updateMatrixWorld();
    } else {
      this.sunLight.visible = false;
    }

    this.hemiLight.color.copy(timeState.ambientSkyColor);
    this.hemiLight.groundColor.copy(timeState.ambientGroundColor);
    this.hemiLight.intensity = timeState.ambientIntensity;

    // 3. Update Sky & Clouds
    if (this.features.sky) {
      this.sky.mesh.visible = true;
      this.sky.mesh.position.copy(this.camera.position);
      this.sky.setCloudDensity(this.features.clouds ? 0.6 : 0.0);
      this.sky.update(timeState, elapsedTime);
    } else {
      this.sky.mesh.visible = false;
    }

    // 4. Update Fog & Light Shafts
    this.fog.enabled = this.features.fog;
    this.fog.enableLightShafts = this.features.lightShafts && QUALITY_TIER_TABLE[this.currentQuality].lightShafts;
    this.fog.useDepthShafts = this.features.postProcessing && this.postProcessing.isSupported && this.postProcessing.usesDepthEffects;
    this.fog.update(timeState, dt, playerPos);
    this.fog.updateShaftPass(this.postProcessing);

    // 5. Update Grass System & Player Trampling
    if (this.features.grass && !this.softwareRendering) {
      this.grass.group.visible = true;
      this.grass.setWindStrength(this.windStrength);
      this.grass.update(elapsedTime, this.camera.position, playerPos, timeState);
    } else {
      this.grass.group.visible = false;
    }

    // 6. Update Foliage & Rocks
    if (this.features.foliage) {
      this.foliage.group.visible = true;
      this.foliage.setTreesVisible(this.features.trees);
      this.foliage.setRocksVisible(this.features.rocks);
      this.foliage.update(this.camera.position);
    } else {
      this.foliage.group.visible = false;
    }

    // 7. Update Water Plane
    if (this.features.water) {
      this.water.group.visible = true;
      this.water.update(elapsedTime, timeState);
    } else {
      this.water.group.visible = false;
    }
    // 8. Update Atmosphere Particles
    if (this.features.particles && QUALITY_TIER_TABLE[this.currentQuality].atmosphereParticles > 0) {
      this.particles.group.visible = true;
      this.particles.update(dt, timeState, this.camera.position);
    } else {
      this.particles.group.visible = false;
    }

    // Dynamic Shadows
    this.sunLight.castShadow = !this.softwareRendering && this.features.shadows && QUALITY_TIER_TABLE[this.currentQuality].shadowQuality === 'cascaded';

    // Update Time of Day Color LUT Grading
    if (this.features.postProcessing) {
      this.postProcessing.updateTimeOfDayGrade(timeState);
    }
  }

  public render(): void {
    const post = this.postProcessing;
    // The terrain and sky shaders already draw the blueprint grid without its screen-space outlines.
    const styled = post.isStyled && !(this.softwareRendering && post.isBlueprint);
    const enhanced = !this.softwareRendering && (this.currentQuality === 'medium' || this.currentQuality === 'high');
    if (this.features.postProcessing && post.isSupported && (post.isTransitioning || styled || enhanced)) {
      post.render();
    } else {
      this.renderer.render(this.scene, this.camera);
    }
  }

  public setQualityTier(tier: QualityTier): void {
    this.currentQuality = tier;
    this.grass.setQuality(tier);
    this.foliage.setQuality(tier, this.softwareRendering);
    this.fog.setQuality(tier);
    this.particles.setQuality(tier);
    this.postProcessing.setQuality(tier);
  }

  public enableSoftwareRendering(): void {
    this.softwareRendering = true;
    this.sky.useSoftwareSky();
    this.fog.useDistanceFog();
    this.foliage.setQuality(this.currentQuality, true);
  }

  public queryFoliage(x: number, z: number, radius: number): FoliageObject[] {
    return this.foliage.queryObjects(x, z, radius);
  }

  public setFeature(feature: keyof EnvironmentFeatures, enabled: boolean): void {
    if (feature in this.features) {
      this.features[feature] = enabled;
    }
  }

  public getStats(terrainTris = 0, terrainDrawCalls = 0, fps = 60): EnvironmentStats {
    const grassStats = this.grass.getStats();
    const foliageStats = this.foliage.getStats();
    const waterStats = this.water.getStats();
    const timeState = this.timeOfDay.getState();

    const totalDrawCalls =
      terrainDrawCalls +
      grassStats.drawCalls +
      foliageStats.drawCalls +
      waterStats.drawCalls +
      (this.features.sky ? 1 : 0) +
      (this.features.lightShafts ? 1 : 0);

    const totalTris =
      terrainTris +
      grassStats.triangles +
      foliageStats.triangles +
      waterStats.triangles +
      (this.features.sky ? 1500 : 0);

    // Approximate VRAM footprint based on chunk textures, grass instance buffers & shadow maps
    const baseMemory = 180; // Textures & pipelines
    const grassMem = ((grassStats.bladeCount / 5) * 32) / (1024 * 1024);
    const foliageMem = (foliageStats.totalObjects * 64) / (1024 * 1024);
    const shadowMem = this.currentQuality === 'high' ? 64 : 32;
    const estMemoryMB = Math.round(baseMemory + grassMem + foliageMem + shadowMem);

    return {
      fps,
      qualityTier: this.currentQuality,
      drawCalls: totalDrawCalls,
      totalTriangles: totalTris,
      gpuMemoryMB: estMemoryMB,
      timeOfDayHours: timeState.timeHours,
      isGoldenHour: timeState.isGoldenHour,
      terrainTris,
      terrainDrawCalls,
      grassBlades: grassStats.bladeCount,
      grassTris: grassStats.triangles,
      grassDrawCalls: grassStats.drawCalls,
      foliageInstances: foliageStats.totalObjects,
      foliageTris: foliageStats.triangles,
      foliageDrawCalls: foliageStats.drawCalls,
      waterTris: waterStats.triangles,
      waterDrawCalls: waterStats.drawCalls,
      activePostPasses: this.postProcessing.getActivePassCount()
    };
  }
}
