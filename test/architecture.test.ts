import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, normalize } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';

const LIMITS = { largestCycle: 36, filesInCycles: 46 } as const;
const LOADERS = 4;
const LAYERS = { sim: ['sim'], net: ['net', 'sim'], src: ['src', 'net', 'sim'] } as const;
const IMPORT = /^(?:import|export)\s+(type\s+)?(?:[^'";]*?\sfrom\s+)?'(\.[^']+)'/gm;

interface Import {
  readonly path: string;
  readonly erased: boolean;
}

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sources(path);
    return name.endsWith('.ts') && !name.endsWith('.test.ts') ? [path] : [];
  });
}

function importsOf(path: string): Import[] {
  return [...readFileSync(path, 'utf8').matchAll(IMPORT)].flatMap(([, type, target]) => {
    const resolved = normalize(join(dirname(path), target ?? ''));
    return existsSync(resolved) ? [{ path: resolved, erased: type !== undefined }] : [];
  });
}

function cycles(graph: ReadonlyMap<string, readonly string[]>): string[][] {
  const order = new Map<string, number>();
  const low = new Map<string, number>();
  const stack: string[] = [];
  const open = new Set<string>();
  const found: string[][] = [];
  const visit = (file: string): number => {
    const index = order.size;
    let lowest = index;
    order.set(file, index);
    stack.push(file);
    open.add(file);
    for (const next of graph.get(file) ?? []) {
      const seen = order.get(next);
      if (seen === undefined) lowest = Math.min(lowest, visit(next));
      else if (open.has(next)) lowest = Math.min(lowest, seen);
    }
    low.set(file, lowest);
    if (lowest === index) {
      const group = stack.splice(stack.indexOf(file));
      for (const member of group) open.delete(member);
      if (group.length > 1) found.push(group);
    }
    return lowest;
  };
  for (const file of graph.keys()) if (!order.has(file)) visit(file);
  return found;
}

const graph = new Map(Object.keys(LAYERS).flatMap(sources).map((path) => [path, importsOf(path)]));

test('each layer imports only itself and the layers beneath it', () => {
  for (const [layer, allowed] of Object.entries(LAYERS)) {
    for (const [path, imports] of graph) {
      if (!path.startsWith(`${layer}/`)) continue;
      for (const target of imports) {
        assert.ok(allowed.some((name) => target.path.startsWith(`${name}/`)), `${path} imports ${target.path}`);
      }
    }
  }
});

const runtime = new Map([...graph].map(([path, imports]) => [path, imports.filter((item) => !item.erased).map((item) => item.path)]));
const groups = cycles(runtime).sort((a, b) => b.length - a.length);

test('runtime import cycles do not grow', () => {
  const total = groups.reduce((sum, group) => sum + group.length, 0);
  const report = groups.map((group) => `${group.length}: ${group.sort().join(' ')}`).join('\n');
  assert.ok((groups[0]?.length ?? 0) <= LIMITS.largestCycle, `largest cycle grew past ${LIMITS.largestCycle}\n${report}`);
  assert.ok(total <= LIMITS.filesInCycles, `${total} files sit in cycles, limit ${LIMITS.filesInCycles}\n${report}`);
});

test('the vehicle body model stays free of the world', () => {
  const reached = new Set<string>();
  const queue = ['sim/world/ackermann-body.ts', 'sim/world/road-driver.ts'];
  for (let path = queue.pop(); path !== undefined; path = queue.pop()) {
    if (reached.has(path)) continue;
    reached.add(path);
    for (const target of graph.get(path) ?? []) if (!target.erased) queue.push(target.path);
  }
  assert.ok(!reached.has('sim/world/world.ts'), [...reached].join(' '));
});

test('every file in an import cycle loads on its own', async () => {
  const run = promisify(execFile);
  const queue = groups.flat();
  const failures: string[] = [];
  const load = async (): Promise<void> => {
    for (let path = queue.pop(); path !== undefined; path = queue.pop()) {
      const file = path;
      const code = `await import(${JSON.stringify(pathToFileURL(file).href)})`;
      await run(process.execPath, ['--input-type=module', '-e', code]).catch((error: unknown) => failures.push(`${file}: ${String(error).slice(0, 600)}`));
    }
  };
  await Promise.all(Array.from({ length: LOADERS }, load));
  assert.deepEqual(failures, []);
});
