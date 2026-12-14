import * as THREE from 'three';
import { TOWN_SUN } from '../../../sim/world/town-weather.ts';

const VISIBILITY = {
  sector: 160,
  shadowAndGlowReach: 15,
  casterHeight: 3,
} as const;

export function sectors<T extends { x: number; z: number }>(placements: readonly T[], cellSize: number = VISIBILITY.sector): T[][] {
  const cells = new Map<string, T[]>();
  for (const spot of placements) {
    const id = Math.floor(spot.x / cellSize) + ',' + Math.floor(spot.z / cellSize);
    const cell = cells.get(id);
    if (cell) cell.push(spot);
    else cells.set(id, [spot]);
  }
  return Array.from(cells.values());
}

export class FleetVisibility {
  private readonly projection = new THREE.Matrix4();
  private readonly frustum = new THREE.Frustum();
  private readonly eye = new THREE.Vector3();
  private readonly center = new THREE.Vector3();
  private readonly end = new THREE.Vector3();
  private readonly distance: number[] = [];

  private visible(x: number, y: number, z: number, drop: number): boolean {
    this.center.set(x, y, z);
    this.end.set(x - drop * TOWN_SUN[0], 0, z - drop * TOWN_SUN[2]);
    for (const plane of this.frustum.planes) {
      if (plane.distanceToPoint(this.center) < -VISIBILITY.shadowAndGlowReach
        && plane.distanceToPoint(this.end) < -VISIBILITY.shadowAndGlowReach) return false;
    }
    return true;
  }

  select(camera: THREE.Camera, cars: readonly { x: number; y: number; z: number }[], slots: Uint32Array): number {
    if (slots.length === 0) return 0;
    this.projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this.frustum.setFromProjectionMatrix(this.projection, camera.coordinateSystem);
    this.eye.setFromMatrixPosition(camera.matrixWorld);
    let count = 0;
    for (let i = 0; i < cars.length; i++) {
      const car = cars[i];
      if (!car) continue;
      const { x, y, z } = car;
      const drop = (Math.max(0, y) + VISIBILITY.casterHeight) / TOWN_SUN[1];
      if (!this.visible(x, y, z, drop) && !this.visible(x, -y, z, drop)) continue;
      const d = this.center.set(x, y, z).distanceToSquared(this.eye);
      let slot = count;
      if (count < slots.length) count++;
      else {
        let farthest = d;
        for (let j = count - 1; j >= 0; j--) {
          const distance = this.distance[j] ?? 0;
          if (distance > farthest) {
            slot = j;
            farthest = distance;
          }
        }
        if (slot === count) continue;
      }
      slots[slot] = i;
      this.distance[slot] = d;
    }
    return count;
  }
}
