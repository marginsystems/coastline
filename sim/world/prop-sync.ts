import { breakParameters, detach, fixtureAt } from './detached.ts';
import { applyDoorSync } from './doors.ts';
import { shatterInteriorGlass } from './interior-glass.ts';
import { applyInteriorPropSync, interiorPropResting } from './interior-prop-collide.ts';
import { supportLoose } from './loose-contact.ts';
import { M } from '../dmath.ts';
import { wrapAngle } from '../math.ts';
import { looseResting, LOOSE_PROPS, type Knockable, type LooseMotion } from './loose-props.ts';
import type { StreetObstacle } from './street-scenery.ts';
import type { TownLamp } from './town-fixtures.ts';
import { indexLoose, type World } from './world.ts';

export const PROP_SYNC = {
  precision: 1000,
  maxRevision: 1000000,
  maxSkip: 8,
  worldReach: 3000,
  maxSeconds: 600,
  maxImpact: 110,
  maxRate: 10,
  maxContactTime: 5,
  maxSpin: LOOSE_PROPS.maxSpin,
  maxLaunch: LOOSE_PROPS.maxLaunch,
  reach: LOOSE_PROPS.reach,
  senderReach: 60,
} as const;

export const PROP_CLASSES = ['lamp', 'mast', 'sign', 'barrel', 'hydrant', 'retired', 'loose', 'released', 'door', 'glass', 'iprop'] as const;

export type PropClass = typeof PROP_CLASSES[number];

export type PropState =
  | { readonly c: 'lamp'; readonly i: number; readonly x: number; readonly z: number; readonly rate: number; readonly contactTime: number; readonly t: number }
  | { readonly c: 'mast'; readonly i: number; readonly x: number; readonly z: number; readonly rate: number; readonly contactTime: number; readonly twist: number; readonly t: number }
  | { readonly c: 'sign' | 'barrel' | 'hydrant'; readonly i: number; readonly x: number; readonly z: number; readonly t: number }
  | { readonly c: 'door'; readonly i: number; readonly open: boolean; readonly shattered?: boolean; readonly revision: number }
  | { readonly c: 'glass'; readonly i: number }
  | {
      readonly c: 'iprop'; readonly i: number;
      readonly x: number; readonly y: number; readonly z: number; readonly yaw: number;
      readonly vx: number; readonly vy: number; readonly vz: number;
      readonly broken: boolean; readonly exploded: boolean; readonly revision: number;
    }
  | (({ readonly c: 'loose' } | { readonly c: 'released'; readonly impact: number }) & {
      readonly i: number; readonly x: number; readonly z: number; readonly yaw: number;
      readonly vx: number; readonly vz: number; readonly spin: number; readonly fallX: number; readonly fallZ: number;
      readonly topples: boolean; readonly revision: number; readonly t: number;
    });

interface PropIndex {
  readonly obstacleIds: ReadonlyMap<StreetObstacle, number>;
  readonly lampIds: ReadonlyMap<TownLamp, number>;
  readonly layout: string;
}

const indexes = new WeakMap<World, PropIndex>();

function propIndex(world: World): PropIndex {
  const cached = indexes.get(world);
  if (cached) return cached;
  const obstacleIds = new Map<StreetObstacle, number>();
  const counts = new Map<string, number>();
  world.scenery.obstacles.forEach((obstacle, i) => {
    if (!obstacleIds.has(obstacle)) obstacleIds.set(obstacle, i);
    counts.set(obstacle.kind, (counts.get(obstacle.kind) ?? 0) + 1);
  });
  const lampIds = new Map<TownLamp, number>();
  world.lampPosts.forEach((lamp, i) => lampIds.set(lamp, i));
  const layout = [
    `lamp${world.lampPosts.length}`,
    ...Array.from(counts, ([kind, n]) => `${kind}${n}`),
    `door${world.doors.defs.length}`,
    `glass${world.interiorGlass.panes.length}`,
    `iprop${world.interiorProps.defs.length}`,
  ].join('.');
  const built: PropIndex = { obstacleIds, lampIds, layout };
  indexes.set(world, built);
  return built;
}

export function propLayout(world: World): string {
  return propIndex(world).layout;
}

