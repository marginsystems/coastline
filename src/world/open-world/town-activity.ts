import { overlapsVehicleHeight } from '../../../sim/vehicle-surfaces.ts';
import { strikeWorldPoint } from '../../../sim/chassis.ts';
import * as THREE from 'three';
import type { CarState } from '../../../sim/car.ts';
import { IMPACT_RULES } from '../../../sim/vehicle-impacts.ts';
import { clamp, damp, smoothstep } from '../../../sim/math.ts';
import {
  alertNeighborhoodNpcs,
  createNeighborhoodNpcs,
  pickVoicePersona,
  stepNeighborhoodNpcs,
  type NeighborhoodNpc,
  type PlayerNotice,
} from '../../../sim/world/npc-roster.ts';
import { NPC_MOTION } from '../../../sim/world/npc-motion.ts';
import { bumpPedestrian, createPedestrian, createTownTraffic, signalAt, stepPedestrian, stepTownTraffic, TOWN, type Crossing, type TownCar } from '../../../sim/world/town.ts';
import { rayHitsVehicleOBB } from '../../../sim/combat.ts';
import type { Vec3 } from '../../../sim/vec.ts';
import { VEHICLES } from '../../../sim/world/vehicle-contact.ts';
import type { World } from '../../../sim/world/world.ts';
import type { VoiceSpeaker } from '../../audio/npc-voices.ts';
import { createPedestrianImpact } from './pedestrian-impact.ts';
import { gardenWalkers, stepGardenWalker } from './garden-walkers.ts';
import { createDogView } from './npc-dogs.ts';
import { buildNpcProfile, type NpcProfile } from './npc-profiles.ts';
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
  paceFullSpeed: 1.05,
} as const;

const fallShare = (down: number): number => smoothstep(0, LIFE.fallInSeconds, TOWN.fallSeconds - down) * smoothstep(0, LIFE.getUpSeconds, down);

function targetPace(walking: boolean, speed?: number, turnRate?: number): number {
  if (speed !== undefined && speed >= NPC_MOTION.walkSpeedFloor) return clamp(speed / LIFE.paceFullSpeed, 0.25, 1);
  if (turnRate !== undefined && Math.abs(turnRate) > NPC_MOTION.pivotTurnThreshold) return NPC_MOTION.pivotPaceFloor;
  return walking ? 1 : 0;
}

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
  step(seconds: number, dt: number, player: Pick<CarState, 'x' | 'z'> & { readonly speed?: number; readonly driving?: boolean }): void;
  draw(x: number, z: number, detail: number, seconds: number, camera: THREE.Camera, exhaust?: OfferExhaust, visitors?: (offer: CoastalVisitor) => void): void;
  bump(car: CarState, fromX: number, fromZ: number, bottom: number): { pedestrian: boolean; x?: number; z?: number };
  alert(x: number, z: number, kind: 'panic' | 'horn'): void;
  voiceSpeakers(): readonly VoiceSpeaker[];
  checkFootHits(actors: readonly FootHitCandidate[]): TrafficFootHit[];
  shootTraffic(origin: Vec3, dir: Vec3, maxDist: number, damage: number, pedestrianLimit?: number): { readonly index: number; readonly x: number; readonly y: number; readonly z: number; readonly pedestrian?: boolean; readonly destroyed: boolean } | null;
  dispose(): void;
}

