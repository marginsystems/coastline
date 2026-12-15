import { M } from './dmath.ts';
import { clamp } from './math.ts';
import type { Vec3 } from './vec.ts';
import type { World } from './world.ts';

export type ThrowableKind = 'frag' | 'smoke' | 'emp';

export const THROWABLE_KINDS: readonly ThrowableKind[] = ['frag', 'smoke', 'emp'];

export const THROWABLE_DEFS = {
  frag: {
    name: 'Frag Grenade',
    short: 'FRAG',
    fuse: 2.8,
    throwSpeed: 22,
    upwardLift: 5.2,
    bounceRestitution: 0.42,
    friction: 0.76,
    blastRadius: 9.5,
    maxActorDamage: 115,
    maxBuildDamage: 260,
    maxVehicleDamage: 175,
    maxCarry: 4,
    startCount: 2,
  },
  smoke: {
    name: 'Smoke Grenade',
    short: 'SMOKE',
    fuse: 1.6,
    throwSpeed: 20,
    upwardLift: 4.6,
    bounceRestitution: 0.36,
    friction: 0.72,
    cloudRadius: 7.2,
    cloudDuration: 12.5,
    maxCarry: 4,
    startCount: 2,
  },
  emp: {
    name: 'EMP Grenade',
    short: 'EMP',
    fuse: 1.9,
    throwSpeed: 21,
    upwardLift: 4.8,
    bounceRestitution: 0.40,
    friction: 0.74,
    empRadius: 11.5,
    maxShieldDamage: 90,
    vehicleStallSeconds: 5.5,
    maxCarry: 3,
    startCount: 1,
  },
} as const;

export const THROWABLE_SIM = {
  gravity: 18.5,
  radius: 0.14,
  maxActive: 24,
  maxClouds: 10,
  arcSteps: 22,
  arcStepDt: 0.075,
  minCookFuse: 0.35,
  carrySpeedShare: 0.35,
  minBounceEventSpeed: 2.4,
  groundStopSpeed: 1.4,
  maxSubstepDt: 0.025,
  groundRollDrag: 4.5,
  settleSpeed: 0.18,
  ledgeDropEps: 0.06,
  spinPerMetre: 5.5,
  rayMinEps: 1e-4,
  segmentEps: 1e-12,
} as const;

export type ThrowableWorldQuery = Pick<World, 'groundAt' | 'pushCircleOut' | 'shotRayDist'> & Partial<Pick<World, 'groundBelow'>>;

export interface ActiveThrowable {
  readonly id: number;
  readonly ownerId: number;
  readonly ownerName: string;
  readonly kind: ThrowableKind;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  fuse: number;
  readonly maxFuse: number;
  age: number;
  bounces: number;
  settled: boolean;
  spin: number;
  readonly visualOnly?: boolean;
}

export interface SmokeCloud {
  readonly id: number;
  readonly ownerId: number;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly radius: number;
  remaining: number;
  readonly duration: number;
}

export interface ThrowableState {
  projectiles: ActiveThrowable[];
  clouds: SmokeCloud[];
  nextId: number;
}

export interface ThrowableArcSample {
  readonly points: Vec3[];
  readonly landing: Vec3;
  readonly hitSurface: boolean;
}

export type ThrowableSimEvent =
  | {
      readonly kind: 'throwable-bounce';
      readonly id: number;
      readonly ownerId: number;
      readonly throwable: ThrowableKind;
      readonly x: number;
      readonly y: number;
      readonly z: number;
      readonly speed: number;
      readonly surface: 'ground' | 'wall';
    }
  | {
      readonly kind: 'throwable-detonate';
      readonly id: number;
      readonly ownerId: number;
      readonly ownerName: string;
      readonly throwable: ThrowableKind;
      readonly x: number;
      readonly y: number;
      readonly z: number;
      readonly radius: number;
    };

function detonateRadius(kind: ThrowableKind): number {
  if (kind === 'frag') return THROWABLE_DEFS.frag.blastRadius;
  if (kind === 'smoke') return THROWABLE_DEFS.smoke.cloudRadius;
  return THROWABLE_DEFS.emp.empRadius;
}

export function createThrowableState(): ThrowableState {
  return { projectiles: [], clouds: [], nextId: 1 };
}

