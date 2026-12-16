import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { DeathRecapSession, DeathRecapSessionDeps } from './death-recap-session.ts';
import { createLazyDeathRecapSession } from './lazy-death-recap.ts';

test('createLazyDeathRecapSession buffers early damage and kill events and replays them on load', async () => {
  const ready = new Promise<void>(() => undefined);
  const events: string[] = [];
  let resolveLoad: (factory: (deps: DeathRecapSessionDeps) => DeathRecapSession) => void = () => undefined;

  const session = createLazyDeathRecapSession({} as DeathRecapSessionDeps, {
    ready,
    load: () => new Promise((r) => { resolveLoad = r; }),
  });

  assert.equal(session.timeScale, 1);
  assert.equal(session.active, false);
  assert.equal(session.canManualRespawn, true);
  assert.equal(session.cameraPose(), null);

  session.recordDamage({
    attackerId: 2, attackerName: 'Bot', weapon: 'AR', damage: 40, shieldDamage: 40, hpDamage: 0, headshot: false,
  });
  session.onPlayerKilled({
    killerId: 2, killerName: 'Bot', weapon: 'AR', headshot: true,
  });

  resolveLoad(() => ({
    get timeScale() { return 0.3; },
    get active() { return true; },
    get canManualRespawn() { return false; },
    recordDamage(sample) { events.push(`dmg:${sample.damage}`); },
    onPlayerKilled(info) { events.push(`kill:${info.killerName}`); },
    step() { events.push('step'); },
    cameraPose() { return null; },
    reset() { events.push('reset'); },
  }));
  await Promise.resolve();
  await Promise.resolve();

  assert.deepEqual(events, ['dmg:40', 'kill:Bot']);
  assert.equal(session.timeScale, 0.3);
  assert.equal(session.active, true);
  assert.equal(session.canManualRespawn, false);
  session.step(0.016);
  session.reset();
  assert.deepEqual(events, ['dmg:40', 'kill:Bot', 'step', 'reset']);
});
