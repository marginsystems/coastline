import * as THREE from 'three';
import { DT } from '../../sim/clock.ts';
import { BTN, type InputFrame } from '../../sim/input.ts';
import { wrapAngle } from '../../sim/math.ts';
import { createPlayerState, stepPlayerOnFoot } from '../../sim/player.ts';
import type { WeaponId } from '../../sim/weapons.ts';
import type { World } from '../../sim/world.ts';
import type { CharacterAssets } from './character-assets.ts';
import { CharacterRig } from './character-view.ts';
import { ankleBone, ballBone, FOOT_SIDES } from './gait.ts';

export const FOOT_SLIDE = {
  renderHz: 60,
  settleSeconds: 0.6,
  plantedSlideLimitMS: 0.05,
  plantedSlideP95LimitMS: 0.25,
  minPlantedFrames: 20,
  chestOffAimLimitRadians: 0.35,
  clipSlideLimitMS: 1,
  legsOffTravelLimitRadians: 0.15,
  steadyAfterSeconds: 0.45,
  plantedAnkleAboveRestM: 0.025,
  movingAboveSpeed: 1,
  midSwingStart: 0.32,
  midSwingEnd: 0.68,
  flatSearchStep: 20,
  flatSearchRadius: 30,
  flatSearchExtent: 600,
  flatTolerance: 0.001,
} as const;

export type ButtonMask = number;

export interface ScriptStep {
  readonly seconds: number;
  readonly buttons: ButtonMask;
  readonly yawRate: number;
}

export interface FootSlideCase {
  readonly name: string;
  readonly steps: readonly ScriptStep[];
  readonly weapon: WeaponId | null;
}

export interface SlideStats {
  readonly frames: number;
  readonly mean: number;
  readonly p95: number;
  readonly worst: number;
}

export interface FootSlideReport {
  readonly name: string;
  readonly planted: SlideStats;
  readonly plantedMoving: SlideStats;
  readonly clip: SlideStats;
  readonly travelled: number;
  readonly worstChestOffAim: number;
  readonly meanChestOffAim: number;
  readonly worstLegsOffTravel: number;
}

const { FWD, BACK, LEFT, RIGHT, ADS, SPRINT, CROUCH } = BTN;
const idle = (seconds: number): ScriptStep => ({ seconds, buttons: 0, yawRate: 0 });
const hold = (buttons: ButtonMask, seconds: number, yawRate = 0): ScriptStep => ({ seconds, buttons, yawRate });

export const DIRECTIONS: readonly (readonly [string, ButtonMask])[] = [
  ['forward', FWD],
  ['strafe left', LEFT],
  ['strafe right', RIGHT],
  ['backpedal', BACK],
  ['diagonal forward left', FWD | LEFT],
  ['diagonal forward right', FWD | RIGHT],
  ['diagonal back left', BACK | LEFT],
  ['diagonal back right', BACK | RIGHT],
];

export const PACES: readonly (readonly [string, ButtonMask])[] = [['walk', ADS], ['jog', 0]];

export function directionCases(weapon: WeaponId | null): FootSlideCase[] {
  return PACES.flatMap(([pace, extra]) =>
    DIRECTIONS.map(([dir, buttons]): FootSlideCase => ({
      name: `${pace} ${dir}${weapon ? ' armed' : ''}`,
      steps: [idle(0.3), hold(buttons | extra, 2), idle(1)],
      weapon,
    })),
  );
}

export function switchingCases(weapon: WeaponId | null): FootSlideCase[] {
  const tag = weapon ? ' armed' : '';
  return [
    { name: `strafe reversal while turning${tag}`, steps: [idle(0.3), hold(LEFT, 1.5, 1), hold(RIGHT, 1.5, -1), idle(1)], weapon },
    { name: `A/D spam${tag}`, steps: [idle(0.3), ...Array.from({ length: 10 }, (_, i) => hold(i % 2 ? LEFT : RIGHT, 0.22)), idle(1)], weapon },
    { name: `forward then strafe${tag}`, steps: [idle(0.3), hold(FWD, 1), hold(RIGHT, 1), idle(1)], weapon },
    { name: `back left, left, right${tag}`, steps: [idle(0.3), hold(BACK | LEFT, 1), hold(LEFT, 1), hold(RIGHT, 1), idle(1)], weapon },
    { name: `walk strafe reversal${tag}`, steps: [idle(0.3), hold(LEFT | ADS, 1.2), hold(RIGHT | ADS, 1.2), idle(1)], weapon },
  ];
}

