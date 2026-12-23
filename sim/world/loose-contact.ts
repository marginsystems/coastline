import { breakParameters, fixtureFrom, releaseFixture } from './detached.ts';
import { FALLEN_LOGS } from './fallen-logs.ts';
import { M } from '../dmath.ts';
import { RELEASE_MASSES, toppleSpeed, looseBox, looseShapes, looseMass, looseResting, LOOSE_PROPS, stepLooseMotion, type Knockable, type LooseMotion } from './loose-props.ts';
import { hillsHeightAt } from './mound-height.ts';
import { horizontalFootprint } from './oriented-box.ts';
import type { Push } from './push-geometry.ts';
import { onAnyRoad } from './roads.ts';
import { PLANTING } from './town-planting.ts';
import { streetPropGrade } from './sidewalk.ts';
import { shopPavingHeight } from './shopfronts.ts';
import { curbHeightAt } from './street-edge.ts';
import { parkingHeight } from './street-furniture.ts';
import { beachHeightAt, blocksNear, groundHeight, indexLoose, pushOutOfBlocks, sandSurfaceHeight, surfaceAt, type World } from './world.ts';

const CONTACT = {
  passes: 4, sleep: 0.12, transfer: 0.52, bounce: 0.16, slide: 0.9, skin: 0.001,
  maxStep: 0.095, spinDamping: 0.64, maxSteps: 8,
} as const;

function bounce(world: World, prop: Knockable, m: LooseMotion, hit: Push): void {
  const { nx, nz, loose } = hit;
  const other = loose && world.looseMotions.get(loose);
  const closing = ((other?.vx ?? 0) - m.vx) * nx + ((other?.vz ?? 0) - m.vz) * nz;
  m.x += hit.x + nx * CONTACT.skin;
  m.z += hit.z + nz * CONTACT.skin;
  if (closing <= 0) return;
  const v = closing * (1 + CONTACT.bounce);
  let loss = v;
  const source = fixtureFrom(hit);
  if (source && !m.replicated) {
    const mass = RELEASE_MASSES['kind' in source ? source.kind : 'street-lamp'];
    const share = looseMass(prop) / (looseMass(prop) + mass);
    const equivalent = closing * share * (1 + mass / LOOSE_PROPS.carMass);
    if (equivalent >= breakParameters(source).breakSpeed) {
      const released = releaseFixture(world, source, m.vx, m.vz, nx, nz, equivalent);
      const motion = world.looseMotions.get(released);
      if (motion) loss -= Math.min(loss, Math.max(0, -motion.vx * nx - motion.vz * nz));
    }
  }
  if (loose && !m.replicated) {
    const share = looseMass(prop) / (looseMass(prop) + looseMass(loose));
    const gain = v * share;
    if (gain > CONTACT.transfer || (other && !looseResting(other))) {
      loss -= gain;
      const vx = (other?.vx ?? 0) - gain * nx;
      const vz = (other?.vz ?? 0) - gain * nz;
      const topples = other?.topples || gain >= toppleSpeed(loose);
      const spin = (m.vx * nz - m.vz * nx) * LOOSE_PROPS.spinPerSpeed;
      if (other && !looseResting(other) && other.topples === topples) {
        world.looseMotions.set(loose, { ...other, replicated: false, vx, vz, revision: other.revision + 1 });
      } else {
        world.looseMotions.set(loose, {
          x: other?.x ?? loose.x, z: other?.z ?? loose.z, yaw: other?.yaw ?? loose.yaw,
          duration: other?.duration, grade: other?.grade, vx, vz, spin: Math.min(LOOSE_PROPS.maxSpin, Math.max(-LOOSE_PROPS.maxSpin, spin)),
          fallX: other?.topples ? other.fallX : -nx, fallZ: other?.topples ? other.fallZ : -nz,
          elapsed: other?.topples ? other.elapsed : 0, topples, revision: (other?.revision ?? 0) + 1,
        });
      }
    }
  }
  m.vx = (m.vx + nx * loss) * CONTACT.slide;
  m.vz = (m.vz + nz * loss) * CONTACT.slide;
  m.spin *= CONTACT.spinDamping;
  if (M.hypot(m.vx, m.vz) < CONTACT.sleep) m.vx = m.vz = m.spin = 0;
}

