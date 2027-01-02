import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

const ROOTS = ['src', 'sim', 'net', 'test'];
const CODE = /\.(ts|css)$/;
const MAX_LINES = 800;
const PILL_RADIUS = 20;
const ROUND_BODIES = new Set(['.coast-phone', '.phone-screen']);

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return files(path);
    return CODE.test(name) ? [path] : [];
  });
}

const sources = ROOTS.flatMap(files).map((path) => ({ path, lines: readFileSync(path, 'utf8').split('\n') }));
const BLOCK_OPEN = '/' + '*';
const SLASH_COMMENT = new RegExp('^\\s*/' + '/');
const BANNED = [new RegExp(':\\s*an' + 'y\\b'), new RegExp('as an' + 'y\\b'), new RegExp('@ts-' + 'ignore'), new RegExp('@ts-' + 'expect-error')];
const NON_NULL = new RegExp('[\\w\\])]' + '!');
const RAW_MATH = /\bMath\.(sin|cos|tan|atan|atan2|exp|log|hypot|pow|random)\b/;
const RAW_RANDOM = /\bMath\.random\b/;
const DETERMINISTIC_SIM = new Set([
  'sim/boarding.ts',
  'sim/bots.ts',
  'sim/bounties.ts',
  'sim/building.ts',
  'sim/combat-rays.ts',
  'sim/combat.ts',
  'sim/drift-zones.ts',
  'sim/game-actors.ts',
  'sim/game.ts',
  'sim/inventory.ts',
  'sim/loot.ts',
  'sim/near-miss.ts',
  'sim/physics.ts',
  'sim/player.ts',
  'sim/speed-traps.ts',
  'sim/sprint.ts',
  'sim/stunts.ts',
  'sim/supply-drops.ts',
  'sim/vehicle-impacts.ts',
  'sim/vehicle-wreck.ts',
  'sim/vehicles.ts',
  'sim/world.ts',
  'sim/zone.ts',
]);

test('source files carry no comments', () => {
  for (const { path, lines } of sources) {
    lines.forEach((line, i) => {
      assert.ok(!line.includes(BLOCK_OPEN), `${path}:${i + 1} has a block comment`);
      if (!path.endsWith('.css')) assert.ok(!SLASH_COMMENT.test(line), `${path}:${i + 1} has a line comment`);
    });
  }
});

test('typescript avoids escape hatches', () => {
  for (const { path, lines } of sources.filter((source) => source.path.endsWith('.ts'))) {
    lines.forEach((line, i) => {
      for (const pattern of BANNED) assert.ok(!pattern.test(line), `${path}:${i + 1} matches ${pattern}`);
      assert.ok(!NON_NULL.test(line.replace(/!==?/g, '')), `${path}:${i + 1} uses a non-null assertion`);
    });
  }
});

test('sim code stays deterministic without raw Math transcendentals or random', () => {
  for (const { path, lines } of sources.filter((source) => source.path.startsWith('sim/') && source.path.endsWith('.ts') && !source.path.endsWith('.test.ts') && source.path !== 'sim/dmath.ts')) {
    lines.forEach((line, i) => {
      assert.ok(!RAW_RANDOM.test(line), `${path}:${i + 1} calls Math.random instead of sim/rng.ts`);
      if (DETERMINISTIC_SIM.has(path)) {
        assert.ok(!RAW_MATH.test(line), `${path}:${i + 1} calls raw Math transcendental/random instead of sim/dmath.ts or sim/rng.ts`);
      }
    });
  }
});

test('shaders never raise a possibly negative number to a power', () => {
  const power = new RegExp('pow\\(\\s*(?!max\\()');
  for (const { path, lines } of sources.filter((source) => source.path.startsWith('src/') && !source.path.endsWith('.test.ts'))) {
    lines.forEach((line, i) => assert.ok(!power.test(line), `${path}:${i + 1} calls pow without max(base, 0.0)`));
  }
});

test('no source file grows past the size limit', () => {
  for (const { path, lines } of sources) assert.ok(lines.length <= MAX_LINES, `${path} has ${lines.length} lines`);
});

test('every test file sits beside the file it tests', () => {
  for (const { path } of sources.filter((source) => source.path.endsWith('.test.ts') && !source.path.startsWith('test/'))) {
    assert.ok(statSync(path.replace('.test.ts', '.ts')).isFile(), `${path} has no source file`);
  }
});

test('padded controls keep small corners, only thin tracks and dots are fully round', () => {
  for (const { path, lines } of sources) {
    if (!path.endsWith('.css')) continue;
    for (const [, selector = '', body = ''] of lines.join('\n').matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      const radius = Number(/border-radius:\s*(\d+)px/.exec(body)?.[1] ?? 0);
      const pill = radius >= PILL_RADIUS && /(^|\s)padding:/.test(body) && !ROUND_BODIES.has(selector.trim());
      assert.ok(!pill, `${path} draws ${selector.trim()} as a pill`);
    }
  }
});

test('no rule sets translate and transform together, because the build drops the translate', () => {
  for (const { path, lines } of sources) {
    if (!path.endsWith('.css')) continue;
    for (const [, selector = '', body = ''] of lines.join('\n').matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      const both = /(^|[;\s])translate:/.test(body) && /(^|[;\s])transform:/.test(body);
      assert.ok(!both, `${path} sets both in ${selector.trim()}`);
    }
  }
});
