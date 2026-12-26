import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { leafLitFragment } from './leaf-light.ts';

test('leaf sheets lose their mirror shine and lean their light toward the sky', () => {
  const source = THREE.ShaderLib.standard.fragmentShader, lit = leafLitFragment(source);
  assert.equal(lit.split('.directSpecular *=').length, 2);
  assert.equal(lit.split('.indirectSpecular *=').length, 2);
  assert.ok(lit.indexOf('.directSpecular *=') > lit.indexOf('#include <lights_fragment_end>'));
  assert.ok(lit.indexOf('viewMatrix[1].xyz') > lit.indexOf('#include <normal_fragment_begin>'));
  assert.ok(lit.includes('leafCutoff'));
});
