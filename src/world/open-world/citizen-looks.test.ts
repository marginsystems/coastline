import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildCitizenWorld, citizenBody } from '../../../sim/world/citizens.ts';
import { MALIBU } from '../../../sim/world/malibu.ts';
import { buildWorld } from '../../../sim/world/world.ts';
import { citizenLook, LOOKS, wornAccessory, type CitizenLook } from './citizen-looks.ts';

const world = buildWorld(MALIBU);
const { citizens } = buildCitizenWorld(world);
const looks = citizens.map((profile) => citizenLook(profile, world.map.districts));

test('every citizen keeps one look whose body agrees with their name', () => {
  assert.equal(looks.length, citizens.length);
  for (const [i, profile] of citizens.entries()) {
    assert.deepEqual(citizenLook(profile, world.map.districts), looks[i]);
    assert.equal(looks[i]?.body, citizenBody(profile.name));
  }
  assert.equal(citizenBody('Maya Vega'), 'woman');
  assert.equal(citizenBody('Daniel Chen'), 'man');
});

test('the city mixes ages, wardrobes and accessories without one of them taking over', () => {
  const shareOf = (pick: (look: CitizenLook) => boolean) => looks.filter(pick).length / looks.length;
  for (const age of ['young', 'adult', 'elder'] as const) assert.ok(shareOf((look) => look.age === age) > 0.08, age);
  for (const wardrobe of ['downtown', 'park', 'sport', 'beach', 'harbor', 'elder'] as const) {
    const part = shareOf((look) => look.wardrobe === wardrobe);
    assert.ok(part > 0.02 && part < 0.45, `${wardrobe} ${part}`);
  }
  for (const accessory of ['sunglasses', 'cap', 'sunhat', 'backpack', 'coffee', 'cane', 'hivis'] as const) {
    const part = shareOf((look) => look.accessory === accessory);
    assert.ok(part > 0.01 && part < 0.3, `${accessory} ${part}`);
  }
  assert.ok(shareOf((look) => look.accessory === null) > 0.15);
});

test('canes, grey hair and a stoop belong to elders only', () => {
  for (const look of looks) {
    assert.equal(look.hair !== null, look.age === 'elder');
    assert.equal(look.stoop > 0, look.age === 'elder');
    if (look.accessory === 'cane') assert.equal(look.age, 'elder');
    if (look.accessory === 'hivis') assert.equal(look.wardrobe, 'harbor');
  }
});

test('accessories suit the place and the light', () => {
  const base = looks[0];
  assert.ok(base);
  const wearing = (accessory: CitizenLook['accessory']): CitizenLook => ({ ...base, accessory });
  assert.equal(wornAccessory(wearing('sunglasses'), 'at-leisure', false, false, 1), 'sunglasses');
  assert.equal(wornAccessory(wearing('sunglasses'), 'at-leisure', false, false, LOOKS.sunnyDay / 2), null);
  assert.equal(wornAccessory(wearing('sunhat'), 'driving-home', true, false, 1), null);
  assert.equal(wornAccessory(wearing('cap'), 'driving-home', true, false, 1), 'cap');
  assert.equal(wornAccessory(wearing('coffee'), 'driving-home', true, false, 1), null);
  assert.equal(wornAccessory(wearing('coffee'), 'at-work', false, true, 1), 'coffee');
  assert.equal(wornAccessory(wearing('backpack'), 'at-work', false, true, 1), null);
  assert.equal(wornAccessory(wearing('cane'), 'at-home', false, true, 1), null);
  assert.equal(wornAccessory(wearing(null), 'at-leisure', false, false, 1), null);
});
