import { availableParallelism } from 'node:os';
import { isMainThread, parentPort, Worker } from 'node:worker_threads';
import { createCoastlineSim } from '../sim/game.ts';
import type { InputFrame } from '../sim/input.ts';
import { wrapAngle } from '../sim/math.ts';
import { createCitizenSimFromRegistry, stepCitizens, type CitizenSim } from '../sim/world/citizen-sim.ts';
import { buildCitizenWorld, isHomeLotCarParked, type CitizenRegistry } from '../sim/world/citizens.ts';
import { stepDoors } from '../sim/world/doors.ts';
import { MALIBU } from '../sim/world/malibu.ts';
import { onAnyRoad } from '../sim/world/roads.ts';
import { townCrossings, type Crossing } from '../sim/world/town.ts';
import { stationaryUsers } from '../sim/world/traffic-occupancy.ts';
import { VEHICLES } from '../sim/world/vehicle-contact.ts';
import { decomposeWorldTime, formatWorldClock, WORLD_CLOCK } from '../sim/world/world-clock.ts';
import { buildWorld, pushOutOfBlocks, shoreAt, type World } from '../sim/world/world.ts';

export const WATCH = {
  dt: 1 / 30,
  settleSeconds: 1.5,
  watchMetres: 90,
  nearMetres: 40,
  bodyRadius: 0.12,
  bodyHeight: 1.8,
  wadeMetres: 0.3,
  jumpMetres: 0.35,
  touchMetres: 0.4,
  carInset: 0.15,
  laneMetres: 1.2,
  standMetres: 0.1,
  standSeconds: 2,
  marchSeconds: 1,
  marchMetres: 0.2,
  flipRadians: 0.3,
  flipSeconds: 2,
  flips: 3,
  doorMetres: 3,
  gapSeconds: 0.25,
  worst: 5,
  localsEverywhere: 4000,
} as const;

export const FAULTS = ['wall', 'water', 'marching', 'flipping', 'jump', 'overlap', 'car', 'lane', 'appear', 'vanish'] as const;
export type FaultKind = typeof FAULTS[number];
export type Whereabouts = 'outside' | 'indoors' | 'driving' | 'down';

export interface Spot { readonly name: string; readonly x: number; readonly z: number }
export interface Outing { readonly day: number; readonly from: number; readonly minutes: number }
export interface Person {
  readonly id: number;
  readonly x: number;
  readonly z: number;
  readonly yaw: number;
  readonly walking: boolean;
  readonly where: Whereabouts;
  readonly doing: string;
}
export interface ParkedCar { readonly x: number; readonly z: number; readonly yaw: number }

export interface Fault {
  readonly kind: FaultKind;
  readonly spot: string;
  readonly id: number;
  readonly doing: string;
  readonly minute: number;
  readonly x: number;
  readonly z: number;
  size: number;
  seconds: number;
  near: boolean;
}

interface Track {
  person: Person;
  stoodSince: number;
  readonly marks: { x: number; z: number; at: number; walking: boolean }[];
  swing: number;
  readonly flips: number[];
  readonly open: Map<FaultKind, { fault: Fault; last: number }>;
}

export const SPOTS: readonly Spot[] = [
  { name: 'downtown', x: -140, z: -40 }, { name: 'west shops', x: -110, z: 320 }, { name: 'east shops', x: 110, z: 320 },
  { name: 'grocery', x: 60, z: 75 }, { name: 'park', x: -300, z: 210 }, { name: 'city lot', x: -300, z: -180 },
  { name: 'offices', x: -80, z: -470 }, { name: 'east blocks', x: 300, z: -110 }, { name: 'harbor', x: 820, z: 90 },
  { name: 'houses', x: 880, z: -280 }, { name: 'beach houses', x: -720, z: 400 }, { name: 'pier', x: 690, z: 540 },
  { name: 'beach', x: -120, z: 600 },
];

export const OUTINGS: readonly Outing[] = [
  { day: 1, from: 7 * 60 + 30, minutes: 9 }, { day: 1, from: 12 * 60 + 5, minutes: 14 }, { day: 1, from: 17 * 60 + 10, minutes: 11 },
  { day: 5, from: 11 * 60 + 30, minutes: 11 }, { day: 5, from: 14 * 60 + 55, minutes: 14 },
];

export const LOCALS: { readonly spot: Spot; readonly minutes: number } = { spot: { name: 'locals', x: -200, z: 180 }, minutes: 3 };

