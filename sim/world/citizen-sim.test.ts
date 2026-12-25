import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  CITIZEN_SIM,
  createCitizenSimFromRegistry,
  damageCitizenVehicle,
  decodeCitizenSnapshot,
  encodeCitizenSnapshots,
  interruptCitizen,
  isDrivewayCarVisible,
  stepCitizens,
} from './citizen-sim.ts';
import { sampleStrollLoop } from './citizen-parking.ts';
import { buildCitizenWorld, evaluateCitizen, isWorkDay, sampleRoutePose } from './citizens.ts';
import { CITIZEN_TRAFFIC } from './citizen-traffic.ts';
import { MALIBU } from './malibu.ts';
import { townCrossings } from './town.ts';
import { buildWorld } from './world.ts';

const sharedWorld = buildWorld(MALIBU);
const sharedRegistry = buildCitizenWorld(sharedWorld);
const sharedCrossings = townCrossings(sharedWorld);

test('standing by a house near return time materializes the approaching commuter and demotes when observer leaves', () => {
  const world = sharedWorld;
  const sim = createCitizenSimFromRegistry(sharedRegistry, sharedCrossings);
  const citizen = sim.registry.citizens.find((c) => c.id >= 3 && isWorkDay(c.schedule, 0));
  assert.ok(citizen);

  const approachMin = citizen.schedule.workEndMin + citizen.commuteDurationMin * 0.92;
  const observer = [{ x: citizen.homeDrive.x, z: citizen.homeDrive.z }];
  stepCitizens(sim, world, approachMin, 100, 0.25, observer);

  const active = sim.active.get(citizen.id);
  assert.ok(active, 'expected approaching citizen to materialize near their house');
  assert.equal(active.inVehicle, true);
  assert.equal(isDrivewayCarVisible(sim, citizen.homeLotIndex, approachMin), false);

  stepCitizens(sim, world, approachMin + 0.5, 100.5, 0.5, []);
  assert.equal(sim.active.size, 0);
  assert.equal(sim.activeVehicleIds.size, 0);
});

test('blocking an evening commuter car accumulates delay, triggers honk, and creates tired aggressive next-day mood', () => {
  const world = sharedWorld;
  const sim = createCitizenSimFromRegistry(sharedRegistry, sharedCrossings);
  const citizen = sim.registry.citizens.find((c) => c.id >= 4 && isWorkDay(c.schedule, 0) && isWorkDay(c.schedule, 1));
  assert.ok(citizen);

  const approachMin = citizen.schedule.workEndMin + citizen.commuteDurationMin * 0.6;
  const poseAtApproach = evaluateCitizen(sharedRegistry, citizen.id, approachMin);
  const route = sim.registry.routes[citizen.commuteRouteId];
  assert.ok(route);
  stepCitizens(sim, world, approachMin, 50, 0.25, [{ x: poseAtApproach.x + 25, z: poseAtApproach.z }]);

  const anyDriving = [...sim.active.values()].find((a) => a.phase === 'driving-home' || a.phase === 'driving-to-work');
  assert.ok(anyDriving, 'expected at least one materialized commuter vehicle');

  let honked = false;
  let tMin = approachMin;
  for (let i = 0; i < 40; i++) {
    const blockerX = anyDriving.x + Math.sin(anyDriving.yaw) * 4;
    const blockerZ = anyDriving.z + Math.cos(anyDriving.yaw) * 4;
    const events = stepCitizens(
      sim,
      world,
      tMin,
      50 + i * 0.25,
      0.25,
      [{ x: anyDriving.x + 25, z: anyDriving.z }],
      [{ x: blockerX, z: blockerZ, radius: 2.2 }],
      60,
    );
    if (events.some((e) => e.kind === 'honk' && e.citizenId === anyDriving.id)) honked = true;
    tMin += 0.25;
  }
  assert.equal(honked, true);

  interruptCitizen(sim, anyDriving.id, 120, 16, 18, tMin, true);
  stepCitizens(sim, world, tMin + 1, 61, 0.5, []);
  assert.equal(sim.active.size, 0);

  const nextMorningDrive = 1440 + anyDriving.profile.schedule.departMin + 22 + anyDriving.profile.commuteDurationMin * 0.5;
  const nextPos = evaluateCitizen(sharedRegistry, anyDriving.id, nextMorningDrive);
  stepCitizens(sim, world, nextMorningDrive, 1500, 0.3, [{ x: nextPos.x + 25, z: nextPos.z }]);

  const mem = sim.memories.get(anyDriving.id);
  assert.ok(mem);
  assert.ok(mem.energy < 75, `expected tired energy next morning, got ${mem.energy}`);
  assert.ok(mem.aggression > 45, `expected elevated aggression next morning, got ${mem.aggression}`);
});

