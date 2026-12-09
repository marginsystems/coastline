import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { onAnyRoad } from '../../../sim/world/roads.ts';
import { sandStartAt, shoreAt, type World } from '../../../sim/world/world.ts';
import { UNREFLECTED_LAYER } from '../../render/reflection.ts';
import { between, seededRandom } from '../random.ts';
import { sandSurfaceHeight } from './kelp-wrack.ts';

export const BEACH_SIGNS = {
  url: 'models/scenery/beach-signs.glb',
  shadowUrl: 'models/scenery/beach-sign-shadow.png',
  seed: 1747,
  spacing: [170, 320],
  fromVerge: [1.6, 3.4],
  minBeach: 30,
  houseClearance: 12,
  pairShare: 0.45,
  pairGap: [1.1, 1.6],
  pairZJitter: 0.3,
  variants: 2,
  roadMargin: 1.2,
  blockMargin: 1.5,
  yawJitter: 0.22,
  lean: 0.035,
  sink: 0.02,
  shadowReach: 3.2,
  shadowLift: 0.02,
  shadowOpacity: 0.7,
} as const;

export interface BeachSign {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
  readonly leanX: number;
  readonly leanZ: number;
  readonly variant: number;
}

function openBeach(world: World, x: number, verge: number, shore: number): boolean {
  const margin = BEACH_SIGNS.houseClearance;
  return !world.blocks.some((block) => x > block.minX - margin && x < block.maxX + margin && block.maxZ > verge - margin && block.minZ < shore);
}

function clear(world: World, x: number, z: number): boolean {
  if (onAnyRoad(world.index, x, z, BEACH_SIGNS.roadMargin)) return false;
  const margin = BEACH_SIGNS.blockMargin;
  return !world.blocks.some((block) => x > block.minX - margin && x < block.maxX + margin && z > block.minZ - margin && z < block.maxZ + margin);
}

export function planBeachSigns(world: World): BeachSign[] {
  const random = seededRandom(world.map.seed + BEACH_SIGNS.seed);
  const { minX, maxX } = world.map.bounds;
  const signs: BeachSign[] = [];
  let next = 0;
  const place = (x: number, z: number, variant: number): void => {
    if (!clear(world, x, z)) return;
    signs.push({
      x, z, variant, y: sandSurfaceHeight(world, x, z) - BEACH_SIGNS.sink,
      yaw: Math.PI + between(random, -BEACH_SIGNS.yawJitter, BEACH_SIGNS.yawJitter),
      leanX: between(random, -BEACH_SIGNS.lean, BEACH_SIGNS.lean),
      leanZ: between(random, -BEACH_SIGNS.lean, BEACH_SIGNS.lean),
    });
  };
  for (let x = minX + between(random, ...BEACH_SIGNS.spacing) / 2; x < maxX; x += between(random, ...BEACH_SIGNS.spacing)) {
    const verge = sandStartAt(world, x), shore = shoreAt(world.map, x);
    if (shore - verge < BEACH_SIGNS.minBeach || !openBeach(world, x, verge, shore)) continue;
    const z = verge + between(random, ...BEACH_SIGNS.fromVerge);
    const variant = next % BEACH_SIGNS.variants;
    next += 1;
    place(x, z, variant);
    if (random() < BEACH_SIGNS.pairShare) {
      const pairX = x + between(random, ...BEACH_SIGNS.pairGap);
      const pairZ = z + between(random, -BEACH_SIGNS.pairZJitter, BEACH_SIGNS.pairZJitter);
      if (openBeach(world, pairX, verge, shore)) place(pairX, pairZ, (variant + 1) % BEACH_SIGNS.variants);
    }
  }
  return signs;
}

export function signMatrix(sign: BeachSign, target: THREE.Matrix4 = new THREE.Matrix4()): THREE.Matrix4 {
  const tilt = new THREE.Vector3(sign.leanZ, 0, -sign.leanX);
  const lean = tilt.lengthSq() > 0 ? new THREE.Quaternion().setFromAxisAngle(tilt.clone().normalize(), tilt.length()) : new THREE.Quaternion();
  const spin = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), sign.yaw);
  return target.compose(new THREE.Vector3(sign.x, sign.y, sign.z), lean.multiply(spin), new THREE.Vector3(1, 1, 1));
}

export function signShadowGeometry(variant: number): THREE.BufferGeometry {
  const geometry = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  const uv = geometry.getAttribute('uv');
  for (let i = 0; i < uv.count; i++) uv.setX(i, (variant + uv.getX(i)) / BEACH_SIGNS.variants);
  return geometry;
}

export function buildBeachSigns(world: World): { group: THREE.Group; overlays: THREE.Object3D[] } {
  const signs = planBeachSigns(world);
  const group = new THREE.Group();
  group.name = 'Beach rule signs';
  const overlays: THREE.Object3D[] = [];
  if (!signs.length) return { group, overlays };
  const matrix = new THREE.Matrix4();
  const byVariant = Array.from({ length: BEACH_SIGNS.variants }, (_, variant) => signs.filter((sign) => sign.variant === variant));
  const shadowMaterial = new THREE.MeshBasicMaterial({
    color: 0x000000, map: new THREE.TextureLoader().load(BEACH_SIGNS.shadowUrl), transparent: true,
    opacity: BEACH_SIGNS.shadowOpacity, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
  });
  const reach = BEACH_SIGNS.shadowReach;
  byVariant.forEach((members, variant) => {
    if (!members.length) return;
    const shadows = new THREE.InstancedMesh(signShadowGeometry(variant), shadowMaterial, members.length);
    members.forEach((sign, index) => {
      const spin = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), sign.yaw);
      shadows.setMatrixAt(index, matrix.compose(new THREE.Vector3(sign.x, sign.y + BEACH_SIGNS.sink + BEACH_SIGNS.shadowLift, sign.z), spin, new THREE.Vector3(reach, 1, reach)));
    });
    shadows.computeBoundingSphere();
    shadows.layers.set(UNREFLECTED_LAYER);
    group.add(shadows);
    overlays.push(shadows);
  });
  void new GLTFLoader().loadAsync(BEACH_SIGNS.url).then(({ scene }) => {
    scene.updateMatrixWorld(true);
    const placed = new THREE.Matrix4();
    scene.traverse((part) => {
      if (!(part instanceof THREE.Mesh)) return;
      const owner = part.parent && /SignPost\d$/.test(part.parent.name) ? part.parent.name : part.name;
      const members = byVariant[Number(/(\d+)$/.exec(owner)?.[1] ?? '-1')];
      if (!members?.length) return;
      const batch = new THREE.InstancedMesh(part.geometry, part.material, members.length);
      members.forEach((sign, index) => batch.setMatrixAt(index, placed.multiplyMatrices(signMatrix(sign, matrix), part.matrixWorld)));
      batch.computeBoundingSphere();
      batch.castShadow = true;
      batch.receiveShadow = true;
      group.add(batch);
    });
  }).catch((error: unknown) => {
    group.clear();
    console.warn('Could not load beach signs.', error);
  });
  return { group, overlays };
}
