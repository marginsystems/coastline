import { lerp, smoothstep } from '../../../sim/math.ts';
import { NPC_MOTION, routeReach, stepNaturalSteer } from '../../../sim/world/npc-motion.ts';
import { onAnyRoad, type Road, type RoadIndex } from '../../../sim/world/roads.ts';
import { STREET_CROSSING, stepPedestrianFall, TOWN, townFrame, type PedestrianBody, type TownCar } from '../../../sim/world/town.ts';
import type { CoastalPose } from './coastal-people.ts';
import type { CivilianStyle } from './civilian.ts';

export const TRAFFIC_DRIVER = {
  reach: 72,
  walkReach: 102,
  kerbSide: -1.62,
  stepBack: -0.4,
  walkSpeed: 1.42,
  turnRate: 2.6,
  pauseSeconds: 0.9,
  forgetSeconds: 45,
  pavement: 1.7,
  walkMetres: 18,
  arrival: 0.25,
  seed: 0x2f1d,
} as const;

export type OfferDriver = (person: CoastalPose, seed: number, style: CivilianStyle, key: number, body?: PedestrianBody) => void;

interface Evicted extends PedestrianBody {
  readonly car: TownCar;
  readonly route: readonly { readonly x: number; readonly z: number }[];
  speed: number;
  turnRate: number;
  next: number;
  age: number;
}

const wrecked = (car: TownCar): boolean => car.integrity !== undefined && car.integrity <= 0;

export const driverSeed = (index: number): number => TRAFFIC_DRIVER.seed + index * 7;

function lateralOf(car: TownCar, x: number, z: number): number {
  const frame = townFrame(car.road, car.s);
  return (x - frame.x) * frame.nx + (z - frame.z) * frame.nz;
}

function pavementRoute(car: TownCar, x: number, z: number, others: RoadIndex) {
  const side = Math.sign(lateralOf(car, x, z)) || 1;
  const route: { x: number; z: number }[] = [];
  for (let metres = 0; metres <= TRAFFIC_DRIVER.walkMetres; metres++) {
    const frame = townFrame(car.road, car.s - car.direction * metres);
    const lateral = side * (car.road.halfWidth + TRAFFIC_DRIVER.pavement);
    const point = { x: frame.x + frame.nx * lateral, z: frame.z + frame.nz * lateral };
    const clear = onAnyRoad(others, point.x, point.z) === null;
    if (!clear && route.length > 0) break;
    if (clear) route.push(point);
  }
  return route;
}

function settleHeight(person: Evicted): void {
  if (person.car.road.kind !== 'street') return;
  const edge = person.car.road.halfWidth;
  const rise = smoothstep(edge - TOWN.curbRampMetres / 2, edge + TOWN.curbRampMetres / 2, Math.abs(lateralOf(person.car, person.x, person.z)));
  person.y = lerp(STREET_CROSSING.roadY, STREET_CROSSING.walkY, rise);
}

function walk(person: Evicted, dt: number): void {
  if (stepPedestrianFall(person, dt)) return;
  person.waiting = true;
  if (person.age <= TRAFFIC_DRIVER.pauseSeconds) {
    person.speed = Math.max(0, person.speed - NPC_MOTION.decel * dt);
    return;
  }
  const goal = person.route[person.next];
  if (!goal) {
    person.speed = Math.max(0, person.speed - NPC_MOTION.decel * dt);
    person.walking = false;
    person.waiting = true;
    return;
  }
  const last = person.next === person.route.length - 1;
  const reach = routeReach(person.route, person.next);
  const res = stepNaturalSteer(person, {
    targetX: goal.x,
    targetZ: goal.z,
    cruiseSpeed: TRAFFIC_DRIVER.walkSpeed,
    stopping: last,
    maxTurnRate: TRAFFIC_DRIVER.turnRate,
    reach,
  }, dt);
  if (res.arrived || res.distance < Math.min(TRAFFIC_DRIVER.arrival, reach)) person.next++;
  settleHeight(person);
}

export function createTrafficDrivers(cars: readonly TownCar[], roads: RoadIndex) {
  const seated = cars.map((): CoastalPose => ({ x: 0, y: 0, z: 0, yaw: 0, stride: 0, walking: false, waiting: false }));
  const evicted = new Map<number, Evicted>();
  const empty = cars.map((car) => car.taken === true || wrecked(car));
  const roadIndexWithout = new WeakMap<Road, RoadIndex>();
  const othersFor = (road: Road): RoadIndex => {
    const cached = roadIndexWithout.get(road);
    if (cached) return cached;
    const next: RoadIndex = { roads: roads.roads.map((cand) => (cand === road ? { ...cand, samples: [] } : cand)), cells: roads.cells };
    roadIndexWithout.set(road, next);
    return next;
  };

  return {
    onFoot: (): IterableIterator<PedestrianBody> => evicted.values(),
    step(dt: number) {
      cars.forEach((car, index) => {
        const vacant = car.taken === true || wrecked(car);
        if (vacant && !empty[index]) {
          const sine = Math.sin(car.yaw), cosine = Math.cos(car.yaw);
          const { kerbSide, stepBack } = TRAFFIC_DRIVER;
          const x = car.x + cosine * kerbSide + sine * stepBack, z = car.z - sine * kerbSide + cosine * stepBack;
          evicted.set(index, {
            x, y: 0, z, yaw: car.yaw + Math.PI, stride: 0, walking: false, waiting: true, age: 0,
            speed: 0, turnRate: 0,
            down: 0, grace: 0, vx: 0, vz: 0, car, route: pavementRoute(car, x, z, othersFor(car.road)), next: 0,
          });
        }
        if (!vacant) evicted.delete(index);
        empty[index] = vacant;
      });
      for (const person of evicted.values()) {
        person.age += dt;
        walk(person, dt);
      }
    },
    draw(x: number, z: number, offer: OfferDriver) {
      const near = (at: { readonly x: number; readonly z: number }, reach: number): boolean => (at.x - x) ** 2 + (at.z - z) ** 2 < reach ** 2;
      cars.forEach((car, index) => {
        const pose = seated[index];
        if (!pose || empty[index] || !near(car, TRAFFIC_DRIVER.reach)) return;
        pose.x = car.x;
        pose.z = car.z;
        pose.yaw = car.yaw;
        offer(pose, driverSeed(index), 'driver', index);
      });
      for (const [index, person] of evicted) {
        if (near(person, TRAFFIC_DRIVER.walkReach)) offer(person, driverSeed(index), 'street', index, person);
        else if (person.age > TRAFFIC_DRIVER.forgetSeconds) evicted.delete(index);
      }
    },
  };
}
