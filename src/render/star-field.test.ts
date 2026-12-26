import assert from 'node:assert/strict';
import { test } from 'node:test';
import { STAR_FIELD, STAR_SCALAR_GLSL, withoutStars } from './star-field.ts';

interface StarShader {
  starFlux(rank: number): number;
  starRadius(flux: number, pixel: number): number;
  starShape(apart: number, radius: number): number;
  starResolved(pixel: number): number;
  starBend(across: number): number;
  starCrowd(across: number, up: number): number;
  starGrid(slope: number): number;
  starSlope(grid: number): number;
}

const smoothstep = (low: number, high: number, value: number): number => {
  const t = Math.min(1, Math.max(0, (value - low) / (high - low)));
  return t * t * (3 - 2 * t);
};
const script = STAR_SCALAR_GLSL.replace(/float (\w+)\(([^)]*)\) \{/g, (_, name: string, inputs: string) => `function ${name}(${inputs.replaceAll('float ', '')}) {`);
const shader: StarShader = new Function('min', 'max', 'log2', 'exp2', 'atan', 'tan', 'sin', 'smoothstep', `${script}\nreturn { starFlux, starRadius, starShape, starResolved, starBend, starCrowd, starGrid, starSlope };`)(
  Math.min, Math.max, Math.log2, (value: number) => 2 ** value, Math.atan, Math.tan, Math.sin, smoothstep,
);

const VIEW_RADIANS = 1.05;
const pixelAt = (rows: number): number => VIEW_RADIANS / rows;
const ranks = Array.from({ length: 1000 }, (_, i) => (i + 0.5) / 1000);

test('most stars are faint and only a few are bright', () => {
  const flux = ranks.map((rank) => shader.starFlux(rank)), above = (level: number): number => flux.filter((value) => value > level).length / flux.length;
  assert.ok(above(0.4) < 0.12, `${above(0.4)}`);
  assert.ok(above(1.5) > 0.01 && above(1.5) < 0.04, `${above(1.5)}`);
  assert.ok(Math.max(...flux) <= STAR_FIELD.brightest && Math.min(...flux) >= STAR_FIELD.faintest);
});

test('stars are spread unevenly like a real sky, with most cells empty and no straight rows', () => {
  const half = STAR_FIELD.cellsAcross / 2, cells = Array.from({ length: STAR_FIELD.cellsAcross ** 2 }, (_, i) => shader.starCrowd(i % STAR_FIELD.cellsAcross - half, Math.floor(i / STAR_FIELD.cellsAcross) - half));
  const share = cells.reduce((sum, crowd) => sum + crowd, 0) / cells.length * STAR_FIELD.share;
  assert.ok(share > 0.12 && share < 0.2, `${share}`);
  assert.ok(Math.max(...cells) > Math.min(...cells) * 4);
  const bends = Array.from({ length: 30 }, (_, x) => shader.starBend(x));
  assert.ok(Math.max(...bends) - Math.min(...bends) > 1.5);
  assert.ok(STAR_FIELD.shift > 1);
});

test('a star is a fine point on every screen, yet never thinner than a pixel', () => {
  for (const rows of [430, 720, 1006, 1440, 2012]) {
    const pixel = pixelAt(rows);
    for (const rank of [0.001, 0.05, 0.5, 1]) {
      const wide = 2 * shader.starRadius(shader.starFlux(rank), pixel) * Math.sqrt(Math.LN2) / pixel;
      assert.ok(wide > 1.6 && wide < 4, `${rows} rows, rank ${rank}: ${wide.toFixed(2)} px`);
    }
  }
});

test('a star fades out before the edge of its cell cuts it', () => {
  for (const rows of [600, 720, 1006, 2012]) {
    const nearest = Math.PI / 2 / STAR_FIELD.cellsAcross * STAR_FIELD.margin * 0.8 * Math.cos(Math.atan(STAR_FIELD.bend * STAR_FIELD.bendRate)), radius = shader.starRadius(STAR_FIELD.brightest, pixelAt(rows));
    assert.ok(shader.starShape(nearest, radius) < 0.12, `${rows} rows: ${shader.starShape(nearest, radius).toFixed(3)}`);
  }
});

test('each side of the sky is split into whole cells and back', () => {
  assert.ok(Math.abs(shader.starGrid(1) - STAR_FIELD.cellsAcross / 2) < 1e-4);
  for (let grid = 0.5 - STAR_FIELD.cellsAcross / 2; grid < STAR_FIELD.cellsAcross / 2; grid += 0.7) assert.ok(Math.abs(shader.starGrid(shader.starSlope(grid)) - grid) < 1e-9);
});

test('stars show on ordinary windows and fade where a pixel is too coarse to hold one', () => {
  assert.equal(shader.starResolved(pixelAt(500)), 1);
  assert.equal(shader.starResolved(pixelAt(250)), 0);
});

test('the light probe is drawn without stars, and they come back afterwards', () => {
  const stars = { value: 1 };
  assert.equal(withoutStars(stars, () => stars.value), 0);
  assert.equal(stars.value, 1);
  assert.throws(() => withoutStars(stars, () => { throw new Error('lost context'); }));
  assert.equal(stars.value, 1);
});