test('citizen vehicle damage wrecks car and snapshot tuples round-trip cleanly', () => {
  const world = sharedWorld;
  const sim = createCitizenSimFromRegistry(sharedRegistry, sharedCrossings);
  const citizen = sim.registry.citizens.find((c) => c.id >= 2 && isWorkDay(c.schedule, 0));
  assert.ok(citizen);

  const approachMin = citizen.schedule.workEndMin + citizen.commuteDurationMin * 0.96;
  stepCitizens(sim, world, approachMin, 200, 0.3, [{ x: citizen.homeDrive.x, z: citizen.homeDrive.z }]);
  const agent = sim.active.get(citizen.id);
  assert.ok(agent);

  const encoded = encodeCitizenSnapshots(sim, agent.x, agent.z, CITIZEN_SIM.despawnRadius);
  const foundTuple = encoded.find((row) => row[0] === agent.id);
  assert.ok(foundTuple);
  const decoded = decodeCitizenSnapshot(foundTuple);
  assert.ok(decoded);
  assert.equal(decoded.id, agent.id);
  assert.equal(decoded.inVehicle, true);

  const hit = damageCitizenVehicle(sim, agent.id, 200, approachMin);
  assert.ok(hit && hit.destroyed);
  assert.equal(agent.wrecked, true);
});

test('arriving commuter pulls into driveway, exits car, opens home front door, and enters home', () => {
  const world = buildWorld(MALIBU);
  const sim = createCitizenSimFromRegistry(sharedRegistry, sharedCrossings);
  const citizen = sim.registry.citizens.find((c) => c.homeDoorId !== null && isWorkDay(c.schedule, 0));
  assert.ok(citizen && citizen.homeDoorId !== null);

  const arriveMin = citizen.schedule.workEndMin + citizen.commuteDurationMin + 0.02;
  const observer = [{ x: citizen.homeDrive.x + 25, z: citizen.homeDrive.z }];
  let openedDoor = false;
  let walkedInside = false;

  for (let step = 0; step < 120; step++) {
    const events = stepCitizens(sim, world, arriveMin + step * 0.01, 400 + step * 0.2, 0.2, observer);
    if (events.some((e) => e.kind === 'door' && e.doorId === citizen.homeDoorId && e.open)) openedDoor = true;
    const active = sim.active.get(citizen.id);
    if (active && active.phase === 'at-home') {
      walkedInside = true;
      break;
    }
  }

  assert.equal(openedDoor, true);
  assert.equal(walkedInside, true);
});

test('worker steps out of workplace door for lunch, pauses on break, and walks back inside', () => {
  const world = buildWorld(MALIBU);
  const sim = createCitizenSimFromRegistry(sharedRegistry, sharedCrossings);
  const citizen = sim.registry.citizens.find((c) => c.schedule.hasLunchBreak && c.workDoorId !== null);
  assert.ok(citizen && citizen.workDoorId !== null);

  const startMin = citizen.schedule.lunchStartMin - 0.1;
  const observer = [{ x: citizen.workExitX + 12, z: citizen.workExitZ }];
  let sawLunchWalkOut = false;
  let sawAtLunch = false;
  let sawWalkBack = false;
  let openedWorkDoor = false;

  let tMin = startMin;
  for (let i = 0; i < 420; i++) {
    const events = stepCitizens(sim, world, tMin, 500 + i * 0.25, 0.25, observer, [], 60);
    if (events.some((e) => e.kind === 'door' && e.citizenId === citizen.id && e.doorId === citizen.workDoorId && e.open)) {
      openedWorkDoor = true;
    }
    const agent = sim.active.get(citizen.id);
    if (agent) {
      if (agent.phase === 'walking-to-lunch' && agent.walking && !agent.inVehicle) sawLunchWalkOut = true;
      if (agent.phase === 'at-lunch' && !agent.walking && !agent.indoor) sawAtLunch = true;
      if (agent.phase === 'walking-from-lunch' && agent.walking) sawWalkBack = true;
    }
    tMin += 0.25;
  }

  assert.equal(openedWorkDoor, true);
  assert.equal(sawLunchWalkOut, true);
  assert.equal(sawAtLunch, true);
  assert.equal(sawWalkBack, true);
});

