import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { onAnyRoad } from '../../../sim/world/roads.ts';
import { blocksNear, sandStartAt, sandSurfaceHeight, shoreAt, type World } from '../../../sim/world/world.ts';
import { receiveBuildingSun } from '../../render/building-sun.ts';
import { UNREFLECTED_LAYER } from '../../render/reflection.ts';
import { between, seededRandom } from '../random.ts';
import { coveBeachAccess, publicBeachAccess } from './beachfront.ts';
import { planMalibuSurfRacks } from './malibu-surf-props.ts';

export const LIFEGUARD_PROPS = {
  modelUrl: 'models/malibu-lifeguard-stand.glb',
  shoreSetback: 26,
  minSpacing: 85,
  drawReach: 320,
  refreshMetres: 14,
  maxInstances: 14,
  sinkIntoSand: 0.05,
  seed: 9173,
} as const;

export interface LifeguardSpot {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
  readonly scale: number;
}

export function planLifeguardTowers(world: World): LifeguardSpot[] {
  const random = seededRandom(world.map.seed ^ LIFEGUARD_PROPS.seed);
  const access = [...publicBeachAccess(world), ...coveBeachAccess(world)];
  const surfRacks = planMalibuSurfRacks(world);
  const spots: LifeguardSpot[] = [];

  const blocked = (x: number, z: number): boolean => {
    if (spots.some((other) => (other.x - x) ** 2 + (other.z - z) ** 2 < LIFEGUARD_PROPS.minSpacing ** 2)) return true;
    if (onAnyRoad(world.index, x, z, 10)) return true;
    for (const idx of blocksNear(world, x, z, 7.5)) {
      const block = world.blocks[idx];
      if (block && x >= block.minX - 5.5 && x <= block.maxX + 5.5 && z >= block.minZ - 5.5 && z <= block.maxZ + 5.5) {
        return true;
      }
    }
    if (access.some((route) => Math.abs(x - route.x) < route.width / 2 + 6.5 && z > route.from - 4 && z < route.to + 4)) {
      return true;
    }
    for (const { deck } of world.scenery.cafePatios) {
      if (x >= deck.minX - 7 && x <= deck.maxX + 7 && z >= deck.minZ - 7 && z <= deck.maxZ + 7) return true;
    }
    for (const mound of world.mounds) {
      if (Math.hypot(x - mound.x, z - mound.z) < Math.max(mound.rx, mound.rz) + 4.5) return true;
    }
    for (const tree of world.scenery.trees) {
      if ((tree.x - x) ** 2 + (tree.z - z) ** 2 < 4.5 * 4.5) return true;
    }
    for (const sign of world.scenery.beachSigns) {
      if ((sign.x - x) ** 2 + (sign.z - z) ** 2 < 5.5 * 5.5) return true;
    }
    for (const barrel of world.scenery.beachBarrels) {
      if ((barrel.x - x) ** 2 + (barrel.z - z) ** 2 < 5.5 * 5.5) return true;
    }
    if (surfRacks.some((rack) => (rack.x - x) ** 2 + (rack.z - z) ** 2 < 6.5 * 6.5)) return true;
    return false;
  };

  const candidatesX: number[] = [];
  for (const [centre] of world.map.shoreBays ?? []) candidatesX.push(centre);
  for (let x = world.map.bounds.minX + 70; x <= world.map.bounds.maxX - 70; x += 105) candidatesX.push(x);

  for (const x of candidatesX) {
    if (spots.length >= LIFEGUARD_PROPS.maxInstances) break;
    const shore = shoreAt(world.map, x);
    const sandStart = sandStartAt(world, x);
    for (const setback of [LIFEGUARD_PROPS.shoreSetback, 18, 34]) {
      const z = shore - setback;
      if (z <= sandStart + 6 || z >= shore - 12) continue;
      if (blocked(x, z)) continue;
      const yaw = Math.PI + between(random, -0.14, 0.14);
      const scale = between(random, 0.96, 1.05);
      const cos = Math.cos(yaw);
      const sin = Math.sin(yaw);
      const toWorld = (lx: number, lz: number): readonly [number, number] => [
        x + (lx * cos + lz * sin) * scale,
        z + (-lx * sin + lz * cos) * scale,
      ];
      const stairFoot = toWorld(2.85, -1.04);
      if (blocked(stairFoot[0], stairFoot[1])) continue;
      const corners: readonly (readonly [number, number])[] = [
        [x, z],
        toWorld(-1.05, -1.05),
        toWorld(1.05, -1.05),
        toWorld(-1.05, 1.15),
        toWorld(1.05, 1.15),
        stairFoot,
      ];
      let minSand = Infinity;
      for (const [cx, cz] of corners) minSand = Math.min(minSand, sandSurfaceHeight(world, cx, cz));
      if (minSand < -0.15) continue;
      spots.push({ x, y: minSand - LIFEGUARD_PROPS.sinkIntoSand, z, yaw, scale });
      break;
    }
  }
  return spots;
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
    parts.push({ geometry, material, isGlass });
  });
  return parts;
}

export function loadLifeguardParts(): Promise<readonly LifeguardPart[] | null> {
  if (typeof document === 'undefined') return Promise.resolve(null);
  cachedParts ??= new GLTFLoader().loadAsync(LIFEGUARD_PROPS.modelUrl)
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
  const matrices: THREE.Matrix4[] = [];
  const quat = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const pos = new THREE.Vector3();
  const scale = new THREE.Vector3();

  for (const spot of spots) {
    quat.setFromAxisAngle(up, spot.yaw);
    matrices.push(new THREE.Matrix4().compose(pos.set(spot.x, spot.y, spot.z), quat, scale.setScalar(spot.scale)));
  }

  let ready = false;
  let disposed = false;
  let viewX = 0;
  let viewZ = 0;
  let lastX = Infinity;
  let lastZ = Infinity;

  const refresh = (x: number, z: number): void => {
    if (!ready) return;
    if (Math.hypot(x - lastX, z - lastZ) < LIFEGUARD_PROPS.refreshMetres) return;
    lastX = x;
    lastZ = z;
    const reachSq = LIFEGUARD_PROPS.drawReach * LIFEGUARD_PROPS.drawReach;
    for (const mesh of meshes) {
      let count = 0;
      for (let i = 0; i < spots.length; i++) {
        const spot = spots[i];
        const matrix = matrices[i];
        if (!spot || !matrix) continue;
        if ((spot.x - x) ** 2 + (spot.z - z) ** 2 > reachSq) continue;
        mesh.setMatrixAt(count, matrix);
        count += 1;
      }
      mesh.count = count;
      mesh.visible = count > 0;
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.visible) mesh.computeBoundingSphere();
    }
  };

  void loadLifeguardParts().then((parts) => {
    if (disposed || !parts || spots.length === 0) return;
    for (const part of parts) {
      const material = part.material.clone();
      const mesh = new THREE.InstancedMesh(part.geometry, material, spots.length);
      mesh.name = part.isGlass ? 'Malibu lifeguard cabin glazing' : 'Malibu lifeguard towers';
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
    },
    dispose(): void {
      disposed = true;
      for (const mesh of meshes) {
        mesh.dispose();
        if (mesh.material instanceof THREE.Material) mesh.material.dispose();
      }
      meshes.length = 0;
    },
  };
}
