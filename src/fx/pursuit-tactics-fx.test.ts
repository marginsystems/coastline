import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import {
  createPursuitTactics,
  PURSUIT_TACTICS,
  stepPursuitTactics,
} from '../../sim/world/pursuit-tactics.ts';
import { UNREFLECTED_LAYER } from '../render/reflection.ts';
import { createPursuitTacticsFx, PURSUIT_FX } from './pursuit-tactics-fx.ts';

function countDescendants(root: THREE.Object3D): number {
  let count = 0;
  root.traverse(() => {
    count++;
  });
  return count;
}

test('createPursuitTacticsFx contains zero PointLight or SpotLight and puts overlays on UNREFLECTED_LAYER', () => {
  const fx = createPursuitTacticsFx();
  const lights: THREE.Object3D[] = [];
  const offLayer: THREE.Object3D[] = [];

  fx.group.traverse((obj) => {
    if (obj instanceof THREE.PointLight || obj instanceof THREE.SpotLight || obj instanceof THREE.Light) {
      lights.push(obj);
    }
    if (obj !== fx.group && !obj.layers.isEnabled(UNREFLECTED_LAYER)) {
      offLayer.push(obj);
    }
  });

  assert.equal(lights.length, 0);
  assert.equal(offLayer.length, 0);
  const roadblocks = fx.group.children.filter((c) => c.name === 'PursuitRoadblock');
  assert.equal(roadblocks.length, PURSUIT_TACTICS.maxRoadblocks);
  assert.ok(fx.group.children.some((c) => c.name === 'PursuitChopper'));
  assert.ok(fx.group.children.some((c) => c.name === 'PursuitSearchlightCone'));
  assert.ok(fx.group.children.some((c) => c.name === 'PursuitSearchlightDisc'));
});

