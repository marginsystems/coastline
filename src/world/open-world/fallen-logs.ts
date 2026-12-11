import { groundLift, groundOffset, onGround } from '../ground-layers.ts';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { onAnyRoad, roadSample } from '../../../sim/world/roads.ts';
import type { World } from '../../../sim/world/world.ts';
import { UNREFLECTED_LAYER } from '../../render/reflection.ts';
import { between, seededRandom } from '../random.ts';
import { hillsHeightAt } from './lush-grass.ts';

export const FALLEN_LOGS = {
  url: 'models/scenery/fallen-log.glb',
  shadowUrl: 'models/scenery/fallen-log-shadow.png',
  seed: 733,
  minHillHeight: 4,
  perHill: [1, 5],
  verge: { stationMetres: 46, chance: 0.42, offset: [4.5, 24], alongShare: 0.6 },
  ring: [0.68, 1.14],
  scale: [0.65, 1.3],
  length: 3.051,
  height: 0.29,
  sinkShare: 0.18,
  maxPitch: 0.42,
  roadMargin: 2.5,
  blockMargin: 3,
  shadowReach: 5.797,
  shadowOpacity: 0.6,
  normalStep: 0.75,
  bleach: [1.6, 1.5, 1.36],
} as const;

export interface FallenLog {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
  readonly pitch: number;
  readonly scale: number;
}

function insideBlock(world: World, x: number, z: number): boolean {
  const margin = FALLEN_LOGS.blockMargin;
  return world.blocks.some((block) => x > block.minX - margin && x < block.maxX + margin && z > block.minZ - margin && z < block.maxZ + margin);
}

function layLog(world: World, x: number, z: number, yaw: number, scale: number): FallenLog | null {
  const half = (FALLEN_LOGS.length * scale) / 2;
  const dx = Math.cos(yaw) * half, dz = -Math.sin(yaw) * half;
  const ends = [[x - dx, z - dz], [x + dx, z + dz]] as const;
  if ([[x, z], ...ends].some(([px, pz]) => onAnyRoad(world.index, px, pz, FALLEN_LOGS.roadMargin) || insideBlock(world, px, pz))) return null;
  const [tail, head] = ends;
  const low = hillsHeightAt(world.mounds, tail[0], tail[1]);
  const high = hillsHeightAt(world.mounds, head[0], head[1]);
  const slope = (high - low) / (half * 2);
  if (Math.abs(slope) > Math.sin(FALLEN_LOGS.maxPitch)) return null;
  const pitch = Math.asin(slope);
  const y = Math.max((low + high) / 2, hillsHeightAt(world.mounds, x, z)) - FALLEN_LOGS.height * scale * FALLEN_LOGS.sinkShare;
  return { x, y, z, yaw, pitch, scale };
}

export function planFallenLogs(world: World): FallenLog[] {
  const random = seededRandom(world.map.seed + FALLEN_LOGS.seed);
  const logs: FallenLog[] = [];
  const keep = (log: FallenLog | null): void => { if (log) logs.push(log); };
  for (const mound of world.mounds) {
    if (mound.height < FALLEN_LOGS.minHillHeight) continue;
    const count = Math.round(between(random, ...FALLEN_LOGS.perHill));
    for (let i = 0; i < count; i++) {
      const angle = random() * Math.PI * 2;
      const ring = between(random, ...FALLEN_LOGS.ring);
      keep(layLog(world, mound.x + Math.cos(angle) * mound.rx * ring, mound.z + Math.sin(angle) * mound.rz * ring, random() * Math.PI * 2, between(random, ...FALLEN_LOGS.scale)));
    }
  }
  const { stationMetres, chance, offset, alongShare } = FALLEN_LOGS.verge;
  for (const road of world.roads) {
    if (road.kind !== 'canyon') continue;
    for (let s = stationMetres; s < road.length - stationMetres; s += stationMetres) {
      for (const side of [-1, 1]) {
        if (random() > chance) continue;
        const sample = roadSample(road, Math.round(s / road.spacing));
        const lateral = side * (road.halfWidth + between(random, ...offset));
        const along = (random() - 0.5) * stationMetres * alongShare;
        keep(layLog(world, sample.x + sample.nx * lateral + sample.tx * along, sample.z + sample.nz * lateral + sample.tz * along, random() * Math.PI * 2, between(random, ...FALLEN_LOGS.scale)));
      }
    }
  }
  return logs;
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

function shadowDecals(world: World, logs: readonly FallenLog[]): THREE.InstancedMesh {
  const plane = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  const material = new THREE.MeshBasicMaterial({
    color: 0x000000, map: new THREE.TextureLoader().load(FALLEN_LOGS.shadowUrl), transparent: true,
    opacity: FALLEN_LOGS.shadowOpacity, depthWrite: false, ...groundOffset('contact'),
  });
  const decals = onGround(new THREE.InstancedMesh(plane, material, logs.length), 'contact');
  decals.name = 'Malibu fallen log shadows';
  const matrix = new THREE.Matrix4(), tilt = new THREE.Quaternion(), turn = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
  logs.forEach((log, index) => {
    const reach = FALLEN_LOGS.shadowReach * log.scale;
    const ground = hillsHeightAt(world.mounds, log.x, log.z) + groundLift('contact');
    tilt.setFromUnitVectors(up, groundNormal(world, log.x, log.z)).multiply(turn.setFromAxisAngle(up, log.yaw));
    decals.setMatrixAt(index, matrix.compose(new THREE.Vector3(log.x, ground, log.z), tilt, new THREE.Vector3(reach, 1, reach)));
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

export function buildFallenLogs(world: World): { group: THREE.Group; overlays: THREE.Object3D[] } {
  const logs = planFallenLogs(world);
  const group = new THREE.Group();
  group.name = 'Malibu fallen logs';
  if (!logs.length) return { group, overlays: [] };
  const decals = shadowDecals(world, logs);
  group.add(decals);
  void new GLTFLoader().loadAsync(FALLEN_LOGS.url).then(({ scene }) => {
    scene.updateMatrixWorld(true);
    const matrix = new THREE.Matrix4(), placed = new THREE.Matrix4();
    scene.traverse((part) => {
      if (!(part instanceof THREE.Mesh)) return;
      const material = Array.isArray(part.material) ? part.material.map(bleachedWood) : bleachedWood(part.material);
      const batch = new THREE.InstancedMesh(part.geometry, material, logs.length);
      logs.forEach((log, index) => batch.setMatrixAt(index, placed.multiplyMatrices(logMatrix(log, matrix), part.matrixWorld)));
      batch.computeBoundingSphere();
      batch.receiveShadow = true;
      batch.layers.set(UNREFLECTED_LAYER);
      group.add(batch);
    });
  }).catch((error: unknown) => console.warn('Could not load fallen logs.', error));
  return { group, overlays: [decals] };
}
