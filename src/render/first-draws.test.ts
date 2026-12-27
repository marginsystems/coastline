import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { collectFirstDraws, drawInBatches, FIRST_DRAWS, sceneBuffer, standIn, warmupScene } from './first-draws.ts';

const byName = (material: THREE.Material): string => material.name;

test('one stand-in is drawn for each program, vertex layout and blend', () => {
  const box = new THREE.BoxGeometry(), coloured = new THREE.BoxGeometry();
  coloured.setAttribute('color', new THREE.BufferAttribute(new Uint8Array(coloured.getAttribute('position').count * 4), 4, true));
  const stone = new THREE.MeshStandardMaterial({ name: 'one' }), wood = new THREE.MeshStandardMaterial({ name: 'one' });
  const glass = new THREE.MeshStandardMaterial({ name: 'one', transparent: true }), other = new THREE.MeshStandardMaterial({ name: 'two' });
  const unready = new THREE.MeshStandardMaterial({ name: '' });
  const meshes = [[box, stone], [box, wood], [coloured, stone], [box, glass], [box, other], [box, unready]] as const;
  const draws = collectFirstDraws(meshes.map(([geometry, material]) => new THREE.Mesh(geometry, material)), byName);
  assert.deepEqual(draws.map((mesh) => mesh.material), [stone, stone, glass, other]);
});

test('a stand-in keeps the vertex layout and leaves the real mesh alone', () => {
  const skeleton = new THREE.Skeleton([new THREE.Bone()]), geometry = new THREE.PlaneGeometry(4, 4, 6, 6);
  const buffer = new THREE.InterleavedBuffer(new Float32Array(geometry.getAttribute('position').count * 8).fill(1), 8);
  geometry.setAttribute('skinWeight', new THREE.InterleavedBufferAttribute(buffer, 4, 0));
  geometry.setAttribute('skinIndex', new THREE.InterleavedBufferAttribute(buffer, 4, 4));
  geometry.morphAttributes.position = [geometry.getAttribute('position')];
  const real = new THREE.SkinnedMesh(geometry, new THREE.MeshStandardMaterial());
  real.bind(skeleton);
  const stand = standIn(real, real.material);
  assert.ok(stand instanceof THREE.SkinnedMesh);
  assert.equal(stand.skeleton, skeleton);
  const weight = stand.geometry.getAttribute('skinWeight'), joints = stand.geometry.getAttribute('skinIndex');
  assert.ok(weight instanceof THREE.InterleavedBufferAttribute && joints instanceof THREE.InterleavedBufferAttribute);
  assert.equal(weight.data, joints.data);
  assert.equal(weight.data.stride, 8);
  assert.equal(joints.offset, 4);
  assert.equal(stand.geometry.morphAttributes.position?.length, 1);
  assert.equal(stand.geometry.getAttribute('position').count, FIRST_DRAWS.vertices);
  assert.ok([...weight.data.array].every((value) => value === 0));
  assert.equal(real.geometry, geometry);
  assert.ok([...buffer.array].every((value) => value === 1));
});

test('an instanced stand-in keeps its colours and draws one copy', () => {
  const real = new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial(), 40);
  real.setColorAt(0, new THREE.Color(1, 0, 0));
  const stand = standIn(real, real.material);
  assert.ok(stand instanceof THREE.InstancedMesh);
  assert.equal(stand.count, 1);
  assert.ok(stand.instanceColor);
  assert.equal(real.count, 40);
});

test('slow draws go one at a time, quick ones in growing batches and unseen ones all together, under the lights of the scene', async () => {
  const run = async (costMs: number, unseen = false): Promise<number[]> => {
    const scene = new THREE.Scene(), lamp = new THREE.PointLight(), dark = new THREE.PointLight();
    dark.visible = false;
    scene.add(lamp, dark);
    const draws = Array.from({ length: 12 }, () => new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial()));
    const sizes: number[] = [];
    let clock = 0;
    await drawInBatches(draws, scene, new THREE.PerspectiveCamera(), {
      draw: (stage) => {
        assert.deepEqual(stage.children.filter((child) => child instanceof THREE.Light), [lamp]);
        sizes.push(stage.children.length - 1);
      },
      settled: async () => { clock += costMs * (sizes.at(-1) ?? 0); },
      now: () => clock,
      unseen: () => unseen,
    });
    assert.equal(lamp.parent, scene);
    return sizes;
  };
  assert.deepEqual(await run(80), Array.from({ length: 12 }, () => 1));
  assert.deepEqual(await run(1), [1, 2, 4, 5]);
  assert.deepEqual(await run(80, true), [12]);
});

