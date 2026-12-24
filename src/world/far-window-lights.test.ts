import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FAR_WINDOWS, FAR_WINDOW_AXIS_GLSL, farWindowGain } from './far-window-lights.ts';

interface AxisShader {
  farLevel(soft: number): number;
  farSize(level: number): number;
  farMerge(level: number): number;
  farAnchor(window: number, size: number, pick: number): number;
  farPane(window: number, size: number, soft: number, low: number, high: number): number;
}

const fract = (value: number): number => value - Math.floor(value);
const smoothstep = (low: number, high: number, value: number): number => {
  const t = Math.min(1, Math.max(0, (value - low) / (high - low)));
  return t * t * (3 - 2 * t);
};
const script = FAR_WINDOW_AXIS_GLSL.replace(/float (\w+)\(([^)]*)\) \{/g, (_, name: string, inputs: string) => `function ${name}(${inputs.replaceAll('float ', '')}) {`);
const shader: AxisShader = new Function('max', 'log2', 'floor', 'exp2', 'mod', 'fract', 'smoothstep', `${script}\nreturn { farLevel, farSize, farMerge, farAnchor, farPane };`)(
  Math.max, Math.log2, Math.floor, (value: number) => 2 ** value, (value: number, size: number) => value - size * Math.floor(value / size), fract, smoothstep,
);

const litShare = 0.14;
const hash = (x: number, y: number): number => fract(Math.sin(x * 41.3 + y * 289.1) * 43758.5453);
const lit = (x: number, y: number): number => hash(x, y) > 1 - litShare ? 1 : 0;

function group(x: number, y: number, soft: readonly [number, number], width: number, height: number): number {
  const { pane } = FAR_WINDOWS, floorAt = shader.farAnchor(y, height, 0.37);
  return lit(shader.farAnchor(x, width, hash(floorAt, 5.7)), floorAt) * farWindowGain()
    * shader.farPane(x, width, soft[0], ...pane.x) * shader.farPane(y, height, soft[1], ...pane.y);
}

function light(x: number, y: number, soft: readonly [number, number]): number {
  const [across, up] = [shader.farLevel(soft[0]), shader.farLevel(soft[1])];
  const [width, height, wide, tall] = [shader.farSize(across), shader.farSize(up), shader.farMerge(across), shader.farMerge(up)];
  return (group(x, y, soft, width, height) * (1 - wide) + group(x, y, soft, width * 2, height) * wide) * (1 - tall)
    + (group(x, y, soft, width, height * 2) * (1 - wide) + group(x, y, soft, width * 2, height * 2) * wide) * tall;
}

function patch(footprint: readonly [number, number], shift: number, pixels = 72): number {
  const soft = [footprint[0] * 1.2, footprint[1] * 1.2] as const;
  let sum = 0;
  for (let i = 0; i < pixels; i++) for (let j = 0; j < pixels; j++) sum += light((i + shift) * footprint[0], (j + shift * 0.6) * footprint[1], soft);
  return sum / pixels ** 2;
}

const FOOTPRINTS = [[0.25, 0.25], [0.35, 0.3], [0.9, 0.3], [1.8, 0.4], [0.5, 0.5], [0.8, 1.1]] as const;

test('merged lights give off as much light as the windows they stand for', () => {
  const { x, y } = FAR_WINDOWS.pane, [low, high] = FAR_WINDOWS.spread;
  assert.ok(Math.abs(farWindowGain() * (x[1] - x[0]) * (y[1] - y[0]) - FAR_WINDOWS.energy) < 1e-9);
  assert.equal((low + high) / 2, 1);
});

test('a merged light stands for one of the lights it replaces, so driving closer never swaps it for another', () => {
  for (const pick of [0, 0.21, 0.5, 0.73, 0.999]) {
    for (let size = 1; size <= 256; size *= 2) {
      for (let window = 0.5; window < 1024; window += size * 0.37) {
        const joined = shader.farAnchor(window, size * 2, pick);
        assert.equal(shader.farAnchor(joined, size, pick), joined, `size ${size} at ${window}`);
        assert.equal(Math.floor(joined / (size * 2)), Math.floor(window / (size * 2)));
      }
    }
  }
});

test('the smallest merged lights are the real windows', () => {
  assert.equal(shader.farSize(shader.farLevel(FAR_WINDOWS.hold[0])), 1);
  for (let window = 0.5; window < 40; window++) assert.equal(shader.farAnchor(window, 1, 0.6), Math.floor(window));
});

test('a wall with a blank column every few windows keeps lights at any distance', () => {
  for (const every of [3, 4, 5, 6]) {
    for (let blank = 0; blank < every; blank++) {
      for (const size of [2, 4, 8, 16]) {
        const open = Array.from({ length: 64 }, (_, floorAt) => shader.farAnchor(0.5, size, hash(floorAt, 5.7)) % every !== blank).filter(Boolean).length;
        assert.ok(open > 20, `column ${blank} of ${every}, size ${size}: ${open} of 64 floors open`);
      }
    }
  }
});

test('the size changes only once the bigger lights have fully taken over', () => {
  for (let step = 1; step < 6; step++) {
    const edge = FAR_WINDOWS.cell * 2 ** step, before = shader.farLevel(edge * 0.9999), after = shader.farLevel(edge * 1.0001);
    assert.equal(shader.farMerge(before), 1);
    assert.equal(shader.farMerge(after), 0);
    assert.equal(shader.farSize(before) * 2, shader.farSize(after));
  }
});

test('a wall keeps its brightness while the view slides by less than a pixel', () => {
  for (const footprint of FOOTPRINTS) {
    const seen = Array.from({ length: 8 }, (_, step) => patch(footprint, step / 8));
    const mean = seen.reduce((sum, value) => sum + value) / seen.length, swing = (Math.max(...seen) - Math.min(...seen)) / mean;
    assert.ok(swing < 0.08, `${footprint.join(' by ')}: ${(swing * 100).toFixed(1)}%`);
  }
});

test('no light jumps while driving closer', () => {
  let worst = 0;
  for (let i = 0; i < 400; i++) {
    const x = 3.37 + i * 0.731, y = 2.11 + i * 0.437;
    for (let soft = 0.3; soft < 5; soft *= 1.01) worst = Math.max(worst, Math.abs(light(x, y, [soft * 1.01, soft * 1.01]) - light(x, y, [soft, soft])));
  }
  assert.ok(worst < 0.06, `largest change per 1% of distance is ${worst.toFixed(3)}`);
});
