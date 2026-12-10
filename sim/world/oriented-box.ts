import { M } from '../dmath.ts';
import type { Vec3 } from '../vec.ts';

const BOX = { minHorizontalAxis: 0.00001 } as const;

export interface Rotation extends Vec3 {
  readonly w: number;
}

export function rotationAxes({ x, y, z, w }: Rotation) {
  return {
    right: { x: 1 - 2 * (y * y + z * z), y: 2 * (x * y + z * w), z: 2 * (x * z - y * w) },
    up: { x: 2 * (x * y - z * w), y: 1 - 2 * (x * x + z * z), z: 2 * (y * z + x * w) },
    forward: { x: 2 * (x * z + y * w), y: 2 * (y * z - x * w), z: 1 - 2 * (x * x + y * y) },
  };
}

export function orientedBox(centre: Vec3, rotation: Rotation, halfX: number, halfY: number, halfZ: number) {
  const { right, up, forward } = rotationAxes(rotation);
  const extent = (axis: keyof Vec3) =>
    Math.abs(right[axis]) * halfX + Math.abs(up[axis]) * halfY + Math.abs(forward[axis]) * halfZ;
  const hx = extent('x'), hy = extent('y'), hz = extent('z');
  const { x, y, z } = centre;
  return {
    centre, rotation, right, up, forward, halfX, halfY, halfZ,
    bounds: { minX: x - hx, maxX: x + hx, minY: y - hy, maxY: y + hy, minZ: z - hz, maxZ: z + hz },
  };
}

export type OrientedBox = ReturnType<typeof orientedBox>;

export function horizontalFootprint(box: OrientedBox) {
  const { right, up, forward } = box;
  const extent = (x: number, z: number): number =>
    Math.abs(right.x * x + right.z * z) * box.halfX
    + Math.abs(up.x * x + up.z * z) * box.halfY
    + Math.abs(forward.x * x + forward.z * z) * box.halfZ;
  let fit = { yaw: 0, halfWidth: extent(1, 0), halfLength: extent(0, 1) };
  for (const axis of [right, up, forward]) {
    const length = M.hypot(axis.x, axis.z);
    if (length < BOX.minHorizontalAxis) continue;
    const sin = axis.x / length, cos = axis.z / length;
    const halfWidth = extent(cos, -sin), halfLength = extent(sin, cos);
    if (halfWidth * halfLength < fit.halfWidth * fit.halfLength) fit = { yaw: M.atan2(sin, cos), halfWidth, halfLength };
  }
  return { x: box.centre.x, z: box.centre.z, ...fit };
}

export function boxDirection(box: OrientedBox, v: Vec3): Vec3 {
  const dot = (axis: Vec3) => v.x * axis.x + v.y * axis.y + v.z * axis.z;
  return { x: dot(box.right), y: dot(box.up), z: dot(box.forward) };
}
