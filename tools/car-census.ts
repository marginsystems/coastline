import { pathToFileURL } from 'node:url';
import { MALIBU } from '../sim/world/malibu.ts';
import type { Road } from '../sim/world/roads.ts';
import { CITIZEN_SIM, damageCitizenVehicle } from '../sim/world/citizen-sim.ts';
import { buildWorld, type World } from '../sim/world/world.ts';
import { buildCitizenActivity, type CitizenActivity } from '../src/world/open-world/citizen-activity.ts';
import { PARKED_CARS } from '../src/world/open-world/residence-cars.ts';

export const CENSUS = {
  sightMetres: 150,
  jumpMetres: 10,
  sampleSeconds: 1,
  stepSeconds: 0.1,
  warmSeconds: 4,
  watchSeconds: { stand: 20, drive: 20, wreck: 30 },
  wreckDamage: 300,
  driveSpeed: 18,
  minutes: { rush: 495, noon: 720, evening: 1035 },
  spots: [
    { name: 'main street', x: 0, z: 120 },
    { name: 'town middle', x: 0, z: -80 },
    { name: 'north grid', x: -200, z: -480 },
    { name: 'east grid', x: 200, z: -280 },
    { name: 'west grid', x: -400, z: 120 },
    { name: 'coast road', x: 0, z: 320 },
    { name: 'driftwood', x: 800, z: 400 },
    { name: 'sandpiper', x: 1100, z: 200 },
    { name: 'palm canyon', x: 800, z: -150 },
    { name: 'cliffside', x: 640, z: -460 },
    { name: 'carbon mesa', x: -700, z: 420 },
    { name: 'mesa link', x: -1060, z: 300 },
  ],
} as const;

const TIMES = ['rush', 'noon', 'evening'] as const;
const MODES = ['stand', 'drive', 'wreck'] as const;

export interface SeenCar {
  readonly x: number;
  readonly z: number;
  readonly speed: number;
  readonly state: string;
}

export type CarFrame = ReadonlyMap<number, SeenCar>;

export interface CarBreak {
  readonly kind: 'vanished' | 'jumped' | 'appeared';
  readonly citizenId: number;
  readonly metres: number;
  readonly moved: number;
  readonly before: string;
  readonly after: string;
}

export type CensusMode = keyof typeof CENSUS.watchSeconds;

export interface CensusRun {
  readonly spot: string;
  readonly time: string;
  readonly mode: CensusMode;
  readonly cars: number;
  readonly breaks: readonly CarBreak[];
}

interface Watcher {
  x: number;
  z: number;
}

export function compareFrames(before: CarFrame, after: CarFrame, from: Watcher, to: Watcher, seconds: number): CarBreak[] {
  const breaks: CarBreak[] = [];
  for (const [citizenId, car] of before) {
    const metres = Math.hypot(car.x - from.x, car.z - from.z);
    const next = after.get(citizenId);
    if (!next) {
      if (metres <= CENSUS.sightMetres) breaks.push({ kind: 'vanished', citizenId, metres, moved: 0, before: car.state, after: 'gone' });
      continue;
    }
    const moved = Math.hypot(next.x - car.x, next.z - car.z);
    const seen = Math.min(metres, Math.hypot(next.x - to.x, next.z - to.z));
    if (seen <= CENSUS.sightMetres && moved > Math.max(car.speed, next.speed) * seconds + CENSUS.jumpMetres) {
      breaks.push({ kind: 'jumped', citizenId, metres: seen, moved, before: car.state, after: next.state });
    }
  }
  for (const [citizenId, car] of after) {
    const metres = Math.hypot(car.x - to.x, car.z - to.z);
    if (metres <= CENSUS.sightMetres && !before.has(citizenId)) {
      breaks.push({ kind: 'appeared', citizenId, metres, moved: 0, before: 'none', after: car.state });
    }
  }
  return breaks;
}

export function createDriveways(world: World, activity: CitizenActivity) {
  let atX = Infinity, atZ = Infinity;
  let shown: number[] = [];
  return {
    step(x: number, z: number, dt: number): readonly number[] {
      if (activity.shouldRefreshDriveways(dt) || Math.hypot(x - atX, z - atZ) >= PARKED_CARS.refreshMetres) {
        atX = x;
        atZ = z;
        shown = world.houseLots.flatMap((lot, index) => lot.car && Math.hypot(lot.car.x - x, lot.car.z - z) < PARKED_CARS.reach
          && activity.isLotCarParked(index) ? [index] : []);
      }
      return shown;
    },
  };
}

function frameOf(world: World, activity: CitizenActivity, driveways: readonly number[], x: number, z: number): Map<number, SeenCar> {
  const frame = new Map<number, SeenCar>();
  for (const index of driveways) {
    const car = world.houseLots[index]?.car, id = activity.sim.registry.homePrimaryByLot.get(index);
    if (car && id !== undefined) frame.set(id, { x: car.x, z: car.z, speed: 0, state: 'driveway' });
  }
  for (const car of activity.carsNear(x, z)) {
    const agent = activity.sim.active.get(car.citizenId);
    frame.set(car.citizenId, {
      x: car.x, z: car.z, speed: car.parked ? 0 : Math.abs(agent?.speed ?? 0), state: car.parked ? 'parked' : agent?.phase ?? 'remote',
    });
  }
  return frame;
}

