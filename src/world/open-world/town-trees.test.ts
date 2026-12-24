import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { STREET_TREES, buildTownTrees } from './town-trees.ts';

const part = () => ({ geometry: new THREE.PlaneGeometry(1, 1), material: new THREE.MeshStandardMaterial({ map: new THREE.Texture() }) });
const asset = () => ({ parts: { Bark: part(), Branches: part(), CrownNear: part(), CrownFar: part() } });

function fragmentOf(material: THREE.Material): string {
  const shader = { uniforms: {}, vertexShader: THREE.ShaderLib.physical.vertexShader, fragmentShader: THREE.ShaderLib.physical.fragmentShader };
  Reflect.apply(material.onBeforeCompile, material, [shader, null]);
  return shader.fragmentShader;
}

test('near and distant crowns both mute sun and sky shine once all light is gathered', () => {
  const trees = buildTownTrees([{ x: 0, y: 0, z: 0, size: 5, kind: 'broadleaf' }, { x: 20, y: 0, z: 0, size: 5, kind: 'broadleaf-compact' }], [asset(), asset()]);
  const crowns = trees.group.children.flatMap((mesh) => mesh instanceof THREE.InstancedMesh && mesh.name.includes('Crown') && mesh.material instanceof THREE.Material ? [mesh.material] : []);
  assert.equal(crowns.length, 4);
  for (const material of crowns) {
    const source = fragmentOf(material);
    const gathered = source.indexOf('#include <lights_fragment_end>'), summed = source.indexOf('vec3 totalSpecular');
    const sun = source.indexOf(`reflectedLight.directSpecular *= ${STREET_TREES.leafSunShine.toFixed(2)};`);
    const sky = source.indexOf(`reflectedLight.indirectSpecular *= ${STREET_TREES.leafSkyShine.toFixed(2)};`);
    assert.ok(gathered >= 0 && gathered < sun && gathered < sky && sun < summed && sky < summed);
  }
});
