import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { MALIBU } from '../../../sim/world/malibu.ts';
import { buildWorld } from '../../../sim/world/world.ts';
import { seededRandom } from '../random.ts';
import { buildBeachfront, planDuneScrub } from './beachfront.ts';
import { instanceViews } from './instance-views.ts';

const canvas = new Proxy({}, {
  get: (_target, key) => {
    if (key === 'canvas') return {};
    if (key === 'measureText') return () => ({ width: 10 });
    if (key === 'createLinearGradient' || key === 'createRadialGradient' || key === 'createPattern') return () => ({ addColorStop: () => undefined });
    if (key === 'getImageData' || key === 'createImageData') {
      return (_x: number, _y: number, width = 4, height = 4) => ({ data: new Uint8ClampedArray(Math.max(1, width * height * 4)), width, height });
    }
    return () => undefined;
  },
  set: () => true,
});
const fakeElement = (): object => ({
  width: 1, height: 1, style: {}, getContext: () => canvas, toDataURL: () => '',
  addEventListener: () => undefined, removeEventListener: () => undefined, setAttribute: () => undefined,
});

test('beachfront rigid batches cull off-view agaves and timber while keeping matrices, colours, shadow casters and moving props intact', () => {
  const prevDoc = (globalThis as { document?: unknown }).document;
  (globalThis as { document?: unknown }).document = { createElement: fakeElement, createElementNS: fakeElement };
  try {
    const world = buildWorld(MALIBU);
    const beachfront = buildBeachfront(world);
    const scene = new THREE.Scene();
    scene.add(beachfront.group);

    const agaves: THREE.InstancedMesh[] = [];
    const decks: THREE.InstancedMesh[] = [];
    beachfront.group.traverse((obj) => {
      if (!(obj instanceof THREE.InstancedMesh)) return;
      if (obj.name === 'Garden agaves') agaves.push(obj);
      if (obj.name === 'Weathered decks and privacy screens') decks.push(obj);
    });
    assert.ok(agaves.length > 0 && decks.length > 0);
    const agaveTotal = agaves.reduce((sum, m) => sum + m.count, 0);
    const deckTotal = decks.reduce((sum, m) => sum + m.count, 0);
    const firstAgave = agaves[0];
    assert.ok(firstAgave);
    const origMatrices = firstAgave.instanceMatrix.array;
    const origColours = firstAgave.instanceColor?.array;

    const firstAgaveMatrix = new THREE.Matrix4();
    firstAgave.getMatrixAt(0, firstAgaveMatrix);
    const firstAgavePos = new THREE.Vector3().setFromMatrixPosition(firstAgaveMatrix);

    const sun = new THREE.DirectionalLight();
    sun.position.set(firstAgavePos.x, firstAgavePos.y + 30, firstAgavePos.z);
    sun.target.position.copy(firstAgavePos);
    sun.castShadow = true;
    scene.add(sun, sun.target);
    scene.updateMatrixWorld(true);

    const views = instanceViews(scene, [beachfront.group], sun);
    const camera = new THREE.PerspectiveCamera(60, 16 / 9, 0.2, 1600);
    camera.position.set(-2.7, 3.2, 228);
    camera.lookAt(-2.7, 1.5, 160);
    camera.updateMatrixWorld(true);
    camera.updateProjectionMatrix();

    const begin = (shadowUpdate: boolean) => {
      const renderer = { shadowMap: { enabled: true, needsUpdate: shadowUpdate, autoUpdate: false } };
      Reflect.apply(scene.onBeforeRender, scene, [renderer, scene, camera]);
    };
    const end = () => Reflect.apply(scene.onAfterRender, scene, []);

    begin(false);
    assert.equal(agaves.reduce((sum, m) => sum + m.count, 0), 0);
    assert.equal(decks.reduce((sum, m) => sum + m.count, 0), 0);
    end();

    assert.equal(agaves.reduce((sum, m) => sum + m.count, 0), agaveTotal);
    assert.equal(decks.reduce((sum, m) => sum + m.count, 0), deckTotal);
    assert.equal(firstAgave.instanceMatrix.array, origMatrices);
    assert.equal(firstAgave.instanceColor?.array, origColours);

    begin(true);
    assert.ok(agaves.reduce((sum, m) => sum + m.count, 0) > 0, 'shadow-casting agaves inside sun frustum must be retained during shadow pass');
    assert.equal(decks.reduce((sum, m) => sum + m.count, 0), 0, 'non-shadow-casting decks outside camera view stay culled');
    views.restore();

    const movedProp = world.scenery.beachLots.find((lot) => lot.panels.length > 0)?.panels[0];
    assert.ok(movedProp);
    world.looseMotions.set(movedProp, {
      x: -2.7, z: 205, yaw: movedProp.yaw,
      vx: 0, vz: 0, spin: 0, fallX: 0, fallZ: 0,
      topples: false, elapsed: 0.1, revision: 1,
    });
    beachfront.update();
    assert.equal(decks.reduce((sum, m) => sum + m.count, 0), deckTotal);
    begin(false);
    assert.ok(decks.reduce((sum, m) => sum + m.count, 0) > 0, 'moved loose fence panel relocated into view must render under instanceViews');
    end();
    assert.equal(decks.reduce((sum, m) => sum + m.count, 0), deckTotal);
    views.dispose();
  } finally {
    (globalThis as { document?: unknown }).document = prevDoc;
  }
});

test('no dune bush grows through a chair, a towel or a volleyball court', () => {
  const world = buildWorld(MALIBU), { items, towels } = world.scenery.camps;
  const scrub = planDuneScrub(world, seededRandom(5));
  assert.ok(scrub.length > 250);
  for (const { x, z, spread } of scrub) {
    for (const item of items) assert.ok(Math.hypot(item.x - x, item.z - z) > spread + item.prop.halfWidth, `${item.model} in a bush at ${x}, ${z}`);
    for (const towel of towels) assert.ok(Math.hypot(towel.x - x, towel.z - z) > spread + 0.9, `towel in a bush at ${x}, ${z}`);
  }
});