test('trailing commuter matches moving lead car pace smoothly without slamming to a stop', () => {
  const world = sharedWorld;
  const sim = createCitizenSimFromRegistry(sharedRegistry, sharedCrossings);
  const a = sim.registry.citizens.find((c) => c.id >= 1 && isWorkDay(c.schedule, 0));
  const b = sim.registry.citizens.find((c) => a !== undefined && c.id > a.id && isWorkDay(c.schedule, 0));
  assert.ok(a && b);
  const route = sim.registry.routes[a.commuteRouteId];
  assert.ok(route && route.totalMetres > 80);
  const startMin = a.schedule.departMin + 1 + a.commuteDurationMin * 0.25;
  stepCitizens(sim, world, startMin, 10, 0.25, [{ x: a.homeRoadX, z: a.homeRoadZ }, { x: a.workRoadX, z: a.workRoadZ }]);
  const lead = [...sim.active.values()].find((ag) => ag.phase === 'driving-to-work' || ag.phase === 'driving-home');
  assert.ok(lead, 'expected at least one materialized driving lead commuter');
  const leadRoute = lead.routeId !== null ? sim.registry.routes[lead.routeId] : route;
  assert.ok(leadRoute && leadRoute.totalMetres > 80);
  const leadS = 50;
  const trailS = 39;
  const leadPose = sampleRoutePose(leadRoute, leadS, 1);
  const trailPose = sampleRoutePose(leadRoute, trailS, 1);
  lead.phase = 'driving-to-work';
  lead.inVehicle = true;
  lead.routeId = leadRoute.id;
  lead.routeDirection = 1;
  lead.routeS = leadS;
  lead.x = leadPose.x;
  lead.z = leadPose.z;
  lead.yaw = leadPose.yaw;
  lead.speed = 8;
  lead.vx = Math.sin(leadPose.yaw) * 8;
  lead.vz = Math.cos(leadPose.yaw) * 8;
  const trailProfile = lead.id === b.id ? a : b;
  const pLead = { x: leadRoute.xs[0] ?? 0, z: leadRoute.zs[0] ?? 0 };
  sim.active.set(trailProfile.id, {
    ...lead, id: trailProfile.id, profile: trailProfile, routeS: trailS,
    x: trailPose.x, z: trailPose.z, yaw: trailPose.yaw, speed: 12,
    vx: Math.sin(trailPose.yaw) * 12, vz: Math.cos(trailPose.yaw) * 12,
  });
  sim.activeVehicleIds.add(trailProfile.id);
  const trail = sim.active.get(trailProfile.id);
  assert.ok(trail);
  let minTrailSpeed = Number.POSITIVE_INFINITY;
  for (let i = 0; i < 40; i++) {
    stepCitizens(sim, world, startMin + i * 0.05, 11 + i * 0.05, 0.05, [{ x: lead.x, z: lead.z }, pLead], [], 60);
    lead.speed = 8;
    lead.vx = Math.sin(lead.yaw) * 8;
    lead.vz = Math.cos(lead.yaw) * 8;
    if (i > 10) minTrailSpeed = Math.min(minTrailSpeed, trail.speed);
  }
  assert.ok(minTrailSpeed > 3.5, `expected smooth speed match without full stop, minTrailSpeed=${minTrailSpeed.toFixed(2)}`);
});

function wreckNearHome() {
  const sim = createCitizenSimFromRegistry(sharedRegistry, sharedCrossings);
  const citizen = sim.registry.citizens.find((c) => c.id >= 3 && isWorkDay(c.schedule, 0));
  assert.ok(citizen);
  const minute = citizen.schedule.departMin + 1 + citizen.commuteDurationMin * 0.3;
  stepCitizens(sim, sharedWorld, minute, 10, 0.25, [{ x: citizen.homeRoadX, z: citizen.homeRoadZ }, { x: citizen.workRoadX, z: citizen.workRoadZ }]);
  const wreck = [...sim.active.values()].find((a) => a.inVehicle);
  assert.ok(wreck);
  assert.equal(damageCitizenVehicle(sim, wreck.id, 300, minute)?.destroyed, true);
  return { sim, wreck, minute };
}