export function buildTownActivity(world: World, crossings: readonly Crossing[], prepare: (object: THREE.Object3D) => Promise<void>, coastalCapacity = 0): TownActivity {
  const group = new THREE.Group();
  const people = crossings.flatMap((crossing) => Array.from({ length: TOWN.pedestriansPerCrossing }, (_, i) => createPedestrian(crossing, i)));
  const walkersInGarden = gardenWalkers(world);
  const locals = createNeighborhoodNpcs(world);
  const localProfiles: NpcProfile[] = locals.map((npc) => buildNpcProfile({
    seed: npc.seed,
    neighborhood: npc.neighborhood,
    gender: npc.gender,
    age: npc.age,
    role: npc.role,
    voice: npc.voice,
    hasDog: npc.dog !== null,
  }));
  const residents = [...people, ...walkersInGarden, ...locals];
  let strolling = false;
  const cars = createTownTraffic(world);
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
  const walkers = buildPedestrianView(residents.length + coastalCapacity + cars.length * 2);
  const dogs = createDogView();
  const drivers = createTrafficDrivers(cars, world.index);
  const driverPaces = new Float32Array(cars.length);
  for (const mesh of walkers.objects) {
    group.add(mesh);
  }
  group.add(dogs.group);
  const impacts = createPedestrianImpact();
  const movements = new Float32Array(residents.length);
  const visitorPaces = new Float32Array(coastalCapacity);
  const trafficHp = new Float32Array(cars.length).fill(140);
  const trafficViews = cars.map((car) => ({ x: car.x, y: 0, z: car.z, yaw: car.yaw, speed: car.speed, wrecked: false }));
  const leashHand = new THREE.Vector3();
  let lastSeconds = 0;
  const peopleTalkUntil = people.map(() => -1);
  let previousDraw: number | null = null;

  const isLocal = (resident: typeof residents[number]): resident is NeighborhoodNpc => 'neighborhood' in resident;

  const speakers: VoiceSpeaker[] = [
    ...locals.map((npc, i): VoiceSpeaker => ({
      id: 1000 + npc.id,
      seed: npc.seed,
      get x() { return npc.x; },
      get z() { return npc.z; },
      voice: npc.voice,
      label: localProfiles[i]?.label ?? 'Malibu Local',
      dogBreed: npc.dog?.breed,
      get dogX() { return npc.dog?.x; },
      get dogZ() { return npc.dog?.z; },
      onSpeak(duration, isDog) {
        if (isDog && npc.dog) npc.dog.barkUntil = lastSeconds + duration;
        else npc.talkingUntil = lastSeconds + duration;
      },
    })),
    ...people.map((ped, i): VoiceSpeaker => {
      const gender = (i & 1) === 0 ? 'man' : 'woman';
      const voice = pickVoicePersona('downtown', gender, 'adult', 'commuter', i + 17);
      return {
        id: 100 + i,
        seed: i + 17,
        get x() { return ped.x; },
        get z() { return ped.z; },
        voice,
        label: 'Downtown Local',
        onSpeak(duration) { peopleTalkUntil[i] = lastSeconds + duration; },
      };
    }),
  ];

  return {
    group, cars, claimed, pedestrians: [...people, ...locals], get trafficCars() { return trafficViews.filter((_, i) => !cars[i]?.taken); },
    setDaylight(day) {
      fleet?.setDaylight(day);
    },
    setStrolling(enabled) {
      strolling = enabled;
    },
    alert(x, z, kind) {
      alertNeighborhoodNpcs(locals, x, z, kind);
    },
    voiceSpeakers() {
      return speakers;
    },
    step(seconds, dt, player) {
      lastSeconds = seconds;
      people.forEach((ped, i) => { ped.talking = seconds < (peopleTalkUntil[i] ?? -1) ? 1 : 0; });
      if (strolling) for (const walker of walkersInGarden) stepGardenWalker(walker, seconds, dt);
      const notice: PlayerNotice = {
        x: player.x,
        z: player.z,
        speed: player.speed ?? 0,
        driving: player.driving ?? false,
      };
      stepNeighborhoodNpcs(locals, world, seconds, dt, notice);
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
      dogs.begin();
      impacts.begin(seconds);
      const gardenOffset = people.length;
      const localOffset = people.length + walkersInGarden.length;
      for (let index = 0; index < residents.length; index++) {
        if (!strolling && index >= gardenOffset && index < localOffset) continue;
        const ped = residents[index];
        if (!ped) continue;
        const distance = (ped.x - x) ** 2 + (ped.z - z) ** 2;
        if (distance >= limit ** 2) continue;
        const fallen = ped.down > 0 ? fallShare(ped.down) : 0;
        const wanted = targetPace(ped.walking, ped.speed, ped.turnRate);
        const pace = damp(movements[index] ?? 0, wanted, GAIT.stopDamping, dt);
        movements[index] = pace;
        const seed = 'seed' in ped ? ped.seed : index;
        const reaction = impacts.observe(index, ped, false, ped);
        if (isLocal(ped)) {
          const profile = localProfiles[index - localOffset];
          const style = ped.neighborhood === 'beach' ? 'beach' : 'street';
          const shown = walkers.add(ped, seed, seconds, pace, fallen, style, distance, detail, reaction, profile, ped.dog ? leashHand : undefined);
          if (ped.dog && shown) {
            dogs.add(ped.dog, leashHand, seconds, distance, detail);
          }
        } else {
          walkers.add(ped, seed, seconds, pace, fallen, 'street', distance, detail, reaction);
        }
      }
      visitors?.((person, seed, style, key) => {
        const wanted = targetPace(person.walking, person.speed, person.turnRate);
        const visitorPace = damp(visitorPaces[key] ?? 0, wanted, GAIT.stopDamping, dt);
        visitorPaces[key] = visitorPace;
        const distance = (person.x - x) ** 2 + (person.z - z) ** 2;
        walkers.add(person, seed, seconds, visitorPace, 0, style, distance, detail, impacts.observe(residents.length + key, person, style === 'seated'));
      });
      drivers.draw(x, z, (person, seed, style, key, body) => {
        const wanted = targetPace(person.walking, person.speed, person.turnRate);
        const pace = damp(driverPaces[key] ?? 0, wanted, GAIT.stopDamping, dt);
        driverPaces[key] = pace;
        const fallen = body && body.down > 0 ? fallShare(body.down) : 0;
        const reaction = body ? impacts.observe(residents.length + coastalCapacity + key, person, false, body) : undefined;
        walkers.add(person, seed, seconds, pace, fallen, style, (person.x - x) ** 2 + (person.z - z) ** 2, detail, reaction);
      });
      walkers.finish();
      dogs.finish();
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
      let hitX: number | undefined;
      let hitZ: number | undefined;
      for (const person of [...people, ...(strolling ? walkersInGarden : []), ...locals, ...drivers.onFoot()]) {
        if ((person.x - car.x) ** 2 + (person.z - car.z) ** 2 > 25) continue;
        if (bumpPedestrian(person, car, fromX, fromZ, bottom)) {
          person.yaw = Math.atan2(person.vx, person.vz);
          pedestrian = true;
          hitX = person.x;
          hitZ = person.z;
        }
      }
      return { pedestrian, x: hitX, z: hitZ };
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
      if (person) {
        alertNeighborhoodNpcs(locals, person.x, person.z, 'panic');
        return person;
      }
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
      dogs.dispose();
      fleet?.dispose();
    },
  };
}
