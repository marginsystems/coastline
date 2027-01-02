import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { limitCanopyShadows } from './canopy-shadows.ts';
import { furnishedFixture, instanceViews, rigidFixture, viewKey } from './instance-views.ts';

function setup(withSun = true) {
  const scene = new THREE.Scene(), root = new THREE.Group();
  const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial(), 4);
  const camera = new THREE.OrthographicCamera(-5, 5, 5, -5, 0.1, 30);
  const sun = new THREE.DirectionalLight();
  camera.position.z = 10;
  camera.updateMatrixWorld();
  sun.position.set(20, 0, 10);
  sun.target.position.set(20, 0, 0);
  sun.castShadow = true;
  scene.add(root, sun, sun.target);
  root.add(mesh);
  scene.updateMatrixWorld();
  for (const [i, x] of [-40, 20, 0, 6.25].entries()) {
    mesh.setMatrixAt(i, new THREE.Matrix4().makeTranslation(x, 0, 0));
    mesh.setColorAt(i, new THREE.Color(i, 0, 1));
  }
  limitCanopyShadows(mesh, 'palm');
  const before = scene.onBeforeRender, after = scene.onAfterRender;
  const views = instanceViews(scene, [root], withSun ? sun : undefined);
  const start = (needsUpdate: boolean) => {
    const renderer = { shadowMap: { enabled: true, needsUpdate, autoUpdate: false } };
    Reflect.apply(scene.onBeforeRender, scene, [renderer, scene, camera]);
  };
  const end = () => Reflect.apply(scene.onAfterRender, scene, []);
  const data = () => Array.from({ length: mesh.count }, (_, i) =>
    [mesh.instanceMatrix.array[i * 16 + 12], mesh.instanceColor?.getX(i)]);
  return { before, after, scene, root, mesh, camera, views, start, end, data };
}

test('canopy retains offscreen casters and wind reach with original transforms and tints', () => {
  const { start, end, mesh, data, views } = setup();
  const all = data(), transforms = mesh.instanceMatrix.array, colours = mesh.instanceColor?.array;
  start(true);
  assert.deepEqual(data(), [[20, 1], [0, 2], [6.25, 3]]);
  end();
  assert.deepEqual(data(), all);
  assert.equal(mesh.instanceMatrix.array, transforms);
  assert.equal(mesh.instanceColor?.array, colours);
  start(false);
  assert.deepEqual(data(), [[0, 2], [6.25, 3]]);
  end();
  assert.deepEqual(data(), all);
  views.dispose();
});

test('a refresh without a sun still trims to the active camera', () => {
  const { start, end, data, views } = setup(false);
  const all = data();
  start(true);
  assert.deepEqual(data(), [[0, 2], [6.25, 3]]);
  end();
  assert.deepEqual(data(), all);
  views.dispose();
});

test('independent viewpoints recover the source even after an interrupted pass', () => {
  const { before, after, scene, camera, mesh, views, start, data } = setup();
  const all = data();
  start(false);
  assert.equal(mesh.frustumCulled, false);
  camera.position.x = -40;
  camera.updateMatrixWorld();
  start(false);
  assert.deepEqual(data(), [[-40, 0]]);
  views.dispose();
  assert.deepEqual(data(), all);
  assert.equal(scene.onBeforeRender, before);
  assert.equal(scene.onAfterRender, after);
});

test('does not modify hidden vegetation, excluded layers or unregistered instances', () => {
  const { root, mesh, start, end, views } = setup();
  const extra = new THREE.InstancedMesh(mesh.geometry, mesh.material, 1);
  extra.setMatrixAt(0, new THREE.Matrix4().makeTranslation(100, 0, 0));
  root.add(extra);
  root.visible = false;
  start(false);
  assert.equal(mesh.count, 4);
  end();
  root.visible = true;
  mesh.layers.set(3);
  start(false);
  assert.equal(mesh.count, 4);
  assert.equal(extra.count, 1);
  end();
  views.dispose();
});

