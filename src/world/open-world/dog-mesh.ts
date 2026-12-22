import * as THREE from 'three';
import { clamp, lerp, smoothstep } from '../../../sim/math.ts';

export const DOG_BREEDS = ['golden', 'husky', 'corgi', 'lab', 'terrier'] as const;
export type DogBreed = (typeof DOG_BREEDS)[number];

type Tone = readonly [top: number, low: number, split: number];

export interface DogShape {
  readonly tall: number;
  readonly length: number;
  readonly width: number;
  readonly depth: number;
  readonly head: number;
  readonly snout: number;
  readonly neck: readonly [rise: number, reach: number, girth: number];
  readonly ears: 'floppy' | 'pointed';
  readonly earSize: number;
  readonly tail: readonly [length: number, start: number, curl: number, girth: number];
  readonly leg: number;
  readonly tones: { readonly trunk: Tone; readonly head: Tone; readonly leg: Tone; readonly tail: Tone; readonly ear: number };
  readonly collar: number;
}

export const DOG_SHAPES: Record<DogBreed, DogShape> = {
  golden: {
    tall: 0.57, length: 0.43, width: 0.125, depth: 0.165, head: 0.078, snout: 0.082, neck: [0.11, 0.12, 0.1], ears: 'floppy', earSize: 1,
    tail: [0.36, -0.2, 0.9, 0.046], leg: 0.036, collar: 0x9c3529,
    tones: { trunk: [0xb98343, 0xdcbd8a, -0.45], head: [0xc2904f, 0xe0c597, -0.3], leg: [0xbd8a4a, 0xdcc090, 0.55], tail: [0xc08d4c, 0xe2c898, -0.1], ear: 0xa06c35 },
  },
  husky: {
    tall: 0.56, length: 0.42, width: 0.115, depth: 0.15, head: 0.075, snout: 0.076, neck: [0.11, 0.11, 0.096], ears: 'pointed', earSize: 0.86,
    tail: [0.42, 1.15, 3.1, 0.048], leg: 0.033, collar: 0x2c5f8a,
    tones: { trunk: [0x4b5057, 0xe6e6e2, -0.12], head: [0x4d525a, 0xecebe6, 0.12], leg: [0x8b8f93, 0xeceae4, 0.24], tail: [0x565b62, 0xe2e1dc, -0.25], ear: 0x3c4046 },
  },
  corgi: {
    tall: 0.31, length: 0.35, width: 0.1, depth: 0.108, head: 0.067, snout: 0.06, neck: [0.09, 0.075, 0.082], ears: 'pointed', earSize: 1.2,
    tail: [0.07, 0.3, 0.2, 0.026], leg: 0.029, collar: 0x25705f,
    tones: { trunk: [0xb5713a, 0xf0e8da, -0.25], head: [0xb9763e, 0xf1eadd, -0.05], leg: [0xba7a44, 0xf2ebdf, 0.3], tail: [0xb5713a, 0xecdfcb, -0.3], ear: 0xa4622f },
  },
  lab: {
    tall: 0.57, length: 0.44, width: 0.118, depth: 0.155, head: 0.078, snout: 0.084, neck: [0.1, 0.125, 0.09], ears: 'floppy', earSize: 0.9,
    tail: [0.34, -0.35, 0.6, 0.026], leg: 0.035, collar: 0xb86a24,
    tones: { trunk: [0x3a2a20, 0x4a3628, -0.5], head: [0x3d2c22, 0x4d392b, -0.4], leg: [0x3a2a20, 0x47342a, 0.6], tail: [0x3a2a20, 0x4a3628, -0.4], ear: 0x2f2119 },
  },
  terrier: {
    tall: 0.34, length: 0.25, width: 0.078, depth: 0.098, head: 0.058, snout: 0.048, neck: [0.085, 0.07, 0.056], ears: 'pointed', earSize: 0.8,
    tail: [0.14, 1.15, 0.5, 0.015], leg: 0.021, collar: 0x2f4f7f,
    tones: { trunk: [0x4d3c30, 0xb8966b, 0.1], head: [0xa27c51, 0xd2b88f, -0.2], leg: [0xa88257, 0xc9ab80, 0.5], tail: [0x55443a, 0xa9855a, -0.3], ear: 0x6d5038 },
  },
};

