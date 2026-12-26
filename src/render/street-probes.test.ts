import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { gunzipSync } from 'node:zlib';
import * as THREE from 'three';
import { MALIBU } from '../../sim/world/malibu.ts';
import { TOWN_SUN } from '../../sim/world/town-weather.ts';
import { receiveBuildingSun } from './building-sun.ts';
import { SKY_BRIDGE } from './sky-bridge.ts';
import { createSkyRotation, PANORAMA } from './sky-panorama.ts';
import { decodeStreetProbes } from './street-probe-data.ts';
import { loadStreetProbes, skyMomentDelta, STREET_PROBES, streetProbeBlend, streetProbeTexture, streetProbeUniforms } from './street-probes.ts';

const packed = gunzipSync(readFileSync(`public/${STREET_PROBES.file}`));
const { grid, data } = decodeStreetProbes(packed.buffer.slice(packed.byteOffset, packed.byteOffset + packed.byteLength));

function cell(x: number, z: number, layer: number) {
  const col = Math.round((x - grid.origin[0]) / grid.spacing);
  const row = Math.round((z - grid.origin[1]) / grid.spacing);
  const p = ((layer * grid.depth + row) * grid.width + col) * 4;
  const r = data[p], g = data[p + 1], b = data[p + 2], a = data[p + 3];
  if (r === undefined || g === undefined || b === undefined || a === undefined) throw new Error('Outside the volume');
  return { r, g, b, a };
}

test('the shipped Cycles grid spans Malibu and shares the shadow direction and sky', () => {
  assert.deepEqual(grid.sun, TOWN_SUN);
  assert.equal(grid.skyHash, createHash('sha256').update(readFileSync(`public/${PANORAMA.path}`)).digest('hex'));
  assert.ok(grid.samples >= 48 && grid.bounces >= 4);
  assert.ok(grid.count > 1_000_000 && grid.masked > 0);
  assert.ok(grid.origin[0] < MALIBU.bounds.minX && grid.origin[1] < MALIBU.bounds.minZ);
  assert.ok(grid.origin[0] + (grid.width - 1) * grid.spacing > MALIBU.bounds.maxX);
  assert.ok(grid.origin[1] + (grid.depth - 1) * grid.spacing > MALIBU.bounds.maxZ);
  assert.ok(grid.heights[0] < 0.5 && grid.heights[3] > 8);
  const texture = streetProbeTexture({ grid, data });
  assert.equal(texture.image.depth, 16);
  assert.equal(texture.image.width, grid.width);
  assert.equal(texture.image.height, grid.depth);
  assert.equal(texture.minFilter, THREE.LinearFilter);
  assert.equal(texture.magFilter, THREE.LinearFilter);
  assert.equal(texture.generateMipmaps, false);
  assert.equal(texture.colorSpace, THREE.NoColorSpace);
  assert.equal(texture.flipY, false);
  texture.dispose();
});

test('the crossing picks up warm solar bounce and the shaded street still gets cool skylight', () => {
  for (const level of [0, 4]) {
    const open = cell(-2.7, 212, level + 3);
    const shade = cell(-2.7, 190, level + 3);
    const sky = cell(-2.7, 190, level + 1);
    assert.equal(sky.a, 255);
    assert.ok(sky.b > sky.r && sky.r > 0);
    assert.ok(cell(-2.7, 190, level).g > 128);
    assert.ok(open.r > open.b && open.r > shade.r);
  }
});

test('a late download fades in from the existing estimate and reaches full influence', () => {
  const ready = 34000;
  assert.equal(streetProbeBlend(ready), 0);
  assert.equal(streetProbeBlend(ready, ready), 0);
  assert.equal(streetProbeBlend(ready + STREET_PROBES.arrivalMs / 2, ready), STREET_PROBES.weight / 2);
  assert.equal(streetProbeBlend(ready + STREET_PROBES.arrivalMs * 2, ready), STREET_PROBES.weight);
});

test('failed or truncated downloads leave the existing street lighting active and allow another attempt', async (t) => {
  const warning = t.mock.method(console, 'warn', () => undefined);
  const download = t.mock.method(globalThis, 'fetch', async () => new Response(null, { status: 404 }));
  const first = loadStreetProbes();
  assert.equal(loadStreetProbes(), first);
  await first;
  assert.equal(download.mock.callCount(), 1);
  download.mock.mockImplementation(async () => new Response(new Uint8Array([31, 139, 8])));
  await loadStreetProbes();
  assert.equal(download.mock.callCount(), 2);
  assert.equal(warning.mock.callCount(), 2);
  assert.equal(streetProbeUniforms.uStreetProbes.value, null);
  assert.equal(streetProbeUniforms.uProbeGrid.value.z, 0);
});

