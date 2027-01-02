import * as THREE from 'three';
import { releaseAfterUpload } from '../../render/texture-release.ts';
import { GROCERY_STORE, type Rect } from '../../../sim/world/grocery-store.ts';
import type { GroceryPlan } from '../../../sim/world/grocery.ts';
import type { World } from '../../../sim/world/world.ts';

export const PAVING_MASK = { cell: 1, border: 3, cut: [0.25, 0.5] } as const;

export interface PavingMask {
  readonly minX: number;
  readonly minZ: number;
  readonly columns: number;
  readonly rows: number;
  readonly share: Uint8Array<ArrayBuffer>;
}

const overlap = (low: number, high: number, from: number, to: number): number => Math.max(0, Math.min(high, to) - Math.max(low, from));

const groceryPaving = ({ lot, store, drives }: GroceryPlan): Rect[] => [lot, store.footprint, store.apron, ...drives.map(({ surface }) => surface), GROCERY_STORE.deliveryPad];

export function maskPaving(world: World): PavingMask {
  const { cell, border } = PAVING_MASK, grocery = world.grocery ? groceryPaving(world.grocery) : [];
  const yards: Rect[] = [...world.cityLots.map((lot) => lot.bounds), ...grocery];
  if (!yards.length) return { minX: 0, minZ: 0, columns: 1, rows: 1, share: new Uint8Array(1) };
  const minX = Math.floor(Math.min(...yards.map((yard) => yard.minX))) - border * cell, minZ = Math.floor(Math.min(...yards.map((yard) => yard.minZ))) - border * cell;
  const columns = Math.ceil((Math.max(...yards.map((yard) => yard.maxX)) - minX) / cell) + border, rows = Math.ceil((Math.max(...yards.map((yard) => yard.maxZ)) - minZ) / cell) + border;
  const share = new Float32Array(columns * rows);
  const fill = (rect: Rect, sign: 1 | -1): void => {
    for (let j = Math.floor((rect.minZ - minZ) / cell); j * cell + minZ < rect.maxZ; j++) for (let i = Math.floor((rect.minX - minX) / cell); i * cell + minX < rect.maxX; i++) {
      const x = minX + i * cell, z = minZ + j * cell, k = j * columns + i;
      const part = overlap(rect.minX, rect.maxX, x, x + cell) * overlap(rect.minZ, rect.maxZ, z, z + cell) / cell ** 2;
      share[k] = THREE.MathUtils.clamp((share[k] ?? 0) + sign * part, 0, 1);
    }
  };
  for (const lot of world.cityLots) for (const { rect } of lot.paved) fill(rect, 1);
  for (const lot of world.cityLots) for (const bed of lot.beds) fill(bed, -1);
  for (const rect of grocery) fill(rect, 1);
  return { minX, minZ, columns, rows, share: Uint8Array.from(share, (value) => Math.round(value * 255)) };
}

export function pavedShare(mask: PavingMask, x: number, z: number): number {
  const u = (x - mask.minX) / PAVING_MASK.cell - 0.5, v = (z - mask.minZ) / PAVING_MASK.cell - 0.5, i = Math.floor(u), j = Math.floor(v);
  const at = (a: number, b: number): number => a < 0 || b < 0 || a >= mask.columns || b >= mask.rows ? 0 : (mask.share[b * mask.columns + a] ?? 0) / 255;
  return THREE.MathUtils.lerp(THREE.MathUtils.lerp(at(i, j), at(i + 1, j), u - i), THREE.MathUtils.lerp(at(i, j + 1), at(i + 1, j + 1), u - i), v - j);
}

export const PAVING_MASK_GLSL = `uniform sampler2D uPaving;
  uniform vec4 uPavingFrame;
  float offPaving(vec2 at) {
    return 1.0 - smoothstep(${PAVING_MASK.cut.join(', ')}, textureLod(uPaving, (at - uPavingFrame.xy) * uPavingFrame.zw, 0.0).r);
  }`;

export interface PavingUniforms {
  readonly uPaving: THREE.IUniform<THREE.Texture>;
  readonly uPavingFrame: THREE.IUniform<THREE.Vector4>;
}

export function pavingUniforms(world: World): PavingUniforms {
  const mask = maskPaving(world), { cell } = PAVING_MASK;
  const map = new THREE.DataTexture(mask.share, mask.columns, mask.rows, THREE.RedFormat);
  map.name = 'Paving mask';
  map.magFilter = map.minFilter = THREE.LinearFilter;
  map.unpackAlignment = 1;
  map.needsUpdate = true;
  releaseAfterUpload(map);
  return { uPaving: { value: map }, uPavingFrame: { value: new THREE.Vector4(mask.minX, mask.minZ, 1 / (mask.columns * cell), 1 / (mask.rows * cell)) } };
}