export function supportLoose(world: World, prop: Knockable, motion: LooseMotion) {
  const { centre } = looseBox(prop, motion);
  if (prop.kind === 'bin') {
    const dx = centre.x - prop.x, dz = centre.z - prop.z;
    const cos = M.cos(prop.yaw), sin = M.sin(prop.yaw);
    const [w, , d] = PLANTING.refusePad;
    if (Math.abs(dx * cos - dz * sin) <= w / 2 && Math.abs(dx * sin + dz * cos) <= d / 2) {
      motion.grade = prop.y;
      return;
    }
  }
  if (prop.kind === 'bin' || prop.model === 'timing-post') {
    motion.grade = streetPropGrade(world, centre.x, centre.z);
    return;
  }
  const base = groundHeight(world, centre.x, centre.z);
  const curb = curbHeightAt(world, centre.x, centre.z) || shopPavingHeight(world, centre.x, centre.z);
  motion.grade = curb > 0 ? Math.max(base, curb) : base;
  if (!curb && base >= 0 && surfaceAt(world, centre.x, centre.z) === 'sand') {
    if (base <= beachHeightAt(world, centre.x, centre.z)) motion.grade = sandSurfaceHeight(world, centre.x, centre.z);
  }
  if (prop.kind === 'loose' && prop.model === 'fallen-log') {
    const ground = hillsHeightAt(world.mounds, centre.x, centre.z);
    const sink = prop.height * FALLEN_LOGS.sinkShare;
    if (!curb && base === 0 && !onAnyRoad(world.index, centre.x, centre.z, 0)) motion.grade = ground - sink;
    else motion.grade = Math.max(motion.grade, ground - sink);
  }
  for (const i of blocksNear(world, centre.x, centre.z, 12)) {
    const lot = world.blocks[i]?.openingLot;
    if (lot) motion.grade = Math.max(motion.grade, parkingHeight(lot, centre.x, centre.z));
  }
}

function separate(world: World, prop: Knockable, motion: LooseMotion) {
  for (let pass = 0; pass < CONTACT.passes; pass++) {
    if (prop.kind === 'loose') prop.release?.update(motion);
    let hit: Push | null = null;
    for (const box of looseShapes(prop, motion)) {
      const footprint = horizontalFootprint(box);
      const { x, z, halfWidth, halfLength } = footprint;
      const contact = pushOutOfBlocks(world, x, z, M.hypot(halfWidth, halfLength), box.bounds.minY,
        box.bounds.maxY - box.bounds.minY, footprint, prop);
      if (contact && (!hit || contact.depth > hit.depth)) hit = contact;
    }
    if (!hit) break;
    bounce(world, prop, motion, hit);
  }
}

export function stepLooseContacts(world: World, dt: number) {
  const count = world.looseMotions.size;
  let advanced = 0;
  for (const [prop, m] of world.looseMotions) {
    if (advanced++ >= count) break;
    if (looseResting(m)) continue;
    const steps = Math.min(CONTACT.maxSteps, Math.max(1, Math.ceil(M.hypot(m.vx, m.vz) * dt / CONTACT.maxStep)));
    for (let i = 0; i < steps; i++) {
      stepLooseMotion(prop, m, dt / steps);
      supportLoose(world, prop, m);
      separate(world, prop, m);
      indexLoose(world, prop, m);
      if (looseResting(m)) {
        supportLoose(world, prop, m);
        break;
      }
    }
    if (prop.kind === 'loose') prop.release?.update(m);
  }
}
