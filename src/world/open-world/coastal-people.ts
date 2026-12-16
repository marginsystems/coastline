import type { CivilianStyle } from './civilian.ts';

export interface CoastalPose {
  x: number;
  y: number;
  z: number;
  yaw: number;
  stride: number;
  walking: boolean;
  waiting: boolean;
  fallen?: number;
  flinch?: number;
}

export type CoastalVisitor = (pose: CoastalPose, seed: number, style: CivilianStyle, key: number) => void;
