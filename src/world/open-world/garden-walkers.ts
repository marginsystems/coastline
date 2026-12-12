import { dampAngle, lerp, mod } from '../../../sim/math.ts';
import { stepPedestrianFall, type PedestrianBody } from '../../../sim/world/town.ts';
import type { World } from '../../../sim/world/world.ts';
import type { CoastalPose } from './coastal-people.ts';
import { COURT, gardenPath, hasCourt } from './garden-path.ts';

const WALK = {
  route: [[3, 1], [5.1, 26], [-11, 7], [39, 15], [-55, 18], [91, 6], [-116, 31]],
  start: 2.2, lane: 0.56, speed: 1.26, recover: 1.78, turnRate: 10, height: -0.014,
} as const;

const run = gardenPath.length - 2 * WALK.start;
const turn = Math.PI * WALK.lane;
const leg = run + turn;
export const gardenVisitors = WALK.route.length;
export const gardenPeriod = 2 * leg / WALK.speed;

function section(m: number) {
  const r = m * COURT.segments / gardenPath.length;
  const i = Math.floor(r);
  const a = gardenPath.steps[i], b = gardenPath.steps[i + 1];
  if (!a || !b) throw new RangeError('Position outside garden path');
  const t = r - i;
  return { x: lerp(a.x, b.x, t), z: lerp(a.z, b.z, t), nx: lerp(a.nx, b.nx, t), nz: lerp(a.nz, b.nz, t) };
}

export function gardenPose(index: number, seconds: number): CoastalPose {
  const entry = WALK.route[index];
  if (!entry) throw new RangeError('Unknown garden walker');
  const offset = entry[0] < 0 ? 2 * leg + entry[0] : entry[0];
  const stride = seconds * WALK.speed + offset;
  const at = mod(stride, 2 * leg);
  const s = at < leg ? 1 : -1, d = at % leg;
  const theta = Math.max(d - run, 0) / WALK.lane;
  const lane = s * WALK.lane * Math.cos(theta);
  const distance = Math.min(run, d) + WALK.lane * Math.sin(theta);
  const { x, z, nx, nz } = section(WALK.start + (s > 0 ? distance : run - distance));
  return {
    x: x + nx * lane, y: WALK.height, z: z + nz * lane,
    yaw: Math.atan2(s * nz, -s * nx) + theta, walking: true, waiting: false, stride,
  };
}

interface GardenWalker extends PedestrianBody {
  readonly index: number;
  readonly seed: number;
  returning: boolean;
}

export function gardenWalkers(world: World): GardenWalker[] {
  if (!hasCourt(world)) return [];
  return WALK.route.map(([, seed], index) => ({
    ...gardenPose(index, 0), index, seed, down: 0, grace: 0, vx: 0, vz: 0, returning: false,
  }));
}

export function stepGardenWalker(walker: GardenWalker, seconds: number, dt: number) {
  if (stepPedestrianFall(walker, dt)) {
    walker.returning = true;
    return;
  }
  const target = gardenPose(walker.index, seconds);
  if (walker.returning) {
    const dx = target.x - walker.x, dz = target.z - walker.z;
    const distance = Math.hypot(dx, dz), step = WALK.recover * dt;
    if (distance > step) {
      walker.x += dx * step / distance;
      walker.z += dz * step / distance;
      walker.stride += step;
      walker.yaw = dampAngle(walker.yaw, Math.atan2(dx, dz), WALK.turnRate, dt);
      walker.walking = true;
      return;
    }
    walker.returning = false;
  }
  Object.assign(walker, target);
}
