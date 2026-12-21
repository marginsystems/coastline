import { clamp, wrapAngle } from '../math.ts';
import { M } from '../dmath.ts';

const RETURN = { reset: 12, rate: 6, maxSpeed: 5, creep: 0.35, maxTurn: 2, epsilon: 0.002 } as const;
type Pose = { x: number; z: number; yaw: number };
export interface ContactReturn {
  previous?: Pose;
}

export function returnToTraffic(state: ContactReturn, shown: Pose, target: Pose, dt: number): boolean {
  const first = !state.previous;
  const last = state.previous ?? target;
  state.previous = { x: target.x, z: target.z, yaw: target.yaw };
  const dx = shown.x - last.x, dz = shown.z - last.z;
  const angle = wrapAngle(shown.yaw - last.yaw);
  const distance = M.hypot(dx, dz);
  if (distance > RETURN.reset || M.hypot(target.x - last.x, target.z - last.z) > RETURN.reset ||
      (distance < RETURN.epsilon && Math.abs(angle) < RETURN.epsilon)) return false;
  if (first) return true;
  const blend = 1 - M.exp(-RETURN.rate * dt);
  const size = Math.max(distance, RETURN.epsilon);
  const progress = ((target.x - last.x) * dx + (target.z - last.z) * dz) / size;
  const limit = progress >= 0 ? Math.max(progress, RETURN.creep * dt) : RETURN.maxSpeed * dt;
  const step = Math.min(blend, Math.min(limit, RETURN.maxSpeed * dt) / size);
  shown.x = target.x + dx * (1 - step);
  shown.z = target.z + dz * (1 - step);
  shown.yaw = wrapAngle(target.yaw + angle - clamp(angle * blend, -RETURN.maxTurn * dt, RETURN.maxTurn * dt));
  return true;
}
