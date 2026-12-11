import assert from 'node:assert/strict';
import { test } from 'node:test';
import { NET, parseClientMsg, parseServerMsg } from './protocol.ts';

test('protocol parses valid hello, input, switch, and chat frames and rejects malformed data', () => {
  const hello = parseClientMsg(JSON.stringify({ t: 'hello', version: NET.version, name: 'Marat', mode: 'freeroam' }));
  assert.deepEqual(hello, { t: 'hello', version: NET.version, name: 'Marat', mode: 'freeroam' });

  const input = parseClientMsg(JSON.stringify({ t: 'input', frame: { b: 5, yaw: 1.2, pitch: -0.1 } }));
  assert.deepEqual(input, { t: 'input', frame: { b: 5, yaw: 1.2, pitch: -0.1 } });

  const sw = parseClientMsg(JSON.stringify({ t: 'switch', mode: 'br' }));
  assert.deepEqual(sw, { t: 'switch', mode: 'br' });

  assert.equal(parseClientMsg('not json'), null);
  assert.equal(parseClientMsg(JSON.stringify({ t: 'hello', version: 1, name: 'x', mode: 'invalid' })), null);

  const welcome = parseServerMsg(JSON.stringify({ t: 'welcome', version: 1, playerId: 7, mode: 'br', seed: 4242 }));
  assert.deepEqual(welcome, { t: 'welcome', version: 1, playerId: 7, mode: 'br', seed: 4242 });

  const pose = parseClientMsg(JSON.stringify({
    t: 'pose',
    pose: {
      x: 1, y: 2, z: 3, yaw: 0.4, pitch: -0.1, hp: 90, shield: 40, alive: true, driving: false, speed: 5, paint: 'blue',
      weapon: 'sniper', crouched: true, ads: true, reloading: false, reloadProgress: 0.5, ragdoll: false, hammerActive: false, steer: 0.2, kills: 4,
    },
  }));
  assert.ok(pose && pose.t === 'pose');
  assert.equal(pose.pose.weapon, 'sniper');
  assert.equal(pose.pose.crouched, true);
  assert.equal(pose.pose.ads, true);
  assert.equal(pose.pose.kills, 4);

  const upgrades = parseClientMsg(JSON.stringify({
    t: 'input',
    frame: { b: 1, yaw: 0, pitch: 0, cmd: { kind: 'garage-upgrades', ecu: true, roadTyres: false } },
  }));
  assert.deepEqual(upgrades, {
    t: 'input',
    frame: { b: 1, yaw: 0, pitch: 0, cmd: { kind: 'garage-upgrades', ecu: true, roadTyres: false } },
  });

  const badUpgrades = parseClientMsg(JSON.stringify({
    t: 'input',
    frame: { b: 1, yaw: 0, pitch: 0, cmd: { kind: 'garage-upgrades', ecu: 'yes', roadTyres: false } },
  }));
  assert.deepEqual(badUpgrades, { t: 'input', frame: { b: 1, yaw: 0, pitch: 0 } });

  const quickHeal = parseClientMsg(JSON.stringify({
    t: 'input',
    frame: { b: 1, yaw: 0, pitch: 0, cmd: { kind: 'quick-heal' } },
  }));
  assert.deepEqual(quickHeal, { t: 'input', frame: { b: 1, yaw: 0, pitch: 0, cmd: { kind: 'quick-heal' } } });
});