export function computeThrowVelocity(
  yaw: number,
  pitch: number,
  kind: ThrowableKind,
  carryVx = 0,
  carryVz = 0,
): Vec3 {
  const def = THROWABLE_DEFS[kind];
  const cosP = M.cos(pitch);
  const sinP = M.sin(pitch);
  return {
    x: M.sin(yaw) * cosP * def.throwSpeed + carryVx * THROWABLE_SIM.carrySpeedShare,
    y: sinP * def.throwSpeed + def.upwardLift,
    z: M.cos(yaw) * cosP * def.throwSpeed + carryVz * THROWABLE_SIM.carrySpeedShare,
  };
}

export function sampleThrowArc(
  origin: Vec3,
  yaw: number,
  pitch: number,
  kind: ThrowableKind,
  world: ThrowableWorldQuery,
  carryVx = 0,
  carryVz = 0,
): ThrowableArcSample {
  const vel = computeThrowVelocity(yaw, pitch, kind, carryVx, carryVz);
  const points: Vec3[] = [{ x: origin.x, y: origin.y, z: origin.z }];
  let x = origin.x;
  let y = origin.y;
  let z = origin.z;
  const vx = vel.x;
  let vy = vel.y;
  const vz = vel.z;
  let hitSurface = false;
  let landing: Vec3 = { x, y, z };

  for (let i = 0; i < THROWABLE_SIM.arcSteps; i++) {
    vy -= THROWABLE_SIM.gravity * THROWABLE_SIM.arcStepDt;
    const nx = x + vx * THROWABLE_SIM.arcStepDt;
    const ny = y + vy * THROWABLE_SIM.arcStepDt;
    const nz = z + vz * THROWABLE_SIM.arcStepDt;
    const dx = nx - x;
    const dy = ny - y;
    const dz = nz - z;
    const segLen = M.hypot(dx, dy, dz);

    let rayFraction = 1;
    if (segLen > THROWABLE_SIM.rayMinEps) {
      const dir: Vec3 = { x: dx / segLen, y: dy / segLen, z: dz / segLen };
      const hitDist = world.shotRayDist({ x, y, z }, dir, segLen);
      if (hitDist < segLen - THROWABLE_SIM.rayMinEps) {
        rayFraction = clamp(hitDist / segLen, 0, 1);
      }
    }

    const probeSpan = Math.abs(ny - y) + 2.5;
    const prevGround = world.groundBelow?.(x, y + THROWABLE_SIM.radius + 0.3, z, probeSpan) ?? world.groundAt(x, z);
    const nextGround = world.groundBelow?.(nx, Math.max(y, ny) + THROWABLE_SIM.radius + 0.3, nz, probeSpan) ?? world.groundAt(nx, nz);
    const hitGround = ny <= nextGround + THROWABLE_SIM.radius;
    let groundFraction = 1;
    if (hitGround) {
      const prevHeight = y - (prevGround + THROWABLE_SIM.radius);
      const nextHeight = ny - (nextGround + THROWABLE_SIM.radius);
      const denom = prevHeight - nextHeight;
      groundFraction = denom > THROWABLE_SIM.rayMinEps ? clamp(prevHeight / denom, 0, 1) : 1;
    }

    if (rayFraction < 1 && (!hitGround || rayFraction <= groundFraction)) {
      const hx = x + dx * rayFraction;
      const hz = z + dz * rayFraction;
      const hy = Math.max(y + dy * rayFraction, world.groundAt(hx, hz));
      landing = { x: hx, y: hy, z: hz };
      points.push(landing);
      hitSurface = true;
      break;
    }

    if (hitGround) {
      const lx = x + dx * groundFraction;
      const lz = z + dz * groundFraction;
      const ly = world.groundBelow?.(lx, Math.max(y, ny) + THROWABLE_SIM.radius + 0.3, lz, probeSpan) ?? world.groundAt(lx, lz);
      landing = { x: lx, y: ly, z: lz };
      points.push(landing);
      hitSurface = true;
      break;
    }

    const push = world.pushCircleOut(
      nx,
      nz,
      THROWABLE_SIM.radius,
      ny - THROWABLE_SIM.radius,
      THROWABLE_SIM.radius * 2,
    );
    if (push) {
      const px = nx + push.x;
      const pz = nz + push.z;
      const py = Math.max(ny, world.groundAt(px, pz));
      landing = { x: px, y: py, z: pz };
      points.push(landing);
      hitSurface = true;
      break;
    }

    x = nx;
    y = ny;
    z = nz;
    landing = { x, y, z };
    points.push(landing);
  }

  return { points, landing, hitSurface };
}

