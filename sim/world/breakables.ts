import { strikeCar, type CarState } from '../car.ts';
import { M } from '../dmath.ts';
import { BARREL_FALL } from './beach-barrels.ts';
import { SIGN_FALL } from './beach-signs.ts';
import { BENCH_FALL } from './cafe-patio.ts';
import { HYDRANT_FALL } from './hydrant-fall.ts';
import { createLampFall, LAMP_FALL } from './lamp-fall.ts';
import { knockLoose, LOOSE_PROPS, looseMass } from './loose-props.ts';
import type { Push } from './push-geometry.ts';
import type { StreetObstacle } from './street-scenery.ts';
import { createSignalFall, SIGNAL_MAST } from './traffic-signals.ts';
import type { World } from './world.ts';

export interface BreakRule {
  readonly breakSpeed: number;
  readonly retainedSpeed: number;
  readonly impactDamage: number;
}

export type PropResponse = 'solid' | 'topples' | 'breaks' | 'knocked';

export const PROP_RESPONSE = {
  tree: 'solid',
  planter: 'solid',
  fence: 'solid',
  'building-trim': 'solid',
  fixture: 'solid',
  patio: 'topples',
  hydrant: 'topples',
  'beach-barrel': 'topples',
  'beach-sign': 'breaks',
  'signal-mast': 'breaks',
  bin: 'knocked',
  loose: 'knocked',
} as const satisfies Record<StreetObstacle['kind'], PropResponse>;

export type PoleKind = 'street-lamp' | 'signal-mast' | 'beach-sign';

export const POLE_BREAK = {
  'street-lamp': LAMP_FALL,
  'signal-mast': SIGNAL_MAST,
  'beach-sign': SIGN_FALL,
} as const satisfies Record<PoleKind, BreakRule>;

function knockRule(world: World, push: Push, car: CarState, closing: number): BreakRule | null {
  const prop = push.loose;
  if (!prop || closing < LOOSE_PROPS.knockSpeed) return null;
  world.looseMotions.set(prop, knockLoose(prop, car.vx, car.vz, push.nx, push.nz, closing, world.looseMotions.get(prop)));
  const share = looseMass(prop) / (LOOSE_PROPS.carMass + looseMass(prop));
  return { breakSpeed: LOOSE_PROPS.knockSpeed, retainedSpeed: 1 - share * (1 + LOOSE_PROPS.restitution), impactDamage: LOOSE_PROPS.impactDamage };
}

function breakRule(world: World, push: Push, car: CarState, closing: number): { rule: BreakRule; depenetrate: boolean } | null {
  if (push.sign && closing >= SIGN_FALL.breakSpeed) {
    world.signFalls.set(push.sign, { x: -push.nx, z: -push.nz, elapsed: 0 });
    return { rule: SIGN_FALL, depenetrate: true };
  }
  if (push.mast && closing >= SIGNAL_MAST.breakSpeed) {
    world.signalFalls.set(push.mast, createSignalFall(push.mast, car.vx, car.vz, closing));
    return { rule: SIGNAL_MAST, depenetrate: true };
  }
  if (push.barrel && closing >= BARREL_FALL.breakSpeed) {
    world.barrelFalls.set(push.barrel, { x: -push.nx, z: -push.nz, elapsed: 0 });
    return { rule: BARREL_FALL, depenetrate: false };
  }
  if (push.hydrant && closing >= HYDRANT_FALL.breakSpeed) {
    const speed = M.hypot(car.vx, car.vz);
    world.hydrantFalls.set(push.hydrant, { x: car.vx / speed, z: car.vz / speed, elapsed: 0 });
    return { rule: HYDRANT_FALL, depenetrate: false };
  }
  if (push.bench && closing >= BENCH_FALL.breakSpeed) {
    const direction = Math.abs(car.vz) < closing * 0.1 ? push.bench.outward : car.vz < 0 ? -1 : 1;
    world.benchFalls.set(push.bench, { direction, elapsed: 0 });
    return { rule: BENCH_FALL, depenetrate: false };
  }
  if (push.lamp && closing >= LAMP_FALL.breakSpeed) {
    world.lampFalls.set(push.lamp, createLampFall(car.vx, car.vz, closing));
    return { rule: LAMP_FALL, depenetrate: false };
  }
  const knocked = knockRule(world, push, car, closing);
  return knocked ? { rule: knocked, depenetrate: true } : null;
}

export function breakOnImpact(world: World, car: CarState, push: Push, closing: number): boolean {
  const hit = breakRule(world, push, car, closing);
  if (!hit) return false;
  if (hit.depenetrate) {
    car.x += push.x;
    car.z += push.z;
  }
  strikeCar(car, closing * hit.rule.impactDamage, -push.nx, -push.nz);
  const lost = closing * (1 - hit.rule.retainedSpeed);
  car.vx += push.nx * lost;
  car.vz += push.nz * lost;
  return true;
}
