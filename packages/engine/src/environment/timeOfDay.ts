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
  /** The light that casts shadows right now: the sun by day, the moon by night. */
  keyDirection: THREE.Vector3;
  keyColor: THREE.Color;
  keyIntensity: number;
  zenithColor: THREE.Color;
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

/** Light a level surface receives from sky plus key light, for unlit materials that must match lit ground. */
export function writeGroundLight(state: TimeOfDayState, out: THREE.Color): THREE.Color {
  const ambient = state.ambientIntensity / Math.PI;
  const direct = (state.keyIntensity * Math.max(0, state.keyDirection.y)) / Math.PI;
  return out.setRGB(
    state.ambientSkyColor.r * ambient + state.keyColor.r * direct,
    state.ambientSkyColor.g * ambient + state.keyColor.g * direct,
    state.ambientSkyColor.b * ambient + state.keyColor.b * direct
  );
}

interface SkyKey {
  /** Sine-like sun height this key applies at. */
  at: number;
  zenith: THREE.Color;
  horizon: THREE.Color;
  key: THREE.Color;
  keyIntensity: number;
  ambientSky: THREE.Color;
  ambientGround: THREE.Color;
  ambientIntensity: number;
  cloud: THREE.Color;
  stars: number;
  fogDensity: number;
  warm: THREE.Color;
  cool: THREE.Color;
}

const key = (
  at: number, zenith: number, horizon: number, light: number, keyIntensity: number,
  ambientSky: number, ambientGround: number, ambientIntensity: number,
  cloud: number, stars: number, fogDensity: number, warm: [number, number, number], cool: [number, number, number]
): SkyKey => ({
  at,
  zenith: new THREE.Color(zenith),
  horizon: new THREE.Color(horizon),
  key: new THREE.Color(light),
  keyIntensity,
  ambientSky: new THREE.Color(ambientSky),
  ambientGround: new THREE.Color(ambientGround),
  ambientIntensity,
  cloud: new THREE.Color(cloud),
  stars,
  fogDensity,
  warm: new THREE.Color(...warm),
  cool: new THREE.Color(...cool)
});

/** Ordered by sun height. Key light reaches zero at the sun/moon hand-over so it never pops. */
const SKY_KEYS: SkyKey[] = [
  key(-0.35, 0x1b2b54, 0x3d5078, 0xb9ccf5, 1.4, 0x8799c8, 0x2b3a55, 1.5, 0x3a4a70, 1.0, 0.0013, [0.97, 1.0, 1.05], [0.96, 0.99, 1.08]),
  key(-0.10, 0x283a72, 0x8a6f9a, 0x9fb4ee, 0.0, 0x99a0d4, 0x47456a, 1.95, 0x7c6a96, 0.45, 0.0013, [1.02, 0.99, 1.0], [0.97, 0.98, 1.05]),
  key(0.02, 0x3f61a8, 0xf0a987, 0xffa36b, 0.5, 0xb9a5c8, 0x5a4a4c, 1.85, 0xe8a58e, 0.05, 0.0012, [1.04, 1.0, 0.95], [0.98, 0.98, 1.03]),
  key(0.16, 0x4a80c8, 0xf5d2a2, 0xffc58a, 2.5, 0xbfc7de, 0x6b5a4a, 1.75, 0xffdfc0, 0.0, 0.0011, [1.04, 1.01, 0.96], [0.98, 0.99, 1.02]),
  key(0.42, 0x3a86dd, 0xb4daf2, 0xffeccb, 3.3, 0xbdd7f2, 0x6a6a58, 1.7, 0xffffff, 0.0, 0.0009, [1.02, 1.01, 0.98], [0.99, 1.0, 1.02]),
  key(1.0, 0x2f7bd8, 0xa9d5f3, 0xfff6e4, 3.6, 0xbbd8f7, 0x6e7060, 1.75, 0xffffff, 0.0, 0.0008, [1.01, 1.0, 0.99], [0.99, 1.0, 1.01])
];

export class TimeOfDayController {
  /** In-game time in hours (0..24). Play opens mid-morning so new players get a full day of light. */
  public timeHours: number;

