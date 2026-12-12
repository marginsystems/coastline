import * as THREE from 'three';
import type { BakedGrassField } from './lush-grass.ts';

const PATCH = {
  across: 10,
  radius: 0.49,
  overscan: 2,
  clearance: 1.25,
  components: 4,
} as const;

export class GrassPatches {
  readonly origins = new Float32Array((PATCH.across + PATCH.overscan) ** 2 * PATCH.components);
  readonly table = new THREE.DataTexture(this.origins, this.origins.length / PATCH.components, 1, THREE.RGBAFormat, THREE.FloatType);
  readonly spacing: number;
  readonly perPatch: number;
  private readonly reach: number;
  private readonly box = new THREE.Box3();
  private readonly projection = new THREE.Matrix4();
  private readonly frustum = new THREE.Frustum();
  private readonly field: BakedGrassField;

  constructor(field: BakedGrassField, tile: number, count: number) {
    this.field = field;
    this.spacing = tile / PATCH.across;
    this.reach = tile * PATCH.radius;
    this.perPatch = Math.round(count / PATCH.across ** 2);
    this.table.name = 'Visible grass patches';
    this.table.needsUpdate = true;
  }

  private planted(x: number, z: number): boolean {
    const { width, height, minX, minZ, spanX, spanZ, halfData } = this.field;
    const sx = (width - 1) / spanX, sz = (height - 1) / spanZ;
    const left = Math.max(0, Math.floor((x - minX) * sx));
    const right = Math.min(width - 1, Math.ceil((x + this.spacing - minX) * sx));
    const top = Math.max(0, Math.floor((z - minZ) * sz));
    const bottom = Math.min(height - 1, Math.ceil((z + this.spacing - minZ) * sz));
    let active = false, low = Infinity, high = -Infinity;
    for (let j = top; j <= bottom; j++) {
      for (let i = left; i <= right; i++) {
        const start = (j * width + i) * PATCH.components;
        const y = THREE.DataUtils.fromHalfFloat(halfData[start] ?? 0);
        low = Math.min(low, y);
        high = Math.max(high, y);
        active ||= (halfData[start + 1] ?? 0) > 0;
      }
    }
    if (!active) return false;
    this.box.min.set(x, low, z);
    this.box.max.set(x + this.spacing, high, z + this.spacing);
    this.box.expandByScalar(PATCH.clearance);
    return this.frustum.intersectsBox(this.box);
  }

  collect(camera: THREE.Camera, x: number, z: number): number {
    this.projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this.frustum.setFromProjectionMatrix(this.projection, camera.coordinateSystem, camera.reversedDepth);
    const { reach, spacing, origins } = this;
    const right = Math.floor((x + reach) / spacing), far = Math.floor((z + reach) / spacing);
    let offset = 0, changed = false;
    for (let j = Math.floor((z - reach) / spacing); j <= far; j++) {
      const pz = j * spacing;
      const dz = Math.max(0, pz - z, z - pz - spacing);
      for (let i = Math.floor((x - reach) / spacing); i <= right; i++) {
        const px = i * spacing;
        const dx = Math.max(0, px - x, x - px - spacing);
        if (dx * dx + dz * dz > reach * reach || !this.planted(px, pz)) continue;
        if (origins[offset] !== i || origins[offset + 1] !== j) {
          origins[offset] = i;
          origins[offset + 1] = j;
          changed = true;
        }
        offset += PATCH.components;
      }
    }
    if (changed) this.table.needsUpdate = true;
    return offset / PATCH.components;
  }
}

export const GRASS_CELL_VERTEX = `
uniform highp sampler2D uOrigins;
uniform int uPerPatch;
uniform float uPatch;
uniform uint uSeed;

vec4 bladeSeed(ivec2 patchId, uint blade) {
  uvec4 b = uvec4(patchId, blade, uSeed) * 1664525u + 1013904223u;
  b.x += b.y * b.w;
  b.y += b.z * b.x;
  b.z += b.x * b.y;
  b.w += b.y * b.z;
  b ^= b >> 16u;
  b.x += b.y * b.w;
  b.y += b.z * b.x;
  b.z += b.x * b.y;
  b.w += b.y * b.z;
  return vec4(b >> 8u) * (1.0 / 16777216.0);
}`;
