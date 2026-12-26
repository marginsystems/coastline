import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { createLensShader, LENS_DROPS, LENS_WATER } from './lens-pass.ts';
import { joinBeads, LENS_RAIN as cfg, LensRain, type LensBead } from './lens-rain.ts';

const aspect = cfg.width / cfg.height;

function bead(values: Partial<LensBead>): LensBead {
  return {
    x: 0, y: cfg.height / 2, vx: 0, vy: 0, r: 4,
    age: 1, life: 6, pin: 5, phase: 0, distance: 0, ...values,
  };
}

function withBeads(...drops: LensBead[]): LensRain {
  const lens = new LensRain();
  lens.update(0, aspect, 1, 0);
  for (const d of lens.drops) d.r = 0;
  for (const [i, drop] of drops.entries()) lens.drops[i] = drop;
  return lens;
}

function close(actual: number, expected: number): void {
  assert.ok(Math.abs(actual - expected) < 1e-8, `expected ${expected}, got ${actual}`);
}

test('coalescence conserves water, centre of mass and momentum below the radius cap', () => {
  const a = bead({ x: 12, y: 21, r: 3, vx: -5, vy: 30, life: 2 });
  const b = bead({ x: 15, y: 23, r: 2, vx: 10, vy: -40, age: 2, life: 9 });
  const initial = { ...a };
  joinBeads(a, b);
  assert.equal(b.r, 0);
  close(a.r ** 3, 27 + 8);
  for (const key of ['x', 'y', 'vx', 'vy'] as const) {
    close(a[key] * a.r ** 3, initial[key] * 27 + b[key] * 8);
  }
  assert.equal(a.life - a.age, 7);
});

test('overlapping drops join the larger bead up to the cap and leave distant beads alone', () => {
  const small = bead({ r: 3 });
  const large = bead({ x: 2, r: cfg.maxRadius });
  const other = bead({ y: 32 });
  const lens = withBeads(small, large, other);
  lens.update(0, aspect, 1, 0);
  assert.equal(small.r, 0);
  assert.equal(large.r, cfg.maxRadius);
  assert.equal(other.r, 4);
});

test('small drops stay pinned until airflow unpins them while heavier drops slide under gravity', () => {
  const left = bead({ x: -180 });
  const right = bead({ x: 180 });
  const heavy = bead({ r: 7 });
  const lens = withBeads(left, right, heavy);
  lens.update(cfg.step, aspect, 0, 0);
  assert.equal(left.x, -180);
  assert.equal(right.x, 180);
  assert.equal(right.y, cfg.height / 2);
  assert.ok(heavy.y < cfg.height / 2);
  lens.update(cfg.step, aspect, 0, cfg.speedRange[1]);
  assert.ok(left.x < -180 && right.x > 180);
});

test('a slipping bead sheds a smaller stationary trail behind it without creating water', () => {
  const moving = bead({ r: 7, vy: -80, distance: cfg.shedDistance - 0.1 });
  const lens = withBeads(moving);
  lens.update(cfg.step, aspect, 0.1, 0);
  const trail = lens.drops.find(d => d !== moving && d.r > 0);
  assert.ok(trail && trail.y > moving.y && trail.r < moving.r);
  assert.equal(Math.hypot(trail.vx, trail.vy), 0);
  close(moving.r ** 3 + trail.r ** 3, 7 ** 3);
});

test('shelter leaves residual water, then clears the lens and stops texture uploads until rain resumes', () => {
  const lens = new LensRain();
  const initial = lens.texture.version;
  assert.equal(lens.update(cfg.step, aspect, 0, 0), false);
  assert.equal(lens.texture.version, initial);
  assert.equal(lens.update(cfg.step, aspect, 1, 0), true);
  assert.ok(lens.pixels.some(Boolean));
  assert.equal(lens.update(cfg.step, aspect, 0, 0), true);
  assert.ok(lens.pixels.some(Boolean));
  for (let i = 0; i <= Math.ceil(cfg.drySeconds / cfg.maxFrame); i++) lens.update(cfg.maxFrame, aspect, 0, 0);
  assert.equal(lens.drops.some(d => d.r > 0), false);
  assert.equal(lens.pixels.some(Boolean), false);
  const dry = lens.texture.version;
  assert.equal(lens.update(cfg.step, aspect, 0, 0), false);
  assert.equal(lens.texture.version, dry);
  assert.equal(lens.update(cfg.step, aspect, 1, 0), true);
  assert.ok(lens.texture.version > dry && lens.pixels.some(Boolean));
});

