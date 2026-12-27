import { M } from '../dmath.ts';
import { damp } from '../math.ts';
import type { CitizenGesture } from './citizen-interaction.ts';
import type { MaterializedCitizen } from './citizen-state.ts';
import { CITIZEN_TURN, steerToward } from './citizen-turn.ts';
import { INDOOR, roomClear, roomSpace, roomWalkable, type RoomPoint, type RoomSpace } from './indoor-spaces.ts';
import type { InteriorPropKind } from './interior-props.ts';
import type { World } from './world.ts';

const ROUTINE = {
  speeds: [1.1, 1.23, 1.36],
  arrival: 0.075,
  wait: 3.2,
  yield: 0.65,
  approach: 0.64,
  sweep: [0, 1, -1, 2, -2],
  side: [0.82, -0.82, 1.38, -1.38, 1.88, -1.88, 0],
  depth: [0.55, -0.83, 1.17, -1.3, 0, 0.63, -1.62],
} as const;

const ERRANDS: Partial<Record<InteriorPropKind, string>> = {
  'plant-pot': 'Tending plants', vase: 'Arranging flowers', lamp: 'Adjusting the lamp', monitor: 'Checking orders',
  'office-chair': 'Reviewing paperwork', crate: 'Checking inventory', 'bottle-crate': 'Restocking drinks',
  box: 'Sorting a delivery', toolbox: 'Checking tools', 'trash-bin': 'Tidying up', barstool: 'Setting up the counter',
};

interface Station extends RoomPoint {
  readonly yaw: number;
  readonly task: string;
  readonly gesture: CitizenGesture;
}

export interface IndoorRoutine {
  readonly phase: 'at-home' | 'at-work';
  readonly room: RoomSpace;
  readonly base: RoomPoint;
  station?: Station;
  viaBase: boolean;
  pause: number;
  blocked: number;
  visit: number;
}

type Person = MaterializedCitizen;
type Occupants = ReadonlyMap<number, Person>;

function sameRoom(a: Person, b: Person): boolean {
  if (a.id === b.id || a.phase !== b.phase) return false;
  if (a.phase === 'at-home') return a.profile.homeLotIndex === b.profile.homeLotIndex;
  return a.profile.workBlockIndex === b.profile.workBlockIndex && a.profile.workFloorY === b.profile.workFloorY;
}

function crowded(person: Person, people: Occupants, x: number, z: number) {
  for (const other of people.values()) {
    if (!sameRoom(person, other)) continue;
    const d2 = (other.x - x) ** 2 + (other.z - z) ** 2;
    if (d2 >= INDOOR.shoulderRoom ** 2) continue;
    if (d2 <= (other.x - person.x) ** 2 + (other.z - person.z) ** 2) return true;
  }
  return false;
}

function startRoutine(world: World, person: Person, people: Occupants, phase: IndoorRoutine['phase']): IndoorRoutine {
  const room = roomSpace(world, person.profile, phase === 'at-home');
  if (!roomClear(world, room, person.x, person.z) || crowded(person, people, person.x, person.z)) {
    for (let i = 0; i < 24; i++) {
      const yaw = (i + person.id) * M.PI / 4, distance = 0.76 + Math.floor(i / 8) * 0.5;
      const x = person.x + M.sin(yaw) * distance, z = person.z + M.cos(yaw) * distance;
      if (!roomClear(world, room, x, z) || crowded(person, people, x, z)) continue;
      person.x = x;
      person.z = z;
      break;
    }
  }
  return {
    phase, room, base: { x: person.x, z: person.z }, viaBase: false, pause: (person.profile.seed % 31) * 0.08, blocked: 0,
    visit: person.profile.seed % 13,
  };
}

function nextStation(world: World, person: Person, people: Occupants, routine: IndoorRoutine): Station {
  const { room, visit, base, phase } = routine;
  const { profile } = person, medical = profile.workRole !== 'street' && phase === 'at-work';
  const home = phase === 'at-home';
  const accept = (goal: Station) => !crowded(person, people, goal.x, goal.z) && roomWalkable(world, room, base, goal);
  if (visit % 3 !== 1) {
    const fixtures = room.fixtures.length, count = fixtures + room.props.length;
    for (let i = 0; i < count; i++) {
      const k = (i + visit + person.id) % count;
      const index = room.props[k - fixtures];
      const prop = index === undefined ? undefined : world.interiorProps.defs[index];
      const item = index === undefined ? room.fixtures[k] : world.interiorProps.states[index];
      const task = prop ? ERRANDS[prop.kind] : room.fixtures[k]?.task;
      if (!item || !task || ('broken' in item && (item.broken || item.exploded))) continue;
      const reach = (prop?.radius ?? room.fixtures[k]?.radius ?? 0.4) + ROUTINE.approach;
      const angle = M.atan2(item.x - base.x, item.z - base.z);
      for (const side of ROUTINE.sweep) {
        const yaw = angle + side * M.PI / 4;
        const goal: Station = { x: item.x - M.sin(yaw) * reach, z: item.z - M.cos(yaw) * reach, yaw, task, gesture: 'interact' };
        if (accept(goal)) return goal;
      }
    }
  }
  const yaw = room.lot?.yaw ?? profile.workYaw;
  const coffee = !medical && visit % 3 === 1;
  const task = medical ? profile.workRole === 'doctor' ? 'Making rounds' : 'Checking the ward'
    : coffee ? 'Taking a coffee break' : home ? 'Looking out front' : profile.workFloorY > 1 ? 'Checking the office' : 'Walking the floor';
  const gesture = coffee ? 'coffee' : medical ? 'interact' : 'guard';
  for (let i = 0; i < ROUTINE.side.length; i++) {
    const k = (visit + i) % ROUTINE.side.length;
    const side = ROUTINE.side[k] ?? 0, depth = ROUTINE.depth[k] ?? 0;
    const x = base.x + M.cos(yaw) * side + M.sin(yaw) * depth, z = base.z - M.sin(yaw) * side + M.cos(yaw) * depth;
    const goal: Station = { x, z, yaw: yaw + side * 0.34, task, gesture };
    if (accept(goal)) return goal;
  }
  return { ...base, yaw, task, gesture };
}

