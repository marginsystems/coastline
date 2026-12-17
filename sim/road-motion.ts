import { clamp, wrapAngle } from './math.ts';
import { M } from './dmath.ts';

export const ROAD_MOTION = {
  minLook: 5, maxLook: 18, lead: 0.62, endMargin: 14, turnSpeed: 4,
  maxLateral: 12, minRadiusSpeed: 5, minDistance: 0.001,
  maxGap: 0.2, correctionMargin: 0.45, maxSteer: 0.75,
} as const;

export function roadYaw(speed: number, steer: number, wheelbase: number): number {
  return speed / wheelbase * (M.sin(steer) / Math.max(0.2, M.cos(steer)));
}

export function steeringTo(x: number, z: number, yaw: number, wheelbase: number, lock: number): number {
  const side = x * M.cos(yaw) - z * M.sin(yaw);
  const ahead = x * M.sin(yaw) + z * M.cos(yaw);
  if (ahead <= 0) return side >= 0 ? lock : -lock;
  return clamp(M.atan(2 * wheelbase * side / Math.max(1, x * x + z * z)), -lock, lock);
}

export function rollingTravel(dx: number, dz: number, yaw: number, lastYaw: number, speed: number, dt: number): number {
  if (dt <= 0 || dt > ROAD_MOTION.maxGap) return 0;
  const mid = lastYaw + wrapAngle(yaw - lastYaw) * 0.5;
  const distance = dx * Math.sin(mid) + dz * Math.cos(mid);
  return Math.abs(distance) > Math.abs(speed) * dt * 2 + ROAD_MOTION.correctionMargin ? 0 : distance;
}