test('a wreck stays while the player stands beside it and leaves once nobody can see it', () => {
  const { sim, wreck, minute } = wreckNearHome();
  for (let i = 0; i < 60; i++) {
    stepCitizens(sim, sharedWorld, minute + i * 0.02, 11 + i, 1, [{ x: wreck.x + 12, z: wreck.z }]);
    assert.equal(sim.active.has(wreck.id), true, `wreck vanished in front of the player after ${i} seconds`);
  }
  const memory = sim.memories.get(wreck.id);
  assert.ok(memory && memory.wreckX !== null);

  stepCitizens(sim, sharedWorld, minute + 2, 80, 1, [{ x: wreck.x + CITIZEN_TRAFFIC.wreckSightMetres + 40, z: wreck.z }]);
  assert.equal(sim.active.has(wreck.id), false);
  assert.ok(memory.carWreckedUntilMinute > minute, 'the owner has no car until it is repaired');
  assert.equal(memory.wreckX, null);
});

test('a driver behind a wreck goes around it while the player watches', () => {
  const { sim, wreck, minute } = wreckNearHome();
  const owner = sim.registry.citizens.find((c) => c.id !== wreck.id && c.id > 40 && (sim.registry.routes[c.commuteRouteId]?.totalMetres ?? 0) > 300);
  const route = owner && sim.registry.routes[owner.commuteRouteId];
  assert.ok(owner && route);
  const middle = route.totalMetres / 2;
  sim.active.clear();
  sim.activeVehicleIds.clear();
  sim.promoteAccumulator = -Infinity;
  const place = (metres: number, speed: number) => {
    const { x, z, yaw } = sampleRoutePose(route, metres, 1);
    return { x, z, yaw, vx: Math.sin(yaw) * speed, vz: Math.cos(yaw) * speed, speed, routeId: route.id, routeS: metres, routeDirection: 1 as const, phase: 'driving-to-work' as const };
  };
  Object.assign(wreck, place(middle, 0));
  const driver = { ...wreck, ...place(middle - 40, 10), id: owner.id, profile: owner, wrecked: false, integrity: CITIZEN_SIM.vehicleMaxHp, wreckAgeSeconds: 0 };
  for (const agent of [wreck, driver]) {
    sim.active.set(agent.id, agent);
    sim.activeVehicleIds.add(agent.id);
  }
  for (let i = 0; i < 30 * 15 && driver.routeS < middle + 15; i++) {
    stepCitizens(sim, sharedWorld, minute, i / 15, 1 / 15, [{ x: wreck.x + 20, z: wreck.z }]);
  }
  assert.ok(driver.routeS >= middle + 15, `driver is still ${(middle - driver.routeS).toFixed(1)} m behind the wreck`);
  assert.equal(sim.active.has(wreck.id), true);
});

test('day-off citizen parks in a real stall and actively walks their stroll loop instead of standing frozen', () => {
  const world = sharedWorld;
  const sim = createCitizenSimFromRegistry(sharedRegistry, sharedCrossings);
  const offCitizen = sim.registry.citizens.find((c) => !isWorkDay(c.schedule, 0) && c.schedule.hasWeekendTrip && c.weekendRouteId !== null);
  assert.ok(offCitizen, 'expected weekday day-off citizens with outing trips');

  const strollMin = offCitizen.schedule.weekendDepartMin + offCitizen.weekendDurationMin + 20;
  const virtualPose = evaluateCitizen(sharedRegistry, offCitizen.id, strollMin);
  assert.equal(virtualPose.phase, 'at-leisure');
  assert.equal(virtualPose.carLocation, 'leisure-park');

  stepCitizens(sim, world, strollMin, 50, 0.3, [{ x: virtualPose.x + 18, z: virtualPose.z }]);
  const active = sim.active.get(offCitizen.id);
  assert.ok(active && active.phase === 'at-leisure');
  const startX = active.x;
  const startZ = active.z;
  for (let i = 0; i < 40; i++) {
    stepCitizens(sim, world, strollMin + i * 0.01, 51 + i * 0.25, 0.25, [{ x: active.x + 18, z: active.z }]);
  }
  const moved = Math.hypot(active.x - startX, active.z - startZ);
  assert.ok(moved > 4.0, `expected day-off citizen to walk along stroll loop, only moved ${moved.toFixed(2)} m`);
});

test('uncapped promotion materializes true nearby downtown vehicle population past old 16-car limit', () => {
  const world = sharedWorld;
  const sim = createCitizenSimFromRegistry(sharedRegistry, sharedCrossings);
  stepCitizens(sim, world, 8 * 60 + 15, 100, 0.3, [
    { x: 0, z: 250 },
    { x: 220, z: 250 },
    { x: -220, z: 250 },
    { x: 0, z: -80 },
  ]);
  let vehicles = 0;
  for (const a of sim.active.values()) {
    if (a.inVehicle) vehicles++;
  }
  assert.ok(vehicles > 16, `expected uncapped vehicle promotion > 16, got vehicles=${vehicles} (active=${sim.active.size})`);
});

