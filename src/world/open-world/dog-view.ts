import * as THREE from 'three';
import { UNREFLECTED_LAYER } from '../../render/reflection.ts';
import type { CitizenDog } from './citizen-dogs.ts';
import { DOG_BREEDS, DOG_SHAPES, type DogBreed } from './dog-mesh.ts';
import { createDogRig, createFurMaterial, dogGeometry, type DogRig } from './dog-rig.ts';

export const DOG_VIEW = {
  reach: 62, reachLow: 42,
  most: 10,
  leashReach: 38,
  leashSteps: 14, leashSides: 5,
  leashRadius: 0.0062,
  leashLength: 1.95,
  floor: 0.035,
  colour: 0x2b2420,
  contactWidth: 2.6, contactLength: 1.75,
} as const;

export interface DogWalker {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
  readonly look?: { readonly stature: number };
  readonly dog?: CitizenDog | null;
}

export type GroundContact = (x: number, y: number, z: number, yaw: number, width: number, length: number) => void;

export function leashSag(span: number, length: number): number {
  return Math.sqrt(Math.max(0, 0.375 * span * (length - span)));
}

export function leashPoint(from: THREE.Vector3, to: THREE.Vector3, share: number, sag: number, floor: number, out: THREE.Vector3): THREE.Vector3 {
  out.lerpVectors(from, to, share);
  out.y = Math.max(out.y - 4 * sag * share * (1 - share), Math.min(floor, from.y, to.y));
  return out;
}

function createLeashes(most: number) {
  const { leashSteps: steps, leashSides: sides } = DOG_VIEW, rings = steps + 1;
  const positions = new Float32Array(most * rings * sides * 3), normals = new Float32Array(positions.length), index: number[] = [];
  for (let l = 0; l < most; l++) {
    for (let i = 0; i < steps; i++) {
      for (let s = 0; s < sides; s++) {
        const a = (l * rings + i) * sides + s, b = (l * rings + i) * sides + (s + 1) % sides;
        index.push(a, b, a + sides, b, b + sides, a + sides);
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  const position = new THREE.BufferAttribute(positions, 3).setUsage(THREE.DynamicDrawUsage), normal = new THREE.BufferAttribute(normals, 3).setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute('position', position);
  geometry.setAttribute('normal', normal);
  geometry.setIndex(index);
  geometry.setDrawRange(0, 0);
  const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ color: DOG_VIEW.colour, roughness: 0.7 }));
  mesh.name = 'Coastline dog leashes';
  mesh.frustumCulled = false;
  mesh.visible = false;
  mesh.layers.set(UNREFLECTED_LAYER);
  const point = new THREE.Vector3(), next = new THREE.Vector3(), along = new THREE.Vector3(), across = new THREE.Vector3(), over = new THREE.Vector3(), out = new THREE.Vector3();
  let count = 0;
  return {
    mesh,
    begin() { count = 0; },
    string(from: THREE.Vector3, to: THREE.Vector3, floor: number) {
      if (count >= most) return;
      const sag = leashSag(from.distanceTo(to), DOG_VIEW.leashLength);
      for (let i = 0; i < rings; i++) {
        leashPoint(from, to, i / steps, sag, floor, point);
        leashPoint(from, to, (i + 0.5) / steps, sag, floor, next);
        along.subVectors(next, point).normalize();
        across.set(along.z, 0, -along.x);
        if (across.lengthSq() < 1e-6) across.set(1, 0, 0);
        across.normalize();
        over.crossVectors(along, across);
        for (let s = 0; s < sides; s++) {
          const angle = (s / sides) * Math.PI * 2, at = (count * rings + i) * sides + s;
          out.copy(across).multiplyScalar(Math.cos(angle)).addScaledVector(over, Math.sin(angle));
          normal.setXYZ(at, out.x, out.y, out.z);
          position.setXYZ(at, point.x + out.x * DOG_VIEW.leashRadius, point.y + out.y * DOG_VIEW.leashRadius, point.z + out.z * DOG_VIEW.leashRadius);
        }
      }
      count++;
    },
    finish() {
      mesh.visible = count > 0;
      if (!mesh.visible) return;
      geometry.setDrawRange(0, count * steps * sides * 6);
      for (const attribute of [position, normal]) {
        attribute.clearUpdateRanges();
        attribute.addUpdateRange(0, count * rings * sides * 3);
        attribute.needsUpdate = true;
      }
    },
    dispose() {
      geometry.dispose();
      mesh.material.dispose();
    },
  };
}

