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
  settleSeconds: 0.4,
  naturalSlideLimitMS: 1.35,
  combatChestOffAimLimitRadians: 0.45,
  unarmedFacingOffTravelLimitRadians: 0.28,
  minToeFlexRadians: 0.08,
  minSpineMotionRadians: 0.03,
  minSoleClearanceM: -0.025,
  maxBoneStepM: 0.35,
  steadyAfterSeconds: 0.55,
  movingAboveSpeed: 0.9,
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

export interface LocomotionCase {
  readonly name: string;
  readonly steps: readonly ScriptStep[];
  readonly weapon: WeaponId | null;
  readonly expectAimFacing: boolean;
}

export interface SlideStats {
  readonly frames: number;
  readonly mean: number;
  readonly p95: number;
  readonly worst: number;
}

export interface LocomotionReport {
  readonly name: string;
  readonly clipSlide: SlideStats;
  readonly travelled: number;
  readonly meanFacingOffTravel: number;
  readonly meanChestOffAim: number;
  readonly toeFlexRange: number;
  readonly spineMotionRange: number;
  readonly minSoleY: number;
  readonly maxAnkleJump: number;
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

export function unarmedExplorationCases(): LocomotionCase[] {
  return DIRECTIONS.map(([dir, buttons]): LocomotionCase => ({
    name: `unarmed ${dir}`,
    steps: [idle(0.25), hold(buttons, 1.6), idle(0.6)],
    weapon: null,
    expectAimFacing: false,
  }));
}

export function combatStrafeCases(): LocomotionCase[] {
  return DIRECTIONS.map(([dir, buttons]): LocomotionCase => ({
    name: `combat ads ${dir}`,
    steps: [idle(0.25), hold(buttons | ADS, 1.6), idle(0.6)],
    weapon: 'ar',
    expectAimFacing: true,
  }));
}

export function transitionCases(): LocomotionCase[] {
  return [
    { name: 'unarmed sprint forward', steps: [idle(0.2), hold(FWD | SPRINT, 1.6), idle(0.6)], weapon: null, expectAimFacing: false },
    { name: 'unarmed sprint diagonal', steps: [idle(0.2), hold(FWD | LEFT | SPRINT, 1.6), idle(0.6)], weapon: null, expectAimFacing: false },
    { name: 'unarmed A/D reversals', steps: [idle(0.2), ...Array.from({ length: 6 }, (_, i) => hold(i % 2 ? LEFT : RIGHT, 0.45)), idle(0.6)], weapon: null, expectAimFacing: false },
    { name: 'combat crouch walk', steps: [hold(CROUCH, 0.3), hold(FWD | CROUCH, 1.5), hold(CROUCH, 0.5)], weapon: 'ar', expectAimFacing: true },
    { name: 'combat strafe reversal', steps: [idle(0.2), hold(LEFT | ADS, 1.0), hold(RIGHT | ADS, 1.0), idle(0.6)], weapon: 'ar', expectAimFacing: true },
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
  throw new Error('no flat open ground for locomotion test');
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

function boneByName(model: THREE.Object3D, a: string, b: string): THREE.Object3D {
  const found = model.getObjectByName(a) ?? model.getObjectByName(b);
  if (!found) throw new Error(`rig has no ${a}`);
  return found;
}

function chestYaw(chest: THREE.Object3D, restLeft: THREE.Vector3, q: THREE.Quaternion, v: THREE.Vector3): number {
  v.copy(restLeft).applyQuaternion(chest.getWorldQuaternion(q));
  return Math.atan2(-v.z, v.x);
}

export function measureLocomotion(assets: CharacterAssets, world: World, c: LocomotionCase): LocomotionReport {
  const F = FOOT_SLIDE;
  const spot = findFlatSpot(world);
  const scene = new THREE.Scene();
  const rig = new CharacterRig(assets, scene);
  const player = createPlayerState(spot.x, spot.y, spot.z, 0);
  const model = rig.root.children[0];
  if (!model) throw new Error('rig has no model');
  const balls = FOOT_SIDES.map((side) => ballBone(model, side));
  const ankles = FOOT_SIDES.map((side) => ankleBone(model, side));
  const chest = boneByName(model, 'DEF-spine003', 'DEF-spine.003');
  const toeL = ballBone(model, 'L');
  rig.root.updateMatrixWorld(true);
  const chestQ = new THREE.Quaternion();
  const restLeft = new THREE.Vector3(1, 0, 0).applyQuaternion(chest.getWorldQuaternion(chestQ).invert());
  const toeRestQ = toeL.quaternion.clone();
  const chestRestQ = chest.quaternion.clone();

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

  const lastBall: (THREE.Vector3 | null)[] = [null, null];
  const lastAnkle: (THREE.Vector3 | null)[] = [null, null];
  const clipSlides: number[] = [];
  const facingErrors: number[] = [];
  const chestAimErrors: number[] = [];
  let minToeAngle = Infinity, maxToeAngle = -Infinity;
  let minSpineAngle = Infinity, maxSpineAngle = -Infinity;
  let minSoleY = Infinity, maxAnkleJump = 0;
  let simTime = 0, frameTime = 0, travelled = 0, prevX = player.x, prevZ = player.z, yaw = 0;
  const v = new THREE.Vector3();

  while (frameTime < total) {
    frameTime += dtFrame;
    let steps = 0, buttons = 0, steady = false;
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
      ads: (buttons & ADS) !== 0, reloading: false, openingChest: false, consuming: false, steerAngle: 0, ground: () => spot.y,
    });
    if (frameTime <= F.settleSeconds) continue;

    travelled += Math.hypot(player.x - prevX, player.z - prevZ);
    prevX = player.x;
    prevZ = player.z;
    const speed = Math.hypot(player.vx, player.vz);

    if (steady && speed > F.movingAboveSpeed) {
      const travelYaw = Math.atan2(player.vx, player.vz);
      facingErrors.push(Math.abs(wrapAngle(rig.facingYaw - travelYaw)));
      chestAimErrors.push(Math.abs(wrapAngle(chestYaw(chest, restLeft, chestQ, v) - player.yaw)));
      const toeAngle = toeL.quaternion.angleTo(toeRestQ);
      minToeAngle = Math.min(minToeAngle, toeAngle);
      maxToeAngle = Math.max(maxToeAngle, toeAngle);
      const spineAngle = chest.quaternion.angleTo(chestRestQ);
      minSpineAngle = Math.min(minSpineAngle, spineAngle);
      maxSpineAngle = Math.max(maxSpineAngle, spineAngle);
    }

    FOOT_SIDES.forEach((side, k) => {
      const ankle = ankles[k];
      const ball = balls[k];
      if (!ankle || !ball) return;
      const ankleWorld = ankle.getWorldPosition(new THREE.Vector3());
      const ballWorld = ball.getWorldPosition(new THREE.Vector3());
      minSoleY = Math.min(minSoleY, ballWorld.y - player.y);
      const prevA = lastAnkle[k];
      if (prevA) maxAnkleJump = Math.max(maxAnkleJump, ankleWorld.distanceTo(prevA));
      lastAnkle[k] = ankleWorld;

      const inContact = rig.gaitContact[side] && speed > F.movingAboveSpeed && steady;
      const prevB = lastBall[k];
      if (inContact && prevB) {
        clipSlides.push(Math.hypot(ballWorld.x - prevB.x, ballWorld.z - prevB.z) / dtFrame);
      }
      lastBall[k] = inContact ? ballWorld : null;
    });
  }

  rig.dispose(scene);
  const meanOf = (arr: readonly number[]) => arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : 0;
  return {
    name: c.name,
    clipSlide: stats(clipSlides),
    travelled,
    meanFacingOffTravel: meanOf(facingErrors),
    meanChestOffAim: meanOf(chestAimErrors),
    toeFlexRange: Number.isFinite(minToeAngle) ? maxToeAngle - minToeAngle : 0,
    spineMotionRange: Number.isFinite(minSpineAngle) ? maxSpineAngle - minSpineAngle : 0,
    minSoleY,
    maxAnkleJump,
  };
}

export function formatLocomotionReport(rows: readonly LocomotionReport[]): string {
  const head = 'case                           slide mean  p95   | faceOffTravel  chestOffAim | toeFlex  spineRng | minSole  maxJump';
  const f = (n: number, w: number): string => n.toFixed(3).padStart(w);
  const lines = rows.map((r) =>
    `${r.name.padEnd(30)} ${f(r.clipSlide.mean, 10)} ${f(r.clipSlide.p95, 5)} | ${f(r.meanFacingOffTravel, 13)} ${f(r.meanChestOffAim, 12)} | ${f(r.toeFlexRange, 7)} ${f(r.spineMotionRange, 9)} | ${f(r.minSoleY, 7)} ${f(r.maxAnkleJump, 8)}`,
  );
  return [head, ...lines].join('\n');
}
