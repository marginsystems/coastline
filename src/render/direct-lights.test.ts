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
  assert.match(fast, /i < activePointLights \+ activeSpotLights;/);
  assert.match(fast, /getPointLightInfo\( pointLights\[i\], geometryPosition, directLight \);/);
  assert.doesNotMatch(fast, /pointShadowMap/);
  assert.match(point.slice(alternate), /getPointShadow\( pointShadowMap\[ i \]/);
  for (const path of [fast, point.slice(alternate)]) {
    assert.match(path, /if \( directLight.visible \) RE_Direct\(/);
  }
});

test('headlamps share one shading call with point lights and retain their original slot order', () => {
  const chunk = skipUnlitDirectLights(THREE.ShaderChunk.lights_fragment_begin);
  const start = chunk.indexOf('#if NUM_POINT_LIGHT_SHADOWS == 0');
  const fast = chunk.slice(start, chunk.indexOf('#else', start));
  assert.match(fast, /int activeSpotLights = 0;\s*#if NUM_SPOT_LIGHTS > 0 && NUM_SPOT_LIGHT_SHADOWS == 0 && NUM_SPOT_LIGHT_MAPS == 0\s*#define COASTLINE_SHARED_SPOTS/);
  assert.match(fast, /spotLights\[ i \]\.color != vec3\(0\.0\)\) activeSpotLights = UNROLLED_LOOP_INDEX \+ 1;/);
  assert.match(fast, /#ifdef COASTLINE_SHARED_SPOTS\s*if \(i >= activePointLights\) \{\s*getSpotLightInfo\( spotLights\[i - activePointLights\], geometryPosition, directLight \);/);
  assert.match(fast, /else\s*#endif\s*\{\s*getPointLightInfo\( pointLights\[i\], geometryPosition, directLight \);/);
  assert.equal(fast.match(/RE_Direct\(/g)?.length, 1);
});

test('spotlight maps and shadow samplers keep their statically indexed lighting pass', () => {
  const chunk = skipUnlitDirectLights(THREE.ShaderChunk.lights_fragment_begin);
  const start = chunk.indexOf('#if ( NUM_SPOT_LIGHTS > 0 ) && defined( RE_Direct ) && !defined( COASTLINE_SHARED_SPOTS )');
  const end = chunk.indexOf('#if ( NUM_SUN_LIGHTS > 0 ) && defined( RE_Direct )', start);
  assert.ok(start >= 0 && end > start);
  const spots = chunk.slice(start, end);
  assert.match(spots, /spotLightMap\[ SPOT_LIGHT_MAP_INDEX \]/);
  assert.match(spots, /getShadow\( spotShadowMap\[ i \]/);
  assert.match(spots, /if \( directLight.visible \) RE_Direct\(/);
  assert.doesNotMatch(spots, /activeSpotLights/);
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
