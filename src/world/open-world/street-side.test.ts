import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { interiorSurface } from './interior-materials.ts';
import { STREET_SIDE, facingStreet, streetSided, streetSides } from './street-side.ts';

test('a closed door takes street light on its outer face only, whichever way the building faces', () => {
  const box = new THREE.BoxGeometry();
  for (const yaw of [0, Math.PI / 2, 2.2, -Math.PI / 2, Math.PI]) {
    const door = facingStreet(box, yaw), side = door.getAttribute(STREET_SIDE.attribute), normals = door.getAttribute('normal');
    assert.equal(door.getAttribute('position'), box.getAttribute('position'));
    assert.equal(side.count, normals.count);
    const turn = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
    for (let i = 0; i < normals.count; i++) {
      const facing = new THREE.Vector3().fromBufferAttribute(normals, i).applyQuaternion(turn);
      const share = THREE.MathUtils.smoothstep(facing.x * side.getX(i) + facing.z * side.getY(i), STREET_SIDE.from, STREET_SIDE.to);
      assert.ok(Math.abs(share - (normals.getZ(i) > 0.5 ? 1 : 0)) < 1e-6);
    }
  }
});

test('a batch of doors keeps each door on its own side, and room doors on none', () => {
  const sides = streetSides(new THREE.BoxGeometry(), 3);
  sides.set(0, Math.PI / 2);
  sides.set(1, null);
  sides.set(2, Math.PI);
  sides.upload(2);
  const attribute = sides.geometry.getAttribute(STREET_SIDE.attribute);
  assert.ok(attribute instanceof THREE.InstancedBufferAttribute);
  assert.deepEqual([...attribute.array].map((value) => Math.round(value * 1e6) / 1e6 + 0), [1, 0, 0, 0, 0, -1]);
  assert.deepEqual(attribute.updateRanges, [{ start: 0, count: 4 }]);
});

test('only street doors compile the street side of the room light', () => {
  const door = streetSided(interiorSurface(0xffffff)), wall = interiorSurface(0xffffff);
  assert.equal(door.defines?.[STREET_SIDE.define], '');
  assert.equal(door.defines?.STANDARD, '');
  assert.equal(wall.defines?.[STREET_SIDE.define], undefined);
  const { vertexShader, fragmentShader, uniforms } = THREE.ShaderLib.standard;
  const shader = { name: 'door', vertexShader, fragmentShader, uniforms: THREE.UniformsUtils.clone(uniforms), defines: {} };
  Reflect.apply(door.onBeforeCompile, door, [shader, null]);
  assert.match(shader.vertexShader, /vStreetSide = dot\(vIntNorm\.xz, streetSide\)/);
  assert.match(shader.fragmentShader, /totalEmissiveRadiance \*= intIndoor/);
  assert.match(shader.fragmentShader, /intSky = mix\(1\.0, intSky, intIndoor\)/);
  door.dispose();
  wall.dispose();
});
