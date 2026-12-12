import type { RagdollState } from '../../sim/player.ts';
import * as THREE from 'three';
import { FOOT_SIDES, type FootSide } from './gait.ts';
import { legOf, type GroundProbe } from './foot-plant.ts';
import { parentWorldQuaternionInverse, twoBoneIK } from './ik.ts';

type SupportPose = RagdollState | 'slide' | 'death' | null;

const SUPPORT = {
  cell: 0.045, lift: 0.42, margin: 0.004, maxRise: 0.34, release: 13,
  footCell: 0.024, kneeForward: 0.48, sides: 3,
} as const;
const surfaces = new WeakMap<THREE.BufferGeometry, number[]>();

function samples(mesh: THREE.SkinnedMesh) {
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
  const result = Array.from(new Set(Array.from(grid.values()).flat()));
  surfaces.set(mesh.geometry, result);
  return result;
}

export function createSurfaceContact(model: THREE.Object3D) {
  const body: THREE.SkinnedMesh[] = [];
  model.traverse(part => {
    if (part instanceof THREE.SkinnedMesh && !['Eyes', 'Eyebrows'].includes(part.name)) body.push(part);
  });
  const feet = { L: legOf(model, 'L'), R: legOf(model, 'R') };
  const point = new THREE.Vector3(), goal = point.clone(), pole = point.clone();
  const q = new THREE.Quaternion(), inverse = q.clone();
  const deficit: Record<FootSide, number> = { L: 0, R: 0 };
  const probes = new Map<number, number | null>();
  let lastSupport: SupportPose = null;
  let settlement = 0;
  return (root: THREE.Object3D, ground: GroundProbe | null, base: number, support: SupportPose, dt: number) => {
    if (lastSupport !== support || support === 'slide') settlement = 0;
    lastSupport = support;
    if (!ground) return;
    probes.clear();
    root.updateMatrixWorld(true);
    deficit.L = deficit.R = 0;
    let penetration = 0;
    for (const mesh of body) {
      const shoe = mesh.name === 'Footwear';
      if (!mesh.visible || (!support && !shoe)) continue;
      const positions = mesh.geometry.getAttribute('position');
      for (const i of samples(mesh)) {
        mesh.getVertexPosition(i, point).applyMatrix4(mesh.matrixWorld);
        const side = positions.getX(i) > 0 ? 'L' : 'R';
        const previous = support ? penetration : deficit[side];
        if (point.y + previous > base + SUPPORT.maxRise + SUPPORT.margin) continue;
        const bin = shoe ? SUPPORT.footCell : SUPPORT.cell;
        const x = Math.round(point.x / bin), z = Math.round(point.z / bin);
        const key = (x * 1000000 + z) * 2 + Number(shoe);
        let height = probes.get(key);
        if (height === undefined) {
          height = ground(point.x, base + SUPPORT.lift, point.z);
          probes.set(key, height);
        }
        if (height === null || height > base + SUPPORT.maxRise) continue;
        const amount = height + SUPPORT.margin - point.y;
        if (support) penetration = Math.max(amount, penetration);
        else deficit[side] = Math.max(deficit[side], amount);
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
      leg.end.getWorldPosition(goal).y += deficit[side];
      leg.end.getWorldQuaternion(q);
      leg.lower.getWorldPosition(pole);
      pole.addScaledVector(point.set(0, 0, 1).applyQuaternion(root.quaternion), SUPPORT.kneeForward);
      twoBoneIK(leg, goal, pole, 1);
      leg.end.quaternion.copy(parentWorldQuaternionInverse(leg.end, inverse).multiply(q));
      leg.end.updateMatrixWorld(true);
    }
  };
}
