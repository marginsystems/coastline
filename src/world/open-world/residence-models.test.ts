import assert from 'node:assert/strict';
import { test } from 'node:test';
import { HOUSE_PLANS, HOUSE_STYLES } from '../../../sim/world/neighborhoods.ts';
import { RESIDENCE_LOOKS, residenceGeometry } from './residence-models.ts';
import { SKIN } from './residence-draft.ts';

test('each house drawing covers the walls that stop bullets and cars', () => {
  for (const style of HOUSE_STYLES) for (const mirrored of [false, true]) {
    const geometry = residenceGeometry(style, mirrored);
    geometry.computeBoundingBox();
    const { min, max } = geometry.boundingBox ?? assert.fail(style), { masses } = HOUSE_PLANS[style];
    const u0 = Math.min(...masses.map((mass) => mass.u0)), u1 = Math.max(...masses.map((mass) => mass.u1));
    const [left, right] = mirrored ? [-u1, -u0] : [u0, u1];
    assert.ok(min.x <= left + 0.05 && max.x >= right - 0.05, `${style} width`);
    assert.ok(min.x > left - 2 && max.x < right + 2, `${style} overhang`);
    assert.ok(min.z <= Math.min(...masses.map(({ back }) => back)) + 0.05 && max.z >= Math.max(...masses.map(({ front }) => front)) - 0.05, `${style} depth`);
    assert.ok(max.y >= Math.max(...masses.map(({ height }) => height)) - 0.05, `${style} height`);
  }
});

test('every design has windows, its own silhouette and a modest triangle count', () => {
  const sizes = new Set<number>();
  for (const style of HOUSE_STYLES) {
    const geometry = residenceGeometry(style, false), skins = geometry.getAttribute('aSkin');
    let glass = 0;
    for (let i = 0; i < skins.count; i++) if (skins.getX(i) === SKIN.glass) glass++;
    assert.ok(glass >= 18, `${style} windows`);
    assert.ok(skins.count / 3 < 3000, `${style} uses ${skins.count / 3}`);
    sizes.add(skins.count);
    assert.ok(RESIDENCE_LOOKS[style].walls.length >= 6);
  }
  assert.equal(sizes.size, HOUSE_STYLES.length);
});
