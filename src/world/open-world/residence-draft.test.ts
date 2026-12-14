import assert from 'node:assert/strict';
import { test } from 'node:test';
import { COAT, createDraft, SKIN } from './residence-draft.ts';

const on = { u0: -2, u1: 3, back: -4, front: 0 };

function volume(mirrored: boolean): number {
  const draft = createDraft(mirrored);
  draft.box(on, 0, 3, { skin: 'plain' });
  const position = draft.geometry().getAttribute('position');
  let sum = 0;
  for (let i = 0; i < position.count; i += 3) {
    const [ax, ay, az, bx, by, bz, cx, cy, cz] = [0, 1, 2].flatMap((k) => [position.getX(i + k), position.getY(i + k), position.getZ(i + k)]);
    if (ax === undefined || ay === undefined || az === undefined || bx === undefined || by === undefined || bz === undefined || cx === undefined || cy === undefined || cz === undefined) continue;
    sum += (ax * (by * cz - bz * cy) + ay * (bz * cx - bx * cz) + az * (bx * cy - by * cx)) / 6;
  }
  return sum;
}

test('a mirrored box still faces outward', () => {
  assert.ok(volume(false) > 0);
  assert.ok(Math.abs(volume(false) - volume(true)) < 1e-3);
});

test('faces carry their skin and coat to the shader', () => {
  const draft = createDraft();
  draft.box(on, 0, 3, { skin: 'brick', coat: 'wall' });
  const skins = draft.geometry().getAttribute('aSkin');
  assert.equal(skins.getX(0), SKIN.brick);
  assert.equal(skins.getY(0), COAT.wall);
});

test('every window gets its own light switch', () => {
  const draft = createDraft();
  for (const h of [-1, 1]) draft.pane(on, 'front', h, 1.5, 1, 1, { skin: 'plain' }, [2, 2], null);
  const skins = draft.geometry().getAttribute('aSkin'), switches = new Set<number>();
  for (let i = 0; i < skins.count; i++) if (skins.getX(i) === SKIN.glass) switches.add(skins.getY(i));
  assert.equal(switches.size, 2);
});
