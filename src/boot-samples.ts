import * as THREE from 'three';
import { createCharacterSurface } from './character/character-surface.ts';
import { createRoomFill } from './character/room-fill.ts';
import { receiveBuildingSun } from './render/building-sun.ts';
import { applyPatrolUniform } from './world/open-world/emergency.ts';
import type { CharacterAssets } from './character/character-assets.ts';
import { bleachedWood } from './world/open-world/fallen-logs.ts';
import { weatheredStone } from './world/open-world/hill-outcrops.ts';

export function addCharacterSamples(parent: THREE.Group, assets: Pick<CharacterAssets, 'instance'>, owned: Set<THREE.Material | THREE.Skeleton>): void {
  for (const uniformed of [false, true]) {
    const model = assets.instance(owned);
    createCharacterSurface(model);
    createRoomFill(model);
    receiveBuildingSun(model, true);
    if (uniformed) applyPatrolUniform(model);
    parent.add(model);
  }
}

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
  const chuteGeometry = geometry.clone();
  const position = chuteGeometry.getAttribute('position');
  const normal = chuteGeometry.getAttribute('normal');
  chuteGeometry.morphAttributes.position = [position, position];
  chuteGeometry.morphAttributes.normal = [normal, normal];
  chuteGeometry.setAttribute('color', normal);
  const chuteMaterial = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, vertexColors: true });
  const chute = new THREE.Mesh(chuteGeometry, chuteMaterial);
  chute.castShadow = true;
  chute.receiveShadow = true;
  parent.add(chute);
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
    chuteGeometry.dispose();
    chuteMaterial.dispose();
    geometry.dispose();
    surface.dispose();
    beacon.dispose();
    texture.dispose();
  };
}
