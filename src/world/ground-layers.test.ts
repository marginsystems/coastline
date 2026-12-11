import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import * as THREE from 'three';
import { GROUND_DEPTH, GROUND_LAYERS, groundLayerOf, groundOffset, onGround, type GroundLayer } from './ground-layers.ts';

const LAYERS = (Object.keys(GROUND_LAYERS) as GroundLayer[]).sort((a, b) => GROUND_LAYERS[a].rank - GROUND_LAYERS[b].rank);
const DECALS: readonly GroundLayer[] = ['wear', 'paint', 'marks', 'contact'];
const OWN_DEPTH = new Set(['src/world/ground-layers.ts', 'src/world/car-model.ts', 'src/world/open-world/town-buildings.ts']);
const DEPTH_LITERAL = /polygonOffset(Factor|Units)?\s*:\s*(true|-?\d)|renderOrder\s*(=|:)\s*-?\d/;

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return files(path);
    return name.endsWith('.ts') && !name.endsWith('.test.ts') ? [path] : [];
  });
}

test('higher layers never draw with less depth bias or earlier than lower ones', () => {
  LAYERS.slice(1).forEach((layer, i) => {
    const below = LAYERS[i];
    assert.ok(below);
    assert.ok(GROUND_LAYERS[layer].offset <= GROUND_LAYERS[below].offset, `${layer} has less bias than ${below}`);
    assert.ok(GROUND_LAYERS[layer].renderOrder >= GROUND_LAYERS[below].renderOrder, `${layer} renders before ${below}`);
    assert.notEqual(GROUND_LAYERS[layer].rank, GROUND_LAYERS[below].rank);
  });
});

test('decal layers rise in lift and bias with rank', () => {
  DECALS.slice(1).forEach((layer, i) => {
    const below = DECALS[i];
    assert.ok(below);
    assert.ok(GROUND_LAYERS[layer].lift > GROUND_LAYERS[below].lift, `${layer} sits below ${below}`);
    assert.ok(GROUND_LAYERS[layer].offset < GROUND_LAYERS[below].offset, `${layer} has no more bias than ${below}`);
  });
});

test('putting a mesh on a layer sets its order, bias and tag', () => {
  const material = new THREE.MeshBasicMaterial();
  const mesh = onGround(new THREE.Mesh(new THREE.PlaneGeometry(), material), 'paint');
  assert.equal(groundLayerOf(mesh), 'paint');
  assert.equal(mesh.renderOrder, GROUND_LAYERS.paint.renderOrder);
  assert.equal(material.polygonOffsetFactor, groundOffset('paint').polygonOffsetFactor);
  assert.equal(mesh.userData[GROUND_DEPTH.layerKey], 'paint');
  assert.equal(groundLayerOf(new THREE.Mesh()), null);
});

test('world surfaces take depth bias and draw order only from the ground layer table', () => {
  const sources = [...files('src/world'), 'src/fx/skid-marks.ts'].filter((path) => !OWN_DEPTH.has(path));
  for (const path of sources) {
    readFileSync(path, 'utf8').split('\n').forEach((line, i) => {
      assert.ok(!DEPTH_LITERAL.test(line), `${path}:${i + 1} sets its own depth bias or draw order; use ground-layers.ts`);
    });
  }
});
