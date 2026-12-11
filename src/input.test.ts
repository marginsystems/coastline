import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BTN } from '../sim/input.ts';
import { createControls, INPUT_TUNE, shouldAcceptWheelSwap } from './input.ts';

test('shouldAcceptWheelSwap filters tiny jitter and debounces rapid trackpad bursts', () => {
  assert.equal(shouldAcceptWheelSwap(2, 1000, -Infinity), false);
  assert.equal(shouldAcceptWheelSwap(12, 1000, -Infinity), true);
  assert.equal(shouldAcceptWheelSwap(12, 1000 + INPUT_TUNE.wheelSwapCooldownMs - 10, 1000), false);
  assert.equal(shouldAcceptWheelSwap(-12, 1000 + INPUT_TUNE.wheelSwapCooldownMs, 1000), true);
});

test('ControlLeft emits crouch edge for sprint-sliding and wheel swap notifies listeners once per flick', () => {
  const winListeners = new Map<string, ((e: Record<string, unknown>) => void)[]>();
  const docListeners = new Map<string, (() => void)[]>();
  const canvas = { addEventListener: () => {} } as unknown as HTMLCanvasElement;
  const doc = {
    pointerLockElement: null as unknown,
    addEventListener: (type: string, fn: () => void) => {
      const list = docListeners.get(type) ?? [];
      list.push(fn);
      docListeners.set(type, list);
    },
  };
  const win = {
    document: doc,
    addEventListener: (type: string, fn: (e: Record<string, unknown>) => void) => {
      const list = winListeners.get(type) ?? [];
      list.push(fn);
      winListeners.set(type, list);
    },
  } as unknown as Window;

  const controls = createControls(win, canvas);
  let swapCallbacks = 0;
  controls.onWeaponSwap(() => { swapCallbacks++; });

  controls.sample(true, false, false);
  for (const fn of winListeners.get('keydown') ?? []) fn({ code: 'ControlLeft', target: null });
  const first = controls.sample(true, false, false);
  assert.notEqual(first.b & BTN.CROUCH, 0, 'ControlLeft holds crouch bit');
  assert.notEqual(first.b & BTN.CROUCH_P, 0, 'ControlLeft triggers crouch press edge for sprint slide');
  const second = controls.sample(true, false, false);
  assert.notEqual(second.b & BTN.CROUCH, 0, 'ControlLeft remains held');
  assert.equal(second.b & BTN.CROUCH_P, 0, 'crouch press edge clears after first tick');

  doc.pointerLockElement = canvas;
  for (const fn of docListeners.get('pointerlockchange') ?? []) fn();
  for (const fn of winListeners.get('wheel') ?? []) fn({ deltaY: 18 });
  for (const fn of winListeners.get('wheel') ?? []) fn({ deltaY: 16 });
  const afterWheel = controls.sample(true, false, false);
  assert.notEqual(afterWheel.b & BTN.SWAP_P, 0, 'wheel flick triggers weapon swap');
  assert.equal(swapCallbacks, 1, 'rapid consecutive wheel events within cooldown debounce to one swap');
});
