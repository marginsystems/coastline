import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { applyBodyPaintHex, createCarLightbar } from './car-lightbar.ts';

test('createCarLightbar mounts on chassis Body roof above trim antennas and alternates red/blue strobes cleanly', () => {
  const chassis = new THREE.Group();
  const body = new THREE.Mesh(
    new THREE.BoxGeometry(1.8, 1.12, 4.8),
    new THREE.MeshStandardMaterial({ name: 'Body' }),
  );
  body.position.y = 0.79;
  const antenna = new THREE.Mesh(
    new THREE.BoxGeometry(0.05, 0.3, 0.05),
    new THREE.MeshStandardMaterial({ name: 'Trim' }),
  );
  antenna.position.set(0, 1.45, -1.2);
  chassis.add(body, antenna);

  const bar = createCarLightbar(chassis);
  assert.ok(bar.group.position.y > 1.35 && bar.group.position.y < 1.44);
  assert.equal(bar.overlays.length, 2);

  bar.update(true, 0.1, false);
  const redSprite = bar.overlays[0] as THREE.Sprite;
  const blueSprite = bar.overlays[1] as THREE.Sprite;
  assert.ok(redSprite.material.opacity > 0 || blueSprite.material.opacity > 0);

  bar.update(true, 0.1, true);
  assert.equal(redSprite.material.opacity, 0);
  assert.equal(blueSprite.material.opacity, 0);
});

test('applyBodyPaintHex tints untextured Body and Paint materials without touching Glass', () => {
  const body = new THREE.MeshStandardMaterial({ name: 'Body', color: 0xffffff });
  const glass = new THREE.MeshStandardMaterial({ name: 'Glass', color: 0xffffff });
  applyBodyPaintHex([body, glass], 0x224488);
  assert.equal(body.color.getHex(), 0x224488);
  assert.equal(glass.color.getHex(), 0xffffff);
});
