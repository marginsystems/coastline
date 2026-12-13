import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { defaultRemoteLoadout } from '../../net/mp-sync-codecs.ts';
import { createPlayerState } from '../../sim/player.ts';
import type { RemoteActorView } from '../net-session.ts';
import { UNREFLECTED_LAYER } from '../render/reflection.ts';
import { createRemoteCosmeticsFx, REMOTE_COSMETICS_FX } from './remote-cosmetics-fx.ts';

function makeRemote(id: number, driving: boolean, underglow: 'off' | 'cyan' | 'magenta', underglowOn: boolean): RemoteActorView {
  return {
    id,
    owaId: `p${id}`,
    name: `Driver${id}`,
    player: createPlayerState(id * 10, 0.2, id * 5, 0.5),
    vehicleId: driving ? id : null,
    driving,
    speed: driving ? 20 : 0,
    paint: 'silver',
    weapon: null,
    crouched: false,
    ads: false,
    reloading: false,
    reloadProgress: 0,
    ragdoll: false,
    hammerActive: false,
    steer: 0,
    kills: 0,
    loadout: { ...defaultRemoteLoadout('silver'), underglow, underglowOn },
  };
}

test('createRemoteCosmeticsFx pre-allocates unreflected pooled meshes without lights and activates only for driving underglow remotes', () => {
  const fx = createRemoteCosmeticsFx();
  assert.equal(fx.poolSize, REMOTE_COSMETICS_FX.maxPools);
  let lights = 0;
  let meshes = 0;
  fx.group.traverse((obj) => {
    if (obj instanceof THREE.Light) lights += 1;
    if (obj instanceof THREE.Mesh) {
      meshes += 1;
      assert.equal(obj.layers.isEnabled(UNREFLECTED_LAYER), true);
    }
  });
  assert.equal(lights, 0);
  assert.equal(meshes, REMOTE_COSMETICS_FX.maxPools);

  const remotes = [
    makeRemote(1, true, 'cyan', true),
    makeRemote(2, false, 'magenta', true),
    makeRemote(3, true, 'cyan', false),
    makeRemote(4, true, 'off', true),
  ];
  fx.update(remotes, 1.2);
  assert.equal(fx.activeCount, 1);

  fx.update([], 2.4);
  assert.equal(fx.activeCount, 0);
  fx.dispose();
});
