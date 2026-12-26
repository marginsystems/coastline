import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { SLAB, slabMaterial, type SlabKind } from './slab-material.ts';

function compiled(kind: SlabKind): { vertexShader: string; fragmentShader: string } {
  const { vertexShader, fragmentShader } = THREE.ShaderLib.standard, shader = { uniforms: {}, vertexShader, fragmentShader };
  slabMaterial(kind).onBeforeCompile(shader as THREE.WebGLProgramParametersWithUniforms, null as unknown as THREE.WebGLRenderer);
  return shader;
}

test('slabs of every size show the pavement at the same real scale', () => {
  const { vertexShader } = compiled('pavement');
  assert.ok(vertexShader.includes('vec3 slabSide = abs(normal), slabPoint = position * slabSize;'));
  assert.ok(vertexShader.includes(`vSlabAt / ${SLAB.kinds.pavement.tile.toFixed(3)}`));
  for (const map of ['vMapUv', 'vNormalMapUv', 'vRoughnessMapUv']) assert.ok(vertexShader.includes(`${map} = slabUv;`));
  assert.ok(vertexShader.includes('#include <project_vertex>'));
});

test('slab edges stay subtle and fade out in the distance', () => {
  const { fragmentShader } = compiled('mulch');
  assert.ok(Object.values(SLAB.kinds).every(({ edge }) => edge.shade < 0.25));
  assert.ok(fragmentShader.includes('/ slabReach;'));
  assert.ok(fragmentShader.includes('groundSoaked'));
});

test('paving and mulch never share a compiled program', () => {
  assert.notEqual(slabMaterial('pavement').customProgramCacheKey(), slabMaterial('mulch').customProgramCacheKey());
});
