import { boardFinish, boardRow, surfboardGeometry } from './surfboard-shapes.ts';
import { propInstances } from './prop-instances.ts';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { receiveBuildingSun } from '../../render/building-sun.ts';
import { UNREFLECTED_LAYER } from '../../render/reflection.ts';
import type { World } from '../../../sim/world/world.ts';
import { SURF_RACK_PROPS, type SurfRackSpot } from '../../../sim/world/malibu-surf-props.ts';

export * from '../../../sim/world/malibu-surf-props.ts';

export function planMalibuSurfRacks(world: World) {
  return world.scenery.sidewalk.racks;
}

interface SurfRackPart {
  readonly geometry: THREE.BufferGeometry;
  readonly material: THREE.MeshStandardMaterial;
  readonly isBoard: boolean;
}

let cachedParts: Promise<readonly SurfRackPart[] | null> | undefined;

function extractParts(scene: THREE.Group): SurfRackPart[] {
  const parts: SurfRackPart[] = [];
  scene.updateMatrixWorld(true);
  scene.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    const sourceMat = Array.isArray(object.material) ? object.material[0] : object.material;
    const isBoard = object.name.toLowerCase().includes('board');
    if (isBoard) {
      parts.push({ geometry: surfboardGeometry(), material: boardFinish(), isBoard });
      return;
    }
    const geometry = object.geometry.clone();
    geometry.applyMatrix4(object.matrixWorld);
    const material = new THREE.MeshStandardMaterial({
      vertexColors: geometry.hasAttribute('color'),
      roughness: 0.86,
      metalness: 0,
      envMapIntensity: 0.72,
      side: sourceMat instanceof THREE.Material ? sourceMat.side : THREE.FrontSide,
    });
    parts.push({ geometry, material, isBoard });
  });
  return parts;
}

export function loadMalibuSurfRackParts(): Promise<readonly SurfRackPart[] | null> {
  if (typeof document === 'undefined') return Promise.resolve(null);
  cachedParts ??= new GLTFLoader().loadAsync(SURF_RACK_PROPS.modelUrl)
    .then((gltf) => extractParts(gltf.scene))
    .catch((error: unknown) => {
      console.warn('Could not load Malibu surf rack model.', error);
      return null;
    });
  return cachedParts;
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

  let ready = false;
  let disposed = false;
  let viewX = 0;
  let viewZ = 0;
  let lastX = Infinity;
  let lastZ = Infinity;

  const refresh = (x: number, z: number): void => {
    if (!ready) return;
    if (Math.hypot(x - lastX, z - lastZ) < SURF_RACK_PROPS.refreshMetres && !moving.crossedRange(owners, x, z, SURF_RACK_PROPS.drawReach)) return;
    lastX = x;
    lastZ = z;
    moving.clear();
    const reachSq = SURF_RACK_PROPS.drawReach * SURF_RACK_PROPS.drawReach;
    for (const mesh of meshes) {
      const row = mesh.geometry.getAttribute('panelRow');
      let count = 0;
      for (let i = 0; i < spots.length; i++) {
        const spot = spots[i];
        const matrix = matrices[i];
        const tint = tints[i];
        if (!spot || !matrix || !tint) continue;
        const current = world.looseMotions.get(spot.prop) ?? spot;
        if ((current.x - x) ** 2 + (current.z - z) ** 2 > reachSq) continue;
        if (row) row.setX(count, boardRow(spot.x, spot.z));
        mesh.setMatrixAt(count, matrix);
        moving.bind(spot.prop, mesh, count);
        mesh.setColorAt(count, tint);
        count += 1;
      }
      if (row) row.needsUpdate = true;
      mesh.count = count;
      mesh.visible = count > 0;
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      if (mesh.visible) mesh.computeBoundingSphere();
    }
  };

  void loadMalibuSurfRackParts().then((parts) => {
    if (disposed || !parts || spots.length === 0) return;
    for (const part of parts) {
      const material = part.material.clone();
      const geo = part.isBoard ? part.geometry.clone() : part.geometry;
      if (part.isBoard) {
        geo.setAttribute('panelRow', new THREE.InstancedBufferAttribute(new Float32Array(spots.length), 1));
        material.onBeforeCompile = part.material.onBeforeCompile;
      }
      const mesh = new THREE.InstancedMesh(geo, material, spots.length);
      mesh.name = part.isBoard ? 'Malibu surfboards' : 'Malibu cedar surf racks';
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.layers.set(UNREFLECTED_LAYER);
      mesh.count = 0;
      mesh.visible = false;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      group.add(mesh);
      meshes.push(mesh);
    }
    receiveBuildingSun(group);
    ready = true;
    lastX = Infinity;
    refresh(viewX, viewZ);
  });

  return {
    group,
    spots,
    update(x: number, z: number): void {
      viewX = x;
      viewZ = z;
      refresh(x, z);
      moving.update();
    },
    dispose(): void {
      disposed = true;
      for (const mesh of meshes) {
        if (mesh.geometry.hasAttribute('panelRow')) mesh.geometry.dispose();
        mesh.dispose();
        if (mesh.material instanceof THREE.Material) mesh.material.dispose();
      }
      meshes.length = 0;
    },
  };
}
