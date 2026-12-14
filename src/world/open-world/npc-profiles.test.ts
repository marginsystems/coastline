import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildNpcProfile, NPC_LOOKS } from './npc-profiles.ts';

test('buildNpcProfile differentiates small kids, elders, joggers, dog walkers, and harbor workers', () => {
  const kid = buildNpcProfile({ seed: 101, neighborhood: 'park', gender: 'woman', age: 'small', role: 'stroller', voice: 'kid-f', hasDog: false });
  const elder = buildNpcProfile({ seed: 102, neighborhood: 'downtown', gender: 'man', age: 'elder', role: 'elder-cane', voice: 'elder-m', hasDog: false });
  const walker = buildNpcProfile({ seed: 103, neighborhood: 'downtown', gender: 'woman', age: 'adult', role: 'dog-walker', voice: 'warm', hasDog: true });
  const harbor = buildNpcProfile({ seed: 104, neighborhood: 'harbor', gender: 'man', age: 'adult', role: 'harbor', voice: 'harbor', hasDog: false });
  assert.ok(kid.stature <= 0.78 && kid.stature >= 0.68);
  assert.ok(elder.hairHex !== null && NPC_LOOKS.elderHair.includes(elder.hairHex as typeof NPC_LOOKS.elderHair[number]));
  assert.equal(elder.accessory, 'cane');
  assert.ok(elder.spinePitch > 0.05);
  assert.equal(walker.dogLeash, true);
  assert.equal(walker.label, 'Dog Walker');
  assert.ok(harbor.accessory === 'hivis' || harbor.accessory === 'cap');
  assert.equal(harbor.label, 'Harbor Worker');
});
