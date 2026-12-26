import { PACIFIC_LAYER } from '../../render/pacific-reflection.ts';
import * as THREE from 'three';
import { modelLoader } from '../model-loader.ts';
import { receiveBuildingSun } from '../../render/building-sun.ts';
import { UNREFLECTED_LAYER } from '../../render/reflection.ts';
import { LIFEGUARD_PROPS } from '../../../sim/world/lifeguard.ts';
import type { World } from '../../../sim/world/world.ts';
import { guardPaint, timberFinish } from './guard-paint.ts';
import { propInstances } from './prop-instances.ts';

export { LIFEGUARD_PROPS, type LifeguardSpot } from '../../../sim/world/lifeguard.ts';

export function planLifeguardTowers(world: World) {
  return world.scenery.stands;
}

interface LifeguardPart {
  readonly geometry: THREE.BufferGeometry;
  readonly material: THREE.MeshStandardMaterial;
  readonly isGlass: boolean;
}

let cachedParts: Promise<readonly LifeguardPart[] | null> | undefined;

function extractParts(scene: THREE.Group): LifeguardPart[] {
  const parts: LifeguardPart[] = [];
  scene.updateMatrixWorld(true);
  scene.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    const sourceMat = Array.isArray(object.material) ? object.material[0] : object.material;
    const isGlass = object.name.toLowerCase().includes('glass');
    const geometry = object.geometry.clone();
    geometry.applyMatrix4(object.matrixWorld);
    const material = new THREE.MeshStandardMaterial({
      vertexColors: geometry.hasAttribute('color'),
      roughness: isGlass ? 0.14 : 0.78,
      metalness: isGlass ? 0.25 : 0,
      envMapIntensity: isGlass ? 1.35 : 0.75,
      side: sourceMat instanceof THREE.Material ? sourceMat.side : THREE.FrontSide,
    });
    if (!isGlass) timberFinish(geometry, material);
    parts.push({ geometry, material, isGlass });
  });
  return parts;
}

export function loadLifeguardParts(): Promise<readonly LifeguardPart[] | null> {
  if (typeof document === 'undefined') return Promise.resolve(null);
  cachedParts ??= modelLoader().loadAsync(LIFEGUARD_PROPS.modelUrl)
    .then((gltf) => extractParts(gltf.scene))
    .catch((error: unknown) => {
      console.warn('Could not load Malibu lifeguard stand model.', error);
      return null;
    });
  return cachedParts;
}

export function buildMalibuBeachProps(world: World) {
  const group = new THREE.Group();
  group.name = 'Malibu beach lifeguard towers';
  const spots = planLifeguardTowers(world);
  const meshes: THREE.InstancedMesh[] = [];
  const moving = propInstances(world);
  const owners = new Set(spots.map((s) => s.prop));
  const matrices: THREE.Matrix4[] = [];
  const quat = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const pos = new THREE.Vector3();
  const scale = new THREE.Vector3();

  for (const spot of spots) {
    quat.setFromAxisAngle(up, spot.yaw);
    matrices.push(new THREE.Matrix4().compose(pos.set(spot.x, spot.y, spot.z), quat, scale.setScalar(spot.scale)));
  }

  let signs: ReturnType<typeof guardPaint> | undefined;
  let ready = false;
  let disposed = false;
  let viewX = 0;
  let viewZ = 0;
  let lastX = Infinity;
  let lastZ = Infinity;

  const refresh = (x: number, z: number): void => {
    if (!ready) return;
    if (Math.hypot(x - lastX, z - lastZ) < LIFEGUARD_PROPS.refreshMetres
      && !moving.crossedRange(owners, x, z, LIFEGUARD_PROPS.drawReach)) return;
    moving.clear();
    lastX = x;
    lastZ = z;
    const reachSq = LIFEGUARD_PROPS.drawReach * LIFEGUARD_PROPS.drawReach;
    signs?.meshes.forEach((mesh, i) => {
      const spot = spots[i], rest = matrices[i];
      if (!spot || !rest) return;
      const anchor = world.looseMotions.get(spot.prop) ?? spot;
      mesh.visible = (anchor.x - x) ** 2 + (anchor.z - z) ** 2 <= reachSq;
      if (!mesh.visible) return;
      mesh.matrix.copy(rest);
      mesh.updateMatrixWorld(true);
      moving.link(spot.prop, (change) => {
        mesh.matrix.multiplyMatrices(change, rest);
        mesh.updateMatrixWorld(true);
      });
    });
    for (const mesh of meshes) {
      let count = 0;
      for (let i = 0; i < spots.length; i++) {
        const spot = spots[i];
        const matrix = matrices[i];
        if (!spot || !matrix) continue;
        const anchor = world.looseMotions.get(spot.prop) ?? spot;
        if ((anchor.x - x) ** 2 + (anchor.z - z) ** 2 > reachSq) continue;
        mesh.setMatrixAt(count, matrix);
        moving.bind(spot.prop, mesh, count);
        count += 1;
      }
      mesh.count = count;
      mesh.visible = count > 0;
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.visible) mesh.computeBoundingSphere();
    }
  };

  const prepared = loadLifeguardParts().then((parts) => {
    if (disposed || !parts || spots.length === 0) return;
    for (const part of parts) {
      const material = part.material.clone();
      const mesh = new THREE.InstancedMesh(part.geometry, material, spots.length);
      mesh.name = part.isGlass ? 'Malibu lifeguard cabin glazing' : 'Malibu lifeguard towers';
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.layers.set(UNREFLECTED_LAYER);
      mesh.layers.enable(PACIFIC_LAYER);
      mesh.count = 0;
      mesh.visible = false;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      group.add(mesh);
      meshes.push(mesh);
    }
    signs = guardPaint(spots);
    for (const mesh of signs.meshes) {
      mesh.layers.set(UNREFLECTED_LAYER);
      mesh.layers.enable(PACIFIC_LAYER);
      group.add(mesh);
    }
    receiveBuildingSun(group);
    ready = true;
    lastX = Infinity;
    refresh(viewX, viewZ);
  });

  return {
    group,
    spots,
    prepared,
    update(x: number, z: number): void {
      viewX = x;
      viewZ = z;
      refresh(x, z);
      moving.update();
    },
    dispose(): void {
      disposed = true;
      for (const mesh of meshes) {
        mesh.dispose();
        if (mesh.material instanceof THREE.Material) mesh.material.dispose();
      }
      signs?.dispose();
      meshes.length = 0;
    },
  };
}
