import { evaluateCitizenDriverPolicy } from '../sim/world/citizen-driver-policy.ts';
import { observeCitizenVehicle } from '../sim/world/citizen-sensors.ts';
import { stepBypassOffset } from '../sim/world/citizen-traffic.ts';
import { computeRouteCornerSpeed } from '../sim/world/citizen-drive.ts';
import { DIRECT, directBlocked, directDrive } from '../sim/world/direct-driver.ts';
import { stepCitizenVehicleDrive } from '../sim/world/citizen-drive.ts';
import { CITIZEN_SIM, createCitizenSim } from '../sim/world/citizen-sim.ts';
import { MALIBU } from '../sim/world/malibu.ts';
import { sampleRoutePose } from '../sim/world/citizens.ts';
import { buildWorld } from '../sim/world/world.ts';
import { paved, vehicleUser, projectedHit } from '../sim/world/road-users.ts';
import { VEHICLES } from '../sim/world/vehicle-contact.ts';
import { writeFileSync } from 'node:fs';

const T = { seed: 42, population: 32, elite: 7, generations: 128, dt: 0.1, length: 75, fineStep: 0.05, batch: 12,
  originBuffer: 5, margin: 20, angleSpread: 0.24, initialSpeed: 9, gap: 20, spread: 12, closeGap: 12, closeSpread: 5,
  energy: 80, stress: 30, aggression: 40, leadSpeed: 4, followGap: 9, cruise: 13, brakeThreshold: 0.05, redDuration: 3.5,
  trainSeconds: 13, evaluationSeconds: 26, trials: 400, closeStart: 320, validation: 64, closeValidation: 96,
  safetyValidation: 192, warmup: 12, fineGenerations: 48, safetySeed: 957, safetyBatch: 24, checkpointInterval: 4,
  initialSpread: 0.45, fineSpread: 0.035, safetySpread: 0.05, minSpread: 0.012, maxSpread: 0.55, inertia: 0.65, update: 0.35,
} as const;
const REWARD = {
  elapsed: 0.6, side: 0.42, acceleration: 0.05, speeding: 0.45, stopBuffer: 6, redCost: 3,
  clearance: 0.26, closeCost: 24, severe: 180, contact: 50, departure: 32, violation: 45, finish: 18,
  laneLimit: 4.6, roadCheck: 2, samplePeriod: 3, width: 0.7, stopLine: 10,
} as const;
const world = buildWorld(MALIBU);
const routes = createCitizenSim(world).registry.routes.filter(r => r.totalMetres > T.length + T.margin);
let seed: number = T.seed;
const random = () => (seed = Math.imul(1664525, seed) + 1013904223 >>> 0) / 4294967296;
function scenario(i: number, test: boolean, close = false) {
  const route = routes[5 * Math.floor(random() * Math.floor(routes.length / 5)) + (test ? 0 : 1 + i % 4)];
  if (!route) throw Error('Missing Malibu route');
  const dir: 1 | -1 = random() < 0.5 ? 1 : -1;
  const s = T.originBuffer + random() * (route.totalMetres - T.length - 2 * T.originBuffer) + (dir < 0 ? T.length : 0);
  const offset = random() - 0.5, angle = (random() - 0.5) * T.angleSpread;
  return { route, s, dir, offset, angle, speed: close ? 0 : random() * T.initialSpeed, mode: close ? 4 : i % 4,
    gap: close ? T.closeGap + T.closeSpread * random() : T.gap + random() * T.spread, wait: close ? random() * DIRECT.patience : 0 };
}

