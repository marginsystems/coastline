import { BTN } from './input.ts';
import { selectHotbar, type Inventory } from './inventory.ts';
import type { PlayerState } from './player.ts';

const GESTURE = {
  stop: BTN.FWD | BTN.BACK | BTN.LEFT | BTN.RIGHT | BTN.JUMP | BTN.JUMP_P | BTN.CROUCH | BTN.FIRE | BTN.FIRE_P
    | BTN.ADS | BTN.RELOAD_P | BTN.SWAP_P | BTN.SLOT_MASK | BTN.INTERACT | BTN.INTERACT_P | BTN.HOLSTER_P | BTN.BUILD,
  speedSq: 0.04,
} as const;

export function stepExpression(p: PlayerState, inv: Inventory, b: number): void {
  if (!p.alive || p.ragdoll || p.mode.kind !== 'on-foot' || p.chute !== 'none' || p.swimming || p.mantle) {
    p.gesture = null;
    return;
  }
  if (b & BTN.WALK_P) p.walking = !p.walking;
  if ((b & BTN.HOLSTER_P) && !inv.using) {
    if (inv.activeSlot === 0) selectHotbar(inv, inv.lastWeaponSlot + 1);
    else {
      inv.activeSlot = 0;
      inv.reloading = inv.reloadTotal = 0;
    }
  }
  const request = b & BTN.DANCE_P ? 'dance' : b & BTN.TALK_P ? 'talk' : b & BTN.FOLD_P ? 'fold' : null;
  if ((b & GESTURE.stop) || !p.grounded || p.crouched || p.sliding || inv.using || inv.reloading > 0
    || p.vx * p.vx + p.vz * p.vz > GESTURE.speedSq) p.gesture = null;
  else if (request) p.gesture = p.gesture === request ? null : request;
}
