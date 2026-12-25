import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { MASONRY_TILE, townMasonry } from './town-masonry.ts';

type Finish = NonNullable<Parameters<typeof townMasonry>[1]>;

function wallShader(finish: Finish): string {
  const material = townMasonry(2.6, finish);
  const { vertexShader, fragmentShader } = THREE.ShaderLib.standard;
  const shader = { vertexShader, fragmentShader, uniforms: {} as Record<string, THREE.IUniform> };
  material.onBeforeCompile(shader as THREE.WebGLProgramParametersWithUniforms, null as unknown as THREE.WebGLRenderer);
  material.dispose();
  return shader.fragmentShader;
}

test('panel joints are drawn only on cast concrete, never across walls that already have bricks or plaster', () => {
  assert.match(wallShader('cast'), /jointBand/);
  for (const finish of ['facade', 'stucco', 'brick'] as const) assert.doesNotMatch(wallShader(finish), /jointBand|panelShade/);
});

test('brick and concrete walls both keep their water staining', () => {
  assert.match(wallShader('facade'), /runoff/);
  assert.match(wallShader('cast'), /runoff/);
});

test('brick walls even out the blotches that would repeat with every tile, plaster and concrete stay as scanned', () => {
  for (const finish of ['facade', 'brick'] as const) assert.match(wallShader(finish), /brickMean \/ max\(brickPatch[\s\S]*normalScale \* \(1\.0 - smoothstep/);
  for (const finish of ['stucco', 'cast'] as const) assert.doesNotMatch(wallShader(finish), /brickPatch|brickLevel/);
});

test('painted walls are laid in the same bricks as the red brick walls and keep their own paint colour', () => {
  const painted = townMasonry(), red = townMasonry(MASONRY_TILE.brick, 'brick');
  assert.equal(painted.map, red.map);
  assert.equal(painted.normalMap, red.normalMap);
  assert.match(wallShader('facade'), /diffuseColor\.rgb = diffuse \*/);
});