export const DOG_JOINTS = [
  'body', 'chest', 'neck', 'head', 'jaw', 'tail0', 'tail1', 'tail2',
  'foreUpperL', 'foreLowerL', 'forePawL', 'foreUpperR', 'foreLowerR', 'forePawR',
  'hindUpperL', 'hindLowerL', 'hindPawL', 'hindUpperR', 'hindLowerR', 'hindPawR',
] as const;
export type DogJoint = (typeof DOG_JOINTS)[number];

const PARENTS: Partial<Record<DogJoint, DogJoint>> = {
  chest: 'body', neck: 'chest', head: 'neck', jaw: 'head', tail0: 'body', tail1: 'tail0', tail2: 'tail1',
  foreUpperL: 'chest', foreLowerL: 'foreUpperL', forePawL: 'foreLowerL', foreUpperR: 'chest', foreLowerR: 'foreUpperR', forePawR: 'foreLowerR',
  hindUpperL: 'body', hindLowerL: 'hindUpperL', hindPawL: 'hindLowerL', hindUpperR: 'body', hindLowerR: 'hindUpperR', hindPawR: 'hindLowerR',
};

export type Point = readonly [x: number, y: number, z: number];

export interface LegPlan {
  readonly upper: Point;
  readonly lower: Point;
  readonly ankle: Point;
  readonly foot: Point;
}

export interface DogPlan {
  readonly joints: Record<DogJoint, Point>;
  readonly fore: LegPlan;
  readonly hind: LegPlan;
  readonly collar: Point;
  readonly rump: number;
  readonly tail: readonly Point[];
}

export function dogPlan(shape: DogShape): DogPlan {
  const { tall, length, width, depth, head, neck, tail } = shape;
  const front = length * 0.5, back = -length * 0.5, foreX = width * 0.56, hindX = width * 0.6;
  const fore: LegPlan = {
    upper: [foreX, tall * 0.68, front], lower: [foreX, tall * 0.43, front - tall * 0.085],
    ankle: [foreX, tall * 0.15, front - tall * 0.02], foot: [foreX, 0, front],
  };
  const hind: LegPlan = {
    upper: [hindX, tall * 0.7, back], lower: [hindX, tall * 0.44, back + tall * 0.12],
    ankle: [hindX, tall * 0.23, back - tall * 0.14], foot: [hindX, 0, back - tall * 0.09],
  };
  const right = ([x, y, z]: Point): Point => [-x, y, z];
  const neckBase: Point = [0, tall - depth * 0.55, front + width * 0.45];
  const headBase: Point = [0, tall + neck[0], front + neck[1] + width * 0.3];
  const tailBase: Point = [0, tall - depth * 0.42, back - width * 0.72];
  const tailAt = (share: number): Point => {
    const [x, y, z] = tailBase;
    let py = y, pz = z;
    for (let i = 0; i < 24 * share; i++) {
      const angle = tail[1] + tail[2] * (i / 24);
      py += Math.sin(angle) * tail[0] / 24;
      pz -= Math.cos(angle) * tail[0] / 24;
    }
    return [x, py, pz];
  };
  return {
    fore, hind, rump: depth * 0.72, tail: Array.from({ length: 9 }, (_, i) => tailAt(i / 8)),
    collar: [0, lerp(neckBase[1], headBase[1], 0.52), lerp(neckBase[2], headBase[2], 0.52)],
    joints: {
      body: [0, tall - depth * 0.85, back], chest: [0, tall - depth * 0.95, front * 0.35], neck: neckBase, head: headBase,
      jaw: [0, headBase[1] - head * 0.42, headBase[2] + head * 0.6],
      tail0: tailBase, tail1: tailAt(0.375), tail2: tailAt(0.75),
      foreUpperL: fore.upper, foreLowerL: fore.lower, forePawL: fore.ankle,
      foreUpperR: right(fore.upper), foreLowerR: right(fore.lower), forePawR: right(fore.ankle),
      hindUpperL: hind.upper, hindLowerL: hind.lower, hindPawL: hind.ankle,
      hindUpperR: right(hind.upper), hindLowerR: right(hind.lower), hindPawR: right(hind.ankle),
    },
  };
}

