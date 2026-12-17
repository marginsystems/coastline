import assert from 'node:assert/strict';
import { join } from 'node:path';
import { test } from 'node:test';
import { PLAYER_VEHICLE_IDS, PLAYER_VEHICLES } from '../sim/vehicle-catalog.ts';
import { modelIO } from '../tools/encode-models.ts';

test('every player vehicle GLB has a car-local articulated DriverDoorPivot and DriverDoor mesh', async () => {
  const io = await modelIO();
  for (const id of PLAYER_VEHICLE_IDS) {
    const rel = PLAYER_VEHICLES[id].modelUrl;
    const glbPath = join('public', rel);
    const doc = await io.read(glbPath);
    const nodes = doc.getRoot().listNodes();
    const body = nodes.find((node) => node.getName() === 'Body');
    const pivot = nodes.find((node) => node.getName() === 'DriverDoorPivot');
    const door = nodes.find((node) => node.getName() === 'DriverDoor');
    assert.ok(body?.getMesh(), `${id} (${glbPath}) must contain a Body mesh`);
    assert.ok(pivot, `${id} (${glbPath}) must contain a DriverDoorPivot node`);
    assert.ok(door, `${id} (${glbPath}) must contain a DriverDoor node`);
    const doorMesh = door.getMesh();
    assert.ok(doorMesh, `${id} (${glbPath}) must contain a DriverDoor mesh`);
    assert.equal(door.getParentNode(), pivot, `${id} DriverDoor must be parented to DriverDoorPivot`);

    const pt = pivot.getTranslation();
    const dt = door.getTranslation();
    assert.ok(pt[0] > 0.5 && pt[0] < 1.2, `${id} DriverDoorPivot X=${pt[0]} must sit on the +X driver side`);
    assert.ok(pt[1] > 0.3 && pt[1] < 1.3, `${id} DriverDoorPivot Y=${pt[1]} must sit at door height`);
    assert.ok(pt[2] > 0.2 && pt[2] < 1.2, `${id} DriverDoorPivot Z=${pt[2]} must sit at the front door hinge`);
    for (let axis = 0; axis < 3; axis++) {
      assert.ok(
        Math.abs((pt[axis] ?? 0) + (dt[axis] ?? 0)) < 0.002,
        `${id} DriverDoor translation must cancel DriverDoorPivot translation on axis ${axis}`,
      );
    }

    const doorPrims = door.getMesh()?.listPrimitives() ?? [];
    assert.ok(doorPrims.length > 0, `${id} DriverDoor must have at least one primitive`);
    const doorTris = doorPrims.reduce((sum, prim) => {
      const idx = prim.getIndices();
      const pos = prim.getAttribute('POSITION');
      return sum + (idx ? idx.getCount() / 3 : pos ? pos.getCount() / 3 : 0);
    }, 0);
    assert.ok(doorTris >= 200, `${id} DriverDoor triangle count (${doorTris}) is unexpectedly low`);

    const hasTextures = doc.getRoot().listTextures().length > 0;
    if (hasTextures) {
      const hasKtx2 = doc.getRoot().listExtensionsUsed().some((ext) => ext.extensionName === 'KHR_texture_basisu');
      assert.ok(hasKtx2, `${id} textured GLB must preserve KHR_texture_basisu`);
    }
  }
});
