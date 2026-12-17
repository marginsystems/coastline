import * as THREE from 'three';
import type { CharacterAssets } from './character/character-assets.ts';
import { bleachedWood } from './world/open-world/fallen-logs.ts';
import { weatheredStone } from './world/open-world/hill-outcrops.ts';

export function addEncounterSamples(parent: THREE.Group, assets: Pick<CharacterAssets, 'weapons'>) {
  const texture = new THREE.Texture();
  const surface = new THREE.MeshStandardMaterial({
    side: THREE.DoubleSide, map: texture, normalMap: texture, roughnessMap: texture, metalnessMap: texture,
  });
  const geometry = new THREE.PlaneGeometry();
  const terrain = [weatheredStone(surface), bleachedWood(surface)].map((material) => {
    const mesh = new THREE.InstancedMesh(geometry, material, 1);
    mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  });
  const beacon = new THREE.MeshBasicMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
  });
  parent.add(new THREE.Mesh(geometry, beacon));
  for (const weapon of assets.weapons.values()) parent.add(weapon.clone(true));
  return () => {
    for (const mesh of terrain) {
      mesh.material.dispose();
      mesh.dispose();
    }
    geometry.dispose();
    surface.dispose();
    beacon.dispose();
    texture.dispose();
  };
}
