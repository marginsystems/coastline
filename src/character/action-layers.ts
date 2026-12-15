import type * as THREE from 'three';
import type { HitDir, PlayerState } from '../../sim/player.ts';
import type { WeaponId } from '../../sim/weapons.ts';
import type { actionBank } from './action-bank.ts';
import { selectHitFlinchClip } from './combat-pose.ts';

const LAYER = {
  flinch: 0.34, hitWeight: 0.68, swap: 0.33, reach: 0.56, aimWeight: 0.28, arms: 0.74,
  watchAfter: 6.5, lookWeight: 0.65, wake: 0.38, quiet: 0.18, seat: 0.98,
} as const;

type Add = (act: THREE.AnimationAction | undefined, weight: number) => void;

export function createActionLayers(bank: ReturnType<typeof actionBank>) {
  let health = 0, left = true, hit = 0, swap = 0, rest = 0;
  let lastHitSeq = 0;
  let hitDir: HitDir = 'front';
  let previous: WeaponId | null | undefined;
  return (dt: number, player: PlayerState, weapon: WeaponId | null, engaged: boolean, phone: boolean,
    free: boolean, velocity: number, add: Add) => {
    const overlay = (name: string, weight: number, time?: number) => {
      const act = bank.get(name);
      if (!act) return;
      act.paused = time !== undefined;
      if (time !== undefined) act.time = act.getClip().duration * Math.max(0, Math.min(LAYER.seat, time));
      add(act, weight);
    };
    const vitality = player.hp + player.shield;
    const hitSeq = player.lastHit?.seq ?? 0;
    const hitNew = hitSeq > 0 && hitSeq !== lastHitSeq;
    if (free && (hitNew || health > vitality)) {
      left = !left;
      hitDir = hitNew && player.lastHit ? player.lastHit.dir : (left ? 'left' : 'right');
      hit = LAYER.flinch;
    }
    lastHitSeq = hitSeq;
    if (previous !== undefined && previous !== weapon && !engaged) swap = LAYER.swap;
    previous = weapon;
    health = vitality;
    if (!free) {
      swap = hit = rest = 0;
      return;
    }
    if (player.mode.kind === 'bench' && player.mode.progress > 0) {
      const mode = player.mode;
      const rise = mode.phase === 'rise';
      if (mode.phase === 'rest') overlay('sitting_idle02_loop_torso', 1);
      else overlay(rise ? 'Sitting_Exit_torso' : 'Sitting_Enter_torso', 1, rise ? 1 - mode.progress : mode.progress);
    } else if (phone) {
      overlay('idle_talkingphone_loop_arms', LAYER.arms);
    } else if (swap > 0 && !engaged) {
      const u = 1 - swap / LAYER.swap;
      const drawClip = weapon ? 'rifle_equip_arms' : 'rifle_holster_arms';
      if (bank.has(weapon ? 'rifle_equip' : 'rifle_holster')) {
        overlay(drawClip, LAYER.arms, u);
      } else {
        overlay('pickup_table_arms', LAYER.reach, weapon ? u : 1 - u);
      }
    }
    if (hit > 0) {
      const flinchClip = selectHitFlinchClip(hitDir, weapon !== null, player.crouched, (n) => bank.has(n));
      overlay(flinchClip, engaged ? LAYER.aimWeight : LAYER.hitWeight, 1 - hit / LAYER.flinch);
    }
    rest = player.mode.kind === 'on-foot' && !player.crouched && !weapon && !phone && velocity < LAYER.quiet ? rest + dt : 0;
    if (rest > LAYER.watchAfter) {
      const look = bank.get('idle_lookaround_loop_torso');
      if (look) {
        const duration = look.getClip().duration, time = rest - LAYER.watchAfter;
        const amount = Math.min(1, time / LAYER.wake, (duration - time) / LAYER.wake);
        if (time < duration) overlay('idle_lookaround_loop_torso', amount * LAYER.lookWeight, time / duration);
        else rest = 0;
      }
    }
    hit = Math.max(0, hit - dt);
    swap = Math.max(0, swap - dt);
  };
}
