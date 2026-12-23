import assert from 'node:assert/strict';
import { test } from 'node:test';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
import { CAR_DETAIL, CAR_NAMES } from './simplify-cars.ts';

test('distant cars keep the size and materials of the full models at a fraction of the triangles', async () => {
  await MeshoptDecoder.ready;
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
  const measure = async (name: string) => {
    const root = (await io.read(`${CAR_DETAIL.directory}/${name}.glb`)).getRoot();
    let triangles = 0;
    const low = [Infinity, Infinity, Infinity], high = [-Infinity, -Infinity, -Infinity], materials = new Set<string>();
    for (const node of root.listNodes()) {
      const matrix = node.getWorldMatrix();
      for (const primitive of node.getMesh()?.listPrimitives() ?? []) {
        triangles += (primitive.getIndices()?.getCount() ?? 0) / 3;
        materials.add(primitive.getMaterial()?.getName() ?? '');
        const position = primitive.getAttribute('POSITION'), at = [0, 0, 0];
        for (let i = 0; i < (position?.getCount() ?? 0); i++) {
          position?.getElement(i, at);
          for (const axis of [0, 1, 2]) {
            const value = (matrix[axis] ?? 0) * (at[0] ?? 0) + (matrix[4 + axis] ?? 0) * (at[1] ?? 0) + (matrix[8 + axis] ?? 0) * (at[2] ?? 0) + (matrix[12 + axis] ?? 0);
            low[axis] = Math.min(low[axis] ?? 0, value);
            high[axis] = Math.max(high[axis] ?? 0, value);
          }
        }
      }
    }
    return { triangles, materials, size: high.map((value, axis) => value - (low[axis] ?? 0)), textures: root.listTextures().length };
  };
  for (const name of CAR_NAMES) {
    const full = await measure(name), far = await measure(`${name}-far`);
    assert.ok(far.triangles < full.triangles * 0.42, `${name} ${far.triangles} of ${full.triangles}`);
    assert.equal(far.textures, 0);
    for (const [axis, size] of full.size.entries()) assert.ok(Math.abs(size - (far.size[axis] ?? 0)) < 0.12, `${name} axis ${axis}: ${size} and ${far.size[axis]}`);
    for (const material of far.materials) assert.ok(full.materials.has(material));
  }
});
