import { M } from '../dmath.ts';
import type { SimEvent } from '../combat.ts';
import { planCommercialInteriors, type CommercialInteriorsPlan } from './commercial-interiors.ts';
import {
  bargeDoorIfSprinting,
  blastDoorsNear,
  createDoorRegistry,
  doorPromptLabel,
  nearestDoor,
  openRollupsNearVehicle,
  triggerNearestDoor,
  type DoorDef,
  type DoorInput,
  type DoorRegistry,
  type ElevatorTarget,
} from './doors.ts';
import { planGarageInterior, type GarageInteriorLayout } from './garage-interior.ts';
import { GROCERY_STORE } from './grocery-store.ts';
import { homeDoor, homeSolids, type HomeLayout } from './home-layout.ts';
import { WARD, type Hospital } from './hospital.ts';
import { buildInteriorProps } from './interior-prop-placement.ts';
import {
  blastInteriorGlass,
  createInteriorGlassRegistry,
  type InteriorGlassRegistry,
} from './interior-glass.ts';
import { nudgeInteriorPropsByVehicle, type InteriorPropRegistry } from './interior-props.ts';
import { VEHICLES, type VehicleKind } from './vehicle-contact.ts';
import { planLatigoInterior, type LatigoInteriorLayout } from './latigo-interior.ts';
import { lifeguardCabinDoors, type LifeguardSpot } from './lifeguard.ts';
import type { Knockable, LooseMotion } from './loose-props.ts';
import { planResidenceInteriors, type ResidenceInteriorsPlan } from './residence-interiors.ts';
import type { OrientedSolid, SlopedRamp } from './roof-geometry.ts';
import { planStandaloneInteriors, type StandaloneInterior } from './standalone-interiors.ts';
import { STOREFRONT, type BuildingSolid, type Storefront } from './storefront.ts';
import { planTowerGeometry, type TowerGeometryPlan } from './tower-tiers.ts';
import type { Block, WorldLayout } from './world.ts';

export interface WorldInteriorData {
  readonly doors: DoorRegistry;
  readonly homeSolids: ReadonlyMap<Block, readonly BuildingSolid[]>;
  readonly latigoCoffee: LatigoInteriorLayout | null;
  readonly latigoInteriors: ReadonlyMap<Block, LatigoInteriorLayout>;
  readonly garageInteriors: ReadonlyMap<Block, GarageInteriorLayout>;
  readonly standaloneInteriors: ReadonlyMap<Block, StandaloneInterior>;
  readonly commercialInteriors: CommercialInteriorsPlan;
  readonly residenceInteriors: ResidenceInteriorsPlan;
  readonly interiorRamps: readonly SlopedRamp[];
  readonly interiorSolids: readonly OrientedSolid[];
  readonly interiorProps: InteriorPropRegistry;
  readonly interiorGlass: InteriorGlassRegistry;
}

export function buildWorldInteriors(
  world: Pick<WorldLayout, 'blocks' | 'index' | 'facades' | 'homes' | 'hospitals' | 'storefronts' | 'garages' | 'grocery' | 'houseLots' | 'map'>,
  towers?: TowerGeometryPlan,
  extraDoors: readonly DoorInput[] = [],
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

  const latigoInteriors = new Map<Block, LatigoInteriorLayout>();
  let latigoCoffee: LatigoInteriorLayout | null = null;
  for (const block of world.blocks) {
    if (!block.openingLot) continue;
    const plan = planLatigoInterior(block.openingLot);
    latigoInteriors.set(block, plan);
    if (block.openingLot.use === 'coffee') latigoCoffee = plan;
    doors.push(...plan.doors);
  }

  const garageInteriors = new Map<Block, GarageInteriorLayout>();
  world.garages.forEach((garage, idx) => {
    const plan = planGarageInterior(garage, idx);
    garageInteriors.set(garage.building, plan);
    doors.push(...plan.doors);
  });

  const standaloneInteriors = planStandaloneInteriors(world);
  const interiorRamps: SlopedRamp[] = [];
  for (const plan of standaloneInteriors.values()) {
    doors.push(...plan.doors);
    interiorRamps.push(...plan.ramps);
  }

  const computedHomeSolids = new Map<Block, readonly BuildingSolid[]>();
  let homeIdx = 0;
  for (const [block, plan] of world.homes.entries()) {
    computedHomeSolids.set(block, homeSolids(plan));
    doors.push(homeDoor(plan, homeIdx));
    homeIdx++;
  }

  const resolvedTowers = towers ?? planTowerGeometry(world);
  const commercialInteriors = planCommercialInteriors(world, resolvedTowers);
  doors.push(...commercialInteriors.doors);
  interiorRamps.push(...commercialInteriors.ramps);

  const residenceInteriors = planResidenceInteriors(world.houseLots, world.blocks);
  doors.push(...residenceInteriors.doors);
  interiorRamps.push(...residenceInteriors.ramps);

  doors.push(...extraDoors);

  const interiorProps = buildInteriorProps({
    garageInteriors,
    standaloneInteriors,
    commercialInteriors,
    residenceInteriors,
  });

  return {
    doors: createDoorRegistry(doors),
    homeSolids: computedHomeSolids,
    latigoCoffee,
    latigoInteriors,
    garageInteriors,
    standaloneInteriors,
    commercialInteriors,
    residenceInteriors,
    interiorRamps,
    interiorSolids: commercialInteriors.kioskSolids,
    interiorProps,
    interiorGlass: createInteriorGlassRegistry(commercialInteriors.interiorGlass),
  };
}

