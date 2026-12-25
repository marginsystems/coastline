import { M } from '../dmath.ts';
import { clamp } from '../math.ts';
import { turnState, type TurningBody } from './citizen-turn.ts';
import type { CitizenPhaseKind } from './citizens.ts';
import { pushOutOfBlocks, type World } from './world.ts';

export const CITIZEN_SPACE = {
  cellMetres: 3,
  gap: 0.7,
  seconds: 2,
  behind: 0.35,
  inLine: 0.12,
  together: 0.5,
  crossing: 0.8,
  ease: 3,
  driftMs: 0.5,
  looks: [0.4, 0.9, 1.4],
  fadeFrom: 0.3,
  fadeOver: 0.7,
  bodyRadius: 0.5,
  bodyHeight: 1.8,
  taken: 1.5,
  beside: 0.75,
} as const;

export interface Passerby {
  readonly id: number;
  readonly x: number;
  readonly z: number;
  readonly vx: number;
  readonly vz: number;
  readonly walking: boolean;
  readonly phase: CitizenPhaseKind;
}

export interface Pedestrian extends TurningBody, Passerby {
  readonly inVehicle: boolean;
  readonly indoor: boolean;
}

export interface Sidestep { readonly x: number; readonly z: number; readonly lean: number }

export type Crowd = ReadonlyMap<number, readonly Passerby[]>;
export const NOBODY: Crowd = new Map();
export const STRAIGHT: Sidestep = { x: 0, z: 0, lean: 0 };

const KEY = { offset: 1 << 12, stride: 1 << 13 } as const;
const cellOf = (metres: number): number => Math.floor(metres / CITIZEN_SPACE.cellMetres);
const keyOf = (cx: number, cz: number): number => (cx + KEY.offset) * KEY.stride + cz + KEY.offset;

export function crowdOf(people: Iterable<Pedestrian>): Crowd {
  const crowd = new Map<number, Passerby[]>();
  for (const { id, x, z, vx, vz, walking, phase, inVehicle, indoor } of people) {
    if (inVehicle || indoor) continue;
    const seen: Passerby = { id, x, z, vx, vz, walking, phase }, key = keyOf(cellOf(x), cellOf(z)), cell = crowd.get(key);
    if (cell) cell.push(seen);
    else crowd.set(key, [seen]);
  }
  return crowd;
}

function othersNear(crowd: Crowd, agent: Pedestrian): Passerby[] {
  const cx = cellOf(agent.x), cz = cellOf(agent.z), near: Passerby[] = [];
  for (let dx = -1; dx <= 1; dx++) {
    for (let dz = -1; dz <= 1; dz++) {
      for (const other of crowd.get(keyOf(cx + dx, cz + dz)) ?? []) if (other.id !== agent.id) near.push(other);
    }
  }
  return near;
}

function hasRoom(world: World, agent: Pedestrian, forwardX: number, forwardZ: number, shift: number): boolean {
  return CITIZEN_SPACE.looks.every((look) => !pushOutOfBlocks(world, agent.x + forwardX * look + forwardZ * shift,
    agent.z + forwardZ * look - forwardX * shift, CITIZEN_SPACE.bodyRadius, 0, CITIZEN_SPACE.bodyHeight));
}

export function stepAside(world: World, agent: Pedestrian, crowd: Crowd, heading: number, pace: number, dt: number): Sidestep {
  const turn = turnState(agent), now = turn.aside ?? 0, forwardX = M.sin(heading), forwardZ = M.cos(heading);
  let wanted = 0, otherwise = 0;
  for (const other of othersNear(crowd, agent)) {
    const dx = other.x - agent.x, dz = other.z - agent.z, ahead = dx * forwardX + dz * forwardZ;
    const vx = other.walking ? other.vx : 0, vz = other.walking ? other.vz : 0;
    const along = vx * forwardX + vz * forwardZ, across = vx * forwardZ - vz * forwardX, together = along > pace * CITIZEN_SPACE.together;
    const meet = together ? 0 : Math.max(0, ahead / (pace - along));
    if (ahead < -CITIZEN_SPACE.behind || (together ? ahead > CITIZEN_SPACE.gap : meet > CITIZEN_SPACE.seconds)) continue;
    const beside = dx * forwardZ - dz * forwardX + (Math.abs(across) > CITIZEN_SPACE.crossing ? across * meet : 0), line = now + beside;
    if (Math.abs(line) >= CITIZEN_SPACE.gap) continue;
    const side = Math.abs(beside) > CITIZEN_SPACE.inLine ? -Math.sign(beside) : together && agent.id < other.id ? 1 : -1;
    if (Math.abs(line + side * CITIZEN_SPACE.gap) <= Math.abs(wanted)) continue;
    wanted = line + side * CITIZEN_SPACE.gap;
    otherwise = line - side * CITIZEN_SPACE.gap;
  }
  if (wanted !== 0 && !hasRoom(world, agent, forwardX, forwardZ, wanted - now)) {
    wanted = hasRoom(world, agent, forwardX, forwardZ, otherwise - now) ? otherwise : 0;
  }
  const drift = clamp((wanted - now) * CITIZEN_SPACE.ease, -CITIZEN_SPACE.driftMs, CITIZEN_SPACE.driftMs), aside = now + drift * dt;
  turn.aside = wanted === 0 && Math.abs(aside) < 1e-3 ? 0 : aside;
  return turn.aside === 0 ? STRAIGHT : { x: forwardZ * aside, z: -forwardX * aside, lean: M.atan2(drift, pace) };
}

export function isSpotTaken(agent: Pedestrian, crowd: Crowd, x: number, z: number): boolean {
  return othersNear(crowd, agent).some((other) => !other.walking && (other.phase === 'at-lunch' || other.phase === 'at-leisure') &&
    M.hypot(other.x - x, other.z - z) < CITIZEN_SPACE.taken && M.hypot(other.x - agent.x, other.z - agent.z) < CITIZEN_SPACE.beside);
}
