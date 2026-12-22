import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chunkCity, createCitySender, type Checkpoint } from './city-owner.ts';
import { parseOwaCitizensPacket } from './citizen-wire.ts';

test('only a valid lease activates checkpoint traffic, within socket frame and cadence limits', () => {
  const rows = Array.from({ length: 90 }, (_, id) => [id, ...Array(28).fill(12.34)]);
  const parts: Checkpoint[] = [], sender = createCitySender();
  const send = (p: Checkpoint) => { parts.push(p); return true; };
  sender(0, 0, () => rows, send);
  assert.equal(parts.length, 0);
  const grant = parseOwaCitizensPacket({ minute: 500, list: [], lease: 42 });
  assert.equal(grant?.lease, 42);
  for (let t = 0; t < 1000; t += 16) sender(t, grant?.lease ?? 0, () => rows, send);
  assert.ok(parts.length > 1 && parts.length <= 20 && parts.every(p => JSON.stringify(p).length <= 4096));
  assert.deepEqual(JSON.parse(parts.filter(p => p.seq === 1).map(p => p.data).join('')), rows);
  assert.deepEqual(chunkCity([[NaN]], 42, 1), []);
  assert.equal(parseOwaCitizensPacket({ minute: 500, list: [], lease: -1 })?.lease, undefined);
});

test('an oversized checkpoint signals immediate relinquishment', () => {
  const packets: Checkpoint[] = [];
  createCitySender()(0, 12, () => [Array(20000).fill(1234)], packet => !!packets.push(packet));
  assert.deepEqual(packets, [{ t: 'checkpoint', lease: 12, seq: 1, count: 1, index: 0, data: '-' }]);
});
