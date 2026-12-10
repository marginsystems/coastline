import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createFacadeGlassHitTest } from './facade-glass-hit.ts';
import type { ArchitecturePart } from './town-architecture.ts';

const pane: ArchitecturePart = { kind: 'glass', x: 0, y: 1.6, z: 0.065, yaw: 0, size: [2, 1.4, 0.08], tint: 0 };
const frame: ArchitecturePart = { ...pane, kind: 'metal', x: -0.7, z: 0.13, size: [0.08, 1.4, 0.12] };
const hit = createFacadeGlassHitTest();
const shot = { ox: 0, oy: 1.6, oz: 8, tx: 0, ty: 1.6, tz: 0 };

test('an exterior hit on the pane lands on its front, ahead of the wall', () => {
  const result = hit(shot, [pane], [frame]);
  assert.equal(result?.pane, pane);
  assert.ok(result && Math.abs(result.z - 0.105) < 1e-9);
});

test('a frame, a miss, an earlier obstruction and the back of the wall leave the pane intact', () => {
  assert.equal(hit({ ...shot, ox: frame.x, tx: frame.x }, [pane], [frame]), null);
  assert.equal(hit({ ...shot, ox: 2, tx: 2 }, [pane], [frame]), null);
  assert.equal(hit(shot, [pane], [{ ...frame, x: 0, z: 0.5, size: [2, 1.4, 0.08] }]), null);
  assert.equal(hit({ ...shot, oz: -8, tz: 0.14 }, [pane], [frame]), null);
});

test('the display pane takes the hit before the window backing and exposed edges can hit the base pane', () => {
  const display: ArchitecturePart = { ...pane, kind: 'window', z: 0.73, size: [1.9, 1.3, 0.028] };
  const backing: ArchitecturePart = { ...pane, kind: 'wall', z: 0.12, size: [1.98, 1.4, 0.132] };
  const panes = [pane, display];
  assert.equal(hit(shot, panes, [backing])?.pane, display);
  assert.equal(hit({ ...shot, ox: 0.995, tx: 0.995 }, panes, [backing])?.pane, pane);
});