function fin(value: number): number {
  const rounded = Math.round(value * PROP_SYNC.precision);
  return rounded === 0 ? 0 : rounded / PROP_SYNC.precision;
}
const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

function unit(x: number, z: number): { readonly x: number; readonly z: number } | null {
  const length = M.hypot(x, z);
  return length > 1e-6 ? { x: x / length, z: z / length } : null;
}

interface PropEntry {
  readonly prop: object;
  readonly fall: object;
  readonly motion?: LooseMotion;
  readonly state: () => PropState | null;
}

function propEntries(world: World): PropEntry[] {
  const index = propIndex(world);
  const out: PropEntry[] = [];
  for (const [lamp, f] of world.lampFalls) out.push({ prop: lamp, fall: f, state: () => {
    if (f.slide) return null;
    const i = index.lampIds.get(lamp);
    return i === undefined ? null : { c: 'lamp', i, x: f.x, z: f.z, rate: f.rate, contactTime: f.contactTime, t: f.seconds };
  } });
  for (const [mast, f] of world.signalFalls) out.push({ prop: mast, fall: f, state: () => {
    if (f.slide) return null;
    const i = index.obstacleIds.get(mast);
    return i === undefined ? null : { c: 'mast', i, x: f.x, z: f.z, rate: f.rate, contactTime: f.contactTime, twist: f.twist, t: f.seconds };
  } });
  const simple = [['sign', world.signFalls], ['barrel', world.barrelFalls], ['hydrant', world.hydrantFalls]] as const;
  for (const [c, falls] of simple) {
    for (const [prop, f] of falls) out.push({ prop, fall: f, state: () => {
      if (f.slide) return null;
      const i = index.obstacleIds.get(prop);
      return i === undefined ? null : { c, i, x: f.x, z: f.z, t: f.elapsed };
    } });
  }
  for (const [prop, m] of world.looseMotions) out.push({ prop, fall: m, motion: m, state: () => {
    const release = prop.kind === 'loose' ? prop.release : undefined;
    if (!release) {
      const i = index.obstacleIds.get(prop);
      return i === undefined ? null : looseState(i, m);
    }
    const { source, impact } = release;
    const lamp = !('kind' in source) ? index.lampIds.get(source) : undefined;
    const i = 'kind' in source ? index.obstacleIds.get(source) : lamp === undefined ? undefined : world.scenery.obstacles.length + lamp;
    if (i === undefined) return null;
    return { ...looseState(i, m), c: 'released', impact };
  } });
  return out;
}

export function readPropStates(world: World): PropState[] {
  const out: PropState[] = [];
  for (const entry of propEntries(world)) {
    const state = entry.state();
    if (state) out.push(state);
  }
  for (const i of world.doors.touchedIds) {
    const def = world.doors.defs[i];
    const state = world.doors.states[i];
    if (!def || !state || def.kind === 'elevator' || state.revision <= 0) continue;
    out.push({ c: 'door', i, open: state.targetOpen, ...(state.shattered ? { shattered: true } : {}), revision: state.revision });
  }
  for (const i of world.interiorGlass.brokenIds) {
    if (world.interiorGlass.panes[i]) out.push({ c: 'glass', i });
  }
  for (const i of world.interiorProps.touchedIds) {
    const def = world.interiorProps.defs[i];
    const st = world.interiorProps.states[i];
    if (!def || !st || st.revision <= 0) continue;
    out.push({
      c: 'iprop', i,
      x: st.x, y: st.y, z: st.z, yaw: wrapAngle(st.yaw),
      vx: st.vx, vy: st.vy, vz: st.vz,
      broken: st.broken, exploded: st.exploded, revision: st.revision,
    });
  }
  return out;
}

function looseState(i: number, m: LooseMotion): Extract<PropState, { c: 'loose' }> {
  return { c: 'loose', i, x: m.x, z: m.z, yaw: m.yaw, vx: m.vx, vz: m.vz, spin: m.spin, fallX: m.fallX, fallZ: m.fallZ, topples: m.topples, revision: m.revision, t: m.elapsed };
}