function episode(w: number[], e: ReturnType<typeof scenario>, legacy = false, dt: number = T.dt, seconds: number = T.trainSeconds, safety = false) {
  const { route, s, dir, mode, gap } = e;
  const p = sampleRoutePose(route, s, dir);
  const yaw = p.yaw + e.angle;
  const a = { id: 1, inVehicle: true, wrecked: false, energy: T.energy, stress: T.stress, aggression: T.aggression, blockedSeconds: e.wait, x: p.x + p.tz * e.offset, z: p.z - p.tx * e.offset, yaw, speed: e.speed,
    vx: Math.sin(yaw) * e.speed, vz: Math.cos(yaw) * e.speed, steer: 0, yawRate: 0, longAccel: 0, latAccel: 0,
    shoveTimer: 0, braking: false, routeS: s, routeDirection: dir, bypassOffset: 0 };
  const b = sampleRoutePose(route, s + dir * gap, dir);
  const users = mode === 4 ? [vehicleUser({ ...b, speed: 0 }, VEHICLES.ambulance, true)] : mode === 1 || mode === 3 ? [vehicleUser({ ...b, speed: 0 }, VEHICLES.coupe)] : [];
  let reward = 0, progress = 0, result = 'timeout', braked = false;
  for (let tick = 0; tick * dt < seconds; tick++) {
    if (mode === 3) {
      const lead = sampleRoutePose(route, s + dir * (gap + tick * dt * T.leadSpeed), dir);
      users[0] = { ...vehicleUser({ ...lead, speed: T.leadSpeed }), vx: lead.tx * T.leadSpeed, vz: lead.tz * T.leadSpeed };
    }
    const red = mode === 2 && tick * dt < T.redDuration;
    let cmd, emergency = false, blocked = false;
    if (legacy) {
      const observation = observeCitizenVehicle(a, route, users, new Map([[a.id, a]]), undefined, undefined, [], tick * dt);
      const corner = computeRouteCornerSpeed(route, a.routeS, dir, T.cruise);
      const plan = evaluateCitizenDriverPolicy(a, route, { ...observation, redLightStop: red }, T.cruise, corner, T.followGap,
        CITIZEN_SIM.vehicleBrake, undefined, { users, world });
      cmd = plan.cmd;
      emergency = plan.emergencyStop;
      blocked = plan.blocked;
      a.bypassOffset = stepBypassOffset(a.bypassOffset, plan.wantBypass, dt);
    } else {
      blocked = directBlocked(a, users);
      cmd = directDrive(w, a, route, users, red);
    }
    if (cmd.brake > T.brakeThreshold) braked = true;
    stepCitizenVehicleDrive(a, route, T.cruise, CITIZEN_SIM.vehicleAccel, CITIZEN_SIM.vehicleBrake, dt, undefined, emergency, cmd);
    a.blockedSeconds = Math.max(0, a.blockedSeconds + (a.speed < DIRECT.slow && blocked ? 1 : -DIRECT.recovery) * dt);
    const q = sampleRoutePose(route, a.routeS, dir);
    const side = Math.abs((a.x - q.x) * q.tz - (a.z - q.z) * q.tx);
    const next = (a.routeS - s) * dir;
    reward += next - progress - dt * (REWARD.elapsed + REWARD.side * side + REWARD.acceleration * Math.abs(a.latAccel) + REWARD.speeding * Math.max(0, a.speed - T.cruise) + cmd.throttle * cmd.brake);
    if (safety) {
      if (red) reward -= dt * (a.speed + Math.max(0, next - REWARD.stopBuffer) * REWARD.redCost);
      if (users.some(u => projectedHit(a.x, a.z, a.yaw, VEHICLES.sedan, u, 0, REWARD.clearance))) reward -= REWARD.closeCost * dt;
    }
    progress = next;
    if (users.some(u => projectedHit(a.x, a.z, a.yaw, VEHICLES.sedan, u, 0))) { result = 'contact'; reward -= safety ? REWARD.severe : REWARD.contact; break; }
    if (side > REWARD.laneLimit || (side > REWARD.roadCheck && tick % REWARD.samplePeriod === 0 && !paved(world, a.x, a.z, REWARD.width)) || Math.cos(a.yaw - q.yaw) < 0) { result = 'departure'; reward -= safety ? REWARD.severe : REWARD.departure; break; }
    if (red && progress > REWARD.stopLine) { result = 'signal'; reward -= safety ? REWARD.severe : REWARD.violation; break; }
    if (progress >= T.length) { reward += REWARD.finish; result = 'finish'; break; }
  }
  return { reward, result, braked };
}
function fit(resume?: number[], safety = false) {
  let mean = resume ?? Array<number>(DIRECT.inputs * DIRECT.outputs).fill(0);
  let std: number[] = mean.map((_, i) => safety ? T.safetySpread : resume && i < DIRECT.inputs * DIRECT.outputs ? T.fineSpread : T.initialSpread);
  const cases = (n: number, warmup: boolean) => Array.from({ length: n }, (_, i) =>
    scenario(warmup ? 4 * i : i, false, !!resume && i >= n * 2 / 3));
  const validation = cases(safety ? T.safetyValidation : resume ? T.closeValidation : T.validation, false);
  const timeStep = resume ? T.fineStep : T.dt;
  let checkpoint = mean;
  let best = -Infinity;
  for (let gen = 0; gen < (resume ? T.fineGenerations : T.generations); gen++) {
    const batch = cases(safety ? T.safetyBatch : T.batch, !resume && gen < T.warmup);
    const fitness = (w: number[], cases: typeof batch) => cases.reduce((sum, e) => sum + episode(w, e, false, timeStep, T.trainSeconds, safety).reward, 0) / cases.length;
    const pop = Array.from({ length: T.population }, (_, k) => {
      const w = mean.map((v, i) => k === 0 ? v : v + (std[i] ?? 0) * Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(random() * 2 * Math.PI));
      return { w, score: fitness(w, batch) };
    }).sort((a, b) => b.score - a.score).slice(0, T.elite);
    mean = mean.map((_, i) => pop.reduce((s, a) => s + (a.w[i] ?? 0), 0) / T.elite);
    std = std.map((v, i) => Math.max(T.minSpread, Math.min(T.maxSpread, v * T.inertia + T.update * Math.sqrt(pop.reduce((s, a) => s + ((a.w[i] ?? 0) - (mean[i] ?? 0)) ** 2, 0) / T.elite))));
    if ((gen + 1) % T.checkpointInterval === 0) {
      const score = fitness(mean, validation);
      console.log(gen + 1, score.toFixed(2), [0,1,2,3,4].map(m => validation.filter(e => e.mode === m && episode(mean, e, false, timeStep).result === 'finish').length));
      if (score > best) {
        best = score;
        checkpoint = mean.map(x => +x.toFixed(7));
      }
    }
  }

  return checkpoint;
}

