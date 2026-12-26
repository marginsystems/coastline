import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { PlanarReflection } from '../render/reflection.ts';
import { createRoadSurface, ROAD, roadPaint, TAR_SNAKES } from './road-material.ts';

test('sealed seams run in the lanes and never wander onto the centre line', () => {
  const { seamSpacing, drift, bend, jag, halfWidth, widthSpread } = TAR_SNAKES, centrePaint = 0.4;
  assert.ok(seamSpacing / 2 - (drift + bend + jag) / 2 - halfWidth * widthSpread[1] > centrePaint);
});

test('flat puddles admit single texels while damp asphalt diffuses reflected lights', () => {
  assert.equal(2 ** ROAD.puddleMip[0], 1);
  assert.ok(ROAD.puddleMip[1] > ROAD.puddleMip[0]);
  assert.ok(2 ** ROAD.asphaltMip >= 16);
  assert.ok(ROAD.reflectionDistortion[1] < ROAD.reflectionDistortion[0]);
});

test('both road shaders filter the rippled projection along two axes and share the rain slope with highlights', () => {
  const mirror = new PlanarReflection();
  for (const malibu of [false, true]) {
    const road = createRoadSurface(mirror, 3.5, 7, 1, malibu);
    const { vertexShader, fragmentShader } = THREE.ShaderLib.standard;
    const uniforms: Record<string, THREE.IUniform> = {};
    const shader = { vertexShader, fragmentShader, uniforms };
    road.material.onBeforeCompile(shader as unknown as THREE.WebGLProgramParametersWithUniforms, {} as THREE.WebGLRenderer);
    const source = shader.fragmentShader;
    assert.equal(uniforms['tReflection']?.value, mirror.target.texture);
    assert.match(source, /textureGrad\(tReflection, uv,/);
    assert.match(source, /sampleRoadReflection\(roadUv, surfaceMip, scatter\)/);
    assert.equal(source.match(/puddleRipples\(vRoadWorld\.xz/g)?.length, 1);
    assert.match(source, /dropTilt = dropWave/);
    assert.match(source, /roadRipple = .*waterProjection\(roadView, dropTilt\)/);
    assert.match(source, /uReflectionMatrix \* vec4\(waterRay, 0\.0\)/);
    assert.equal(uniforms['uReflectionMatrix']?.value, mirror.textureMatrix);
    assert.equal(uniforms['tRoadWaves']?.value, malibu ? road.waves.texture : undefined);
    assert.equal(source.includes('contactWater(vRoadWorld.xz, roadFootprint)'), malibu);
    assert.equal(source.includes('+ displaced.xy'), malibu);
    road.updateRain(1, 20);
    assert.equal(uniforms['uRainRate']?.value, 1);
    road.updateRain(0, 1);
    assert.equal(uniforms['uRainRate']?.value, 0);
    if (malibu) assert.ok(road.retained.value > 0 && mirror.needsCapture);
    road.material.dispose();
  }
  mirror.target.dispose();
});

test('wet street paint lets the reflected road show through while puddles drain', () => {
  for (const scuffed of [false, true]) {
    const water = { retained: { value: 1 }, cover: new THREE.Vector4(1, 2, 0, 1), coverWidth: 8 };
    const paint = roadPaint(0xffffff, 0.86, scuffed, water);
    const uniforms: Record<string, THREE.IUniform> = {};
    const shader = { ...THREE.ShaderLib.physical, uniforms };
    paint.onBeforeCompile(shader as unknown as THREE.WebGLProgramParametersWithUniforms, {} as THREE.WebGLRenderer);
    assert.equal(uniforms['uPaintWater'], water.retained);
    assert.equal(uniforms['uRoadCover']?.value, water.cover);
    assert.equal(uniforms['uCoverWidth']?.value, 8);
    assert.match(shader.fragmentShader, /rainExposure\(vPaintWorld, paintFootprint\)/);
    assert.match(shader.fragmentShader, /uniform float uPaintWater;/);
    assert.match(shader.fragmentShader, /diffuseColor.a \*= mix\(1.0, .*paintWater\)/);
    assert.match(shader.fragmentShader, /roughnessFactor = mix\(roughnessFactor, .*paintWater\)/);
    paint.dispose();
  }
});
