import * as THREE from 'three';
import { filteredLeafAlpha, leafDepthMaterial } from '../../render/foliage-coverage.ts';
import { sprayAtlas } from './coastal-sprays.ts';
import { coastalCrown } from './setback-planting.ts';

const SHRUB = {
  silverLeaf: 0.25, cutout: 0.29, roughness: 0.84,
} as const;

export function beachShrubGeometry(): THREE.BufferGeometry {
  const geometry = coastalCrown();
  geometry.computeBoundingBox();
  const box = geometry.boundingBox;
  if (!box) throw new Error('coastal crown has no bounds');
  const size = box.getSize(new THREE.Vector3()), centre = box.getCenter(new THREE.Vector3());
  geometry.translate(-centre.x, -centre.y, -centre.z).scale(1 / size.x, 1 / size.y, 1 / size.z);
  const uv = geometry.getAttribute('uv');
  for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) + SHRUB.silverLeaf);
  return geometry;
}

export function beachShrubMaterials(): { readonly leaf: THREE.MeshStandardMaterial; readonly shadow: THREE.MeshDepthMaterial } {
  const leaf = new THREE.MeshStandardMaterial({
    map: sprayAtlas(), vertexColors: true, alphaTest: SHRUB.cutout, alphaToCoverage: true, roughness: SHRUB.roughness, side: THREE.DoubleSide,
  });
  leaf.customProgramCacheKey = () => 'beach-shrub';
  leaf.onBeforeCompile = (shader) => {
    shader.fragmentShader = filteredLeafAlpha(shader.fragmentShader)
      .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal *= faceDirection;');
  };
  return { leaf, shadow: leafDepthMaterial(leaf) };
}
