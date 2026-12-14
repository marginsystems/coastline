import { boardFinish, boardRow, surfboardGeometry } from './surfboard-shapes.ts';
import { SHADOW_TAIL, limitShadowTail, shadowDistance } from './canopy-shadows.ts';
import { propInstances } from './prop-instances.ts';
import * as THREE from 'three';
import { rigidFixture } from './instance-views.ts';
import { cedarFinish, cedarStand } from './cedar-stand.ts';
import { receiveBuildingSun } from '../../render/building-sun.ts';
import { UNREFLECTED_LAYER } from '../../render/reflection.ts';
import { freezeStaticTransforms } from '../../three-kit/freeze-static.ts';
import type { World } from '../../../sim/world/world.ts';
import { SURF_RACK_PROPS } from '../../../sim/world/malibu-surf-props.ts';

export * from '../../../sim/world/malibu-surf-props.ts';

export function planMalibuSurfRacks(world: World) {
  return world.scenery.sidewalk.racks;
}

export function buildMalibuSurfRacks(world: World) {
  const group = new THREE.Group();
  group.name = 'Malibu cedar surfboard racks';
  const spots = planMalibuSurfRacks(world);
  const moving = propInstances(world);
  const owners = new Set(spots.map(({ prop }) => prop));
  const meshes: THREE.InstancedMesh[] = [];
  const matrices: THREE.Matrix4[] = [];
  const tints: THREE.Color[] = [];
  const quat = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const pos = new THREE.Vector3();
  const scale = new THREE.Vector3();

  for (const spot of spots) {
    quat.setFromAxisAngle(up, spot.yaw);
    matrices.push(new THREE.Matrix4().compose(pos.set(spot.x, spot.y, spot.z), quat, scale.setScalar(spot.scale)));
    tints.push(new THREE.Color().setScalar(spot.tint));
  }

  const boardTints = spots.map(spot => new THREE.Color().setRGB(spot.tint, boardRow(spot.x, spot.z), spot.tint));
  let lastX = Infinity;
  let lastZ = Infinity;

  const active: { readonly index: number; readonly key: number }[] = [];

  const refresh = (x: number, z: number): void => {
    if (Math.hypot(x - lastX, z - lastZ) < SURF_RACK_PROPS.refreshMetres && !moving.crossedRange(owners, x, z, SURF_RACK_PROPS.drawReach)) return;
    lastX = x;
    lastZ = z;
    moving.clear();
    active.length = 0;
    const reachSq = SURF_RACK_PROPS.drawReach * SURF_RACK_PROPS.drawReach;
    for (let i = 0; i < spots.length; i++) {
      const spot = spots[i];
      if (!spot) continue;
      const current = world.looseMotions.get(spot.prop) ?? spot;
      if ((current.x - x) ** 2 + (current.z - z) ** 2 > reachSq) continue;
      active.push({ index: i, key: shadowDistance(current.x - x, spot.y, current.z - z) });
    }
    active.sort((a, b) => a.key - b.key);
    for (const mesh of meshes) {
      const palette = mesh === boards ? boardTints : tints;
      let count = 0;
      for (const entry of active) {
        const spot = spots[entry.index];
        const matrix = matrices[entry.index];
        const tint = palette[entry.index];
        if (!spot || !matrix || !tint) continue;
        mesh.setMatrixAt(count, matrix);
        moving.bind(spot.prop, mesh, count);
        mesh.setColorAt(count, tint);
        count += 1;
      }
      mesh.count = count;
      mesh.visible = count > 0;
      if (count > 0) {
        mesh.instanceMatrix.clearUpdateRanges();
        mesh.instanceMatrix.addUpdateRange(0, count * 16);
        mesh.instanceMatrix.needsUpdate = true;
        if (mesh.instanceColor) {
          mesh.instanceColor.clearUpdateRanges();
          mesh.instanceColor.addUpdateRange(0, count * 3);
          mesh.instanceColor.needsUpdate = true;
        }
        mesh.computeBoundingSphere();
      }
    }
  };

  const boards = typeof document === 'undefined' || !spots.length
    ? null : new THREE.InstancedMesh(surfboardGeometry(), boardFinish(), spots.length);
  if (boards) {
    const stands = new THREE.InstancedMesh(cedarStand(), cedarFinish(), spots.length);
    boards.name = 'Malibu surfboards';
    stands.name = 'Malibu cedar surf racks';
    for (const mesh of [boards, stands]) {
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      limitShadowTail(mesh, SHADOW_TAIL.prop);
      mesh.layers.set(UNREFLECTED_LAYER);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      group.add(rigidFixture(mesh));
      freezeStaticTransforms(mesh);
      meshes.push(mesh);
    }
    receiveBuildingSun(group);
    refresh(0, 0);
  }

  return {
    group,
    spots,
    update(x: number, z: number): void {
      refresh(x, z);
      moving.update();
    },
    dispose(): void {
      moving.clear();
      for (const mesh of meshes) {
        mesh.geometry.dispose();
        mesh.dispose();
        if (mesh.material instanceof THREE.Material) mesh.material.dispose();
      }
      meshes.length = 0;
    },
  };
}
