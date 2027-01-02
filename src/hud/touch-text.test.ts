import assert from 'node:assert/strict';
import { test } from 'node:test';
import { keyless, touchFirst } from './touch-text.ts';

const screen = (coarse: boolean) => ({ matchMedia: () => ({ matches: coarse }) }) as unknown as Window;

test('only a device that is used with a finger counts as touch first', () => {
  assert.equal(touchFirst(screen(true)), true);
  assert.equal(touchFirst(screen(false)), false);
  assert.equal(touchFirst(undefined), false);
});

test('key names leave the text on a touch screen and stay on a computer', () => {
  assert.equal(keyless('[F] Enter Coupe', true), 'Enter Coupe');
  assert.equal(keyless('Pistol Empty · [Q] Switch Weapon', true), 'Pistol Empty · Switch Weapon');
  assert.equal(keyless('[F] Enter Coupe', false), '[F] Enter Coupe');
  assert.equal(keyless('Malibu Hospital', true), 'Malibu Hospital');
});
