import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { cartonStock } from './market-stock.ts';

test('a package glows with its own print', () => {
  const sheet = { getContext: () => null };
  Object.assign(globalThis, { document: { createElement: () => sheet } });
  const stock = cartonStock(0.3);
  assert.equal(stock.emissiveMap, stock.map);
  assert.equal(stock.emissiveIntensity, 0.3);
  const shader = { vertexShader: THREE.ShaderLib.standard.vertexShader };
  Reflect.apply(stock.onBeforeCompile, stock, [shader]);
  const picks = shader.vertexShader.lastIndexOf('vMapUv.y ='), glows = shader.vertexShader.indexOf('vEmissiveMapUv = vMapUv;');
  assert.ok(picks > 0, 'each package picks its own print');
  assert.ok(glows > picks, 'the glow follows the print that was picked');
});
