import * as THREE from 'three';
import { wrapAngle } from '../../sim/math.ts';
import type { Motion, MotionLibrary, MotionSample } from './motion-library.ts';

const MATCH = {
  near: 0.10, future: 0.23, poseWeight: 4.2, momentum: 0.008, contact: 0.17, speed: 0.05,
  trajectory: 1.8, heading: 0.35, continuity: 0.11, step: 0.18, stop: 0.25,
  turn: 0.57, reverse: -0.55, run: 2.6, side: 0.61, interrupt: 0.6, minSpeed: 0.15,
  curveSeconds: 0.085, quarterTurn: 1.14, maxTurn: 2.12, emergency: 4.9, maxRate: 1.75,
} as const;

interface Query {
  readonly left: THREE.Vector3;
  readonly right: THREE.Vector3;
  readonly leftSpeed: THREE.Vector3;
  readonly rightSpeed: THREE.Vector3;
  readonly velocity: THREE.Vector3;
  readonly goal: THREE.Vector3;
  readonly facing: number;
  readonly contact: number;
}

function sampleCost(q: Query, motion: Motion, frame: number, pose: MotionSample) {
  const at = (offset: number) => motion.poses[Math.min(motion.poses.length - 1, frame + Math.round(motion.take.fps * offset))] ?? pose;
  const previous = motion.poses[Math.max(frame - 1, 0)] ?? pose;
  const speed = (position: THREE.Vector3, prior: THREE.Vector3, expected: THREE.Vector3) => {
    const hz = motion.take.fps;
    return ((position.x - prior.x) * hz - expected.x) ** 2 + ((position.z - prior.z) * hz - expected.z) ** 2;
  };
  const trajectory = (time: number) => {
    const sample = at(time);
    const deltaX = sample.path.x - pose.path.x - time * q.goal.x;
    const deltaZ = sample.path.z - pose.path.z - time * q.goal.z;
    return deltaX * deltaX + deltaZ * deltaZ;
  };
  return MATCH.poseWeight * (pose.left.distanceToSquared(q.left) + pose.right.distanceToSquared(q.right))
    + MATCH.momentum * (speed(pose.left, previous.left, q.leftSpeed) + speed(pose.right, previous.right, q.rightSpeed))
    + MATCH.contact * Number((pose.contact & q.contact) !== q.contact)
    + MATCH.speed * pose.velocity.distanceToSquared(q.velocity)
    + MATCH.trajectory * (trajectory(MATCH.near) + trajectory(MATCH.future))
    + MATCH.heading * wrapAngle(q.facing - (at(MATCH.future).yaw - pose.yaw)) ** 2
    + MATCH.continuity * pose.time / motion.clip.duration;
}

export function matchPose(library: MotionLibrary, candidates: readonly string[], query: Query) {
  let best: { key: string; start: number; score: number } | undefined;
  for (const key of candidates) {
    const motion = library.get(key);
    if (!motion) continue;
    const last = Math.floor(motion.poses.length * 0.53);
    for (let frame = 0; frame <= last; frame++) {
      const pose = motion.poses[frame];
      if (!pose) continue;
      const score = sampleCost(query, motion, frame, pose);
      if (!best || score < best.score) best = { key, start: pose.time / motion.clip.duration, score };
    }
  }
  return best;
}

interface MotionState {
  readonly speed: number;
  readonly vx: number;
  readonly vz: number;
  readonly yaw: number;
  readonly facing: number;
  readonly sprint: boolean;
  readonly walk: boolean;
  readonly crouch: boolean;
  readonly wishing: boolean;
}

