import { clearingWindshield, type RagdollState } from '../../sim/player.ts';
import * as THREE from 'three';
import { FOOT_SIDES, type FootSide } from './gait.ts';
import { legOf, type GroundProbe } from './foot-plant.ts';
import { parentWorldQuaternionInverse, twoBoneIK } from './ik.ts';

type SupportPose = RagdollState | 'slide' | 'death' | null;

const SUPPORT = {
  cell: 0.045, lift: 0.42, margin: 0.004, maxRise: 0.34, release: 13,
  bodyReach: 1.4,
  footCell: 0.024, kneeForward: 0.48, sides: 3,
} as const;

export interface PackedSkinSamples {
  readonly indices: readonly number[];
  readonly count: number;
  readonly px: Float32Array;
  readonly py: Float32Array;
  readonly pz: Float32Array;
  readonly b0: Uint16Array;
  readonly b1: Uint16Array;
  readonly b2: Uint16Array;
  readonly b3: Uint16Array;
  readonly w0: Float32Array;
  readonly w1: Float32Array;
  readonly w2: Float32Array;
  readonly w3: Float32Array;
  readonly isLeft: Uint8Array;
  readonly usedBones: Uint16Array;
  readonly fast: boolean;
}

const surfaces = new WeakMap<THREE.BufferGeometry, PackedSkinSamples>();
const scratchBoneMat = new THREE.Matrix4();
const scratchPostMat = new THREE.Matrix4();
let scratchSkinMats = new Float32Array(128 * 16);

export function packSkinSamples(geometry: THREE.BufferGeometry, indices: readonly number[]): PackedSkinSamples {
  const count = indices.length;
  const positions = geometry.getAttribute('position');
  const skinIndex = geometry.getAttribute('skinIndex');
  const skinWeight = geometry.getAttribute('skinWeight');
  const px = new Float32Array(count);
  const py = new Float32Array(count);
  const pz = new Float32Array(count);
  const b0 = new Uint16Array(count);
  const b1 = new Uint16Array(count);
  const b2 = new Uint16Array(count);
  const b3 = new Uint16Array(count);
  const w0 = new Float32Array(count);
  const w1 = new Float32Array(count);
  const w2 = new Float32Array(count);
  const w3 = new Float32Array(count);
  const isLeft = new Uint8Array(count);
  const boneSet = new Set<number>();
  const fast = Boolean(positions && skinIndex && skinWeight);
  for (let k = 0; k < count; k++) {
    const i = indices[k] ?? 0;
    const x = positions.getX(i);
    px[k] = x;
    py[k] = positions.getY(i);
    pz[k] = positions.getZ(i);
    isLeft[k] = x > 0 ? 1 : 0;
    if (fast && skinIndex && skinWeight) {
      const i0 = skinIndex.getX(i), i1 = skinIndex.getY(i), i2 = skinIndex.getZ(i), i3 = skinIndex.getW(i);
      const a0 = skinWeight.getX(i), a1 = skinWeight.getY(i), a2 = skinWeight.getZ(i), a3 = skinWeight.getW(i);
      b0[k] = i0; b1[k] = i1; b2[k] = i2; b3[k] = i3;
      w0[k] = a0; w1[k] = a1; w2[k] = a2; w3[k] = a3;
      if (a0 !== 0) boneSet.add(i0);
      if (a1 !== 0) boneSet.add(i1);
      if (a2 !== 0) boneSet.add(i2);
      if (a3 !== 0) boneSet.add(i3);
    }
  }
  const usedBones = Uint16Array.from(boneSet);
  return { indices, count, px, py, pz, b0, b1, b2, b3, w0, w1, w2, w3, isLeft, usedBones, fast };
}

function hasActiveMorphs(mesh: THREE.SkinnedMesh): boolean {
  const infl = mesh.morphTargetInfluences;
  if (!infl) return false;
  for (let i = 0; i < infl.length; i++) {
    if (infl[i]) return true;
  }
  return false;
}

function prepareBoneMatrices(mesh: THREE.SkinnedMesh, usedBones: Uint16Array): Float32Array {
  const { bones, boneInverses } = mesh.skeleton;
  const needed = bones.length * 16;
  if (scratchSkinMats.length < needed) scratchSkinMats = new Float32Array(needed);
  const bind = mesh.bindMatrix;
  for (let k = 0; k < usedBones.length; k++) {
    const b = usedBones[k] ?? 0;
    const bone = bones[b];
    const inv = boneInverses[b];
    if (!bone || !inv) continue;
    scratchBoneMat.multiplyMatrices(bone.matrixWorld, inv).multiply(bind);
    scratchSkinMats.set(scratchBoneMat.elements, b * 16);
  }
  return scratchSkinMats;
}

