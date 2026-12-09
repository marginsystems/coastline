import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { leafClusterTexture } from './textures.ts';

const SHRUB = {
  angles: [0, Math.PI / 3, 2 * Math.PI / 3],
  cutout: 0.38,
  roughness: 0.86,
} as const;

export function shrubGeometry(): THREE.BufferGeometry {
  const planes = SHRUB.angles.map((yaw) => new THREE.PlaneGeometry().rotateY(yaw));
  const geometry = mergeGeometries(planes);
  for (const plane of planes) plane.dispose();
  if (!geometry) throw new Error('shrub planes do not merge');
  return geometry;
}

export function shrubMaterial(alphaTest: number = SHRUB.cutout): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    map: leafClusterTexture(), alphaTest, alphaToCoverage: true, roughness: SHRUB.roughness, side: THREE.DoubleSide,
  });
}
