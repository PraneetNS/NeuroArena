export type GroundHeight = (x: number, z: number) => number;
type Position = { x: number; y: number; z: number };
export type SceneryCollider = { position: Position; radius: number; height: number };

const BODY_RADIUS = 0.4;
const BODY_HEIGHT = 1.8;
const MAX_STEP = 0.32;

/** A heightfield and vertical cylinders cover the world's walkable terrain and solid scenery. */
export function moveOnTerrain(
  position: Position, dx: number, dz: number, grounded: boolean, ground: GroundHeight, obstacles: readonly SceneryCollider[]
): void {
  const steps = Math.ceil(Math.hypot(dx, dz) / 0.2);
  if (steps === 0) return;
  const stepX = dx / steps;
  const stepZ = dz / steps;
  for (let step = 0; step < steps; step++) {
    const x = position.x;
    const z = position.z;
    let nextX = x + stepX;
    let nextZ = z + stepZ;
    for (const obstacle of obstacles) {
      if (obstacle.radius <= 0 || position.y >= obstacle.position.y + obstacle.height
        || position.y + BODY_HEIGHT <= obstacle.position.y) continue;
      const radius = obstacle.radius + BODY_RADIUS;
      const ox = nextX - obstacle.position.x;
      const oz = nextZ - obstacle.position.z;
      const distance = Math.hypot(ox, oz);
      if (distance >= radius) continue;
      const fromX = x - obstacle.position.x;
      const fromZ = z - obstacle.position.z;
      const from = Math.hypot(fromX, fromZ);
      if (from < 1e-5) {
        nextX = obstacle.position.x + radius;
        nextZ = obstacle.position.z;
      } else {
        const nx = fromX / from;
        const nz = fromZ / from;
        const push = radius - ox * nx - oz * nz;
        nextX += nx * push;
        nextZ += nz * push;
      }
    }

    const floor = ground(x, z);
    const walkable = (a: number, b: number): boolean => {
      const height = ground(a, b);
      if (!grounded) return height <= Math.max(floor, position.y) + 0.08;
      const distance = Math.hypot(a - x, b - z);
      const rise = height - floor;
      // A short ledge may be mounted where the surface beyond the edge is walkable.
      if (rise <= distance * 0.92 || rise <= 0.025) return true;
      if (rise > MAX_STEP || distance < 1e-5) return false;
      const ahead = 0.2 / distance;
      return ground(a + (a - x) * ahead, b + (b - z) * ahead) - height <= 0.18;
    };
    if (walkable(nextX, nextZ)) {
      position.x = nextX;
      position.z = nextZ;
    } else if (nextX !== x && walkable(nextX, z)) {
      position.x = nextX;
    } else if (walkable(x, nextZ)) {
      position.z = nextZ;
    }
  }
}

/** First clearance hit along the boom. Sample the heightfield and analytically clip cylinders. */
export function cameraBoomLimit(origin: Position, end: Position, ground: GroundHeight, obstacles: readonly SceneryCollider[]): number {
  const dx = end.x - origin.x;
  const dy = end.y - origin.y;
  const dz = end.z - origin.z;
  const length = Math.hypot(dx, dy, dz);
  let limit = 1;
  const a = dx * dx + dz * dz;
  for (const obstacle of obstacles) {
    if (obstacle.radius <= 0 || a < 1e-6) continue;
    const ox = origin.x - obstacle.position.x;
    const oz = origin.z - obstacle.position.z;
    const radius = obstacle.radius + 0.32;
    const c = ox * ox + oz * oz - radius * radius;
    const b = ox * dx + oz * dz;
    const discriminant = b * b - a * c;
    if (c <= 0 || b >= 0 || discriminant < 0) continue;
    const t = (-b - Math.sqrt(discriminant)) / a;
    const y = origin.y + dy * t;
    if (t >= 0 && t < limit && y >= obstacle.position.y - 0.32 && y <= obstacle.position.y + obstacle.height + 0.32) {
      limit = Math.max(0, t - 0.25 / length);
    }
  }
  const samples = Math.ceil(length * limit / 0.85);
  for (let i = 1; i <= samples; i++) {
    const t = i / samples * limit;
    if (origin.y + dy * t < ground(origin.x + dx * t, origin.z + dz * t) + 0.45) {
      return (i - 1) / samples * limit;
    }
  }
  return limit;
}
