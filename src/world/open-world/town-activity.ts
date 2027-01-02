import { overlapsVehicleHeight } from '../../../sim/vehicle-surfaces.ts';
import { strikeWorldPoint } from '../../../sim/chassis.ts';
import * as THREE from 'three';
import type { CarState } from '../../../sim/car.ts';
import { IMPACT_RULES } from '../../../sim/vehicle-impacts.ts';
import { damp, smoothstep } from '../../../sim/math.ts';
import type { TrafficPlayback } from '../../../net/contact-playback.ts';
import { ambulanceFleet, RESPONSE } from '../../../sim/world/emergency-traffic.ts';
import type { RoadUser } from '../../../sim/world/road-users.ts';
import { bumpPedestrian, createTownTraffic, signalAt, stepTownTraffic, TOWN, type Crossing, type TownCar } from '../../../sim/world/town.ts';
import { rayHitsVehicleOBB } from '../../../sim/combat.ts';
import type { Vec3 } from '../../../sim/vec.ts';
import { VEHICLES } from '../../../sim/world/vehicle-contact.ts';
import type { World } from '../../../sim/world/world.ts';
import { buildDogView } from './dog-view.ts';
import { createPedestrianImpact } from './pedestrian-impact.ts';
import { GAIT } from './town-gait.ts';
import { buildPedestrianView } from './pedestrian-view.ts';
import { driverHit } from './cabin-hit.ts';
import { createTrafficDrivers } from './traffic-drivers.ts';
import type { Physics } from '../../../sim/physics.ts';
import type { GroundProbe } from '../../character/foot-plant.ts';
import type { OfferExhaust } from '../../fx/near-exhaust.ts';
import type { CoastalVisitor } from './coastal-people.ts';
import { loadFleetView, type FleetCar, type FleetView } from './fleet-view.ts';
import { whenBootSettled } from '../../boot-gate.ts';

const LIFE = {
  emsModel: 'models/traffic/ambulance.glb',
  bodyModel: 'models/traffic/sedan.glb',
  vehicleReach: 240,
  getUpSeconds: 0.52,
  fallInSeconds: 0.06,
} as const;

const fallShare = (down: number, duration: number = TOWN.fallSeconds): number => {
  if (down <= 0) return 0;
  return (0.35 + 0.65 * smoothstep(0, LIFE.fallInSeconds, Math.max(0, duration - down))) * smoothstep(0, LIFE.getUpSeconds, down);
};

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
  readonly claimed: FleetCar[];
  readonly group: THREE.Group;
  readonly trafficCars: readonly { readonly ambulance?: boolean; readonly x: number; readonly y: number; readonly z: number; readonly yaw: number; readonly speed: number; readonly wrecked: boolean }[];
  setDaylight(day: number): void;
  step(seconds: number, dt: number, player: Pick<CarState, 'x' | 'z'>, users?: readonly RoadUser[], trafficView?: TrafficPlayback): void;
  draw(x: number, z: number, detail: number, seconds: number, camera: THREE.Camera, exhaust?: OfferExhaust, visitors?: (offer: CoastalVisitor) => void, ground?: GroundProbe, physics?: Physics | null): void;
  bump(car: CarState, fromX: number, fromZ: number, bottom: number): { pedestrian: boolean };
  checkFootHits(actors: readonly FootHitCandidate[]): TrafficFootHit[];
  shootTraffic(origin: Vec3, dir: Vec3, maxDist: number, damage: number, pedestrianLimit?: number): { readonly index: number; readonly x: number; readonly y: number; readonly z: number; readonly pedestrian?: boolean; readonly destroyed: boolean } | null;
  dispose(): void;
}

export interface TownActivityOptions {
  readonly ambientSedans?: boolean;
}

