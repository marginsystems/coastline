import assert from 'node:assert/strict';
import test from 'node:test';
import { GRASS_LAMP_GLSL, GRASS_LAMPS, glowGrass, grassLamps, grassLightAt, paintGrassLight, type GrassLamp } from './grass-lamps.ts';

const lamps: readonly GrassLamp[] = [{ x: 10, z: -20, reach: [17, 17, 17, 4] }, { x: 150, z: 90, reach: [17, 17, 17, 17] }];

function painted(x: number, z: number): number {
  const { image } = grassLamps.uGrassLight.value, bytes = Uint8Array.from(image.data ?? []), area = grassLamps.uGrassArea.value;
  const col = Math.floor((x - area.x) * area.z * image.width), row = Math.floor((z - area.y) * area.w * image.height);
  return (bytes[row * image.width + col] ?? 0) / 255;
}

test('grass light is strongest at the lamp and ends where the lit ground ends', () => {
  const [lamp] = lamps;
  assert.ok(lamp);
  assert.equal(grassLightAt(lamp, 10, -20), 1);
  assert.ok(grassLightAt(lamp, 14, -20) > grassLightAt(lamp, 18, -20));
  assert.equal(grassLightAt(lamp, 10, -15.9), 0);
  assert.ok(grassLightAt(lamp, 10, -25) > 0.2);
  assert.equal(grassLightAt(lamp, 28, -20), 0);
});

test('the painted map holds the light of every lamp and nothing between them', () => {
  paintGrassLight(lamps);
  for (const { x, z } of lamps) assert.ok(painted(x, z) > 0.85, `${painted(x, z)}`);
  assert.ok(Math.abs(painted(150, 98) - 0.39) < 0.12, `${painted(150, 98)}`);
  assert.equal(painted(80, 30), 0);
  paintGrassLight(lamps.slice(1));
  assert.ok(painted(150, 90) > 0.85);
  paintGrassLight([]);
  assert.ok(Uint8Array.from(grassLamps.uGrassLight.value.image.data ?? [1]).every((value) => value === 0));
});

test('daylight switches the grass light off', () => {
  glowGrass([1, 0.5, 0.25], 10);
  assert.deepEqual(grassLamps.uGrassGlow.value.toArray(), [10, 5, 2.5].map((value) => value * GRASS_LAMPS.share));
  glowGrass([1, 0.5, 0.25], 0);
  assert.equal(grassLamps.uGrassGlow.value.length(), 0);
  assert.match(GRASS_LAMP_GLSL, /uGrassGlow\.x <= 0\.0/);
});
