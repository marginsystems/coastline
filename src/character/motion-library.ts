import * as THREE from 'three';
import { MOTION_DATA } from '../../sim/motion-data.ts';

const FORMAT = { header: 4, hip: 3, quat: 4, feet: 6, trajectory: 4, limit: 4096 } as const;

export interface Take {
  readonly name: string;
  readonly chest: readonly [number, number];
  readonly source: string;
  readonly start: number;
  readonly frames: number;
  readonly fps: number;
  readonly contacts: readonly number[];
  readonly distance: number;
  readonly turn: number;
  readonly sha256: string;
  readonly digest: string;
  readonly measure?: readonly number[];
}

export interface MotionSample {
  readonly left: THREE.Vector3;
  readonly right: THREE.Vector3;
  readonly velocity: THREE.Vector3;
  readonly path: THREE.Vector3;
  readonly yaw: number;
  readonly contact: number;
  readonly time: number;
}

export interface Motion {
  readonly take: Take;
  readonly clip: THREE.AnimationClip;
  readonly poses: readonly MotionSample[];
}

export type MotionLibrary = ReadonlyMap<string, Motion>;

function channel(block: Float32Array, width: number, offset: number, count: number): Float32Array {
  const buffer = new Float32Array((block.length / width) * count);
  for (let i = 0; i < block.length / width; i++) {
    const at = i * width + offset;
    buffer.set(block.subarray(at, at + count), i * count);
  }
  return buffer;
}

function posesFor(take: Take, block: Float32Array, width: number): MotionSample[] {
  const at = (i: number) => i * width + width - FORMAT.feet - FORMAT.trajectory;
  const vector = (i: number, start: number) => new THREE.Vector3().fromArray(block, at(i) + start);
  const poses: MotionSample[] = [];
  for (let i = 0; i < take.frames; i++) {
    const from = Math.max(i - 1, 0), to = Math.min(i + 1, take.frames - 1);
    const velocity = vector(to, 6).sub(vector(from, 6)).multiplyScalar(take.fps / (to - from));
    const left = vector(i, 0), right = vector(i, 3);
    poses.push({
      left, right, velocity, path: vector(i, 6), time: i / take.fps,
      yaw: (block[at(i) + 9] ?? 0) * take.turn,
      contact: Number(left.y < 0.046) + 2 * Number(right.y < 0.046),
    });
  }
  return poses;
}

export function readMotionLibrary(bytes: ArrayBuffer, requireDefaults = true): MotionLibrary {
  const size = new DataView(bytes).getUint32(0, true);
  const { bones, clips } = JSON.parse(new TextDecoder().decode(new Uint8Array(bytes, FORMAT.header, size))) as { bones: string[]; clips: Take[] };
  const motions = new Map<string, Motion>();
  const width = FORMAT.hip + bones.length * FORMAT.quat + FORMAT.feet + FORMAT.trajectory;
  let offset = size + FORMAT.header;
  for (const take of clips) {
    if (motions.has(take.name) || take.frames < 2 || take.frames > FORMAT.limit || ![30, 60].includes(take.fps)) {
      throw new Error('Invalid motion take ' + take.name);
    }
    const block = new Float32Array(bytes, offset, width * take.frames);
    const times = Float32Array.from({ length: take.frames }, (_, i) => i / take.fps);
    const tracks: THREE.KeyframeTrack[] = [new THREE.VectorKeyframeTrack('DEF-hips.position', times, channel(block, width, 0, FORMAT.hip))];
    bones.forEach((name, i) => {
      tracks.push(new THREE.QuaternionKeyframeTrack(THREE.PropertyBinding.sanitizeNodeName(name) + '.quaternion', times, channel(block, width, FORMAT.hip + i * FORMAT.quat, FORMAT.quat)));
    });
    const clip = new THREE.AnimationClip(take.name, (take.frames - 1) / take.fps, tracks);
    motions.set(take.name, { take, clip, poses: posesFor(take, block, width) });
    offset += block.byteLength;
  }
  if (requireDefaults) {
    for (const name of Object.keys(MOTION_DATA)) {
      if (!motions.has(name)) throw new Error('Missing motion ' + name);
    }
  }
  if (offset !== bytes.byteLength) throw new Error('Invalid motion library size');
  return motions;
}

export function mergeMotionLibraries(base: MotionLibrary, overlay: MotionLibrary): MotionLibrary {
  const merged = new Map<string, Motion>(base);
  for (const [name, motion] of overlay) merged.set(name, motion);
  return merged;
}

export function measureFor(library: MotionLibrary | undefined, key: string): readonly number[] | undefined {
  const custom = library?.get(key)?.take.measure;
  if (custom && custom.length >= 37) return custom;
  if (Object.hasOwn(MOTION_DATA, key)) return MOTION_DATA[key as keyof typeof MOTION_DATA];
  return undefined;
}
