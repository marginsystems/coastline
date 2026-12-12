import type { BuildKind } from './building.ts';
import type { ThrowableKind } from './throwables.ts';

export const BTN = {
  FWD: 1 << 0,
  BACK: 1 << 1,
  LEFT: 1 << 2,
  RIGHT: 1 << 3,
  JUMP: 1 << 4,
  SPRINT: 1 << 5,
  CROUCH: 1 << 6,
  FIRE: 1 << 7,
  ADS: 1 << 8,
  INTERACT: 1 << 9,
  JUMP_P: 1 << 10,
  CROUCH_P: 1 << 11,
  RELOAD_P: 1 << 12,
  INTERACT_P: 1 << 13,
  FIRE_P: 1 << 14,
  SWAP_P: 1 << 15,
  SHOULDER_L: 1 << 16,
  ACTIVE: 1 << 17,
  HORN: 1 << 18,
  HOLSTER_P: 1 << 22,
  WALK_P: 1 << 23,
  DANCE_P: 1 << 24,
  TALK_P: 1 << 25,
  FOLD_P: 1 << 26,
  BUILD: 1 << 27,
  SLOT_SHIFT: 19,
  SLOT_MASK: 7 << 19,
} as const;

export const EDGE_BITS = BTN.JUMP_P | BTN.CROUCH_P | BTN.RELOAD_P | BTN.INTERACT_P | BTN.FIRE_P | BTN.SWAP_P | BTN.SLOT_MASK
  | BTN.HOLSTER_P | BTN.WALK_P | BTN.DANCE_P | BTN.TALK_P | BTN.FOLD_P;

export type SimCommand =
  | { readonly kind: 'join-br' }
  | { readonly kind: 'leave-br' }
  | { readonly kind: 'respawn' }
  | { readonly kind: 'reset-car' }
  | { readonly kind: 'recall-car' }
  | { readonly kind: 'quick-heal' }
  | { readonly kind: 'repair' }
  | { readonly kind: 'tune'; readonly tuneId: 'street' | 'drift' | 'grip' }
  | { readonly kind: 'place-build'; readonly buildKind: BuildKind; readonly rotSteps: number }
  | { readonly kind: 'hammer-swing' }
  | { readonly kind: 'cycle-throwable' }
  | { readonly kind: 'throw-grenade'; readonly throwable: ThrowableKind; readonly cookSeconds: number }
  | { readonly kind: 'cycle-fire-mode' }
  | { readonly kind: 'toggle-transmission' }
  | { readonly kind: 'shift-up' }
  | { readonly kind: 'shift-down' };

export interface InputFrame {
  readonly b: number;
  readonly yaw: number;
  readonly pitch: number;
  readonly cmd?: SimCommand;
}

export function emptyFrame(yaw = 0, pitch = 0): InputFrame {
  return { b: 0, yaw, pitch };
}

export function pressedSlot(b: number): number {
  return (b & BTN.SLOT_MASK) >>> BTN.SLOT_SHIFT;
}

export function withSlot(b: number, slot: number): number {
  return (b & ~BTN.SLOT_MASK) | ((slot & 7) << BTN.SLOT_SHIFT);
}

export function stripEdges(frame: InputFrame): InputFrame {
  return { b: frame.b & ~EDGE_BITS, yaw: frame.yaw, pitch: frame.pitch };
}
