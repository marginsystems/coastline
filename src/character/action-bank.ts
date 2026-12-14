import * as THREE from 'three';
import { MOTION_DATA } from '../../sim/motion-data.ts';
import { upperBodyClip } from './character-assets.ts';
import type { CycleKey } from './eight-way.ts';

const SINGLE = new Set([
  'Jump_Start', 'Jump_Land', 'Sitting_Enter', 'Sitting_Exit', 'Interact',
  'Slide_Start', 'Slide_Exit', 'Mantle_1m', 'Chest_Open', 'Consume', 'Hit_Knockback', 'Death01',
]);
const TORSO = /^DEF-(spine|neck|head|shoulder|upper_arm|forearm|hand)/;

export function actionBank(
  mixer: THREE.AnimationMixer, clips: ReadonlyMap<string, THREE.AnimationClip>,
  phases: Map<THREE.AnimationAction, CycleKey>,
) {
  const actions = new Map<string, THREE.AnimationAction>();
  return {
    has: (name: string) => clips.has(name),
    get(name: string) {
      const active = actions.get(name);
      if (active) return active;
      const source = clips.get(name.replace(/_(arms|torso)$/, ''));
      if (!source) return;
      const clip = name.endsWith('_arms') ? upperBodyClip(source)
        : name.endsWith('_torso') ? new THREE.AnimationClip(name, source.duration, source.tracks.filter(tr => TORSO.test(tr.name))) : source;
      const action = mixer.clipAction(clip);
      action.setEffectiveWeight(0);
      if (Object.hasOwn(MOTION_DATA, name)) {
        action.timeScale = 0;
        phases.set(action, name as CycleKey);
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
