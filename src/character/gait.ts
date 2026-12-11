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

export const GAIT_MEASURE = {
  samplesPerCycle: 60,
  ankleContactBand: 0.032,
  ballContactBand: 0.04,
  minStanceSamples: 3,
  minStrideLength: 0.3,
  plantedStepTolerance: 0.25,
} as const;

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

function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? (sorted[mid] ?? 0) : ((sorted[mid - 1] ?? 0) + (sorted[mid] ?? 0)) / 2;
}

export interface GaitLayer {
  readonly clip: THREE.AnimationClip;
  readonly weight: number;
  readonly phaseAt: (phase: number) => number;
}

export function measureClipGait(model: THREE.Object3D, clip: THREE.AnimationClip): ClipGait {
  return measureLayeredGait(model, clip.name, clip.duration, [{ clip, weight: 1, phaseAt: (p) => p }]);
}

export function measureLayeredGait(model: THREE.Object3D, label: string, duration: number, layers: readonly GaitLayer[]): ClipGait {
  const N = GAIT_MEASURE.samplesPerCycle;
  const mixer = new THREE.AnimationMixer(model);
  const actions = layers.map((l) => {
    const action = mixer.clipAction(l.clip);
    action.play();
    action.setEffectiveWeight(l.weight);
    return action;
  });
  const ankles = FOOT_SIDES.map((s) => ankleBone(model, s));
  const balls = FOOT_SIDES.map((s) => ballBone(model, s));
  const toModel = new THREE.Matrix4();
  const ankleSamples: THREE.Vector3[][] = [[], []];
  const ballSamples: THREE.Vector3[][] = [[], []];

  for (let i = 0; i < N; i++) {
    layers.forEach((l, k) => {
      const action = actions[k];
      if (action) action.time = l.phaseAt(i / N) * l.clip.duration;
    });
    mixer.update(0);
    model.updateMatrixWorld(true);
    toModel.copy(model.parent ? model.parent.matrixWorld : new THREE.Matrix4()).invert();
    ankles.forEach((a, k) => ankleSamples[k]?.push(a.getWorldPosition(new THREE.Vector3()).applyMatrix4(toModel)));
    balls.forEach((b, k) => ballSamples[k]?.push(b.getWorldPosition(new THREE.Vector3()).applyMatrix4(toModel)));
  }
  for (const action of actions) action.stop();
  mixer.uncacheRoot(model);
  const clip = { name: label };

  const measureFoot = (k: number): FootContact & { perCycle: number } => {
    const ankle = ankleSamples[k] ?? [];
    const pts = ballSamples[k] ?? [];
    const lowestAnkle = Math.min(...ankle.map((p) => p.y));
    const lowestBall = Math.min(...pts.map((p) => p.y));
    const run = longestCyclicRun(
      pts.map((p, i) => p.y < lowestBall + GAIT_MEASURE.ballContactBand || (ankle[i]?.y ?? Infinity) < lowestAnkle + GAIT_MEASURE.ankleContactBand),
    );
    if (run.length < GAIT_MEASURE.minStanceSamples) throw new Error(`${clip.name}: foot ${FOOT_SIDES[k] ?? k} never stays down`);
    const stepAt = (j: number): { readonly x: number; readonly z: number } => {
      const a = pts[(run.start + j) % N];
      const b = pts[(run.start + j + 1) % N];
      return a && b ? { x: b.x - a.x, z: b.z - a.z } : { x: 0, z: 0 };
    };
    const steps = Array.from({ length: Math.max(0, run.length - 1) }, (_, j) => stepAt(j));
    const mx = median(steps.map((v) => v.x));
    const mz = median(steps.map((v) => v.z));
    const perSample = Math.hypot(mx, mz);
    const strays = (v: { readonly x: number; readonly z: number }): boolean => Math.hypot(v.x - mx, v.z - mz) > perSample * GAIT_MEASURE.plantedStepTolerance;
    let start = run.start;
    let length = run.length;
    if (perSample * N > GAIT_MEASURE.minStrideLength) {
      while (length > GAIT_MEASURE.minStanceSamples && strays(stepAt(start - run.start))) {
        start++;
        length--;
      }
      while (length > GAIT_MEASURE.minStanceSamples && strays(stepAt(start - run.start + length - 2))) length--;
    }
    const first = pts[start % N];
    const last = pts[(start + length - 1) % N];
    if (!first || !last) throw new Error(`${clip.name}: no foot samples`);
    return {
      down: (start % N) / N,
      up: ((start + length - 1) % N) / N,
      travel: Math.hypot(last.x - first.x, last.z - first.z),
      perCycle: perSample * N,
    };
  };

  const L = measureFoot(0);
  const R = measureFoot(1);
  const strideLength = (L.perCycle + R.perCycle) * 0.5;
  if (!(strideLength > GAIT_MEASURE.minStrideLength)) throw new Error(`${clip.name}: planted feet do not travel, stride ${strideLength.toFixed(3)} m`);
  return {
    strideLength,
    duration,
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
