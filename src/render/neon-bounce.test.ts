import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { MALIBU } from '../../sim/world/malibu.ts';
import { planShopStreet, type ShopUnit } from '../../sim/world/shopfronts.ts';
import { buildWorld, type Block } from '../../sim/world/world.ts';
import { neonTone } from '../world/open-world/neon-street.ts';
import { receiveBuildingSun } from './building-sun.ts';
import {
  bakeNeonBounceInSlices,
  clearNeonBounce,
  NEON_BOUNCE,
  neonBounceUniforms,
  neonIrradiance,
  sampleNeonBounce,
  setNeonBounceStrength,
  setNeonBounceWetness,
} from './neon-bounce.ts';

function makeFixture(): { readonly block: Block; readonly opposite: Block; readonly unit: ShopUnit } {
  const block: Block = {
    minX: -12,
    maxX: 0,
    minZ: -12,
    maxZ: 12,
    height: 12,
    kind: 'shop',
    tone: 0.5,
  };
  const opposite: Block = {
    minX: 20,
    maxX: 32,
    minZ: -12,
    maxZ: 12,
    height: 12,
    kind: 'shop',
    tone: 0.5,
  };
  const unit: ShopUnit = {
    id: 0,
    face: {
      block,
      quarter: 0,
      yaw: Math.PI / 2,
      x: 0,
      z: 0,
      depth: 12,
      span: 24,
      floorHeight: 4,
      road: 'avenue-0',
      along: 0,
    },
    type: 'bakery',
    name: 'Test Bakery',
    signIndex: 0,
    u: 0,
    width: 10,
    bays: [],
    sill: 0.46,
    head: 3.2,
    sliding: false,
    entryDepth: 0,
    blade: 0,
    variant: 0,
  };
  return { block, opposite, unit };
}

test('neon irradiance bake is deterministic with byte-identical output', () => {
  const { block, unit } = makeFixture();
  const first = neonIrradiance([block], [unit]);
  const second = neonIrradiance([block], [unit]);
  try {
    assert.deepEqual(first.irradianceData, second.irradianceData);
    assert.deepEqual(first.directionData, second.directionData);
    assert.deepEqual(first.pageData, second.pageData);
    assert.deepEqual(first.pageGrid.toArray(), second.pageGrid.toArray());
    assert.deepEqual(first.atlasInfo.toArray(), second.atlasInfo.toArray());
    assert.deepEqual(first.params.toArray(), second.params.toArray());
  } finally {
    first.dispose();
    second.dispose();
  }
});

test('probe directly in front of a tube is lit in that tube color and behind a block is near zero', () => {
  const { block, unit } = makeFixture();
  const [tr, tg, tb] = neonTone(unit);
  assert.ok(tr > tb && tb > tg);
  const baked = neonIrradiance([block], [unit]);
  try {
    const front = sampleNeonBounce(baked, 2, 2, 0, -1, 0, 0);
    assert.ok(front.irradiance[0] > 0.25, `expected strong red irradiance, got ${front.irradiance[0]}`);
    assert.ok(front.irradiance[0] > front.irradiance[2] && front.irradiance[2] > front.irradiance[1]);
    assert.ok(front.diffuse[0] > 0.2);

    const behind = sampleNeonBounce(baked, -14, 2, 0, 1, 0, 0);
    const behindPeak = Math.max(behind.irradiance[0], behind.irradiance[1], behind.irradiance[2]);
    assert.ok(behindPeak < 1e-3, `expected near-zero irradiance behind block, got ${behindPeak}`);
  } finally {
    baked.dispose();
  }
});

test('irradiance falls off monotonically with distance until cutoff', () => {
  const { block, unit } = makeFixture();
  const baked = neonIrradiance([block], [unit]);
  try {
    const d2 = sampleNeonBounce(baked, 2, 2, 0, -1, 0, 0).irradiance[0];
    const d10 = sampleNeonBounce(baked, 10, 2, 0, -1, 0, 0).irradiance[0];
    const d22 = sampleNeonBounce(baked, 22, 2, 0, -1, 0, 0).irradiance[0];
    const d36 = sampleNeonBounce(baked, 36, 2, 0, -1, 0, 0).irradiance[0];
    const d50 = sampleNeonBounce(baked, 50, 2, 0, -1, 0, 0).irradiance[0];
    assert.ok(d2 > d10, `${d2} > ${d10}`);
    assert.ok(d10 > d22, `${d10} > ${d22}`);
    assert.ok(d22 > d36, `${d22} > ${d36}`);
    assert.ok(d36 > d50, `${d36} > ${d50}`);
    assert.equal(d50, 0);
  } finally {
    baked.dispose();
  }
});