export function propAnchor(world: World, state: PropState): { readonly x: number; readonly z: number } | null {
  if (state.c === 'lamp') return world.lampPosts[state.i] ?? null;
  if (state.c === 'door') return world.doors.defs[state.i] ?? null;
  if (state.c === 'glass') return world.interiorGlass.panes[state.i] ?? null;
  if (state.c === 'iprop') return world.interiorProps.states[state.i] ?? null;
  if (state.c === 'released') {
    const source = fixtureAt(world, state.i);
    if (!source) return null;
    const prop = world.released.get(source);
    return prop ? world.looseMotions.get(prop) ?? source : source;
  }
  const obstacle = world.scenery.obstacles[state.i];
  if (state.c === 'loose' && (obstacle?.kind === 'loose' || obstacle?.kind === 'bin')) return world.looseMotions.get(obstacle) ?? obstacle;
  return obstacle ?? null;
}

function knockable(obstacle: StreetObstacle | undefined): Knockable | null {
  return obstacle && (obstacle.kind === 'loose' || obstacle.kind === 'bin') ? obstacle : null;
}

export function motionRevision(world: World, state: PropState): number {
  if (state.c === 'door') return world.doors.states[state.i]?.revision ?? 0;
  if (state.c === 'iprop') return world.interiorProps.states[state.i]?.revision ?? 0;
  const source = state.c === 'released' && fixtureAt(world, state.i);
  const body = source ? world.released.get(source) : knockable(world.scenery.obstacles[state.i]);
  return body ? world.looseMotions.get(body)?.revision ?? 0 : 0;
}

function placeProp(world: World, state: PropState, settling?: WeakSet<object>): readonly [object, object] | null {
  if (state.c === 'lamp') {
    const lamp = world.lampPosts[state.i];
    if (!lamp || world.lampFalls.has(lamp)) return null;
    const fall = { x: state.x, z: state.z, rate: state.rate, contactTime: state.contactTime, seconds: state.t };
    world.lampFalls.set(lamp, fall);
    return [lamp, fall];
  }
  const obstacle = world.scenery.obstacles[state.i];
  if (state.c === 'mast') {
    if (obstacle?.kind !== 'signal-mast' || world.signalFalls.has(obstacle)) return null;
    const fall = { x: state.x, z: state.z, rate: state.rate, contactTime: state.contactTime, twist: state.twist, seconds: state.t };
    world.signalFalls.set(obstacle, fall);
    return [obstacle, fall];
  }
  if (state.c === 'sign') {
    if (obstacle?.kind !== 'beach-sign' || world.signFalls.has(obstacle)) return null;
    const fall = { x: state.x, z: state.z, elapsed: state.t };
    world.signFalls.set(obstacle, fall);
    return [obstacle, fall];
  }
  if (state.c === 'barrel') {
    if (obstacle?.kind !== 'beach-barrel' || world.barrelFalls.has(obstacle)) return null;
    const fall = { x: state.x, z: state.z, elapsed: state.t };
    world.barrelFalls.set(obstacle, fall);
    return [obstacle, fall];
  }
  if (state.c === 'hydrant') {
    if (obstacle?.kind !== 'hydrant' || world.hydrantFalls.has(obstacle)) return null;
    const fall = { x: state.x, z: state.z, elapsed: state.t };
    world.hydrantFalls.set(obstacle, fall);
    return [obstacle, fall];
  }
  if (state.c !== 'loose' && state.c !== 'released') return null;
  const source = state.c === 'released' && fixtureAt(world, state.i);
  const prop = state.c === 'released' ? source && detach(world, source, state.fallX, state.fallZ, state.impact) : knockable(obstacle);
  if (!prop) return null;
  const current = world.looseMotions.get(prop);
  if (current && current.revision > state.revision) return null;
  const fall = {
    replicated: settling !== undefined,
    duration: prop.kind === 'loose' ? prop.release?.duration : undefined,
    x: state.x, z: state.z, yaw: state.yaw, vx: state.vx, vz: state.vz, spin: state.spin,
    fallX: state.fallX, fallZ: state.fallZ, topples: state.topples, elapsed: state.t, revision: state.revision,
  };
  if (current?.revision === state.revision && (!settling?.has(current) || !looseResting(fall))) return null;
  if (!looseResting(fall)) settling?.add(fall);
  supportLoose(world, prop, fall);
  if (prop.kind === 'loose') prop.release?.update(fall);
  indexLoose(world, prop, fall);
  world.looseMotions.set(prop, fall);
  return [prop, fall];
}