test('rigid batches track moving slots and keep only shadow casters outside the eye', () => {
  const { root, start, end, views, scene } = setup();
  const fixture = rigidFixture(new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial(), 4));
  root.add(fixture);
  root.position.x = -2;
  scene.updateMatrixWorld();
  const pose = new THREE.Matrix4();
  for (const [i, x] of [-20, 22, 3, 7.3].entries()) {
    fixture.setMatrixAt(i, pose.makeTranslation(x, 0, 0));
    fixture.setColorAt(i, new THREE.Color(i, 0, 0));
  }
  const slots = () => Array.from({ length: fixture.count }, (_, i) => fixture.instanceColor?.getX(i));
  const original = fixture.instanceMatrix.array;
  start(true);
  assert.deepEqual(slots(), [2, 3]);
  end();
  fixture.castShadow = true;
  start(true);
  assert.deepEqual(slots(), [1, 2, 3]);
  start(false);
  assert.deepEqual(slots(), [2, 3]);
  views.restore();
  assert.equal(fixture.instanceMatrix.array, original);
  fixture.setMatrixAt(0, pose.makeScale(3, 1, 1).setPosition(-4.1, 0, 0));
  fixture.setMatrixAt(2, pose.makeRotationX(1.5).setPosition(0, 0, 80));
  fixture.instanceMatrix.needsUpdate = true;
  start(false);
  assert.deepEqual(slots(), [0, 3]);
  end();
  assert.deepEqual(slots(), [0, 1, 2, 3]);
  fixture.getMatrixAt(2, pose);
  assert.equal(pose.elements[14], 80);
  views.dispose();
});

test('shader-specific slot data stays in place even when the corresponding mesh is out of view', () => {
  const { root, start, end, views } = setup();
  const geometry = new THREE.BoxGeometry();
  geometry.setAttribute('aStyle', new THREE.InstancedBufferAttribute(new Float32Array([3, 4]), 1));
  geometry.computeBoundingSphere();
  const mesh = rigidFixture(new THREE.InstancedMesh(geometry, new THREE.MeshBasicMaterial(), 2));
  mesh.setMatrixAt(0, new THREE.Matrix4().makeTranslation(50, 0, 0));
  root.add(mesh);
  start(false);
  assert.equal(mesh.count, 2);
  assert.equal(mesh.frustumCulled, true);
  end();
  views.dispose();
});

test('a still view uploads nothing, a changed view uploads from the first changed slot, and each camera keeps its own copy', () => {
  const { scene, mesh, camera, views, start, end, data } = setup(false);
  const all = data();
  const uploads = () => [mesh.instanceMatrix.version, mesh.instanceColor?.version];
  const ranges = () => mesh.instanceMatrix.updateRanges.map((range) => [range.start / 16, range.count / 16]);
  start(false);
  const first = mesh.instanceMatrix, settled = uploads();
  mesh.instanceMatrix.clearUpdateRanges();
  end();
  start(false);
  assert.equal(mesh.instanceMatrix, first);
  assert.deepEqual(uploads(), settled);
  end();
  camera.position.x = 16;
  camera.updateMatrixWorld();
  start(false);
  assert.deepEqual(data(), [[20, 1]]);
  assert.deepEqual(ranges(), [[0, 1]]);
  end();
  const other = camera.clone();
  other.position.x = 0;
  other.updateMatrixWorld();
  const renderer = { shadowMap: { enabled: true, needsUpdate: false, autoUpdate: false } };
  Reflect.apply(scene.onBeforeRender, scene, [renderer, scene, other]);
  assert.notEqual(mesh.instanceMatrix, first);
  assert.deepEqual(data(), [[0, 2], [6.25, 3]]);
  end();
  assert.deepEqual(data(), all);
  views.dispose();
});

