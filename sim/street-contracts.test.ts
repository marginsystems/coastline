import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  CONTRACT_RULES,
  STREET_CONTRACTS,
  activeContract,
  createContractState,
  formatContractHud,
  stepContract,
} from './street-contracts.ts';

test('stepContract tracks high-speed velocity contract, pays out, cools down, and rotates to next contract', () => {
  const state = createContractState(0);
  assert.equal(activeContract(state).id, 'pch-velocity');

  const slow = stepContract(state, { driving: true, alive: true, speedMps: 20 }, 1.0);
  assert.equal(slow, null);
  assert.equal(state.progress, 0);

  const partial = stepContract(state, { driving: true, alive: true, speedMps: 45 }, 3.5);
  assert.equal(partial, null);
  assert.ok(Math.abs(state.progress - 3.5) < 1e-6);
  assert.equal(formatContractHud(state).progressText, '3.5/6s');

  const done = stepContract(state, { driving: true, alive: true, speedMps: 45 }, 3.0);
  assert.ok(done);
  assert.equal(done.contractId, 'pch-velocity');
  assert.equal(done.reward, STREET_CONTRACTS[0].reward);
  assert.equal(done.completedCount, 1);
  assert.equal(activeContract(state).id, 'sideways-bank');
  assert.equal(formatContractHud(state).coolingDown, true);

  const ignoredDuringCooldown = stepContract(state, { driving: true, alive: true, speedMps: 0, driftBankedPoints: 5000 }, 1.0);
  assert.equal(ignoredDuringCooldown, null);
  assert.equal(state.progress, 0);

  stepContract(state, { driving: true, alive: true, speedMps: 0 }, CONTRACT_RULES.cooldownSeconds);
  const driftDone = stepContract(state, { driving: true, alive: true, speedMps: 0, driftBankedPoints: 3200 }, 0.1);
  assert.ok(driftDone);
  assert.equal(driftDone.contractId, 'sideways-bank');
  assert.equal(state.completedCount, 2);
});

test('stepContract handles event-driven contracts across near misses, traps, eliminations, and jumps', () => {
  const nearMiss = createContractState(2);
  assert.equal(stepContract(nearMiss, { driving: true, alive: true, speedMps: 30, nearMisses: 2 }, 0.1), null);
  assert.equal(formatContractHud(nearMiss).progressText, '2/4');
  assert.equal(stepContract(nearMiss, { driving: true, alive: true, speedMps: 30, nearMisses: 2 }, 0.1)?.contractId, 'close-calls');

  const elim = createContractState(4);
  assert.equal(stepContract(elim, { driving: false, alive: true, speedMps: 0, kills: 1 }, 0.1), null);
  assert.equal(stepContract(elim, { driving: false, alive: true, speedMps: 0, kills: 1 }, 0.1)?.contractId, 'street-sweeper');

  const air = createContractState(5);
  assert.equal(stepContract(air, { driving: true, alive: true, speedMps: 30, jumpMetres: 40 }, 0.1)?.contractId, 'malibu-air');
});
