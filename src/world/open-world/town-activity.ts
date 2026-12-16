import { overlapsVehicleHeight } from '../../../sim/vehicle-surfaces.ts';
import { strikeWorldPoint } from '../../../sim/chassis.ts';
import * as THREE from 'three';
import type { CarState } from '../../../sim/car.ts';
import { IMPACT_RULES } from '../../../sim/vehicle-impacts.ts';
import { damp, smoothstep } from '../../../sim/math.ts';
import { bumpPedestrian, createPedestrian, createTownTraffic, signalAt, stepPedestrian, stepTownTraffic, TOWN, type Crossing, type TownCar } from '../../../sim/world/town.ts';
import { rayHitsVehicleOBB } from '../../../sim/combat.ts';
import type { Vec3 } from '../../../sim/vec.ts';
import { VEHICLES } from '../../../sim/world/vehicle-contact.ts';
import type { World } from '../../../sim/world/world.ts';
import { createPedestrianImpact } from './pedestrian-impact.ts';
import { gardenWalkers, stepGardenWalker } from './garden-walkers.ts';
import { GAIT } from './town-gait.ts';
import { buildPedestrianView } from './pedestrian-view.ts';
import { createTrafficDrivers } from './traffic-drivers.ts';
import type { OfferExhaust } from '../../fx/near-exhaust.ts';
import type { CoastalVisitor } from './coastal-people.ts';
import { loadFleetView, type FleetCar, type FleetView } from './fleet-view.ts';
import { whenBootSettled } from '../../boot-gate.ts';

const LIFE = {
  pedestrianReach: 102,
  pedestrianLowReach: 64,
  bodyModel: 'models/traffic/sedan.glb',
  vehicleReach: 240,
  getUpSeconds: 0.52,
  fallInSeconds: 0.34,
} as const;

const fallShare = (down: number): number => smoothstep(0, LIFE.fallInSeconds, TOWN.fallSeconds - down) * smoothstep(0, LIFE.getUpSeconds, down);