test('an instance that moves while it is out of view is drawn at its new place when it returns', () => {
  const { mesh, camera, views, start, end, data } = setup(false);
  const look = (x: number) => { camera.position.x = x; camera.updateMatrixWorld(); start(false); };
  look(3);
  assert.deepEqual(data(), [[0, 2], [6.25, 3]]);
  end();
  look(-3);
  assert.deepEqual(data(), [[0, 2]]);
  end();
  mesh.setMatrixAt(3, new THREE.Matrix4().makeTranslation(7, 0, 0));
  mesh.instanceMatrix.needsUpdate = true;
  look(-3);
  end();
  look(3);
  assert.deepEqual(data(), [[0, 2], [7, 3]]);
  end();
  views.dispose();
});

test('the six faces of a reflection probe share one copy while other cameras keep their own', () => {
  const probe = new THREE.CubeCamera(1, 10, new THREE.WebGLCubeRenderTarget(2));
  const keys = new Set(probe.children.filter((child) => child instanceof THREE.Camera).map(viewKey));
  assert.deepEqual([...keys], [probe]);
  const camera = new THREE.PerspectiveCamera();
  new THREE.Scene().add(camera);
  assert.equal(viewKey(camera), camera);
});

test('walls carry their contact atlas pages with each camera and offscreen shadow caster', () => {
  const { root, camera, start, end, views } = setup();
  const geometry = new THREE.BoxGeometry();
  const pages = new THREE.InstancedBufferAttribute(Float32Array.from({ length: 12 }, (_, i) => i), 4);
  geometry.setAttribute('aWallPage', pages);
  const wall = rigidFixture(new THREE.InstancedMesh(geometry, new THREE.MeshBasicMaterial(), 3), 'aWallPage');
  wall.castShadow = true;
  root.add(wall);
  for (const [i, x] of [-40, 20, 0].entries()) wall.setMatrixAt(i, new THREE.Matrix4().makeTranslation(x, 0, 0));
  const page = () => Array.from(geometry.getAttribute('aWallPage').array.slice(0, wall.count * 4));
  start(true);
  assert.deepEqual(page(), [4, 5, 6, 7, 8, 9, 10, 11]);
  end();
  assert.equal(geometry.getAttribute('aWallPage'), pages);
  start(false);
  assert.deepEqual(page(), [8, 9, 10, 11]);
  end();
  pages.setX(2, 42);
  pages.needsUpdate = true;
  start(false);
  assert.deepEqual(page(), [42, 9, 10, 11]);
  end();
  camera.position.x = 100;
  camera.updateMatrixWorld();
  start(false);
  assert.equal(wall.visible, false);
  end();
  assert.equal(wall.visible, true);
  assert.equal(wall.count, 3);
  assert.equal(geometry.getAttribute('aWallPage'), pages);
  views.dispose();
});

test('a shrub keeps its own kind when the ones around it are left out', () => {
  const { root, start, end, views } = setup();
  const geometry = new THREE.BoxGeometry();
  const kinds = new THREE.InstancedBufferAttribute(Float32Array.from([7, 3, 1, 5]), 1);
  geometry.setAttribute('shrubType', kinds);
  const beds = rigidFixture(new THREE.InstancedMesh(geometry, new THREE.MeshBasicMaterial(), 4));
  root.add(beds);
  for (const [i, x] of [-40, 4, 20, 0].entries()) beds.setMatrixAt(i, new THREE.Matrix4().makeTranslation(x, 0, 0));
  start(true);
  assert.deepEqual(Array.from(geometry.getAttribute('shrubType').array.slice(0, beds.count)), [3, 5]);
  assert.deepEqual(Array.from({ length: beds.count }, (_, i) => beds.instanceMatrix.array[i * 16 + 12]), [4, 0]);
  end();
  assert.equal(beds.count, 4);
  assert.equal(geometry.getAttribute('shrubType'), kinds);
  views.dispose();
});