export function applyPropState(world: World, state: PropState, snap = false): boolean {
  if (state.c === 'door') return applyDoorSync(world.doors, state.i, state.open, state.revision, snap, Boolean(state.shattered));
  if (state.c === 'glass') return shatterInteriorGlass(world.interiorGlass, state.i);
  if (state.c === 'iprop') return applyInteriorPropSync(world.interiorProps, state.i, state, snap);
  return placeProp(world, state) !== null;
}

export function encodePropState(s: PropState): number[] {
  const code = PROP_CLASSES.indexOf(s.c);
  if (s.c === 'door') return [code, s.i, s.shattered ? 2 : s.open ? 1 : 0, s.revision];
  if (s.c === 'glass') return [code, s.i];
  if (s.c === 'iprop') {
    const rev = Math.min(PROP_SYNC.maxRevision, Math.max(1, Math.floor(s.revision)));
    const flags = (rev - 1) * 4 + (s.exploded ? 2 : s.broken ? 1 : 0);
    return [code, s.i, fin(s.x), fin(s.y), fin(s.z), fin(wrapAngle(s.yaw)), fin(s.vx), fin(s.vy), fin(s.vz), flags];
  }
  if (s.c === 'lamp') return [code, s.i, fin(s.x), fin(s.z), fin(s.rate), fin(s.contactTime), fin(s.t)];
  if (s.c === 'mast') return [code, s.i, fin(s.x), fin(s.z), fin(s.rate), fin(s.contactTime), fin(s.twist), fin(s.t)];
  if (s.c === 'loose' || s.c === 'released') return [code, s.i, fin(s.x), fin(s.z), fin(s.c === 'released' ? s.impact : s.yaw), fin(s.vx), fin(s.vz), fin(s.spin), fin(s.fallX), fin(s.fallZ), 2 * (s.revision - 1) + Number(s.topples), fin(s.t)];
  return [code, s.i, fin(s.x), fin(s.z), fin(s.t)];
}

