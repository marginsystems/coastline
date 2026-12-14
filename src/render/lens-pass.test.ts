import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LuminosityHighPassShader } from 'three/examples/jsm/shaders/LuminosityHighPassShader.js';
import { BLOOM_FINITE_GUARD, BLOOM_TEXEL_READ, guardedHighPass } from './lens-pass.ts';

const source = LuminosityHighPassShader.fragmentShader;

test('the high pass measures finite linear colour and filters the excess only once', () => {
  const shader = guardedHighPass(source);
  assert.equal(guardedHighPass(shader), shader);
  const guard = shader.indexOf(BLOOM_FINITE_GUARD);
  const intensity = shader.indexOf('float v = luminance(');
  const filter = shader.indexOf('texel.rgb *= clamp((v - luminosityThreshold)');
  assert.ok(guard > shader.indexOf(BLOOM_TEXEL_READ) && intensity > guard);
  assert.ok(filter > intensity && filter < shader.indexOf('gl_FragColor'));
  assert.equal(shader.match(/texture2D\(\s*tDiffuse/g)?.length, 1);
  assert.equal(shader.match(/texture2D\(\s*uAoTex/g)?.length, 1);
  assert.match(shader, /smoothstep\( luminosityThreshold,/);
});

test('fail loudly if the engine changes either high pass input', () => {
  assert.throws(() => guardedHighPass(source.replace(BLOOM_TEXEL_READ, '')), /bloom high pass/);
  assert.throws(() => guardedHighPass(source.replace('luminance(', 'exposure(')), /bloom high pass/);
});
