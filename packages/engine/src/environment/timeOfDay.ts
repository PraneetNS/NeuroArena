/**
 * Time of Day & Celestial Controller for NeuroArena.
 * Manages full 24-hour day/night cycle, astronomical sun and moon orbits,
 * dynamic color grading, ambient lighting, and horizon fog colors.
 */

import * as THREE from 'three/webgpu';

export interface TimeOfDayState {
  timeHours: number; // 0.0 to 24.0
  timeNormalized: number; // 0.0 to 1.0
  sunDirection: THREE.Vector3;
  moonDirection: THREE.Vector3;
  sunColor: THREE.Color;
  sunIntensity: number;
  ambientSkyColor: THREE.Color;
  ambientGroundColor: THREE.Color;
  ambientIntensity: number;
  fogColor: THREE.Color;
  fogDensity: number;
  isGoldenHour: boolean;
  isNight: boolean;
  cloudTint: THREE.Color;
  starOpacity: number;
  lutWarmTint: THREE.Color;
  lutShadowCool: THREE.Color;
  lutContrast: number;
}

export class TimeOfDayController {
  // Current in-game time in hours (0.0 to 24.0).
  // Default start at 18.2 (6:12 PM - glorious golden sunset)
  public timeHours: number = 18.2;

  // Real-world minutes per 24-hour in-game day (default 24 minutes)
  public minutesPerDay: number = 24.0;
  public isPaused: boolean = false;

  private sunDir = new THREE.Vector3();
  private moonDir = new THREE.Vector3();

  // Cached color objects & palette constants to avoid per-frame allocations
  private sunColor = new THREE.Color();
  private ambientSky = new THREE.Color();
  private ambientGround = new THREE.Color();
  private fogColor = new THREE.Color();
  private cloudTint = new THREE.Color();
  private lutWarmTint = new THREE.Color();
  private lutShadowCool = new THREE.Color();
  private lutContrast = 1.06;

  private readonly cGoldSunA = new THREE.Color(0xff6e30);
  private readonly cGoldSunB = new THREE.Color(0xfff0c4);
  private readonly cGoldSkyA = new THREE.Color(0xffaa7a);
  private readonly cGoldSkyB = new THREE.Color(0x93c5fd);
  private readonly cGoldGndA = new THREE.Color(0x6b4228);
  private readonly cGoldGndB = new THREE.Color(0x334155);
  private readonly cGoldFogA = new THREE.Color(0xfb923c);
  private readonly cGoldFogB = new THREE.Color(0xfde68a);
  private readonly cGoldCloudA = new THREE.Color(0xffcba4);
  private readonly cGoldCloudB = new THREE.Color(1.0, 1.0, 1.0);
  private readonly cDuskSkyA = new THREE.Color(0x1e1b4b);
  private readonly cDuskSkyB = new THREE.Color(0xd946ef);
  private readonly cDuskFogA = new THREE.Color(0x0f172a);
  private readonly cDuskFogB = new THREE.Color(0xa855f7);

  private readonly stateScratch: TimeOfDayState;

  constructor(initialHours = 18.2, minutesPerDay = 24.0) {
    this.timeHours = initialHours;
    this.minutesPerDay = minutesPerDay;
    this.stateScratch = {
      timeHours: initialHours,
      timeNormalized: initialHours / 24.0,
      sunDirection: this.sunDir,
      moonDirection: this.moonDir,
      sunColor: this.sunColor,
      sunIntensity: 0,
      ambientSkyColor: this.ambientSky,
      ambientGroundColor: this.ambientGround,
      ambientIntensity: 1.0,
      fogColor: this.fogColor,
      fogDensity: 0.0012,
      isGoldenHour: false,
      isNight: false,
      cloudTint: this.cloudTint,
      starOpacity: 0.0,
      lutWarmTint: this.lutWarmTint,
      lutShadowCool: this.lutShadowCool,
      lutContrast: this.lutContrast
    };
  }

  public update(dtSeconds: number): TimeOfDayState {
    if (!this.isPaused && this.minutesPerDay > 0) {
      const hoursPerSecond = 24.0 / (this.minutesPerDay * 60.0);
      this.timeHours = (this.timeHours + dtSeconds * hoursPerSecond) % 24.0;
      if (this.timeHours < 0) this.timeHours += 24.0;
    }

    return this.getState();
  }

  public setTime(hours: number): void {
    this.timeHours = ((hours % 24.0) + 24.0) % 24.0;
  }

