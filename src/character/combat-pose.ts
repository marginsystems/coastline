import type { HitDir, PlayerState } from '../../sim/player.ts';

export interface LandingSpec {
  readonly clip: string;
  readonly duration: number;
  readonly weight: number;
  readonly fullBody: boolean;
  readonly trimEnd: number;
}

export function selectDeathClip(player: PlayerState, has: (name: string) => boolean): string {
  const hit = player.lastHit;
  const order: string[] = [];
  if (hit) {
    if (hit.crouched && hit.headshot) order.push('death_crouch_head');
    if (hit.headshot) order.push(hit.dir === 'back' ? 'death_headshot_back' : 'death_headshot');
    if (hit.heavy && hit.dir === 'front') order.push('death_flying_back');
    if (hit.running) order.push('death_run_fall');
    if (hit.dir === 'back') order.push('death_back');
    else if (hit.dir === 'right' || hit.dir === 'left') order.push('death_right');
    else order.push('death_front');
  }
  order.push('death_front', 'Death01');
  for (const name of order) {
    if (has(name)) return name;
  }
  return 'Death01';
}

export function selectHitFlinchClip(dir: HitDir, armed: boolean, crouched: boolean, has: (name: string) => boolean): string {
  const order: string[] = [];
  if (armed) {
    if (crouched) order.push('rifle_hit_crouch');
    if (dir === 'left') order.push('rifle_hit_left');
    order.push('rifle_hit_front');
  }
  order.push(`hit_${dir}`, 'hit_front');
  for (const name of order) {
    if (has(name)) return `${name}_torso`;
  }
  return dir === 'right' ? 'hit_shoulder_r_torso' : 'hit_shoulder_l_torso';
}

export function selectVaultClip(vault: boolean | undefined, peakY: number | undefined, has: (name: string) => boolean): string {
  if (vault) {
    if (peakY !== undefined && has('vault_low')) return 'vault_low';
    if (has('vault_box')) return 'vault_box';
  }
  return has('Mantle_1m') ? 'Mantle_1m' : 'Jump_Start';
}

export function selectLandingSpec(landSpeed: number, speed: number, armed: boolean, has: (name: string) => boolean): LandingSpec {
  if (landSpeed >= 9.2 && speed >= 2.0 && !armed && has('land_roll')) {
    return { clip: 'land_roll', duration: 0.78, weight: 1, fullBody: true, trimEnd: 0.96 };
  }
  if (landSpeed >= 9.2 && has('land_hard')) {
    return { clip: 'land_hard', duration: 0.62, weight: 0.94, fullBody: true, trimEnd: 0.94 };
  }
  if (speed >= 1.8 && !armed && has('land_run')) {
    return { clip: 'land_run', duration: 0.26, weight: 0.5, fullBody: false, trimEnd: 0.72 };
  }
  if (armed && has('rifle_jump_land')) {
    return { clip: 'rifle_jump_land', duration: 0.24, weight: 0.44, fullBody: false, trimEnd: 0.75 };
  }
  if (has('land_soft')) {
    return { clip: 'land_soft', duration: 0.26, weight: 0.45, fullBody: false, trimEnd: 0.62 };
  }
  return { clip: 'jump_land', duration: 0.24, weight: 0.42, fullBody: false, trimEnd: 0.5 };
}
