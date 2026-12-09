import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { indexRoads, onAnyRoad, roadSample, type Road, type RoadIndex } from '../../../sim/world/roads.ts';
import { sandStartAt, type World } from '../../../sim/world/world.ts';
import { UNREFLECTED_LAYER } from '../../render/reflection.ts';
import { between, seededRandom } from '../random.ts';

export const DELINEATORS = {
  url: 'models/scenery/delineator.glb',
  seed: 947,
  tangentSpacing: 44,
  curveSpacing: 17,
  curvature: 0.004,
  runMetres: 180,
  runShare: { highway: 0.4, canyon: 0.75 },
  offset: [0.85, 1.35],
  along: 1.6,
  missing: 0.06,
  wobble: 0.05,
  knocked: 0.08,
  knockedLean: [0.12, 0.3],
  yawJitter: 0.14,
  blockMargin: 1.5,
  sandMargin: 1.5,
  y: -0.01,
} as const;

export interface Delineator {
  readonly x: number;
  readonly z: number;
  readonly yaw: number;
  readonly leanX: number;
  readonly leanZ: number;
  readonly lean: number;
}

function blocked(world: World, others: RoadIndex, x: number, z: number): boolean {
  const margin = DELINEATORS.blockMargin;
  if (world.blocks.some((block) => x > block.minX - margin && x < block.maxX + margin && z > block.minZ - margin && z < block.maxZ + margin)) return true;
  if (z > sandStartAt(world, x) - DELINEATORS.sandMargin) return true;
  return onAnyRoad(others, x, z, DELINEATORS.blockMargin) !== null;
}

function runHash(road: Road, run: number, side: number): number {
  const value = Math.sin(run * 127.1 + side * 311.7 + road.length * 0.013) * 43758.5453;
  return value - Math.floor(value);
}

export function planDelineators(world: World): Delineator[] {
  const random = seededRandom(world.map.seed + DELINEATORS.seed);
  const posts: Delineator[] = [];
  for (const road of world.roads) {
    if (road.kind !== 'highway' && road.kind !== 'canyon') continue;
    const others = indexRoads(world.roads.filter((other) => other !== road));
    const share = DELINEATORS.runShare[road.kind];
    for (const side of [-1, 1]) {
      let s = between(random, 0, DELINEATORS.curveSpacing);
      while (s < road.length) {
        const sample = roadSample(road, Math.round(s / road.spacing));
        const curved = Math.abs(sample.curvature) > DELINEATORS.curvature;
        s += curved ? DELINEATORS.curveSpacing : DELINEATORS.tangentSpacing;
        if (!curved && runHash(road, Math.floor(s / DELINEATORS.runMetres), side) > share) continue;
        if (random() < DELINEATORS.missing) continue;
        const lateral = side * (road.halfWidth + between(random, ...DELINEATORS.offset));
        const along = between(random, -DELINEATORS.along, DELINEATORS.along);
        const x = sample.x + sample.nx * lateral + sample.tx * along;
        const z = sample.z + sample.nz * lateral + sample.tz * along;
        if (blocked(world, others, x, z)) continue;
        const knocked = random() < DELINEATORS.knocked;
        const wobbleAngle = random() * Math.PI * 2;
        const lean = knocked ? between(random, ...DELINEATORS.knockedLean) : between(random, 0, DELINEATORS.wobble);
        const leanX = knocked ? side * sample.nx + between(random, -0.3, 0.3) * sample.tx : Math.cos(wobbleAngle);
        const leanZ = knocked ? side * sample.nz + between(random, -0.3, 0.3) * sample.tz : Math.sin(wobbleAngle);
        const yaw = Math.atan2(sample.tx, sample.tz) + between(random, -DELINEATORS.yawJitter, DELINEATORS.yawJitter);
        posts.push({ x, z, yaw, leanX, leanZ, lean });
      }
    }
  }
  return posts;
}

export function delineatorMatrix(post: Delineator, target: THREE.Matrix4 = new THREE.Matrix4()): THREE.Matrix4 {
  const turn = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), post.yaw);
  const axis = new THREE.Vector3(post.leanZ, 0, -post.leanX).normalize();
  const tilt = new THREE.Quaternion().setFromAxisAngle(axis, post.lean);
  return target.compose(new THREE.Vector3(post.x, DELINEATORS.y, post.z), tilt.multiply(turn), new THREE.Vector3(1, 1, 1));
}

export function buildDelineators(world: World): THREE.Group {
  const posts = planDelineators(world);
  const group = new THREE.Group();
  group.name = 'Malibu delineator posts';
  if (!posts.length) return group;
  void new GLTFLoader().loadAsync(DELINEATORS.url).then(({ scene }) => {
    scene.updateMatrixWorld(true);
    const matrix = new THREE.Matrix4(), placed = new THREE.Matrix4();
    scene.traverse((part) => {
      if (!(part instanceof THREE.Mesh)) return;
      const batch = new THREE.InstancedMesh(part.geometry, part.material, posts.length);
      posts.forEach((post, index) => batch.setMatrixAt(index, placed.multiplyMatrices(delineatorMatrix(post, matrix), part.matrixWorld)));
      batch.computeBoundingSphere();
      batch.castShadow = true;
      batch.receiveShadow = true;
      batch.layers.set(UNREFLECTED_LAYER);
      group.add(batch);
    });
  }).catch((error: unknown) => console.warn('Could not load delineator posts.', error));
  return group;
}
