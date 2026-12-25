import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Rarity } from '../../sim/weapons.ts';
import { SHADOW_TAIL, limitShadowTail } from '../world/open-world/canopy-shadows.ts';
import type { PrepareScenery } from '../world/open-world/loaded-scenery.ts';
import { BALLISTIC_FX } from './ballistic-fx.ts';

export const LOOT_BEAM_TUNE = {
  rareHeight: 2.2,
  epicHeight: 3.1,
  legendaryHeight: 4.2,
  rareOpacity: 0.16,
  epicOpacity: 0.22,
  legendaryOpacity: 0.28,
  topRadius: 0.09,
  bottomRadius: 0.24,
  pulseSpeed: 3.1,
  pulseAmp: 0.24,
  ringOpacity: 0.34,
  ringPulse: 0.064,
} as const;

export interface LootBeamProfile {
  readonly height: number;
  readonly opacity: number;
}

export function lootBeamProfile(rarity: Rarity): LootBeamProfile | null {
  if (rarity === 'legendary') return { height: LOOT_BEAM_TUNE.legendaryHeight, opacity: LOOT_BEAM_TUNE.legendaryOpacity };
  if (rarity === 'epic') return { height: LOOT_BEAM_TUNE.epicHeight, opacity: LOOT_BEAM_TUNE.epicOpacity };
  if (rarity === 'rare') return { height: LOOT_BEAM_TUNE.rareHeight, opacity: LOOT_BEAM_TUNE.rareOpacity };
  return null;
}

export const BUILD_DAMAGE_FX = {
  baseR: 0.71,
  baseG: 0.52,
  baseB: 0.32,
  minShade: 0.34,
  criticalShare: 0.4,
  criticalEmissive: 0x3b1808,
  criticalIntensity: 0.35,
  damagedRoughness: 0.96,
  intactRoughness: 0.84,
} as const;

export const FX_LIMITS = {
  maxTracers: BALLISTIC_FX.maxTracers,
  maxBursts: BALLISTIC_FX.sparkCapacity,
  maxShells: BALLISTIC_FX.maxShells,
  maxRipples: BALLISTIC_FX.maxRipples,
  muzzleFlashSeconds: 0.042,
  pickupClearance: 0.004,
  pickupYawStep: 2.399963,
  chestLidOpenX: -1.85,
} as const;

export interface MergedPart {
  readonly geometry: THREE.BufferGeometry;
  readonly material: THREE.Material;
}

export interface InstancedPartPool {
  readonly parts: readonly MergedPart[];
  meshes: THREE.InstancedMesh[];
  capacity: number;
}

export interface ChestBatchSpec {
  readonly body: InstancedPartPool;
  readonly lid: InstancedPartPool;
  readonly lidPosition: THREE.Vector3;
  readonly lidQuaternion: THREE.Quaternion;
  readonly lidScale: THREE.Vector3;
}

function isDescendantOf(node: THREE.Object3D, ancestor: THREE.Object3D): boolean {
  let cur: THREE.Object3D | null = node;
  while (cur) {
    if (cur === ancestor) return true;
    cur = cur.parent;
  }
  return false;
}

