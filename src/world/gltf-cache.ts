import * as THREE from 'three';
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { releaseSceneCompressedTextures } from '../render/texture-release.ts';
import { loadModel } from './model-loader.ts';

const cachedLoads = new Map<string, Promise<GLTF>>();
const sharedTextures = new WeakSet<THREE.Texture>();

function registerTextures(root: THREE.Object3D): void {
  root.traverse((child) => {
    if (!(child instanceof THREE.Mesh)) return;
    const materials: readonly THREE.Material[] = Array.isArray(child.material) ? child.material : [child.material];
    for (const material of materials) {
      for (const value of Object.values(material)) {
        if (value instanceof THREE.Texture) sharedTextures.add(value);
      }
    }
  });
}

export function isSharedGltfTexture(texture: THREE.Texture): boolean {
  return sharedTextures.has(texture);
}

export function loadSharedGltf(url: string): Promise<GLTF> {
  const existing = cachedLoads.get(url);
  if (existing) return existing;
  const loading = loadModel(url).then((gltf) => {
    gltf.scene.updateMatrixWorld(true);
    registerTextures(gltf.scene);
    releaseSceneCompressedTextures(gltf.scene);
    return gltf;
  }).catch((error: unknown) => {
    cachedLoads.delete(url);
    throw error;
  });
  cachedLoads.set(url, loading);
  return loading;
}

export function cloneGltfScene(source: THREE.Group, cloneGeometries: boolean): THREE.Group {
  const cloned = source.clone(true);
  const materialCopies = new Map<THREE.Material, THREE.Material>();
  const geometryCopies = new Map<THREE.BufferGeometry, THREE.BufferGeometry>();
  const copyMaterial = (material: THREE.Material): THREE.Material => {
    const existing = materialCopies.get(material);
    if (existing) return existing;
    const next = material.clone();
    materialCopies.set(material, next);
    return next;
  };
  const copyGeometry = (geometry: THREE.BufferGeometry): THREE.BufferGeometry => {
    const existing = geometryCopies.get(geometry);
    if (existing) return existing;
    const next = geometry.clone();
    geometryCopies.set(geometry, next);
    return next;
  };
  cloned.traverse((child) => {
    if (!(child instanceof THREE.Mesh)) return;
    child.material = Array.isArray(child.material) ? child.material.map(copyMaterial) : copyMaterial(child.material);
    if (cloneGeometries) child.geometry = copyGeometry(child.geometry);
  });
  cloned.updateMatrixWorld(true);
  return cloned;
}
