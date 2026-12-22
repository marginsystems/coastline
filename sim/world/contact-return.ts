import { clamp, wrapAngle } from '../math.ts';
import { M } from '../dmath.ts';

const RETURN = { reset: 12, rate: 2.5, maxSpeed: 5, acceleration: 22, maxTurn: 2, epsilon: 0.00001 } as const;
type Pose = { x: number; z: number; yaw: number };
export interface ContactReturn {
  elapsed?: number;
  previous?: Pose;
  vx?: number;
  vz?: number;
}

export function returnToTraffic(state: ContactReturn, shown: Pose, target: Pose, dt: number): boolean {
  if (dt <= 0) return true;
  state.elapsed = (state.elapsed ?? 0) + dt;
  const last = state.previous;
  const dx = target.x - shown.x, dz = target.z - shown.z;
  const distance = M.hypot(dx, dz);
  const angle = wrapAngle(target.yaw - shown.yaw);
  if (distance > RETURN.reset || (last && M.hypot(target.x - last.x, target.z - last.z) > RETURN.reset)) return false;
  const vx = state.vx ?? 0, vz = state.vz ?? 0;
  const tx = last ? (target.x - last.x) / dt : vx;
  const tz = last ? (target.z - last.z) / dt : vz;
  state.previous = { x: target.x, z: target.z, yaw: target.yaw };
  const ex = dx - tx * dt, ez = dz - tz * dt;
  const error = M.hypot(ex, ez);
  if (error < RETURN.epsilon && Math.abs(angle) < RETURN.epsilon && M.hypot(vx - tx, vz - tz) < 0.2) return false;
  const closing = -(ex * tx + ez * tz) / Math.max(error, RETURN.epsilon);
  const cap = closing > 0.1 ? Math.min(RETURN.maxSpeed, closing * 0.87) : Math.min(RETURN.maxSpeed, 0.8 + 3 * Math.max(0, state.elapsed - 0.65));
  const gain = Math.min((1 - M.exp(-RETURN.rate * dt)) / dt, cap / Math.max(error, RETURN.epsilon));
  const ax = tx + ex * gain - vx, az = tz + ez * gain - vz;
  const scale = Math.min(1, RETURN.acceleration * dt / Math.max(RETURN.epsilon, M.hypot(ax, az)));
  state.vx = vx + ax * scale;
  state.vz = vz + az * scale;
  shown.x += state.vx * dt;
  shown.z += state.vz * dt;
  shown.yaw = wrapAngle(shown.yaw + clamp(angle * (1 - M.exp(-6 * dt)), -RETURN.maxTurn * dt, RETURN.maxTurn * dt));
  return true;
}
