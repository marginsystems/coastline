import { M } from './dmath.ts';
import { lerp } from './math.ts';
import { MOVE } from './player.ts';
import { carLocalToWorld, type Vehicle } from './vehicles.ts';
import { VEHICLES } from './world/vehicle-contact.ts';
import { WORLD_PHYS, type World } from './world.ts';

const ROUTE = {
  stride: 0.12,
  clearance: 0.16,
  wideClearance: 1.1,
  probeLift: 0.08,
  cornerTrim: 0.32,
  bladeFront: 1.12,
  bladeBack: 0.14,
  bladeWidth: 2.38,
  epsilon: 0.0001,
} as const;

export type StepPoint = { readonly x: number; readonly z: number };

export function span(a: StepPoint, b: StepPoint): number {
  return M.hypot(b.x - a.x, b.z - a.z);
}

function along(a: StepPoint, b: StepPoint, u: number): StepPoint {
  return { x: lerp(a.x, b.x, u), z: lerp(a.z, b.z, u) };
}

export function walkable(world: World, cars: readonly Vehicle[], a: StepPoint, b: StepPoint): boolean {
  const steps = Math.max(1, Math.ceil(span(a, b) / ROUTE.stride));
  let floor = world.groundAt(a.x, a.z);
  for (let i = 1; i <= steps; i++) {
    const x = lerp(a.x, b.x, i / steps), z = lerp(a.z, b.z, i / steps);
    const y = world.groundAt(x, z);
    if (Math.abs(y - floor) > MOVE.stepHeight || world.isDeepWater(x, z)
      || world.blockedAt(x, y + ROUTE.probeLift, z, MOVE.standHeight)) return false;
    floor = y;
    for (const v of cars) {
      const dx = x - v.car.x, dz = z - v.car.z;
      const spec = VEHICLES[v.kind];
      const r = WORLD_PHYS.playerRadius - ROUTE.epsilon;
      if (Math.abs(dx) + Math.abs(dz) > 2 * (spec.halfLength + r)
        || v.air.y + spec.height <= y || v.air.y > y + MOVE.standHeight) continue;
      const c = M.cos(v.car.yaw), s = M.sin(v.car.yaw);
      const side = dx * c - dz * s, forward = dz * c + dx * s;
      if (Math.abs(side) < spec.halfWidth + r && Math.abs(forward) < spec.halfLength + r) return false;
      if (v.doorHold > 0 && side > 0 && side < ROUTE.bladeWidth && forward > ROUTE.bladeBack && forward < ROUTE.bladeFront) return false;
    }
  }
  return true;
}

export function doorRoute(start: StepPoint, door: StepPoint, car: Vehicle, cars: readonly Vehicle[], world: World): StepPoint[] | null {
  const allCars = cars.includes(car) ? cars : [...cars, car];
  const clear = (a: StepPoint, b: StepPoint) => walkable(world, allCars, a, b);
  if (clear(start, door)) return [door];
  if (!clear(door, door)) return null;
  const spec = VEHICLES[car.kind];
  const nodes: StepPoint[] = [door];
  for (const extra of [ROUTE.clearance, ROUTE.wideClearance]) {
    const x = spec.halfWidth + WORLD_PHYS.playerRadius + extra;
    const z = spec.halfLength + WORLD_PHYS.playerRadius + extra;
    for (const sign of [-1, 1]) {
      for (const localZ of [-z, 0, z]) {
        const pt = carLocalToWorld(car.car, car.air.y, sign * x, 0, localZ);
        if (clear(pt, pt)) nodes.push(pt);
      }
    }
  }
  return guidedRoute(start, door, nodes, clear);
}

export function guidedRoute(start: StepPoint, door: StepPoint, nodes: StepPoint[], clear: (a: StepPoint, b: StepPoint) => boolean): StepPoint[] | null {
  const frontier = [{ point: start, path: [] as StepPoint[], dist: 0 }];
  const seen = new Set<StepPoint>();
  const best = new Map<StepPoint, number>([[start, 0]]);
  const ids = new Map<StepPoint, number>([[start, 0]]);
  for (let i = 0; i < nodes.length; i++) {
    const pt = nodes[i];
    if (pt && !ids.has(pt)) ids.set(pt, ids.size);
  }
  const edgeCache = new Map<number, boolean>();
  const stride = ids.size + 1;
  const isClear = (a: StepPoint, b: StepPoint): boolean => {
    const ia = ids.get(a);
    const ib = ids.get(b);
    if (ia === undefined || ib === undefined) return clear(a, b);
    const key = ia * stride + ib;
    const cached = edgeCache.get(key);
    if (cached !== undefined) return cached;
    const ok = clear(a, b);
    edgeCache.set(key, ok);
    return ok;
  };
  while (frontier.length) {
    frontier.sort((a, b) => a.dist + span(a.point, door) - b.dist - span(b.point, door));
    const next = frontier.shift();
    if (!next || seen.has(next.point)) continue;
    if (next.point === door) {
      const result: StepPoint[] = [];
      let prev = start;
      for (const [i, corner] of next.path.entries()) {
        const following = next.path[i + 1];
        if (following) {
          const cut = Math.min(ROUTE.cornerTrim, span(prev, corner) / 2, span(corner, following) / 2);
          const before = along(corner, prev, cut / span(prev, corner));
          const after = along(corner, following, cut / span(corner, following));
          const mid = along(corner, along(before, after, 0.5), 0.5);
          if (cut > ROUTE.epsilon && clear(before, mid) && clear(mid, after)) {
            result.push(before, mid, after);
            prev = after;
            continue;
          }
        }
        result.push(corner);
        prev = corner;
      }
      return result;
    }
    seen.add(next.point);
    for (const point of nodes) {
      if (seen.has(point)) continue;
      const candidateDist = next.dist + span(next.point, point);
      if (candidateDist >= (best.get(point) ?? Infinity)) continue;
      if (isClear(next.point, point)) {
        best.set(point, candidateDist);
        frontier.push({ point, path: [...next.path, point], dist: candidateDist });
      }
    }
  }
  return null;
}
