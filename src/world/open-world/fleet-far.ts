import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Chassis } from '../../../sim/chassis.ts';
import { isChassisArticulated } from '../crash-body.ts';

export const FLEET_FAR = {
  models: {
    'models/car.glb': 'models/car-far.glb',
    'models/traffic/sedan.glb': 'models/traffic/sedan-far.glb',
  },
  lens: 64,
  beyond: 44,
  within: 40,
  placeStride: 1e5,
  attributes: ['position', 'normal', 'uv'],
} as const;

export interface TieredCar {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly structure?: Chassis;
  readonly driverDoor?: number;
  readonly passengerDoor?: number;
  readonly exhaust?: { readonly key: unknown };
}

export function farModelOf(url: string): string | null {
  return Object.entries(FLEET_FAR.models).find(([full]) => full === url)?.[1] ?? null;
}

export function lensZoom(camera: THREE.Camera): number {
  return (camera.projectionMatrix.elements[5] ?? 1) * Math.tan(THREE.MathUtils.degToRad(FLEET_FAR.lens / 2));
}

export function needsFullModel(car: TieredCar): boolean {
  return Boolean(car.driverDoor) || Boolean(car.passengerDoor) || isChassisArticulated(car.structure);
}

function identityOf(car: TieredCar): unknown {
  return car.exhaust?.key ?? car.x * FLEET_FAR.placeStride + car.z;
}

export class FleetTiers {
  private readonly eye = new THREE.Vector3();
  private readonly later: Uint32Array;
  private far = new Set<unknown>();
  private next = new Set<unknown>();

  constructor(capacity: number) {
    this.later = new Uint32Array(capacity);
  }

  nearFirst(cars: readonly TieredCar[], slots: Uint32Array, shown: number, camera: THREE.Camera): number {
    const zoom = lensZoom(camera);
    this.eye.setFromMatrixPosition(camera.matrixWorld);
    this.next.clear();
    let near = 0, far = 0;
    for (let i = 0; i < shown; i++) {
      const index = slots[i] ?? 0, car = cars[index], identity = car && identityOf(car);
      const reach = (this.far.has(identity) ? FLEET_FAR.within : FLEET_FAR.beyond) * zoom;
      if (car && Math.hypot(car.x - this.eye.x, car.y - this.eye.y, car.z - this.eye.z) > reach && !needsFullModel(car)) {
        this.next.add(identity);
        this.later[far++] = index;
      } else slots[near++] = index;
    }
    slots.set(this.later.subarray(0, far), near);
    [this.far, this.next] = [this.next, this.far];
    return near;
  }
}

export function bakedPiece(mesh: THREE.Mesh): THREE.BufferGeometry {
  const piece = mesh.geometry.clone().applyMatrix4(mesh.matrixWorld);
  for (const name of Object.keys(piece.attributes)) if (!FLEET_FAR.attributes.some((kept) => kept === name)) piece.deleteAttribute(name);
  return piece;
}

export function farPieces(scene: THREE.Object3D, finishes: ReadonlyMap<string, THREE.Material>): ReadonlyMap<THREE.Material, THREE.BufferGeometry> {
  const lists = new Map<THREE.Material, THREE.BufferGeometry[]>();
  scene.updateMatrixWorld(true);
  scene.traverse((child) => {
    if (!(child instanceof THREE.Mesh) || !(child.material instanceof THREE.Material)) return;
    const finish = finishes.get(child.material.name);
    if (finish) lists.set(finish, [...lists.get(finish) ?? [], bakedPiece(child)]);
  });
  const pieces = new Map<THREE.Material, THREE.BufferGeometry>();
  for (const [finish, list] of lists) {
    const merged = mergeGeometries(list);
    if (!merged) {
      console.warn(`The ${finish.name} parts of a light car do not merge, so distant cars keep their full model.`);
      return new Map();
    }
    for (const piece of list) piece.dispose();
    pieces.set(finish, merged);
  }
  return pieces;
}
