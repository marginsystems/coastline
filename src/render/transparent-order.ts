import type * as THREE from 'three';
import { groundLayerOf } from '../world/ground-layers.ts';

export interface TransparentItem {
  readonly id: number;
  readonly object: THREE.Object3D;
  readonly groupOrder: number;
  readonly renderOrder: number;
  readonly z: number;
}

const aboveGround = (item: TransparentItem): number => (groundLayerOf(item.object) === null ? 1 : 0);

export function groundBeforeGlow(a: TransparentItem, b: TransparentItem): number {
  return a.groupOrder - b.groupOrder || aboveGround(a) - aboveGround(b) || a.renderOrder - b.renderOrder || b.z - a.z || a.id - b.id;
}