export function minSkinnedLocalY(mesh: THREE.SkinnedMesh, packed: PackedSkinSamples, fallbackPoint: THREE.Vector3): number {
  let minY = Infinity;
  if (!packed.fast || hasActiveMorphs(mesh)) {
    for (let k = 0; k < packed.count; k++) {
      const y = mesh.getVertexPosition(packed.indices[k] ?? 0, fallbackPoint).y;
      if (y < minY) minY = y;
    }
    return minY;
  }
  const mats = prepareBoneMatrices(mesh, packed.usedBones);
  const pe = mesh.bindMatrixInverse.elements;
  const p1 = pe[1] ?? 0, p5 = pe[5] ?? 0, p9 = pe[9] ?? 0, p13 = pe[13] ?? 0;
  const { count, px, py, pz, b0, b1, b2, b3, w0, w1, w2, w3 } = packed;
  for (let k = 0; k < count; k++) {
    const x = px[k] ?? 0, y = py[k] ?? 0, z = pz[k] ?? 0;
    let sx = 0, sy = 0, sz = 0;
    let w = w0[k] ?? 0;
    if (w !== 0) {
      const o = (b0[k] ?? 0) * 16;
      sx += w * ((mats[o] ?? 0) * x + (mats[o + 4] ?? 0) * y + (mats[o + 8] ?? 0) * z + (mats[o + 12] ?? 0));
      sy += w * ((mats[o + 1] ?? 0) * x + (mats[o + 5] ?? 0) * y + (mats[o + 9] ?? 0) * z + (mats[o + 13] ?? 0));
      sz += w * ((mats[o + 2] ?? 0) * x + (mats[o + 6] ?? 0) * y + (mats[o + 10] ?? 0) * z + (mats[o + 14] ?? 0));
    }
    w = w1[k] ?? 0;
    if (w !== 0) {
      const o = (b1[k] ?? 0) * 16;
      sx += w * ((mats[o] ?? 0) * x + (mats[o + 4] ?? 0) * y + (mats[o + 8] ?? 0) * z + (mats[o + 12] ?? 0));
      sy += w * ((mats[o + 1] ?? 0) * x + (mats[o + 5] ?? 0) * y + (mats[o + 9] ?? 0) * z + (mats[o + 13] ?? 0));
      sz += w * ((mats[o + 2] ?? 0) * x + (mats[o + 6] ?? 0) * y + (mats[o + 10] ?? 0) * z + (mats[o + 14] ?? 0));
    }
    w = w2[k] ?? 0;
    if (w !== 0) {
      const o = (b2[k] ?? 0) * 16;
      sx += w * ((mats[o] ?? 0) * x + (mats[o + 4] ?? 0) * y + (mats[o + 8] ?? 0) * z + (mats[o + 12] ?? 0));
      sy += w * ((mats[o + 1] ?? 0) * x + (mats[o + 5] ?? 0) * y + (mats[o + 9] ?? 0) * z + (mats[o + 13] ?? 0));
      sz += w * ((mats[o + 2] ?? 0) * x + (mats[o + 6] ?? 0) * y + (mats[o + 10] ?? 0) * z + (mats[o + 14] ?? 0));
    }
    w = w3[k] ?? 0;
    if (w !== 0) {
      const o = (b3[k] ?? 0) * 16;
      sx += w * ((mats[o] ?? 0) * x + (mats[o + 4] ?? 0) * y + (mats[o + 8] ?? 0) * z + (mats[o + 12] ?? 0));
      sy += w * ((mats[o + 1] ?? 0) * x + (mats[o + 5] ?? 0) * y + (mats[o + 9] ?? 0) * z + (mats[o + 13] ?? 0));
      sz += w * ((mats[o + 2] ?? 0) * x + (mats[o + 6] ?? 0) * y + (mats[o + 10] ?? 0) * z + (mats[o + 14] ?? 0));
    }
    const ly = p1 * sx + p5 * sy + p9 * sz + p13;
    if (ly < minY) minY = ly;
  }
  return minY;
}