export function sprintAndCrouchCases(): FootSlideCase[] {
  return [
    ...([['sprint forward', FWD], ['sprint forward left', FWD | LEFT], ['sprint forward right', FWD | RIGHT]] as const).map(([name, b]): FootSlideCase => ({
      name, steps: [idle(0.3), hold(b | SPRINT, 2), idle(1)], weapon: null,
    })),
    ...([['crouch forward', FWD], ['crouch strafe left', LEFT], ['crouch backpedal', BACK], ['crouch diagonal back right', BACK | RIGHT]] as const).map(([name, b]): FootSlideCase => ({
      name, steps: [hold(CROUCH, 0.5), hold(b | CROUCH, 2), hold(CROUCH, 1)], weapon: null,
    })),
  ];
}

export function findFlatSpot(world: World): { x: number; y: number; z: number } {
  const F = FOOT_SLIDE;
  for (let x = -F.flatSearchExtent; x <= F.flatSearchExtent; x += F.flatSearchStep) {
    for (let z = -F.flatSearchExtent; z <= F.flatSearchExtent; z += F.flatSearchStep) {
      const y = world.groundAt(x, z);
      let flat = true;
      for (let dx = -F.flatSearchRadius; dx <= F.flatSearchRadius && flat; dx += 2) {
        for (let dz = -F.flatSearchRadius; dz <= F.flatSearchRadius && flat; dz += 2) {
          if (Math.abs(world.groundAt(x + dx, z + dz) - y) > F.flatTolerance || world.isDeepWater(x + dx, z + dz) || world.blockedAt(x + dx, y + 0.05, z + dz, 1.8)) flat = false;
        }
      }
      if (flat) return { x, y, z };
    }
  }
  throw new Error('no flat open ground for the foot slide test');
}

function stats(values: readonly number[]): SlideStats {
  const sorted = [...values].sort((a, b) => a - b);
  const mean = values.length ? values.reduce((s, v) => s + v, 0) / values.length : 0;
  return {
    frames: values.length,
    mean,
    p95: sorted[Math.min(sorted.length - 1, Math.floor(0.95 * sorted.length))] ?? 0,
    worst: sorted[sorted.length - 1] ?? 0,
  };
}

function chestBone(model: THREE.Object3D): THREE.Object3D {
  const chest = model.getObjectByName('DEF-spine003') ?? model.getObjectByName('DEF-spine.003');
  if (!chest) throw new Error('rig has no DEF-spine.003');
  return chest;
}

function chestYaw(chest: THREE.Object3D, restLeft: THREE.Vector3, q: THREE.Quaternion, v: THREE.Vector3): number {
  v.copy(restLeft).applyQuaternion(chest.getWorldQuaternion(q));
  return Math.atan2(-v.z, v.x);
}

