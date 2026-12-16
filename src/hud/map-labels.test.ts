import assert from 'node:assert/strict';
import { test } from 'node:test';
import { boxesOverlap, claimLabel, MAP_LABELS, placeStreetLabels, streetShare, type LabelBox, type LabelledRoad } from './map-labels.ts';

const line = (name: string, from: [number, number], to: [number, number]): LabelledRoad => {
  const samples = [];
  const length = Math.hypot(to[0] - from[0], to[1] - from[1]);
  for (let d = 0; d <= length; d++) samples.push({ x: from[0] + (to[0] - from[0]) * d / length, z: from[1] + (to[1] - from[1]) * d / length });
  return { name, kind: 'street', closed: false, samples, spacing: 1 };
};
const measure = (text: string): number => text.length * 6;
const flat = (x: number, z: number) => ({ x, y: z });

test('street names sit on their road, read upright and never overlap', () => {
  const roads = [line('Heron Ave', [100, 900], [100, 0]), line('Bonsall Dr', [0, 400], [800, 400]), line('Pelican Ln', [0, 410], [800, 410])];
  const labels = placeStreetLabels(roads, flat, 1, 800, 900, measure, []);
  const heron = labels.filter(({ text }) => text === 'Heron Ave');
  assert.ok(heron.length >= 1);
  for (const label of heron) {
    assert.ok(Math.abs(label.x - 100) < 1e-6);
    assert.ok(Math.abs(Math.abs(label.angle) - Math.PI / 2) < 1e-6);
  }
  for (const label of labels) assert.ok(Math.abs(label.angle) <= Math.PI / 2 + 1e-9);
  for (let i = 0; i < labels.length; i++) {
    for (let j = i + 1; j < labels.length; j++) {
      const a = labels[i], b = labels[j];
      assert.ok(a && b && !boxesOverlap(a.box, b.box));
    }
  }
});

test('street names give way to place labels and hide when zoomed out', () => {
  const road = line('Heron Ave', [0, 300], [800, 300]);
  const taken: LabelBox[] = [{ left: 0, top: 280, right: 800, bottom: 320 }];
  assert.equal(placeStreetLabels([road], flat, 1, 800, 600, measure, taken).length, 0);
  assert.equal(placeStreetLabels([road], flat, MAP_LABELS.streetMinPixelsPerMetre * 0.9, 800, 600, measure, []).length, 0);
  const box = { left: 10, top: 10, right: 50, bottom: 20 };
  const claimed: LabelBox[] = [];
  assert.ok(claimLabel(box, claimed));
  assert.ok(!claimLabel({ left: 40, top: 12, right: 90, bottom: 22 }, claimed));
});

test('street names fade in over a band of zoom instead of popping', () => {
  assert.equal(streetShare(MAP_LABELS.streetMinPixelsPerMetre), 0);
  assert.equal(streetShare(MAP_LABELS.streetFullPixelsPerMetre), 1);
  let previous = 0;
  const step = (MAP_LABELS.streetFullPixelsPerMetre - MAP_LABELS.streetMinPixelsPerMetre) / 40;
  for (let ppm = MAP_LABELS.streetMinPixelsPerMetre; ppm <= MAP_LABELS.streetFullPixelsPerMetre; ppm += step) {
    const share = streetShare(ppm);
    assert.ok(share >= previous && share - previous < 0.03);
    previous = share;
  }
});