export function createWatcher(world: World, spot: Spot, reach: number = WATCH.watchMetres) {
  const faults: Fault[] = [];
  const tracks = new Map<number, Track>();
  let elapsed = 0;

  const away = (x: number, z: number): number => Math.hypot(x - spot.x, z - spot.z);
  const byDoor = (x: number, z: number): boolean => world.doors.defs.some((door) => Math.abs(door.x - x) < WATCH.doorMetres && Math.abs(door.z - z) < WATCH.doorMetres);

  const report = (track: Track, kind: FaultKind, person: Person, minute: number, size: number, dt: number): void => {
    const known = track.open.get(kind), near = away(person.x, person.z) <= WATCH.nearMetres;
    if (known && elapsed - known.last <= WATCH.gapSeconds) {
      known.last = elapsed;
      known.fault.seconds += dt;
      known.fault.size = Math.max(known.fault.size, size);
      known.fault.near ||= near;
      return;
    }
    const fault: Fault = { kind, spot: spot.name, id: person.id, doing: person.doing, minute, x: person.x, z: person.z, size, seconds: dt, near };
    faults.push(fault);
    track.open.set(kind, { fault, last: elapsed });
  };

  const comeAndGo = (track: Track | undefined, person: Person): 'appear' | 'vanish' | null => {
    const before = track?.person;
    if (!before) return person.where === 'outside' ? 'appear' : null;
    if (before.where === person.where) return null;
    const outside = person.where === 'outside' ? person : before.where === 'outside' ? before : null;
    const hidden = outside === person ? before : person;
    if (!outside) return null;
    const usual = hidden.where === 'down' ? outside === before
      : hidden.where === 'indoors' ? byDoor(outside.x, outside.z)
      : Math.hypot(outside.x - hidden.x, outside.z - hidden.z) <= WATCH.doorMetres;
    return usual ? null : outside === person ? 'appear' : 'vanish';
  };

  const inside = (person: Person, car: ParkedCar): number => {
    const dx = person.x - car.x, dz = person.z - car.z, s = Math.sin(car.yaw), c = Math.cos(car.yaw);
    const across = VEHICLES.sedan.halfWidth - WATCH.carInset - Math.abs(dx * c - dz * s);
    return Math.min(across, VEHICLES.sedan.halfLength - WATCH.carInset - Math.abs(dx * s + dz * c));
  };

  const turning = (track: Track, change: number): boolean => {
    if (track.swing * change < 0) {
      if (Math.abs(track.swing) >= WATCH.flipRadians) track.flips.push(elapsed);
      track.swing = 0;
    }
    track.swing += change;
    while (track.flips[0] !== undefined && elapsed - track.flips[0] > WATCH.flipSeconds) track.flips.shift();
    return track.flips.length >= WATCH.flips;
  };

  const marching = (track: Track, person: Person): boolean => {
    track.marks.push({ x: person.x, z: person.z, at: elapsed, walking: person.walking });
    while (track.marks[1] && elapsed - track.marks[1].at >= WATCH.marchSeconds) track.marks.shift();
    const from = track.marks[0];
    return from !== undefined && elapsed - from.at >= WATCH.marchSeconds && track.marks.every((mark) => mark.walking) &&
      Math.hypot(person.x - from.x, person.z - from.z) < WATCH.marchMetres;
  };

  return {
    faults,
    look(people: Iterable<Person>, cars: readonly ParkedCar[], minute: number, dt: number): void {
      elapsed += dt;
      const settled = elapsed > WATCH.settleSeconds, seen = new Set<number>(), outside: { person: Person; track: Track }[] = [];
      for (const person of people) {
        seen.add(person.id);
        const known = tracks.get(person.id), move = comeAndGo(known, person);
        const track: Track = known ?? { person, stoodSince: elapsed, marks: [], swing: 0, flips: [], open: new Map() };
        tracks.set(person.id, track);
        const before = track.person;
        track.person = person;
        if (move && settled) {
          const place = move === 'vanish' ? before : person;
          if (away(place.x, place.z) <= WATCH.nearMetres) report(track, move, { ...person, x: place.x, z: place.z }, minute, WATCH.nearMetres - away(place.x, place.z), 0);
        }
        if (person.where !== 'outside' || away(person.x, person.z) > reach) {
          track.marks.length = track.flips.length = 0;
          track.stoodSince = elapsed;
          continue;
        }
        outside.push({ person, track });
        const depth = pushOutOfBlocks(world, person.x, person.z, WATCH.bodyRadius, 0, WATCH.bodyHeight)?.depth ?? 0;
        if (depth > 0) report(track, 'wall', person, minute, depth, dt);
        const wet = person.z - shoreAt(world.map, person.x);
        if (wet > WATCH.wadeMetres && !onAnyRoad(world.index, person.x, person.z)) report(track, 'water', person, minute, wet, dt);
        for (const car of cars) {
          const deep = inside(person, car);
          if (deep > 0) report(track, 'car', person, minute, deep, dt);
        }
        if (before.where !== 'outside' || !known) {
          track.marks.length = 0;
          track.stoodSince = elapsed;
          continue;
        }
        const moved = Math.hypot(person.x - before.x, person.z - before.z);
        if (moved > WATCH.jumpMetres) report(track, 'jump', { ...person, x: before.x, z: before.z }, minute, moved, 0);
        if (moved > WATCH.standMetres * dt) track.stoodSince = elapsed;
        const stood = elapsed - track.stoodSince;
        if (stood > WATCH.standSeconds && onAnyRoad(world.index, person.x, person.z, -WATCH.laneMetres)) report(track, 'lane', person, minute, stood, dt);
        if (marching(track, person)) report(track, 'marching', person, minute, 1, dt);
        if (turning(track, wrapAngle(person.yaw - before.yaw))) report(track, 'flipping', person, minute, track.flips.length, dt);
      }
      outside.sort((a, b) => a.person.x - b.person.x);
      for (const [i, a] of outside.entries()) {
        for (let j = i + 1; j < outside.length; j++) {
          const b = outside[j];
          if (!b || b.person.x - a.person.x > WATCH.touchMetres) break;
          const gap = Math.hypot(b.person.x - a.person.x, b.person.z - a.person.z);
          if (gap < WATCH.touchMetres) for (const { track, person } of [a, b]) report(track, 'overlap', person, minute, WATCH.touchMetres - gap, dt);
        }
      }
      for (const [id, track] of tracks) {
        if (seen.has(id)) continue;
        const last = track.person, distance = away(last.x, last.z);
        if (settled && last.where === 'outside' && distance <= WATCH.nearMetres) report(track, 'vanish', last, minute, WATCH.nearMetres - distance, 0);
        tracks.delete(id);
      }
    },
  };
}

