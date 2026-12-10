import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BTN } from '../sim/input.ts';
import { createControls } from './input.ts';

type Listener = (event: Record<string, unknown>) => void;

function makeEmitter() {
  const map = new Map<string, Listener[]>();
  return {
    addEventListener(type: string, fn: Listener) {
      const list = map.get(type) ?? [];
      list.push(fn);
      map.set(type, list);
    },
    emit(type: string, event: Record<string, unknown> = {}) {
      for (const fn of map.get(type) ?? []) fn(event);
    },
  };
}

test('controls isolate KeyV build floor from shoulder flip, suppress stray pointer-lock shots, and preserve FIFO commands', () => {
  const winBus = makeEmitter();
  const docBus = makeEmitter();
  const canvasBus = makeEmitter();
  let lockRequests = 0;
  const docObj = {
    pointerLockElement: null as unknown,
    addEventListener: docBus.addEventListener,
  };
  const canvasObj = {
    addEventListener: canvasBus.addEventListener,
    requestPointerLock() {
      lockRequests++;
      docObj.pointerLockElement = canvasObj;
      docBus.emit('pointerlockchange');
    },
  };
  const winObj = {
    document: docObj,
    addEventListener: winBus.addEventListener,
  };
  const controls = createControls(winObj as unknown as Window, canvasObj as unknown as HTMLCanvasElement);

  controls.sample(true, false, true);
  winBus.emit('keydown', { code: 'KeyQ', target: null });
  const driveFrame = controls.sample(true, false, true);
  assert.equal(driveFrame.b & BTN.SWAP_P, 0, 'KeyQ while driving must not swap weapon slot');
  winBus.emit('keyup', { code: 'KeyQ' });

  controls.sample(true, false, false);
  winBus.emit('keydown', { code: 'KeyV', target: null });
  const floorFrame = controls.sample(true, false, false);
  assert.equal(floorFrame.b & BTN.SHOULDER_L, 0, 'KeyV must not flip camera shoulder');
  winBus.emit('keyup', { code: 'KeyV' });

  winBus.emit('keydown', { code: 'KeyH', target: null });
  const shoulderFrame = controls.sample(true, false, false);
  assert.notEqual(shoulderFrame.b & BTN.SHOULDER_L, 0, 'KeyH on foot toggles left shoulder');
  winBus.emit('keyup', { code: 'KeyH' });

  canvasBus.emit('mousedown', { button: 0, target: canvasObj });
  const lockClickFrame = controls.sample(true, false, false);
  assert.equal(lockRequests, 1);
  assert.equal(controls.lastClickWasLock, true);
  assert.equal(lockClickFrame.b & BTN.FIRE, 0, 'pointer-lock click must not fire a stray bullet');
  assert.equal(lockClickFrame.b & BTN.FIRE_P, 0);

  canvasBus.emit('mousedown', { button: 0, target: canvasObj });
  const fireFrame = controls.sample(true, false, false);
  assert.equal(controls.lastClickWasLock, false);
  assert.notEqual(fireFrame.b & BTN.FIRE_P, 0, 'subsequent locked click fires cleanly');
  winBus.emit('mouseup', { button: 0 });

  controls.queueCommand({ kind: 'tune', tuneId: 'grip' });
  controls.queueCommand({ kind: 'repair' });
  assert.equal(controls.sample(true, false, true).cmd?.kind, 'tune');
  assert.equal(controls.sample(true, false, true).cmd?.kind, 'repair');
});

test('pointer lock falls back cleanly when unsupported and retries without firing after an Esc-throttle rejection', async () => {
  const winBus = makeEmitter();
  const docBus = makeEmitter();
  const canvasBus = makeEmitter();
  let lockRequests = 0;
  let shouldReject = true;
  const docObj = {
    pointerLockElement: null as unknown,
    addEventListener: docBus.addEventListener,
  };
  const canvasObj = {
    addEventListener: canvasBus.addEventListener,
    requestPointerLock() {
      lockRequests++;
      if (shouldReject) return Promise.reject(new Error('blocked'));
      docObj.pointerLockElement = canvasObj;
      docBus.emit('pointerlockchange');
      return Promise.resolve();
    },
  };
  const winObj = {
    document: docObj,
    addEventListener: winBus.addEventListener,
  };
  const controls = createControls(winObj as unknown as Window, canvasObj as unknown as HTMLCanvasElement);
  controls.sample(true, false, false);

  canvasBus.emit('mousedown', { button: 0, target: canvasObj });
  assert.equal(controls.lastClickWasLock, true);
  assert.equal(controls.sample(true, false, false).b & BTN.FIRE_P, 0);
  await Promise.resolve();
  await Promise.resolve();

  canvasBus.emit('mousedown', { button: 0, target: canvasObj });
  assert.equal(lockRequests, 1, 'initial rejection when pointer lock never succeeded enters immediate fallback');
  assert.equal(controls.lastClickWasLock, false);
  assert.notEqual(controls.sample(true, false, false).b & BTN.FIRE_P, 0);
  winBus.emit('mouseup', { button: 0 });

  controls.sample(true, false, true);
  controls.sample(true, false, false);
  shouldReject = false;
  canvasBus.emit('mousedown', { button: 0, target: canvasObj });
  assert.equal(controls.locked, true);
  assert.equal(controls.sample(true, false, false).b & BTN.FIRE_P, 0);

  docObj.pointerLockElement = null;
  docBus.emit('pointerlockchange');
  shouldReject = true;
  canvasBus.emit('mousedown', { button: 0, target: canvasObj });
  assert.equal(controls.sample(true, false, false).b & BTN.FIRE_P, 0);
  await Promise.resolve();
  await Promise.resolve();

  shouldReject = false;
  canvasBus.emit('mousedown', { button: 0, target: canvasObj });
  assert.equal(controls.locked, true);
  assert.equal(controls.lastClickWasLock, true, 'lock-reacquisition click after Esc throttle still suppresses fire and build');
  assert.equal(controls.sample(true, false, false).b & BTN.FIRE_P, 0);
});