function nearestRoad(world: World, x: number, z: number): { readonly road: Road; readonly index: number } | null {
  let best: { readonly road: Road; readonly index: number } | null = null, distance = Infinity;
  for (const road of world.roads) {
    if (road.kind !== 'street' && road.kind !== 'highway') continue;
    road.samples.forEach((sample, index) => {
      const gap = Math.hypot(sample.x - x, sample.z - z);
      if (gap >= distance) return;
      distance = gap;
      best = { road, index };
    });
  }
  return best;
}

export function createDriver(world: World, x: number, z: number): { at: Watcher; step(dt: number): void } {
  const start = nearestRoad(world, x, z);
  const at = { x, z };
  if (!start) return { at, step: () => undefined };
  const { road } = start;
  let s = start.index * road.spacing, direction = s > road.length / 2 ? -1 : 1;
  return {
    at,
    step(dt) {
      s += direction * CENSUS.driveSpeed * dt;
      if (s <= 0 || s >= road.length) direction = -direction;
      s = Math.min(road.length, Math.max(0, s));
      const sample = road.samples[Math.min(road.samples.length - 1, Math.round(s / road.spacing))];
      if (sample) Object.assign(at, { x: sample.x, z: sample.z });
    },
  };
}

export function freshCity(activity: CitizenActivity): void {
  activity.setOnline(true);
  activity.setOnline(false);
  activity.resetTaken();
  activity.sim.memories.clear();
  activity.sim.promoteAccumulator = CITIZEN_SIM.promoteIntervalSeconds;
}

function wreckNearest(activity: CitizenActivity, at: Watcher, minute: number): void {
  let best: number | null = null, distance: number = CENSUS.sightMetres;
  for (const agent of activity.sim.active.values()) {
    const gap = Math.hypot(agent.x - at.x, agent.z - at.z);
    if (!agent.inVehicle || gap >= distance) continue;
    distance = gap;
    best = agent.id;
  }
  if (best !== null) damageCitizenVehicle(activity.sim, best, CENSUS.wreckDamage, minute);
}

export function watchCars(world: World, activity: CitizenActivity, spot: { readonly name: string; readonly x: number; readonly z: number },
  time: keyof typeof CENSUS.minutes, mode: CensusMode): CensusRun {
  freshCity(activity);
  const driveways = createDriveways(world, activity);
  const driver = createDriver(world, spot.x, spot.z);
  const { stepSeconds: dt } = CENSUS;
  const breaks: CarBreak[] = [];
  const from = { x: spot.x, z: spot.z };
  let previous: CarFrame | null = null, cars = 0, nextSample: number = CENSUS.warmSeconds;
  const steps = Math.round((CENSUS.warmSeconds + CENSUS.watchSeconds[mode]) / dt);
  for (let i = 1; i <= steps; i++) {
    const seconds = i * dt, minute = CENSUS.minutes[time] + seconds;
    const at = mode === 'drive' ? driver.at : spot;
    if (mode === 'drive') driver.step(dt);
    activity.step(minute, 100 + seconds, dt, at.x, at.z, [{ x: at.x, z: at.z, radius: 0.75, speed: 0, pedestrian: mode !== 'drive' }]);
    const shown = driveways.step(at.x, at.z, dt);
    if (seconds < nextSample - dt / 2) continue;
    nextSample += CENSUS.sampleSeconds;
    const frame = frameOf(world, activity, shown, at.x, at.z);
    if (previous) breaks.push(...compareFrames(previous, frame, from, at, CENSUS.sampleSeconds));
    else if (mode === 'wreck') wreckNearest(activity, at, minute);
    cars = Math.max(cars, activity.carsNear(at.x, at.z).length);
    previous = frame;
    Object.assign(from, { x: at.x, z: at.z });
  }
  return { spot: spot.name, time, mode, cars, breaks };
}

export function summarize(runs: readonly CensusRun[]): Record<CarBreak['kind'], number> {
  const total = { vanished: 0, jumped: 0, appeared: 0 };
  for (const run of runs) for (const { kind } of run.breaks) total[kind]++;
  return total;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const only = process.argv.slice(2);
  const world = buildWorld(MALIBU);
  const activity = buildCitizenActivity(world, async () => undefined);
  const runs: CensusRun[] = [];
  for (const spot of CENSUS.spots) {
    if (only.length > 0 && !only.includes(spot.name)) continue;
    for (const time of TIMES) for (const mode of time === 'noon' ? MODES.slice(0, 2) : MODES) {
      const run = watchCars(world, activity, spot, time, mode);
      runs.push(run);
      const reasons = new Map<string, number>();
      for (const { kind, before, after } of run.breaks) {
        const key = `${kind}: ${before} > ${after}`;
        reasons.set(key, (reasons.get(key) ?? 0) + 1);
      }
      console.log(`${run.spot}, ${time}, ${mode}: ${run.cars} drawn, ${run.breaks.length} breaks`, Object.fromEntries(reasons));
    }
  }
  const total = summarize(runs);
  console.log('Total', total);
  if (total.vanished + total.jumped > 0) process.exitCode = 1;
}