export function* townspeople(sim: CitizenSim): Iterable<Person> {
  for (const agent of sim.active.values()) {
    if (agent.phase === 'sleeping') continue;
    const where = agent.inVehicle ? 'driving' : agent.indoor ? 'indoors' : 'outside';
    yield { id: agent.id, x: agent.x, z: agent.z, yaw: agent.yaw, walking: agent.walking, where, doing: agent.phase };
  }
}

export interface Town { readonly world: World; readonly registry: CitizenRegistry; readonly crossings: readonly Crossing[] }

function parkedCars(sim: CitizenSim, world: World, homes: readonly number[], minute: number): ParkedCar[] {
  const cars = stationaryUsers(sim.parked, sim.activeVehicleIds).map(({ x, z, yaw = 0 }) => ({ x, z, yaw }));
  for (const index of homes) {
    const car = world.houseLots[index]?.car;
    if (car && isHomeLotCarParked(sim.registry, index, minute, sim.activeVehicleIds, sim.memories)) cars.push(car);
  }
  return cars;
}

export function watchTown({ world, registry, crossings }: Town, spot: Spot, outing: Outing): Fault[] {
  const sim = createCitizenSimFromRegistry(registry, crossings), watcher = createWatcher(world, spot);
  const start = outing.day * WORLD_CLOCK.minutesPerDay + outing.from, steps = Math.round(outing.minutes * WORLD_CLOCK.minutesPerHour / WORLD_CLOCK.defaultScale / WATCH.dt);
  const homes = world.houseLots.flatMap(({ car }, i) => car && Math.hypot(car.x - spot.x, car.z - spot.z) < WATCH.watchMetres ? [i] : []);
  for (let i = 0; i < steps; i++) {
    const minute = start + i * WATCH.dt * WORLD_CLOCK.defaultScale / WORLD_CLOCK.minutesPerHour;
    stepCitizens(sim, world, minute, i * WATCH.dt, WATCH.dt, [spot]);
    stepDoors(world.doors, WATCH.dt);
    watcher.look(townspeople(sim), parkedCars(sim, world, homes, minute), minute, WATCH.dt);
  }
  return watcher.faults;
}

