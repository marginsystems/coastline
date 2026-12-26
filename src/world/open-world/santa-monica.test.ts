import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { gunzipSync } from 'node:zlib';
import * as THREE from 'three';
import { RELIEF_UNIFORM } from '../../render/relief.ts';
import { buildDistantRanges, RANGE_REACH } from './distant-ranges.ts';
import { MOUNTAIN } from './mountain-material.ts';
import { decodeMountainSurface } from './santa-monica-data.ts';
import { loadSantaMonica, SANTA_MONICA } from './santa-monica.ts';

function survey() {
  const data = gunzipSync(readFileSync('public/' + SANTA_MONICA.file));
  return decodeMountainSurface(Uint8Array.from(data).buffer);
}

test('a telephoto or reflected view still draws every visible survey vertex', () => {
  const surface = survey();
  const dome = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.ShaderMaterial());
  const ranges = buildDistantRanges(dome, surface);
  const mesh = ranges.group.children[0];
  assert.ok(mesh instanceof THREE.Mesh);
  const { indices, positions } = surface;
  for (const [x, y, z, yaw, fov, budget] of [
    [0, 2, 0, 0, 60, 0.50],
    [0, 3, 0, 0, 18, 0.22],
    [0, 0, 0, Math.PI, 40, 0],
    [60, -3, -652, 0.2, 60, 0.55],
    [-1050, 15, 516, -1.22, 65, 0.68],
    [1080, -5, -216, 1.41, 55, 0.68],
  ] as const) {
    const camera = new THREE.PerspectiveCamera(fov, 16 / 9, 0.3, 1600);
    camera.position.set(x, y, z);
    camera.rotation.y = yaw;
    camera.updateMatrixWorld();
    Reflect.apply(mesh.onBeforeRender, mesh, [null, null, camera]);
    const { start, count } = mesh.geometry.drawRange;
    assert.ok(count <= indices.length * budget, `drew ${count / indices.length} of survey at ${yaw} rad`);
    const drawn = new Uint8Array(positions.length / 3);
    for (let i = start; i < start + count; i++) drawn[indices[i] ?? 0] = 1;
    const point = new THREE.Vector3();
    for (let vertex = 0; vertex < drawn.length; vertex++) {
      if (drawn[vertex]) continue;
      point.fromArray(positions, vertex * 3).applyMatrix4(camera.matrixWorldInverse);
      if (point.z >= 0) continue;
      point.applyMatrix4(camera.projectionMatrix);
      if (Math.abs(point.x) < 1 && Math.abs(point.y) < 1) assert.fail(`Omitted vertex ${vertex} at ${yaw} rad`);
    }
    Reflect.apply(mesh.onAfterRender, mesh, []);
    assert.deepEqual(mesh.geometry.drawRange, { start: 0, count: Infinity });
  }
  ranges.dispose();
});

test('the photographic sky and mountains share the live solar, weather and camera uniforms', () => {
  const surface = survey();
  const uniforms = {
    uTime: { value: 0 },
    uSun: { value: new THREE.Vector3(0, 1, 0) },
    uSunset: { value: 0 },
    uDay: { value: 1 },
    uClouds: { value: 0 },
    uDaySky: { value: new THREE.Texture() },
    uSkyProjection: { value: new THREE.Vector3() },
  };
  const dome = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.ShaderMaterial({ uniforms }));
  const ranges = buildDistantRanges(dome, surface);
  const mesh = ranges.group.children[0];
  assert.ok(mesh instanceof THREE.Mesh && mesh.material instanceof THREE.ShaderMaterial);
  assert.equal(ranges.update, undefined);
  assert.equal(mesh.frustumCulled, false);
  assert.equal(mesh.material.lights, true);
  assert.equal(mesh.material.fog, true);
  assert.equal(mesh.geometry.index?.array, surface.indices);
  assert.equal(mesh.geometry.getAttribute('position').array, surface.positions);
  assert.equal(mesh.geometry.getAttribute('uv').array, surface.uv);
  const material = mesh.material;
  for (const [key, uniform] of Object.entries(uniforms)) assert.equal(material.uniforms[key], uniform);
  assert.equal(material.uniforms.uRelief, RELIEF_UNIFORM);
  assert.ok(MOUNTAIN.drawDepth[0] > 1500 && MOUNTAIN.drawDepth[1] < RANGE_REACH.far);
  assert.equal(material.depthFunc, THREE.LessDepth);
  const disposed: string[] = [];
  const { width, height } = surface.grid;
  for (const [key, w, h, format] of [
    ['uRangeSky', width, height, THREE.RedFormat],
    ['uRangeSun', width, height, THREE.RGBAFormat],
    ['uRangeNormals', width * 2 + 1, height * 2 + 1, THREE.RGFormat],
  ] as const) {
    const map: unknown = material.uniforms[key]?.value;
    assert.ok(map instanceof THREE.DataTexture);
    assert.deepEqual([map.image.width, map.image.height, map.format], [w, h, format]);
    assert.equal(map.colorSpace, THREE.NoColorSpace);
    assert.equal(map.minFilter, THREE.LinearMipmapLinearFilter);
    assert.equal(map.anisotropy, 16);
    assert.ok(map.generateMipmaps && !map.flipY);
    map.addEventListener('dispose', () => disposed.push(key));
  }
  for (const key of ['uDaySky', 'uDryBrush', 'uBedrock', 'uBrushNormal', 'uStoneNormal']) {
    const texture: unknown = material.uniforms[key]?.value;
    assert.ok(texture instanceof THREE.Texture);
    const colour = key === 'uDryBrush' || key === 'uBedrock';
    assert.equal(texture.colorSpace, colour ? THREE.SRGBColorSpace : THREE.NoColorSpace);
    texture.addEventListener('dispose', () => disposed.push(key));
  }
  ranges.dispose();
  assert.deepEqual(disposed.sort(), ['uRangeNormals', 'uRangeSky', 'uRangeSun']);
});

test('a missing worker keeps the fallback ridges attached to the camera', async () => {
  const surface = await loadSantaMonica();
  assert.equal(surface, null);
  const range = buildDistantRanges(undefined, surface);
  range.update?.(134, -61);
  assert.deepEqual(range.group.position.toArray(), [134, 0, -61]);
  range.dispose();
});

test('concurrent terrain downloads share a request and a failed load can retry', async t => {
  const prior = Object.getOwnPropertyDescriptor(globalThis, 'Worker');
  Object.defineProperty(globalThis, 'Worker', { value: class {}, configurable: true });
  t.after(() => {
    if (prior) Object.defineProperty(globalThis, 'Worker', prior);
    else Reflect.deleteProperty(globalThis, 'Worker');
  });
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let stalls = false;
  const request = t.mock.method(globalThis, 'fetch', async () => {
    if (stalls) return new Promise<Response>(() => undefined);
    return new Response(null, { status: 404 });
  });
  const warning = t.mock.method(console, 'warn', () => undefined);
  const load = loadSantaMonica();
  assert.equal(loadSantaMonica(), load);
  assert.equal(await load, null);
  assert.equal(request.mock.callCount(), 1);
  assert.equal(await loadSantaMonica(), null);
  assert.equal(request.mock.callCount(), 2);
  assert.equal(warning.mock.callCount(), 2);
  stalls = true;
  const unresponsive = loadSantaMonica();
  t.mock.timers.tick(SANTA_MONICA.timeoutMs);
  assert.equal(await unresponsive, null);
  assert.equal(warning.mock.callCount(), 3);
  assert.equal(request.mock.callCount(), 3);
});
