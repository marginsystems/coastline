import { strikeCar, type CarState } from '../car.ts';
import { DT } from '../clock.ts';
import { M } from '../dmath.ts';
import { clamp } from '../math.ts';
import { breakParameters, fixtureFrom, releaseFixture, type Breakaway } from './detached.ts';
import { SIGN_FALL } from './beach-signs.ts';
import { LAMP_FALL } from './lamp-fall.ts';
import { knockLoose, LOOSE_PROPS, looseMass, looseResting, RELEASE_MASSES, type Knockable, type LooseMotion } from './loose-props.ts';
import type { Push } from './push-geometry.ts';
import type { StreetObstacle } from './street-scenery.ts';
import { SIGNAL_MAST } from './traffic-signals.ts';
import { VEHICLES } from './vehicle-contact.ts';
import type { World } from './world.ts';

const CAR_HIT = {
  faceSpeed: 2,
  faceMargin: 0.3,
  faceTicks: 1.2,
  faceInset: 0.1,
  minGlance: 0.15,
} as const;

export interface BreakRule {
  readonly breakSpeed: number;
  readonly retainedSpeed: number;
  readonly impactDamage: number;
}

export type PropResponse = 'solid' | 'topples' | 'breaks' | 'knocked';

export const PROP_RESPONSE = {
  tree: 'solid',
  'building-trim': 'solid',
  fixture: 'solid',
  hydrant: 'topples',
  'beach-barrel': 'topples',
  'beach-sign': 'breaks',
  'signal-mast': 'breaks',
  bin: 'knocked',
  loose: 'knocked',
} as const satisfies Record<StreetObstacle['kind'], PropResponse>;

export type PoleKind = 'street-lamp' | 'signal-mast' | 'beach-sign';

export const POLE_BREAK = {
  get 'street-lamp'() { return LAMP_FALL; },
  get 'signal-mast'() { return SIGNAL_MAST; },
  get 'beach-sign'() { return SIGN_FALL; },
} as const satisfies Record<PoleKind, BreakRule>;

interface Contact {
  readonly nx: number;
  readonly nz: number;
  readonly depth: number;
  readonly closing: number;
  readonly offset: number;
}

function contactOn(car: CarState, push: Push, at: { readonly x: number; readonly z: number }, vx = 0, vz = 0): Contact {
  const { halfWidth, halfLength } = VEHICLES[car.structure?.kind ?? 'coupe'];
  const fx = M.sin(car.yaw), fz = M.cos(car.yaw);
  const rx = car.vx - vx, rz = car.vz - vz;
  const ahead = rx * fx + rz * fz;
  const way = ahead < 0 ? -1 : 1;
  const dx = at.x - car.x, dz = at.z - car.z;
  const gap = halfLength - (dx * fx + dz * fz) * way;
  const across = dx * fz - dz * fx;
  const enteredByBumper = Math.abs(ahead) > CAR_HIT.faceSpeed && Math.abs(push.nx * fx + push.nz * fz) < 0.7
    && Math.abs(across) < halfWidth && gap < Math.abs(ahead) * DT * CAR_HIT.faceTicks + CAR_HIT.faceMargin;
  const nx = enteredByBumper ? -fx * way : push.nx, nz = enteredByBumper ? -fz * way : push.nz;
  return {
    nx, nz, depth: enteredByBumper ? Math.max(0, gap) + CAR_HIT.faceInset : push.depth,
    closing: -(rx * nx + rz * nz),
    offset: clamp((dx * nz - dz * nx) / halfWidth, -1, 1),
  };
}

function thud(car: CarState, hit: Contact, jolt: number): void {
  strikeCar(car, Math.max(jolt, Math.min(LOOSE_PROPS.thudLimit, hit.closing * LOOSE_PROPS.thudShare)), -hit.nx, -hit.nz);
}

