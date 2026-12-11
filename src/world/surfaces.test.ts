import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { SURFACES, UNROUGH_SURFACES, type SurfaceName } from './surfaces.ts';

const SURFACE_NAMES = ['asphalt', 'beach_sand', 'concrete', 'gravel', 'grass', 'bark', 'tiles', 'rock', 'guardrail', 'facade', 'stucco', 'brick', 'sidewalk', 'kerb', 'hill_grass', 'hill_rock', 'road_shoulder'] as const satisfies readonly SurfaceName[];

const file = (name: string, kind: string): string => `public/${SURFACES.directory}/${name}_${kind}.jpg`;

test('every surface ships its colour and normal maps', () => {
  for (const name of SURFACE_NAMES) {
    for (const kind of ['diff', 'nor_gl']) assert.ok(existsSync(file(name, kind)), `${file(name, kind)} is missing`);
  }
});

test('a surface has a roughness map exactly when it is not listed as unrough', () => {
  const unrough = new Set<string>(UNROUGH_SURFACES);
  for (const name of SURFACE_NAMES) assert.equal(existsSync(file(name, 'rough')), !unrough.has(name), `${name} roughness map`);
});

