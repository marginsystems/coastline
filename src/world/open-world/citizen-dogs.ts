import { clamp, damp, wrapAngle } from '../../../sim/math.ts';
import { faceMovement, steerToward, type TurnState } from '../../../sim/world/citizen-turn.ts';
import { pushWalkerOutOfVehicles, type WalkerCircleObstacle, type WalkerVehicleObstacle } from '../../../sim/world/citizen-walk-nav.ts';
import type { CitizenPhaseKind, CitizenProfile } from '../../../sim/world/citizens.ts';
import { pushOutOfBlocks, type World } from '../../../sim/world/world.ts';
import { DOG_BREEDS, type DogBreed } from './dog-mesh.ts';
import { dogStride, type DogPose } from './dog-rig.ts';

export const DOG_WALK = {
  ownerShare: 0.3,
  ahead: 0.62, side: 0.58, restAhead: 0.3,
  weave: 0.12, weaveRate: 0.55,
  lead: 0.7,
  eager: 1.7,
  topSpeed: 6,
  acceleration: 9,
  turnRate: 5.2, restTurnRate: 2.4,
  heel: 0.32,
  leash: 1.7, snagged: 1.3,
  lost: 7,
  sitAfter: 1.6, sitRate: 4.2, riseRate: 8,
  clearance: 0.4,
  radius: 0.24, height: 0.6,
  ownerStill: 0.25, ownerTurnMost: 2.4,
  barkSeconds: 0.75,
} as const;

const OUTINGS: ReadonlySet<CitizenPhaseKind> = new Set(['walking-to-leisure', 'at-leisure', 'walking-from-leisure']);

const mix = (seed: number): number => {
  let value = Math.imul(seed ^ 0x6d2b79f5, 0x85ebca6b);
  value = Math.imul(value ^ (value >>> 15), 0xc2b2ae35);
  return (value ^ (value >>> 14)) >>> 0;
};

export function dogOf(profile: Pick<CitizenProfile, 'seed'>): DogBreed | null {
  const code = mix(profile.seed);
  if ((code & 0xffff) / 0x10000 >= DOG_WALK.ownerShare) return null;
  return DOG_BREEDS[(code >>> 16) % DOG_BREEDS.length] ?? null;
}

export interface CitizenDog extends DogPose {
  readonly breed: DogBreed;
  readonly owner: number;
  readonly hand: { x: number; y: number; z: number };
}

interface Dog {
  breed: DogBreed;
  owner: number;
  seed: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  speed: number;
  stride: number;
  sit: number;
  turnRate: number;
  excitement: number;
  bark: number;
  still: number;
  ownerX: number;
  ownerZ: number;
  ownerSpeed: number;
  ownerYaw: number;
  ownerTurn: number;
  seen: number;
  turn?: TurnState;
  hand: { x: number; y: number; z: number };
}

export interface DogOwner {
  readonly id: number;
  readonly phase: CitizenPhaseKind;
  readonly x: number;
  readonly z: number;
  readonly yaw: number;
  readonly inVehicle: boolean;
}

export interface DogGround {
  readonly world: World;
  readonly vehicles: readonly WalkerVehicleObstacle[];
  readonly obstacles: readonly WalkerCircleObstacle[];
  heightAt(x: number, z: number): number;
}

export const LEASH_HAND = { x: 0.3, y: 0.86, z: 0.2 } as const;

