import type { CivilianStyle } from './civilian.ts';
import type { PedestrianFallState } from './pedestrian-ragdoll.ts';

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
  fall?: PedestrianFallState;
}

export type CoastalVisitor = (pose: CoastalPose, seed: number, style: CivilianStyle, key: number) => void;
