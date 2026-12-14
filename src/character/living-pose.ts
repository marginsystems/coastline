import { createEyelids } from './eyelids.ts';
import * as THREE from 'three';
import { WARD } from '../../sim/world/hospital.ts';
import { MOVE, type PlayerState } from '../../sim/player.ts';
import { rotateBoneWorld, twoBoneIK, type ArmsBySide } from './ik.ts';

const REST = {
  wakeStart: 0.024, wakeEnd: 0.15, breaths: 0.235, pant: 0.25, inhaleShare: 0.39, rise: 0.0058, ease: 0.116, shift: 0.032, pelvis: 0.069, ribTilt: 0.021,
  roll: 0.026, glance: 0.14, chin: 0.036, settle: 3.5, focus: 16,
  blinkAt: [2.65, 4.18, 3.22, 0.34, 5.24, 3.56, 4.65],
  down: 0.065, pause: 0.034, up: 0.112, eyeRate: 27, glanceRate: 5.4,
  glanceAt: [1.65, 1.42, 2.37, 0.94, 1.88, 0.85, 2.08],
  glanceTo: [0.12, -0.74, 0.03, 0.43, 0, 0.82, -0.11],
  exertRate: 0.96, calmRate: 0.28, sway: 0.89, wrist: 0.254, elbow: 0.34, armDrop: 0.942, handDepth: -0.008,
  curl: [0.21, 0.32, 0.16], fingers: ['index', 'middle', 'ring', 'pinky'],
} as const;

const IMPACT = { touch: 0.058, flex: 0.19, lowImpact: 3.8, fullImpact: 10.2 } as const;

const smooth = (value: number, low: number, high: number) => THREE.MathUtils.smoothstep(value, low, high);
const mix = THREE.MathUtils.lerp;
const approach = (value: number, target: number, rate: number, dt: number) => mix(value, target, 1 - Math.exp(-rate * dt));

export function createLife(seed: number) {
  const phase = (Math.abs(seed) * 0.61803398875) % 1;
  let breath = phase, time = phase * Math.PI * 2, effort = 0, calm = 0;
  let blinkIndex = Math.abs(seed) % REST.blinkAt.length, nextBlink = 1.36 + phase * 2.4;
  let lookIndex = Math.abs(seed) % REST.glanceTo.length, glanceTime = phase + 0.6;
  let eye = 0, head = 0;
  return {
    calm: 0, blink: 0, gaze: 0, glance: 0, inhale: 0, shift: 0, nod: 0,
    step(dt: number, speed: number, idle: boolean, attentive: boolean, awake: boolean) {
      const energy = smooth(speed, MOVE.casualSpeed, MOVE.sprintSpeed);
      effort = approach(effort, energy, energy > effort ? REST.exertRate : REST.calmRate, dt);
      calm = approach(calm, idle && awake ? 1 : 0, idle ? REST.settle : REST.focus, dt);
      this.calm = calm;
      time += dt;
      breath = (breath + dt * (REST.breaths + REST.pant * effort) * (1 + 0.06 * Math.sin(time * 0.73))) % 1;
      const cycle = breath < REST.inhaleShare ? breath / REST.inhaleShare : (1 - breath) / (1 - REST.inhaleShare);
      this.inhale = -Math.cos(cycle * Math.PI) * (1 + 0.65 * effort) * calm * (attentive ? 0.12 : 1);
      this.shift = Math.sin(time * REST.sway + Math.sin(time * 0.55)) * calm * (attentive ? 0 : 1);
      nextBlink -= dt;
      if (nextBlink < -(REST.down + REST.pause + REST.up)) {
        nextBlink += REST.blinkAt[blinkIndex] ?? REST.blinkAt[0];
        blinkIndex = (blinkIndex + 1) % REST.blinkAt.length;
      }
      this.blink = awake ? smooth(-nextBlink, 0, REST.down) * (1 - smooth(-nextBlink, REST.down + REST.pause, REST.down + REST.pause + REST.up)) : 1;
      glanceTime -= dt;
      if (glanceTime <= 0) {
        lookIndex = (lookIndex + 1) % REST.glanceTo.length;
        glanceTime += REST.glanceAt[lookIndex] ?? REST.glanceAt[0];
      }
      const goal = attentive ? 0 : (REST.glanceTo[lookIndex] ?? 0) * calm;
      eye = approach(eye, goal, REST.eyeRate, dt);
      head = approach(head, eye, attentive ? REST.focus : REST.glanceRate, dt);
      this.gaze = eye - head * 0.65;
      this.glance = head * REST.glance;
      this.nod = REST.chin * Math.sin(time * 1.37 + head) * calm * (attentive ? 0 : 1);
    },
  };
}