  public getState(): TimeOfDayState {
    const hours = this.timeHours;
    const timeNorm = hours / 24.0;

    // Celestial orbital mechanics:
    // Sun rises in East (+X), peaks in South (+Z, +Y), sets in West (-X)
    // Solar angle: 0 at midnight, PI at noon (12:00)
    const solarAngle = (hours - 6.0) * (Math.PI / 12.0); // 0 at 6am, PI/2 at 12pm, PI at 6pm
    const sunElevation = Math.sin(solarAngle);
    const sunAzimuth = Math.cos(solarAngle);

    // Give sun a gentle 35-degree seasonal tilt for painterly oblique angles
    this.sunDir.set(
      -sunAzimuth * 0.85,
      sunElevation,
      Math.cos(solarAngle * 0.5) * 0.45 + 0.35
    ).normalize();

    // Moon is opposite to the sun
    this.moonDir.copy(this.sunDir).negate();

    const sunHeight = this.sunDir.y;

    // Golden hour detection: sun near horizon (height between -0.08 and 0.28)
    const isGoldenHour = sunHeight > -0.08 && sunHeight < 0.28;
    const isNight = sunHeight <= -0.05;

    // Interpolate colors based on sun height and time
    let sunIntensity = 0;
    let ambientIntensity = 1.0;
    let fogDensity = 0.0012;
    let starOpacity = 0.0;

    if (sunHeight > 0.35) {
      // High noon / mid-day: crisp warm white sun, bright azure ambient
      const t = Math.min(1.0, (sunHeight - 0.35) / 0.65);
      this.sunColor.setRGB(1.0, 0.96, 0.88);
      sunIntensity = THREE.MathUtils.lerp(2.2, 3.2, t);

      this.ambientSky.setRGB(0.58, 0.77, 0.99); // Sky blue
      this.ambientGround.setRGB(0.20, 0.28, 0.35); // Cool ground bounce
      ambientIntensity = 1.25;

      this.fogColor.setRGB(0.72, 0.85, 0.98); // Soft distance azure haze
      this.cloudTint.setRGB(1.0, 1.0, 1.0);
      starOpacity = 0.0;

      // Color LUT: Midday sunlit high-key
      this.lutWarmTint.setRGB(1.02, 1.01, 0.98);
      this.lutShadowCool.setRGB(0.96, 0.98, 1.04);
      this.lutContrast = 1.05;
    } else if (sunHeight > 0.0) {
      // Golden Hour / Sunset / Sunrise (Warm, painterly, amber & rose)
      const t = sunHeight / 0.35; // 0 at horizon, 1 at golden hour peak
      // Sunset: saturated amber/gold sun with deep coral/peach rim
      this.sunColor.lerpColors(this.cGoldSunA, this.cGoldSunB, t);
      sunIntensity = THREE.MathUtils.lerp(2.2, 3.0, t);

      this.ambientSky.lerpColors(this.cGoldSkyA, this.cGoldSkyB, t);
      this.ambientGround.lerpColors(this.cGoldGndA, this.cGoldGndB, t);
      ambientIntensity = THREE.MathUtils.lerp(2.1, 1.7, t);

      this.fogColor.lerpColors(this.cGoldFogA, this.cGoldFogB, t);
      this.cloudTint.lerpColors(this.cGoldCloudA, this.cGoldCloudB, t);
      starOpacity = 0.0;

      // Color LUT: Golden Hour honey amber key & sapphire-violet shadows
      this.lutWarmTint.setRGB(1.10, 1.03, 0.90);
      this.lutShadowCool.setRGB(0.92, 0.95, 1.06);
      this.lutContrast = 1.10;
    } else if (sunHeight > -0.25) {
      // Twilight / Dusk: deep violet, indigo, rose horizon line
      const t = (sunHeight - (-0.25)) / 0.25; // 0 at dark night, 1 at sunset border
      this.sunColor.setRGB(0.8, 0.25, 0.15);
      sunIntensity = THREE.MathUtils.lerp(0.0, 1.0, t);

      this.ambientSky.lerpColors(this.cDuskSkyA, this.cDuskSkyB, t);
      this.ambientGround.setRGB(0.10, 0.13, 0.22);
      ambientIntensity = THREE.MathUtils.lerp(0.75, 0.9, t);

      this.fogColor.lerpColors(this.cDuskFogA, this.cDuskFogB, t);
      this.cloudTint.setRGB(0.45, 0.35, 0.55);
      starOpacity = (1.0 - t) * 0.8;
      fogDensity = 0.0016;

      // Color LUT: Dusk terracotta & twilight purple
      this.lutWarmTint.setRGB(1.08, 0.94, 0.88);
      this.lutShadowCool.setRGB(0.88, 0.90, 1.12);
      this.lutContrast = 1.12;
    } else {
      // Midnight / Starry Night
      this.sunColor.setRGB(0.05, 0.08, 0.15);
      sunIntensity = 0.0; // Sun below horizon

      // Moonlight ambient
      this.ambientSky.setRGB(0.20, 0.29, 0.46); // Readable moonlit midnight blue
      this.ambientGround.setRGB(0.08, 0.12, 0.19);
      ambientIntensity = 0.85;

      this.fogColor.setRGB(0.04, 0.06, 0.12); // Deep midnight fog
      this.cloudTint.setRGB(0.12, 0.15, 0.25);
      starOpacity = 1.0;
      fogDensity = 0.0018;

      // Color LUT: Night silver moonlight & obsidian navy
      this.lutWarmTint.setRGB(0.95, 0.98, 1.08);
      this.lutShadowCool.setRGB(0.85, 0.88, 1.02);
      this.lutContrast = 1.04;
    }

    const s = this.stateScratch;
    s.timeHours = hours;
    s.timeNormalized = timeNorm;
    s.sunIntensity = sunIntensity;
    s.ambientIntensity = ambientIntensity;
    s.fogDensity = fogDensity;
    s.isGoldenHour = isGoldenHour;
    s.isNight = isNight;
    s.starOpacity = starOpacity;
    s.lutContrast = this.lutContrast;
    return s;
  }
}