export function attachStandDoors(registry: DoorRegistry, stands: readonly LifeguardSpot[]): DoorRegistry {
  if (stands.length === 0) return registry;
  const existing: DoorInput[] = registry.defs.map((d) => ({ ...d }));
  return createDoorRegistry([...existing, ...lifeguardCabinDoors(stands)]);
}

export function interiorRoomFor(
  world: Pick<WorldLayout, 'storefronts' | 'hospitals' | 'homeSolids' | 'latigoInteriors' | 'garageInteriors' | 'standaloneInteriors' | 'commercialInteriors' | 'residenceInteriors'>,
  block: Block,
): { readonly solids: readonly BuildingSolid[] } | undefined {
  const residence = world.residenceInteriors.byBlock.get(block);
  if (residence) return residence;
  const commercial = world.commercialInteriors.blocks.get(block);
  if (commercial) return commercial;
  const sf = world.storefronts.get(block);
  if (sf) return sf;
  const hosp = world.hospitals.get(block);
  if (hosp) return hosp;
  const home = world.homeSolids.get(block);
  if (home) return { solids: home };
  const latigo = world.latigoInteriors.get(block);
  if (latigo) return latigo;
  const garage = world.garageInteriors.get(block);
  if (garage) return garage;
  const standalone = world.standaloneInteriors.get(block);
  if (standalone) return standalone;
  return block.brickEntry;
}

export function isDoorSkipped(
  storefronts: ReadonlyMap<Block, Storefront>,
  looseMotions: ReadonlyMap<Knockable, LooseMotion> | undefined,
  door: DoorDef,
  ignore?: unknown,
  doors?: DoorRegistry,
): boolean {
  if (doors?.states[door.id]?.shattered) return true;
  if (door.ownerProp) {
    if (ignore && door.ownerProp === ignore) return true;
    if (looseMotions?.has(door.ownerProp as Knockable)) return true;
  }
  if (!door.storefrontId) return false;
  for (const sf of storefronts.values()) {
    if (sf.id === door.storefrontId) return sf.impact !== null;
  }
  return false;
}

export function isDoorSkippedForStorefront(
  storefronts: ReadonlyMap<Block, Storefront>,
  door: DoorDef,
): boolean {
  return isDoorSkipped(storefronts, undefined, door);
}

export function pickDoorPrompt(
  world: Pick<WorldLayout, 'doors' | 'storefronts'> & { readonly looseMotions?: ReadonlyMap<Knockable, LooseMotion> },
  p: { readonly x: number; readonly y: number; readonly z: number },
  vehicleDist: number | null,
): { readonly kind: 'door'; readonly label: string; readonly doorId: number } | null {
  const hit = nearestDoor(world.doors, p.x, p.y, p.z, undefined, (d) => isDoorSkipped(world.storefronts, world.looseMotions, d, undefined, world.doors));
  if (!hit) return null;
  if (vehicleDist !== null && vehicleDist < hit.dist) return null;
  return { kind: 'door', label: doorPromptLabel(hit.door, hit.state), doorId: hit.door.id };
}

