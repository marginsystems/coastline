import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { AddPart } from './town-architecture.ts';
import { LOUVRE, louvreBank, openWall, solarShade, wallFittings } from './facade-fittings.ts';

test('wall graphics fit the nearest free span even with overlapping trim, returns and glazing', () => {
  const occupied = [
    { u: 0, y: 1.7, width: 3, height: 2 },
    { u: 1.4, y: 1.7, width: 1.8, height: 2 },
    { u: -4.8, y: 1.7, width: 0.4, height: 3 },
  ];
  const gap = openWall(12, occupied, 0, 1.4, [3.1, 1]);
  assert.ok(gap !== null && gap > 3.85 && gap < 4.45);
  assert.equal(openWall(12, occupied.reverse(), 0, 1.4, [3.1, 1]), gap);
  assert.equal(openWall(9, occupied, 0, 1.4, [3.1, 1]), null);
  assert.equal(openWall(12, occupied, 0, 4, [3.1, 1]), 0);
});

test('service wall keeps clear of an entrance and a shop window and fits the tag around equipment', () => {
  const parts: Parameters<AddPart>[] = [];
  const record: AddPart = (...part) => {
    parts.push(part);
  };
  const layout = wallFittings(18, 4, 3.2, record, record);
  layout.add('glass', 3.2, 1.6, 0, [2, 2, 0.08], 0xffffff);
  parts.length = 0;
  layout.condenser(3);
  layout.panel(-2);
  layout.vent(3, 2.9);
  layout.graphic(0);
  layout.finish();
  const ink = parts.find(p => p[0] === 'mark');
  const fan = parts.find(p => p[0] === 'condenser');
  assert.ok(ink && fan);
  for (const [, u, y, , [w, h]] of parts) {
    assert.ok(Math.abs(u) - w / 2 >= 1.6 && Math.abs(u) + w / 2 <= 9);
    assert.ok(Math.abs(u - 3.2) > 1 + w / 2 || Math.abs(y - 1.6) > 1 + h / 2);
    assert.ok(y + h / 2 < 4);
  }
});

test('fittings compete for space even when both drawing callbacks only record geometry', () => {
  const parts: Parameters<AddPart>[] = [];
  const record: AddPart = (...part) => { parts.push(part); };
  const layout = wallFittings(16, 4.8, 0, record, record);
  layout.panel(0);
  layout.graphic(0);
  layout.vent(0, 1.57);
  layout.vent(0, 1.57);
  layout.finish();
  const groups = parts.filter(([kind, , , , size]) => kind === 'mark' || size[0] === 0.58 || size[0] === 0.89);
  assert.equal(groups.length, 4);
  for (const [i, a] of groups.entries()) {
    for (const b of groups.slice(i + 1)) {
      assert.ok(Math.abs(a[1] - b[1]) > (a[4][0] + b[4][0]) / 2);
    }
  }
});

test('sunshades are connected to their wall and stay inside their assigned upper bay', () => {
  let count = 0;
  const shell: AddPart = (kind, u, level, d, [w, h, depth]) => {
    count++;
    assert.equal(kind, 'metal');
    assert.ok(level - h / 2 >= 4.8 && Math.abs(u) + w / 2 < 2);
    assert.equal(d - depth / 2, 0);
  };
  for (let i = 0; i < 100; i++) {
    solarShade(shell, () => {}, i / 100, 4, 1, 0, 6.2, 2.8, 1.8, 10);
    solarShade(shell, () => {}, i / 100, 4, 1, 0, 2.1, 2.8, 1.8, 10);
  }
  assert.ok(count > 50 && count < 100);
});

test('a service bay is a framed bank of tilted louvres, never one bare sheet', () => {
  for (const [w, h] of [[2.2, 1.7], [6.4, 1.6], [5, 2.6]] as const) {
    const shell: Parameters<AddPart>[] = [], slats: Parameters<AddPart>[] = [];
    louvreBank((...part) => shell.push(part), (...part) => slats.push(part), 3, 7, w, h, 0x4f5c5e, 0x4e5d61);
    for (const [, u, y, outset, size, , pitch = 0] of [...shell, ...slats]) {
      const reach = (size[1] * Math.cos(pitch) + size[2] * Math.abs(Math.sin(pitch))) / 2;
      assert.ok(Math.abs(u - 3) + size[0] / 2 <= w / 2 + 1e-6 && Math.abs(y - 7) + reach <= h / 2 + 0.02);
      assert.ok(outset - size[2] / 2 > -1e-6);
    }
    const sheets = shell.filter(([, , , , size]) => size[0] > 1.8 && size[1] > 1);
    assert.equal(sheets.length, 1);
    const front = LOUVRE.backing.outset + LOUVRE.backing.depth / 2;
    for (const [, , , outset, size, , pitch = 0] of slats) {
      assert.ok(pitch < 0);
      assert.ok(outset - (size[1] * Math.sin(-pitch) + size[2] * Math.cos(pitch)) / 2 > front - 0.03);
      assert.ok(outset + size[1] * Math.sin(-pitch) / 2 < LOUVRE.frame.depth);
    }
    const levels = slats.map(([, , y]) => y);
    for (let i = 1; i < levels.length; i++) assert.ok((levels[i] ?? 0) - (levels[i - 1] ?? 0) < 0.3);
    assert.ok(slats.length * LOUVRE.slat.height > h * 0.7);
  }
});