function glance(motion: LooseMotion, hit: Contact): void {
  const side = (Math.sign(hit.offset) || 1) * Math.max(CAR_HIT.minGlance, Math.abs(hit.offset));
  const kick = side * hit.closing * LOOSE_PROPS.glance;
  motion.vx += hit.nz * kick;
  motion.vz -= hit.nx * kick;
  const speed = M.hypot(motion.vx, motion.vz);
  if (speed <= LOOSE_PROPS.maxLaunch) return;
  motion.vx *= LOOSE_PROPS.maxLaunch / speed;
  motion.vz *= LOOSE_PROPS.maxLaunch / speed;
}

function shoveLoose(world: World, car: CarState, prop: Knockable, push: Push): boolean {
  const prior = world.looseMotions.get(prop);
  const settled = !prior || looseResting(prior);
  const hit = contactOn(car, push, prior ?? prop, prior?.vx, prior?.vz);
  const { nx, nz, closing, depth } = hit;
  const mass = looseMass(prop), carMass = VEHICLES[car.structure?.kind ?? 'coupe'].mass;
  const share = carMass / (carMass + mass);
  const yields = mass <= LOOSE_PROPS.lightMass ? LOOSE_PROPS.nudgeSpeed : LOOSE_PROPS.knockSpeed;
  if (settled && closing < yields) return false;
  const strayed = prior !== undefined
    && M.hypot(prior.x - prop.x, prior.z - prop.z) > LOOSE_PROPS.reach * prior.revision - LOOSE_PROPS.maxSlide;
  let motion = prior;
  if (closing > 0) {
    const hard = closing >= LOOSE_PROPS.knockSpeed;
    const bounce = hard ? 1 + LOOSE_PROPS.restitution : 1;
    if (!prior || settled || hard) {
      motion = knockLoose(prop, car.vx, car.vz, nx, nz, closing, prior, carMass);
      glance(motion, hit);
    } else {
      motion = prior.replicated || strayed ? { ...prior, replicated: false, revision: prior.revision + 1 } : prior;
      motion.vx -= nx * closing * share;
      motion.vz -= nz * closing * share;
      glance(motion, hit);
    }
    const lost = closing * bounce * (1 - share);
    if (hard) thud(car, hit, lost);
    car.vx += nx * lost;
    car.vz += nz * lost;
  }
  if (!motion) return false;
  motion.x -= nx * depth * share;
  motion.z -= nz * depth * share;
  if (prop.kind === 'loose') prop.release?.update(motion);
  if (motion !== prior) world.looseMotions.set(prop, motion);
  car.x += nx * depth * (1 - share);
  car.z += nz * depth * (1 - share);
  return true;
}

function snapFixture(world: World, car: CarState, source: Breakaway, push: Push): boolean {
  const rule = breakParameters(source);
  const hit = contactOn(car, push, source);
  const { nx, nz, closing, depth } = hit;
  const mass = RELEASE_MASSES['kind' in source ? source.kind : 'street-lamp'];
  if (closing < (mass <= LOOSE_PROPS.postMass ? LOOSE_PROPS.nudgeSpeed : rule.breakSpeed)) return false;
  const carMass = VEHICLES[car.structure?.kind ?? 'coupe'].mass;
  const share = carMass / (carMass + mass);
  const prop = releaseFixture(world, source, car.vx, car.vz, nx, nz, closing, carMass);
  const motion = world.looseMotions.get(prop);
  if (motion) {
    motion.x -= nx * depth * share;
    motion.z -= nz * depth * share;
    prop.release?.update(motion);
  }
  car.x += nx * depth * (1 - share);
  car.z += nz * depth * (1 - share);
  thud(car, hit, closing * rule.impactDamage);
  const lost = closing * (1 - rule.retainedSpeed);
  car.vx += nx * lost;
  car.vz += nz * lost;
  return true;
}

export function breakOnImpact(world: World, car: CarState, push: Push): boolean {
  if (push.loose) return shoveLoose(world, car, push.loose, push);
  const source = fixtureFrom(push);
  return source !== undefined && snapFixture(world, car, source, push);
}
