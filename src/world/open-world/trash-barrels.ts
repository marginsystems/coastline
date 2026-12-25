import { sectors } from './visibility.ts';
import { groundLift, groundOffset, highestUnder, onGround } from '../ground-layers.ts';
import * as THREE from 'three';
import { showWhenPrepared, type PrepareScenery } from './loaded-scenery.ts';
import { modelLoader } from '../model-loader.ts';
import { freezeStaticTransforms } from '../../three-kit/freeze-static.ts';
import { whenSceneryMayLoad } from '../../boot-gate.ts';
import { BARREL_FALL, fallenBarrelPose, type BarrelFall, type BeachBarrel } from '../../../sim/world/beach-barrels.ts';
import { sandSurfaceHeight, type World } from '../../../sim/world/world.ts';
import { receiveBuildingSun } from '../../render/building-sun.ts';
import { UNREFLECTED_LAYER } from '../../render/reflection.ts';

const TRASH_BARRELS = {
  url: 'models/scenery/trash-barrel.glb',
  shadowUrl: 'models/scenery/trash-barrel-shadow.png',
  shadowReach: 3.2,
  shadowOpacity: 0.75,
} as const;

function barrelMatrix(barrel: BeachBarrel, target: THREE.Matrix4, fall?: BarrelFall): THREE.Matrix4 {
  const tilt = new THREE.Vector3(barrel.leanZ, 0, -barrel.leanX);
  const lean = tilt.lengthSq() > 0 ? new THREE.Quaternion().setFromAxisAngle(tilt.clone().normalize(), tilt.length()) : new THREE.Quaternion();
  const spin = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), barrel.yaw);
  const standing = lean.multiply(spin);
  if (fall && fall.elapsed > 0) {
    const { pivot, rotation } = fallenBarrelPose(barrel, fall);
    const fallen = new THREE.Quaternion(rotation.x, rotation.y, rotation.z, rotation.w);
    fallen.multiply(spin.clone().invert().multiply(standing).slerp(new THREE.Quaternion(), Math.min(1, fall.elapsed / BARREL_FALL.seconds)));
    return target.compose(new THREE.Vector3(pivot.x, pivot.y, pivot.z), fallen, new THREE.Vector3(1, 1, 1));
  }
  return target.compose(new THREE.Vector3(barrel.x, barrel.y, barrel.z), standing, new THREE.Vector3(1, 1, 1));
}

function shadowMatrix(surface: (x: number, z: number) => number, barrel: BeachBarrel, target: THREE.Matrix4): THREE.Matrix4 {
  const spin = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), barrel.yaw);
  const reach = TRASH_BARRELS.shadowReach;
  const y = highestUnder(surface, barrel.x, barrel.z, reach / Math.SQRT2) + groundLift('contact');
  return target.compose(new THREE.Vector3(barrel.x, y, barrel.z), spin, new THREE.Vector3(reach, 1, reach));
}

export function buildTrashBarrels(world: World, surface: (x: number, z: number) => number = (x, z) => sandSurfaceHeight(world, x, z), prepare?: PrepareScenery) {
  const barrels = world.scenery.beachBarrels;
  const group = new THREE.Group();
  group.name = 'Beach trash barrels';
  const matrix = new THREE.Matrix4();
  const placed = new THREE.Matrix4();
  const cells = sectors(barrels).map((items) => ({
    items, batches: new Array<{ mesh: THREE.InstancedMesh; transform: THREE.Matrix4 }>(),
  }));
  const slots = new Map<BeachBarrel, { batches: typeof cells[number]['batches']; slot: number }>();
  for (const { items, batches } of cells) items.forEach((item, slot) => slots.set(item, { batches, slot }));
  const indices = new Map(barrels.map((barrel, index) => [barrel, index]));
  const moved = new Map<BeachBarrel, number>();
  if (!barrels.length) return { group, overlays: [], update() {} };
  const shadows = onGround(new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({
    color: 0x000000, map: new THREE.TextureLoader().load(TRASH_BARRELS.shadowUrl), transparent: true,
    opacity: TRASH_BARRELS.shadowOpacity, depthWrite: false, ...groundOffset('contact'),
  }), barrels.length), 'contact');
  barrels.forEach((barrel, index) => shadows.setMatrixAt(index, shadowMatrix(surface, barrel, matrix)));
  shadows.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  shadows.computeBoundingSphere();
  shadows.layers.set(UNREFLECTED_LAYER);
  group.add(shadows);
  void whenSceneryMayLoad().then(() => modelLoader().loadAsync(TRASH_BARRELS.url)).then(async ({ scene }) => {
    const loaded = new THREE.Group();
    scene.updateMatrixWorld(true);
    const tint = new THREE.Color();
    scene.traverse((part) => {
      if (!(part instanceof THREE.Mesh)) return;
      for (const { items, batches } of cells) {
        const batch = new THREE.InstancedMesh(part.geometry, part.material, items.length);
        items.forEach((barrel, index) => {
          batch.setMatrixAt(index, placed.multiplyMatrices(barrelMatrix(barrel, matrix, world.barrelFalls.get(barrel)), part.matrixWorld));
          batch.setColorAt(index, tint.setScalar(barrel.tint));
        });
        batch.computeBoundingSphere();
        if (batch.boundingSphere) batch.boundingSphere.radius += BARREL_FALL.reach;
        batch.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        batch.castShadow = false;
        batch.receiveShadow = true;
        batch.layers.set(UNREFLECTED_LAYER);
        loaded.add(batch);
        freezeStaticTransforms(batch);
        batches.push({ mesh: batch, transform: part.matrixWorld });
      }
    });
    receiveBuildingSun(loaded);
    await showWhenPrepared(group, loaded, prepare);
  }).catch((error: unknown) => console.warn('Could not load trash barrels.', error));
  return {
    group, overlays: [shadows],
    update() {
      for (const [barrel, fall] of world.barrelFalls) {
        const index = indices.get(barrel);
        if (index === undefined || fall.elapsed === 0 || moved.get(barrel) === (fall.slide?.stamp ?? fall.elapsed)) continue;
        if (!moved.has(barrel)) {
          shadows.setMatrixAt(index, matrix.makeScale(0, 0, 0));
          shadows.instanceMatrix.addUpdateRange(index * 16, 16);
          shadows.instanceMatrix.needsUpdate = true;
        }
        barrelMatrix(barrel, matrix, fall);
        const batch = slots.get(barrel);
        if (!batch) continue;
        for (const { mesh, transform } of batch.batches) {
          mesh.setMatrixAt(batch.slot, placed.multiplyMatrices(matrix, transform));
          mesh.boundingSphere = null;
          mesh.instanceMatrix.addUpdateRange(batch.slot * 16, 16);
          mesh.instanceMatrix.needsUpdate = true;
        }
        moved.set(barrel, fall.slide?.stamp ?? fall.elapsed);
      }
    },
  };
}
