import { M } from '../dmath.ts';
import type { CitizenProfile } from './citizens.ts';
import { insideHome } from './households.ts';
import { interiorPropsNear } from './interior-props.ts';
import { HOUSE_PLANS, type HouseLot, type HouseMass } from './neighborhoods.ts';
import { lotLocalToWorld, RESIDENCE_INTERIOR, RESIDENCE_LAYOUTS } from './residence-interiors.ts';
import { pushOutOfBlocks, type World } from './world.ts';

export interface RoomPoint { readonly x: number; readonly z: number }
export interface RoomFixture extends RoomPoint { readonly radius: number; readonly task?: string }

export interface RoomSpace {
  readonly lot?: HouseLot;
  readonly floor: number;
  readonly props: readonly number[];
  readonly origin: RoomPoint;
  readonly fixtures: readonly RoomFixture[];
}

export const INDOOR = {
  body: 0.3,
  height: 1.68,
  stride: 0.32,
  floorTolerance: 0.25,
  reach: 6.5,
  shoulderRoom: 0.72,
} as const;

export function mainFloorLayout(main: HouseMass) {
  const wt = RESIDENCE_INTERIOR.wall;
  const uMid = (main.u0 + main.u1) * 0.5, wMid = (main.back + main.front) * 0.5;
  const sofaU = uMid - 1.45, sofaW = wMid + 1.35;
  return { uMid, wMid, sofaU, sofaW, tvW: sofaW - 2.35, dinU: main.u1 - wt - 1.85, dinW: wMid - 0.4, backW: main.back + wt };
}

function fixturesFor(lot: HouseLot): RoomFixture[] {
  const main = HOUSE_PLANS[lot.style].masses.find((m) => m.part === 'main');
  const fixtures: RoomFixture[] = [];
  if (!main || lot.style === 'apartments') return fixtures;
  const add = (u: number, w: number, radius: number, task?: string) => {
    fixtures.push({ ...lotLocalToWorld(lot, u, w), radius: radius * lot.scale, task });
  };
  const { uMid, sofaU, sofaW, tvW, dinU, dinW, backW } = mainFloorLayout(main);
  for (const offset of [-0.75, 0, 0.75]) add(sofaU + offset, sofaW, 0.5);
  add(sofaU, sofaW - 0.95, 0.65);
  if (tvW > backW + 1.4) add(sofaU, tvW, 0.8);
  add(sofaU + 1.45, sofaW + 0.15, 0.26, 'Tending the living room');
  add(uMid, backW + 0.42, 0.91, 'Preparing a meal');
  add(uMid + 1.95, backW + 0.48, 0.62, 'Checking the fridge');
  if (main.u1 - main.u0 > 9.5) {
    for (const dz of [-0.62, 0, 0.62]) add(dinU, dinW + dz, 0.87, dz === 0.62 ? 'Setting the table' : undefined);
  }
  const stair = RESIDENCE_LAYOUTS[lot.style].stair;
  if (stair) for (let w = stair.back; w < stair.front; w += 0.65) add(stair.u, w, 0.66);
  return fixtures;
}

export function roomSpace(world: World, person: CitizenProfile, home: boolean): RoomSpace {
  const lot = home ? world.houseLots[person.homeLotIndex] : undefined;
  const origin = home ? { x: person.homeInsideX, z: person.homeInsideZ } : { x: person.workInsideX, z: person.workInsideZ };
  const floor = home ? person.homeFloorY : person.workFloorY;
  const props = interiorPropsNear(world.interiorProps, origin.x, origin.z, INDOOR.reach).filter((id) => {
    const def = world.interiorProps.defs[id];
    return def && Math.abs(def.floorY - floor) < INDOOR.floorTolerance;
  });
  return { lot, floor, origin, props, fixtures: lot ? fixturesFor(lot) : [] };
}

export function roomClear(world: World, room: RoomSpace, x: number, z: number): boolean {
  if (room.lot && !insideHome(room.lot, x, z, 0.32)) return false;
  for (const item of room.fixtures) {
    if ((item.x - x) ** 2 + (item.z - z) ** 2 < (INDOOR.body + item.radius) ** 2) return false;
  }
  for (const id of room.props) {
    const st = world.interiorProps.states[id], def = world.interiorProps.defs[id];
    if (st && def && !st.broken && !st.exploded && (st.x - x) ** 2 + (st.z - z) ** 2 < (INDOOR.body + def.radius) ** 2) return false;
  }
  return !pushOutOfBlocks(world, x, z, INDOOR.body, room.floor + 0.08, INDOOR.height);
}

export function roomWalkable(world: World, room: RoomSpace, from: RoomPoint, to: RoomPoint): boolean {
  const dx = to.x - from.x, dz = to.z - from.z;
  const parts = Math.max(1, Math.ceil(M.hypot(dx, dz) / INDOOR.stride));
  for (let i = 1; i <= parts; i++) if (!roomClear(world, room, from.x + dx * i / parts, from.z + dz * i / parts)) return false;
  return true;
}
