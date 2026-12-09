import * as THREE from 'three';

export const FOOT_SIDES = ['L', 'R'] as const;
export type FootSide = (typeof FOOT_SIDES)[number];

export interface FootContact {
  readonly down: number;
  readonly up: number;
  readonly travel: number;
}

export interface ClipGait {
  readonly strideLength: number;
  readonly duration: number;
  readonly contacts: Readonly<Record<FootSide, FootContact>>;
}

export interface StanceSlot {
  readonly x: number;
  readonly z: number;
}

export type Stance = Readonly<Record<FootSide, StanceSlot>>;

const SAMPLES_PER_CYCLE = 60;
const ANKLE_CONTACT_BAND = 0.032;
const BALL_CONTACT_BAND = 0.024;
const MIN_STANCE_SAMPLES = 3;

export function ankleBone(model: THREE.Object3D, side: FootSide): THREE.Object3D {
  const ankle = model.getObjectByName(`DEF-foot.${side}`) ?? model.getObjectByName(`DEF-foot${side}`);
  if (!ankle) throw new Error(`rig has no DEF-foot.${side}`);
  return ankle;
}

export function ballBone(model: THREE.Object3D, side: FootSide): THREE.Object3D {
  const ball = model.getObjectByName(`DEF-toe.${side}`) ?? model.getObjectByName(`DEF-toe${side}`);
  if (!ball) throw new Error(`rig has no DEF-toe.${side}`);
  return ball;
}

function longestCyclicRun(flags: readonly boolean[]): { start: number; length: number } {
  const n = flags.length;
  let best = { start: 0, length: 0 };
  for (let s = 0; s < n; s++) {
    if (!flags[s] || flags[(s - 1 + n) % n]) continue;
    let len = 0;
    while (len < n && flags[(s + len) % n]) len++;
    if (len > best.length) best = { start: s, length: len };
  }
  if (best.length === 0 && flags.every(Boolean)) best = { start: 0, length: n };
  return best;
}

const wrap01 = (x: number): number => ((x % 1) + 1) % 1;

export function inContactWindow(phase: number, c: FootContact): boolean {
  return wrap01(phase - c.down) <= wrap01(c.up - c.down);
}

export function swingProgress(phase: number, c: FootContact): number {
  if (inContactWindow(phase, c)) return -1;
  const span = Math.max(1e-4, wrap01(c.down - c.up));
  return wrap01(phase - c.up) / span;
}

export function measureClipGait(model: THREE.Object3D, clip: THREE.AnimationClip, fallbackStride: number): ClipGait {
  const mixer = new THREE.AnimationMixer(model);
  const action = mixer.clipAction(clip);
  action.play();
  const ankles = FOOT_SIDES.map((s) => ankleBone(model, s));
  const balls = FOOT_SIDES.map((s) => ballBone(model, s));
  const toModel = new THREE.Matrix4();
  const ankleSamples: THREE.Vector3[][] = [[], []];
  const ballSamples: THREE.Vector3[][] = [[], []];

  for (let i = 0; i < SAMPLES_PER_CYCLE; i++) {
    action.time = (i / SAMPLES_PER_CYCLE) * clip.duration;
    mixer.update(0);
    model.updateMatrixWorld(true);
    toModel.copy(model.parent ? model.parent.matrixWorld : new THREE.Matrix4()).invert();
    ankles.forEach((a, k) => ankleSamples[k]?.push(a.getWorldPosition(new THREE.Vector3()).applyMatrix4(toModel)));
    balls.forEach((b, k) => ballSamples[k]?.push(b.getWorldPosition(new THREE.Vector3()).applyMatrix4(toModel)));
  }
  action.stop();
  mixer.uncacheRoot(model);

  const measureFoot = (k: number, defaultDown: number): FootContact & { perCycle: number } => {
    const ankle = ankleSamples[k] ?? [];
    const pts = ballSamples[k] ?? [];
    const lowestAnkle = Math.min(...ankle.map((p) => p.y));
    const lowestBall = Math.min(...pts.map((p) => p.y));
    const run = longestCyclicRun(
      pts.map((p, i) => p.y < lowestBall + BALL_CONTACT_BAND || (ankle[i]?.y ?? Infinity) < lowestAnkle + ANKLE_CONTACT_BAND),
    );
    if (run.length < MIN_STANCE_SAMPLES) {
      return { down: defaultDown, up: wrap01(defaultDown + 0.45), travel: fallbackStride * 0.45, perCycle: fallbackStride };
    }
    const first = pts[run.start];
    const last = pts[(run.start + run.length - 1) % pts.length];
    if (!first || !last) {
      return { down: defaultDown, up: wrap01(defaultDown + 0.45), travel: fallbackStride * 0.45, perCycle: fallbackStride };
    }
    const travel = Math.hypot(last.x - first.x, last.z - first.z);
    const stanceFraction = Math.max(0.15, (run.length - 1) / SAMPLES_PER_CYCLE);
    const perCycle = travel > 0.08 ? travel / stanceFraction : fallbackStride;
    return {
      down: run.start / SAMPLES_PER_CYCLE,
      up: ((run.start + run.length - 1) % SAMPLES_PER_CYCLE) / SAMPLES_PER_CYCLE,
      travel,
      perCycle,
    };
  };

  const L = measureFoot(0, 0.05);
  const R = measureFoot(1, 0.55);
  const rawStride = (L.perCycle + R.perCycle) * 0.5;
  const strideLength = Math.max(0.6, Math.min(4.2, rawStride));
  return {
    strideLength,
    duration: clip.duration,
    contacts: {
      L: { down: L.down, up: L.up, travel: L.travel },
      R: { down: R.down, up: R.up, travel: R.travel },
    },
  };
}

export function measureStance(model: THREE.Object3D, clip: THREE.AnimationClip): { readonly stance: Stance; readonly minSoleY: number } {
  const mixer = new THREE.AnimationMixer(model);
  const action = mixer.clipAction(clip);
  action.play();
  const balls = FOOT_SIDES.map((s) => ballBone(model, s));
  const ankles = FOOT_SIDES.map((s) => ankleBone(model, s));
  const toModel = new THREE.Matrix4();
  const sum = FOOT_SIDES.map(() => new THREE.Vector3());
  const p = new THREE.Vector3();
  const samples = 12;
  let minSoleY = Infinity;

  for (let i = 0; i < samples; i++) {
    action.time = (i / samples) * clip.duration;
    mixer.update(0);
    model.updateMatrixWorld(true);
    toModel.copy(model.parent ? model.parent.matrixWorld : new THREE.Matrix4()).invert();
    balls.forEach((b, k) => {
      const pos = b.getWorldPosition(p).applyMatrix4(toModel);
      sum[k]?.add(pos);
      if (pos.y < minSoleY) minSoleY = pos.y;
    });
    ankles.forEach((a) => {
      const pos = a.getWorldPosition(p).applyMatrix4(toModel);
      if (pos.y < minSoleY) minSoleY = pos.y;
    });
  }
  action.stop();
  mixer.uncacheRoot(model);
  const slot = (k: number): StanceSlot => {
    const s = sum[k] ?? new THREE.Vector3();
    return { x: s.x / samples, z: s.z / samples };
  };
  return { stance: { L: slot(0), R: slot(1) }, minSoleY: Number.isFinite(minSoleY) ? minSoleY : 0 };
}
