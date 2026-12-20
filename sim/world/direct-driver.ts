import { clamp } from '../math.ts';
import { M } from '../dmath.ts';
import { ACKERMANN, type DriveCommand } from './ackermann-body.ts';
import type { CitizenDriveBody } from './citizen-drive.ts';
import { sampleRoutePose, type RoutePolyline } from './citizens.ts';
import type { RoadUser } from './road-users.ts';

export const DIRECT = {
  rearReach: 2, egoRadius: 1, falloff: 12, centerStrength: 1.5, centerScale: 2,
  inputs: 10, outputs: 3, look: [4, 9, 17], reach: 24, width: 3.6, speed: 14, lateral: 4, gain: 0.5, patience: 12, waitRange: 14, slow: 3, recovery: 1.5 } as const;

export function directBlocked(body: Pick<CitizenDriveBody, 'x' | 'z' | 'yaw'> & { id: number }, users: readonly RoadUser[]) {
  const fx = M.sin(body.yaw), fz = M.cos(body.yaw);
  return users.some(u => {
    if (u.id === body.id || Math.abs(u.speed ?? 0) >= DIRECT.slow) return false;
    const dx = u.x - body.x, dz = u.z - body.z;
    const along = dx * fx + dz * fz;
    return along > 0 && along < DIRECT.waitRange && Math.abs(dx * fz - dz * fx) < DIRECT.egoRadius + u.radius;
  });
}

export function directDrive(w: readonly number[], body: CitizenDriveBody & { id: number; blockedSeconds: number }, route: RoutePolyline,
  users: readonly RoadUser[], red: boolean): DriveCommand {
  const s = body.routeS, dir = body.routeDirection;
  const here = sampleRoutePose(route, s, dir);
  const fx = M.sin(body.yaw), fz = M.cos(body.yaw);
  const offset = (body.x - here.x) * here.tz - (body.z - here.z) * here.tx;
  const heading = here.tx * fz - here.tz * fx;
  const preview = DIRECT.look.map(d => {
    const p = sampleRoutePose(route, s + dir * d, dir);
    return p.tx * here.tz - p.tz * here.tx;
  });
  let near = 0, left = 0, right = 0, moving = 0;
  for (const u of users) {
    if (u.id === body.id) continue;
    const x = u.x - body.x, z = u.z - body.z;
    const along = x * here.tx + z * here.tz;
    if (along < -DIRECT.rearReach || along > DIRECT.reach) continue;
    const side = x * here.tz - z * here.tx + offset;
    const strength = Math.min(1, (DIRECT.reach - along) / DIRECT.falloff);
    const center = strength * clamp(DIRECT.centerStrength - Math.abs(side) / DIRECT.centerScale, 0, 1);
    if (center > near) {
      near = center;
      moving = center * clamp(((u.vx ?? 0) * here.tx + (u.vz ?? 0) * here.tz) / DIRECT.speed, -1, 1);
    }
    left = Math.max(left, strength * Math.max(0, 1 - Math.abs(side + DIRECT.width) / DIRECT.width));
    right = Math.max(right, strength * Math.max(0, 1 - Math.abs(side - DIRECT.width) / DIRECT.width));
  }
  const bend = Math.max(...preview.map(Math.abs));
  const wheel = [offset / DIRECT.lateral, heading, ...preview, near, left, right, moving, heading * body.speed / DIRECT.speed];
  const pedals = [1, body.speed / DIRECT.speed, bend, Math.abs(heading), Math.abs(offset) / DIRECT.lateral,
    near, left, right, moving, Number(red)];
  const output = (channel: number) => {
    const state = channel === 0 ? wheel : pedals;
    const impatience = clamp(body.blockedSeconds / DIRECT.patience, 0, 1);
    let sum = (w[DIRECT.inputs * DIRECT.outputs + channel] ?? 0) * impatience;
    for (let i = 0; i < state.length; i++) sum += (w[channel * DIRECT.inputs + i] ?? 0) * (state[i] ?? 0);
    return sum;
  };
  return { steer: clamp(output(0) * DIRECT.gain, -ACKERMANN.maxSteer, ACKERMANN.maxSteer),
    throttle: clamp(output(1), 0, 1), brake: clamp(output(2), 0, 1), gear: 1 };
}
