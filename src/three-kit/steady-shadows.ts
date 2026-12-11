import * as THREE from 'three';

export const STEADY_SHADOWS = {
  objectsPerFrame: 1500,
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

function firstMaterial(mesh: THREE.Mesh): THREE.Material | null {
  const held: unknown = mesh.material;
  const first: unknown = Array.isArray(held) ? held[0] : held;
  return first instanceof THREE.Material ? first : null;
}

export function depthKey(mesh: THREE.Mesh): string | null {
  const material = firstMaterial(mesh);
  if (material === null) return null;
  if (material.alphaTest > 0 || material.alphaToCoverage) return null;
  if (textureOf(material, 'alphaMap') !== null || textureOf(material, 'displacementMap') !== null) return null;
  if (material.clippingPlanes !== null && material.clippingPlanes.length > 0) return null;
  const map = textureOf(material, 'map');
  const morphs = mesh.geometry.morphAttributes['position']?.length ?? 0;
  const instanced = mesh instanceof THREE.InstancedMesh
    ? `instanced:${mesh.instanceColor === null ? 'plain' : 'coloured'}:${mesh.morphTexture === null ? 'still' : 'morph'}`
    : 'single';
  const side = material.shadowSide ?? SHADOW_SIDE[material.side];
  return [
    mesh instanceof THREE.SkinnedMesh ? 'skinned' : 'rigid',
    instanced,
    `morphs:${morphs}`,
    map === null ? 'nomap' : `map:${map.channel}`,
    `side:${side}`,
    Reflect.get(material, 'wireframe') === true ? 'wire' : 'solid',
  ].join('|');
}

export function createSteadyShadows(objectsPerFrame: number = STEADY_SHADOWS.objectsPerFrame): SteadyShadows {
  const pool = new Map<string, THREE.MeshDepthMaterial>();
  const unsteady = new WeakMap<THREE.Mesh, THREE.Material | THREE.Material[]>();
  const pending: THREE.Object3D[] = [];
  const depthFor = (mesh: THREE.Mesh): THREE.MeshDepthMaterial | null => {
    const key = depthKey(mesh);
    if (key === null) return null;
    const found = pool.get(key);
    if (found !== undefined) return found;
    const made = new THREE.MeshDepthMaterial({ depthPacking: THREE.BasicDepthPacking });
    pool.set(key, made);
    return made;
  };
  const settle = (object: THREE.Object3D): void => {
    if (!(object instanceof THREE.Mesh) || !object.castShadow || object.customDepthMaterial !== undefined) return;
    if (unsteady.get(object) === object.material) return;
    const depth = depthFor(object);
    if (depth === null) unsteady.set(object, object.material);
    else object.customDepthMaterial = depth;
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
