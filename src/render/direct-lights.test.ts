import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { skipUnlitDirectLights } from './direct-lights.ts';

test('the point light loop shades through the last active slot and preserves shadow samplers', () => {
  const source = THREE.ShaderChunk.lights_fragment_begin;
  const chunk = skipUnlitDirectLights(source);
  assert.equal(skipUnlitDirectLights(chunk), chunk);
  const point = chunk.slice(chunk.indexOf('PointLight pointLight;'), chunk.indexOf('SpotLight spotLight;'));
  const guard = point.indexOf('#if NUM_POINT_LIGHT_SHADOWS == 0');
  const alternate = point.indexOf('#else', guard);
  assert.ok(guard >= 0 && alternate > guard);
  const fast = point.slice(guard, alternate);
  assert.match(fast, /activePointLights = 0;/);
  assert.match(fast, /pointLights\[ i \]\.color != vec3\(0\.0\)\) activePointLights = UNROLLED_LOOP_INDEX \+ 1;/);
  assert.match(fast, /i < activePointLights;/);
  assert.match(fast, /getPointLightInfo\( pointLights\[i\], geometryPosition, directLight \);/);
  assert.doesNotMatch(fast, /pointShadowMap/);
  assert.match(point.slice(alternate), /getPointShadow\( pointShadowMap\[ i \]/);
  for (const path of [fast, point.slice(alternate)]) {
    assert.match(path, /if \( directLight.visible \) RE_Direct\(/);
  }
});

test('a missing point light loop keeps direct lighting and skips inactive lamps', () => {
  const source = THREE.ShaderChunk.lights_fragment_begin;
  const spots = source.slice(source.indexOf('#if ( NUM_SPOT_LIGHTS > 0 ) && defined( RE_Direct )'));
  assert.ok(spots.length > 1);
  const chunk = skipUnlitDirectLights(spots);
  assert.match(chunk, /getSpotLightInfo/);
  assert.match(chunk, /if \( directLight.visible \) RE_Direct\(/);
  assert.doesNotMatch(chunk, /activePointLights/);
});
