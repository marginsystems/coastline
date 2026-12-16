import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  compactCitizenInterruptPayload,
  parseCitizenInterruptPayload,
  parseOwaCitizensPacket,
  parseOwaClockAnchor,
} from './citizen-wire.ts';

test('citizen wire parsers validate clock anchors, AOI packets, and interrupts', () => {
  const clock = parseOwaClockAnchor({ epochMs: 1_700_000_000_000, timeScale: 60, offsetMinutes: 445 });
  assert.deepEqual(clock, { epochMs: 1_700_000_000_000, timeScale: 60, offsetMinutes: 445 });
  assert.equal(parseOwaClockAnchor({ epochMs: 1, timeScale: -1, offsetMinutes: 0 }), null);

  const packet = parseOwaCitizensPacket({
    minute: 1050,
    list: [[7, 6, 610, -110, 1.5, 13.5, 0x2b4468, 3, 55, 70, 78, 1]],
  });
  assert.ok(packet);
  assert.equal(packet.minute, 1050);
  assert.equal(packet.list.length, 1);

  const intr = parseCitizenInterruptPayload({ id: 7, d: 120, st: 20, ag: 25, dmg: 35 });
  assert.deepEqual(intr, { id: 7, d: 120, st: 20, ag: 25, dmg: 35 });
  assert.deepEqual(compactCitizenInterruptPayload(intr), { id: 7, d: 120, st: 20, ag: 25, dmg: 35 });
  assert.equal(parseCitizenInterruptPayload({ id: -1, d: 10, st: 5, ag: 5, dmg: 0 }), null);

  const validRow = [7, 6, 610, -110, 1.5, 13.5, 0x2b4468, 3, 55, 70, 78, 1];
  const mixed = parseOwaCitizensPacket({
    minute: 1050,
    list: [[1, 2], ...Array.from({ length: 42 }, (_, idx) => [idx + 1, ...validRow.slice(1)])],
  });
  assert.ok(mixed);
  assert.equal(mixed.list.length, 42);
  assert.equal(mixed.list[41]?.[0], 42);

  const extended = parseOwaCitizensPacket({
    minute: 1051,
    list: [[9, 6, 12, 34, 0.5, 11.2, 0x112233, 0, 90, 10, 10, 1, 5.4, 9.8, 0.24, 0.42]],
  });
  assert.ok(extended);
  assert.equal(extended.list[0]?.length, 16);
  assert.equal(extended.list[0]?.[14], 0.24);
  assert.equal(extended.list[0]?.[15], 0.42);

  const imp = parseCitizenInterruptPayload({ id: 9, d: 10, st: 12, ag: 14, dmg: 0, ivx: 99, ivz: -8.5, iyr: 12 });
  assert.deepEqual(imp, { id: 9, d: 10, st: 12, ag: 14, dmg: 0, ivx: 28, ivz: -8.5, iyr: 6 });
  assert.deepEqual(compactCitizenInterruptPayload(imp), { id: 9, d: 10, st: 12, ag: 14, dmg: 0, ivx: 28, ivz: -8.5, iyr: 6 });
});