export function stopIndoors(person: Person) {
  person.walking = false;
  person.speed = person.vx = person.vz = 0;
}

export function walkIndoors(world: World, people: Occupants, person: Person, target: RoomPoint, dt: number, speed: number): boolean {
  const dx = target.x - person.x, dz = target.z - person.z;
  const distance = M.hypot(dx, dz);
  if (distance <= ROUTINE.arrival || !person.routine || dt <= 0) {
    stopIndoors(person);
    return false;
  }
  const yaw = M.atan2(dx, dz);
  steerToward(person, yaw, CITIZEN_TURN.walkRate, dt);
  const aligned = Math.max(0, M.cos(person.yaw - yaw));
  const pace = damp(person.speed, Math.min(speed, distance * 4.2) * aligned, 10, dt);
  const travel = Math.min(distance, pace * dt);
  const x = person.x + dx * travel / distance, z = person.z + dz * travel / distance;
  if (crowded(person, people, x, z) || !roomClear(world, person.routine.room, x, z)) {
    stopIndoors(person);
    return false;
  }
  person.vx = (x - person.x) / dt;
  person.vz = (z - person.z) / dt;
  person.speed = travel / dt;
  person.walking = person.speed > 0.09;
  person.x = x;
  person.z = z;
  person.stride += travel;
  return true;
}

function beginActivity(person: Person, people: Occupants, routine: IndoorRoutine, station: Station) {
  const { gesture } = station;
  routine.pause = ROUTINE.wait + ((routine.visit + person.id) % 5) * 0.55;
  person.action = { kind: gesture, elapsed: 0, duration: gesture === 'interact' ? 1.8 : gesture === 'coffee' ? 2.9 : routine.pause };
  person.activityLabel = station.task;
  if (gesture !== 'guard' || person.phase !== 'at-home') return;
  for (const other of people.values()) {
    if (!sameRoom(person, other) || M.hypot(person.x - other.x, person.z - other.z) > 4.5) continue;
    person.action = { kind: 'talk', elapsed: 0, duration: routine.pause };
    person.activityLabel = 'Talking with ' + other.profile.name.split(' ')[0];
    break;
  }
}

function faceTask(person: Person, people: Occupants, routine: IndoorRoutine, dt: number) {
  let yaw = routine.station?.yaw ?? person.yaw;
  if (person.action?.kind === 'talk') {
    for (const other of people.values()) {
      if (!sameRoom(person, other)) continue;
      yaw = M.atan2(other.x - person.x, other.z - person.z);
      break;
    }
  }
  steerToward(person, yaw, CITIZEN_TURN.walkRate, dt);
}

export function stepIndoorLife(world: World, people: Occupants, person: Person, dt: number) {
  if (person.phase !== 'at-home' && person.phase !== 'at-work') return;
  if (!person.routine || person.phase !== person.routine.phase) person.routine = startRoutine(world, person, people, person.phase);
  const routine = person.routine;
  if (routine.pause > 0) {
    stopIndoors(person);
    routine.pause = Math.max(0, routine.pause - dt);
    if (person.action) {
      person.action.elapsed += dt;
      if (person.action.elapsed >= person.action.duration) person.action = undefined;
    }
    faceTask(person, people, routine, dt);
    if (routine.pause === 0) routine.station = undefined;
    return;
  }

  if (!routine.station) {
    routine.station = nextStation(world, person, people, routine);
    routine.visit++;
    routine.viaBase = !roomWalkable(world, routine.room, person, routine.station);
    routine.blocked = 0;
    person.action = undefined;
    person.activityLabel = person.phase === 'at-home' ? 'Busy at home' : person.profile.workRole === 'street' ? 'On shift' : 'Making rounds';
  }
  const target = routine.viaBase ? routine.base : routine.station;
  if (M.hypot(target.x - person.x, target.z - person.z) <= ROUTINE.arrival) {
    stopIndoors(person);
    if (routine.viaBase) routine.viaBase = false;
    else beginActivity(person, people, routine, routine.station);
    return;
  }
  const speed = ROUTINE.speeds[person.id % ROUTINE.speeds.length] ?? 1.2;
  if (walkIndoors(world, people, person, target, dt, speed)) routine.blocked = 0;
  else if ((routine.blocked += dt) > ROUTINE.yield) {
    routine.pause = 0.4;
    routine.station = undefined;
  }
}