test('createPursuitTacticsFx preserves pooled child count across syncs and toggles roadblocks and chopper cleanly', () => {
  const fx = createPursuitTacticsFx();
  const state = createPursuitTactics();
  const baseTopLevel = fx.group.children.length;
  const baseTotal = countDescendants(fx.group);
  const groundAt = (x: number, z: number): number => 2.5 + x * 0.04 + z * 0.01;

  fx.sync(state, groundAt, 0);
  const roadblocks = fx.group.children.filter((c) => c.name === 'PursuitRoadblock');
  const chopper = fx.group.children.find((c) => c.name === 'PursuitChopper');
  const beamCone = fx.group.children.find((c) => c.name === 'PursuitSearchlightCone');
  const beamDisc = fx.group.children.find((c) => c.name === 'PursuitSearchlightDisc');
  assert.ok(chopper && beamCone && beamDisc);

  assert.equal(roadblocks.filter((r) => r.visible).length, 0);
  assert.equal(chopper.visible, false);
  assert.equal(beamCone.visible, false);
  assert.equal(beamDisc.visible, false);

  stepPursuitTactics(state, {
    dt: 0.5,
    heatLevel: 3,
    playerX: 0,
    playerZ: 0,
    playerYaw: 0,
    playerSpeed: 28,
    spotted: true,
    shelter: 0,
    headlightsOff: false,
    roadName: 'Pacific Coast Hwy',
    aheadRoadPoint: { x: 10, z: 120, yaw: 0.35 },
  });
  fx.sync(state, groundAt, 0.1);

  assert.equal(fx.group.children.length, baseTopLevel);
  assert.equal(countDescendants(fx.group), baseTotal);
  assert.equal(roadblocks.filter((r) => r.visible).length, 1);
  const firstRb = roadblocks[0];
  assert.ok(firstRb);
  assert.equal(firstRb.position.x, 10);
  assert.ok(Math.abs(firstRb.position.y - groundAt(10, 120)) < 1e-6);
  assert.equal(firstRb.position.z, 120);
  assert.ok(Math.abs(firstRb.rotation.y - 0.35) < 1e-6);

  const spikeStrip = firstRb.children.find((c) => c.name === 'PursuitSpikeStrip');
  assert.ok(spikeStrip);
  assert.equal(spikeStrip.visible, true);
  assert.equal(PURSUIT_FX.spikeBaseDepth, PURSUIT_TACTICS.spikeHalfWidth * 2);

  const flasherMats: THREE.MeshStandardMaterial[] = [];
  firstRb.traverse((obj) => {
    if (obj instanceof THREE.Mesh && obj.material instanceof THREE.MeshStandardMaterial) {
      if (obj.material.color.getHex() === PURSUIT_FX.flasherRed || obj.material.color.getHex() === PURSUIT_FX.flasherBlue) {
        if (!flasherMats.includes(obj.material)) flasherMats.push(obj.material);
      }
    }
  });
  assert.equal(flasherMats.length, 2);
  const redMat = flasherMats.find((m) => m.color.getHex() === PURSUIT_FX.flasherRed);
  const blueMat = flasherMats.find((m) => m.color.getHex() === PURSUIT_FX.flasherBlue);
  assert.ok(redMat && blueMat);
  fx.sync(state, groundAt, 0.1);
  assert.equal(redMat.emissiveIntensity, PURSUIT_FX.flasherEmissiveOn);
  assert.equal(blueMat.emissiveIntensity, PURSUIT_FX.flasherEmissiveOff);
  fx.sync(state, groundAt, 0.1 + Math.PI / PURSUIT_FX.flasherRate);
  assert.equal(redMat.emissiveIntensity, PURSUIT_FX.flasherEmissiveOff);
  assert.equal(blueMat.emissiveIntensity, PURSUIT_FX.flasherEmissiveOn);

  stepPursuitTactics(state, {
    dt: 0.25,
    heatLevel: 3,
    playerPrevX: 10,
    playerPrevZ: 115,
    playerX: 10,
    playerZ: 125,
    playerYaw: 0.35,
    playerSpeed: 30,
    spotted: true,
    shelter: 0,
    headlightsOff: false,
    roadName: 'Pacific Coast Hwy',
    aheadRoadPoint: null,
  });
  fx.sync(state, groundAt, 0.5);
  assert.equal(firstRb.visible, true);
  assert.equal(spikeStrip.visible, false);

  stepPursuitTactics(state, {
    dt: 0.5,
    heatLevel: 4,
    playerX: 25,
    playerZ: 140,
    playerYaw: 0,
    playerSpeed: 32,
    spotted: true,
    shelter: 0,
    headlightsOff: false,
    roadName: 'Pacific Coast Hwy',
    aheadRoadPoint: null,
  });
  fx.sync(state, groundAt, 1.0);

  assert.equal(fx.group.children.length, baseTopLevel);
  assert.equal(countDescendants(fx.group), baseTotal);
  assert.equal(chopper.visible, true);
  assert.equal(beamCone.visible, true);
  assert.equal(beamDisc.visible, true);

  const expectedHeliY = groundAt(state.chopper.x, state.chopper.z) + state.chopper.y;
  assert.ok(Math.abs(chopper.position.y - expectedHeliY) < 1e-6);

  const expectedDiscY = groundAt(state.chopper.beamX, state.chopper.beamZ) + PURSUIT_FX.discLift;
  assert.ok(Math.abs(beamDisc.position.x - state.chopper.beamX) < 1e-6);
  assert.ok(Math.abs(beamDisc.position.y - expectedDiscY) < 1e-6);
  assert.ok(Math.abs(beamDisc.position.z - state.chopper.beamZ) < 1e-6);

  const mainRotor = chopper.children.find((c) => c.name === 'PursuitChopperMainRotor');
  assert.ok(mainRotor);
  assert.ok(Math.abs(mainRotor.rotation.y - state.chopper.rotorAngle) < 1e-6);

  assert.ok(beamDisc instanceof THREE.Mesh && beamDisc.material instanceof THREE.MeshBasicMaterial);
  assert.equal(beamDisc.material.opacity, PURSUIT_FX.discLockedOpacity);

  stepPursuitTactics(state, {
    dt: 0.5,
    heatLevel: 4,
    playerX: 25,
    playerZ: 140,
    playerYaw: 0,
    playerSpeed: 2,
    spotted: false,
    shelter: 0.85,
    headlightsOff: true,
    roadName: 'Pacific Coast Hwy',
    aheadRoadPoint: null,
  });
  fx.sync(state, groundAt, 1.5);
  assert.equal(beamDisc.material.opacity, PURSUIT_FX.discSweepOpacity);

  stepPursuitTactics(state, {
    dt: 0.5,
    heatLevel: 0,
    playerX: 25,
    playerZ: 140,
    playerYaw: 0,
    playerSpeed: 0,
    spotted: false,
    shelter: 0,
    headlightsOff: false,
    roadName: 'Pacific Coast Hwy',
    aheadRoadPoint: null,
  });
  fx.sync(state, groundAt, 2.0);
  assert.equal(roadblocks.filter((r) => r.visible).length, 0);
  assert.equal(chopper.visible, false);
  assert.equal(beamCone.visible, false);
  assert.equal(beamDisc.visible, false);
  assert.equal(fx.group.children.length, baseTopLevel);
  assert.equal(countDescendants(fx.group), baseTotal);
});
