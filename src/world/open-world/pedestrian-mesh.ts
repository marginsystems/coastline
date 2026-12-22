import * as THREE from 'three';
import { smoothstep } from '../../../sim/math.ts';
import { FAR_HEAD, HEAD_UNITS, NEAR_HEAD } from './pedestrian-head-data.ts';
import { GAIT } from './town-gait.ts';

export const PERSON = {
  hipX: 0.093,
  shoulderX: 0.199,
  shoulderY: 0.443,
  upperArm: 0.296,
  neckY: 0.557,
  ankleY: -GAIT.femur - GAIT.shin,
  triangles: { near: 2340, far: 700 },
} as const;

export const PERSON_BONE = {
  body: 0, head: 1, leftThigh: 2, leftShin: 3, leftFoot: 4,
  rightThigh: 5, rightShin: 6, rightFoot: 7, leftArm: 8, leftForearm: 9, rightArm: 10, rightForearm: 11,
} as const;

export const PERSON_SURFACE = {
  top: 0, bottom: 1, arm: 2, shoe: 3, rubber: 4, skin: 5, face: 6, brim: 7, ponytail: 8, backpack: 9,
} as const;

type Ring = readonly [y: number, x: number, z: number, halfWidth: number, halfDepth: number];
type Skin = readonly [first: number, second: number, blend: number];
interface Details { readonly joint: Skin; readonly region: number; readonly shade: number }
type DetailAt = (y: number, phase: number, row: number) => Details;

const SHAPES = {
  pelvis: [
    [-0.152, 0, -0.008, 0.106, 0.065], [-0.108, 0, -0.01, 0.157, 0.097],
    [-0.015, 0, -0.015, 0.172, 0.112], [0.093, 0, -0.007, 0.149, 0.099],
    [0.135, 0, -0.004, 0.139, 0.091],
  ],
  torso: [
    [0.061, 0, -0.008, 0.162, 0.104], [0.095, 0, -0.008, 0.167, 0.108],
    [0.184, 0, -0.014, 0.151, 0.112], [0.272, 0, -0.013, 0.168, 0.119],
    [0.369, 0, -0.002, 0.185, 0.122], [0.443, 0, -0.005, 0.203, 0.112],
    [0.481, 0, -0.008, 0.185, 0.095], [0.516, 0, -0.003, 0.103, 0.072],
    [0.542, 0, -0.003, 0.071, 0.061],
  ],
  neck: [
    [0.506, 0, -0.011, 0.066, 0.057], [0.546, 0, -0.005, 0.054, 0.049],
    [0.593, 0, 0.001, 0.051, 0.049], [0.609, 0, 0.004, 0.045, 0.04],
  ],
  trouser: [
    [-0.82, 0, -0.009, 0.045, 0.047], [-0.793, 0, -0.007, 0.052, 0.053],
    [-0.694, 0, -0.013, 0.055, 0.057], [-0.596, 0, -0.009, 0.064, 0.064],
    [-0.501, 0, 0.004, 0.058, 0.06], [-0.448, 0, 0.013, 0.062, 0.067],
    [-0.393, 0, 0.009, 0.063, 0.069], [-0.328, 0, 0.004, 0.067, 0.073],
    [-0.241, 0, -0.006, 0.076, 0.081], [-0.155, 0, -0.012, 0.084, 0.088],
    [-0.066, 0, -0.015, 0.087, 0.101], [0.02, 0, -0.014, 0.08, 0.104],
  ],
  arm: [
    [-0.128, 0.027, 0.003, 0.033, 0.033], [-0.106, 0.028, 0.002, 0.036, 0.038],
    [-0.035, 0.031, -0.003, 0.043, 0.043], [0.047, 0.031, -0.002, 0.049, 0.051],
    [0.124, 0.028, -0.006, 0.047, 0.047], [0.159, 0.026, -0.011, 0.049, 0.048],
    [0.197, 0.024, -0.011, 0.052, 0.055], [0.274, 0.021, -0.008, 0.06, 0.061],
    [0.357, 0.01, -0.009, 0.069, 0.065], [0.424, 0, -0.007, 0.066, 0.067],
    [0.462, -0.021, -0.007, 0.049, 0.067], [0.48, -0.026, -0.007, 0.031, 0.045],
  ],
  hand: [
    [-0.264, 0.032, 0.013, 0.014, 0.02], [-0.241, 0.034, 0.01, 0.025, 0.03],
    [-0.206, 0.034, 0.006, 0.031, 0.041], [-0.16, 0.027, 0.006, 0.033, 0.042],
    [-0.112, 0.027, 0.004, 0.027, 0.029],
  ],
  brim: [
    [0.758, 0, 0.088, 0.069, 0.072], [0.768, 0, 0.087, 0.074, 0.073],
    [0.778, 0, 0.077, 0.07, 0.068],
  ],
  backpack: [
    [0.13, 0, -0.17, 0.12, 0.075], [0.31, 0, -0.18, 0.135, 0.085], [0.47, 0, -0.165, 0.11, 0.06],
  ],
  ponytail: [
    [0.608, 0, -0.138, 0.009, 0.014], [0.635, 0, -0.148, 0.016, 0.019],
    [0.679, 0, -0.148, 0.025, 0.021], [0.721, 0, -0.127, 0.021, 0.029],
    [0.739, 0, -0.096, 0.018, 0.029],
  ],
  shoe: [
    [-0.067, 0, 0.058, 0.053, 0.124], [-0.056, 0, 0.06, 0.057, 0.129],
    [-0.041, 0, 0.058, 0.054, 0.126], [-0.012, 0, 0.051, 0.052, 0.115],
    [0.017, 0, 0.009, 0.048, 0.074], [0.053, 0, -0.008, 0.043, 0.05],
    [0.066, 0, -0.006, 0.035, 0.043],
  ],
} as const satisfies Record<string, readonly Ring[]>;