export function buildDogView(prepare?: (object: THREE.Object3D) => Promise<void>) {
  const group = new THREE.Group();
  group.name = 'Coastline dogs';
  const leashes = createLeashes(DOG_VIEW.most);
  group.add(leashes.mesh);
  let coat: THREE.MeshStandardMaterial | undefined;
  const geometries = new Map<DogBreed, THREE.BufferGeometry>();
  const pool: { readonly breed: DogBreed; readonly rig: DogRig; used: boolean; owner: number }[] = [];
  const queue: { x: number; y: number; z: number; yaw: number; stature: number; dog: CitizenDog; distance: number }[] = [];
  const frustum = new THREE.Frustum(), matrix = new THREE.Matrix4(), sphere = new THREE.Sphere(new THREE.Vector3(), 1.2);
  const hand = new THREE.Vector3(), collar = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);

  const build = (breed: DogBreed): DogRig => {
    let geometry = geometries.get(breed);
    if (!geometry) geometries.set(breed, geometry = dogGeometry(breed));
    return createDogRig(breed, geometry, coat ??= createFurMaterial());
  };
  const borrow = (breed: DogBreed, owner: number): DogRig => {
    const free = pool.find((entry) => !entry.used && entry.breed === breed && entry.owner === owner) ?? pool.find((entry) => !entry.used && entry.breed === breed);
    if (free) {
      free.used = true;
      free.owner = owner;
      return free.rig;
    }
    const rig = build(breed);
    pool.push({ breed, rig, used: true, owner });
    group.add(rig.mesh);
    return rig;
  };

  return {
    group,
    async warm() {
      if (!prepare) return;
      const samples = new THREE.Group(), leash = createLeashes(1);
      leash.string(hand.set(0, 1, 0), collar.set(1, 0.5, 0), 0);
      leash.finish();
      for (const breed of DOG_BREEDS) borrow(breed, -1);
      for (const entry of pool) entry.used = false;
      const sample = build(DOG_BREEDS[0]);
      samples.add(sample.mesh, leash.mesh);
      await prepare(samples);
      sample.dispose();
      leash.dispose();
    },
    begin(camera: THREE.Camera) {
      queue.length = 0;
      leashes.begin();
      for (const entry of pool) entry.used = false;
      frustum.setFromProjectionMatrix(matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    },
    add(person: DogWalker, distance: number, detail: number) {
      const { dog } = person;
      if (!dog || distance > (detail >= 70 ? DOG_VIEW.reach : DOG_VIEW.reachLow)) return;
      sphere.center.set((dog.x + person.x) / 2, dog.y + 0.6, (dog.z + person.z) / 2);
      if (!frustum.intersectsSphere(sphere)) return;
      queue.push({ x: person.x, y: person.y, z: person.z, yaw: person.yaw, stature: person.look?.stature ?? 1, dog, distance });
    },
    finish(time: number, contact?: GroundContact) {
      if (queue.length > DOG_VIEW.most) {
        queue.sort((a, b) => a.distance - b.distance);
        queue.length = DOG_VIEW.most;
      }
      for (const { x, y, z, yaw, stature, dog, distance } of queue) {
        const rig = borrow(dog.breed, dog.owner), shape = DOG_SHAPES[dog.breed];
        rig.pose(dog, time);
        contact?.(dog.x, dog.y, dog.z, dog.yaw, shape.width * DOG_VIEW.contactWidth, shape.length * DOG_VIEW.contactLength);
        if (distance > DOG_VIEW.leashReach) continue;
        hand.set(dog.hand.x, dog.hand.y, dog.hand.z).multiplyScalar(stature).applyAxisAngle(up, yaw);
        hand.x += x; hand.y += y; hand.z += z;
        leashes.string(hand, rig.collar(collar), dog.y + DOG_VIEW.floor);
      }
      for (const entry of pool) entry.rig.mesh.visible = entry.used;
      leashes.finish();
    },
    dispose() {
      for (const { rig } of pool) rig.dispose();
      for (const geometry of geometries.values()) geometry.dispose();
      coat?.map?.dispose();
      coat?.dispose();
      leashes.dispose();
    },
  };
}