interface PosedBody {
  readonly spines: readonly THREE.Bone[];
  readonly hips: THREE.Bone | null;
  readonly chest: THREE.Bone | null;
  readonly head: THREE.Bone | null;
  readonly arms: ArmsBySide | null;
}

export function createLivingPose(model: THREE.Object3D, seed: number) {
  const expression = createLife(seed);
  const fingers: { bone: THREE.Bone; relaxed: THREE.Quaternion }[] = [];
  const axis = new THREE.Vector3(1, 0, 0);
  model.traverse((bone) => {
    if (!(bone instanceof THREE.Bone)) return;
    const part = /^DEF-f_(index|middle|ring|pinky)\.?0?([123])\.?[LR]$/.exec(bone.name);
    if (!part) return;
    const amount = REST.curl[Number(part[2]) - 1] ?? 0;
    const bias = REST.fingers.findIndex(name => name === part[1]);
    const curl = new THREE.Quaternion().setFromAxisAngle(axis, amount * (1 + 0.3 * bias));
    fingers.push({ bone, relaxed: bone.quaternion.clone().multiply(curl) });
  });
  const closeLids = createEyelids(model);
  const side = new THREE.Vector3(), forward = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
  const target = new THREE.Vector3(), pole = new THREE.Vector3(), offset = new THREE.Vector3();
  let impact = 0;
  return (root: THREE.Object3D, body: PosedBody, p: PlayerState, dt: number, speed: number,
    idle: boolean, focused: boolean, freeArms: boolean, touchdown: number, land: number) => {
    const awake = p.alive && !p.ragdoll && p.recovery <= 0;
    expression.step(dt, speed, idle, focused, awake);
    const ex = expression;
    const lid = p.recovery > 0 ? 1 - smooth(1 - p.recovery / WARD.seconds, REST.wakeStart, REST.wakeEnd) : ex.blink;
    closeLids(lid, ex.gaze);
    if (touchdown > 0) impact = smooth(touchdown, IMPACT.lowImpact, IMPACT.fullImpact);
    if (!awake || p.mode.kind === 'entering-vehicle' || p.mode.kind === 'exiting-vehicle') return;
    const seated = p.mode.kind === 'driving' || (p.mode.kind === 'bench' && p.mode.progress > 0);
    const idleBody = seated || (p.grounded && !p.mantle && !p.swimming && !p.sliding && p.chute === 'none' && !p.gesture);
    const shift = idleBody && !seated ? ex.shift : 0;
    const breath = idleBody ? ex.inhale : 0;
    const sink = idleBody && !seated ? Math.sin(land * Math.PI) * impact : 0;
    side.set(1, 0, 0).applyQuaternion(root.quaternion);
    forward.set(0, 0, 1).applyQuaternion(root.quaternion);
    if (body.hips?.parent && idleBody && !seated) {
      body.hips.getWorldPosition(offset).addScaledVector(side, shift * REST.shift);
      offset.y += breath * REST.rise - sink * IMPACT.touch;
      body.hips.position.copy(body.hips.parent.worldToLocal(offset));
      if (!p.crouched && shift && body.spines[0]) {
        rotateBoneWorld(body.hips, forward, shift * REST.pelvis);
        rotateBoneWorld(body.spines[0], forward, -shift * REST.pelvis);
      }
    }
    const ease = idleBody && !seated && freeArms && !p.crouched && !focused ? ex.calm * REST.ease : 0;
    const bend = ease;
    if (bend && body.spines[0]) rotateBoneWorld(body.spines[0], side, bend);
    if (body.head && bend) rotateBoneWorld(body.head, side, -bend * 0.77);
    if (body.chest && idleBody) {
      rotateBoneWorld(body.chest, side, -breath * REST.ribTilt + (IMPACT.flex * sink) * (focused ? 0.3 : 1));
      rotateBoneWorld(body.chest, forward, shift * REST.roll);
    }
    if (body.head && idleBody) {
      rotateBoneWorld(body.head, up, ex.glance);
      rotateBoneWorld(body.head, side, ex.nod + breath * REST.ribTilt * 0.67 - IMPACT.flex * sink * 0.65);
      rotateBoneWorld(body.head, forward, -shift * REST.roll * 0.84);
    }
    if (idleBody && !seated && !p.crouched && freeArms && body.arms && ex.calm > 0.01) {
      for (const key of ['L', 'R'] as const) {
        const sign = key === 'L' ? 1 : -1;
        target.set(sign * REST.wrist + shift * REST.shift, REST.armDrop + breath * REST.rise, REST.handDepth + sign * (0.016 + shift * 0.024));
        pole.set(sign * REST.elbow, 0.99, -0.48);
        twoBoneIK(body.arms[key], root.localToWorld(target), root.localToWorld(pole), ex.calm);
      }
      for (const { bone, relaxed } of fingers) bone.quaternion.slerp(relaxed, ex.calm);
    }
  };
}