export function spawnThrowable(
  state: ThrowableState,
  ownerId: number,
  ownerName: string,
  kind: ThrowableKind,
  origin: Vec3,
  vel: Vec3,
  cookSeconds = 0,
  visualOnly = false,
): ActiveThrowable {
  const def = THROWABLE_DEFS[kind];
  const safeCook = Math.max(0, cookSeconds);
  const fuse = Math.max(THROWABLE_SIM.minCookFuse, def.fuse - safeCook);
  if (state.projectiles.length >= THROWABLE_SIM.maxActive) {
    state.projectiles.splice(0, state.projectiles.length - THROWABLE_SIM.maxActive + 1);
  }
  const item: ActiveThrowable = {
    id: state.nextId++,
    ownerId,
    ownerName,
    kind,
    x: origin.x,
    y: origin.y,
    z: origin.z,
    vx: vel.x,
    vy: vel.y,
    vz: vel.z,
    fuse,
    maxFuse: def.fuse,
    age: 0,
    bounces: 0,
    settled: false,
    spin: 0,
    ...(visualOnly ? { visualOnly: true } : {}),
  };
  state.projectiles.push(item);
  return item;
}

function stepProjectileMotion(
  p: ActiveThrowable,
  world: ThrowableWorldQuery,
  moveDt: number,
  events: ThrowableSimEvent[],
): void {
  if (moveDt <= 0) return;
  const def = THROWABLE_DEFS[p.kind];
  const steps = Math.max(1, Math.ceil(moveDt / THROWABLE_SIM.maxSubstepDt));
  const subDt = moveDt / steps;

  for (let s = 0; s < steps; s++) {
    const floorNow = (world.groundBelow?.(p.x, p.y + THROWABLE_SIM.radius + 0.25, p.z, 2.0) ?? world.groundAt(p.x, p.z)) + THROWABLE_SIM.radius;
    if (p.settled) {
      if (p.y > floorNow + THROWABLE_SIM.ledgeDropEps) {
        p.settled = false;
      } else {
        p.y = floorNow;
        continue;
      }
    }

    p.vy -= THROWABLE_SIM.gravity * subDt;
    p.x += p.vx * subDt;
    p.y += p.vy * subDt;
    p.z += p.vz * subDt;

    const push = world.pushCircleOut(
      p.x,
      p.z,
      THROWABLE_SIM.radius,
      p.y - THROWABLE_SIM.radius,
      THROWABLE_SIM.radius * 2,
    );
    if (push) {
      p.x += push.x;
      p.z += push.z;
      const vn = p.vx * push.nx + p.vz * push.nz;
      if (vn < 0) {
        const impactSpeed = -vn;
        const vnx = vn * push.nx;
        const vnz = vn * push.nz;
        const vtx = p.vx - vnx;
        const vtz = p.vz - vnz;
        p.vx = vtx * def.friction - vnx * def.bounceRestitution;
        p.vz = vtz * def.friction - vnz * def.bounceRestitution;
        p.bounces++;
        if (impactSpeed >= THROWABLE_SIM.minBounceEventSpeed) {
          events.push({
            kind: 'throwable-bounce',
            id: p.id,
            ownerId: p.ownerId,
            throwable: p.kind,
            x: p.x,
            y: p.y,
            z: p.z,
            speed: impactSpeed,
            surface: 'wall',
          });
        }
      }
    }

    const floorY = (world.groundBelow?.(p.x, p.y + THROWABLE_SIM.radius + 0.25, p.z, 2.0) ?? world.groundAt(p.x, p.z)) + THROWABLE_SIM.radius;
    if (p.y <= floorY) {
      p.y = floorY;
      if (p.vy < 0) {
        const impactVy = -p.vy;
        if (impactVy >= THROWABLE_SIM.groundStopSpeed) {
          p.vy = impactVy * def.bounceRestitution;
          p.vx *= def.friction;
          p.vz *= def.friction;
          p.bounces++;
          if (impactVy >= THROWABLE_SIM.minBounceEventSpeed) {
            events.push({
              kind: 'throwable-bounce',
              id: p.id,
              ownerId: p.ownerId,
              throwable: p.kind,
              x: p.x,
              y: p.y,
              z: p.z,
              speed: impactVy,
              surface: 'ground',
            });
          }
        } else {
          p.vy = 0;
        }
      }
      if (p.vy === 0) {
        const drag = M.exp(-THROWABLE_SIM.groundRollDrag * subDt);
        p.vx *= drag;
        p.vz *= drag;
        if (M.hypot(p.vx, p.vz) < THROWABLE_SIM.settleSpeed) {
          p.vx = 0;
          p.vy = 0;
          p.vz = 0;
          p.settled = true;
        }
      }
    }

    if (!p.settled) {
      p.spin += M.hypot(p.vx, p.vy, p.vz) * THROWABLE_SIM.spinPerMetre * subDt;
    }
  }
}