interface Ring {
  readonly at: Point;
  readonly w: number;
  readonly h: number;
  readonly bone: DogJoint;
  readonly blend?: DogJoint;
  readonly share?: number;
}

const SIDES = 12;
const boneIndex = (name: DogJoint): number => DOG_JOINTS.indexOf(name);

function createBuilder() {
  const positions: number[] = [], normals: number[] = [], uvs: number[] = [], colours: number[] = [], bones: number[] = [], weights: number[] = [], index: number[] = [];
  const top = new THREE.Color(), low = new THREE.Color(), mixed = new THREE.Color();
  const push = (at: THREE.Vector3, normal: THREE.Vector3, u: number, v: number, colour: THREE.Color, ring: Pick<Ring, 'bone' | 'blend' | 'share'>): void => {
    positions.push(at.x, at.y, at.z);
    normals.push(normal.x, normal.y, normal.z);
    uvs.push(u, v);
    colours.push(colour.r, colour.g, colour.b);
    const share = ring.blend ? ring.share ?? 0.5 : 0;
    bones.push(boneIndex(ring.bone), ring.blend ? boneIndex(ring.blend) : 0, 0, 0);
    weights.push(1 - share, share, 0, 0);
  };
  return {
    loft(open: readonly Ring[], tone: Tone, along = false, square = 1) {
      const first = open[0], final = open[open.length - 1];
      if (!first || !final) return;
      const rings = [{ ...first, w: 0, h: 0 }, ...open, { ...final, w: 0, h: 0 }];
      const base = positions.length / 3, count = rings.length;
      const tangent = new THREE.Vector3(), up = new THREE.Vector3(), right = new THREE.Vector3(1, 0, 0), at = new THREE.Vector3(), normal = new THREE.Vector3();
      let travelled = 0;
      rings.forEach((ring, i) => {
        const before = rings[Math.max(0, i === count - 1 ? i - 2 : i - 1)] ?? ring, after = rings[Math.min(count - 1, i === 0 ? 2 : i + 1)] ?? ring;
        tangent.set(0, after.at[1] - before.at[1], after.at[2] - before.at[2]).normalize();
        up.crossVectors(tangent, right).normalize();
        if (i > 0) travelled += Math.hypot(ring.at[1] - before.at[1], ring.at[2] - before.at[2]);
        const run = Math.max(1e-4, Math.hypot(after.at[1] - before.at[1], after.at[2] - before.at[2]));
        const taper = ((before.w + before.h) - (after.w + after.h)) / (2 * run);
        for (let s = 0; s <= SIDES; s++) {
          const angle = (s / SIDES) * Math.PI * 2, c = Math.cos(angle), n = Math.sin(angle);
          const cx = Math.sign(c) * Math.abs(c) ** square, cy = Math.sign(n) * Math.abs(n) ** square;
          at.set(ring.at[0], ring.at[1], ring.at[2]).addScaledVector(right, cx * ring.w).addScaledVector(up, cy * ring.h);
          normal.set(0, 0, 0).addScaledVector(right, c * ring.h).addScaledVector(up, n * ring.w).normalize().addScaledVector(tangent, clamp(taper, -4, 4)).normalize();
          const level = along ? i / Math.max(1, count - 1) : -n;
          const share = along ? smoothstep(tone[2] - 0.12, tone[2] + 0.12, level) : smoothstep(-tone[2] - 0.22, -tone[2] + 0.22, level);
          push(at, normal, (s / SIDES) * 2, travelled * 9, mixed.lerpColors(top.setHex(tone[0]), low.setHex(tone[1]), share), ring);
        }
      });
      const row = SIDES + 1;
      for (let i = 0; i < count - 1; i++) {
        for (let s = 0; s < SIDES; s++) {
          const a = base + i * row + s, b = a + row;
          index.push(a, a + 1, b, a + 1, b + 1, b);
        }
      }
    },
    solid(geometry: THREE.BufferGeometry, hex: number, bone: DogJoint, at: Point) {
      const plain = geometry.index ? geometry.toNonIndexed() : geometry;
      plain.translate(...at);
      const base = positions.length / 3, point = new THREE.Vector3(), normal = new THREE.Vector3();
      const source = plain.getAttribute('position'), facing = plain.getAttribute('normal');
      mixed.setHex(hex);
      for (let i = 0; i < source.count; i++) {
        push(point.fromBufferAttribute(source, i), normal.fromBufferAttribute(facing, i), 0, 0, mixed, { bone });
        index.push(base + i);
      }
      geometry.dispose();
      if (plain !== geometry) plain.dispose();
    },
    build(): THREE.BufferGeometry {
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
      geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
      geometry.setAttribute('color', new THREE.Float32BufferAttribute(colours, 3));
      geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(bones, 4));
      geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute(weights, 4));
      geometry.setIndex(index);
      return geometry;
    },
  };
}

