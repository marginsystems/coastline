import assert from 'node:assert/strict';
import { test } from 'node:test';
import { displaySpeed, formatSpeed, preciseMph } from './speed-units.ts';

test('the speedometer converts the unrounded speed and rounds only the final reading', () => {
  assert.equal(displaySpeed(0, 'mph'), 0);
  assert.equal(displaySpeed(100, 'mph'), 62);
  assert.equal(displaySpeed(96.56064, 'mph'), 60);
  assert.equal(displaySpeed(99.7, 'km/h'), 100);
  assert.equal(displaySpeed(100.49, 'mph'), 62);
  assert.equal(displaySpeed(100.6, 'mph'), 63);
  assert.equal(formatSpeed(214, 'mph'), '133 mph');
  assert.equal(formatSpeed(214, 'km/h'), '214 km/h');
});

test('close trap speeds can be distinguished within a whole mile per hour', () => {
  assert.equal(displaySpeed(114, 'mph'), displaySpeed(115, 'mph'));
  assert.equal(preciseMph(114), '70.8');
  assert.equal(preciseMph(115), '71.5');
});