export function decodePropState(world: World, raw: unknown): PropState | null {
  if (!Array.isArray(raw) || raw.length > 12) return null;
  const nums: number[] = [];
  for (const v of raw) {
    if (typeof v !== 'number' || !Number.isFinite(v)) return null;
    nums.push(v);
  }
  const at = (k: number): number => nums[k] ?? 0;
  const c = PROP_CLASSES[at(0)];
  const i = at(1);
  if (c === undefined || c === 'retired' || !Number.isInteger(i) || i < 0) return null;
  if (c === 'door') {
    const def = world.doors.defs[i];
    const open = at(2);
    const revision = at(3);
    if (
      nums.length !== 4
      || !def
      || def.kind === 'elevator'
      || (open !== 0 && open !== 1 && !(open === 2 && def.style === 'glass'))
      || !Number.isSafeInteger(revision)
      || revision < 1
      || revision > PROP_SYNC.maxRevision
    ) return null;
    return { c, i, open: open !== 0, ...(open === 2 ? { shattered: true } : {}), revision };
  }
  if (c === 'glass') {
    return nums.length === 2 && world.interiorGlass.panes[i] ? { c, i } : null;
  }
  if (c === 'iprop') {
    const def = world.interiorProps.defs[i];
    const flags = at(9);
    if (nums.length !== 10 || !def || !Number.isSafeInteger(flags) || flags < 0 || flags >= PROP_SYNC.maxRevision * 4) return null;
    const status = flags % 4;
    if (status > 2) return null;
    const exploded = status === 2;
    const broken = status >= 1;
    if (exploded && def.behavior !== 'explosive') return null;
    const revision = 1 + Math.floor(flags / 4);
    const dx = at(2) - def.spawnX;
    const dz = at(4) - def.spawnZ;
    const away = M.hypot(dx, dz);
    const limit = Math.min(PROP_SYNC.reach * revision, PROP_SYNC.worldReach);
    const keep = away > limit ? limit / away : 1;
    const hSpeed = M.hypot(at(6), at(8));
    const slow = hSpeed > PROP_SYNC.maxLaunch ? PROP_SYNC.maxLaunch / hSpeed : 1;
    return {
      c,
      i,
      x: def.spawnX + dx * keep,
      y: clamp(at(3), def.floorY, def.floorY + 3.5),
      z: def.spawnZ + dz * keep,
      yaw: wrapAngle(at(5)),
      vx: exploded ? 0 : at(6) * slow,
      vy: exploded ? 0 : clamp(at(7), -20, 20),
      vz: exploded ? 0 : at(8) * slow,
      broken,
      exploded,
      revision,
    };
  }
  const t = clamp(nums[nums.length - 1] ?? 0, 0, PROP_SYNC.maxSeconds);
  if (c === 'lamp' ? i >= world.lampPosts.length : c === 'released' ? !fixtureAt(world, i) : !world.scenery.obstacles[i]) return null;
  const kind = world.scenery.obstacles[i]?.kind;
  const direction = unit(at(2), at(3));
  if (c === 'lamp' || c === 'mast') {
    if (nums.length !== (c === 'lamp' ? 7 : 8) || !direction || (c === 'mast' && kind !== 'signal-mast')) return null;
    const rate = clamp(at(4), 0, PROP_SYNC.maxRate);
    const contactTime = clamp(at(5), 0, PROP_SYNC.maxContactTime);
    return c === 'lamp'
      ? { c, i, x: direction.x, z: direction.z, rate, contactTime, t }
      : { c, i, x: direction.x, z: direction.z, rate, contactTime, twist: clamp(at(6), -M.PI / 2, M.PI / 2), t };
  }
  if (c === 'loose' || c === 'released') {
    const source = c === 'released' && fixtureAt(world, i);
    const prop = source || knockable(world.scenery.obstacles[i]);
    const fall = unit(at(8), at(9));
    const flags = at(10);
    if (!Number.isSafeInteger(flags) || flags < 0 || flags >= PROP_SYNC.maxRevision * 2) return null;
    if (nums.length !== 12 || !prop || !fall) return null;
    const dx = at(2) - prop.x, dz = at(3) - prop.z;
    const away = M.hypot(dx, dz);
    const revision = 1 + Math.floor(flags / 2);
    const limit = Math.min(PROP_SYNC.reach * revision, PROP_SYNC.worldReach);
    const keep = away > limit ? limit / away : 1;
    const speed = M.hypot(at(5), at(6));
    const slow = speed > PROP_SYNC.maxLaunch ? PROP_SYNC.maxLaunch / speed : 1;
    const pose = {
      i, x: prop.x + dx * keep, z: prop.z + dz * keep, yaw: at(4), vx: at(5) * slow, vz: at(6) * slow,
      spin: clamp(at(7), -PROP_SYNC.maxSpin, PROP_SYNC.maxSpin), fallX: fall.x, fallZ: fall.z, topples: flags % 2 === 1, revision, t,
    };
    if (c === 'loose') return { c, ...pose };
    if (!source || !pose.topples) return null;
    const impact = clamp(at(4), breakParameters(source).breakSpeed, PROP_SYNC.maxImpact);
    return { c, ...pose, yaw: source.yaw, impact };
  }
  const expected = c === 'sign' ? 'beach-sign' : c === 'barrel' ? 'beach-barrel' : 'hydrant';
  if (nums.length !== 5 || kind !== expected || !direction) return null;
  return { c, i, x: direction.x, z: direction.z, t };
}

export interface PropTracker {
  changes(): PropState[];
  apply(state: PropState, snap?: boolean): boolean;
}

