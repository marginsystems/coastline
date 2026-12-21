import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  CITIZEN_WIRE,
  compactCitizenInterruptPayload,
  encodeCitizenDoorUpdate,
  encodeCitizenHorn,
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
  assert.equal(packet.doors, undefined);
  assert.equal(packet.horns, undefined);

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
  assert.deepEqual(imp, { id: 9, d: 10, st: 12, ag: 14, dmg: 0, ivx: 34, ivz: -8.5, iyr: 6.5 });
  assert.deepEqual(compactCitizenInterruptPayload(imp), { id: 9, d: 10, st: 12, ag: 14, dmg: 0, ivx: 34, ivz: -8.5, iyr: 6.5 });
});

test('citizen wire parses and caps optional server doors and horns while rejecting invalid entries', () => {
  const doorRow = encodeCitizenDoorUpdate(19, true, 3);
  const hornRow = encodeCitizenHorn(120.456, -44.123, true);
  assert.deepEqual(doorRow, [19, 1, 3]);
  assert.deepEqual(hornRow, [120.46, -44.12, 1]);

  const parsed = parseOwaCitizensPacket({
    minute: 512.5,
    list: [],
    doors: [
      [-1, 1, 1],
      [12, 2, 1],
      [12, 1, 0],
      doorRow,
      encodeCitizenDoorUpdate(20, false, 4),
    ],
    horns: [
      [99999, 0, 1],
      [10, 20, 2],
      hornRow,
      encodeCitizenHorn(15, 25, false),
    ],
  });
  assert.ok(parsed);
  assert.deepEqual(parsed.doors, [
    { id: 19, open: true, revision: 3 },
    { id: 20, open: false, revision: 4 },
  ]);
  assert.deepEqual(parsed.horns, [
    { x: 120.46, z: -44.12, aggressive: true },
    { x: 15, z: 25, aggressive: false },
  ]);

  const capped = parseOwaCitizensPacket({
    minute: 600,
    list: [],
    doors: Array.from({ length: CITIZEN_WIRE.maxDoors + 10 }, (_, idx) => encodeCitizenDoorUpdate(idx, true, 1)),
    horns: Array.from({ length: CITIZEN_WIRE.maxHorns + 10 }, (_, idx) => encodeCitizenHorn(idx, idx, false)),
  });
  assert.ok(capped);
  assert.equal(capped.doors?.length, CITIZEN_WIRE.maxDoors);
  assert.equal(capped.horns?.length, CITIZEN_WIRE.maxHorns);
});

test('optional ambulance state rejects invalid indices and coordinates without dropping citizen updates', () => {
  const valid = [0, 20, 30, 1, 10, 0, 35, 1];
  const packet = parseOwaCitizensPacket({ minute: 500, list: [], ambulances: [
    [-1, 20, 30, 1, 10, 0, 35, 1], [1, NaN, 30, 1, 10, 0, 35, 1], valid,
  ] });
  assert.deepEqual(packet?.ambulances, [valid]);
  assert.equal(parseOwaCitizensPacket({ minute: 500, list: [] })?.ambulances, undefined);
});

test('parking displacements preserve driveway IDs, filter bad poses and distinguish old servers', () => {
  const pose = [-1024, 3, -5, 1.4, -4, 7];
  const packet = { minute: 20, list: [] };
  assert.deepEqual(parseOwaCitizensPacket({ ...packet, displaced: [pose, [3], [1, 0, 0, 0, Infinity, 0]] })?.displaced, [pose]);
  assert.deepEqual(parseOwaCitizensPacket({ ...packet, displaced: [] })?.displaced, []);
  assert.equal(parseOwaCitizensPacket(packet)?.displaced, undefined);
});

test('hit metadata is bounded and lateral ambulance speeds preserve legacy rows', () => {
  const hit = { id: 4, d: 0, st: 0, ag: 0, dmg: 0, ivx: 12, ivz: 0, iyr: 0, hit: 42, px: 8, pz: -9 };
  assert.deepEqual(parseCitizenInterruptPayload(compactCitizenInterruptPayload(hit)), { ...hit, px: 0.75, pz: -0.75 });
  const row = [0, 2, 1, 0, 0, 0, 3, 1];
  const p = { minute: 20, list: [], ambulances: [row] };
  assert.deepEqual(parseOwaCitizensPacket(p)?.ambulances, [row]);
  const full = parseOwaCitizensPacket({ ...p, contactVersion: 1, acceptedHits: [[4, 42], [-1, 0]], ambulanceVelocity: [[5, 0]] });
  assert.deepEqual(full?.ambulances, [[...row, 5, 0]]);
  assert.deepEqual(full?.acceptedHits, [[4, 42]]);
});
