import { groundLift, groundOffset, onGround } from '../ground-layers.ts';
import * as THREE from 'three';
import { showWhenPrepared, type PrepareScenery } from './loaded-scenery.ts';
import { modelLoader } from '../model-loader.ts';
import { freezeStaticTransforms } from '../../three-kit/freeze-static.ts';
import { whenSceneryMayLoad } from '../../boot-gate.ts';
import type { World } from '../../../sim/world/world.ts';
import { looseBox } from '../../../sim/world/loose-props.ts';
import { FALLEN_LOGS, type FallenLog } from '../../../sim/world/fallen-logs.ts';
import { UNREFLECTED_LAYER } from '../../render/reflection.ts';
import { hillsHeightAt } from './lush-grass.ts';
import { propInstances } from './prop-instances.ts';
import { sectors } from './visibility.ts';

const LOG_SECTOR = { size: 320 } as const;

export { FALLEN_LOGS, type FallenLog } from '../../../sim/world/fallen-logs.ts';

export function planFallenLogs(world: World) {
  return world.scenery.logs;
}

export function logMatrix(log: FallenLog, target: THREE.Matrix4 = new THREE.Matrix4()): THREE.Matrix4 {
  const rotation = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, log.yaw, log.pitch, 'YZX'));
  return target.compose(new THREE.Vector3(log.x, log.y, log.z), rotation, new THREE.Vector3().setScalar(log.scale));
}

export function groundNormal(world: World, x: number, z: number): THREE.Vector3 {
  const step = FALLEN_LOGS.normalStep;
  const east = hillsHeightAt(world.mounds, x + step, z) - hillsHeightAt(world.mounds, x - step, z);
  const south = hillsHeightAt(world.mounds, x, z + step) - hillsHeightAt(world.mounds, x, z - step);
  return new THREE.Vector3(-east, 2 * step, -south).normalize();
}

function shadowPose(world: World) {
  const up = new THREE.Vector3(0, 1, 0), tilt = new THREE.Quaternion(), turn = new THREE.Quaternion();
  const pose = new THREE.Matrix4(), size = new THREE.Vector3(), at = new THREE.Vector3();
  return (x: number, z: number, yaw: number, reach: number, floor = 0) => {
    const y = Math.max(hillsHeightAt(world.mounds, x, z), floor) + groundLift('contact');
    tilt.setFromUnitVectors(up, groundNormal(world, x, z)).multiply(turn.setFromAxisAngle(up, yaw));
    return pose.compose(at.set(x, y, z), tilt, size.set(reach, 1, reach));
  };
}

function shadowDecals(world: World, logs: readonly FallenLog[]): THREE.InstancedMesh {
  const plane = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  const material = new THREE.MeshBasicMaterial({
    color: 0x000000, map: new THREE.TextureLoader().load(FALLEN_LOGS.shadowUrl), transparent: true,
    opacity: FALLEN_LOGS.shadowOpacity, depthWrite: false, ...groundOffset('contact'),
  });
  const decals = onGround(new THREE.InstancedMesh(plane, material, logs.length), 'contact');
  decals.name = 'Malibu fallen log shadows';
  const shadow = shadowPose(world);
  logs.forEach((log, index) => {
    decals.setMatrixAt(index, shadow(log.x, log.z, log.yaw, FALLEN_LOGS.shadowReach * log.scale));
  });
  decals.computeBoundingSphere();
  decals.layers.set(UNREFLECTED_LAYER);
  return decals;
}

export function bleachedWood(material: THREE.Material): THREE.Material {
  if (!(material instanceof THREE.MeshStandardMaterial)) return material;
  const wood = material.clone();
  wood.color.multiply(new THREE.Color(...FALLEN_LOGS.bleach));
  return wood;
}

export function buildFallenLogs(world: World, prepare?: PrepareScenery): { group: THREE.Group; overlays: THREE.Object3D[]; update(): void } {
  const logs = planFallenLogs(world);
  const group = new THREE.Group();
  group.name = 'Malibu fallen logs';
  const moving = propInstances(world);
  if (!logs.length) return { group, overlays: [], update: moving.update };
  const decals = shadowDecals(world, logs);
  group.add(decals);
  const shadow = shadowPose(world);
  logs.forEach(({ prop, scale }, index) => {
    const reach = FALLEN_LOGS.shadowReach * scale;
    moving.link(prop, () => {
      const m = world.looseMotions.get(prop);
      if (!m) return;
      const { centre } = looseBox(prop, m);
      decals.setMatrixAt(index, shadow(centre.x, centre.z, m.yaw, reach, m.grade ?? prop.y));
      decals.instanceMatrix.needsUpdate = true;
      decals.boundingSphere = null;
    });
  });
  void whenSceneryMayLoad().then(() => modelLoader().loadAsync(FALLEN_LOGS.url)).then(async ({ scene }) => {
    const loaded = new THREE.Group();
    scene.updateMatrixWorld(true);
    const matrix = new THREE.Matrix4(), placed = new THREE.Matrix4();
    const cells = sectors(logs, LOG_SECTOR.size);
    scene.traverse((part) => {
      if (!(part instanceof THREE.Mesh)) return;
      const material = Array.isArray(part.material) ? part.material.map(bleachedWood) : bleachedWood(part.material);
      for (const cell of cells) {
        const batch = new THREE.InstancedMesh(part.geometry, material, cell.length);
        cell.forEach((log, index) => batch.setMatrixAt(index, placed.multiplyMatrices(logMatrix(log, matrix), part.matrixWorld)));
        batch.computeBoundingSphere();
        batch.receiveShadow = true;
        batch.layers.set(UNREFLECTED_LAYER);
        loaded.add(moving.batch(batch, cell));
        freezeStaticTransforms(batch);
      }
    });
    await showWhenPrepared(group, loaded, prepare);
  }).catch((error: unknown) => console.warn('Could not load fallen logs.', error));
  return { group, overlays: [decals], update: moving.update };
}