test('startup keeps at most two small batches in flight and reports only completed draws', async () => {
  const scene = new THREE.Scene();
  const sun = new THREE.DirectionalLight();
  scene.add(sun);
  const draws = Array.from({ length: 5 }, () => new THREE.Mesh());
  const queued: THREE.Mesh[] = [], progress: number[] = [];
  const signal: (() => void)[] = [];
  let disposed = 0;
  for (const draw of draws) draw.geometry.addEventListener('dispose', () => { disposed++; });
  const work = drawInBatches(draws, scene, new THREE.Camera(), {
    startup: true, now: () => 0, unseen: () => false,
    draw(stage) {
      assert.equal(stage.children[0], sun);
      for (const child of stage.children) if (child instanceof THREE.Mesh) queued.push(child);
    },
    settled: () => new Promise(resolve => { signal.push(resolve); }),
  }, done => progress.push(done));
  assert.equal(queued.length, 2);
  assert.deepEqual(progress, []);
  signal[1]?.();
  await Promise.resolve();
  assert.deepEqual(progress, []);
  signal[0]?.();
  await Promise.resolve();
  await Promise.resolve();
  assert.deepEqual(progress, [1, 2]);
  assert.deepEqual(queued, draws);
  assert.equal(disposed, 0);
  signal[2]?.();
  signal[3]?.();
  await work;
  assert.deepEqual(progress, [1, 2, 4, 5]);
  assert.equal(disposed, draws.length);
  assert.equal(sun.parent, scene);
});

test('a slow CPU submission waits for the driver before adding more work', async () => {
  const draws = [new THREE.Mesh(), new THREE.Mesh()];
  let clock = 0, count = 0;
  await drawInBatches(draws, new THREE.Scene(), new THREE.Camera(), {
    startup: true, now: () => clock, unseen: () => false,
    draw: () => { count++; clock += FIRST_DRAWS.submitMs; },
    settled: async () => { await Promise.resolve(); assert.equal(count, 1); count--; },
  });
  assert.equal(count, 0);
});

test('a slow second submission drains both fences before queuing a third batch', async () => {
  const scene = new THREE.Scene();
  const night = new THREE.Texture();
  const draws = [new THREE.Mesh(), new THREE.Mesh(), new THREE.Mesh()];
  const events: string[] = [];
  let clock = 0, id = 0;
  await drawInBatches(draws, scene, new THREE.Camera(), {
    startup: true, now: () => clock, unseen: () => false,
    draw(stage) {
      id++;
      events.push('draw ' + id);
      if (id === 2) clock += FIRST_DRAWS.submitMs;
      if (id === 3) assert.equal(stage.environment, night);
    },
    settled: async () => {},
  }, done => {
    events.push('ready ' + done);
    if (done === 2) scene.environment = night;
  });
  assert.deepEqual(events, ['draw 1', 'draw 2', 'ready 1', 'ready 2', 'draw 3', 'ready 3']);
});

test('first-draw errors still drain outstanding work before disposing the stand-ins', async () => {
  const draws = [new THREE.Mesh(), new THREE.Mesh()];
  const log: string[] = [];
  draws[0]?.geometry.addEventListener('dispose', () => log.push('disposed'));
  let submitted = 0;
  await assert.rejects(drawInBatches(draws, new THREE.Scene(), new THREE.Camera(), {
    startup: true, now: () => 0, unseen: () => false, draw: () => {},
    async settled() {
      if (++submitted === 1) throw new Error('first fence failed');
      await Promise.resolve();
      await Promise.resolve();
      log.push('settled');
    },
  }), /first fence failed/);
  assert.deepEqual(log, ['settled', 'disposed']);
});

test('an invisible first draw keeps the scene format and samples without resolving a display-sized buffer', () => {
  const scene = sceneBuffer(4, new THREE.DepthTexture(2, 2, THREE.UnsignedIntType));
  const warmup = sceneBuffer(4, new THREE.DepthTexture(2, 2, THREE.UnsignedIntType));
  scene.setSize(2560, 1440);
  assert.deepEqual([warmup.width, warmup.height], [2, 2]);
  assert.notEqual(warmup.depthTexture, scene.depthTexture);
  assert.equal(warmup.depthTexture?.type, THREE.UnsignedIntType);
  assert.equal(warmup.texture.type, THREE.HalfFloatType);
  assert.equal(warmup.samples, scene.samples);
  assert.equal(warmup.resolveDepthBuffer, true);
  scene.dispose();
  warmup.dispose();
});

test('compilation sees the original lights and environment without walking all props for each batch', () => {
  const scene = new THREE.Scene();
  scene.environment = new THREE.Texture();
  scene.environmentIntensity = 0.71;
  scene.environmentRotation.y = 0.86;
  scene.fog = new THREE.FogExp2(0x839ad6, 0.00043);
  const group = new THREE.Group(), hidden = new THREE.Group();
  const lamp = new THREE.PointLight(), sky = new THREE.HemisphereLight(), probe = new THREE.PointLight();
  const sun = new THREE.DirectionalLight();
  sun.castShadow = true;
  probe.layers.set(2);
  hidden.visible = false;
  hidden.add(new THREE.PointLight());
  group.add(lamp, hidden, new THREE.Mesh());
  scene.add(sky, group, probe, sun);
  const view = warmupScene(scene, new THREE.PerspectiveCamera());
  assert.deepEqual(view.children, [sky, lamp, sun]);
  assert.equal(lamp.parent, group);
  assert.equal(view.environment, scene.environment);
  assert.equal(view.environmentIntensity, scene.environmentIntensity);
  assert.deepEqual(view.environmentRotation, scene.environmentRotation);
  assert.equal(view.fog, scene.fog);
  view.fog = null;
  assert.ok(scene.fog);
});
