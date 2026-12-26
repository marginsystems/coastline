import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { RESIDENCE_FINISH, RESIDENCE_RIDGES, residenceMaterial, RIDGE_GLSL, setResidenceNight } from './residence-material.ts';

function compile(material: THREE.MeshStandardMaterial) {
  const { vertexShader, fragmentShader, uniforms } = THREE.ShaderLib.standard;
  const shader = { name: 'residence', vertexShader, fragmentShader, uniforms: THREE.UniformsUtils.clone(uniforms), defines: {} };
  Reflect.apply(material.onBeforeCompile, material, [shader, null]);
  return shader;
}

test('every house material shares one program but keeps its own palette', () => {
  const one = residenceMaterial({ roofs: [0xff0000], accents: [0x00ff00, 0x0000ff] }), two = residenceMaterial({ roofs: [0x123456], accents: [0xffffff] });
  assert.equal(one.customProgramCacheKey(), two.customProgramCacheKey());
  const first = compile(one), second = compile(two);
  assert.equal(first.fragmentShader, second.fragmentShader);
  assert.equal(first.uniforms.uRoofs?.value.length, RESIDENCE_FINISH.palette);
  assert.notDeepEqual(first.uniforms.uRoofs?.value, second.uniforms.uRoofs?.value);
});

test('all hooks land in the standard shader', () => {
  const { vertexShader, fragmentShader } = compile(residenceMaterial({ roofs: [0xffffff], accents: [0xffffff] }));
  for (const part of ['attribute vec4 aSkin', 'vColor = vec4(color * skinCoat']) assert.ok(vertexShader.includes(part), part);
  for (const part of ['skinRoom = homeWindow', 'material.specularColorBlended = mix(', 'reflectedLight.indirectSpecular /=', 'skinLook = skinPattern', 'skinBump(-vViewPosition', 'roughnessFactor = mix(clamp']) assert.ok(fragmentShader.includes(part), part);
});

test('windows light up together when night falls', () => {
  const shader = compile(residenceMaterial({ roofs: [0xffffff], accents: [0xffffff] }));
  setResidenceNight(1);
  assert.equal(shader.uniforms.uResidenceNight?.value, 1);
  setResidenceNight(0);
  assert.equal(shader.uniforms.uResidenceNight?.value, 0);
});

interface RidgeShader {
  skinRidge(away: number, reach: number, edge: number, spread: number): number;
  skinAway(at: number, every: number): number;
}

test('ridges on metal roofs and board walls widen to whole pixels before they get too thin to draw', () => {
  const { fragmentShader } = compile(residenceMaterial({ roofs: [0xffffff], accents: [0xffffff] }));
  assert.ok(fragmentShader.includes(RIDGE_GLSL) && fragmentShader.includes('skinPattern(vSkinPoint, skinFoot, skinStep.x)'));
  assert.equal(fragmentShader.split('skinRidge(away').length - 1, 3);
  const smoothstep = (low: number, high: number, value: number): number => {
    const t = Math.min(1, Math.max(0, (value - low) / (high - low)));
    return t * t * (3 - 2 * t);
  };
  const script = RIDGE_GLSL.replace(/float (\w+)\(([^)]*)\) \{/g, (_, name: string, inputs: string) => `function ${name}(${inputs.replaceAll('float ', '')}) {`).replaceAll('float ', 'const ');
  const shader: RidgeShader = new Function('min', 'max', 'abs', 'fract', 'smoothstep', `${script}\nreturn { skinRidge, skinAway };`)(
    Math.min, Math.max, Math.abs, (value: number) => value - Math.floor(value), smoothstep,
  );
  for (const { every, half, edge, pixels } of [RESIDENCE_RIDGES.batten, RESIDENCE_RIDGES.seam]) {
    const ridge = (at: number, foot: number): number => shader.skinRidge(shader.skinAway(at, every), half, edge, pixels * foot);
    assert.ok(ridge(every / 2, 0.001) > 0.99 && ridge(0, 0.001) === 0 && Math.abs(ridge(every * 1.5, 0.001) - ridge(every / 2, 0.001)) < 1e-9);
    for (const foot of [0.001, 0.01, 0.03, 0.06]) for (let at = 0; at < every; at += foot / 4) {
      assert.ok(Math.abs(ridge(at, foot) - ridge(at + foot, foot)) <= 0.8, `jump at ${at} with pixels of ${foot}`);
    }
  }
});
