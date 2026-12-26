import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { sentFrom, TOWN_VIEWS } from '../../../test/camera-views.ts';
import { STREET_TREES, buildTownTrees, woodMaterials } from './town-trees.ts';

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

test('branches and far crowns behind the camera are left out, with room for the wind', () => {
  const { eye: [x, , z] } = TOWN_VIEWS.downtown;
  const spots = Array.from({ length: 96 }, (_, i) => ({ x: x + Math.cos(i) * (6 + i * 2), y: 0, z: z + Math.sin(i) * (6 + i * 2), size: 5, kind: 'broadleaf' as const }));
  const trees = buildTownTrees(spots, [asset(), asset()]);
  trees.update(x, z, 1, 1);
  const quiet = new THREE.Group();
  for (const mesh of [...trees.group.children]) if (/Branches|CrownFar/.test(mesh.name)) quiet.add(mesh);
  const { before, after } = sentFrom(TOWN_VIEWS.downtown, quiet, STREET_TREES.swayBounds);
  assert.ok(after > 0 && after < before * 0.6, `${before} triangles became ${after}`);
  assert.ok(STREET_TREES.swayAmplitude * Math.hypot(1, 0.72) < STREET_TREES.swayBounds);
});

test('trunks and their shadows thicken with distance so a far crown never hangs in the air', () => {
  const eye = { value: new THREE.Vector2(3, 4) }, { surface, shadow } = woodMaterials(new THREE.MeshStandardMaterial(), eye);
  const grown = [[surface, THREE.ShaderLib.physical], [shadow, THREE.ShaderLib.depth]] as const;
  const growth = grown.map(([material, { vertexShader, fragmentShader }]) => {
    const shader = { uniforms: {}, vertexShader, fragmentShader };
    Reflect.apply(material.onBeforeCompile, material, [shader, null]);
    assert.deepEqual(shader.uniforms, { uWoodEye: eye });
    const start = shader.vertexShader.indexOf('float woodAway'), placed = shader.vertexShader.indexOf('#include <project_vertex>');
    assert.ok(start > 0 && start < placed);
    return shader.vertexShader.slice(start, shader.vertexShader.indexOf('#endif', start));
  });
  assert.equal(growth[0], growth[1]);
  const pixel = 2 * Math.tan(THREE.MathUtils.degToRad(30)) / 1080;
  const width = 2 * (STREET_TREES.maxDrawDistance - STREET_TREES.woodFull) * STREET_TREES.woodGrowth;
  assert.ok(width / (STREET_TREES.maxDrawDistance * pixel) > 1);
  const trees = buildTownTrees([{ x: 0, y: 0, z: 0, size: 5, kind: 'broadleaf' }], [asset(), asset()]);
  for (const mesh of trees.group.children) if (mesh instanceof THREE.InstancedMesh && mesh.name.includes('Bark')) {
    assert.equal(mesh.customDepthMaterial?.customProgramCacheKey(), shadow.customProgramCacheKey());
  }
});
