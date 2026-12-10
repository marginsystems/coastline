import type { Rng } from './rng.ts';
import type { World } from './world.ts';

export const SUPPLY_DROP = {
  fallFromMetres: 72,
  fallSpeed: 5.2,
  intervalSeconds: 45,
  firstDropSeconds: 4,
  maxActiveDrops: 2,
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

export interface SupplyDropState {
  readonly active: FallingDrop[];
  nextId: number;
  cooldown: number;
}

const MALIBU_DROP_SITES: readonly (readonly [number, number])[] = [
  [100, 20],
  [-300, 220],
  [0, 565],
  [240, 575],
  [-180, 570],
  [700, 748],
  [200, 220],
  [-200, 20],
];

export function createSupplyDropState(): SupplyDropState {
  return { active: [], nextId: 1, cooldown: SUPPLY_DROP.firstDropSeconds };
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
  world: World,
  rng: Rng,
  dt: number,
  allowLaunch = true,
): { readonly launched: FallingDrop | null; readonly landed: FallingDrop[] } {
  let launched: FallingDrop | null = null;
  const landed: FallingDrop[] = [];

  if (allowLaunch) {
    state.cooldown -= dt;
    if (state.cooldown <= 0 && state.active.length < SUPPLY_DROP.maxActiveDrops) {
      const idx = rng.int(0, MALIBU_DROP_SITES.length);
      const site = MALIBU_DROP_SITES[idx] ?? [100, 20];
      const x = site[0] + rng.range(-12, 12);
      const z = site[1] + rng.range(-12, 12);
      const groundY = world.groundAt(x, z);
      const drop: FallingDrop = {
        id: state.nextId++,
        x,
        z,
        groundY,
        yaw: rng.range(0, 6.28),
        y: groundY + SUPPLY_DROP.fallFromMetres,
        t: 0,
      };
      state.active.push(drop);
      launched = drop;
      state.cooldown = SUPPLY_DROP.intervalSeconds;
    }
  }

  for (let i = state.active.length - 1; i >= 0; i--) {
    const d = state.active[i];
    if (!d) continue;
    d.t += dt;
    d.y = Math.max(d.groundY, d.groundY + SUPPLY_DROP.fallFromMetres - d.t * SUPPLY_DROP.fallSpeed);
    if (d.y <= d.groundY + 0.01) {
      d.y = d.groundY;
      landed.push(d);
      state.active.splice(i, 1);
    }
  }
  return { launched, landed };
}
