import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { townMasonry } from './town-masonry.ts';

type Finish = NonNullable<Parameters<typeof townMasonry>[1]>;

function wallShader(finish: Finish): string {
  const material = townMasonry(2.6, finish);
  const { vertexShader, fragmentShader } = THREE.ShaderLib.standard;
  const shader = { vertexShader, fragmentShader, uniforms: {} as Record<string, THREE.IUniform> };
  material.onBeforeCompile(shader as THREE.WebGLProgramParametersWithUniforms, null as unknown as THREE.WebGLRenderer);
  material.dispose();
  return shader.fragmentShader;
}

test('panel joints are drawn only on cast concrete, never across walls that already have tiles, bricks or plaster', () => {
  assert.match(wallShader('cast'), /jointBand/);
  for (const finish of ['facade', 'stucco', 'brick'] as const) assert.doesNotMatch(wallShader(finish), /jointBand|panelShade/);
});

test('tiled and concrete walls both keep their water staining', () => {
  assert.match(wallShader('facade'), /runoff/);
  assert.match(wallShader('cast'), /runoff/);
});
