import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BTN } from '../../sim/input.ts';
import { createControls } from '../input.ts';
import { createTouchHolds, createTouchTarget, stickCodes, TOUCH_BUTTONS, touchMode, type TouchMode, type TouchScene } from './touch-controls.ts';

const scene = (over: Partial<TouchScene>): TouchScene => ({
  modeKind: 'driving', alive: true, flying: false, phoneOpen: false, covered: false, ...over,
});

test('the buttons follow what the player is doing and leave when something covers the game', () => {
  assert.equal(touchMode(scene({})), 'drive');
  assert.equal(touchMode(scene({ flying: true })), 'fly');
  assert.equal(touchMode(scene({ modeKind: 'on-foot', flying: true })), 'foot');
  assert.equal(touchMode(scene({ modeKind: 'entering-vehicle' })), 'foot');
  assert.equal(touchMode(scene({ phoneOpen: true })), 'phone');
  assert.equal(touchMode(scene({ covered: true, phoneOpen: true })), 'off');
  assert.equal(touchMode(scene({ alive: false })), 'off');
});

test('a phone player can drive, leave the car, walk back in and fight', () => {
  const codes = (mode: TouchMode): readonly string[] => TOUCH_BUTTONS.filter((button) => button.modes.includes(mode)).map((button) => button.code);
  for (const code of ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'Space', 'ShiftLeft', 'KeyF', 'KeyR']) assert.ok(codes('drive').includes(code), `driving needs ${code}`);
  for (const code of ['Space', 'KeyC']) assert.ok(codes('fly').includes(code), `flying needs ${code}`);
  for (const code of ['KeyF', 'Mouse0', 'Mouse2', 'KeyQ', 'KeyR', 'Space']) assert.ok(codes('foot').includes(code), `walking needs ${code}`);
  assert.ok(codes('phone').includes('KeyN'), 'the phone can be put away again');
  for (const mode of ['drive', 'fly', 'foot', 'phone'] as const) assert.equal(new Set(codes(mode)).size, codes(mode).length, `${mode} has two buttons for one key`);
});

test('the stick walks in eight directions, rests in the middle and sprints at the rim', () => {
  assert.deepEqual(stickCodes(0, 0, 60), []);
  assert.deepEqual(stickCodes(5, -5, 60), []);
  assert.deepEqual(stickCodes(0, -30, 60), ['KeyW']);
  assert.deepEqual(stickCodes(0, 30, 60), ['KeyS']);
  assert.deepEqual(stickCodes(-30, 0, 60), ['KeyA']);
  assert.deepEqual(stickCodes(30, 0, 60), ['KeyD']);
  assert.deepEqual(stickCodes(25, -25, 60), ['KeyW', 'KeyD']);
  assert.deepEqual(stickCodes(0, -80, 60), ['KeyW', 'ShiftLeft']);
  assert.deepEqual(stickCodes(0, -30, 0), []);
});

test('a key stays down until the last finger leaves it and nothing stays stuck', () => {
  const sent: string[] = [];
  const holds = createTouchHolds({ press: (code) => sent.push(`+${code}`), release: (code) => sent.push(`-${code}`) });
  holds.press('KeyW');
  holds.press('KeyW');
  holds.release('KeyW');
  assert.deepEqual(sent, ['+KeyW']);
  holds.release('KeyW');
  holds.release('KeyW');
  assert.deepEqual(sent, ['+KeyW', '-KeyW']);
  holds.press('KeyW');
  holds.press('Space');
  holds.releaseAll();
  holds.release('KeyW');
  assert.deepEqual(sent.slice(2), ['+KeyW', '+Space', '-KeyW', '-Space']);
});

test('touches reach the game as the keys, clicks and looks it already understands', () => {
  class KeyEvent extends Event {
    readonly code: string;
    constructor(type: string, init: { code: string }) { super(type); this.code = init.code; }
  }
  class ClickEvent extends Event {
    readonly button: number;
    constructor(type: string, init: { button: number }) { super(type); this.button = init.button; }
  }
  const before = { key: globalThis.KeyboardEvent, mouse: globalThis.MouseEvent };
  Object.assign(globalThis, { KeyboardEvent: KeyEvent, MouseEvent: ClickEvent });
  try {
    const page = Object.assign(new EventTarget(), { pointerLockElement: null, activeElement: null });
    const win = Object.assign(new EventTarget(), { document: page }) as unknown as Window;
    let locks = 0;
    const canvas = Object.assign(new EventTarget(), { requestPointerLock: () => { locks++; } }) as unknown as HTMLCanvasElement;
    const controls = createControls(win, canvas, undefined, undefined, undefined, () => false);
    const target = createTouchTarget(win, canvas, controls.look);

    controls.sample(true, false, true);
    target.press('KeyW');
    target.press('KeyA');
    const driving = controls.sample(true, false, true).b;
    assert.equal(driving & (BTN.FWD | BTN.LEFT), BTN.FWD | BTN.LEFT);
    target.release('KeyW');
    target.release('KeyA');
    assert.equal(controls.sample(true, false, true).b & (BTN.FWD | BTN.LEFT), 0);
    target.look(12, -5);
    assert.deepEqual(controls.readDriveLook(), { pixelsX: 12, pixelsY: -5, back: false });

    controls.sample(true, false, false);
    const yaw = controls.yaw;
    target.look(30, 0);
    assert.ok(controls.yaw < yaw, 'dragging right turns right');
    target.press('Mouse0');
    assert.notEqual(controls.sample(true, false, false).b & BTN.FIRE, 0);
    target.release('Mouse0');
    assert.equal(controls.sample(true, false, false).b & BTN.FIRE, 0);
    target.press('Mouse2');
    assert.notEqual(controls.sample(true, false, false).b & BTN.ADS, 0);
    target.release('Mouse2');
    assert.equal(locks, 0, 'a touch screen never asks for the mouse');
  } finally {
    Object.assign(globalThis, { KeyboardEvent: before.key, MouseEvent: before.mouse });
  }
});
