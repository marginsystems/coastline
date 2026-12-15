import { M } from '../dmath.ts';
import type { SimEvent } from '../combat.ts';
import { createDoorRegistry, doorPromptLabel, nearestDoor, triggerNearestDoor, type DoorDef, type DoorInput, type DoorRegistry, type ElevatorTarget } from './doors.ts';
import { GROCERY_STORE } from './grocery-store.ts';
import { homeDoor, homeSolids, type HomeLayout } from './home-layout.ts';
import { WARD, type Hospital } from './hospital.ts';
import { planLatigoCoffeeInterior, type LatigoInteriorLayout } from './latigo-interior.ts';
import { STOREFRONT, type BuildingSolid, type Storefront } from './storefront.ts';
import type { Block, WorldLayout } from './world.ts';

export interface WorldInteriorData {
  readonly doors: DoorRegistry;
  readonly homeSolids: ReadonlyMap<Block, readonly BuildingSolid[]>;
  readonly latigoCoffee: LatigoInteriorLayout | null;
}

export function buildWorldInteriors(
  world: Pick<WorldLayout, 'blocks' | 'homes' | 'hospitals' | 'storefronts' | 'grocery'>,
): WorldInteriorData {
  const doors: DoorInput[] = [];

  if (world.grocery) {
    const store = world.grocery.store;
    doors.push({
      tag: 'grocery',
      kind: 'sliding',
      label: `${GROCERY_STORE.name} Doors`,
      x: store.door.x,
      y: GROCERY_STORE.floorY,
      z: store.door.z,
      yaw: 0,
      width: store.door.halfWidth * 2,
      height: store.door.height,
      thickness: 0.14,
      doubleLeaf: true,
      openSeconds: GROCERY_STORE.door.openSeconds,
      interactRadius: 3.4,
      visual: 'external',
      style: 'glass',
    });
  }

  let hospitalIdx = 0;
  for (const ward of world.hospitals.values()) {
    doors.push({
      tag: `hospital:${hospitalIdx}`,
      kind: 'sliding',
      label: `${ward.name} Hospital Doors`,
      x: ward.x,
      y: WARD.floor,
      z: ward.z - 0.36,
      yaw: 0,
      width: WARD.opening * 2,
      height: 2.58,
      thickness: 0.12,
      doubleLeaf: true,
      openSeconds: 0.55,
      interactRadius: 3.4,
      visual: 'external',
      style: 'glass',
    });
    hospitalIdx++;
  }

  for (const sf of world.storefronts.values()) {
    doors.push({
      tag: `storefront:${sf.id}`,
      storefrontId: sf.id,
      kind: 'hinged',
      label: `${sf.label} Door`,
      x: sf.x - sf.nx * 0.04,
      y: 0,
      z: sf.z - sf.nz * 0.04,
      yaw: sf.yaw,
      width: STOREFRONT.doorWidth,
      height: STOREFRONT.doorHeight,
      thickness: 0.08,
      hingeSide: -1,
      swingDir: -1,
      visual: 'managed',
      style: 'glass',
      color: 0x3e423d,
      trimColor: 0x3e423d,
    });
  }

  const coffeeBlock = world.blocks.find((b) => b.openingLot?.use === 'coffee');
  const latigoCoffee = coffeeBlock?.openingLot ? planLatigoCoffeeInterior(coffeeBlock.openingLot) : null;
  if (latigoCoffee) {
    doors.push(latigoCoffee.door);
  }

  const computedHomeSolids = new Map<Block, readonly BuildingSolid[]>();
  let homeIdx = 0;
  for (const [block, plan] of world.homes.entries()) {
    computedHomeSolids.set(block, homeSolids(plan));
    doors.push(homeDoor(plan, homeIdx));
    homeIdx++;
  }

  return {
    doors: createDoorRegistry(doors),
    homeSolids: computedHomeSolids,
    latigoCoffee,
  };
}

export function interiorRoomFor(
  world: Pick<WorldLayout, 'storefronts' | 'hospitals' | 'homeSolids' | 'latigoCoffee'>,
  block: Block,
): { readonly solids: readonly BuildingSolid[] } | undefined {
  const sf = world.storefronts.get(block);
  if (sf) return sf;
  const hosp = world.hospitals.get(block);
  if (hosp) return hosp;
  const home = world.homeSolids.get(block);
  if (home) return { solids: home };
  if (block.openingLot?.use === 'coffee' && world.latigoCoffee) return world.latigoCoffee;
  return block.brickEntry;
}

export function isDoorSkippedForStorefront(
  storefronts: ReadonlyMap<Block, Storefront>,
  door: DoorDef,
): boolean {
  if (!door.storefrontId) return false;
  for (const sf of storefronts.values()) {
    if (sf.id === door.storefrontId) return sf.impact !== null;
  }
  return false;
}

export function pickDoorPrompt(
  world: Pick<WorldLayout, 'doors' | 'storefronts'>,
  p: { readonly x: number; readonly y: number; readonly z: number },
  vehicleDist: number | null,
): { readonly kind: 'door'; readonly label: string; readonly doorId: number } | null {
  const hit = nearestDoor(world.doors, p.x, p.y, p.z, undefined, (d) => isDoorSkippedForStorefront(world.storefronts, d));
  if (!hit) return null;
  if (vehicleDist !== null && vehicleDist < hit.dist) return null;
  return { kind: 'door', label: doorPromptLabel(hit.door, hit.state), doorId: hit.door.id };
}

export function tryInteractDoor(
  world: Pick<WorldLayout, 'doors' | 'storefronts'>,
  p: { readonly x: number; readonly y: number; readonly z: number },
  vehicleDist: number | null,
  events: SimEvent[],
  onElevator?: (target: ElevatorTarget) => void,
): boolean {
  const skip = (d: DoorDef) => isDoorSkippedForStorefront(world.storefronts, d);
  const hit = nearestDoor(world.doors, p.x, p.y, p.z, undefined, skip);
  if (!hit || (vehicleDist !== null && vehicleDist < hit.dist)) return false;
  const triggered = triggerNearestDoor(world.doors, p.x, p.y, p.z, skip);
  if (!triggered) return false;
  if (triggered.door.elevatorTarget && onElevator) {
    onElevator(triggered.door.elevatorTarget);
  }
  events.push({ kind: 'door', doorId: triggered.door.id, open: triggered.open });
  return true;
}

export function closestPointDist(
  p: { readonly x: number; readonly z: number },
  candidates: readonly ({ readonly x: number; readonly z: number } | null | undefined)[],
): number | null {
  let best: number | null = null;
  for (const c of candidates) {
    if (!c) continue;
    const d = M.hypot(c.x - p.x, c.z - p.z);
    if (best === null || d < best) best = d;
  }
  return best;
}

export function vehicleDistanceTo(vehicle: { readonly car: { readonly x: number; readonly z: number } }, p: { readonly x: number; readonly z: number }): number {
  return M.hypot(vehicle.car.x - p.x, vehicle.car.z - p.z);
}

export type { HomeLayout, Hospital };
