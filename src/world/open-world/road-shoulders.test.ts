import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { MALIBU } from '../../../sim/world/malibu.ts';
import { onAnyRoad, ROADS } from '../../../sim/world/roads.ts';
import { buildWorld } from '../../../sim/world/world.ts';
import { MEADOW_GLSL } from './meadow-ground.ts';
import { facesUp, ROAD_SHOULDERS, shoulderGeometry, shoulderMaterial, shoulderStrips } from './road-shoulders.ts';

const world = buildWorld(MALIBU);

test('gravel thins out into the ground of the plain before the strip ends', () => {
  const material = shoulderMaterial(world), { vertexShader, fragmentShader } = THREE.ShaderLib.standard, uniforms: Record<string, THREE.IUniform> = {}, shader = { uniforms, vertexShader, fragmentShader };
  material.onBeforeCompile(shader as unknown as THREE.WebGLProgramParametersWithUniforms, {} as THREE.WebGLRenderer);
  assert.ok(shader.fragmentShader.includes(MEADOW_GLSL));
  assert.ok(shader.fragmentShader.includes('mix(meadowGround(uMeadowArt, sodAt, sodDx, sodDy, uMeadowTint), diffuseColor.rgb, gravelShare)'));
  assert.ok(shader.fragmentShader.includes('mapN.xy *= normalScale * gravelShare;'));
  assert.ok('uMeadowArt' in uniforms && 'uOpenLand' in uniforms);
  assert.ok(ROAD_SHOULDERS.rim[1] < 1);
  material.dispose();
});

test('shoulders lie beside the road, face up and leave no broken vertex', () => {
  const strips = shoulderStrips(world);
  assert.ok(strips.length > 4);
  for (const strip of strips) for (const { ox, oz } of strip) assert.equal(onAnyRoad(world.index, ox, oz, -ROADS.kerbWidth), null);
  const geometry = shoulderGeometry(strips), index = geometry.getIndex(), position = geometry.getAttribute('position');
  assert.ok(index);
  for (const value of position.array) assert.ok(Number.isFinite(value));
  assert.ok(facesUp({ ix: 0, iz: 0, ox: 0, oz: 1 }, { ix: 1, iz: 0, ox: 1, oz: 1 }));
  const fade = geometry.getAttribute('aShoulderFade');
  let at = 0;
  for (const strip of strips) {
    const ring = strip[0] === strip[strip.length - 1];
    assert.equal(fade.getX(at), ring ? 0 : 1);
    assert.equal(fade.getX(at + strip.length * 2 - 2), ring ? 0 : 1);
    at += strip.length * 2;
  }
  geometry.dispose();
});
