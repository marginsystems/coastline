import { clamp, damp, smoothstep, wrapAngle } from '../../../sim/math.ts';
import { faceMovement, steerToward, type TurnState } from '../../../sim/world/citizen-turn.ts';
import { pushWalkerOutOfVehicles, type WalkerCircleObstacle, type WalkerVehicleObstacle } from '../../../sim/world/citizen-walk-nav.ts';
import type { CitizenPhaseKind, CitizenProfile } from '../../../sim/world/citizens.ts';
import { insideHome } from '../../../sim/world/households.ts';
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
  homeMargin: 0.47, homeSpace: 0.78, homeSpeed: 1.15,
  homePaces: [0.95, 1.35, 0.81], homeDirections: 8,
  restSeconds: 7, restSpread: 5, homeRetry: 1.25, floorLift: 0.07,
  notice: 5.8, loseInterest: 7, heightGap: 0.8,
  sightStep: 0.4, sightRadius: 0.15, sightInterval: 0.24,
  answerDelay: 0.34, alertSeconds: 2.4, coolSeconds: 14,
  barkDelay: 0.12, alertWindow: 0.38,
  separation: 1.12, chargeSpeed: 3.7, turnToward: 7.5,
  reelSeconds: 0.9, reelTo: 0.88, minTension: 0.48, relaxCutoff: 0.005,
  tensionFrom: 0.8, tensionFull: 1.48, braceRate: 7, relaxRate: 4.5,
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
  readonly home?: boolean;
  readonly alert?: boolean;
  readonly hand: { x: number; y: number; z: number };
}

interface Dog {
  breed: DogBreed;
  owner: number;
  handler: DogOwner;
  home: boolean;
  placed: boolean;
  restX: number;
  restZ: number;
  restUntil: number;
  rival: number | null;
  alertUntil: number;
  coolUntil: number;
  barkAt: number;
  alert: boolean;
  tension: number;
  focusYaw: number;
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
  readonly panicSeconds?: number;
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
  const walkers: Dog[] = [], residents = new Map<number, DogOwner[]>(), occupied: DogOwner[][] = [];
  let tick = 0, lookAt = 0;

  const fetch = (owner: DogOwner, breed: DogBreed, seed: number, ground: DogGround): Dog => {
    const sine = Math.sin(owner.yaw), cosine = Math.cos(owner.yaw);
    const x = owner.x + sine * DOG_WALK.restAhead + cosine * DOG_WALK.side, z = owner.z + cosine * DOG_WALK.restAhead - sine * DOG_WALK.side;
    return {
      breed, owner: owner.id, seed, x, y: ground.heightAt(x, z), z, yaw: owner.yaw, speed: 0, stride: 0, sit: 0, turnRate: 0, excitement: 0.5, bark: 0, still: 0,
      handler: owner, home: owner.phase === 'at-home', placed: owner.phase !== 'at-home', restX: x, restZ: z, restUntil: 0,
      rival: null, alertUntil: 0, coolUntil: 0, barkAt: 0, alert: false, tension: 0, focusYaw: 0,
      ownerX: owner.x, ownerZ: owner.z, ownerSpeed: 0, ownerYaw: owner.yaw, ownerTurn: 0, seen: tick, hand: { ...LEASH_HAND },
    };
  };

  const clearAtHome = (dog: Dog, ground: DogGround, x: number, z: number, moving = false): boolean => {
    const profile = profiles[dog.owner];
    const lot = profile && ground.world.houseLots[profile.homeLotIndex];
    if (!profile || !lot || !insideHome(lot, x, z, DOG_WALK.homeMargin)) return false;
    const tooClose = (other: DogOwner | Dog): boolean => {
      const gap = (other.x - x) ** 2 + (other.z - z) ** 2;
      return gap < DOG_WALK.homeSpace ** 2 && (!moving || gap <= (other.x - dog.x) ** 2 + (other.z - dog.z) ** 2);
    };
    for (const person of residents.get(profile.homeLotIndex) ?? []) {
      if (tooClose(person)) return false;
      const pet = dogs.get(person.id);
      if (pet && pet !== dog && pet.placed && tooClose(pet)) return false;
    }
    return !pushOutOfBlocks(ground.world, x, z, DOG_WALK.radius, dog.y + DOG_WALK.floorLift, DOG_WALK.height);
  };

