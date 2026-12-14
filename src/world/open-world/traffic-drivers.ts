import type { TownCar } from '../../../sim/world/town.ts';
import type { CoastalPose } from './coastal-people.ts';
import type { CivilianStyle } from './civilian.ts';

export const TRAFFIC_DRIVER = {
  reach: 72,
  walkReach: 102,
  kerbSide: -1.62,
  stepBack: -0.4,
  walkSpeed: 1.42,
  pauseSeconds: 0.9,
  forgetSeconds: 45,
  seed: 0x2f1d,
} as const;

export type OfferDriver = (person: CoastalPose, seed: number, style: CivilianStyle, key: number) => void;

interface Evicted extends CoastalPose {
  age: number;
}

const wrecked = (car: TownCar): boolean => car.integrity !== undefined && car.integrity <= 0;

export const driverSeed = (index: number): number => TRAFFIC_DRIVER.seed + index * 7;

export function createTrafficDrivers(cars: readonly TownCar[]) {
  const seated = cars.map((): CoastalPose => ({ x: 0, y: 0, z: 0, yaw: 0, stride: 0, walking: false, waiting: false }));
  const evicted = new Map<number, Evicted>();
  const empty = cars.map((car) => car.taken === true || wrecked(car));

  return {
    step(dt: number) {
      cars.forEach((car, index) => {
        const vacant = car.taken === true || wrecked(car);
        if (vacant && !empty[index]) {
          const sine = Math.sin(car.yaw), cosine = Math.cos(car.yaw);
          const { kerbSide, stepBack } = TRAFFIC_DRIVER;
          evicted.set(index, {
            x: car.x + cosine * kerbSide + sine * stepBack, y: 0, z: car.z - sine * kerbSide + cosine * stepBack,
            yaw: car.yaw + Math.PI, stride: 0, walking: false, waiting: true, age: 0,
          });
        }
        if (!vacant) evicted.delete(index);
        empty[index] = vacant;
      });
      for (const [index, person] of evicted) {
        person.age += dt;
        if (person.age > TRAFFIC_DRIVER.forgetSeconds) {
          evicted.delete(index);
          continue;
        }
        person.walking = person.age > TRAFFIC_DRIVER.pauseSeconds;
        person.waiting = !person.walking;
        if (!person.walking) continue;
        const travel = TRAFFIC_DRIVER.walkSpeed * dt;
        person.x += Math.sin(person.yaw) * travel;
        person.z += Math.cos(person.yaw) * travel;
        person.stride += travel;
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
      for (const [index, person] of evicted) if (near(person, TRAFFIC_DRIVER.walkReach)) offer(person, driverSeed(index), 'street', index);
    },
  };
}
