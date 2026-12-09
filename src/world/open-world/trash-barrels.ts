import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { onAnyRoad } from '../../../sim/world/roads.ts';
import { sandStartAt, shoreAt, type World } from '../../../sim/world/world.ts';
import { UNREFLECTED_LAYER } from '../../render/reflection.ts';
import { between, seededRandom } from '../random.ts';
import { sandSurfaceHeight } from './kelp-wrack.ts';

export const TRASH_BARRELS = {
  url: 'models/scenery/trash-barrel.glb',
  shadowUrl: 'models/scenery/trash-barrel-shadow.png',
  seed: 1409,
  spacing: [48, 82],
  fromVerge: [4, 10],
  minBeach: 28,
  swash: 12,
  pairShare: 0.3,
  pairGap: [0.8, 1.0],
  radius: 0.32,
  roadMargin: 2.5,
  blockMargin: 1.5,
  houseClearance: 14,
  sink: 0.05,
  lean: 0.05,
  tint: [0.82, 1.05],
  shadowReach: 3.2,
  shadowLift: 0.02,
  shadowOpacity: 0.75,
} as const;

export interface TrashBarrel {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
  readonly leanX: number;
  readonly leanZ: number;
  readonly tint: number;
}

function clear(world: World, x: number, z: number): boolean {
  if (onAnyRoad(world.index, x, z, TRASH_BARRELS.roadMargin + TRASH_BARRELS.radius)) return false;
  const margin = TRASH_BARRELS.blockMargin + TRASH_BARRELS.radius;
  if (world.blocks.some((block) => x > block.minX - margin && x < block.maxX + margin && z > block.minZ - margin && z < block.maxZ + margin)) return false;
  return z < shoreAt(world.map, x) - TRASH_BARRELS.swash;
}

function openBeach(world: World, x: number, verge: number, shore: number): boolean {
  const margin = TRASH_BARRELS.houseClearance;
  return !world.blocks.some((block) => x > block.minX - margin && x < block.maxX + margin && block.maxZ > verge - margin && block.minZ < shore);
}

export function planTrashBarrels(world: World): TrashBarrel[] {
  const random = seededRandom(world.map.seed + TRASH_BARRELS.seed);
  const { minX, maxX } = world.map.bounds;
  const barrels: TrashBarrel[] = [];
  const place = (x: number, z: number): void => {
    if (!clear(world, x, z)) return;
    barrels.push({
      x, z, y: sandSurfaceHeight(world, x, z) - TRASH_BARRELS.sink,
      yaw: random() * Math.PI * 2,
      leanX: between(random, -TRASH_BARRELS.lean, TRASH_BARRELS.lean),
      leanZ: between(random, -TRASH_BARRELS.lean, TRASH_BARRELS.lean),
      tint: between(random, ...TRASH_BARRELS.tint),
    });
  };
  for (let x = minX + between(random, ...TRASH_BARRELS.spacing); x < maxX; x += between(random, ...TRASH_BARRELS.spacing)) {
    const verge = sandStartAt(world, x);
    const shore = shoreAt(world.map, x);
    if (shore - verge < TRASH_BARRELS.minBeach || !openBeach(world, x, verge, shore)) continue;
    const z = verge + between(random, ...TRASH_BARRELS.fromVerge);
    place(x, z);
    if (random() < TRASH_BARRELS.pairShare) {
      const angle = random() * Math.PI * 2, gap = between(random, ...TRASH_BARRELS.pairGap);
      const memberX = x + Math.cos(angle) * gap;
      if (openBeach(world, memberX, sandStartAt(world, memberX), shoreAt(world.map, memberX))) place(memberX, z + Math.sin(angle) * gap);
    }
  }
  return barrels;
}

export function barrelMatrix(barrel: TrashBarrel, target: THREE.Matrix4 = new THREE.Matrix4()): THREE.Matrix4 {
  const tilt = new THREE.Vector3(barrel.leanZ, 0, -barrel.leanX);
  const lean = tilt.lengthSq() > 0 ? new THREE.Quaternion().setFromAxisAngle(tilt.clone().normalize(), tilt.length()) : new THREE.Quaternion();
  const spin = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), barrel.yaw);
  return target.compose(new THREE.Vector3(barrel.x, barrel.y, barrel.z), lean.multiply(spin), new THREE.Vector3(1, 1, 1));
}

export function shadowMatrix(barrel: TrashBarrel, target: THREE.Matrix4 = new THREE.Matrix4()): THREE.Matrix4 {
  const spin = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), barrel.yaw);
  const reach = TRASH_BARRELS.shadowReach;
  return target.compose(new THREE.Vector3(barrel.x, barrel.y + TRASH_BARRELS.sink + TRASH_BARRELS.shadowLift, barrel.z), spin, new THREE.Vector3(reach, 1, reach));
}

export function buildTrashBarrels(world: World): { group: THREE.Group; overlays: THREE.Object3D[] } {
  const barrels = planTrashBarrels(world);
  const group = new THREE.Group();
  group.name = 'Beach trash barrels';
  if (!barrels.length) return { group, overlays: [] };
  const matrix = new THREE.Matrix4();
  const shadows = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({
    color: 0x000000, map: new THREE.TextureLoader().load(TRASH_BARRELS.shadowUrl), transparent: true,
    opacity: TRASH_BARRELS.shadowOpacity, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
  }), barrels.length);
  barrels.forEach((barrel, index) => shadows.setMatrixAt(index, shadowMatrix(barrel, matrix)));
  shadows.computeBoundingSphere();
  shadows.layers.set(UNREFLECTED_LAYER);
  group.add(shadows);
  void new GLTFLoader().loadAsync(TRASH_BARRELS.url).then(({ scene }) => {
    scene.updateMatrixWorld(true);
    const placed = new THREE.Matrix4();
    const tint = new THREE.Color();
    scene.traverse((part) => {
      if (!(part instanceof THREE.Mesh)) return;
      const batch = new THREE.InstancedMesh(part.geometry, part.material, barrels.length);
      barrels.forEach((barrel, index) => {
        batch.setMatrixAt(index, placed.multiplyMatrices(barrelMatrix(barrel, matrix), part.matrixWorld));
        batch.setColorAt(index, tint.setScalar(barrel.tint));
      });
      batch.computeBoundingSphere();
      batch.castShadow = true;
      batch.receiveShadow = true;
      group.add(batch);
    });
  }).catch((error: unknown) => console.warn('Could not load trash barrels.', error));
  return { group, overlays: [shadows] };
}