export function createPropTracker(world: World): PropTracker {
  const seen = new Map<object, object>();
  const seenDoors = new Map<number, number>();
  const seenGlass = new Set<number>(world.interiorGlass.brokenIds);
  const seenIprops = new Map<number, number>();
  const doorStamp = (revision: number, open: boolean, shattered?: boolean): number => revision * 4 + (shattered ? 2 : open ? 1 : 0);
  const ipropStamp = (revision: number, broken: boolean, exploded: boolean, resting: boolean): number =>
    revision * 8 + (exploded ? 4 : broken ? 2 : 0) + (resting ? 1 : 0);
  const local = new WeakSet<LooseMotion>();
  const settling = new WeakSet<object>();
  for (const entry of propEntries(world)) seen.set(entry.prop, entry.fall);
  for (let i = 0; i < world.doors.defs.length; i++) {
    const def = world.doors.defs[i];
    const state = world.doors.states[i];
    if (def && state && def.kind !== 'elevator' && state.revision > 0) {
      seenDoors.set(i, doorStamp(state.revision, state.targetOpen, state.shattered));
    }
  }
  for (const i of world.interiorProps.touchedIds) {
    const st = world.interiorProps.states[i];
    if (st && st.revision > 0) {
      seenIprops.set(i, ipropStamp(st.revision, st.broken, st.exploded, interiorPropResting(st)));
    }
  }
  let seenDoorRevisionVersion = world.doors.revisionVersion;
  let seenGlassVersion = world.interiorGlass.version;
  let seenIpropRevisionVersion = world.interiorProps.revisionVersion;
  return {
    changes() {
      const fresh: PropState[] = [];
      for (const entry of propEntries(world)) {
        const motion = entry.motion;
        if (seen.get(entry.prop) === entry.fall) {
          if (!motion || !local.has(motion) || !looseResting(motion)) continue;
          local.delete(motion);
        }
        seen.set(entry.prop, entry.fall);
        const state = entry.state();
        if (motion && !looseResting(motion)) local.add(motion);
        if (state) fresh.push(state);
      }
      if (world.doors.revisionVersion !== seenDoorRevisionVersion) {
        seenDoorRevisionVersion = world.doors.revisionVersion;
        for (const i of world.doors.touchedIds) {
          const def = world.doors.defs[i];
          const state = world.doors.states[i];
          if (!def || !state || def.kind === 'elevator' || state.revision <= 0) continue;
          const stamp = doorStamp(state.revision, state.targetOpen, state.shattered);
          if (seenDoors.get(i) === stamp) continue;
          seenDoors.set(i, stamp);
          fresh.push({ c: 'door', i, open: state.targetOpen, ...(state.shattered ? { shattered: true } : {}), revision: state.revision });
        }
      }
      if (world.interiorGlass.version !== seenGlassVersion) {
        seenGlassVersion = world.interiorGlass.version;
        for (const i of world.interiorGlass.brokenIds) {
          if (seenGlass.has(i) || !world.interiorGlass.panes[i]) continue;
          seenGlass.add(i);
          fresh.push({ c: 'glass', i });
        }
      }
      if (world.interiorProps.revisionVersion !== seenIpropRevisionVersion) {
        seenIpropRevisionVersion = world.interiorProps.revisionVersion;
        for (const i of world.interiorProps.touchedIds) {
          const def = world.interiorProps.defs[i];
          const st = world.interiorProps.states[i];
          if (!def || !st || st.revision <= 0 || st.replicated) continue;
          const stamp = ipropStamp(st.revision, st.broken, st.exploded, interiorPropResting(st));
          if (seenIprops.get(i) === stamp) continue;
          seenIprops.set(i, stamp);
          fresh.push({
            c: 'iprop', i,
            x: st.x, y: st.y, z: st.z, yaw: wrapAngle(st.yaw),
            vx: st.vx, vy: st.vy, vz: st.vz,
            broken: st.broken, exploded: st.exploded, revision: st.revision,
          });
        }
      }
      return fresh;
    },
    apply(state, snap = false) {
      if (state.c === 'door') {
        const applied = applyDoorSync(world.doors, state.i, state.open, state.revision, snap, Boolean(state.shattered));
        if (applied) seenDoors.set(state.i, doorStamp(state.revision, state.open, state.shattered));
        return applied;
      }
      if (state.c === 'glass') {
        const applied = shatterInteriorGlass(world.interiorGlass, state.i);
        if (applied) seenGlass.add(state.i);
        return applied;
      }
      if (state.c === 'iprop') {
        const applied = applyInteriorPropSync(world.interiorProps, state.i, state, snap);
        if (applied) {
          const st = world.interiorProps.states[state.i];
          if (st) seenIprops.set(state.i, ipropStamp(st.revision, st.broken, st.exploded, interiorPropResting(st)));
        }
        return applied;
      }
      const placed = placeProp(world, state, settling);
      if (placed) seen.set(placed[0], placed[1]);
      return placed !== null;
    },
  };
}