  /** Real-world minutes per 24-hour in-game day. */
  public minutesPerDay: number;
  public isPaused: boolean = false;

  private readonly state: TimeOfDayState;

  constructor(initialHours = 9.0, minutesPerDay = 40.0) {
    this.timeHours = initialHours;
    this.minutesPerDay = minutesPerDay;
    this.state = {
      timeHours: initialHours,
      timeNormalized: initialHours / 24,
      sunDirection: new THREE.Vector3(),
      moonDirection: new THREE.Vector3(),
      sunColor: new THREE.Color(),
      sunIntensity: 0,
      keyDirection: new THREE.Vector3(),
      keyColor: new THREE.Color(),
      keyIntensity: 0,
      zenithColor: new THREE.Color(),
      ambientSkyColor: new THREE.Color(),
      ambientGroundColor: new THREE.Color(),
      ambientIntensity: 1,
      fogColor: new THREE.Color(),
      fogDensity: 0.001,
      isGoldenHour: false,
      isNight: false,
      cloudTint: new THREE.Color(),
      starOpacity: 0,
      lutWarmTint: new THREE.Color(),
      lutShadowCool: new THREE.Color(),
      lutContrast: 1.04
    };
  }

  public update(dtSeconds: number): TimeOfDayState {
    if (!this.isPaused && this.minutesPerDay > 0) {
      this.setTime(this.timeHours + (dtSeconds * 24) / (this.minutesPerDay * 60));
    }
    return this.getState();
  }

  public setTime(hours: number): void {
    this.timeHours = ((hours % 24) + 24) % 24;
  }

  public getState(): TimeOfDayState {
    const s = this.state;
    // Sun rises in the east (-X) at 06:00, peaks at 12:00 and sets at 18:00, tilted for oblique light.
    const angle = (this.timeHours - 6) * (Math.PI / 12);
    s.sunDirection.set(-Math.cos(angle) * 0.85, Math.sin(angle), 0.42).normalize();
    s.moonDirection.set(Math.cos(angle) * 0.6, Math.max(0.25, -Math.sin(angle)), -0.45).normalize();

    const height = s.sunDirection.y;
    let i = 1;
    while (i < SKY_KEYS.length - 1 && height > SKY_KEYS[i].at) i++;
    const a = SKY_KEYS[i - 1];
    const b = SKY_KEYS[i];
    const t = Math.min(1, Math.max(0, (height - a.at) / (b.at - a.at)));

    s.timeHours = this.timeHours;
    s.timeNormalized = this.timeHours / 24;
    s.zenithColor.lerpColors(a.zenith, b.zenith, t);
    s.fogColor.lerpColors(a.horizon, b.horizon, t);
    s.keyColor.lerpColors(a.key, b.key, t);
    s.keyIntensity = THREE.MathUtils.lerp(a.keyIntensity, b.keyIntensity, t);
    s.keyDirection.copy(height > -0.1 ? s.sunDirection : s.moonDirection);
    if (s.keyDirection.y < 0.06) s.keyDirection.setY(0.06).normalize();
    s.sunColor.copy(s.keyColor);
    s.sunIntensity = height > -0.1 ? s.keyIntensity : 0;
    s.ambientSkyColor.lerpColors(a.ambientSky, b.ambientSky, t);
    s.ambientGroundColor.lerpColors(a.ambientGround, b.ambientGround, t);
    s.ambientIntensity = THREE.MathUtils.lerp(a.ambientIntensity, b.ambientIntensity, t);
    s.cloudTint.lerpColors(a.cloud, b.cloud, t);
    s.starOpacity = THREE.MathUtils.lerp(a.stars, b.stars, t);
    s.fogDensity = THREE.MathUtils.lerp(a.fogDensity, b.fogDensity, t);
    s.lutWarmTint.lerpColors(a.warm, b.warm, t);
    s.lutShadowCool.lerpColors(a.cool, b.cool, t);
    s.isGoldenHour = height > -0.08 && height < 0.28;
    s.isNight = height <= -0.05;
    return s;
  }
}