function trunkRings(shape: DogShape): Ring[] {
  const { tall, length: l, width: w, depth: d } = shape, back = -l * 0.5;
  const ring = (along: number, width: number, depth: number, tuck: number, bone: DogJoint, blend?: DogJoint, share?: number): Ring =>
    ({ at: [0, tall - depth * d - tuck * d, back + along], w: width * w, h: depth * d, bone, blend, share });
  return [
    ring(-w * 0.98, 0.08, 0.1, 0.62, 'body'), ring(-w * 0.9, 0.46, 0.4, 0.28, 'body'), ring(-w * 0.62, 0.74, 0.66, 0.08, 'body'), ring(-w * 0.2, 0.92, 0.82, 0.02, 'body'),
    ring(l * 0.14, 0.92, 0.8, 0.01, 'body'), ring(l * 0.34, 0.86, 0.74, 0.02, 'body', 'chest', 0.35), ring(l * 0.54, 0.92, 0.82, 0.03, 'chest', 'body', 0.25),
    ring(l * 0.76, 1, 0.96, 0.02, 'chest'), ring(l * 0.98, 0.98, 1, 0, 'chest'), ring(l + w * 0.42, 0.84, 0.86, 0.06, 'chest'),
    ring(l + w * 0.78, 0.54, 0.56, 0.3, 'chest'), ring(l + w * 0.94, 0.12, 0.14, 0.68, 'chest'),
  ];
}

