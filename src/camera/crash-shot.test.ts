import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { DT } from '../../sim/clock.ts';
import { crashScale, EJECT } from '../../sim/ejection.ts';
import { createPlayerState, launchPlayerRagdoll, stepPlayerRagdoll } from '../../sim/player.ts';
import { createWorld } from '../../sim/world.ts';
import { createEjectionFrame } from '../character/ejection-frame.ts';
import { createHybridCamera } from './hybrid-camera.ts';

test('the tracking shot advances on every display frame and keeps the torso in view through landing', () => {
  const world = createWorld();
  const ground = world.groundAt(2, 177);
  for (const hz of [30, 60, 120, 144]) {
    const p = createPlayerState(2, ground + EJECT.roof, 177);
    launchPlayerRagdoll(p, 3.5, EJECT.lift, 16, EJECT.seconds);
    assert.ok(p.ragdoll);
    p.ragdoll.ejected = true;
    const frame = createEjectionFrame(), camera = new THREE.PerspectiveCamera(64, 16 / 9);
    const rig = createHybridCamera();
    const last = new THREE.Vector3();
    let accumulator = 0, previous = -1, samples = 0;
    while (p.ragdoll && p.ragdoll.elapsed < EJECT.seconds) {
      const dt = crashScale(p) / hz;
      accumulator += dt;
      while (accumulator >= DT) {
        frame.capture(p);
        stepPlayerRagdoll(p, world, DT);
        accumulator -= DT;
      }
      const shown = frame.sample(p, accumulator / DT);
      rig.update(camera, shown, null, world, false, false, 1, false, 0, 0, 0, dt);
      camera.updateMatrixWorld(true);
      const age = shown.ragdoll?.elapsed ?? EJECT.seconds;
      if (age > 0 && age < EJECT.hold) {
        assert.ok(shown.z > previous);
        if (samples) assert.ok(Math.abs(shown.z - previous - dt * 16) < 1e-6);
        previous = shown.z;
        samples++;
      }
      if (age < EJECT.seconds - EJECT.restore) {
        const centre = new THREE.Vector3(shown.x, shown.y + 0.22, shown.z).project(camera);
        assert.ok(centre.z < 1 && Math.abs(centre.x) < 0.65 && Math.abs(centre.y) < 0.72, [age, ...centre.toArray()].join(' '));
      }
      if (last.lengthSq()) assert.ok(last.distanceTo(camera.position) * hz < 30);
      last.copy(camera.position);
    }
    assert.ok(samples > hz);
  }
});
