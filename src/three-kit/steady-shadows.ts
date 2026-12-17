import * as THREE from 'three';

export const STEADY_SHADOWS = {
  objectsPerFrame: 160,
} as const;

const SHADOW_SIDE: Readonly<Record<THREE.Side, THREE.Side>> = {
  [THREE.FrontSide]: THREE.BackSide,
  [THREE.BackSide]: THREE.FrontSide,
  [THREE.DoubleSide]: THREE.DoubleSide,
};

export interface SteadyShadows {
  steady(root: THREE.Object3D): void;
  sweep(root: THREE.Object3D): void;
  depthFor(mesh: THREE.Mesh): THREE.MeshDepthMaterial | null;
}

function textureOf(material: THREE.Material, key: string): THREE.Texture | null {
  const value: unknown = Reflect.get(material, key);
  return value instanceof THREE.Texture ? value : null;
}

function materialList(mesh: THREE.Mesh): readonly THREE.Material[] {
  const held: unknown = mesh.material;
  if (Array.isArray(held)) return held.filter((item): item is THREE.Material => item instanceof THREE.Material);
  return held instanceof THREE.Material ? [held] : [];
}

function materialDepthTag(material: THREE.Material): string | null {
  if (material.alphaTest > 0 || material.alphaToCoverage) return null;
  if (textureOf(material, 'alphaMap') !== null || textureOf(material, 'displacementMap') !== null) return null;
  if (material.clippingPlanes !== null && material.clippingPlanes.length > 0) return null;
  const map = textureOf(material, 'map');
  const side = material.shadowSide ?? SHADOW_SIDE[material.side];
  return [
    map === null ? 'nomap' : `map:${map.channel}`,
    `side:${side}`,
    Reflect.get(material, 'wireframe') === true ? 'wire' : 'solid',
  ].join('|');
}

export function depthKey(mesh: THREE.Mesh): string | null {
  const materials = materialList(mesh);
  const first = materials[0];
  if (first === undefined) return null;
  const tag = materialDepthTag(first);
  if (tag === null) return null;
  for (let i = 1; i < materials.length; i += 1) {
    const next = materials[i];
    if (next === undefined || materialDepthTag(next) !== tag) return null;
  }
  const morphs = mesh.geometry.morphAttributes['position']?.length ?? 0;
  const instanced = mesh instanceof THREE.InstancedMesh
    ? `instanced:${mesh.instanceColor === null ? 'plain' : 'coloured'}:${mesh.morphTexture === null ? 'still' : 'morph'}`
    : 'single';
  return [
    mesh instanceof THREE.SkinnedMesh ? 'skinned' : 'rigid',
    instanced,
    `morphs:${morphs}`,
    tag,
  ].join('|');
}

interface PooledShadow {
  readonly key: string;
  readonly material: THREE.Material | THREE.Material[];
  readonly hasColor: boolean;
  readonly hasMorph: boolean;
}

export function createSteadyShadows(objectsPerFrame: number = STEADY_SHADOWS.objectsPerFrame): SteadyShadows {
  const pool = new Map<string, THREE.MeshDepthMaterial>();
  const pooled = new WeakMap<THREE.Mesh, PooledShadow>();
  const unsteady = new WeakMap<THREE.Mesh, THREE.Material | THREE.Material[]>();
  const pending: THREE.Object3D[] = [];
  const depthForKey = (key: string, mesh: THREE.Mesh): THREE.MeshDepthMaterial => {
    const found = pool.get(key);
    if (found !== undefined) return found;
    const made = new THREE.MeshDepthMaterial({ depthPacking: THREE.BasicDepthPacking });
    const source = materialList(mesh)[0];
    if (source) made.side = source.shadowSide ?? SHADOW_SIDE[source.side];
    pool.set(key, made);
    return made;
  };
  const depthFor = (mesh: THREE.Mesh): THREE.MeshDepthMaterial | null => {
    const key = depthKey(mesh);
    return key === null ? null : depthForKey(key, mesh);
  };
  const settle = (object: THREE.Object3D): void => {
    if (!(object instanceof THREE.Mesh) || !object.castShadow) return;
    const assigned = pooled.get(object);
    if (assigned !== undefined) {
      const isInst = object instanceof THREE.InstancedMesh;
      const hasColor = isInst && object.instanceColor !== null;
      const hasMorph = isInst && object.morphTexture !== null;
      if (object.material === assigned.material && hasColor === assigned.hasColor && hasMorph === assigned.hasMorph) return;
    } else {
      if (object.customDepthMaterial !== undefined) return;
      if (unsteady.get(object) === object.material) return;
    }
    const key = depthKey(object);
    if (key === null) {
      if (assigned !== undefined) {
        object.customDepthMaterial = undefined;
        pooled.delete(object);
      }
      unsteady.set(object, object.material);
      return;
    }
    const isInst = object instanceof THREE.InstancedMesh;
    const hasColor = isInst && object.instanceColor !== null;
    const hasMorph = isInst && object.morphTexture !== null;
    if (assigned === undefined || key !== assigned.key) object.customDepthMaterial = depthForKey(key, object);
    pooled.set(object, { key, material: object.material, hasColor, hasMorph });
  };
  return {
    depthFor,
    steady(root: THREE.Object3D): void {
      root.traverse(settle);
    },
    sweep(root: THREE.Object3D): void {
      if (pending.length === 0) pending.push(root);
      for (let left = objectsPerFrame; left > 0; left -= 1) {
        const object = pending.pop();
        if (object === undefined) return;
        if (!object.visible) continue;
        settle(object);
        for (let index = 0; index < object.children.length; index += 1) {
          const child = object.children[index];
          if (child !== undefined) pending.push(child);
        }
      }
    },
  };
}
