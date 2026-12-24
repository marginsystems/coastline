import type { FittingShape } from './fitting-shapes.ts';
import type { FurnitureFinish } from './furniture-form.ts';

export interface InteriorTurn {
  readonly yaw?: number;
  readonly pitch?: number;
}

export type FurnitureBucket = 'matte' | 'metal' | 'lamps' | FurnitureFinish;

export type FittingBucket = FurnitureBucket | 'glass' | 'tile' | FittingShape;

export type InteriorPut<Bucket> = (
  bucket: Bucket,
  u: number,
  y: number,
  w: number,
  sx: number,
  sy: number,
  sz: number,
  color: number,
  extra?: number | InteriorTurn,
) => void;

export type FurniturePut = InteriorPut<FurnitureBucket>;
export type FittingPut = InteriorPut<FittingBucket>;

export function turned<Bucket>(put: InteriorPut<Bucket>, originU: number, originW: number, yaw = 0): InteriorPut<Bucket> {
  const cos = Math.cos(yaw), sin = Math.sin(yaw);
  return (bucket, u, y, w, sx, sy, sz, color, extra) => {
    const turn: InteriorTurn = typeof extra === 'number' || !extra ? {} : extra;
    put(bucket, originU + u * cos + w * sin, y, originW - u * sin + w * cos, sx, sy, sz, color, { yaw: yaw + (turn.yaw ?? 0), pitch: turn.pitch ?? 0 });
  };
}
