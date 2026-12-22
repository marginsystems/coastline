import { M } from '../dmath.ts';
import type { FleetBody } from './fleet-contacts.ts';
import { holdsFast } from './push-geometry.ts';
import { VEHICLES } from './vehicle-contact.ts';
import { pushOutOfBlocks } from './world-collision.ts';
import type { World } from './world.ts';

const CONFINE = { sill: 0.35, slack: 0.02 } as const;

export function confineToStreet(world: World, body: FleetBody): number {
  const { halfWidth, halfLength, height } = VEHICLES[body.kind ?? 'sedan'];
  const push = pushOutOfBlocks(world, body.x, body.z, M.hypot(halfWidth, halfLength), (body.bottom ?? 0) + CONFINE.sill, height - CONFINE.sill, { yaw: body.yaw, halfWidth, halfLength }, undefined, false, holdsFast);
  if (!push || push.depth <= CONFINE.slack) return 0;
  body.x += push.x;
  body.z += push.z;
  const into = Math.min(0, body.vx * push.nx + body.vz * push.nz);
  body.vx -= into * push.nx;
  body.vz -= into * push.nz;
  body.speed = M.hypot(body.vx, body.vz);
  return push.depth;
}
