import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { AO_REACH, reachedOcclusion, SceneAoPass } from './scene-depth.ts';
import { MultisampledScenePass } from './stage.ts';

test('the resolved camera depth stays shared across sample changes and odd viewports', () => {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera();
  const view = new MultisampledScenePass(scene, camera, 4);
  const ao = new SceneAoPass(scene, camera, view.depth, 0.5);
  for (const samples of [4, 0, 2, 4]) {
    view.setSamples(samples);
    view.setSize(805 + samples, 545);
    ao.setSize(view.target.width, view.target.height);
    assert.equal(view.target.resolveDepthBuffer, true);
    assert.equal(view.target.depthTexture, ao.depthTexture);
    assert.equal(view.target.samples, samples);
    assert.equal(ao.normalTexture.width, Math.round(view.target.width / 2));
    assert.equal(ao.normalTexture.height, 273);
    for (const material of [ao.gtaoMaterial, ao.pdMaterial]) {
      assert.equal(material.uniforms.tDepth?.value, view.depth);
      assert.equal(material.uniforms.tNormal?.value, ao.normalTexture);
    }
  }
  ao.dispose();
  view.dispose();
});

test('contact shadows stop where the depth buffer gets too coarse to hold them', () => {
  const ao = new SceneAoPass(new THREE.Scene(), new THREE.PerspectiveCamera(), new THREE.DepthTexture(4, 4), 0.5);
  const shader = ao.gtaoMaterial.fragmentShader;
  assert.match(shader, new RegExp(`-viewPos\\.z >= ${AO_REACH.end.toFixed(1)}`));
  assert.match(shader, new RegExp(`smoothstep\\(${AO_REACH.fade.toFixed(1)}, ${AO_REACH.end.toFixed(1)}`));
  assert.throws(() => reachedOcclusion('void main() {}'));
  ao.dispose();
});
