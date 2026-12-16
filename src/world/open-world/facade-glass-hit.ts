import * as THREE from 'three';
import type { ArchitecturePart } from './town-architecture.ts';

export type FacadeShot = {
  readonly ox: number; readonly oy: number; readonly oz: number;
  readonly tx: number; readonly ty: number; readonly tz: number;
};

export const FACADE_SHOT_REACH = 1.35;
const HIT_EPSILON = 0.006;

export function createFacadeGlassHitTest() {
  const origin = new THREE.Vector3(), direction = new THREE.Vector3();
  const centre = new THREE.Vector3(), point = new THREE.Vector3(), normal = new THREE.Vector3();
  const inverse = new THREE.Quaternion(), rotation = new THREE.Euler(0, 0, 0, 'YXZ');
  const box = new THREE.Box3(), ray = new THREE.Ray();

  function contact(part: ArchitecturePart): number | null {
    centre.set(part.x, part.y, part.z);
    inverse.setFromEuler(rotation.set(part.pitch ?? 0, part.yaw, 0)).invert();
    ray.origin.copy(origin).sub(centre).applyQuaternion(inverse);
    ray.direction.copy(direction).applyQuaternion(inverse);
    box.max.set(...part.size).multiplyScalar(0.5);
    box.min.copy(box.max).negate();
    const hit = ray.intersectBox(box, point);
    return hit ? point.distanceTo(ray.origin) : null;
  }

  return (
    shot: FacadeShot, panes: readonly ArchitecturePart[], blockers: readonly ArchitecturePart[],
  ): { pane: ArchitecturePart; x: number; y: number; z: number } | null => {
    origin.set(shot.ox, shot.oy, shot.oz);
    direction.set(shot.tx, shot.ty, shot.tz).sub(origin);
    const length = direction.length();
    if (length <= HIT_EPSILON) return null;
    direction.divideScalar(length);
    let closest = length + HIT_EPSILON;
    let pane: ArchitecturePart | undefined;
    for (const part of panes) {
      normal.set(Math.sin(part.yaw), 0, Math.cos(part.yaw));
      if (part.kind !== 'window' && direction.dot(normal) >= 0) continue;
      const distance = contact(part);
      if (distance !== null && distance >= length - FACADE_SHOT_REACH && distance < closest) {
        closest = distance;
        pane = part;
      }
    }
    if (!pane) return null;
    for (const part of blockers) {
      const distance = contact(part);
      if (distance !== null && distance <= closest + HIT_EPSILON) return null;
    }
    point.copy(direction).multiplyScalar(closest).add(origin);
    return { pane, x: point.x, y: point.y, z: point.z };
  };
}