function around(centre: number, y: number, first: number, second: number, blend: number): Skin {
  return [first, second, 1 - smoothstep(centre - blend, centre + blend, y)];
}

export function buildPedestrianGeometry(near: boolean): THREE.BufferGeometry {
  const positions: number[] = [], joints: number[] = [], regions: number[] = [], indices: number[] = [];
  const vertex = (x: number, y: number, z: number, { joint, region, shade }: Details): number => {
    const index = positions.length / 3;
    positions.push(x, y, z);
    joints.push(...joint);
    regions.push(region, shade);
    return index;
  };
  const fixed = (region: number, bone: number = PERSON_BONE.body, shade = 1): Details => ({
    joint: [bone, bone, 0], region, shade,
  });
  const loft = (profile: readonly Ring[], sideCount: number, details: DetailAt, x = 0, y = 0, mirror = 1): void => {
    const begin = positions.length / 3;
    for (const [row, [level, shift, forward, width, depth]] of profile.entries()) {
      for (let column = 0; column < sideCount; column++) {
        const phase = column / sideCount * Math.PI * 2;
        vertex(x + shift * mirror + Math.sin(phase) * width, level + y,
          forward + Math.cos(phase) * depth, details(level, phase, row));
      }
    }
    for (let row = 0; row < profile.length - 1; row++) {
      const start = begin + row * sideCount;
      for (let column = 0; column < sideCount; column++) {
        const a = start + column, b = start + (column + 1) % sideCount;
        indices.push(a, b, a + sideCount, b, b + sideCount, a + sideCount);
      }
    }
    for (const [row, flip] of [[0, false], [profile.length - 1, true]] as const) {
      const end = profile[row];
      if (!end) continue;
      const cap = vertex(x + end[1] * mirror, end[0] + y, end[2], details(end[0], 0, row));
      const start = begin + row * sideCount;
      for (let column = 0; column < sideCount; column++) {
        const a = start + column, b = start + (column + 1) % sideCount;
        if (flip) indices.push(cap, a, b);
        else indices.push(cap, b, a);
      }
    }
  };
  const shape = (full: readonly Ring[], middle: readonly number[]): readonly Ring[] =>
    near ? full : middle.flatMap((i) => full[i] ? [full[i]] : []);
  const bodySides = near ? 12 : 7, limbSides = near ? 8 : 5;
  loft(shape(SHAPES.pelvis, [0, 2, 4]), bodySides, () => fixed(PERSON_SURFACE.bottom));
  loft(shape(SHAPES.torso, [0, 2, 4, 5, 8]), bodySides, (_, theta, row) => {
    const fold = near ? Math.cos(theta * 3 + row * 1.4) * 0.032 + Math.sin(theta * 5 - row) * 0.016 : 0;
    return fixed(PERSON_SURFACE.top, PERSON_BONE.body, 0.96 + fold);
  });
  loft(shape(SHAPES.neck, [0, 1, 3]), limbSides, (y) => ({
    ...fixed(PERSON_SURFACE.skin), joint: [PERSON_BONE.body, PERSON_BONE.head, smoothstep(0.518, 0.59, y)],
  }));
  for (const side of [-1, 1]) {
    const { leftThigh, leftShin, leftFoot, rightThigh, rightShin, rightFoot, leftArm, leftForearm, rightArm, rightForearm } = PERSON_BONE;
    const thigh = side > 0 ? leftThigh : rightThigh, shin = side > 0 ? leftShin : rightShin, foot = side > 0 ? leftFoot : rightFoot;
    const arm = side > 0 ? leftArm : rightArm, forearm = side > 0 ? leftForearm : rightForearm;
    loft(shape(SHAPES.trouser, [0, 3, 5, 8, 11]), limbSides, (y, theta, row) => ({
      joint: y > -0.12 ? around(-0.021, y, PERSON_BONE.body, thigh, 0.132) : around(-GAIT.femur, y, thigh, shin, 0.104),
      region: PERSON_SURFACE.bottom,
      shade: 0.97 + (near ? Math.sin(theta * 2 + row * 1.23) * 0.029 : 0),
    }), side * PERSON.hipX);
    loft(shape(SHAPES.arm, [0, 3, 5, 7, 9, 11]), limbSides, (y, theta) => ({
      joint: y > 0.377 ? around(0.442, y, PERSON_BONE.body, arm, 0.073) : around(PERSON.shoulderY - PERSON.upperArm, y, arm, forearm, 0.082),
      region: PERSON_SURFACE.arm, shade: 0.98 + Math.cos(theta * 3) * 0.031,
    }), side * PERSON.shoulderX, 0, side);
    loft(shape(SHAPES.hand, [0, 2, 4]), limbSides,
      () => fixed(PERSON_SURFACE.skin, forearm, 0.97), side * PERSON.shoulderX, 0, side);
    loft(shape(SHAPES.shoe, [0, 2, 4, 6]), limbSides, (y) =>
      fixed(y <= -0.04 ? PERSON_SURFACE.rubber : PERSON_SURFACE.shoe, foot), side * PERSON.hipX, PERSON.ankleY);
  }
  const head = near ? NEAR_HEAD : FAR_HEAD;
  const offset = positions.length / 3;
  for (let i = 0; i < head.points.length; i += 3) {
    const x = (head.points[i] ?? 0) / HEAD_UNITS, y = (head.points[i + 1] ?? 0) / HEAD_UNITS, z = (head.points[i + 2] ?? 0) / HEAD_UNITS;
    vertex(x, y, z, fixed(PERSON_SURFACE.face, PERSON_BONE.head));
  }
  for (const index of head.indices) indices.push(offset + index);
  loft(SHAPES.brim, limbSides, () => fixed(PERSON_SURFACE.brim, PERSON_BONE.head));
  loft(shape(SHAPES.ponytail, [0, 2, 4]), limbSides, () => fixed(PERSON_SURFACE.ponytail, PERSON_BONE.head));
  loft(SHAPES.backpack, limbSides, () => fixed(PERSON_SURFACE.backpack));
  const result = new THREE.BufferGeometry();
  result.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  result.setAttribute('aBone', new THREE.Float32BufferAttribute(joints, 3));
  result.setAttribute('aCloth', new THREE.Float32BufferAttribute(regions, 2));
  result.setIndex(indices);
  result.computeVertexNormals();
  return result;
}