function samples(mesh: THREE.SkinnedMesh): PackedSkinSamples {
  const existing = surfaces.get(mesh.geometry);
  if (existing) return existing;
  const positions = mesh.geometry.getAttribute('position');
  const grid = new Map<string, number[]>();
  const size = mesh.name === 'Footwear' ? SUPPORT.footCell : SUPPORT.cell;
  for (let i = 0; i < positions.count; i++) {
    const key = Math.floor(positions.getX(i) / size) + '/' + Math.floor(positions.getY(i) / size) + '/' + Math.floor(positions.getZ(i) / size);
    const bounds = grid.get(key);
    if (!bounds) grid.set(key, [i, i, i, i, i, i]);
    else for (let j = 0; j < SUPPORT.sides; j++) {
      const v = positions.getComponent(i, j);
      if (v < positions.getComponent(bounds[j * 2] ?? i, j)) bounds[j * 2] = i;
      if (v > positions.getComponent(bounds[j * 2 + 1] ?? i, j)) bounds[j * 2 + 1] = i;
    }
  }
  const indices = Array.from(new Set(Array.from(grid.values()).flat()));
  const result = packSkinSamples(mesh.geometry, indices);
  surfaces.set(mesh.geometry, result);
  return result;
}

export function createSurfaceContact(model: THREE.Object3D) {
  const body: THREE.SkinnedMesh[] = [];
  model.traverse(part => {
    if (part instanceof THREE.SkinnedMesh && !['Eyes', 'Eyebrows'].includes(part.name)) body.push(part);
  });
  const feet = { L: legOf(model, 'L'), R: legOf(model, 'R') };
  const point = new THREE.Vector3(), goal = point.clone(), pole = point.clone(), hip = point.clone(), mid = point.clone(), knee = point.clone();
  const q = new THREE.Quaternion(), inverse = q.clone();
  const deficit: Record<FootSide, number> = { L: 0, R: 0 };
  const probes = new Map<number, number | null>();
  let lastSupport: SupportPose = null;
  let settlement = 0;
  return (root: THREE.Object3D, ground: GroundProbe | null, base: number, support: SupportPose, dt: number) => {
    if (lastSupport !== support || !ground) settlement = 0;
    lastSupport = support;
    if (!ground || (typeof support === 'object' && support && clearingWindshield(support))) return;
    probes.clear();
    root.updateMatrixWorld(true);
    deficit.L = deficit.R = 0;
    let penetration = 0;
    const ceiling = base + SUPPORT.maxRise + SUPPORT.margin;
    const probeY = base + SUPPORT.lift;
    const maxHeight = base + SUPPORT.maxRise;
    const bounds = typeof support === 'object' && support?.ejected
      ? ground.supportLimit?.(root.position.x, root.position.z, SUPPORT.bodyReach, maxHeight) ?? maxHeight
      : maxHeight;
    const evalPoint = (wx: number, wy: number, wz: number, left: boolean, shoe: boolean, bin: number): void => {
      const side: FootSide = left ? 'L' : 'R';
      const previous = support ? penetration : deficit[side];
      if (wy + previous > ceiling) return;
      if (wy + previous > bounds + SUPPORT.margin && Math.abs(wx - root.position.x) <= SUPPORT.bodyReach
        && Math.abs(wz - root.position.z) <= SUPPORT.bodyReach) return;
      const x = Math.round(wx / bin), z = Math.round(wz / bin);
      const key = (x * 1000000 + z) * 2 + (shoe ? 1 : 0);
      let height = probes.get(key);
      if (height === undefined) {
        height = ground(wx, probeY, wz);
        probes.set(key, height);
      }
      if (height === null || height > maxHeight) return;
      const amount = height + SUPPORT.margin - wy;
      if (support) penetration = Math.max(amount, penetration);
      else deficit[side] = Math.max(deficit[side], amount);
    };
    for (const mesh of body) {
      const shoe = mesh.name === 'Footwear';
      if (!mesh.visible || (!support && !shoe)) continue;
      const packed = samples(mesh);
      const bin = shoe ? SUPPORT.footCell : SUPPORT.cell;
      if (!packed.fast || hasActiveMorphs(mesh)) {
        for (let k = 0; k < packed.count; k++) {
          mesh.getVertexPosition(packed.indices[k] ?? 0, point).applyMatrix4(mesh.matrixWorld);
          evalPoint(point.x, point.y, point.z, packed.isLeft[k] === 1, shoe, bin);
        }
        continue;
      }
      const mats = prepareBoneMatrices(mesh, packed.usedBones);
      scratchPostMat.multiplyMatrices(mesh.matrixWorld, mesh.bindMatrixInverse);
      const pe = scratchPostMat.elements;
      const p0 = pe[0] ?? 0, p1 = pe[1] ?? 0, p2 = pe[2] ?? 0;
      const p4 = pe[4] ?? 0, p5 = pe[5] ?? 0, p6 = pe[6] ?? 0;
      const p8 = pe[8] ?? 0, p9 = pe[9] ?? 0, p10 = pe[10] ?? 0;
      const p12 = pe[12] ?? 0, p13 = pe[13] ?? 0, p14 = pe[14] ?? 0;
      const { count, px, py, pz, b0, b1, b2, b3, w0, w1, w2, w3, isLeft } = packed;
      for (let k = 0; k < count; k++) {
        const x = px[k] ?? 0, y = py[k] ?? 0, z = pz[k] ?? 0;
        let sx = 0, sy = 0, sz = 0;
        let w = w0[k] ?? 0;
        if (w !== 0) {
          const o = (b0[k] ?? 0) * 16;
          sx += w * ((mats[o] ?? 0) * x + (mats[o + 4] ?? 0) * y + (mats[o + 8] ?? 0) * z + (mats[o + 12] ?? 0));
          sy += w * ((mats[o + 1] ?? 0) * x + (mats[o + 5] ?? 0) * y + (mats[o + 9] ?? 0) * z + (mats[o + 13] ?? 0));
          sz += w * ((mats[o + 2] ?? 0) * x + (mats[o + 6] ?? 0) * y + (mats[o + 10] ?? 0) * z + (mats[o + 14] ?? 0));
        }
        w = w1[k] ?? 0;
        if (w !== 0) {
          const o = (b1[k] ?? 0) * 16;
          sx += w * ((mats[o] ?? 0) * x + (mats[o + 4] ?? 0) * y + (mats[o + 8] ?? 0) * z + (mats[o + 12] ?? 0));
          sy += w * ((mats[o + 1] ?? 0) * x + (mats[o + 5] ?? 0) * y + (mats[o + 9] ?? 0) * z + (mats[o + 13] ?? 0));
          sz += w * ((mats[o + 2] ?? 0) * x + (mats[o + 6] ?? 0) * y + (mats[o + 10] ?? 0) * z + (mats[o + 14] ?? 0));
        }
        w = w2[k] ?? 0;
        if (w !== 0) {
          const o = (b2[k] ?? 0) * 16;
          sx += w * ((mats[o] ?? 0) * x + (mats[o + 4] ?? 0) * y + (mats[o + 8] ?? 0) * z + (mats[o + 12] ?? 0));
          sy += w * ((mats[o + 1] ?? 0) * x + (mats[o + 5] ?? 0) * y + (mats[o + 9] ?? 0) * z + (mats[o + 13] ?? 0));
          sz += w * ((mats[o + 2] ?? 0) * x + (mats[o + 6] ?? 0) * y + (mats[o + 10] ?? 0) * z + (mats[o + 14] ?? 0));
        }
        w = w3[k] ?? 0;
        if (w !== 0) {
          const o = (b3[k] ?? 0) * 16;
          sx += w * ((mats[o] ?? 0) * x + (mats[o + 4] ?? 0) * y + (mats[o + 8] ?? 0) * z + (mats[o + 12] ?? 0));
          sy += w * ((mats[o + 1] ?? 0) * x + (mats[o + 5] ?? 0) * y + (mats[o + 9] ?? 0) * z + (mats[o + 13] ?? 0));
          sz += w * ((mats[o + 2] ?? 0) * x + (mats[o + 6] ?? 0) * y + (mats[o + 10] ?? 0) * z + (mats[o + 14] ?? 0));
        }
        const wy = p1 * sx + p5 * sy + p9 * sz + p13;
        const left = isLeft[k] === 1;
        const previous = support ? penetration : (left ? deficit.L : deficit.R);
        if (wy + previous > ceiling) continue;
        const wx = p0 * sx + p4 * sy + p8 * sz + p12;
        const wz = p2 * sx + p6 * sy + p10 * sz + p14;
        evalPoint(wx, wy, wz, left, shoe, bin);
      }
    }
    if (support) {
      settlement = Math.max(penetration, settlement * Math.exp(-dt * SUPPORT.release));
      root.position.y += settlement;
      root.updateMatrixWorld(true);
      return;
    }
    settlement = 0;
    for (const side of FOOT_SIDES) {
      if (deficit[side] <= 0) continue;
      const leg = feet[side];
      leg.end.getWorldPosition(goal);
      leg.upper.getWorldPosition(hip);
      leg.lower.getWorldPosition(knee);
      mid.copy(hip).add(goal).multiplyScalar(0.5);
      goal.y += deficit[side];
      leg.end.getWorldQuaternion(q);
      pole.copy(knee).sub(mid);
      if (pole.lengthSq() > 1e-6) {
        pole.normalize().multiplyScalar(SUPPORT.kneeForward).add(knee);
      } else {
        pole.copy(knee).addScaledVector(point.set(0, 0, 1).applyQuaternion(root.quaternion), SUPPORT.kneeForward);
      }
      twoBoneIK(leg, goal, pole, 1);
      leg.end.quaternion.copy(parentWorldQuaternionInverse(leg.end, inverse).multiply(q));
      leg.end.updateMatrixWorld(true);
    }
  };
}