if (process.argv.includes('--evaluate')) {
  const { DIRECT_WEIGHTS } = await import('../sim/world/direct-weights.ts');
  const cases = Array.from({ length: T.trials }, (_, i) => scenario(i, true, i >= T.closeStart));
  for (const policy of ['zero', 'direct', 'legacy']) {
    const weights = DIRECT_WEIGHTS.map(v => policy === 'zero' ? 0 : Number(v));
    for (const mode of [0, 1, 2, 3, 4]) {
      const scores = cases.filter(e => e.mode === mode).map(e => episode(weights, e, policy === 'legacy', T.fineStep, T.evaluationSeconds));
      console.log(policy, mode, Object.fromEntries(['finish','contact','departure','signal','timeout'].map(k =>
        [k, scores.filter(e => e.result === k).length])), 'braked', scores.filter(e => e.braked).length);
    }
  }
} else {
  const base = fit();
  seed = T.seed;
  if (base.length !== DIRECT.inputs * DIRECT.outputs) throw Error('Expected the initial control checkpoint');
  const tuned = fit([...base, 0, 0, 0]);
  seed = T.safetySeed;
  const final = fit(tuned, true);
  writeFileSync('sim/world/direct-weights.ts', 'export const DIRECT_WEIGHTS = ' + JSON.stringify(final) + ' as const;\n');
}