export function createCitizenDogs(profiles: readonly CitizenProfile[]) {
  const breeds = profiles.map(dogOf), dogs = new Map<number, Dog>();
  let tick = 0;

  const fetch = (owner: DogOwner, breed: DogBreed, seed: number, ground: DogGround): Dog => {
    const sine = Math.sin(owner.yaw), cosine = Math.cos(owner.yaw);
    const x = owner.x + sine * DOG_WALK.restAhead + cosine * DOG_WALK.side, z = owner.z + cosine * DOG_WALK.restAhead - sine * DOG_WALK.side;
    return {
      breed, owner: owner.id, seed, x, y: ground.heightAt(x, z), z, yaw: owner.yaw, speed: 0, stride: 0, sit: 0, turnRate: 0, excitement: 0.5, bark: 0, still: 0,
      ownerX: owner.x, ownerZ: owner.z, ownerSpeed: 0, ownerYaw: owner.yaw, ownerTurn: 0, seen: tick, hand: { ...LEASH_HAND },
    };
  };

  const settle = (dog: Dog, owner: DogOwner, ground: DogGround): void => {
    const fromX = dog.x - owner.x, fromZ = dog.z - owner.z, away = Math.hypot(fromX, fromZ);
    if (away > DOG_WALK.leash) {
      dog.x = owner.x + (fromX / away) * DOG_WALK.leash;
      dog.z = owner.z + (fromZ / away) * DOG_WALK.leash;
    } else if (away < DOG_WALK.clearance && away > 1e-3) {
      dog.x = owner.x + (fromX / away) * DOG_WALK.clearance;
      dog.z = owner.z + (fromZ / away) * DOG_WALK.clearance;
    }
    if (away > DOG_WALK.leash * DOG_WALK.snagged) return;
    const clear = pushWalkerOutOfVehicles(dog.x, dog.z, ground.vehicles, ground.obstacles, DOG_WALK.radius);
    dog.x = clear.x;
    dog.z = clear.z;
    const push = pushOutOfBlocks(ground.world, dog.x, dog.z, DOG_WALK.radius, 0, DOG_WALK.height);
    if (push) {
      dog.x += push.x;
      dog.z += push.z;
    }
  };

  const follow = (dog: Dog, owner: DogOwner, seconds: number, dt: number, ground: DogGround): void => {
    const sine = Math.sin(owner.yaw), cosine = Math.cos(owner.yaw);
    const ownerMoved = Math.hypot(owner.x - dog.ownerX, owner.z - dog.ownerZ);
    dog.ownerSpeed = damp(dog.ownerSpeed, Math.min(DOG_WALK.topSpeed, ownerMoved / dt), 8, dt);
    dog.ownerTurn = damp(dog.ownerTurn, clamp(wrapAngle(owner.yaw - dog.ownerYaw) / dt, -DOG_WALK.ownerTurnMost, DOG_WALK.ownerTurnMost), 8, dt);
    dog.ownerYaw = owner.yaw;
    dog.ownerX = owner.x;
    dog.ownerZ = owner.z;
    const walking = dog.ownerSpeed > DOG_WALK.ownerStill;
    const ahead = walking ? DOG_WALK.ahead : DOG_WALK.restAhead;
    const side = DOG_WALK.side + (walking ? Math.sin(seconds * DOG_WALK.weaveRate + dog.seed) * DOG_WALK.weave : 0);
    const goalX = owner.x + sine * ahead + cosine * side, goalZ = owner.z + cosine * ahead - sine * side;
    const gapX = goalX - dog.x, gapZ = goalZ - dog.z, gap = Math.hypot(gapX, gapZ);
    const paceX = sine * dog.ownerSpeed + (cosine * ahead - sine * side) * dog.ownerTurn;
    const paceZ = cosine * dog.ownerSpeed - (sine * ahead + cosine * side) * dog.ownerTurn;
    const placeSpeed = Math.max(0.1, Math.hypot(paceX, paceZ));
    const lead = walking ? DOG_WALK.lead * Math.max(1, 0.6 / placeSpeed) : 0;
    const aimX = gapX + paceX * lead, aimZ = gapZ + paceZ * lead;
    const heading = Math.atan2(aimX, aimZ), off = wrapAngle(heading - dog.yaw);
    const forward = (gapX * paceX + gapZ * paceZ) / placeSpeed;
    const wanted = walking ? placeSpeed + clamp(forward * DOG_WALK.eager, -placeSpeed * 0.7, 3.5) : gap > DOG_WALK.heel ? 0.5 + gap * 1.4 : 0;
    const pace = clamp(wanted, 0, DOG_WALK.topSpeed) * clamp(Math.cos(off) + 0.25, 0.15, 1) * (1 - dog.sit);
    const change = DOG_WALK.acceleration * dt;
    dog.speed += clamp(pace - dog.speed, -change, change);
    dog.still = walking || gap > DOG_WALK.heel * 1.4 ? 0 : dog.still + dt;
    const patience = DOG_WALK.sitAfter + (dog.seed % 5) * 0.7;
    dog.sit = damp(dog.sit, dog.still > patience ? 1 : 0, dog.still > patience ? DOG_WALK.sitRate : DOG_WALK.riseRate, dt);
    if (dog.sit < 0.002) dog.sit = 0;
    if (dog.speed > 0.08) faceMovement(dog, aimX, aimZ, dt, DOG_WALK.turnRate);
    else steerToward(dog, owner.yaw, DOG_WALK.restTurnRate * (1 - dog.sit), dt);
    dog.turnRate = dog.turn?.rate ?? 0;
    const fromX = dog.x, fromZ = dog.z;
    dog.x += Math.sin(dog.yaw) * dog.speed * dt;
    dog.z += Math.cos(dog.yaw) * dog.speed * dt;
    settle(dog, owner, ground);
    const travelled = Math.min(Math.hypot(dog.x - fromX, dog.z - fromZ), DOG_WALK.topSpeed * dt);
    dog.stride += travelled / dogStride(dog.breed, dog.speed);
    dog.y = damp(dog.y, ground.heightAt(dog.x, dog.z), 16, dt);
    dog.excitement = damp(dog.excitement, dog.bark > 0 ? 1 : walking ? 0.55 : 0.3, 3, dt);
    dog.bark = Math.max(0, dog.bark - dt / DOG_WALK.barkSeconds);
  };

  return {
    breedOf: (id: number): DogBreed | null => breeds[id] ?? null,
    of: (id: number): CitizenDog | null => dogs.get(id) ?? null,
    bark(id: number) {
      const dog = dogs.get(id);
      if (dog) dog.bark = 1;
    },
    step(owners: Iterable<DogOwner>, seconds: number, dt: number, ground: DogGround) {
      tick++;
      for (const owner of owners) {
        const breed = breeds[owner.id];
        if (!breed || owner.inVehicle || !OUTINGS.has(owner.phase)) continue;
        const known = dogs.get(owner.id);
        if (!known || Math.hypot(known.x - owner.x, known.z - owner.z) > DOG_WALK.lost) {
          dogs.set(owner.id, fetch(owner, breed, profiles[owner.id]?.seed ?? owner.id, ground));
          continue;
        }
        known.seen = tick;
        if (dt > 0) follow(known, owner, seconds, dt, ground);
      }
      for (const [id, dog] of dogs) if (dog.seen !== tick) dogs.delete(id);
    },
  };
}

export type CitizenDogs = ReturnType<typeof createCitizenDogs>;