test('bounce term adds light to a wall facing away from the sign but stays less than direct', () => {
  const { block, opposite, unit } = makeFixture();
  const withBounce = neonIrradiance([block, opposite], [unit], { includeBounce: true });
  const directOnly = neonIrradiance([block, opposite], [unit], { includeBounce: false });
  try {
    const towardDirect = sampleNeonBounce(withBounce, 6, 2, 0, -1, 0, 0);
    const awayWithBounce = sampleNeonBounce(withBounce, 6, 2, 0, 1, 0, 0);
    const awayDirectOnly = sampleNeonBounce(directOnly, 6, 2, 0, 1, 0, 0);
    assert.ok(awayWithBounce.bounceShare > 0.05, `expected bounceShare > 0.05, got ${awayWithBounce.bounceShare}`);
    assert.ok(
      awayWithBounce.diffuse[0] > awayDirectOnly.diffuse[0] * 1.15,
      `expected bounce to lift away-facing wall (${awayWithBounce.diffuse[0]} > ${awayDirectOnly.diffuse[0]})`,
    );
    assert.ok(
      awayWithBounce.diffuse[0] < towardDirect.diffuse[0],
      `expected away-facing bounce (${awayWithBounce.diffuse[0]}) < direct-facing (${towardDirect.diffuse[0]})`,
    );
  } finally {
    withBounce.dispose();
    directOnly.dispose();
  }
});

test('sliced bake matches one-shot bake byte-for-byte and installs into shared uniforms', async () => {
  const { block, unit } = makeFixture();
  const oneShot = neonIrradiance([block], [unit]);
  try {
    const sliced = await bakeNeonBounceInSlices([block], [unit]);
    assert.ok(sliced);
    assert.deepEqual(sliced.irradianceData, oneShot.irradianceData);
    assert.deepEqual(sliced.directionData, oneShot.directionData);
    assert.deepEqual(sliced.pageData, oneShot.pageData);
    assert.equal(neonBounceUniforms.uNeonIrradiance.value, sliced.irradiance);
    assert.equal(neonBounceUniforms.uNeonDirection.value, sliced.direction);
    assert.equal(neonBounceUniforms.uNeonPages.value, sliced.pages);
    assert.deepEqual(neonBounceUniforms.uNeonPageGrid.value.toArray(), sliced.pageGrid.toArray());
  } finally {
    oneShot.dispose();
    clearNeonBounce();
  }
});

test('full Malibu neon bounce bake fits within 4 MB memory budget and lights Main Street', () => {
  const world = buildWorld(MALIBU);
  const shops = planShopStreet(world);
  const baked = neonIrradiance(world.blocks, shops.units);
  try {
    assert.ok(baked.stats.pageCount > 100, `expected lit pages across town, got ${baked.stats.pageCount}`);
    assert.ok(
      baked.stats.textureBytes <= NEON_BOUNCE.maxMemoryBytes,
      `texture bytes ${baked.stats.textureBytes} exceeded ${NEON_BOUNCE.maxMemoryBytes}`,
    );
    const mainStreet = sampleNeonBounce(baked, -12, 2, 364, -1, 0, 0);
    const peak = Math.max(mainStreet.irradiance[0], mainStreet.irradiance[1], mainStreet.irradiance[2]);
    assert.ok(peak > 0.2, `expected Main Street neon irradiance > 0.2, got ${peak}`);
  } finally {
    baked.dispose();
  }
});

test('receiveBuildingSun wires neon bounce uniforms without splitting program cache keys', () => {
  const material = new THREE.MeshStandardMaterial({ color: 0xffffff });
  const beforeKey = material.customProgramCacheKey();
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), material);
  receiveBuildingSun(mesh);
  assert.equal(material.customProgramCacheKey(), `${beforeKey}|building-sun`);
  setNeonBounceStrength(0.75);
  setNeonBounceWetness(0.5);
  assert.equal(neonBounceUniforms.uNeonBounce.value, 0.75);
  assert.equal(neonBounceUniforms.uNeonWetness.value, 0.5);
  setNeonBounceStrength(0);
  setNeonBounceWetness(0);
  mesh.geometry.dispose();
  material.dispose();
});