export function measureFootSlide(assets: CharacterAssets, world: World, c: FootSlideCase): FootSlideReport {
  const F = FOOT_SLIDE;
  const spot = findFlatSpot(world);
  const scene = new THREE.Scene();
  const rig = new CharacterRig(assets, scene);
  const player = createPlayerState(spot.x, spot.y, spot.z, 0);
  const model = rig.root.children[0];
  if (!model) throw new Error('rig has no model');
  const balls = FOOT_SIDES.map((side) => ballBone(model, side));
  const ankles = FOOT_SIDES.map((side) => ankleBone(model, side));
  const ankleRest: (number | null)[] = [null, null];
  const chest = chestBone(model);
  rig.root.updateMatrixWorld(true);
  const chestQ = new THREE.Quaternion();
  const restLeft = new THREE.Vector3(1, 0, 0).applyQuaternion(chest.getWorldQuaternion(chestQ).invert());
  const dtFrame = 1 / F.renderHz;
  const total = F.settleSeconds + c.steps.reduce((s, x) => s + x.seconds, 0);
  const stepAt = (t: number): { readonly step: ScriptStep; readonly since: number } => {
    let acc = F.settleSeconds;
    if (t < acc) return { step: idle(acc), since: t };
    for (const s of c.steps) {
      if (t < acc + s.seconds) return { step: s, since: t - acc };
      acc += s.seconds;
    }
    return { step: c.steps[c.steps.length - 1] ?? idle(0), since: 0 };
  };
  const last: (THREE.Vector3 | null)[] = [null, null];
  const lastClip: (THREE.Vector3 | null)[] = [null, null];
  const lastSwing: (THREE.Vector3 | null)[] = [null, null];
  const planted: number[] = [];
  const plantedMoving: number[] = [];
  const clip: number[] = [];
  const v = new THREE.Vector3();
  let simTime = 0, frameTime = 0, travelled = 0, prevX = player.x, prevZ = player.z, worstChest = 0, chestSin = 0, chestCos = 0, worstLegs = 0, yaw = 0;
  while (frameTime < total) {
    frameTime += dtFrame;
    let steps = 0;
    let buttons = 0;
    let steady = false;
    while (simTime + DT <= frameTime + 1e-9) {
      const at = stepAt(simTime);
      buttons = at.step.buttons;
      steady = at.since > F.steadyAfterSeconds && (buttons & (FWD | BACK | LEFT | RIGHT)) !== 0;
      yaw += at.step.yawRate * DT;
      const frame: InputFrame = { b: buttons | BTN.ACTIVE, yaw: Math.fround(wrapAngle(yaw)), pitch: 0 };
      stepPlayerOnFoot(player, frame, world, DT);
      simTime += DT;
      steps++;
    }
    rig.update({
      dt: dtFrame, simDt: steps * DT, player, weapon: c.weapon, activeHeal: null, hammerActive: false, hammerSwing: 0,
      ads: (buttons & ADS) !== 0, reloading: false, openingChest: false, consuming: false, steerAngle: 0, ground: null,
    });
    if (frameTime <= F.settleSeconds) {
      ankles.forEach((a, k) => { ankleRest[k] = a.getWorldPosition(v).y - player.y; });
      continue;
    }
    travelled += Math.hypot(player.x - prevX, player.z - prevZ);
    prevX = player.x;
    prevZ = player.z;
    const speed = Math.hypot(player.vx, player.vz);
    if (speed > 1) {
      const off = wrapAngle(chestYaw(chest, restLeft, chestQ, v) - player.yaw);
      worstChest = Math.max(worstChest, Math.abs(off));
      chestSin += Math.sin(off);
      chestCos += Math.cos(off);
    }
    FOOT_SIDES.forEach((side, k) => {
      const swing = rig.strideState.swing[side];
      const ankle = ankles[k];
      const midSwing = steady && speed > F.movingAboveSpeed && swing > F.midSwingStart && swing < F.midSwingEnd;
      const local = midSwing && ankle ? rig.root.worldToLocal(ankle.getWorldPosition(new THREE.Vector3())) : null;
      const prior = lastSwing[k];
      if (local && prior) {
        const travel = Math.atan2(player.vx, player.vz);
        const heading = rig.facingYaw + Math.atan2(local.x - prior.x, local.z - prior.z);
        worstLegs = Math.max(worstLegs, Math.abs(wrapAngle(heading - travel)));
      }
      lastSwing[k] = local;
      const rest = ankleRest[k] ?? 0;
      const ankleDown = (ankles[k]?.getWorldPosition(v).y ?? Infinity) - player.y - rest < F.plantedAnkleAboveRestM;
      const contact = ankleDown || (rig.gaitContact[side] && !rig.footPlanter.stepping(side));
      const ball = balls[k];
      if (!ball) return;
      const now = contact ? ball.getWorldPosition(new THREE.Vector3()) : null;
      const clipContact = rig.gaitContact[side] && !rig.footPlanter.stepping(side) && speed > F.movingAboveSpeed;
      const nowClip = clipContact ? rig.footPlanter.animatedBall(side).clone() : null;
      const prev = last[k], prevClip = lastClip[k];
      if (now && prev) {
        const slide = Math.hypot(now.x - prev.x, now.z - prev.z) / dtFrame;
        planted.push(slide);
        if (speed > F.movingAboveSpeed) plantedMoving.push(slide);
      }
      if (nowClip && prevClip) clip.push(Math.hypot(nowClip.x - prevClip.x, nowClip.z - prevClip.z) / dtFrame);
      last[k] = now;
      lastClip[k] = nowClip;
    });
  }
  rig.dispose(scene);
  return { name: c.name, planted: stats(planted), plantedMoving: stats(plantedMoving), clip: stats(clip), travelled, worstChestOffAim: worstChest, meanChestOffAim: Math.abs(Math.atan2(chestSin, chestCos)), worstLegsOffTravel: worstLegs };
}

export function formatFootSlideReport(rows: readonly FootSlideReport[]): string {
  const head = 'case                                  frames  planted mean  p95    worst  | moving frames  mean   p95  | clip mean  p95    worst  | travelled  chest off aim mean  worst  legs off travel';
  const f = (n: number, w: number): string => n.toFixed(3).padStart(w);
  const lines = rows.map((r) =>
    `${r.name.padEnd(37)} ${String(r.planted.frames).padStart(6)} ${f(r.planted.mean, 13)} ${f(r.planted.p95, 6)} ${f(r.planted.worst, 7)}  | ${String(r.plantedMoving.frames).padStart(13)} ${f(r.plantedMoving.mean, 6)} ${f(r.plantedMoving.p95, 5)}  | ${f(r.clip.mean, 9)} ${f(r.clip.p95, 6)} ${f(r.clip.worst, 7)}  | ${f(r.travelled, 9)} ${f(r.meanChestOffAim, 19)} ${f(r.worstChestOffAim, 6)} ${f(r.worstLegsOffTravel, 16)}`,
  );
  return [head, ...lines].join('\n');
}
