import { rigidFixture } from './instance-views.ts';
import { UNREFLECTED_LAYER } from '../../render/reflection.ts';
import * as THREE from 'three';
import { looseResting, type Knockable, type LooseMotion } from '../../../sim/world/loose-props.ts';
import type { World } from '../../../sim/world/world.ts';
import { SHADOW_TAIL, limitShadowTail, shadowDistance } from './canopy-shadows.ts';
import { looseDelta } from './loose-prop-pose.ts';

export const NEAR = { draw: 112, refresh: 14 } as const;

type Apply = (delta: THREE.Matrix4) => void;

export function propInstances(world: World) {
  const parts = new Map<Knockable, Apply[]>();
  const settled = new WeakSet<LooseMotion>();
  const delta = new THREE.Matrix4(), placed = new THREE.Matrix4();
  const link = (owner: Knockable, apply: Apply) => {
    const list = parts.get(owner);
    if (list) list.push(apply);
    else parts.set(owner, [apply]);
    const current = world.looseMotions.get(owner);
    if (current) apply(looseDelta(owner, current, delta));
  };
  const bind = (owner: Knockable, mesh: THREE.InstancedMesh, index: number) => {
    const rest = new THREE.Matrix4();
    mesh.getMatrixAt(index, rest);
    link(owner, (transform) => {
      mesh.setMatrixAt(index, placed.multiplyMatrices(transform, rest));
      mesh.instanceMatrix.needsUpdate = true;
      mesh.boundingSphere = null;
    });
  };
  return {
    bind, link,
    crossedRange(owners: ReadonlySet<Knockable>, x: number, z: number, reach: number) {
      for (const [prop, m] of world.looseMotions) {
        if (!owners.has(prop)) continue;
        const inside = (m.x - x) ** 2 + (m.z - z) ** 2 <= reach * reach;
        if (inside !== parts.has(prop)) return true;
      }
      return false;
    },
    batch(mesh: THREE.InstancedMesh, owners: readonly { readonly prop: Knockable }[]) {
      if (!owners.length) return mesh;
      const stride = mesh.count / owners.length;
      if (!Number.isInteger(stride)) throw new Error('Mismatched moving parts for ' + mesh.name);
      owners.forEach(({ prop }, i) => {
        for (let j = 0; j < stride; j++) bind(prop, mesh, i * stride + j);
      });
      return mesh;
    },
    clear() {
      parts.clear();
    },
    update() {
      for (const [prop, motion] of world.looseMotions) {
        const targets = parts.get(prop);
        if (!targets || settled.has(motion)) continue;
        looseDelta(prop, motion, delta);
        for (const apply of targets) apply(delta);
        if (looseResting(motion)) settled.add(motion);
      }
    },
  };
}

type MovingSpot = Pick<Knockable, 'x' | 'y' | 'z' | 'yaw'> & { readonly prop: Knockable };

export function nearbyProps<T extends MovingSpot>(world: World, spots: readonly T[], tint?: (spot: T) => THREE.Color, pose?: (spot: T) => THREE.Matrix4) {
  const meshes: THREE.InstancedMesh[] = [];
  const group = new THREE.Group();
  const moving = propInstances(world);
  const owners = new Set(spots.map(({ prop }) => prop));
  function batch(geo: THREE.BufferGeometry, material: THREE.Material, name: string) {
    const mesh = new THREE.InstancedMesh(geo, material, Math.max(1, spots.length));
    mesh.count = 0;
    mesh.name = name;
    mesh.layers.set(UNREFLECTED_LAYER);
    rigidFixture(mesh);
    mesh.receiveShadow = true;
    limitShadowTail(mesh, SHADOW_TAIL.prop);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    group.add(mesh);
    meshes.push(mesh);
    return mesh;
  }
  let lastX = Infinity, lastZ = Infinity;
  const base = new THREE.Matrix4();
  const near: { readonly spot: T; readonly key: number }[] = [];
  return {
    group, batch,
    update(x: number, z: number) {
      if ((x - lastX) ** 2 + (z - lastZ) ** 2 > NEAR.refresh ** 2 || moving.crossedRange(owners, x, z, NEAR.draw)) {
        moving.clear();
        lastX = x;
        lastZ = z;
        near.length = 0;
        for (const spot of spots) {
          const current = world.looseMotions.get(spot.prop) ?? spot;
          if ((current.x - x) ** 2 + (current.z - z) ** 2 > NEAR.draw ** 2) continue;
          near.push({ spot, key: shadowDistance(current.x - x, spot.y, current.z - z) });
        }
        near.sort((a, b) => a.key - b.key);
        let index = 0;
        for (const { spot } of near) {
          if (pose) base.copy(pose(spot));
          else base.makeRotationY(spot.yaw).setPosition(spot.x, spot.y, spot.z);
          for (const mesh of meshes) {
            mesh.setMatrixAt(index, base);
            if (tint) mesh.setColorAt(index, tint(spot));
            moving.bind(spot.prop, mesh, index);
          }
          index++;
        }
        for (const mesh of meshes) {
          mesh.count = index;
          mesh.visible = index > 0;
          if (index > 0) {
            mesh.instanceMatrix.clearUpdateRanges();
            mesh.instanceMatrix.addUpdateRange(0, index * 16);
            mesh.instanceMatrix.needsUpdate = true;
            if (mesh.instanceColor) {
              mesh.instanceColor.clearUpdateRanges();
              mesh.instanceColor.addUpdateRange(0, index * 3);
              mesh.instanceColor.needsUpdate = true;
            }
          }
        }
      }
      moving.update();
    },
  };
}
