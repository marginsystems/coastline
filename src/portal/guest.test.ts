import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createGuest, GUEST } from './guest.ts';

test('a new guest gets a tag and a token, and keeps both on the next visit', () => {
  const saved = new Map<string, string>();
  const store = { read: (key: string) => saved.get(key) ?? null, write: (key: string, value: string) => saved.set(key, value) };
  const first = createGuest(store)();
  assert.match(first.name, /^Guest [1-9]\d{3}$/);
  assert.match(first.token, /^[a-f0-9]{32}$/);
  assert.deepEqual(createGuest(store)(), first);
});

test('a tag and a token that the arcade saved before are used as they are', () => {
  const saved: Readonly<Record<string, string>> = { [GUEST.nameKey]: 'Mara', [GUEST.tokenKey]: 'a'.repeat(32) };
  assert.deepEqual(createGuest({ read: (key) => saved[key] ?? null, write: () => assert.fail('nothing to save') })(), { name: 'Mara', token: 'a'.repeat(32) });
});

test('a browser that keeps nothing still has one guest for the visit', () => {
  const guest = createGuest({ read: () => null, write: () => false });
  assert.deepEqual(guest(), guest());
});
