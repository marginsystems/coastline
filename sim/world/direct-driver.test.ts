import assert from 'node:assert/strict';
import { test } from 'node:test';
import { directBlocked, directDrive, DIRECT } from './direct-driver.ts';
import { DIRECT_WEIGHTS } from './direct-weights.ts';
import { createDrivingLab } from './driving-lab.ts';
import { createCitizenSim, stepCitizens } from './citizen-sim.ts';
import { localMotion } from './citizen-motion.ts';
import { MALIBU } from './malibu.ts';
import { buildWorld } from './world.ts';

const pair = (a: number, b = a) => new Float32Array([a, b]);
const route = { id: 0, xs: pair(0), zs: pair(0, 200), nx: pair(0), nz: pair(0), cumDist: pair(0, 200), totalMetres: 200 };
const body = { id: 1, x: 0, z: 20, yaw: 0, speed: 4, vx: 0, vz: 4, steer: 0, yawRate: 0, longAccel: 0, latAccel: 0,
  shoveTimer: 0, braking: false, routeS: 20, routeDirection: 1 as const, bypassOffset: 0, blockedSeconds: 0 };

test('the checkpoint controls both pedals and turns without a passing plan', () => {
  assert.equal(DIRECT_WEIGHTS.length, DIRECT.outputs * (DIRECT.inputs + 1));
  const clear = directDrive(DIRECT_WEIGHTS, body, route, [], false);
  assert.ok(clear.throttle > 0 && clear.brake === 0);
  assert.ok(directDrive(DIRECT_WEIGHTS, body, route, [], true).brake > 0.05);
  const users = [{ x: 0, z: 36, radius: 1 }];
  const blocked = directDrive(DIRECT_WEIGHTS, body, route, users, false);
  assert.notEqual(blocked.steer, clear.steer);
  assert.notDeepEqual(directDrive(DIRECT_WEIGHTS, { ...body, blockedSeconds: 12 }, route, users, false), blocked);
  assert.deepEqual(directDrive(DIRECT_WEIGHTS.map(() => 0), body, route, users, true), { throttle: 0, brake: 0, steer: 0, gear: 1 });
});

test('Malibu direct mode forwards only policy controls and never calls the residual learner', () => {
  const world = buildWorld(MALIBU);
  const sim = createCitizenSim(world);
  const lab = createDrivingLab(null, true);
  sim.lab = lab;
  assert.equal(lab.learning, false);
  let decisions = 0;
  const observer = { x: -66, z: 117.65 };
  for (let i = 0; i < 80; i++) {
    stepCitizens(sim, world, 450 + i, i / 20, 0.05, [observer], [], undefined, {
      ...localMotion,
      drive(step) {
        if ('route' in step && !step.plan.reserved) {
          assert.equal(step.lab, undefined);
          assert.equal(step.agent.pass, undefined);
          assert.equal(step.plan.decision.cmd, lab.commands.get(step.agent.id));
          assert.equal(step.plan.decision.emergencyStop, false);
          decisions++;
        }
        localMotion.drive(step);
      },
    });
  }
  assert.ok(decisions > 0);
  assert.equal(lab.memory.rewards.steps, 0);
});

test('the shared patience sensor detects a stopped ambulance beyond the old six metre window', () => {
  const ambulance = { x: 0, z: 30, speed: 0, priority: true, radius: 1.1 };
  assert.ok(directBlocked(body, [ambulance]));
  assert.ok(!directBlocked(body, [{ ...ambulance, speed: 7 }]));
  assert.ok(!directBlocked(body, [{ ...ambulance, x: 4 }]));
  assert.ok(!directBlocked(body, [{ ...ambulance, z: 10 }]));
  assert.ok(!directBlocked(body, [{ ...ambulance, z: 35 }]));
});