export function tryInteractDoor(
  world: Pick<WorldLayout, 'doors' | 'storefronts'> & { readonly looseMotions?: ReadonlyMap<Knockable, LooseMotion> },
  p: { readonly x: number; readonly y: number; readonly z: number },
  vehicleDist: number | null,
  events: SimEvent[],
  onElevator?: (target: ElevatorTarget) => void,
): boolean {
  const skip = (d: DoorDef) => isDoorSkipped(world.storefronts, world.looseMotions, d, undefined, world.doors);
  const hit = nearestDoor(world.doors, p.x, p.y, p.z, undefined, skip);
  if (!hit || (vehicleDist !== null && vehicleDist < hit.dist)) return false;
  const triggered = triggerNearestDoor(world.doors, p.x, p.y, p.z, skip);
  if (!triggered) return false;
  if (triggered.door.elevatorTarget && onElevator) {
    onElevator(triggered.door.elevatorTarget);
  }
  events.push({ kind: 'door', doorId: triggered.door.id, open: triggered.open, style: triggered.door.style });
  return true;
}

export function stepVehicleRollupDoors(
  world: Pick<WorldLayout, 'doors' | 'storefronts'> & { readonly looseMotions?: ReadonlyMap<Knockable, LooseMotion> },
  x: number,
  y: number,
  z: number,
  yaw: number,
  speed: number,
  honking: boolean,
  events: SimEvent[],
): number {
  const skip = (d: DoorDef) => isDoorSkipped(world.storefronts, world.looseMotions, d, undefined, world.doors);
  const opened = openRollupsNearVehicle(world.doors, x, y, z, yaw, speed, honking, skip);
  for (const door of opened) events.push({ kind: 'door', doorId: door.id, open: true, style: door.style });
  return opened.length;
}

export function stepVehicleInteriorInteractions(
  world: Pick<WorldLayout, 'doors' | 'storefronts' | 'interiorProps'> & { readonly looseMotions?: ReadonlyMap<Knockable, LooseMotion> },
  vehicle: { readonly kind: VehicleKind; readonly driverId: number | null; readonly car: { readonly x: number; readonly z: number; readonly yaw: number; readonly vx: number; readonly vz: number; readonly speed: number }; readonly air: { readonly y: number } },
  honking: boolean,
  events: SimEvent[],
): void {
  if (vehicle.driverId !== null) {
    stepVehicleRollupDoors(world, vehicle.car.x, vehicle.air.y, vehicle.car.z, vehicle.car.yaw, vehicle.car.speed, honking, events);
  }
  if (Math.abs(vehicle.car.speed) >= 0.4) {
    const spec = VEHICLES[vehicle.kind];
    const radius = Math.max(spec.halfWidth, spec.halfLength * 0.85);
    nudgeInteriorPropsByVehicle(world.interiorProps, vehicle.car.x, vehicle.air.y, vehicle.car.z, vehicle.car.vx, vehicle.car.vz, radius, spec.height, vehicle.driverId);
  }
}

export function stepSprintBargeDoor(
  world: Pick<WorldLayout, 'doors' | 'storefronts'> & { readonly looseMotions?: ReadonlyMap<Knockable, LooseMotion> },
  p: { readonly x: number; readonly y: number; readonly z: number; readonly vx: number; readonly vz: number; readonly sprinting: boolean },
  events: SimEvent[],
): boolean {
  const skip = (d: DoorDef) => isDoorSkipped(world.storefronts, world.looseMotions, d, undefined, world.doors);
  const barged = bargeDoorIfSprinting(world.doors, p.x, p.y, p.z, p.vx, p.vz, p.sprinting, skip);
  if (!barged) return false;
  events.push({ kind: 'door', doorId: barged.id, open: true, style: barged.style, barge: true });
  return true;
}

export function blastWorldDoors(
  world: Pick<WorldLayout, 'doors' | 'storefronts' | 'interiorGlass'> & { readonly looseMotions?: ReadonlyMap<Knockable, LooseMotion> },
  x: number,
  y: number,
  z: number,
  radius: number,
  events: SimEvent[],
): number {
  const skip = (d: DoorDef) => isDoorSkipped(world.storefronts, world.looseMotions, d, undefined, world.doors);
  const shattered = blastInteriorGlass(world, x, y, z, radius, events, skip);
  const opened = blastDoorsNear(world.doors, x, y, z, radius, skip);
  for (const door of opened) events.push({ kind: 'door', doorId: door.id, open: true, style: door.style, barge: true });
  return opened.length + shattered;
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