test('trace exposure under cover dries the lens without leaving new beads or trails', () => {
  const moving = bead({ r: 7, vy: -80, distance: cfg.shedDistance });
  const lens = withBeads(moving);
  lens.update(cfg.step, aspect, cfg.dryThreshold, 0);
  assert.equal(lens.drops.filter(d => d.r > 0).length, 1);
  close(moving.life - moving.age, cfg.drySeconds);
  for (let i = 0; i < 20; i++) lens.update(cfg.maxFrame, aspect, cfg.dryThreshold, 0);
  const dry = lens.texture.version;
  assert.equal(lens.update(cfg.step, aspect, 0.001, 0), false);
  assert.equal(lens.texture.version, dry);
  assert.equal(lens.update(cfg.step, aspect, 0.1, 0), true);
  assert.ok(lens.pixels.some(Boolean));
});

test('the seeded storm stays bounded and replays exactly across frame stalls and saturated exposure', () => {
  const a = new LensRain(), b = new LensRain();
  const pixels = a.pixels;
  const pool = a.drops.slice();
  for (let i = 0; i < 8; i++) {
    a.update(4, 4, 3, cfg.speedRange[1]);
    b.update(cfg.maxFrame, 4, 1, cfg.speedRange[1]);
  }
  assert.equal(a.drops.length, cfg.capacity);
  assert.ok(a.drops.every((d, i) => d === pool[i] && d.r >= 0 && d.r <= cfg.maxRadius));
  assert.ok(a.drops.some(d => d.r > 0 && d.vx !== 0));
  assert.equal(a.pixels, pixels);
  assert.deepEqual(a.drops, b.drops);
  assert.deepEqual(a.pixels, b.pixels);
});

test('resizing preserves bead size and distance from centre in units of screen height', () => {
  const drop = bead({ x: 96 });
  const lens = withBeads(drop);
  const centre = (cfg.height / 2) * cfg.width + cfg.width / 2;
  const heightAt = (x: number) => lens.pixels[centre + x] ?? 0;
  lens.update(cfg.step, aspect, 0, 0);
  assert.ok(heightAt(96) > heightAt(99) && heightAt(99) > 0);
  assert.equal(heightAt(101), 0);
  lens.update(cfg.step, aspect / 2, 0, 0);
  assert.equal(heightAt(96), 0);
  assert.ok(heightAt(192) > heightAt(198) && heightAt(198) > 0);
  assert.equal(heightAt(201), 0);
  assert.equal(drop.x, 96);
});

test('the lens reads a linear single-channel height field and keeps a clear zone around the player', () => {
  const lens = new LensRain();
  assert.equal(lens.texture.image.data, lens.pixels);
  assert.equal(lens.texture.format, THREE.RedFormat);
  assert.equal(lens.texture.colorSpace, THREE.NoColorSpace);
  assert.equal(lens.texture.minFilter, THREE.LinearFilter);
  assert.equal(lens.texture.magFilter, THREE.LinearFilter);
  const shader = createLensShader();
  assert.equal(shader.uniforms[LENS_DROPS]?.value, 0);
  assert.ok(shader.uniforms[LENS_WATER]);
  assert.match(shader.fragmentShader, /texture2D\(uLensWater, vUv\)\.r/);
  assert.match(shader.fragmentShader, /refract\(/);
  assert.ok(shader.fragmentShader.includes(`smoothstep(${cfg.clearRadius.join(', ')}, length(zone))`));
});
