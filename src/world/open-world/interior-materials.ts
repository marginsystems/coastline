import * as THREE from 'three';

export const INTERIOR_LOOK = {
  ambientEmissive: 0x1e1a15,
  ambientIntensity: 0.24,
  lampEmissiveIntensity: 0.92,
  glassOpacity: 0.26,
} as const;

export function markInteriorMaterial<T extends THREE.Material>(material: T): T {
  material.userData.skipBuildingSun = true;
  return material;
}

export function interiorSurface(
  color: number,
  roughness = 0.82,
  metalness = 0,
  emissive: number = INTERIOR_LOOK.ambientEmissive,
  emissiveIntensity: number = INTERIOR_LOOK.ambientIntensity,
): THREE.MeshStandardMaterial {
  return markInteriorMaterial(new THREE.MeshStandardMaterial({
    color,
    roughness,
    metalness,
    emissive,
    emissiveIntensity,
  }));
}

export function interiorGlass(color = 0x9ab4b8, opacity: number = INTERIOR_LOOK.glassOpacity): THREE.MeshStandardMaterial {
  return markInteriorMaterial(new THREE.MeshStandardMaterial({
    color,
    roughness: 0.14,
    metalness: 0.12,
    transparent: true,
    opacity,
    depthWrite: false,
    side: THREE.DoubleSide,
    forceSinglePass: true,
  }));
}

export function interiorLamp(color = 0xffebd0, intensity: number = INTERIOR_LOOK.lampEmissiveIntensity): THREE.MeshStandardMaterial {
  return markInteriorMaterial(new THREE.MeshStandardMaterial({
    color,
    emissive: color,
    emissiveIntensity: intensity,
    roughness: 0.35,
  }));
}
