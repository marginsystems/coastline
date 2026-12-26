import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { MALIBU } from '../../sim/world/malibu.ts';
import { shoreAt } from '../../sim/world/world.ts';
import { OCEAN, oceanSurface, swellAt, swellMesh } from './ocean.ts';

test('the moving surf uses the sand vertices, with consistent winding to the horizon', () => {
  const coast = [];
  for (let x = MALIBU.bounds.minX - 600; x <= MALIBU.bounds.maxX + 600; x += 6) {
    coast.push({ x, z: shoreAt(MALIBU, x) });
  }
  const centre = 5000;
  const mesh = swellMesh(9000, centre, coast);
  const p = mesh.getAttribute('position'), depth = mesh.getAttribute('aShoreDistance');
  const index = mesh.getIndex();
  assert.ok(index && index.array instanceof Uint16Array);
  const rows = p.count / (coast.length + 2);
  assert.ok(Number.isInteger(rows));
  assert.equal(index.count, 6 * (coast.length + 1) * (rows - 1));
  for (const [column, { x, z }] of coast.entries()) {
    const first = (column + 1) * rows;
    assert.equal(depth.getX(first + 1), 0);
    for (let j = first; j < first + rows; j++) {
      assert.equal(p.getX(j), x);
      assert.ok(Math.abs(p.getZ(j) + centre - z - depth.getX(j)) < 0.001);
      if (j > first) assert.ok(p.getZ(j) > p.getZ(j - 1));
    }
    assert.equal(p.getZ(first + rows - 1), 4500);
  }
  for (let i = 0; i < index.count; i += 3) {
    const a = index.getX(i), b = index.getX(i + 1), c = index.getX(i + 2);
    const up = (p.getZ(b) - p.getZ(a)) * (p.getX(c) - p.getX(a)) - (p.getX(b) - p.getX(a)) * (p.getZ(c) - p.getZ(a));
    assert.ok(up > 0);
  }
  assert.ok(OCEAN.waveHeight * OCEAN.swellSet.maximum * 1.11 + OCEAN.windHeight < OCEAN.padding);
  mesh.dispose();
});

test('swell sets arrive at different strengths and settle into the shoreline and horizon', () => {
  let peak = 0, trough = 0;
  for (let i = 0; i < 600; i++) {
    const t = i / 15;
    const lift = swellAt(145, 604, 42, t);
    peak = Math.max(peak, lift);
    trough = Math.min(trough, lift);
    assert.equal(Math.abs(swellAt(145, 562, 0, t)), 0);
    assert.equal(Math.abs(swellAt(145, 862, 300, t)), 0);
    assert.ok(swellAt(145, 567, 5, t) >= -0.06);
  }
  assert.ok(peak > OCEAN.waveHeight && peak < OCEAN.padding);
  assert.ok(trough < -0.12 && trough > -OCEAN.padding);
});

test('ripples change what the sea reflects, never how brightly its body is lit', () => {
  const surface = oceanSurface(900, 0, 300, [{ x: -60, z: 0 }, { x: 60, z: 0 }]), material = surface.material;
  assert.ok(material instanceof THREE.MeshPhysicalMaterial);
  const { vertexShader, fragmentShader } = THREE.ShaderLib.physical, uniforms: Record<string, THREE.IUniform> = {}, shader = { uniforms, vertexShader, fragmentShader };
  material.onBeforeCompile(shader as unknown as THREE.WebGLProgramParametersWithUniforms, {} as THREE.WebGLRenderer);
  const water = shader.fragmentShader;
  assert.ok(water.includes('reflectedLight.directDiffuse += saturate(dot(seaLevelUp, directLight.direction))'));
  assert.ok(!water.includes('reflectedLight.directDiffuse += irradiance'));
  assert.ok(water.indexOf('vec3 seaLevelUp;') < water.indexOf('dot(seaLevelUp'));
  assert.ok(water.includes('dot(seaSlope, oceanViewDir.xz)'));
  surface.geometry.dispose();
});
