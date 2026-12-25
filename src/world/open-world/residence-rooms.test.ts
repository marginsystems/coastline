import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Color } from 'three';
import { RENDER } from '../../render/stage.ts';
import { RESIDENCE_LOOKS } from './residence-models.ts';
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

test('every wall and curtain colour reaches the shader', () => {
  for (const tint of [...RESIDENCE_ROOMS.walls, ...RESIDENCE_ROOMS.cloths]) {
    assert.ok(RESIDENCE_ROOM_GLSL.includes(`vec3(${tint.map((value) => value.toFixed(3)).join(', ')})`), tint.join(', '));
  }
});

test('the room is only traced for windows near enough to show it', () => {
  const [near, away] = RESIDENCE_ROOMS.fade;
  assert.ok(near < away);
  const window = RESIDENCE_ROOM_GLSL.slice(RESIDENCE_ROOM_GLSL.indexOf('vec3 homeWindow('));
  assert.ok(window.includes('bool flatly = fade >= 1.0'));
  assert.match(window, /if \(!flatly && curtain < 0\.99\) \{[^}]*near = homeRoom\(/);
  assert.equal(window.split('homeRoom(').length, 2);
});

test('by day the back of a room and its lamp are darker than the curtains, and the curtains darker than a white wall', () => {
  const { cloths, dayCloth, dayFar, daylight, dayFalloff, depth, walls, bulb, lampDepth, folds } = RESIDENCE_ROOMS;
  const lit = (paint: number, metres: number): number => paint * daylight / (1 + metres ** 2 * dayFalloff);
  const dark = Math.max(lit(Math.max(...walls.map(brightness)), depth[0]), lit(bulb, depth[0] * lampDepth), brightness(dayFar));
  const wall = Math.max(...Object.values(RESIDENCE_LOOKS).flatMap((look) => look.walls).map((coat) => {
    const { r, g, b } = new Color(coat);
    return brightness([r, g, b]);
  }));
  for (const tint of cloths) {
    const cloth = brightness(tint) * dayCloth;
    assert.ok(cloth * (1 - folds) > dark && cloth * (1 + folds) < wall / 2, `${cloth} against a room of ${dark} and a wall of ${wall}`);
  }
});

test('window glass reflects more than plain paint by day and less than it at night', () => {
  const { day, night } = RESIDENCE_ROOMS.glassShine, paint = 0.04;
  assert.ok(day > paint * 2 && day < paint * 5);
  assert.ok(night > 0 && night < paint);
  assert.ok(RESIDENCE_ROOMS.nightGlint > 0.02 && RESIDENCE_ROOMS.nightGlint < 0.3);
});
