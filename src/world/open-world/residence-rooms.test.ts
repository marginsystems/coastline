import assert from 'node:assert/strict';
import { test } from 'node:test';
import { RENDER } from '../../render/stage.ts';
import { RESIDENCE_ROOM_GLSL, RESIDENCE_ROOMS } from './residence-rooms.ts';

const brightness = ([r, g, b]: readonly [number, number, number]): number => r * 0.2126 + g * 0.7152 + b * 0.0722;

test('a lit room never gets bright enough to bloom', () => {
  assert.ok(RESIDENCE_ROOMS.peak < RENDER.bloomThreshold);
});

test('a window keeps its brightness when the room fades to a flat glow far away', () => {
  const { light, cloth, cloths, far } = RESIDENCE_ROOMS;
  const curtains = cloths.map((tint) => brightness([tint[0] * light[0], tint[1] * light[1], tint[2] * light[2]]) * cloth);
  const flat = brightness(far);
  assert.ok(flat > Math.min(...curtains) && flat < Math.max(...curtains) * 1.6, `${flat} against ${curtains.join(', ')}`);
});

test('every wall and curtain colour can be picked', () => {
  for (const tint of [...RESIDENCE_ROOMS.walls, ...RESIDENCE_ROOMS.cloths]) {
    assert.ok(RESIDENCE_ROOM_GLSL.includes(`vec3(${tint.map((value) => value.toFixed(3)).join(', ')})`), tint.join(', '));
  }
});

test('the room is only traced for windows near enough to show it', () => {
  const [near, away] = RESIDENCE_ROOMS.fade;
  assert.ok(near < away);
  assert.ok(RESIDENCE_ROOM_GLSL.indexOf('return far;') < RESIDENCE_ROOM_GLSL.indexOf('homeRoom(p, size, ray, seed)'));
});
