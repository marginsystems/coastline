import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { moundSurfaceHeight } from '../../../sim/world/mound-height.ts';
import { onAnyRoad } from '../../../sim/world/roads.ts';
import { MALIBU } from '../../../sim/world/malibu.ts';
import { buildWorld } from '../../../sim/world/world.ts';
import { HILL_BRUSH, brushCover, brushCovered, brushMaterial, buildHillBrush, drawnShare, planHillBrush, shrubShape } from './hill-brush.ts';
import { moundGeometry } from './lush-grass.ts';

const world = buildWorld(MALIBU);
const planned = world.mounds.map((mound) => ({ mound, shrubs: planHillBrush(world, mound, world.mounds, true) }));
const shrubs = planned.flatMap((hill) => hill.shrubs);

test('every tall hill carries scrub and the plan never changes', () => {
  for (const { mound, shrubs: own } of planned) {
    if (mound.height < HILL_BRUSH.minHillHeight) assert.equal(own.length, 0);
    else if (mound.height > 25) assert.ok(own.length > 60, `${mound.x},${mound.z} has ${own.length}`);
  }
  assert.ok(shrubs.length > 9000 && shrubs.length < 24000, `${shrubs.length} shrubs`);
  const [first] = planned;
  assert.ok(first);
  assert.deepEqual(planHillBrush(world, first.mound, world.mounds, true), first.shrubs);
});

test('scrub keeps off roads, blocks and yards and sits in the slope', () => {
  for (const { mound, shrubs: own } of planned) for (const { x, y, z, radius } of own) {
    assert.ok(!onAnyRoad(world.index, x, z, HILL_BRUSH.roadMargin));
    assert.ok(!world.blocks.some((block) => x > block.minX && x < block.maxX && z > block.minZ && z < block.maxZ));
    assert.ok(!world.houseLots.some(({ yard }) => x > yard.minX && x < yard.maxX && z > yard.minZ && z < yard.maxZ));
    assert.ok(Math.abs(moundSurfaceHeight(mound, x, z) - radius * HILL_BRUSH.sink - y) < 1e-9);
  }
});

test('brush stays low enough to see over from the chase camera', () => {
  const points = shrubShape().getAttribute('position'), crown = Math.max(...Array.from({ length: points.count }, (_, i) => points.getY(i)));
  const tops = shrubs.map((shrub) => shrub.height * crown - shrub.radius * HILL_BRUSH.sink).sort((a, b) => a - b);
  assert.ok((tops[Math.floor(tops.length * 0.9)] ?? Infinity) < 2.2);
  assert.ok((tops.at(-1) ?? Infinity) < 3);
});

test('the ground under a stand is marked where the shrubs grow', () => {
  const { mound, shrubs: own } = planned.reduce((best, hill) => hill.shrubs.length > best.shrubs.length ? hill : best);
  const dome = moundGeometry(mound);
  brushCovered(dome);
  const cover = dome.getAttribute('brushCover');
  assert.equal(cover.count, dome.getAttribute('position').count);
  assert.ok(own.length > 0);
  assert.equal(brushCover(mound.x, 0, mound.z, { x: 0, y: 1, z: 0 }), 0);
  const values = Array.from({ length: cover.count }, (_, i) => cover.getX(i));
  assert.ok(values.some((value) => value > 0.9) && values.every((value) => value >= 0 && value <= 1));
});

test('a shrub is a small closed core with leaf sheets around it', () => {
  const shape = shrubShape(), leafy = shape.getAttribute('leafy'), uv = shape.getAttribute('uv');
  assert.ok((shape.index?.count ?? 0) / 3 <= 48);
  for (let i = 0; i < uv.count; i++) assert.ok(uv.getX(i) >= 0 && uv.getX(i) <= 1 && uv.getY(i) >= 0 && uv.getY(i) <= 1);
  assert.equal(Array.from({ length: leafy.count }, (_, i) => leafy.getX(i)).filter((value) => value === 1).length, HILL_BRUSH.sheets.reduce((sum, { count }) => sum + count, 0) * 4);
});

test('leaves close over a shrub from above and from every side', () => {
  const shape = shrubShape(), mesh = new THREE.Mesh(shape, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide })), leafy = shape.getAttribute('leafy');
  const ray = new THREE.Raycaster(), from = new THREE.Vector3(), way = new THREE.Vector3();
  const leafFirst = (): boolean => {
    const [hit] = ray.intersectObject(mesh);
    return hit?.face !== undefined && hit.face !== null && leafy.getX(hit.face.a) === 1;
  };
  let above = 0, beside = 0, tries = 0;
  for (let turn = 0; turn < Math.PI * 2; turn += 0.1) for (const reach of [0, 0.15, 0.3, 0.45]) {
    tries++;
    ray.set(from.set(Math.cos(turn) * reach, 4, Math.sin(turn) * reach), way.set(0, -1, 0));
    if (leafFirst()) above++;
    ray.set(from.set(Math.cos(turn) * 4, 0.1 + reach, Math.sin(turn) * 4), way.set(-Math.cos(turn), 0, -Math.sin(turn)));
    if (leafFirst()) beside++;
  }
  assert.ok(above / tries > 0.9, `${above} of ${tries} from above`);
  assert.ok(beside / tries > 0.95, `${beside} of ${tries} from the side`);
});

test('a leaf sheet carries one row of sprays, so shrubs never look stacked', () => {
  const { vertexShader, fragmentShader } = THREE.ShaderLib.standard, uniforms: Record<string, THREE.IUniform> = {}, shader = { uniforms, vertexShader, fragmentShader };
  brushMaterial().onBeforeCompile(shader as unknown as THREE.WebGLProgramParametersWithUniforms, {} as THREE.WebGLRenderer);
  assert.ok(shader.vertexShader.includes('vMapUv *= vec2(brushSprays, 1.0)'));
});

test('far batches draw their largest shrubs first and fewer of them', () => {
  assert.equal(drawnShare(0), 1);
  assert.ok(Math.abs(drawnShare(5000) - HILL_BRUSH.thin.keep) < 1e-9);
  const group = buildHillBrush(shrubs), size = new THREE.Vector3(), matrix = new THREE.Matrix4();
  let held = 0;
  for (const batch of group.children) {
    assert.ok(batch instanceof THREE.InstancedMesh);
    held += batch.count;
    let last = Infinity;
    for (let i = 0; i < batch.count; i++) {
      batch.getMatrixAt(i, matrix);
      const reach = size.setFromMatrixScale(matrix).x;
      assert.ok(reach <= last + 1e-5);
      last = reach;
    }
  }
  assert.equal(held, shrubs.length);
});
