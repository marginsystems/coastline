import { M } from '../dmath.ts';
import { BARREL_FALL, fallenBarrelPose, type BeachBarrel } from './beach-barrels.ts';
import { SIGN_FALL, beachSignBoxes, type BeachSign } from './beach-signs.ts';
import { HYDRANT_FALL, fallenHydrantPose } from './hydrant-fall.ts';
import { createLampFall, LAMP_FALL, lampBoxes } from './lamp-fall.ts';
import { knockLoose, LOOSE_PROPS, type RELEASE_MASSES, type LooseMotion, type LooseProp } from './loose-props.ts';
import { orientedBox, type OrientedBox } from './oriented-box.ts';
import type { Push } from './push-geometry.ts';
import type { Hydrant } from './street-scenery.ts';
import { TOWN_LAMPS, type TownLamp } from './town-fixtures.ts';
import { createSignalFall, SIGNAL_MAST, signalBoxes, type SignalMast } from './traffic-signals.ts';
import type { World } from './world.ts';

export const DETACHED = {
  speeds: { 'street-lamp': 0.45, 'signal-mast': 0.38, 'beach-barrel': 1, hydrant: 0.8, 'beach-sign': 1 },
  shaft: 0.055, reach: 15,
} as const;

export type Breakaway = BeachBarrel | Hydrant | BeachSign | SignalMast | TownLamp;

export interface Slide {
  x: number;
  y: number;
  z: number;
  stamp: number;
}

export interface Release {
  readonly source: Breakaway;
  readonly impact: number;
  readonly duration: number;
  readonly shapes: () => OrientedBox[];
  readonly update: (m: LooseMotion) => void;
}

export function fixtureAt(world: World, i: number): Breakaway | undefined {
  if (i >= world.scenery.obstacles.length) return world.lampPosts[i - world.scenery.obstacles.length];
  const item = world.scenery.obstacles[i];
  switch (item?.kind) {
    case 'signal-mast': case 'beach-sign': case 'beach-barrel': case 'hydrant': return item;
    default: return undefined;
  }
}

export const fixtureFrom = (hit: Push) => hit.lamp ?? hit.mast ?? hit.barrel ?? hit.sign ?? hit.hydrant;

export function breakParameters(source: Breakaway) {
  if (!('kind' in source)) return LAMP_FALL;
  switch (source.kind) {
    case 'signal-mast': return SIGNAL_MAST;
    case 'beach-sign': return SIGN_FALL;
    case 'beach-barrel': return BARREL_FALL;
    case 'hydrant': return HYDRANT_FALL;
  }
}

export function detach(world: World, source: Breakaway, dx: number, dz: number, impact: number): LooseProp {
  const existing = world.released.get(source);
  if (existing) return existing;
  const { x, z, yaw } = source;
  const y = 'kind' in source ? source.y : source.base;
  const slide = { x, y, z, stamp: -1 };
  const body = (model: keyof typeof RELEASE_MASSES, halfWidth: number, halfLength: number, height: number,
    duration: number, shapes: Release['shapes'], time: (elapsed: number) => void): LooseProp => {
    function update(m: LooseMotion) {
      time(Math.min(m.elapsed, duration));
      slide.x = m.x;
      slide.y = m.grade ?? y;
      slide.z = m.z;
      slide.stamp--;
    }
    const prop: LooseProp = {
      kind: 'loose', model, x, y, z, yaw, height, halfWidth, halfLength,
      release: { source, impact, duration, shapes, update },
    };
    world.released.set(source, prop);
    return prop;
  };
  if (!('kind' in source)) {
    const fall = { ...createLampFall(dx, dz, impact), slide };
    world.lampFalls.set(source, fall);
    return body('street-lamp', TOWN_LAMPS.postWidth / 2, TOWN_LAMPS.postWidth / 2, TOWN_LAMPS.height,
      fall.contactTime + LAMP_FALL.settlingSeconds, () => lampBoxes(source, fall), (t) => { fall.seconds = t; });
  }
  if (source.kind === 'signal-mast') {
    const fall = { ...createSignalFall(source, dx, dz, impact), slide };
    world.signalFalls.set(source, fall);
    return body(source.kind, SIGNAL_MAST.postWidth / 2, SIGNAL_MAST.postWidth / 2, source.height,
      fall.contactTime + LAMP_FALL.settlingSeconds, () => signalBoxes(source, fall).slice(1), (t) => { fall.seconds = t; });
  }
  const fall = { x: dx, z: dz, elapsed: 0, slide };
  const time = (t: number) => { fall.elapsed = t; };
  if (source.kind === 'beach-sign') {
    world.signFalls.set(source, fall);
    return body(source.kind, DETACHED.shaft, DETACHED.shaft, source.height, SIGN_FALL.seconds, () => beachSignBoxes(source, world.signFalls.get(source)), time);
  }
  if (source.kind === 'beach-barrel') {
    world.barrelFalls.set(source, fall);
    return body(source.kind, source.radius, source.radius, source.height, BARREL_FALL.seconds, () => {
      const { centre, rotation } = fallenBarrelPose(source, fall);
      return [orientedBox(centre, rotation, source.radius, source.height / 2, source.radius)];
    }, time);
  }
  world.hydrantFalls.set(source, fall);
  return body(source.kind, source.halfWidth, source.halfLength, source.height, HYDRANT_FALL.seconds, () => {
    const { centre, rotation } = fallenHydrantPose(source, fall);
    return [orientedBox(centre, rotation, source.halfWidth, source.height / 2, source.halfLength)];
  }, time);
}

export function releaseFixture(world: World, source: Breakaway, vx: number, vz: number, nx: number, nz: number, closing: number, strikerMass: number = LOOSE_PROPS.carMass) {
  const speed = M.hypot(vx, vz);
  const axial = 'kind' in source && (source.kind === 'beach-sign' || source.kind === 'beach-barrel');
  const x = axial || !speed ? -nx : vx / speed, z = axial || !speed ? -nz : vz / speed;
  const model = 'kind' in source ? source.kind : 'street-lamp';
  const prop = detach(world, source, x, z, closing);
  const prior = world.looseMotions.get(prop);
  const m = knockLoose(prop, vx, vz, nx, nz, closing, prior, strikerMass);
  if (prior) {
    world.looseMotions.set(prop, m);
    prop.release?.update(m);
    return prop;
  }
  const share = DETACHED.speeds[model];
  const motion = { ...m, topples: true, fallX: x, fallZ: z, vx: m.vx * share, vz: m.vz * share };
  world.looseMotions.set(prop, motion);
  prop.release?.update(motion);
  return prop;
}