  const findRestSpot = (dog: Dog, seconds: number, ground: DogGround): boolean => {
    const seed = mix(dog.seed + Math.floor(seconds / DOG_WALK.restSeconds));
    for (const distance of DOG_WALK.homePaces) {
      for (let i = 0; i < DOG_WALK.homeDirections; i++) {
        const angle = (i + seed % DOG_WALK.homeDirections) * Math.PI * 2 / DOG_WALK.homeDirections;
        const x = dog.handler.x + Math.sin(angle) * distance, z = dog.handler.z + Math.cos(angle) * distance;
        if (!clearAtHome(dog, ground, x, z)) continue;
        dog.restX = x;
        dog.restZ = z;
        dog.restUntil = seconds + DOG_WALK.restSeconds + seed % DOG_WALK.restSpread;
        return true;
      }
    }
    dog.restUntil = seconds + DOG_WALK.homeRetry;
    return false;
  };

  const restAtHome = (dog: Dog, seconds: number, dt: number, ground: DogGround): void => {
    const owner = dog.handler;
    dog.y = profiles[dog.owner]?.homeFloorY ?? ground.heightAt(dog.x, dog.z);
    const fromOwner = Math.hypot(owner.x - dog.restX, owner.z - dog.restZ);
    if (!dog.placed) {
      if (seconds < dog.restUntil || !findRestSpot(dog, seconds, ground)) return;
      dog.placed = true;
      dog.x = dog.restX;
      dog.z = dog.restZ;
      dog.yaw = Math.atan2(owner.x - dog.x, owner.z - dog.z);
    } else if (seconds >= dog.restUntil || (dog.restUntil - seconds > DOG_WALK.homeRetry && (fromOwner > DOG_WALK.leash || fromOwner < DOG_WALK.clearance))) {
      findRestSpot(dog, seconds, ground);
    }
    const dx = dog.restX - dog.x, dz = dog.restZ - dog.z, gap = Math.hypot(dx, dz);
    const walking = gap > DOG_WALK.heel;
    dog.still = walking ? 0 : dog.still + dt;
    const sit = dog.still > DOG_WALK.sitAfter;
    dog.sit = damp(dog.sit, sit ? 1 : 0, sit ? DOG_WALK.sitRate : DOG_WALK.riseRate, dt);
    const heading = walking ? Math.atan2(dx, dz) : Math.atan2(owner.x - dog.x, owner.z - dog.z);
    steerToward(dog, heading, walking ? DOG_WALK.turnRate : DOG_WALK.restTurnRate * (1 - dog.sit), dt);
    dog.turnRate = dog.turn?.rate ?? 0;
    const pace = walking ? Math.min(DOG_WALK.homeSpeed, gap * DOG_WALK.eager) * Math.max(0, Math.cos(heading - dog.yaw)) * (1 - dog.sit) : 0;
    dog.speed = damp(dog.speed, pace, DOG_WALK.acceleration, dt);
    if (dog.speed > 0.01) {
      const x = dog.x + Math.sin(dog.yaw) * dog.speed * dt, z = dog.z + Math.cos(dog.yaw) * dog.speed * dt;
      if (clearAtHome(dog, ground, x, z, true)) {
        dog.x = x;
        dog.z = z;
        dog.stride += dog.speed * dt / dogStride(dog.breed, dog.speed);
      } else {
        dog.speed = 0;
        dog.restX = dog.x;
        dog.restZ = dog.z;
        dog.restUntil = seconds + DOG_WALK.homeRetry;
      }
    }
    dog.focusYaw = clamp(wrapAngle(heading - dog.yaw), -1, 1);
    dog.bark = Math.max(0, dog.bark - dt / DOG_WALK.barkSeconds);
  };

  const canSee = (a: Dog, b: Dog, distance: number, ground: DogGround): boolean => {
    if (Math.abs(a.y - b.y) > DOG_WALK.heightGap) return false;
    const steps = Math.ceil(distance / DOG_WALK.sightStep);
    for (let i = 1; i < steps; i++) {
      const t = i / steps;
      const x = a.x + (b.x - a.x) * t, z = a.z + (b.z - a.z) * t, y = a.y + (b.y - a.y) * t;
      if (pushOutOfBlocks(ground.world, x, z, DOG_WALK.sightRadius, y + DOG_WALK.floorLift, DOG_WALK.height)) return false;
      if (pushWalkerOutOfVehicles(x, z, ground.vehicles, [], DOG_WALK.sightRadius).pushed) return false;
    }
    return true;
  };

  const challenge = (dog: Dog, rival: Dog, seconds: number, delay: number): void => {
    dog.rival = rival.owner;
    dog.alertUntil = seconds + DOG_WALK.alertSeconds;
    dog.coolUntil = dog.alertUntil + DOG_WALK.coolSeconds;
    dog.barkAt = seconds + DOG_WALK.barkDelay + delay;
  };

