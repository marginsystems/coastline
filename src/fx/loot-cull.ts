import * as THREE from 'three';
import { TOWN_SUN } from '../../sim/world/town-weather.ts';
import { shadowDistance } from '../world/open-world/canopy-shadows.ts';

const LOOT_CULL = {
  shadowPad: 28,
  casterHeight: 1.8,
  moveRefreshSq: 144,
  rotCosThreshold: 0.995,
} as const;

export interface LootSpot {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export class LootVisibility {
  private readonly projection = new THREE.Matrix4();
  private readonly frustum = new THREE.Frustum();
  private readonly eye = new THREE.Vector3();
  private readonly lastEye = new THREE.Vector3(Infinity, Infinity, Infinity);
  private readonly lastQuat = new THREE.Quaternion(NaN, NaN, NaN, NaN);
  private readonly center = new THREE.Vector3();
  private readonly end = new THREE.Vector3();
  private active = false;

  prepare(camera: THREE.Camera | undefined): boolean {
    if (!camera) {
      const changed = this.active;
      this.active = false;
      return changed;
    }
    this.active = true;
    this.projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this.frustum.setFromProjectionMatrix(this.projection, camera.coordinateSystem);
    this.eye.setFromMatrixPosition(camera.matrixWorld);
    const moved = this.eye.distanceToSquared(this.lastEye) > LOOT_CULL.moveRefreshSq;
    const rotated = Math.abs(camera.quaternion.dot(this.lastQuat)) < LOOT_CULL.rotCosThreshold;
    if (moved || rotated) {
      this.lastEye.copy(this.eye);
      this.lastQuat.copy(camera.quaternion);
      return true;
    }
    return false;
  }

  private visibleAt(x: number, y: number, z: number, drop: number): boolean {
    this.center.set(x, y, z);
    this.end.set(x - drop * TOWN_SUN[0], 0, z - drop * TOWN_SUN[2]);
    for (const plane of this.frustum.planes) {
      if (plane.distanceToPoint(this.center) < -LOOT_CULL.shadowPad
        && plane.distanceToPoint(this.end) < -LOOT_CULL.shadowPad) return false;
    }
    return true;
  }

  isVisible(x: number, y: number, z: number): boolean {
    if (!this.active) return true;
    const drop = (Math.max(0, y) + LOOT_CULL.casterHeight) / TOWN_SUN[1];
    return this.visibleAt(x, y, z, drop) || this.visibleAt(x, -y, z, drop);
  }

  shadowKey(x: number, y: number, z: number): number {
    if (!this.active) return 0;
    return shadowDistance(x - this.eye.x, y - this.eye.y, z - this.eye.z);
  }
}
