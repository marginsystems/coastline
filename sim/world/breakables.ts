import { strikeCar, type CarState } from '../car.ts';
import { breakParameters, fixtureFrom, releaseFixture } from './detached.ts';
import { SIGN_FALL } from './beach-signs.ts';
import { LAMP_FALL } from './lamp-fall.ts';
import { knockLoose, LOOSE_PROPS, looseMass } from './loose-props.ts';
import type { Push } from './push-geometry.ts';
import type { StreetObstacle } from './street-scenery.ts';
import { SIGNAL_MAST } from './traffic-signals.ts';
import type { World } from './world.ts';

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

function knockRule(world: World, push: Push, car: CarState, closing: number): BreakRule | null {
  const prop = push.loose;
  if (!prop || closing < LOOSE_PROPS.knockSpeed) return null;
  world.looseMotions.set(prop, knockLoose(prop, car.vx, car.vz, push.nx, push.nz, closing, world.looseMotions.get(prop)));
  const share = looseMass(prop) / (LOOSE_PROPS.carMass + looseMass(prop));
  return { breakSpeed: LOOSE_PROPS.knockSpeed, retainedSpeed: 1 - share * (1 + LOOSE_PROPS.restitution), impactDamage: LOOSE_PROPS.impactDamage };
}

function breakRule(world: World, push: Push, car: CarState, closing: number): { rule: BreakRule; depenetrate: boolean } | null {
  const source = fixtureFrom(push);
  if (source) {
    const rule = breakParameters(source);
    if (closing < rule.breakSpeed) return null;
    releaseFixture(world, source, car.vx, car.vz, push.nx, push.nz, closing);
    return { rule, depenetrate: true };
  }
  const knocked = knockRule(world, push, car, closing);
  return knocked ? { rule: knocked, depenetrate: true } : null;
}

export function breakOnImpact(world: World, car: CarState, push: Push, closing: number): boolean {
  const moving = push.loose && world.looseMotions.get(push.loose);
  if (moving && (moving.vx || moving.vz)) {
    closing += moving.vx * push.nx + moving.vz * push.nz;
    if (closing <= 0) {
      car.x += push.x;
      car.z += push.z;
      return true;
    }
  }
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