  const meet = (seconds: number, ground: DogGround): void => {
    if (seconds < lookAt || walkers.length < 2) return;
    lookAt = seconds + DOG_WALK.sightInterval;
    for (const dog of walkers) {
      if (dog.rival !== null && dog.rival > dog.owner) {
        const other = dogs.get(dog.rival);
        if (other?.rival === dog.owner) {
          const gap = Math.hypot(other.x - dog.x, other.z - dog.z);
          if (gap > DOG_WALK.loseInterest || !canSee(dog, other, gap, ground)) dog.rival = other.rival = null;
        }
      }
      if (seconds < dog.coolUntil || dog.handler.panicSeconds) continue;
      let closest: number = DOG_WALK.notice, rival: Dog | undefined;
      const home = profiles[dog.owner]?.homeLotIndex;
      for (const other of walkers) {
        if (other === dog || seconds < other.coolUntil || other.handler.panicSeconds) continue;
        if (home !== undefined && home >= 0 && home === profiles[other.owner]?.homeLotIndex) continue;
        const distance = Math.hypot(other.x - dog.x, other.z - dog.z);
        if (distance < closest && canSee(dog, other, distance, ground)) {
          closest = distance;
          rival = other;
        }
      }
      if (!rival) continue;
      challenge(dog, rival, seconds, 0);
      challenge(rival, dog, seconds, DOG_WALK.answerDelay);
    }
  };

  const settle = (dog: Dog, owner: DogOwner, ground: DogGround, lead: number): void => {
    const fromX = dog.x - owner.x, fromZ = dog.z - owner.z, away = Math.hypot(fromX, fromZ);
    if (away > lead) {
      dog.x = owner.x + (fromX / away) * lead;
      dog.z = owner.z + (fromZ / away) * lead;
    } else if (away < DOG_WALK.clearance && away > 1e-3) {
      dog.x = owner.x + (fromX / away) * DOG_WALK.clearance;
      dog.z = owner.z + (fromZ / away) * DOG_WALK.clearance;
    }
    if (away > DOG_WALK.leash * DOG_WALK.snagged) return;
    const clear = pushWalkerOutOfVehicles(dog.x, dog.z, ground.vehicles, ground.obstacles, DOG_WALK.radius);
    dog.x = clear.x;
    dog.z = clear.z;
    const push = pushOutOfBlocks(ground.world, dog.x, dog.z, DOG_WALK.radius, dog.y + DOG_WALK.floorLift, DOG_WALK.height);
    if (push) {
      dog.x += push.x;
      dog.z += push.z;
    }
  };

