import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { AddPart } from './town-architecture.ts';
import { openWall, solarShade, wallFittings } from './facade-fittings.ts';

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