export function extractMergedParts(root: THREE.Object3D, exclude: THREE.Object3D | null = null, cloneMaterials = false): MergedPart[] {
  root.updateWorldMatrix(true, true);
  const invRoot = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const rel = new THREE.Matrix4();
  const byMaterial = new Map<THREE.Material, THREE.BufferGeometry[]>();
  root.traverse((obj) => {
    if (exclude && isDescendantOf(obj, exclude)) return;
    if (!(obj instanceof THREE.Mesh) || Array.isArray(obj.material)) return;
    const geo = obj.geometry.clone();
    rel.multiplyMatrices(invRoot, obj.matrixWorld);
    geo.applyMatrix4(rel);
    const list = byMaterial.get(obj.material) ?? [];
    list.push(geo);
    byMaterial.set(obj.material, list);
  });
  const result: MergedPart[] = [];
  for (const [sourceMaterial, list] of byMaterial) {
    const material = cloneMaterials ? sourceMaterial.clone() : sourceMaterial;
    if (list.length === 1 && list[0]) {
      result.push({ geometry: list[0], material });
      continue;
    }
    const commonNames = new Set(Object.keys(list[0]?.attributes ?? {}));
    let anyIndexed = false;
    let allIndexed = true;
    for (const geo of list) {
      if (geo.index) anyIndexed = true;
      else allIndexed = false;
      for (const name of commonNames) {
        if (!(name in geo.attributes)) commonNames.delete(name);
      }
    }
    const normalized = list.map((geo) => {
      const target = anyIndexed && !allIndexed && geo.index ? geo.toNonIndexed() : geo;
      if (target !== geo) geo.dispose();
      for (const name of Object.keys(target.attributes)) {
        if (!commonNames.has(name)) target.deleteAttribute(name);
      }
      return target;
    });
    const merged = mergeGeometries(normalized, false);
    for (const geo of normalized) geo.dispose();
    if (merged) result.push({ geometry: merged, material });
  }
  return result;
}

export function batchChest(scene: THREE.Object3D): ChestBatchSpec {
  scene.updateWorldMatrix(true, true);
  const lid = scene.getObjectByName('lid') ?? null;
  const lidPosition = new THREE.Vector3();
  const lidQuaternion = new THREE.Quaternion();
  const lidScale = new THREE.Vector3(1, 1, 1);
  if (lid) new THREE.Matrix4().copy(scene.matrixWorld).invert().multiply(lid.matrixWorld).decompose(lidPosition, lidQuaternion, lidScale);
  return {
    body: { parts: extractMergedParts(scene, lid), meshes: [], capacity: 0 },
    lid: { parts: lid ? extractMergedParts(lid) : [], meshes: [], capacity: 0 },
    lidPosition, lidQuaternion, lidScale,
  };
}

export function makeInstancedMeshes(parts: readonly MergedPart[], capacity: number, parent: THREE.Group): THREE.InstancedMesh[] {
  return parts.map(({ geometry, material }) => {
    const mesh = new THREE.InstancedMesh(geometry, material, capacity);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    limitShadowTail(mesh, SHADOW_TAIL.pickup);
    mesh.count = 0;
    mesh.visible = false;
    mesh.matrixAutoUpdate = false;
    mesh.matrixWorldAutoUpdate = false;
    mesh.updateMatrix();
    mesh.updateMatrixWorld(true);
    parent.add(mesh);
    return mesh;
  });
}

export async function prepareChest(batch: ChestBatchSpec, prepare?: PrepareScenery): Promise<void> {
  if (!prepare) return;
  const samples = new THREE.Group(), meshes = makeInstancedMeshes([...batch.body.parts, ...batch.lid.parts], 1, samples);
  await prepare(samples).catch((error: unknown) => console.error(error));
  for (const mesh of meshes) mesh.dispose();
}

export async function prepareDrop(model: THREE.Object3D, prepare?: PrepareScenery): Promise<void> {
  model.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    object.castShadow = true;
    object.receiveShadow = true;
  });
  await prepare?.(model).catch((error: unknown) => console.error(error));
}

export function syncInstancedPool(pool: InstancedPartPool, matrices: readonly THREE.Matrix4[], parent: THREE.Group): void {
  const count = matrices.length;
  if (count > pool.capacity) {
    for (const mesh of pool.meshes) {
      parent.remove(mesh);
      mesh.dispose();
    }
    pool.capacity = Math.max(count, pool.capacity * 2, 16);
    pool.meshes = makeInstancedMeshes(pool.parts, pool.capacity, parent);
  }
  for (const mesh of pool.meshes) {
    for (let i = 0; i < count; i++) {
      const m = matrices[i];
      if (m) mesh.setMatrixAt(i, m);
    }
    mesh.count = count;
    mesh.visible = count > 0;
    if (count > 0) {
      mesh.instanceMatrix.clearUpdateRanges();
      mesh.instanceMatrix.addUpdateRange(0, count * 16);
      mesh.instanceMatrix.needsUpdate = true;
    }
  }
}