export interface FootHitCandidate {
  readonly height: number;
  readonly id: number;
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export interface TrafficFootHit {
  readonly actorId: number;
  readonly carX: number;
  readonly carZ: number;
  readonly carVx: number;
  readonly carVz: number;
  readonly speed: number;
}

export interface TownActivity {
  readonly cars: TownCar[];
  readonly pedestrians: readonly { x: number; z: number }[];
  readonly claimed: FleetCar[];
  readonly group: THREE.Group;
  readonly trafficCars: readonly { readonly x: number; readonly y: number; readonly z: number; readonly yaw: number; readonly speed: number; readonly wrecked: boolean }[];
  setStrolling(enabled: boolean): void;
  setDaylight(day: number): void;
  step(seconds: number, dt: number, player: Pick<CarState, 'x' | 'z'>): void;
  draw(x: number, z: number, detail: number, seconds: number, camera: THREE.Camera, exhaust?: OfferExhaust, visitors?: (offer: CoastalVisitor) => void): void;
  bump(car: CarState, fromX: number, fromZ: number, bottom: number): { pedestrian: boolean };
  checkFootHits(actors: readonly FootHitCandidate[]): TrafficFootHit[];
  shootTraffic(origin: Vec3, dir: Vec3, maxDist: number, damage: number, pedestrianLimit?: number): { readonly index: number; readonly x: number; readonly y: number; readonly z: number; readonly pedestrian?: boolean; readonly destroyed: boolean } | null;
  dispose(): void;
}

export interface TownActivityOptions {
  readonly ambientSedans?: boolean;
  readonly legacyPedestrians?: boolean;
}

export function buildTownActivity(
  world: World,
  crossings: readonly Crossing[],
  prepare: (object: THREE.Object3D) => Promise<void>,
  coastalCapacity = 0,
  options?: TownActivityOptions,
): TownActivity {
  const group = new THREE.Group();
  const useLegacyPeds = options?.legacyPedestrians ?? true;
  const people = useLegacyPeds
    ? crossings.flatMap((crossing) => Array.from({ length: TOWN.pedestriansPerCrossing }, (_, i) => createPedestrian(crossing, i)))
    : [];
  const walkersInGarden = useLegacyPeds ? gardenWalkers(world) : [];
  const residents = [...people, ...walkersInGarden];
  let active = people.length;
  const allTraffic = createTownTraffic(world);
  const cars = (options?.ambientSedans ?? true) ? allTraffic : allTraffic.filter((car) => car.ambulance === true);
  const vehicleViews: FleetCar[] = [], claimed: FleetCar[] = [];
  let fleet: FleetView | null = null;
  let disposed = false;
  if (cars.length > 0) {
    void whenBootSettled()
      .then(() => (disposed ? null : loadFleetView(LIFE.bodyModel, cars.length, { lightbar: false, prepare })))
      .then((view) => {
        if (!view) return;
        if (disposed) {
          view.dispose();
          return;
        }
        fleet = view;
        group.add(view.group);
      }).catch((error: unknown) => console.warn('Malibu ambient traffic could not load.', error));
  }
  const visitorSlotCapacity = Math.max(coastalCapacity + 64, 1024);
  const walkers = buildPedestrianView(residents.length + visitorSlotCapacity + cars.length * 2);
  const drivers = createTrafficDrivers(cars, world.index);
  const driverPaces = new Float32Array(cars.length);
  for (const mesh of walkers.objects) {
    group.add(mesh);
  }
  const impacts = createPedestrianImpact();
  const movements = new Float32Array(residents.length);
  const visitorPaces = new Float32Array(visitorSlotCapacity);
  const trafficHp = new Float32Array(cars.length).fill(140);
  const trafficViews = cars.map((car) => ({ x: car.x, y: 0, z: car.z, yaw: car.yaw, speed: car.speed, wrecked: false }));
  let previousDraw: number | null = null;

  return {
    group, cars, claimed, pedestrians: people, get trafficCars() { return trafficViews.filter((_, i) => !cars[i]?.taken); },
    setDaylight(day) {
      fleet?.setDaylight(day);
    },
    setStrolling(enabled) {
      active = enabled ? residents.length : people.length;
    },
    step(seconds, dt, player) {
      if (active > people.length) for (const walker of walkersInGarden) stepGardenWalker(walker, seconds, dt);
      const signals = crossings.map((crossing) => signalAt(seconds, crossing.offset));
      for (let i = 0; i < crossings.length; i++) {
        const state = signals[i];
        if (!state) continue;
        for (let j = 0; j < TOWN.pedestriansPerCrossing; j++) {
          const person = people[i * TOWN.pedestriansPerCrossing + j];
          if (person) stepPedestrian(person, state, dt);
        }
      }
      stepTownTraffic(cars, crossings, signals, dt, player, world);
      drivers.step(dt);
      for (let i = 0; i < cars.length; i++) {
        const car = cars[i];
        const wrecked = (trafficHp[i] ?? 140) <= 0;
        if (car && wrecked) {
          car.speed = 0;
          car.braking = true;
        }
        const snap = trafficViews[i];
        if (car && snap) {
          snap.x = car.x;
          snap.z = car.z;
          snap.yaw = car.yaw;
          snap.speed = car.speed;
          snap.wrecked = wrecked;
        }
      }
    },
    draw(x, z, detail, seconds, camera, exhaust, visitors) {
      const limit = detail >= 70 ? LIFE.pedestrianReach : LIFE.pedestrianLowReach;
      const dt = Math.max(0, Math.min(0.1, seconds - (previousDraw ?? seconds)));
      previousDraw = seconds;
      walkers.begin(camera, x, z);
      impacts.begin(seconds);
      for (let index = 0; index < active; index++) {
        const ped = residents[index];
        if (!ped) continue;
        const distance = (ped.x - x) ** 2 + (ped.z - z) ** 2;
        if (distance >= limit ** 2) continue;
        const fallen = ped.down > 0 ? fallShare(ped.down) : 0;
        const pace = damp(movements[index] ?? 0, ped.walking ? 1 : 0, GAIT.stopDamping, dt);
        movements[index] = pace;
        const seed = 'seed' in ped ? ped.seed : index;
        const reaction = impacts.observe(index, ped, false, ped);
        walkers.add(ped, seed, seconds, pace, fallen, 'street', distance, detail, reaction);
      }
      visitors?.((person, seed, style, key) => {
        const visitorPace = damp(visitorPaces[key] ?? 0, person.walking ? 1 : 0, GAIT.stopDamping, dt);
        visitorPaces[key] = visitorPace;
        const distance = (person.x - x) ** 2 + (person.z - z) ** 2;
        const reaction = style === 'driver' ? undefined : impacts.observe(residents.length + key, person, style === 'seated');
        walkers.add(person, seed, seconds, visitorPace, person.fallen ?? 0, style, distance, detail, reaction);
      });
      drivers.draw(x, z, (person, seed, style, key, body) => {
        const pace = damp(driverPaces[key] ?? 0, person.walking ? 1 : 0, GAIT.stopDamping, dt);
        driverPaces[key] = pace;
        const fallen = body && body.down > 0 ? fallShare(body.down) : 0;
        const reaction = body ? impacts.observe(residents.length + visitorSlotCapacity + key, person, false, body) : undefined;
        walkers.add(person, seed, seconds, pace, fallen, style, (person.x - x) ** 2 + (person.z - z) ** 2, detail, reaction);
      });
      walkers.finish();
      if (!fleet) return;
      vehicleViews.length = 0;
      vehicleViews.push(...claimed);
      for (let i = 0; i < cars.length; i++) {
        const car = cars[i];
        if (!car || car.taken || (car.x - x) ** 2 + (car.z - z) ** 2 >= LIFE.vehicleReach ** 2) continue;
        const wrecked = (trafficHp[i] ?? 140) <= 0;
        vehicleViews.push({ structure: car.structure, x: car.x, y: 0, z: car.z, yaw: car.yaw, pitch: 0, paint: car.paint, strobe: false, dim: wrecked, braking: car.braking, exhaust: { key: car, speed: wrecked ? 0 : car.speed } });
      }
      fleet.update(vehicleViews, seconds, camera, exhaust);
    },
    bump(car, fromX, fromZ, bottom) {
      let pedestrian = false;
      for (const person of [...residents.slice(0, active), ...drivers.onFoot()]) {
        if ((person.x - car.x) ** 2 + (person.z - car.z) ** 2 > 25) continue;
        if (bumpPedestrian(person, car, fromX, fromZ, bottom)) {
          person.yaw = Math.atan2(person.vx, person.vz);
          pedestrian = true;
        }
      }
      return { pedestrian };
    },
    checkFootHits(actors) {
      const hits: TrafficFootHit[] = [];
      for (const car of cars) {
        if (car.taken || car.speed < IMPACT_RULES.minHitSpeed) continue;
        const shape = car.ambulance ? VEHICLES.ambulance : VEHICLES.sedan;
        const sinY = Math.sin(car.yaw);
        const cosY = Math.cos(car.yaw);
        for (const a of actors) {
          const dx = a.x - car.x;
          const dz = a.z - car.z;
          const lx = dx * cosY - dz * sinY;
          const lz = dx * sinY + dz * cosY;
          if (!overlapsVehicleHeight(car.ambulance ? 'ambulance' : 'sedan', lx, lz, a.y, a.height)) continue;
          if (Math.abs(lx) < shape.halfWidth + IMPACT_RULES.clearance && lz >= 0 && lz < shape.halfLength + IMPACT_RULES.clearance) {
            hits.push({ actorId: a.id, carX: car.x, carZ: car.z, carVx: sinY * car.speed, carVz: cosY * car.speed, speed: car.speed });
            car.speed *= 0.55;
            car.braking = true;
          }
        }
      }
      return hits;
    },
    shootTraffic(origin, dir, maxDist, damage, pedestrianLimit = maxDist) {
      let bestDist = maxDist;
      let hitIndex = -1;
      for (let i = 0; i < cars.length; i++) {
        const car = cars[i];
        if (!car || car.taken) continue;
        const spec = car.ambulance ? VEHICLES.ambulance : VEHICLES.sedan;
        const t = rayHitsVehicleOBB(origin, dir, bestDist, car.x, 0, car.z, car.yaw, spec.halfWidth, spec.height * 0.5, spec.halfLength);
        if (t !== null) {
          bestDist = t;
          hitIndex = i;
        }
      }
      const person = impacts.hit(origin, dir, Math.min(bestDist, pedestrianLimit));
      if (person) return person;
      if (hitIndex < 0) return null;
      const prev = trafficHp[hitIndex] ?? 140;
      const next = Math.max(0, prev - damage);
      trafficHp[hitIndex] = next;
      const snap = trafficViews[hitIndex];
      if (snap && next <= 0) snap.wrecked = true;
      const car = cars[hitIndex];
      if (car) {
        strikeWorldPoint(car, 0, origin.x + dir.x * bestDist, origin.y + dir.y * bestDist, origin.z + dir.z * bestDist, damage);
        car.integrity = next;
        car.speed *= 0.65;
        car.braking = true;
      }
      return {
        index: cars.slice(0, hitIndex).filter((c) => !c.taken).length,
        x: origin.x + dir.x * bestDist,
        y: origin.y + dir.y * bestDist,
        z: origin.z + dir.z * bestDist,
        destroyed: prev > 0 && next <= 0,
      };
    },
    dispose() {
      disposed = true;
      walkers.dispose();
      fleet?.dispose();
    },
  };
}
