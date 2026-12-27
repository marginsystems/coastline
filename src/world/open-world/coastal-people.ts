import type { CitizenAction } from '../../../sim/world/citizen-interaction.ts';
import type { VehicleKind } from '../../../sim/world/vehicle-contact.ts';
import type { CitizenDog } from './citizen-dogs.ts';
import type { CitizenAccessory, CitizenLook } from './citizen-looks.ts';
import type { CivilianStyle } from './civilian.ts';
import type { PedestrianFallState } from './pedestrian-ragdoll.ts';

export const EJECTED_WALKER_KEY = 1_000_000;

export interface CoastalPose {
  x: number;
  y: number;
  z: number;
  yaw: number;
  stride: number;
  walking: boolean;
  waiting: boolean;
  vehicleKind?: VehicleKind;
  pitch?: number;
  roll?: number;
  fallen?: number;
  flinch?: number;
  readonly resident?: boolean;
  fall?: PedestrianFallState;
  look?: CitizenLook;
  accessory?: CitizenAccessory | null;
  dog?: CitizenDog | null;
  action?: CitizenAction;
}

export type CoastalVisitor = (pose: CoastalPose, seed: number, style: CivilianStyle, key: number) => void;