function legRings(plan: LegPlan, side: 1 | -1, thick: number, names: readonly [DogJoint, DogJoint, DogJoint], haunch: number, owner: DogJoint): Ring[] {
  const mix = (a: Point, b: Point, t: number): Point => [side * lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
  const { upper, lower, ankle, foot } = plan, [top, mid, paw] = names;
  const toe: Point = [foot[0], 0, foot[2] + thick * 1.35];
  return [
    { at: mix(upper, lower, -0.32), w: thick * 0.7, h: thick * haunch * 0.6, bone: owner, blend: top, share: 0.4 },
    { at: mix(upper, lower, 0), w: thick * 1.32, h: thick * haunch, bone: top, blend: owner, share: 0.35 },
    { at: mix(upper, lower, 0.45), w: thick * 1.34, h: thick * haunch * 0.9, bone: top },
    { at: mix(upper, lower, 0.92), w: thick * 1.05, h: thick * lerp(1.1, haunch, 0.36), bone: top, blend: mid, share: 0.45 },
    { at: mix(lower, ankle, 0.35), w: thick * 0.84, h: thick * 0.98, bone: mid },
    { at: mix(lower, ankle, 0.78), w: thick * 0.7, h: thick * 0.76, bone: mid },
    { at: mix(lower, ankle, 1), w: thick * 0.7, h: thick * 0.8, bone: paw, blend: mid, share: 0.45 },
    { at: mix(ankle, [foot[0], thick * 0.9, foot[2]], 0.75), w: thick * 0.72, h: thick * 0.74, bone: paw },
    { at: [side * toe[0], thick * 0.62, foot[2] + thick * 0.35], w: thick * 0.92, h: thick * 0.72, bone: paw },
    { at: [side * toe[0], thick * 0.5, toe[2] - thick * 0.2], w: thick * 0.94, h: thick * 0.5, bone: paw },
    { at: [side * toe[0], thick * 0.4, toe[2] + thick * 0.18], w: thick * 0.4, h: thick * 0.26, bone: paw },
  ];
}

export function buildDogGeometry(shape: DogShape): THREE.BufferGeometry {
  const plan = dogPlan(shape), builder = createBuilder();
  const { width: w, head: r, snout, tones, tail, leg, earSize } = shape;
  const { neck, head, jaw } = plan.joints;
  builder.loft(trunkRings(shape), tones.trunk);
  const throat = shape.neck[2];
  const along = (t: number): Point => [0, lerp(neck[1], head[1], t), lerp(neck[2], head[2], t)];
  builder.loft([
    { at: along(-0.45), w: throat * 1.02, h: throat * 1.12, bone: 'chest' },
    { at: along(0.05), w: throat, h: throat * 1.06, bone: 'chest', blend: 'neck', share: 0.45 },
    { at: along(0.5), w: throat * 0.84, h: throat * 0.88, bone: 'neck' },
    { at: along(0.9), w: r * 0.88, h: r * 0.92, bone: 'neck', blend: 'head', share: 0.4 },
    { at: along(1.15), w: r * 0.6, h: r * 0.6, bone: 'head' },
  ], tones.trunk);
  const face = (y: number, z: number): Point => [0, head[1] + y * r, head[2] + z];
  const muzzle = r * 1.02;
  builder.loft([
    { at: face(0.12, -r * 0.86), w: r * 0.2, h: r * 0.2, bone: 'head' },
    { at: face(0.12, -r * 0.66), w: r * 0.62, h: r * 0.62, bone: 'head' },
    { at: face(0.1, -r * 0.2), w: r * 0.94, h: r * 0.9, bone: 'head' },
    { at: face(0.08, r * 0.34), w: r, h: r * 0.92, bone: 'head' },
    { at: face(0.04, r * 0.76), w: r * 0.88, h: r * 0.82, bone: 'head' },
    { at: face(-0.14, muzzle), w: r * 0.6, h: r * 0.54, bone: 'head' },
    { at: face(-0.21, muzzle + snout * 0.3), w: r * 0.5, h: r * 0.43, bone: 'head' },
    { at: face(-0.22, muzzle + snout * 0.7), w: r * 0.46, h: r * 0.4, bone: 'head' },
    { at: face(-0.21, muzzle + snout * 0.94), w: r * 0.39, h: r * 0.35, bone: 'head' },
    { at: face(-0.18, muzzle + snout * 1.06), w: r * 0.2, h: r * 0.2, bone: 'head' },
  ], tones.head, false, 0.86);
  builder.loft([
    { at: [0, jaw[1] - r * 0.02, jaw[2]], w: r * 0.34, h: r * 0.2, bone: 'jaw' },
    { at: [0, jaw[1] - r * 0.12, jaw[2] + snout * 0.55], w: r * 0.33, h: r * 0.17, bone: 'jaw' },
    { at: [0, jaw[1] - r * 0.1, jaw[2] + snout * 0.98], w: r * 0.3, h: r * 0.14, bone: 'jaw' },
    { at: [0, jaw[1] - r * 0.06, jaw[2] + snout * 1.12], w: r * 0.16, h: r * 0.08, bone: 'jaw' },
  ], [tones.head[1], tones.head[1], 0]);
  builder.solid(new THREE.SphereGeometry(r * 0.2, 10, 7).scale(0.72, 0.3, 1.5), 0xb8635f, 'jaw', [0, jaw[1] + r * 0.05, jaw[2] + snout * 0.72]);
  builder.solid(new THREE.SphereGeometry(r * 0.17, 12, 9).scale(1.15, 0.86, 0.8), 0x15110f, 'head', face(0.0, muzzle + snout * 1.02));
  for (const side of [-1, 1] as const) {
    builder.solid(new THREE.SphereGeometry(r * 0.135, 12, 9), 0x120d0a, 'head', [side * r * 0.545, head[1] + r * 0.36, head[2] + r * 0.95]);
    builder.solid(new THREE.SphereGeometry(r * 0.028, 6, 5), 0xe8e4dc, 'head', [side * r * 0.575, head[1] + r * 0.42, head[2] + r * 1.06]);
    const ear: Tone = [tones.ear, tones.ear, 0];
    if (shape.ears === 'pointed') {
      const lift = r * earSize;
      builder.loft([
        { at: [side * r * 0.52, head[1] + r * 0.68, head[2] - r * 0.02], w: lift * 0.5, h: lift * 0.26, bone: 'head' },
        { at: [side * r * 0.62, head[1] + r * 0.72 + lift * 0.42, head[2] - r * 0.05], w: lift * 0.4, h: lift * 0.14, bone: 'head' },
        { at: [side * r * 0.68, head[1] + r * 0.72 + lift * 0.86, head[2] - r * 0.06], w: lift * 0.2, h: lift * 0.09, bone: 'head' },
        { at: [side * r * 0.7, head[1] + r * 0.72 + lift * 1.08, head[2] - r * 0.06], w: lift * 0.02, h: lift * 0.02, bone: 'head' },
      ], ear);
    } else {
      const drop = r * earSize;
      builder.loft([
        { at: [side * r * 0.74, head[1] + r * 0.62, head[2] - r * 0.02], w: drop * 0.14, h: drop * 0.24, bone: 'head' },
        { at: [side * r * 0.95, head[1] + r * 0.36, head[2] + r * 0.02], w: drop * 0.13, h: drop * 0.42, bone: 'head' },
        { at: [side * r * 1.04, head[1] - r * 0.18, head[2] + r * 0.08], w: drop * 0.1, h: drop * 0.44, bone: 'head' },
        { at: [side * r * 1.02, head[1] - r * 0.66, head[2] + r * 0.14], w: drop * 0.07, h: drop * 0.24, bone: 'head' },
        { at: [side * r * 0.99, head[1] - r * 0.8, head[2] + r * 0.15], w: drop * 0.02, h: drop * 0.04, bone: 'head' },
      ], ear);
    }
    const [letter] = side === 1 ? ['L' as const] : ['R' as const];
    builder.loft(legRings(plan.fore, side, leg, [`foreUpper${letter}`, `foreLower${letter}`, `forePaw${letter}`], 1.7, 'chest'), tones.leg, true);
    builder.loft(legRings(plan.hind, side, leg, [`hindUpper${letter}`, `hindLower${letter}`, `hindPaw${letter}`], 2.5, 'body'), tones.leg, true);
  }
  const girth = tail[3], plume = [0.6, 0.86, 0.98, 1, 1, 0.94, 0.8, 0.54, 0.16];
  builder.loft(plan.tail.map((at, i) => {
    const size = plume[i] ?? 1, bone = (['tail0', 'tail1', 'tail2'] as const)[Math.min(2, Math.floor(i / 3))] ?? 'tail2';
    return { at, w: girth * size * 0.86, h: girth * size, bone };
  }), tones.tail);
  const pitch = Math.atan2(head[1] - neck[1], head[2] - neck[2]);
  builder.solid(new THREE.TorusGeometry(throat * 0.86, w * 0.045, 7, 24).scale(1, 1.05, 1.7).rotateX(-pitch), shape.collar, 'neck', plan.collar);
  builder.solid(new THREE.CylinderGeometry(0.014, 0.014, 0.004, 14).rotateX(Math.PI / 2 - 0.3), 0xcfa94a, 'neck', [0, plan.collar[1] - throat * 0.82, plan.collar[2] + throat * 0.62]);
  return builder.build();
}

export function createDogSkeleton(plan: DogPlan): { readonly root: THREE.Bone; readonly bones: Record<DogJoint, THREE.Bone>; readonly skeleton: THREE.Skeleton } {
  const list = DOG_JOINTS.map((name) => {
    const bone = new THREE.Bone();
    bone.name = name;
    return bone;
  });
  const bones = Object.fromEntries(list.map((bone) => [bone.name, bone])) as Record<DogJoint, THREE.Bone>;
  for (const name of DOG_JOINTS) {
    const parent = PARENTS[name], at = plan.joints[name], from = parent ? plan.joints[parent] : [0, 0, 0] as const;
    bones[name].position.set(at[0] - from[0], at[1] - from[1], at[2] - from[2]);
    if (parent) bones[parent].add(bones[name]);
  }
  bones.body.updateMatrixWorld(true);
  return { root: bones.body, bones, skeleton: new THREE.Skeleton(list) };
}
