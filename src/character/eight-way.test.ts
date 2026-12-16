import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadCharacterAssetsFromDisk } from '../../test/character-rig.ts';
import { directionPair, phaseForTier, prefixedCycleKey, strideTiming } from './eight-way.ts';
import { TIER_NAMES } from './locomotion.ts';

const DIRECTIONS = ['F', 'FL', 'L', 'BL', 'B', 'BR', 'R', 'FR'] as const;

test('each speed has eight distinct looping skeletal motions, with neighboring headings blended across north', async () => {
  const assets = await loadCharacterAssetsFromDisk();
  for (const tier of TIER_NAMES) {
    const legs = new Set<string>();
    DIRECTIONS.forEach((dir, i) => {
      const pair = directionPair(i * Math.PI / 4);
      assert.equal(pair.a.name, dir);
      assert.equal(pair.weight, 0);
      const clip = assets.legsClips.get(tier + '_' + dir);
      assert.ok(clip);
      const thigh = clip.tracks.find((tr) => tr.name === 'DEF-thighL.quaternion');
      assert.ok(thigh);
      legs.add(thigh.values.join(','));
      for (const track of clip.tracks.filter((tr) => /^DEF-(hips|thigh|shin|foot)/.test(tr.name))) {
        const size = track.getValueSize();
        const values = track.values;
        assert.ok(values.every(Number.isFinite));
        for (let k = 0; k < size; k++) assert.ok(Math.abs(Number(values[k]) - Number(values[values.length - size + k])) < 0.0001);
      }
    });
    assert.equal(legs.size, DIRECTIONS.length);
  }
  const pair = directionPair(-Math.PI / 8);
  assert.equal(pair.a.name, 'FR');
  assert.equal(pair.b.name, 'F');
  assert.equal(pair.weight, 0.5);
});

test('walk and run lift off together on both sides throughout a speed change', () => {
  for (let i = 0; i <= 10; i++) {
    const timing = strideTiming(Math.PI / 4, { walk: i / 10, jog: 1 - i / 10 });
    for (const tier of ['walk', 'jog'] as const) {
      for (const down of [0, 0.5]) {
        const own = strideTiming(Math.PI / 4, { [tier]: 1 });
        assert.equal(phaseForTier(tier, down, timing.duty), down);
        assert.ok(Math.abs(phaseForTier(tier, down + timing.duty, timing.duty) - (down + own.duty)) < 1e-8);
      }
    }
  }
});

test('prefixedCycleKey keeps unarmed crouch separate from rifle crouch clips', () => {
  assert.equal(prefixedCycleKey('', 'crouch', 'F'), 'crouch_F');
  assert.equal(prefixedCycleKey('rifle_', 'crouch', 'F'), 'rifle_crouch_F');
  assert.equal(prefixedCycleKey('rifle_', 'crouch', 'BL'), 'rifle_crouch_BL');
});
