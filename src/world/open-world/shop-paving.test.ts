import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MALIBU } from '../../../sim/world/malibu.ts';
import { planShopStreet, shopPavingHeight, SHOPFRONT } from '../../../sim/world/shopfronts.ts';
import { curbHeightAt } from '../../../sim/world/street-edge.ts';
import { buildWorld } from '../../../sim/world/world.ts';
import { shopApronSlab } from './shop-paving.ts';

const world = buildWorld(MALIBU);

test('drawn shop paving matches the ground people walk on and tucks under the sidewalk on every side it meets', () => {
  let tucked = 0;
  for (const sides of planShopStreet(world).aprons.values()) {
    for (const [quarter, apron] of sides) {
      const { x, z, yaw, size } = shopApronSlab(apron, 0xffffff), sine = Math.sin(yaw), cosine = Math.cos(yaw);
      const at = (u: number, out: number) => ({ x: x + u * cosine + out * sine, z: z - u * sine + out * cosine });
      for (const [u, out] of [[0, 0], [size[0] / 2 - 0.02, size[2] / 2 - 0.02], [0.02 - size[0] / 2, size[2] / 2 - 0.02]] as const) {
        const spot = at(u, out);
        assert.equal(shopPavingHeight(world, spot.x, spot.z), SHOPFRONT.apronTop);
      }
      const edge = at(0, size[2] / 2 - 0.02);
      if (size[2] > SHOPFRONT.apronDepth && curbHeightAt(world, edge.x, edge.z) > SHOPFRONT.apronTop) tucked++;
      const beside = sides.get((quarter + 3) % 4);
      if (quarter % 2 === 0 && beside) assert.equal(apron.from, -apron.face.span / 2 - beside.depth);
    }
  }
  assert.ok(tucked > 140, String(tucked));
});
