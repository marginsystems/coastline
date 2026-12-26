import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { createCar } from '../../sim/car.ts';
import { collideCar } from '../../sim/world/drive.ts';
import { MALIBU } from '../../sim/world/malibu.ts';
import { PIER } from '../../sim/world/pier.ts';
import { buildWorld } from '../../sim/world/world.ts';
import { receiveBuildingSun } from './building-sun.ts';
import { pierLights, pierLightUniforms, pierReceiver } from './pier-lights.ts';

test('pier light output and bounce share the live globes and lose a broken post immediately', () => {
  const world = buildWorld(MALIBU);
  const rig = pierLights(world);
  const { uPierPower, uPierCount, uPierSources } = pierLightUniforms;
  const lamps = world.scenery.pier.filter(p => p.model === 'pier-light').sort((a, b) => a.z - b.z);
  const post = lamps[0];
  assert.ok(post);
  const live = () => uPierSources.value.slice(0, uPierCount.value);
  rig.update(0);
  assert.equal(uPierPower.value, 0);
  assert.equal(uPierCount.value, 0);
  rig.update(0.45);
  assert.ok(uPierPower.value > 0 && uPierPower.value < 1);
  rig.update(1);
  assert.equal(uPierPower.value, 1);
  assert.equal(uPierCount.value, lamps.length);
  assert.deepEqual(live().map(v => v.toArray()), lamps.map(l => [l.x, l.y + PIER.globeY, l.z, l.y]));
  const car = createCar(world.loopTrack);
  Object.assign(car, { x: post.x, z: post.z - 2.29, yaw: 0, vx: 0, vz: 9 });
  collideCar(car, world, 0);
  assert.ok(world.looseMotions.has(post));
  rig.update(1);
  assert.equal(live().some(v => v.x === post.x && v.z === post.z), false);
  assert.equal(live().length, lamps.filter(lamp => !world.looseMotions.has(lamp)).length);
  rig.update(0);
  assert.equal(uPierPower.value, 0);
  assert.equal(live().length, 0);
  rig.dispose();
});

test('the pier and visiting rigs share light uniforms without adding texture samplers to distant scenery', () => {
  function compile(material: THREE.MeshStandardMaterial, moving = false) {
    receiveBuildingSun(new THREE.Mesh(new THREE.BoxGeometry(), material), moving);
    const { vertexShader, fragmentShader } = THREE.ShaderLib.standard;
    const uniforms: Record<string, THREE.IUniform> = {};
    material.onBeforeCompile({ uniforms, vertexShader, fragmentShader } as unknown as THREE.WebGLProgramParametersWithUniforms, {} as THREE.WebGLRenderer);
    return { uniforms, key: material.customProgramCacheKey() };
  }
  const timber = compile(pierReceiver(new THREE.MeshStandardMaterial()));
  const vehicle = compile(new THREE.MeshStandardMaterial(), true);
  const wall = compile(new THREE.MeshStandardMaterial());
  assert.equal(timber.uniforms.uPierSources, pierLightUniforms.uPierSources);
  assert.equal(timber.uniforms.uPierPower, vehicle.uniforms.uPierPower);
  assert.equal(wall.uniforms.uPierPower, undefined);
  assert.notEqual(timber.key, wall.key);
  assert.equal(timber.key, vehicle.key);
  const fleet = new THREE.MeshStandardMaterial();
  assert.equal(compile(fleet).key, wall.key);
  const original = fleet.version;
  assert.equal(compile(fleet, true).key, vehicle.key);
  const version = fleet.version;
  assert.equal(version, original + 1);
  assert.equal(compile(fleet).uniforms.uPierSources, pierLightUniforms.uPierSources);
  assert.equal(compile(fleet, true).key, timber.key);
  assert.equal(fleet.version, version);
});
