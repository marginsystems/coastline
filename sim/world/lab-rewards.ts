import { clamp } from '../math.ts';
import type { PolicyDriveDecision } from './citizen-driver-policy.ts';
import type { CitizenVehicleObservation } from './citizen-sensors.ts';
import type { CitizenSim, MaterializedCitizen } from './citizen-state.ts';
import { sampleRoutePose, type RoutePolyline } from './citizens.ts';

const RL = {
  seed: 77331,
  interval: 0.55,
  inputs: 10,
  outputs: 3,
  pathInputs: 4,
  directions: 2,
  gamma: 0.83,
  decay: 0.66,
  criticRate: 0.045,
  actorRate: 0.014,
  successfulPathImitationRate: 1,
  failedPathRate: 0.65,
  noise: 0.38,
  limit: 2,
  averageRate: 0.025,
  stopped: 0.1,
  progressScale: 4,
  deviationCost: 0.22,
  roughCost: 0.04,
  stallCost: 0.45,
  impact: -2,
  lateralScale: 4,
  steer: 0.024,
  throttle: 0.065,
  brake: 0.16,
} as const;

export function initialRewards() {
  return {
    seed: Number(RL.seed), steps: 0, mean: 0, impacts: 0,
    actor: Array<number>(RL.inputs * RL.outputs).fill(0),
    critic: Array<number>(RL.inputs).fill(0),
    path: Array<number>(RL.pathInputs * RL.outputs * RL.directions).fill(0),
  };
}

export type RewardMemory = ReturnType<typeof initialRewards>;

export function validRewards(m: RewardMemory): boolean {
  const valid = (a: number[], size: number) => Array.isArray(a) && a.length === size &&
    a.every(v => Number.isFinite(v) && Math.abs(v) <= RL.limit);
  return !!m && Number.isSafeInteger(m.steps) && m.steps >= 0 && Number.isSafeInteger(m.impacts) &&
    m.impacts >= 0 && m.impacts <= m.steps && Number.isFinite(m.mean) && Math.abs(m.mean) <= RL.limit &&
    Number.isSafeInteger(m.seed) && m.seed >= 0 && m.seed <= 0xffffffff &&
    valid(m.actor, RL.inputs * RL.outputs) && valid(m.critic, RL.inputs) &&
    valid(m.path, RL.pathInputs * RL.outputs * RL.directions);
}

function dot(w: number[], x: number[], offset = 0) {
  return x.reduce((sum, value, j) => sum + (w[offset + j] ?? 0) * value, 0);
}

function update(w: number[], index: number, change: number) {
  w[index] = clamp((w[index] ?? 0) + change, -RL.limit, RL.limit);
}

interface Transition {
  driver: MaterializedCitizen;
  features: number[];
  trace: number[];
  action: number[];
  elapsed: number;
  progress: number;
  pace: number;
  reverse: boolean;
  seen: boolean;
}

export function createRewards(m: RewardMemory) {
  const pending = new Map<number, Transition>();
  function noise() {
    m.seed = (Math.imul(m.seed, 1664525) + 1013904223) >>> 0;
    return m.seed / 2147483648 - 1;
  }
  function reinforce(t: Transition, reward: number, future: number) {
    const advantage = clamp(reward + RL.gamma * future - dot(m.critic, t.features), -RL.limit, RL.limit);
    t.features.forEach((v, j) => update(m.critic, j, RL.criticRate * advantage * v));
    t.trace.forEach((v, j) => update(m.actor, j, RL.actorRate * advantage * v));
    m.steps++;
    m.mean += (reward - m.mean) * Math.max(1 / m.steps, RL.averageRate);
  }
  function impact(id: number) {
    const t = pending.get(id);
    if (!t) return;
    pending.delete(id);
    reinforce(t, RL.impact, 0);
    m.impacts++;
  }
  function act(a: MaterializedCitizen, route: RoutePolyline, obs: CitizenVehicleObservation, plan: PolicyDriveDecision,
    curvature: number, dt: number, learning: boolean) {
    const old = pending.get(a.id);
    const t = old?.driver === a ? old : undefined;
    if (t && learning && t.elapsed < RL.interval && a.shoveTimer <= 0 && plan.paceLimit > RL.stopped && !plan.emergencyStop && !obs.redLightStop && t.reverse === (plan.cmd.gear < 0)) {
      t.elapsed += dt;
      t.seen = true;
      return t.action;
    }
    const lane = sampleRoutePose(route, a.routeS, a.routeDirection);
    const offset = (a.z - lane.z) * lane.tx - (a.x - lane.x) * lane.tz;
    const error = Math.abs(offset - a.bypassOffset);
    const x = [1, curvature, ...[0, 1, 2, 3, 13, 15].map(j => obs.features[j] ?? 0),
      clamp(plan.wantBypass / RL.lateralScale, -1, 1), Number(plan.blocked)];
    const active = !plan.emergencyStop && !obs.redLightStop && plan.paceLimit > RL.stopped && a.shoveTimer <= 0;
    if (t && learning && a.shoveTimer > 0) impact(a.id);
    else if (t && learning) {
      const travel = (a.routeS - t.progress) * a.routeDirection * (t.reverse ? -1 : 1);
      const progress = clamp(travel / (Math.max(RL.progressScale, t.pace) * t.elapsed), -1, 1);
      const stalled = active && a.speed < RL.stopped && !plan.blocked;
      const reward = progress - RL.deviationCost * error - RL.roughCost * Math.abs(a.latAccel) - (stalled ? RL.stallCost : 0);
      reinforce(t, clamp(reward, -1, 1), active ? dot(m.critic, x) : 0);
      pending.delete(a.id);
    }
    if (!active) return [0, 0, 0];
    const trace: number[] = [];
    const action = [RL.steer, RL.throttle, RL.brake].map((scale, k) => {
      const jitter = learning ? noise() : 0;
      const start = k * RL.inputs;
      x.forEach((v, j) => trace.push(RL.decay * (t?.trace[start + j] ?? 0) + jitter * v));
      return scale * clamp(dot(m.actor, x, start) + RL.noise * jitter, -1, 1);
    });
    if (learning) pending.set(a.id, { driver: a, features: x, action, trace, elapsed: dt, progress: a.routeS,
      reverse: plan.cmd.gear < 0, pace: plan.paceLimit, seen: true });
    return action;
  }
  return {
    act, impact,
    clear() { pending.clear(); },
    observe(sim: CitizenSim) {
      for (const [id, t] of pending) {
        if (sim.active.get(id) !== t.driver || sim.reservedIds.has(id)) pending.delete(id);
        else if (t.driver.shoveTimer > 0 || t.driver.wrecked) impact(id);
        else if (!t.seen) pending.delete(id);
        else t.seen = false;
      }
    },
    propose(index: number, features: number[], explore: boolean) {
      const perturbation = Array.from({ length: RL.outputs }, () => explore ? noise() : 0);
      const action = perturbation.map((v, k) =>
        clamp(dot(m.path, features, (index * RL.outputs + k) * RL.pathInputs) + v, -1, 1));
      return { action, perturbation };
    },
    complete(index: number, features: number[], action: number[], credit: number) {
      const norm = dot(features, features);
      action.forEach((target, k) => {
        const start = (index * RL.outputs + k) * RL.pathInputs;
        const delta = clamp(target - dot(m.path, features, start), -1, 1);
        features.forEach((f, j) => update(m.path, start + j, (credit > 0 ? RL.successfulPathImitationRate : RL.failedPathRate * credit) * delta * f / norm));
      });
    },
  };
}
