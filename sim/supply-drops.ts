import { M } from './dmath.ts';
import type { LootChest } from './loot.ts';
import type { Rng } from './rng.ts';
import type { World } from './world.ts';

export const SUPPLY_DROP = {
  fallFromMetres: 72,
  fallSpeed: 5.2,
  intervalSeconds: 45,
  retryDelaySeconds: 5,
  firstDropSeconds: 4,
  maxActiveDrops: 2,
  jitterMetres: 12,
  placementTries: 12,
  clearRadius: 1.4,
  clearHeight: 2.0,
  clearBottomLift: 0.15,
  landedBeaconSeconds: 60,
  landedBeaconNearMetres: 140,
  landedMatchRadiusSq: 1.5,
  landedMapRangeMetres: 420,
  landedEpsilonY: 0.01,
  maxLandedBeacons: 6,
} as const;

export interface FallingDrop {
  readonly id: number;
  readonly x: number;
  readonly z: number;
  readonly groundY: number;
  readonly yaw: number;
  y: number;
  t: number;
}

export interface LandedDropBeacon {
  readonly id: number;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  remaining: number;
}

export interface SupplyDropState {
  readonly active: FallingDrop[];
  readonly landed: LandedDropBeacon[];
  nextId: number;
  cooldown: number;
}

