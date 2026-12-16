import * as THREE from 'three';
import { MOTION_DATA } from '../../sim/motion-data.ts';
import { upperBodyClip } from './character-assets.ts';
import { aimUpperClip } from './clavicle-sanitize.ts';
import type { MotionLibrary } from './motion-library.ts';

const SINGLE = new Set([
  'Jump_Start', 'Jump_Land', 'Sitting_Enter', 'Sitting_Exit', 'Interact',
  'Slide_Start', 'Slide_Exit', 'Mantle_1m', 'Chest_Open', 'Consume', 'Hit_Knockback', 'Death01',
  'jump_start', 'jump_land', 'jump_run', 'rifle_jump_start', 'rifle_jump_land', 'rifle_equip', 'rifle_holster',
  'get_up', 'car_sit_enter', 'car_sit_exit', 'car_enter_driver', 'car_exit_driver', 'car_enter_passenger', 'car_exit_passenger',
  'crouch_enter', 'crouch_exit', 'rifle_crouch_enter', 'rifle_crouch_exit',
  'turn180_l', 'turn180_r', 'rifle_walk_stop', 'rifle_back_run_stop', 'rifle_back_walk_stop',
  'land_soft', 'land_hard', 'land_run', 'land_roll', 'vault_low', 'vault_box',
  'chest_open', 'drink_heal', 'hammer_swing',
  'hit_front', 'hit_back', 'hit_left', 'hit_right', 'rifle_hit_front', 'rifle_hit_left', 'rifle_hit_crouch',
  'death_front', 'death_back', 'death_right', 'death_headshot', 'death_headshot_back',
  'death_crouch_head', 'death_flying_back', 'death_run_fall',
]);
const TORSO = /^DEF-(spine|neck|head|shoulder|upper_arm|forearm|hand)/;

function isPhaseDriven(name: string, motions?: MotionLibrary): boolean {
  if (Object.hasOwn(MOTION_DATA, name)) return true;
  return Boolean(motions?.get(name)?.take.measure);
}

export function actionBank(
  mixer: THREE.AnimationMixer,
  clips: ReadonlyMap<string, THREE.AnimationClip>,
  phases: Map<THREE.AnimationAction, string>,
  motions?: MotionLibrary,
) {
  const actions = new Map<string, THREE.AnimationAction>();
  return {
    has: (name: string) => clips.has(name),
    get(name: string) {
      const active = actions.get(name);
      if (active) return active;
      const source = clips.get(name.replace(/_(arms|torso|aim)$/, ''));
      if (!source) return;
      const clip = name.endsWith('_arms') ? upperBodyClip(source)
        : name.endsWith('_aim') ? aimUpperClip(source)
        : name.endsWith('_torso') ? new THREE.AnimationClip(name, source.duration, source.tracks.filter(tr => TORSO.test(tr.name))) : source;
      const action = mixer.clipAction(clip);
      action.setEffectiveWeight(0);
      if (isPhaseDriven(name, motions)) {
        action.timeScale = 0;
        phases.set(action, name);
      }
      if (SINGLE.has(name)) {
        action.setLoop(THREE.LoopOnce, 1);
        action.clampWhenFinished = true;
      }
      actions.set(name, action);
      return action;
    },
  };
}