export function createMotionMatch(library: MotionLibrary) {
  const q: Query = {
    left: new THREE.Vector3(), right: new THREE.Vector3(), leftSpeed: new THREE.Vector3(), rightSpeed: new THREE.Vector3(),
    velocity: new THREE.Vector3(), goal: new THREE.Vector3(), facing: 0, contact: 0,
  };
  const previous = new THREE.Vector3(), lastTravel = new THREE.Vector3();
  const relative = new THREE.Quaternion(), axis = new THREE.Vector3(0, 1, 0);
  let poseValid = false, moving = false, sprint = false, crouch = false, age = 0, peak = 0, contact = 0;
  let walk = false;
  let active: { key: string; start: number; time: number; duration: number; gain: number; span: number } | undefined;
  return {
    remember(root: THREE.Object3D, left: THREE.Object3D, right: THREE.Object3D, locks: number, dt: number) {
      if (dt <= 0) return;
      const sample = (bone: THREE.Object3D, position: THREE.Vector3, speed: THREE.Vector3) => {
        previous.copy(position);
        root.worldToLocal(bone.getWorldPosition(position));
        speed.subVectors(position, previous).multiplyScalar(poseValid ? 1 / dt : 0).clampLength(0, 8);
      };
      sample(left, q.left, q.leftSpeed);
      sample(right, q.right, q.rightSpeed);
      poseValid = true;
      contact = locks;
    },
    reset() {
      poseValid = moving = sprint = crouch = walk = false;
      peak = age = contact = 0;
      active = undefined;
      lastTravel.setScalar(0);
      q.velocity.setScalar(0);
    },
    advance(dt: number, state: MotionState) {
      const next = state.speed > MATCH.minSpeed;
      const yaw = wrapAngle(state.yaw - state.facing);
      const select = (options: string[], duration: number, gain: number) => {
        const choice = matchPose(library, options, { ...q, facing: yaw, contact });
        if (!choice) return;
        const seconds = library.get(choice.key)?.clip.duration ?? duration;
        const span = Math.min(1 - choice.start, duration * MATCH.maxRate / seconds);
        active = { ...choice, time: 0, duration, gain, span };
      };
      const dir = q.goal.set(state.vx, 0, state.vz).applyQuaternion(relative.setFromAxisAngle(axis, -state.facing));
      const side = Math.abs(dir.x) > MATCH.side * state.speed;
      const reversing = next && lastTravel.lengthSq() > 0 && dir.dot(lastTravel) < MATCH.reverse * state.speed;
      if (!state.wishing && moving) dir.setScalar(0);
      else if (next) dir.setLength(Math.min(3, Math.max(state.speed, state.walk ? 1 : 2)));
      if (poseValid && state.crouch !== crouch) {
        select([state.crouch ? 'crouch_enter' : 'crouch_exit'], 0.32, next ? 0.32 : 0.95);
      } else if (poseValid && !state.crouch) {
        if (next && (!moving || reversing || (active?.key.startsWith('turn') && state.wishing))) {
          if (side) select([dir.x > 0 ? 'startL' : 'startR', ...(reversing ? [dir.x > 0 ? 'reverseL' : 'reverseR'] : [])], MATCH.step, 0.5);
          else if (dir.z < 0) select(['startB'], MATCH.step, 0.54);
          else if (state.sprint) select(['sprint_enter', 'runStart'], MATCH.stop, 0.6);
          else select(state.walk ? ['walkStart', 'tap'] : reversing ? ['reverseF', 'runStart'] : ['runStart', 'walkStart'], MATCH.step, 0.6);
          age = peak = 0;
        } else if (moving && !next) {
          const sideways = Math.abs(lastTravel.x) > MATCH.side;
          const options = sideways ? [lastTravel.x > 0 ? 'stopL' : 'stopR'] : lastTravel.z < 0 ? ['stopB']
            : sprint ? ['sprint_exit', 'brake'] : peak > MATCH.emergency ? ['brake', 'runStop'] : age < MATCH.step ? ['tap', 'walkStop'] : peak > MATCH.run ? ['runStop'] : ['walkStop'];
          select(options, MATCH.stop, 0.7);
        } else if (!next && Math.abs(yaw) > MATCH.turn && !active) {
          const degrees = Math.abs(yaw) > MATCH.maxTurn ? 180 : Math.abs(yaw) > MATCH.quarterTurn ? 90 : 45;
          select(['turn' + degrees + (yaw > 0 ? '_l' : '_r')], degrees === 180 ? 0.56 : degrees === 90 ? 0.41 : 0.34, 0.92);
        } else if (next && state.sprint !== sprint && !active && !side && dir.z > 0) {
          select([state.sprint ? 'sprint_enter' : 'sprint_exit'], MATCH.stop, 0.36);
        } else if (next && state.walk !== walk && !active && !side && dir.z > 0) {
          select([state.walk ? 'runWalk' : 'walkRun'], MATCH.stop, 0.42);
        }
      }
      if (next && state.speed > MATCH.interrupt && dir.lengthSq()) lastTravel.copy(dir).normalize();
      q.velocity.set(state.vx, 0, state.vz).applyQuaternion(relative);
      moving = next;
      age += dt;
      peak = Math.max(peak, state.speed);
      walk = state.walk;
      sprint = state.sprint;
      crouch = state.crouch;
      if (!active) return;
      const t = Math.min(1, active.time / active.duration), remaining = active.duration - active.time;
      const weight = active.gain * THREE.MathUtils.smoothstep(remaining, 0, MATCH.curveSeconds);
      const result = { key: active.key, phase: active.start + t * active.span, weight };
      active.time += dt;
      if (active.time >= active.duration) active = undefined;
      return result;
    },
  };
}
