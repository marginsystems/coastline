import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CONTACT_LIMIT, contactSender, readContacts, type ContactFrame, type ContactRow } from './contact-frame.ts';

test('contact batches retain the latest solved motion across backpressure and clear at takeover', () => {
  const out: ContactFrame[] = [], sender = contactSender();
  const send = (p: ContactFrame) => !!out.push(p);
  sender.record([0, 2, 1, 1, 0, 1, 0, 0], 0);
  sender.flush(0, () => false);
  sender.record([0, 2, 2, 1, 0, 3, 0, 0], 10);
  sender.flush(10, send);
  assert.deepEqual(sender.pending(0, 100), out[0]?.rows);
  assert.deepEqual(sender.pending(out[0]?.seq ?? 0, 100), []);
  assert.deepEqual(out[0]?.rows, [[0, 2, 2, 1, 0, 3, 0, 0]]);
  for (let i = 0; i <= CONTACT_LIMIT; i++) sender.record([4, i, 1, 1, 0, 1, 0, 0], 35);
  sender.flush(40, send);
  assert.equal(out.length, 1);
  sender.flush(80, send);
  assert.equal(out[1]?.rows.length, CONTACT_LIMIT);
  assert.ok(JSON.stringify(out[1]).length < 4096);
  sender.clear();
  sender.flush(180, send);
  sender.record([2, 1, 0, 0, 0, 8, 0, 0], 190);
  sender.flush(200, send);
  assert.deepEqual(out[2]?.rows, [[2, 1, 0, 0, 0, 8, 0, 0]]);
  sender.record([2, 1, 0, 0, 0, 9, 0, 0], 210);
  sender.flush(800, send);
  assert.equal(out.length, 3);
});

test('invalid contact reports fail closed', () => {
  const row: ContactRow = [2, 2, 1, 1, 0, 1, 0, 0];
  for (const rows of [[], [[1]], [[...row, 1]], [[2, 1, 0, 1, 1, Infinity, 0, 0]], Array(25).fill(row)]) {
    assert.equal(readContacts(2, rows), undefined);
  }
  assert.equal(readContacts(0, [row]), undefined);
});
