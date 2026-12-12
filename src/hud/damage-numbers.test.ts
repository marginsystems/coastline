import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { createDamageNumbers, DAMAGE_NUM_TUNE, nextMergedPop, projectDamagePoint } from './damage-numbers.ts';

test('projectDamagePoint projects targets in front of the camera and culls targets behind or past far plane', () => {
  const cam = new THREE.PerspectiveCamera(60, 1280 / 720, 0.1, 500);
  cam.position.set(0, 2, 0);
  cam.lookAt(0, 2, 10);
  cam.updateMatrixWorld();
  cam.updateProjectionMatrix();

  const front = projectDamagePoint(0, 2, 20, cam, 1280, 720);
  assert.ok(front);
  assert.ok(Math.abs(front.sx - 640) < 2);
  assert.ok(Math.abs(front.sy - 360) < 2);

  assert.equal(projectDamagePoint(0, 2, -10, cam, 1280, 720), null, 'target behind camera must be culled');
  assert.equal(projectDamagePoint(0, 2, 0, cam, 1280, 720), null, 'target on camera plane must be culled');
  assert.equal(projectDamagePoint(0, 2, 900, cam, 1280, 720), null, 'target beyond far plane must be culled');
});

test('nextMergedPop caps rapid multi-pellet and SMG hit pop scale instead of growing unbounded', () => {
  let pop: number = DAMAGE_NUM_TUNE.baseInitialPop;
  for (let pellet = 0; pellet < 8; pellet++) {
    pop = nextMergedPop(pop);
    assert.ok(pop <= DAMAGE_NUM_TUNE.maxPop);
  }
  assert.equal(pop, DAMAGE_NUM_TUNE.maxPop);
});

test('a burst counts up once, tracks a moving player and stays behind on respawn', () => {
  const elements: { className: string; textContent: string; style: { transform: string }; removed: boolean }[] = [];
  const document = {
    body: { appendChild() {} },
    createElement() {
      const el = {
        className: '', textContent: '', style: { transform: '' }, removed: false,
        appendChild() {},
        remove() { this.removed = true; },
      };
      elements.push(el);
      return el;
    },
  };
  Object.assign(globalThis, { document, window: { innerWidth: 1000, innerHeight: 600 } });
  const camera = new THREE.PerspectiveCamera(60, 1000 / 600, 0.1, 500);
  const numbers = createDamageNumbers(camera);
  const anchor = { x: 0, y: 0, z: -15 };
  numbers.spawn('player', 0, 1, -15, 25, 'shield', anchor);
  numbers.update(0.05);
  const label = elements[1];
  assert.ok(label);
  const x = () => Number(/translate\(([\d.]+)px/.exec(label.style.transform)?.[1]);
  const start = x();
  numbers.spawn('player', 0, 1, -15, 15, 'shieldBreak', anchor);
  assert.equal(elements.length, 2);
  assert.equal(label.className, 'dn shieldBreak');
  for (let i = 0; i < 12; i++) {
    anchor.x += 0.4;
    numbers.update(0.05);
  }
  assert.equal(label.textContent, '40');
  const end = x();
  assert.ok(end > start + 150);
  anchor.x = -10;
  numbers.update(0.05);
  assert.equal(x(), end);
  numbers.update(1);
  assert.equal(label.removed, true);

  for (let i = 0; i < 3; i++) {
    if (i > 0) numbers.update(DAMAGE_NUM_TUNE.mergeWithinSeconds + 0.01);
    numbers.spawn('player', 0, 1, -15, 25, 'body');
  }
  numbers.update(0.01);
  const offsets = elements.slice(2).map((e) => {
    assert.equal(e.removed, false);
    const match = /translate\(([\d.]+)px,([\d.]+)px/.exec(e.style.transform);
    assert.ok(match);
    return { x: Number(match[1]), y: Number(match[2]) };
  });
  assert.equal(offsets.length, 3);
  for (const a of offsets) {
    for (const b of offsets) {
      if (a !== b) assert.ok(Math.hypot(b.x - a.x, b.y - a.y) > 50);
    }
  }
});