test('the open sky tracks the environment rotation while keeping the wall contribution fixed', () => {
  const captured = new THREE.Vector3(...TOWN_SUN).normalize();
  const rotate = createSkyRotation(captured);
  const orientation = new THREE.Euler(), shift = new THREE.Vector3();
  const moment = new THREE.Vector4().fromArray(grid.openSky);
  const original = new THREE.Vector3(moment.x, moment.y, moment.z);
  const wall = new THREE.Vector3(-0.05, 0.02, 0.04);
  const sheltered = original.clone().multiplyScalar(0.4).add(wall);
  for (const sun of [captured, new THREE.Vector3(-1, 0.6, 0.1).normalize(), new THREE.Vector3(0, 1, 0)]) {
    rotate(sun, orientation);
    skyMomentDelta(moment, orientation, 1, shift);
    const turned = original.clone().applyEuler(orientation);
    assert.ok(original.clone().add(shift).distanceTo(turned) < 1e-6);
    assert.ok(sheltered.clone().addScaledVector(shift, 0.4).distanceTo(turned.multiplyScalar(0.4).add(wall)) < 1e-6);
  }
});

test('directional sky rotation fades to zero when daylight hands over to the night environment', () => {
  const moment = new THREE.Vector4().fromArray(grid.openSky);
  const rotation = new THREE.Euler(0.65, -0.3, 0);
  const full = new THREE.Vector3(), shift = new THREE.Vector3();
  const [start, end] = SKY_BRIDGE.dayIn;
  skyMomentDelta(moment, rotation, end, full);
  assert.ok(full.length() > 0);
  skyMomentDelta(moment, rotation, (start + end) / 2, shift);
  assert.ok(shift.distanceTo(full.clone().multiplyScalar(0.5)) < 1e-6);
  skyMomentDelta(moment, rotation, start + 0.00001, shift);
  assert.ok(shift.length() < 1e-6);
  skyMomentDelta(moment, rotation, start, shift);
  assert.equal(shift.length(), 0);
});

test('building receivers use one sampler for both probes in the main and reflected camera', () => {
  const material = new THREE.MeshStandardMaterial();
  const group = new THREE.Group();
  group.add(new THREE.SkinnedMesh(new THREE.BufferGeometry(), material));
  group.add(new THREE.InstancedMesh(new THREE.BoxGeometry(), material, 2));
  receiveBuildingSun(group);
  receiveBuildingSun(group);
  const { vertexShader, fragmentShader } = THREE.ShaderLib.standard;
  const uniforms: Record<string, THREE.IUniform> = {};
  const shader = { vertexShader, fragmentShader, uniforms };
  material.onBeforeCompile(shader as unknown as THREE.WebGLProgramParametersWithUniforms, {} as THREE.WebGLRenderer);
  assert.equal(uniforms.uStreetProbes, streetProbeUniforms.uStreetProbes);
  assert.equal(shader.fragmentShader.match(/sampler2DArray uStreetProbes/g)?.length, 1);
  assert.match(shader.vertexShader, /instanceMatrix \* buildingSunPoint/);
  assert.match(shader.vertexShader, /vBuildingSunWorld = \(modelMatrix \* buildingSunPoint\).xyz/);
  assert.match(shader.fragmentShader, /sampleStreetProbes\(vBuildingSunWorld, inverseTransformDirection\(geometryNormal, viewMatrix\)/);
  assert.ok(shader.fragmentShader.includes('day <= 0.0) return'));
  assert.match(shader.fragmentShader, /skyMoment.xyz \+= skyShare \* uSkyMomentDelta/);
  assert.match(shader.fragmentShader, /mix\(diffuse, liveSky \* visibility \+ bounce/);
  assert.match(shader.fragmentShader, /skyCover = mix\(skyCover, 1.0 - visibility.g, influence\)/);
  assert.match(shader.fragmentShader, /liveStreetSky, reflectedLight.indirectDiffuse, occluded, material.diffuseContribution/);
  assert.equal(shader.fragmentShader.match(/reflectedLight\.indirectSpecular \*=/g)?.length, 1);
  const probe = shader.fragmentShader.indexOf('sampleStreetProbes(vBuildingSunWorld');
  const ao = shader.fragmentShader.indexOf('#include <aomap_fragment>');
  const neon = shader.fragmentShader.indexOf('sampleNeonVolume(neonSampleAt');
  assert.ok(probe > 0 && ao > probe && neon > ao);
});
