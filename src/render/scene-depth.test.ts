import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { SceneAoPass } from './scene-depth.ts';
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
