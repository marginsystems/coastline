import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ShaderChunk } from 'three';
import { shareCubeProjection } from './cube-lookup.ts';

test('environment samples project once for both filtered levels and retain the PMREM entry point', () => {
  const original = ShaderChunk.cube_uv_reflection_fragment;
  const chunk = shareCubeProjection(original);
  assert.equal(shareCubeProjection(chunk), chunk);
  assert.match(chunk, /vec3 bilinearCubeUV\( sampler2D envMap, vec3 direction, float mipInt \)\s*\{\s*return coastCubeTile\( envMap, coastCubeFace\(direction\), mipInt \);/);
  const filtered = chunk.slice(chunk.indexOf('vec4 textureCubeUV'));
  assert.equal(filtered.match(/coastCubeFace\(sampleDir\)/g)?.length, 1);
  assert.match(filtered, /color0 = coastCubeTile\( envMap, projected, mipInt \)/);
  assert.match(filtered, /color1 = coastCubeTile\( envMap, projected, mipInt \+ 1.0 \)/);
  assert.match(filtered, /mix\( color0, color1, mipF \)/);
  assert.match(chunk, /projected.xy \* \( faceSize - 2.0 \) \+ 1.0/);
  assert.match(chunk, /uv \+= projected.zw \* faceSize/);
  assert.match(chunk, /texture2DGradEXT\( envMap, uv, vec2\( 0.0 \), vec2\( 0.0 \) \)/);
});

test('an unknown cube lookup layout leaves the whole shader intact', () => {
  const original = ShaderChunk.cube_uv_reflection_fragment;
  for (const term of ['getUV( direction, face )', 'face > 2.0', 'uv.x += filterInt', 'sampleDir, mipInt + 1.0']) {
    const changed = original.replace(term, 'newForm');
    assert.equal(shareCubeProjection(changed), changed);
  }
});
