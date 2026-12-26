import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { ROOF_DECK, roofDeckMaterial } from './roof-deck.ts';

const compiled = (): { vertexShader: string; fragmentShader: string } => {
  const { vertexShader, fragmentShader } = THREE.ShaderLib.standard;
  const shader = { vertexShader, fragmentShader, uniforms: {} };
  roofDeckMaterial().onBeforeCompile(shader as unknown as THREE.WebGLProgramParametersWithUniforms, {} as THREE.WebGLRenderer);
  return shader;
};

test('a roof deck is matte and dull, never polished metal', () => {
  const material = roofDeckMaterial();
  assert.equal(material.metalness, 0);
  assert.ok(material.roughness > 0.85);
  for (const tone of [ROOF_DECK.gravel, ROOF_DECK.felt, ROOF_DECK.membrane]) assert.ok(tone.every((value) => value > 0.1 && value < 0.4));
});

test('the deck pattern is measured in metres on the top face only and keeps the terrain bend', () => {
  const { vertexShader, fragmentShader } = compiled();
  assert.ok(vertexShader.includes('(position.xz + 0.5) * deckSize'));
  assert.ok(vertexShader.includes('#include <project_vertex>'));
  assert.ok(fragmentShader.includes('if (deckTop > 0.5) diffuseColor.rgb = roofDeck('));
});
