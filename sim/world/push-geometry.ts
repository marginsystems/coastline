import { clamp } from '../math.ts';
import type { BeachBarrel } from './beach-barrels.ts';
import type { BeachSign } from './beach-signs.ts';
import type { Knockable } from './loose-props.ts';
import type { MoundSpec, WorldMap } from './malibu.ts';
import type { Hydrant, StreetObstacle } from './street-scenery.ts';
import type { TownLamp } from './town-fixtures.ts';
import type { SignalMast } from './traffic-signals.ts';
import { obbOverlap, type Footprint } from './vehicle-contact.ts';

export interface Push {
  readonly x: number;
  readonly z: number;
  readonly nx: number;
  readonly nz: number;
  readonly depth: number;
  readonly lamp?: TownLamp;
  readonly hydrant?: Hydrant;
  readonly barrel?: BeachBarrel;
  readonly sign?: BeachSign;
  readonly mast?: SignalMast;
  readonly loose?: Knockable;
}

export const holdsFast = (push: Push): boolean => !(push.loose || push.lamp || push.hydrant || push.barrel || push.sign || push.mast);

export const notLoose = (push: Push): boolean => !push.loose;

export function pushFromOverlap(hit: ReturnType<typeof obbOverlap>): Push | null {
  if (!hit) return null;
  return { x: hit.nx * hit.overlap, z: hit.nz * hit.overlap, nx: hit.nx, nz: hit.nz, depth: hit.overlap };
}

export function pushOutOfObstacle(obstacle: Exclude<StreetObstacle, BeachSign | SignalMast>, x: number, z: number, radius: number, body?: Footprint): Push | null {
  const dx = x - obstacle.x, dz = z - obstacle.z;
  const round = 'radius' in obstacle;
  if (round && !body) {
    const sum = radius + obstacle.radius;
    if (dx >= sum || dx <= -sum || dz >= sum || dz <= -sum) return null;
    const d2 = dx * dx + dz * dz;
    if (d2 >= sum * sum) return null;
    const distance = Math.sqrt(d2), depth = sum - distance;
    const nx = distance > 0 ? dx / distance : 1, nz = distance > 0 ? dz / distance : 0;
    return { x: nx * depth, z: nz * depth, nx, nz, depth };
  }
  const reach = (body ? body.halfWidth + body.halfLength : radius) + (round ? obstacle.radius : obstacle.halfWidth + obstacle.halfLength);
  if (dx >= reach || dx <= -reach || dz >= reach || dz <= -reach) return null;
  if (!round && body) {
    return pushFromOverlap(obbOverlap(x, z, body.yaw, body.halfWidth, body.halfLength,
      obstacle.x, obstacle.z, obstacle.yaw, obstacle.halfWidth, obstacle.halfLength));
  }
  const footprint = round ? body : obstacle;
  if (!footprint) return null;
  const sine = Math.sin(footprint.yaw), cosine = Math.cos(footprint.yaw);
  const direction = round ? -1 : 1;
  const hit = circleOutOfBox({
    minX: -footprint.halfWidth, maxX: footprint.halfWidth,
    minZ: -footprint.halfLength, maxZ: footprint.halfLength,
  }, direction * (dx * cosine - dz * sine), direction * (dx * sine + dz * cosine),
  round ? obstacle.radius : radius);
  if (!hit || hit.depth <= 0) return null;
  return {
    x: direction * (hit.x * cosine + hit.z * sine), z: direction * (hit.z * cosine - hit.x * sine),
    nx: direction * (hit.nx * cosine + hit.nz * sine), nz: direction * (hit.nz * cosine - hit.nx * sine), depth: hit.depth,
  };
}

export function pushOutOfOrientedBox(x: number, z: number, radius: number, box: Footprint & { x: number; z: number }): Push | null {
  const { yaw, halfWidth, halfLength } = box;
  const dx = x - box.x, dz = z - box.z;
  const reach = radius + halfWidth + halfLength;
  if (dx >= reach || dx <= -reach || dz >= reach || dz <= -reach) return null;
  const sine = Math.sin(yaw), cosine = Math.cos(yaw);
  const hit = circleOutOfBox({ minX: -halfWidth, maxX: halfWidth, minZ: -halfLength, maxZ: halfLength },
    dx * cosine - dz * sine, dx * sine + dz * cosine, radius);
  if (!hit) return null;
  return {
    x: hit.x * cosine + hit.z * sine, z: -hit.x * sine + hit.z * cosine,
    nx: hit.nx * cosine + hit.nz * sine, nz: -hit.nx * sine + hit.nz * cosine, depth: hit.depth,
  };
}

export function circleOutOfBox(block: { minX: number; maxX: number; minZ: number; maxZ: number }, x: number, z: number, radius: number): Push | null {
  const cx = clamp(x, block.minX, block.maxX), cz = clamp(z, block.minZ, block.maxZ);
  const dx = x - cx, dz = z - cz;
  const d2 = dx * dx + dz * dz;
  if (d2 > radius * radius) return null;
  if (d2 > 1e-8) {
    const d = Math.sqrt(d2);
    return { x: (dx / d) * (radius - d), z: (dz / d) * (radius - d), nx: dx / d, nz: dz / d, depth: radius - d };
  }
  const exits = [
    { depth: x - block.minX + radius, nx: -1, nz: 0 },
    { depth: block.maxX - x + radius, nx: 1, nz: 0 },
    { depth: z - block.minZ + radius, nx: 0, nz: -1 },
    { depth: block.maxZ - z + radius, nx: 0, nz: 1 },
  ].sort((a, b) => a.depth - b.depth);
  const exit = exits[0];
  if (!exit) return null;
  return { x: exit.nx * exit.depth, z: exit.nz * exit.depth, nx: exit.nx, nz: exit.nz, depth: exit.depth };
}

export function circleOutOfMound(mound: MoundSpec, x: number, z: number, radius: number): Push | null {
  const ux = (x - mound.x) / (mound.rx + radius), uz = (z - mound.z) / (mound.rz + radius);
  const r = Math.hypot(ux, uz);
  if (r >= 1) return null;
  if (r < 1e-6) return { x: mound.rx + radius, z: 0, nx: 1, nz: 0, depth: mound.rx + radius };
  const ex = mound.x + (ux / r) * (mound.rx + radius), ez = mound.z + (uz / r) * (mound.rz + radius);
  const gx = ux / (mound.rx + radius), gz = uz / (mound.rz + radius);
  const g = Math.hypot(gx, gz) || 1;
  const depth = Math.hypot(ex - x, ez - z);
  return { x: ex - x, z: ez - z, nx: gx / g, nz: gz / g, depth };
}

export function circleInsideBounds(bounds: WorldMap['bounds'], x: number, z: number, reachX: number, reachZ: number): Push | null {
  let best: Push | null = null;
  if (x - reachX < bounds.minX) {
    const depth = bounds.minX - (x - reachX);
    best = { x: depth, z: 0, nx: 1, nz: 0, depth };
  }
  if (x + reachX > bounds.maxX) {
    const depth = x + reachX - bounds.maxX;
    if (!best || depth > best.depth) best = { x: -depth, z: 0, nx: -1, nz: 0, depth };
  }
  if (z - reachZ < bounds.minZ) {
    const depth = bounds.minZ - (z - reachZ);
    if (!best || depth > best.depth) best = { x: 0, z: depth, nx: 0, nz: 1, depth };
  }
  if (z + reachZ > bounds.maxZ) {
    const depth = z + reachZ - bounds.maxZ;
    if (!best || depth > best.depth) best = { x: 0, z: -depth, nx: 0, nz: -1, depth };
  }
  return best;
}