  const follow = (dog: Dog, owner: DogOwner, seconds: number, dt: number, ground: DogGround): void => {
    const rival = dog.rival === null ? undefined : dogs.get(dog.rival);
    const dx = rival ? rival.x - dog.x : 0, dz = rival ? rival.z - dog.z : 0;
    const span = Math.hypot(dx, dz);
    const alert = rival && rival.rival === dog.owner && !owner.panicSeconds && !rival.handler.panicSeconds &&
      seconds < dog.alertUntil && span < DOG_WALK.loseInterest;
    if (!alert) dog.rival = null;
    const barkAge = seconds - dog.barkAt;
    if (alert && barkAge >= 0 && !dog.alert && barkAge < DOG_WALK.alertWindow) dog.bark = 1;
    dog.alert = Boolean(alert && barkAge >= 0 && barkAge < DOG_WALK.alertWindow);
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
    const aimX = alert ? dx : gapX + paceX * lead, aimZ = alert ? dz : gapZ + paceZ * lead;
    const heading = Math.atan2(aimX, aimZ), off = wrapAngle(heading - dog.yaw);
    const forward = (gapX * paceX + gapZ * paceZ) / placeSpeed;
    const charge = Math.min(DOG_WALK.chargeSpeed, Math.sqrt(DOG_WALK.acceleration * Math.max(0, span - DOG_WALK.separation)));
    const wanted = alert ? charge : walking ? placeSpeed + clamp(forward * DOG_WALK.eager, -placeSpeed * 0.7, 3.5) : gap > DOG_WALK.heel ? 0.5 + gap * 1.4 : 0;
    const pace = clamp(wanted, 0, DOG_WALK.topSpeed) * clamp(Math.cos(off) + 0.25, alert ? 0 : 0.15, 1) * (1 - dog.sit);
    const change = DOG_WALK.acceleration * dt;
    dog.speed += clamp(pace - dog.speed, -change, change);
    dog.still = alert || walking || gap > DOG_WALK.heel * 1.4 ? 0 : dog.still + dt;
    const patience = DOG_WALK.sitAfter + (dog.seed % 5) * 0.7;
    dog.sit = damp(dog.sit, dog.still > patience ? 1 : 0, dog.still > patience ? DOG_WALK.sitRate : DOG_WALK.riseRate, dt);
    if (dog.sit < 0.002) dog.sit = 0;
    if (alert) steerToward(dog, heading, DOG_WALK.turnToward, dt);
    else if (dog.speed > 0.08) faceMovement(dog, aimX, aimZ, dt, DOG_WALK.turnRate);
    else steerToward(dog, owner.yaw, DOG_WALK.restTurnRate * (1 - dog.sit), dt);
    dog.turnRate = dog.turn?.rate ?? 0;
    const fromX = dog.x, fromZ = dog.z;
    dog.x += Math.sin(dog.yaw) * dog.speed * dt;
    dog.z += Math.cos(dog.yaw) * dog.speed * dt;
    if (alert && rival) {
      const apart = Math.hypot(rival.x - dog.x, rival.z - dog.z);
      if (apart < DOG_WALK.separation) {
        const yaw = apart > 1e-4 ? Math.atan2(rival.x - dog.x, rival.z - dog.z) : dog.yaw;
        const push = (DOG_WALK.separation - apart) * 0.5;
        dog.x -= Math.sin(yaw) * push;
        dog.z -= Math.cos(yaw) * push;
      }
    }
    const reel = alert ? 1 - smoothstep(0, DOG_WALK.reelSeconds, dog.alertUntil - seconds) : 0;
    settle(dog, owner, ground, DOG_WALK.leash - reel * (DOG_WALK.leash - DOG_WALK.reelTo));
    const travelled = Math.min(Math.hypot(dog.x - fromX, dog.z - fromZ), DOG_WALK.topSpeed * dt);
    const extension = Math.hypot(dog.x - owner.x, dog.z - owner.z);
    const tug = smoothstep(DOG_WALK.tensionFrom, DOG_WALK.tensionFull, extension);
    const pull = DOG_WALK.minTension + (1 - DOG_WALK.minTension) * tug;
    dog.tension = damp(dog.tension, alert ? pull : 0, alert ? DOG_WALK.braceRate : DOG_WALK.relaxRate, dt);
    if (!alert && dog.tension < DOG_WALK.relaxCutoff) dog.tension = 0;
    dog.focusYaw = alert ? clamp(wrapAngle(heading - dog.yaw), -1, 1) : 0;
    if (alert) dog.speed = travelled / dt;
    const retreat = alert && (dog.x - fromX) * Math.sin(dog.yaw) + (dog.z - fromZ) * Math.cos(dog.yaw) < 0;
    dog.stride += (retreat ? -travelled : travelled) / dogStride(dog.breed, dog.speed);
    dog.y = damp(dog.y, ground.heightAt(dog.x, dog.z), 16, dt);
    dog.excitement = damp(dog.excitement, alert || dog.bark > 0 ? 1 : walking ? 0.55 : 0.3, 3, dt);
    dog.bark = Math.max(0, dog.bark - dt / DOG_WALK.barkSeconds);
  };

  return {
    breedOf: (id: number): DogBreed | null => breeds[id] ?? null,
    of(id: number): CitizenDog | null {
      const dog = dogs.get(id);
      return dog?.placed ? dog : null;
    },
    bark(id: number) {
      const dog = dogs.get(id);
      if (dog) dog.bark = 1;
    },
    step(owners: Iterable<DogOwner>, seconds: number, dt: number, ground: DogGround) {
      tick++;
      walkers.length = 0;
      for (const occupants of occupied) occupants.length = 0;
      occupied.length = 0;
      for (const owner of owners) {
        const breed = breeds[owner.id];
        const home = owner.phase === 'at-home';
        const lot = profiles[owner.id]?.homeLotIndex;
        if (home) {
          if (lot === undefined || lot < 0) continue;
          let occupants = residents.get(lot);
          if (!occupants) residents.set(lot, occupants = []);
          if (occupants.length === 0) occupied.push(occupants);
          occupants.push(owner);
        }
        if (!breed || owner.inVehicle || (!home && !OUTINGS.has(owner.phase))) continue;
        const known = dogs.get(owner.id);
        if (!known || known.home !== home || Math.hypot(known.x - owner.x, known.z - owner.z) > DOG_WALK.lost) {
          dogs.set(owner.id, fetch(owner, breed, profiles[owner.id]?.seed ?? owner.id, ground));
          continue;
        }
        known.seen = tick;
        known.handler = owner;
      }
      for (const [id, dog] of dogs) {
        if (dog.seen !== tick) dogs.delete(id);
        else if (dog.home) restAtHome(dog, seconds, dt, ground);
        else walkers.push(dog);
      }
      meet(seconds, ground);
      if (dt > 0) for (const dog of walkers) follow(dog, dog.handler, seconds, dt, ground);
    },
  };
}

export type CitizenDogs = ReturnType<typeof createCitizenDogs>;