test('group bounds keep edge instances, partial groups and moved shadow casters', () => {
  const { root, start, end, views } = setup();
  const mesh = rigidFixture(new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial(), 257));
  mesh.castShadow = true;
  const pose = new THREE.Matrix4();
  for (let i = 0; i < mesh.count; i++) mesh.setMatrixAt(i, pose.makeTranslation(1000, 0, 0));
  mesh.setMatrixAt(95, pose.makeTranslation(5.1, 0, 0));
  mesh.setMatrixAt(256, pose.makeTranslation(20, 0, 0));
  root.add(mesh);
  start(true);
  assert.equal(mesh.count, 2);
  end();
  start(false);
  assert.equal(mesh.count, 1);
  end();
  mesh.setMatrixAt(128, pose.makeTranslation(20, 0, 0));
  mesh.instanceMatrix.needsUpdate = true;
  start(true);
  assert.equal(mesh.count, 3);
  end();
  assert.equal(mesh.count, 257);
  views.dispose();
});

test('furniture that is refilled as the player walks keeps every piece the camera can see', () => {
  const { root, camera, start, end, views } = setup(false);
  const mesh = furnishedFixture(new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial(), 600));
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  root.add(mesh);
  const pose = new THREE.Matrix4(), local = new THREE.Sphere(new THREE.Vector3(), Math.sqrt(3) / 2), ball = new THREE.Sphere();
  const spread = (slot: number, room: number): THREE.Matrix4 => pose.makeTranslation(room + (slot * 7 % 11) - 5, slot * 5 % 13 - 6, -(slot * 3 % 17));
  for (const [at, count] of [[0, 600], [30, 420], [3, 257]] as const) {
    for (let i = 0; i < count; i++) mesh.setMatrixAt(i, spread(i, at + Math.floor(i / 60) * 8));
    mesh.count = count;
    mesh.instanceMatrix.needsUpdate = true;
    const placed = Array.from({ length: count }, (_, i) => Array.from(mesh.instanceMatrix.array.slice(i * 16, i * 16 + 16)).join());
    for (const x of [0, 9, 33]) {
      camera.position.x = x;
      camera.updateMatrixWorld();
      const eye = new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
      const seen = placed.filter((_, i) => { mesh.getMatrixAt(i, pose); return eye.intersectsSphere(ball.copy(local).applyMatrix4(pose)); });
      start(false);
      const sent = Array.from({ length: mesh.count }, (_, i) => Array.from(mesh.instanceMatrix.array.slice(i * 16, i * 16 + 16)).join());
      assert.deepEqual(sent, seen);
      assert.ok(sent.length < count);
      end();
      assert.equal(mesh.count, count);
    }
  }
  views.dispose();
});

test('pre-indexed instanceViews skips root.traverseVisible on steady frames and tracks dynamic add/remove and ancestor visibility', () => {
  const { root, mesh, start, end, data, views } = setup(false);
  let traverses = 0;
  root.traverseVisible = () => { traverses += 1; };

  start(false);
  assert.deepEqual(data(), [[0, 2], [6.25, 3]]);
  assert.equal(traverses, 0);
  end();

  const nested = new THREE.Group();
  const extra = rigidFixture(new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial(), 2));
  extra.setMatrixAt(0, new THREE.Matrix4().makeTranslation(0, 0, 0));
  extra.setMatrixAt(1, new THREE.Matrix4().makeTranslation(80, 0, 0));
  nested.add(extra);
  root.add(nested);

  start(false);
  assert.equal(extra.count, 1);
  assert.equal(traverses, 0);
  end();

  nested.visible = false;
  start(false);
  assert.equal(extra.count, 2);
  end();

  nested.visible = true;
  nested.remove(extra);
  start(false);
  assert.equal(extra.count, 2);
  assert.equal(traverses, 0);
  end();
  views.dispose();
});
