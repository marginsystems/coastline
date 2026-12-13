import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import type { WorldEventMarker } from '../../sim/world-events.ts';
import { UNREFLECTED_LAYER } from '../render/reflection.ts';
import { createWorldEventsFx, WORLD_EVENTS_FX } from './world-events-fx.ts';

function countDescendants(root: THREE.Object3D): number {
  let count = 0;
  root.traverse(() => {
    count++;
  });
  return count;
}

test('createWorldEventsFx adds zero lights and places every mesh on UNREFLECTED_LAYER', () => {
  const scene = new THREE.Scene();
  const fx = createWorldEventsFx(scene);
  const lights: THREE.Object3D[] = [];
  const offLayer: THREE.Object3D[] = [];

  assert.equal(fx.group.parent, scene);
  fx.group.traverse((obj) => {
    if (obj instanceof THREE.Light) lights.push(obj);
    if (!obj.layers.isEnabled(UNREFLECTED_LAYER)) offLayer.push(obj);
  });

  assert.equal(lights.length, 0);
  assert.equal(offLayer.length, 0);
  assert.ok(fx.overlays.length >= 10);
  fx.dispose();
  assert.equal(fx.group.parent, null);
});

test('createWorldEventsFx reuses pooled meshes across zone, vault, and convoy states with color and EMP feedback', () => {
  const scene = new THREE.Scene();
  const fx = createWorldEventsFx(scene);
  const baseCount = countDescendants(fx.group);
  const groundAt = (x: number, z: number): number => 1.2 + x * 0.01 - z * 0.005;

  const zoneRig = fx.group.children.find((c) => c.name === 'WorldEventZoneRig');
  const convoyRig = fx.group.children.find((c) => c.name === 'WorldEventConvoyRig');
  assert.ok(zoneRig && convoyRig);
  const zoneRing = zoneRig.children.find((c) => c.name === 'WorldEventZoneRing');
  const vaultCore = zoneRig.children.find((c) => c.name === 'WorldEventVaultCore');
  const empHalo = convoyRig.children.find((c) => c.name === 'WorldEventConvoyEmpHalo');
  const hpFill = convoyRig.children.find((c) => c.name === 'WorldEventConvoyHpFill');
  assert.ok(zoneRing instanceof THREE.Mesh && zoneRing.material instanceof THREE.MeshBasicMaterial);
  assert.ok(vaultCore && empHalo && hpFill instanceof THREE.Mesh);

  fx.update(null, groundAt, 0, 0.016);
  assert.equal(zoneRig.visible, false);
  assert.equal(convoyRig.visible, false);

  const pierIdle: WorldEventMarker = {
    kind: 'king-of-the-pier',
    phase: 'active',
    title: 'KING OF THE PIER',
    subtitle: 'Malibu Pier Deck',
    x: 700,
    z: 740,
    radius: 18,
    progress: 0,
    timeRemaining: 90,
    contested: false,
    convoyYaw: 0,
    convoyHpRatio: 1,
    convoyStalled: false,
  };
  fx.update(pierIdle, groundAt, 1.0, 0.016);
  assert.equal(zoneRig.visible, true);
  assert.equal(convoyRig.visible, false);
  assert.equal(vaultCore.visible, false);
  assert.equal(zoneRing.material.color.getHex(), WORLD_EVENTS_FX.amberColor);
  assert.equal(zoneRing.scale.x, 18);
  assert.ok(Math.abs(zoneRig.position.y - groundAt(700, 740)) < 1e-6);

  fx.update({ ...pierIdle, progress: 0.25 }, groundAt, 1.5, 0.016);
  assert.equal(zoneRing.material.color.getHex(), WORLD_EVENTS_FX.emeraldColor);

  fx.update({ ...pierIdle, progress: 0.25, contested: true }, groundAt, 2.0, 0.016);
  assert.equal(zoneRing.material.color.getHex(), WORLD_EVENTS_FX.crimsonColor);

  const heistMarker: WorldEventMarker = {
    kind: 'street-heist',
    phase: 'active',
    title: 'MALIBU VAULT HEIST',
    subtitle: 'Civic Center Plaza',
    x: 100,
    z: 20,
    radius: 12,
    progress: 0.4,
    timeRemaining: 80,
    contested: false,
    convoyYaw: 0,
    convoyHpRatio: 1,
    convoyStalled: false,
  };
  fx.update(heistMarker, groundAt, 3.0, 0.016);
  assert.equal(zoneRig.visible, true);
  assert.equal(vaultCore.visible, true);
  assert.equal(zoneRing.scale.x, 12);
  assert.equal(zoneRing.material.color.getHex(), WORLD_EVENTS_FX.emeraldColor);

  const convoyMarker: WorldEventMarker = {
    kind: 'armored-convoy',
    phase: 'active',
    title: 'ARMORED CONVOY',
    subtitle: 'Pacific Coast Highway',
    x: 120,
    z: 523,
    radius: 16,
    progress: 0.5,
    timeRemaining: 75,
    contested: false,
    convoyYaw: 1.57,
    convoyHpRatio: 0.5,
    convoyStalled: false,
  };
  fx.update(convoyMarker, groundAt, 4.0, 0.016);
  assert.equal(zoneRig.visible, false);
  assert.equal(convoyRig.visible, true);
  assert.equal(empHalo.visible, false);
  assert.ok(Math.abs(convoyRig.position.x - 120) < 1e-6);
  assert.ok(Math.abs(convoyRig.position.y - groundAt(120, 523)) < 1e-6);
  assert.ok(Math.abs(convoyRig.position.z - 523) < 1e-6);
  assert.ok(Math.abs(convoyRig.rotation.y - 1.57) < 1e-6);
  assert.ok(Math.abs(hpFill.scale.x - 0.5) < 1e-6);

  fx.update({ ...convoyMarker, convoyStalled: true }, groundAt, 4.5, 0.016);
  assert.equal(empHalo.visible, true);

  assert.equal(countDescendants(fx.group), baseCount);
  fx.dispose();
  fx.update(convoyMarker, groundAt, 5.0, 0.016);
  assert.equal(fx.group.parent, null);
});