export interface ActiveSupplyDropTarget {
  readonly stage: 'falling' | 'landed';
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export const MALIBU_DROP_SITES: readonly (readonly [number, number])[] = [
  [100, 20],
  [-300, 220],
  [0, 565],
  [240, 575],
  [-180, 570],
  [700, 748],
  [200, 220],
  [-200, 20],
];

export type DropWorldQuery = Pick<World, 'groundAt' | 'isDeepWater' | 'blockedAt' | 'pushCircleOut'>;

export function isClearDropSpot(world: DropWorldQuery, x: number, z: number): boolean {
  if (world.isDeepWater(x, z)) return false;
  const groundY = world.groundAt(x, z);
  const bottom = groundY + SUPPLY_DROP.clearBottomLift;
  if (world.blockedAt(x, bottom, z, SUPPLY_DROP.clearHeight)) return false;
  return world.pushCircleOut(x, z, SUPPLY_DROP.clearRadius, bottom, SUPPLY_DROP.clearHeight) === null;
}

export function pickClearDropSpot(world: DropWorldQuery, rng: Rng): readonly [number, number] | null {
  const baseIdx = rng.int(0, MALIBU_DROP_SITES.length);
  const primary = MALIBU_DROP_SITES[baseIdx];
  if (primary) {
    for (let attempt = 0; attempt < SUPPLY_DROP.placementTries; attempt++) {
      const x = primary[0] + rng.range(-SUPPLY_DROP.jitterMetres, SUPPLY_DROP.jitterMetres);
      const z = primary[1] + rng.range(-SUPPLY_DROP.jitterMetres, SUPPLY_DROP.jitterMetres);
      if (isClearDropSpot(world, x, z)) return [x, z];
    }
  }
  for (let offset = 0; offset < MALIBU_DROP_SITES.length; offset++) {
    const site = MALIBU_DROP_SITES[(baseIdx + offset) % MALIBU_DROP_SITES.length];
    if (site && isClearDropSpot(world, site[0], site[1])) return site;
  }
  return null;
}

export function findActiveSupplyDropTarget(
  drops: Pick<SupplyDropState, 'active' | 'landed'>,
  chests: readonly Pick<LootChest, 'x' | 'y' | 'z' | 'opened' | 'fromSupplyDrop'>[],
  x: number,
  z: number,
): ActiveSupplyDropTarget | null {
  let bestFalling: FallingDrop | null = null;
  let bestFallingD2 = Number.POSITIVE_INFINITY;
  for (const d of drops.active) {
    const dx = d.x - x;
    const dz = d.z - z;
    const d2 = dx * dx + dz * dz;
    if (d2 < bestFallingD2) {
      bestFallingD2 = d2;
      bestFalling = d;
    }
  }
  if (bestFalling) {
    return { stage: 'falling', x: bestFalling.x, y: bestFalling.y, z: bestFalling.z };
  }

  const nearSq = SUPPLY_DROP.landedBeaconNearMetres * SUPPLY_DROP.landedBeaconNearMetres;
  let bestChest: Pick<LootChest, 'x' | 'y' | 'z'> | null = null;
  let bestChestD2 = Number.POSITIVE_INFINITY;
  for (const chest of chests) {
    if (!chest.fromSupplyDrop || chest.opened) continue;
    const dx = chest.x - x;
    const dz = chest.z - z;
    const d2 = dx * dx + dz * dz;
    const hasLiveBeacon = drops.landed.some(
      (b) => b.remaining > 0 && (b.x - chest.x) * (b.x - chest.x) + (b.z - chest.z) * (b.z - chest.z) <= SUPPLY_DROP.landedMatchRadiusSq,
    );
    if (!hasLiveBeacon && d2 > nearSq) continue;
    if (d2 < bestChestD2) {
      bestChestD2 = d2;
      bestChest = chest;
    }
  }
  if (bestChest) {
    return { stage: 'landed', x: bestChest.x, y: bestChest.y, z: bestChest.z };
  }
  return null;
}

export function createSupplyDropState(): SupplyDropState {
  return { active: [], landed: [], nextId: 1, cooldown: SUPPLY_DROP.firstDropSeconds };
}

export function spawnSupplyDropAt(state: SupplyDropState, world: World, x: number, z: number, yaw: number): FallingDrop | null {
  if (state.active.length >= SUPPLY_DROP.maxActiveDrops) return null;
  const groundY = world.groundAt(x, z);
  const drop: FallingDrop = {
    id: state.nextId++,
    x,
    z,
    groundY,
    yaw,
    y: groundY + SUPPLY_DROP.fallFromMetres,
    t: 0,
  };
  state.active.push(drop);
  state.cooldown = SUPPLY_DROP.intervalSeconds;
  return drop;
}

export function stepSupplyDrops(
  state: SupplyDropState,
  world: DropWorldQuery,
  rng: Rng,
  dt: number,
  allowLaunch = true,
): { readonly launched: FallingDrop | null; readonly landed: FallingDrop[] } {
  let launched: FallingDrop | null = null;
  const landed: FallingDrop[] = [];

  for (let i = state.landed.length - 1; i >= 0; i--) {
    const b = state.landed[i];
    if (!b) continue;
    b.remaining -= dt;
    if (b.remaining <= 0) state.landed.splice(i, 1);
  }

  if (allowLaunch) {
    state.cooldown -= dt;
    if (state.cooldown <= 0 && state.active.length < SUPPLY_DROP.maxActiveDrops) {
      const spot = pickClearDropSpot(world, rng);
      if (spot) {
        const [x, z] = spot;
        const groundY = world.groundAt(x, z);
        const drop: FallingDrop = {
          id: state.nextId++,
          x,
          z,
          groundY,
          yaw: rng.range(0, M.PI * 2),
          y: groundY + SUPPLY_DROP.fallFromMetres,
          t: 0,
        };
        state.active.push(drop);
        launched = drop;
        state.cooldown = SUPPLY_DROP.intervalSeconds;
      } else {
        state.cooldown = SUPPLY_DROP.retryDelaySeconds;
      }
    }
  }

  for (let i = state.active.length - 1; i >= 0; i--) {
    const d = state.active[i];
    if (!d) continue;
    d.t += dt;
    d.y = Math.max(d.groundY, d.groundY + SUPPLY_DROP.fallFromMetres - d.t * SUPPLY_DROP.fallSpeed);
    if (d.y <= d.groundY + SUPPLY_DROP.landedEpsilonY) {
      d.y = d.groundY;
      landed.push(d);
      state.landed.push({
        id: d.id,
        x: d.x,
        y: d.groundY,
        z: d.z,
        remaining: SUPPLY_DROP.landedBeaconSeconds,
      });
      while (state.landed.length > SUPPLY_DROP.maxLandedBeacons) state.landed.shift();
      state.active.splice(i, 1);
    }
  }
  return { launched, landed };
}
