import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BTN } from '../sim/input.ts';
import { createControls, INPUT_TUNE, sanitizeMouseDelta, stepWheelSwap } from './input.ts';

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

test('controls isolate KeyV zoom from shoulder flip, suppress stray pointer-lock shots, and preserve FIFO commands', () => {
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
  let building = true;
  const controls = createControls(winObj as unknown as Window, canvasObj as unknown as HTMLCanvasElement, undefined, () => building);
  for (const [code, edge] of [['KeyQ', BTN.SWAP_P], ['KeyR', BTN.RELOAD_P], ['KeyE', BTN.INTERACT_P]] as const) {
    building = true;
    winBus.emit('keydown', { code });
    const chosen = controls.sample(true, false, false);
    assert.equal(chosen.b & (edge | BTN.INTERACT), 0);
    winBus.emit('keyup', { code });
    building = false;
    winBus.emit('keydown', { code });
    assert.equal(controls.sample(true, false, false).b & edge, edge);
    winBus.emit('keyup', { code });
  }

  controls.sample(true, false, true);
  winBus.emit('keydown', { code: 'KeyQ', target: null });
  const driveFrame = controls.sample(true, false, true);
  assert.equal(driveFrame.b & BTN.SWAP_P, 0, 'KeyQ while driving must not swap weapon slot');
  winBus.emit('keyup', { code: 'KeyQ' });

  controls.sample(true, false, false);
  winBus.emit('keydown', { code: 'KeyV', target: null });
  const zoomFrame = controls.sample(true, false, false);
  assert.equal(zoomFrame.b & BTN.SHOULDER_L, 0, 'KeyV must not flip camera shoulder');
  assert.ok(zoomFrame.b & BTN.ADS);
  building = true;
  assert.equal(controls.sample(true, false, false).b & BTN.ADS, 0);
  building = false;
  assert.equal(controls.sample(true, false, true).b & BTN.ADS, 0);
  winBus.emit('keyup', { code: 'KeyV' });
  assert.equal(controls.sample(true, false, false).b & BTN.ADS, 0);

  winBus.emit('keydown', { code: 'KeyY', target: null });
  const shoulderFrame = controls.sample(true, false, false);
  assert.notEqual(shoulderFrame.b & BTN.SHOULDER_L, 0, 'KeyY on foot toggles left shoulder');
  winBus.emit('keyup', { code: 'KeyY' });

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

test('stepWheelSwap filters jitter and debounces sustained trackpad momentum tails to one swap', () => {
  const jitter = stepWheelSwap(2, 1000, -Infinity);
  assert.equal(jitter.swap, false);
  assert.equal(jitter.lastEventMs, -Infinity);

  const first = stepWheelSwap(18, 1000, jitter.lastEventMs);
  assert.equal(first.swap, true);
  assert.equal(first.lastEventMs, 1000);

  let last = first.lastEventMs;
  for (const t of [1080, 1160, 1240, 1320, 1400]) {
    const tail = stepWheelSwap(12, t, last);
    assert.equal(tail.swap, false, `momentum event at ${t}ms stays suppressed`);
    last = tail.lastEventMs;
  }
  const nextFlick = stepWheelSwap(-14, last + INPUT_TUNE.wheelSwapCooldownMs, last);
  assert.equal(nextFlick.swap, true, 'fresh flick after momentum stops triggers next swap');
});

test('ControlLeft emits crouch edge for sprint-sliding and wheel swap notifies listeners once per flick', () => {
  const winBus = makeEmitter();
  const docBus = makeEmitter();
  const canvasBus = makeEmitter();
  const docObj = {
    pointerLockElement: null as unknown,
    addEventListener: docBus.addEventListener,
  };
  const canvasObj = {
    addEventListener: canvasBus.addEventListener,
  };
  const winObj = {
    document: docObj,
    addEventListener: winBus.addEventListener,
  };
  const controls = createControls(winObj as unknown as Window, canvasObj as unknown as HTMLCanvasElement);
  let swapCallbacks = 0;
  controls.onWeaponSwap(() => { swapCallbacks++; });

  controls.sample(true, false, false);
  winBus.emit('keydown', { code: 'ControlLeft', target: null });
  const first = controls.sample(true, false, false);
  assert.notEqual(first.b & BTN.CROUCH, 0, 'ControlLeft holds crouch bit');
  assert.notEqual(first.b & BTN.CROUCH_P, 0, 'ControlLeft triggers crouch press edge for sprint slide');
  const second = controls.sample(true, false, false);
  assert.notEqual(second.b & BTN.CROUCH, 0, 'ControlLeft remains held');
  assert.equal(second.b & BTN.CROUCH_P, 0, 'crouch press edge clears after first tick');

  docObj.pointerLockElement = canvasObj;
  docBus.emit('pointerlockchange');
  winBus.emit('wheel', { deltaY: 18 });
  winBus.emit('wheel', { deltaY: 16 });
  const afterWheel = controls.sample(true, false, false);
  assert.notEqual(afterWheel.b & BTN.SWAP_P, 0, 'wheel flick triggers weapon swap');
  assert.equal(swapCallbacks, 1, 'rapid consecutive wheel events within cooldown debounce to one swap');
});

test('mousemove rejects Chromium pointer-lock spikes and routes locked deltas to drive look while driving', () => {
  assert.deepEqual(sanitizeMouseDelta(12, -8), { dx: 12, dy: -8 });
  assert.deepEqual(sanitizeMouseDelta(850, 0), { dx: 0, dy: 0 });
  assert.deepEqual(sanitizeMouseDelta(Number.NaN, 5), { dx: 0, dy: 0 });

  const winBus = makeEmitter();
  const docBus = makeEmitter();
  const canvasBus = makeEmitter();
  const docObj = {
    pointerLockElement: null as unknown,
    addEventListener: docBus.addEventListener,
  };
  const canvasObj = {
    addEventListener: canvasBus.addEventListener,
  };
  const winObj = {
    document: docObj,
    addEventListener: winBus.addEventListener,
  };
  const controls = createControls(winObj as unknown as Window, canvasObj as unknown as HTMLCanvasElement);
  docObj.pointerLockElement = canvasObj;
  docBus.emit('pointerlockchange');

  controls.sample(true, false, false);
  const startYaw = controls.yaw;
  winBus.emit('mousemove', { movementX: 900, movementY: -600 });
  assert.equal(controls.yaw, startYaw, 'huge pointer-lock spike must not snap aim');

  winBus.emit('mousemove', { movementX: 25, movementY: -10 });
  assert.notEqual(controls.yaw, startYaw, 'normal on-foot mouse delta rotates aim');
  const footYaw = controls.yaw;

  controls.sample(true, false, true);
  winBus.emit('mousemove', { movementX: 30, movementY: 14 });
  assert.equal(controls.yaw, footYaw, 'locked mousemove while driving must not spin hidden on-foot yaw');
  const look = controls.readDriveLook();
  assert.equal(look.pixelsX, 30);
  assert.equal(look.pixelsY, 14);
});

test('looking around the doorway works with and without pointer lock and leaves aim alone', () => {
  const win = makeEmitter(), doc = makeEmitter(), canvas = makeEmitter();
  const document = { ...doc, pointerLockElement: null as unknown };
  let entering = true;
  const controls = createControls({ ...win, document } as unknown as Window, canvas as unknown as HTMLCanvasElement, undefined, undefined, () => entering);
  controls.sample(true, false, false);
  const yaw = controls.yaw;
  win.emit('mousemove', { clientX: 100, clientY: 100, target: canvas });
  win.emit('mousemove', { clientX: 111, clientY: 116, target: canvas });
  const free = controls.freeLookYaw;
  assert.ok(free < 0 && controls.freeLookPitch < 0);
  document.pointerLockElement = canvas;
  doc.emit('pointerlockchange');
  win.emit('mousemove', { movementX: 19, movementY: -28 });
  controls.sample(true, false, false);
  assert.ok(controls.freeLookYaw < free && controls.freeLookPitch > 0);
  assert.equal(controls.yaw, yaw);
  entering = false;
  controls.sample(true, false, false);
  assert.equal(controls.freeLookYaw, 0);
  assert.equal(controls.freeLookPitch, 0);
});

test('driving clicks acquire pointer lock, suppress lock while overlays are open, and soft-lock or hide cursor on first drive key', async () => {
  const winBus = makeEmitter();
  const docBus = makeEmitter();
  const canvasBus = makeEmitter();
  const canvasClasses = new Set<string>();
  const bodyClasses = new Set<string>();
  const makeClassList = (set: Set<string>) => ({
    toggle(name: string, force?: boolean) {
      if (force === undefined) {
        if (set.has(name)) set.delete(name);
        else set.add(name);
      } else if (force) {
        set.add(name);
      } else {
        set.delete(name);
      }
    },
  });
  let lockRequests = 0;
  let shouldReject = true;
  let allowLock = true;
  const docObj = {
    pointerLockElement: null as unknown,
    body: { classList: makeClassList(bodyClasses) },
    addEventListener: docBus.addEventListener,
  };
  const canvasObj = {
    classList: makeClassList(canvasClasses),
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
  const controls = createControls(
    winObj as unknown as Window,
    canvasObj as unknown as HTMLCanvasElement,
    undefined,
    undefined,
    undefined,
    () => allowLock,
  );
  controls.sample(true, false, true);

  winBus.emit('keydown', { code: 'KeyW', target: null });
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(lockRequests, 1, 'initial drive key speculatively requests pointer lock');
  assert.equal(canvasClasses.has('drive-cursor-hidden'), true, 'idle canvas cursor hides while keyboard-driving unlocked');
  winBus.emit('keyup', { code: 'KeyW' });

  winBus.emit('mousemove', { clientX: 100, clientY: 100, target: canvasObj });
  winBus.emit('mousemove', { clientX: 102, clientY: 101, target: canvasObj });
  assert.equal(canvasClasses.has('drive-cursor-hidden'), true, 'small jitter does not flash cursor');
  assert.equal(controls.readDriveLook().pixelsX, 0, 'unlocked mouse movement does not jerk driving camera when pointer lock is available');

  winBus.emit('mousemove', { clientX: 106, clientY: 101, target: canvasObj });
  assert.equal(canvasClasses.has('drive-cursor-hidden'), false, 'cumulative movement beyond deadzone restores unlocked cursor');

  allowLock = false;
  shouldReject = false;
  canvasBus.emit('mousedown', { button: 0, target: canvasObj });
  assert.equal(lockRequests, 1, 'clicking canvas while overlay is open does not acquire pointer lock');
  assert.equal(controls.locked, false);

  allowLock = true;
  canvasBus.emit('mousedown', { button: 0, target: canvasObj });
  assert.equal(lockRequests, 2, 'clicking canvas while driving acquires pointer lock even after rejected speculative keydown');
  assert.equal(controls.locked, true);
  assert.equal(controls.lastClickWasLock, true);
  assert.equal(canvasClasses.has('pointer-locked'), true);
  assert.equal(bodyClasses.has('pointer-locked'), true);
  assert.equal(controls.sample(true, false, true).b & BTN.FIRE_P, 0);

  docObj.pointerLockElement = null;
  docBus.emit('pointerlockchange');
  assert.equal(controls.locked, false);
  assert.equal(canvasClasses.has('pointer-locked'), false);
  assert.equal(bodyClasses.has('pointer-locked'), false);

  shouldReject = true;
  for (let i = 0; i < INPUT_TUNE.maxLockRejects + 1; i++) {
    canvasBus.emit('mousedown', { button: 0, target: canvasObj });
    await Promise.resolve();
    await Promise.resolve();
  }
  shouldReject = false;
  canvasBus.emit('mousedown', { button: 0, target: canvasObj });
  assert.equal(controls.locked, true, 'driving retries pointer lock after Esc cooldown rejections');
});