export function watchLocals(world: World, spot: Spot, minutes: number): Fault[] {
  const sim = createCoastlineSim({ startInCar: false, malibu: world }), you = sim.primaryHuman().player, frames = new Map<number, InputFrame>();
  const watcher = createWatcher(world, spot, WATCH.localsEverywhere), looks = Math.round(WATCH.dt / sim.dt);
  Object.assign(you, { x: spot.x, z: spot.z, y: sim.world.groundAt(spot.x, spot.z) });
  for (let i = 1; i <= minutes * 60 / sim.dt; i++) {
    sim.step(frames);
    if (i % looks > 0) continue;
    const people = sim.bots.map(({ id, player: p, peacefulPause }): Person => ({
      id, x: p.x, z: p.z, yaw: p.yaw, walking: p.wishing, where: p.alive ? 'outside' : 'down', doing: peacefulPause > 0 ? 'local, resting' : 'local, strolling',
    }));
    watcher.look(people, [], i * sim.dt * WORLD_CLOCK.defaultScale / WORLD_CLOCK.minutesPerHour, WATCH.dt);
  }
  return watcher.faults;
}

export function summary(faults: readonly Fault[]): string[] {
  const lines = ['fault      times  people  seconds  within 40 m'];
  for (const kind of FAULTS) {
    const found = faults.filter((fault) => fault.kind === kind);
    const seconds = found.reduce((sum, fault) => sum + fault.seconds, 0);
    lines.push([kind.padEnd(9), String(found.length).padStart(6), String(new Set(found.map((fault) => fault.id)).size).padStart(7),
      seconds.toFixed(1).padStart(8), String(found.filter((fault) => fault.near).length).padStart(12)].join(' '));
  }
  return lines;
}

export function worstCases(faults: readonly Fault[], most: number = WATCH.worst): string[] {
  return FAULTS.flatMap((kind) => {
    const weight = (fault: Fault): number => (fault.seconds > 0 ? fault.seconds : fault.size) * (fault.near ? 2 : 1);
    const found = faults.filter((fault) => fault.kind === kind).sort((a, b) => weight(b) - weight(a)).slice(0, most);
    return found.map((fault) => `${kind.padEnd(9)} ${formatWorldClock(decomposeWorldTime(fault.minute))} person ${String(fault.id).padStart(4)} ${fault.doing.padEnd(21)}` +
      ` at ${fault.x.toFixed(1)}, ${fault.z.toFixed(1)} (${fault.spot}) ${fault.seconds > 0 ? `${fault.seconds.toFixed(1)} s` : ''} size ${fault.size.toFixed(2)}${fault.near ? ' near' : ''}`);
  });
}

interface Job { readonly spot: Spot; readonly outing: Outing | null; readonly minutes: number }

function buildTown(): Town {
  const world = buildWorld(MALIBU);
  return { world, registry: buildCitizenWorld(world), crossings: townCrossings(world) };
}

function serveJobs(port: NonNullable<typeof parentPort>): void {
  const town = buildTown();
  port.on('message', (job: Job | null) => {
    if (!job) port.close();
    else port.postMessage(job.outing ? watchTown(town, job.spot, job.outing) : watchLocals(town.world, job.spot, job.minutes));
  });
  port.postMessage([]);
}

async function watchAll(jobs: readonly Job[]): Promise<Fault[]> {
  const queue = [...jobs].sort((a, b) => Number(a.outing !== null) - Number(b.outing !== null) || b.minutes - a.minutes), faults: Fault[] = [];
  await Promise.all(Array.from({ length: Math.min(availableParallelism(), queue.length) }, () => new Promise<void>((done, fail) => {
    const worker = new Worker(new URL(import.meta.url));
    worker.on('message', (found: Fault[]) => {
      faults.push(...found);
      worker.postMessage(queue.shift() ?? null);
    });
    worker.on('error', fail);
    worker.on('exit', () => done());
  })));
  return faults;
}

if (!isMainThread && parentPort) serveJobs(parentPort);
else if (import.meta.main) {
  const wanted = process.argv.slice(2), named = <T extends { readonly spot: Spot }>(jobs: readonly T[]): T[] => jobs.filter(({ spot }) => wanted.length === 0 || wanted.includes(spot.name));
  const town = named(SPOTS.flatMap((spot) => OUTINGS.map((outing) => ({ spot, outing, minutes: outing.minutes })))), locals = named([{ ...LOCALS, outing: null }]);
  const started = performance.now(), faults = await watchAll([...town, ...locals]), local = (fault: Fault): boolean => fault.spot === LOCALS.spot.name;
  for (const [title, found] of [['Townspeople', faults.filter((fault) => !local(fault))], ['Armed locals', faults.filter(local)]] as const) {
    for (const line of [title, ...summary(found), '', ...worstCases(found), '']) console.log(line);
  }
  const minutes = [...town, ...locals].reduce((sum, job) => sum + job.minutes, 0);
  console.log(`${minutes} minutes in ${town.length + locals.length} runs, watched in ${((performance.now() - started) / 1000).toFixed(0)} s`);
}