export function buildTownActivity(
  world: World,
  crossings: readonly Crossing[],
  prepare: (object: THREE.Object3D) => Promise<void>,
  coastalCapacity = 0,
  options?: TownActivityOptions,
): TownActivity {
  const group = new THREE.Group();
  const allTraffic = createTownTraffic(world);
  const ambulances = ambulanceFleet(allTraffic);
  const cars = (options?.ambientSedans ?? true) ? allTraffic : ambulances;
  const vehicleViews: FleetCar[] = [], claimed: FleetCar[] = [];
  let fleet: FleetView | null = null, ems: FleetView | null = null;
  let currentDaylight: number | null = null;
  const medical: FleetCar[] = [];
  let disposed = false;
  const fleetCapacity = Math.max(cars.length + 16, 20);
  if (typeof document !== 'undefined') {
    void whenBootSettled()
      .then(() => disposed ? null : loadFleetView(LIFE.emsModel, fleetCapacity, { lightbar: true, prepare }))
      .then(view => {
        if (!view) return;
        if (disposed) return view.dispose();
        ems = view;
        if (currentDaylight !== null) ems.setDaylight(currentDaylight);
        group.add(view.group);
      }).catch((error: unknown) => console.warn('Ambulance could not load.', error));
    void whenBootSettled()
      .then(() => (disposed ? null : loadFleetView(LIFE.bodyModel, fleetCapacity, { lightbar: false, prepare })))
      .then((view) => {
        if (!view) return;
        if (disposed) {
          view.dispose();
          return;
        }
        fleet = view;
        if (currentDaylight !== null) fleet.setDaylight(currentDaylight);
        group.add(view.group);
      }).catch((error: unknown) => console.warn('Malibu ambient traffic could not load.', error));
  }
  const visitorSlotCapacity = Math.max(coastalCapacity + 64, 1024);
  const walkers = buildPedestrianView(visitorSlotCapacity + cars.length * 2, prepare);
  const drivers = createTrafficDrivers(cars, world.index);
  const dogs = buildDogView();
  group.add(dogs.group);
  const driverPaces = new Float32Array(cars.length);
  for (const mesh of walkers.objects) {
    group.add(mesh);
  }
  const impacts = createPedestrianImpact();
  const visitorPaces = new Map<number, number>();
  const trafficHp = new Float32Array(cars.length).fill(140);
  const trafficViews = cars.map((car) => ({ ambulance: car.ambulance, x: car.x, y: 0, z: car.z, yaw: car.yaw, speed: car.speed, wrecked: false }));
  const activeTrafficViews: typeof trafficViews = [];
  const signals = crossings.map((crossing) => signalAt(0, crossing.offset));
  const footHits: TrafficFootHit[] = [];
  const fleetSlots = cars.map((car) => ({
    structure: car.structure,
    x: car.x,
    y: 0,
    z: car.z,
    yaw: car.yaw,
    pitch: 0,
    paint: car.paint,
    strobe: !!car.ambulance,
    dim: false,
    braking: car.braking,
    steer: car.steer,
    exhaust: { key: car, speed: 0 },
  }));
  let previousDraw: number | null = null;

  return {
    group, cars, claimed,
    get trafficCars() {
      activeTrafficViews.length = 0;
      for (let i = 0; i < trafficViews.length; i++) {
        const view = trafficViews[i];
        if (view && !cars[i]?.taken) activeTrafficViews.push(view);
      }
      return activeTrafficViews;
    },
    setDaylight(day) {
      if (day === currentDaylight) return;
      currentDaylight = day;
      fleet?.setDaylight(day);
      ems?.setDaylight(day);
    },
    step(seconds, dt, player, users, trafficView) {
      for (let i = 0; i < crossings.length; i++) {
        const crossing = crossings[i];
        if (crossing) signals[i] = signalAt(seconds, crossing.offset);
      }
      ambulances.forEach((car, i) => {
        car.bufferedPose = trafficView && !car.taken && car.integrity !== 0 && car.remote && car.remote.age < RESPONSE.stale
          ? trafficView(-1 - i, { ...car.remote, steer: car.steer ?? 0 }) : undefined;
      });
      stepTownTraffic(cars, crossings, signals, dt, player, world, users);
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
    draw(x, z, detail, seconds, camera, exhaust, visitors, ground, physics) {
      const dt = Math.max(0, Math.min(0.1, seconds - (previousDraw ?? seconds)));
      previousDraw = seconds;
      walkers.begin(camera, x, z, dt, ground ?? null, physics ?? null);
      impacts.begin(seconds);
      dogs.begin(camera);
      visitors?.((person, seed, style, key) => {
        const visitorPace = damp(visitorPaces.get(key) ?? 0, person.walking ? 1 : 0, GAIT.stopDamping, dt);
        visitorPaces.set(key, visitorPace);
        const distance = (person.x - x) ** 2 + (person.z - z) ** 2;
        const reaction = person.resident || style === 'driver' || person.fall ? 0 : impacts.observe(key, person, style === 'seated');
        walkers.add(person, seed, seconds, visitorPace, person.fallen ?? 0, style, distance, detail, Math.max(person.flinch ?? 0, reaction));
        if (person.dog) dogs.add(person, Math.sqrt(distance), detail);
      });
      drivers.draw(x, z, (person, seed, style, key, body) => {
        const pace = damp(driverPaces[key] ?? 0, person.walking ? 1 : 0, GAIT.stopDamping, dt);
        driverPaces[key] = pace;
        const fallen = body && body.down > 0 ? fallShare(body.down, body.fallDuration ?? TOWN.fallSeconds) : 0;
        person.fall = body && body.down > 0
          ? { vx: body.vx, vy: body.vy ?? 0, vz: body.vz, spin: (key & 1) === 0 ? 2.4 : -2.4, down: body.down, duration: body.fallDuration ?? TOWN.fallSeconds, groundY: body.groundY ?? 0 }
          : undefined;
        const reaction = body && !drivers.killed(key) ? impacts.observe(-1 - key, person, false, body) : undefined;
        walkers.add(person, seed, seconds, pace, fallen, style, (person.x - x) ** 2 + (person.z - z) ** 2, detail, reaction);
      });
      walkers.finish((contact) => dogs.finish(seconds, contact));
      if (!fleet && !ems) return;
      vehicleViews.length = 0;
      medical.length = 0;
      for (const v of claimed) (v.ambulance && ems ? medical : vehicleViews).push(v);
      for (let i = 0; i < cars.length; i++) {
        const car = cars[i];
        const slot = fleetSlots[i];
        if (!car || !slot || car.taken || (car.x - x) ** 2 + (car.z - z) ** 2 >= LIFE.vehicleReach ** 2) continue;
        const wrecked = (trafficHp[i] ?? 140) <= 0;
        slot.structure = car.structure;
        slot.x = car.x;
        slot.z = car.z;
        slot.yaw = car.yaw;
        slot.paint = car.paint;
        slot.dim = wrecked;
        slot.braking = car.braking;
        slot.steer = car.steer;
        slot.exhaust.speed = wrecked ? 0 : car.speed;
        (car.ambulance && ems ? medical : vehicleViews).push(slot);
      }
      ems?.update(medical, seconds, camera, exhaust);
      fleet?.update(vehicleViews, seconds, camera, exhaust);
    },
    bump(car, fromX, fromZ, bottom) {
      let pedestrian = false;
      for (const person of drivers.onFoot()) {
        if ((person.x - car.x) ** 2 + (person.z - car.z) ** 2 > 25) continue;
        if (bumpPedestrian(person, car, fromX, fromZ, bottom)) {
          person.yaw = Math.atan2(person.vx, person.vz);
          pedestrian = true;
        }
      }
      return { pedestrian };
    },
    checkFootHits(actors) {
      footHits.length = 0;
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
            footHits.push({ actorId: a.id, carX: car.x, carZ: car.z, carVx: sinY * car.speed, carVz: cosY * car.speed, speed: car.speed });
            car.speed *= 0.55;
            car.braking = true;
          }
        }
      }
      return footHits;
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
      const person = impacts.hit(origin, dir, Math.min(bestDist, pedestrianLimit), (key) => key >= 0 || !drivers.killed(-1 - key));
      if (person) {
        if (person.index < 0) drivers.kill(-1 - person.index);
        return person;
      }
      if (hitIndex < 0) return null;
      const prev = trafficHp[hitIndex] ?? 140;
      const car = cars[hitIndex], snap = trafficViews[hitIndex];
      if (car && prev > 0 && car.integrity !== 0 && !drivers.killed(hitIndex)) {
        const hit = driverHit(car.ambulance ? 'ambulance' : 'sedan', car, 0, origin, dir, Math.min(maxDist, pedestrianLimit));
        if (hit && drivers.killSeated(hitIndex)) {
          car.integrity = trafficHp[hitIndex] = 0;
          car.braking = true;
          if (car.structure) car.structure.glass = true;
          if (snap) snap.wrecked = true;
          return { index: -1 - hitIndex, x: hit.x, y: hit.y, z: hit.z, pedestrian: true, destroyed: false };
        }
      }
      const next = Math.max(0, prev - damage);
      trafficHp[hitIndex] = next;
      if (snap && next <= 0) snap.wrecked = true;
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
      dogs.dispose();
      fleet?.dispose();
      ems?.dispose();
    },
  };
}