for (const [when, minute] of [['at lunch', 725], ['after work', 1050]] as const) test(`commuters on foot walk steadily past buildings ${when}`, () => {
  const world = sharedWorld, dt = 1 / 30, sim = createCitizenSimFromRegistry(sharedRegistry, sharedCrossings);
  const observers = sim.registry.citizens.filter((_, i) => i % 40 === 0).flatMap((c) => [{ x: c.workX, z: c.workZ }, { x: c.lunchX, z: c.lunchZ }]);
  const seen = new Map<number, { x: number; z: number; dx: number; dz: number; turns: number; indoor: boolean; doors: number; steps: number }>();
  for (let i = 0; i < 8 / dt; i++) {
    stepCitizens(sim, world, minute + i * dt, i * dt, dt, observers);
    for (const agent of sim.active.values()) {
      const last = seen.get(agent.id);
      if (!last || agent.inVehicle) {
        seen.set(agent.id, { x: agent.x, z: agent.z, dx: 0, dz: 0, turns: 0, indoor: agent.indoor, doors: 0, steps: 0 });
        continue;
      }
      const dx = agent.x - last.x, dz = agent.z - last.z, moved = Math.hypot(dx, dz);
      if (agent.indoor !== last.indoor) last.doors++;
      if (/walking/.test(agent.phase) && !agent.indoor && !last.indoor && moved > 0.004) {
        last.steps++;
        if (dx * last.dx + dz * last.dz < -0.3 * moved * Math.hypot(last.dx, last.dz)) last.turns++;
      }
      Object.assign(last, { x: agent.x, z: agent.z, dx, dz, indoor: agent.indoor });
    }
  }
  const walkers = [...seen.values()].filter(({ steps }) => steps > 60);
  assert.ok(walkers.length > 10, String(walkers.length));
  assert.equal(walkers.filter(({ turns }) => turns > 8).length, 0);
  assert.equal([...seen.values()].filter(({ doors }) => doors > 2).length, 0);
});

test('a stroller who has to go home sets off from where they are, without a jump', () => {
  const saturday = 5 * 24 * 60, dt = 1 / 20;
  const goesHome = (id: number): number => {
    for (let minute = saturday + 10 * 60; minute < saturday + 22 * 60; minute += 0.5) {
      if (evaluateCitizen(sharedRegistry, id, minute).phase === 'walking-from-leisure') return minute;
    }
    return 0;
  };
  const far = sharedRegistry.citizens.slice(0, sharedRegistry.residents).filter(({ id, schedule, leisureLoop }) => {
    if (!schedule.hasWeekendTrip || id % 9 !== 3) return false;
    const minute = goesHome(id), half = sampleStrollLoop(leisureLoop, 0.45), start = leisureLoop.waypoints[0];
    return minute > 0 && evaluateCitizen(sharedRegistry, id, minute - 1).phase === 'at-leisure' && start !== undefined && Math.hypot(half.x - start.x, half.z - start.z) > 20;
  }).slice(0, 3);
  assert.equal(far.length, 3);
  for (const { id, leisureLoop } of far) {
    const from = goesHome(id) - 1, at = evaluateCitizen(sharedRegistry, id, from), sim = createCitizenSimFromRegistry(sharedRegistry, sharedCrossings);
    let last: { readonly x: number; readonly z: number } | null = null, homeward = 0;
    for (let i = 0; i < 8 / dt; i++) {
      stepCitizens(sim, sharedWorld, from + i * dt, i * dt, dt, [{ x: at.x, z: at.z }]);
      const agent = sim.active.get(id);
      assert.ok(agent);
      if (i === 0) Object.assign(agent, sampleStrollLoop(leisureLoop, 0.45), { transitionProgress: 0.45 });
      if (agent.phase === 'walking-from-leisure') homeward++;
      const step = last ? Math.hypot(agent.x - last.x, agent.z - last.z) : 0;
      assert.ok(step < 0.3, `${id} jumped ${step.toFixed(1)} m, ${agent.phase}`);
      last = { x: agent.x, z: agent.z };
    }
    assert.ok(homeward > 5 / dt, `${id} did not walk home`);
  }
});