export function stepThrowables(
  state: ThrowableState,
  world: ThrowableWorldQuery,
  dt: number,
): ThrowableSimEvent[] {
  if (dt <= 0) return [];
  const events: ThrowableSimEvent[] = [];

  if (state.clouds.length > 0) {
    const survivingClouds: SmokeCloud[] = [];
    for (const cloud of state.clouds) {
      cloud.remaining -= dt;
      if (cloud.remaining > 0) survivingClouds.push(cloud);
    }
    state.clouds = survivingClouds;
  }

  const survivingProjectiles: ActiveThrowable[] = [];
  for (const p of state.projectiles) {
    const moveDt = Math.min(dt, Math.max(0, p.fuse));
    stepProjectileMotion(p, world, moveDt, events);
    p.age += dt;
    p.fuse -= dt;

    if (p.fuse <= 0) {
      if (p.visualOnly) continue;
      events.push({
        kind: 'throwable-detonate',
        id: p.id,
        ownerId: p.ownerId,
        ownerName: p.ownerName,
        throwable: p.kind,
        x: p.x,
        y: p.y,
        z: p.z,
        radius: detonateRadius(p.kind),
      });
      if (p.kind === 'smoke') {
        if (state.clouds.length >= THROWABLE_SIM.maxClouds) {
          state.clouds.splice(0, state.clouds.length - THROWABLE_SIM.maxClouds + 1);
        }
        state.clouds.push({
          id: state.nextId++,
          ownerId: p.ownerId,
          x: p.x,
          y: p.y,
          z: p.z,
          radius: THROWABLE_DEFS.smoke.cloudRadius,
          remaining: THROWABLE_DEFS.smoke.cloudDuration,
          duration: THROWABLE_DEFS.smoke.cloudDuration,
        });
      }
      continue;
    }

    survivingProjectiles.push(p);
  }
  state.projectiles = survivingProjectiles;

  return events;
}

export function fragDamageFalloff(dist: number, radius: number, maxDamage: number): number {
  if (radius <= 0 || maxDamage <= 0 || dist >= radius) return 0;
  if (dist <= 0) return maxDamage;
  const ratio = 1 - dist / radius;
  return maxDamage * ratio * ratio;
}

export function isSegmentBlockedBySmoke(
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
  clouds: readonly SmokeCloud[],
): boolean {
  const dx = bx - ax;
  const dy = by - ay;
  const dz = bz - az;
  const lenSq = dx * dx + dy * dy + dz * dz;

  for (const cloud of clouds) {
    if (cloud.remaining <= 0 || cloud.radius <= 0) continue;
    const fx = cloud.x - ax;
    const fy = cloud.y - ay;
    const fz = cloud.z - az;
    const t = lenSq > THROWABLE_SIM.segmentEps ? clamp((fx * dx + fy * dy + fz * dz) / lenSq, 0, 1) : 0;
    const ex = ax + dx * t - cloud.x;
    const ey = ay + dy * t - cloud.y;
    const ez = az + dz * t - cloud.z;
    if (ex * ex + ey * ey + ez * ez <= cloud.radius * cloud.radius) {
      return true;
    }
  }

  return false;
}
