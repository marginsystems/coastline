import { createRewards, initialRewards, validRewards, type RewardMemory } from './lab-rewards.ts';
import { createController, initialController, validController, type ControllerMemory } from './lab-controller.ts';
import { M } from '../dmath.ts';
import { clamp } from '../math.ts';
import { sampleRoutePose } from './citizens.ts';
import type { CitizenSim, MaterializedCitizen } from './citizen-state.ts';
import { projectedHit, TRAFFIC_PLAN, type RoadUser } from './road-users.ts';
import { VEHICLES } from './vehicle-contact.ts';

const LAB = {
  profiles: 2,
  legacyProfiles: 4,
  proposals: 3,
  width: 3.4,
  spread: 0.8,
  bend: 0.55,
  pace: 0.84,
  paceSpread: 0.16,
  inputs: 4,
  rate: 0.32,
  exploration: 0.24,
  timeout: 22,
  departure: 2,
  mergeError: 0.9,
  mergeAngle: 0.9,
  minimumGap: 6,
  recall: 8,
  exploitInterval: 3,
  similarity: 0.5,
  history: 8,
  nearMargin: 0.2,
  maxTrials: 1_000_000,
} as const;

export interface Choice {
  index: number;
  entry: number;
  pace: number;
  perturbation: number[];
  side: number;
  features: number[];
  prediction: number;
  score: number;
}

interface Trial {
  choice: Choice;
  driver: MaterializedCitizen;
  x: number;
  z: number;
  tx: number;
  tz: number;
  elapsed: number;
  close: boolean;
}

export interface Lesson {
  id: number;
  side: number;
  seconds: number;
  outcome: 'Passed' | 'Contact' | 'Stalled';
  change: number;
}

interface Experience {
  side: number;
  entry: number;
  pace: number;
  features: number[];
  reward: number;
}

function validExperience(e: Experience): boolean {
  return !!e && Array.isArray(e.features) && e.features.length === LAB.inputs &&
    e.features.every(v => Number.isFinite(v) && Math.abs(v) <= 1) &&
    Number.isFinite(e.side) && Math.abs(e.side) <= LAB.width + LAB.spread && Math.abs(e.side) >= LAB.width - LAB.spread &&
    Number.isFinite(e.entry) && Math.abs(e.entry - e.side) <= LAB.bend + 1e-6 &&
    Number.isFinite(e.pace) && e.pace > 0 && e.pace <= TRAFFIC_PLAN.passSpeed &&
    Number.isFinite(e.reward) && e.reward > 0 && e.reward <= 1;
}

export interface LabMemory {
  successes: Experience[];
  controller: ControllerMemory;
  rewards: RewardMemory;
  weights: number[];
  attempts: number[];
  passed: number;
  contacts: number;
}

export function readLabMemory(raw: string | null): LabMemory | null {
  if (!raw) return null;
  try {
    const m = JSON.parse(raw) as LabMemory;
    const valid = (n: number) => Number.isSafeInteger(n) && n >= 0 && n <= LAB.maxTrials;
    if (m.rewards === undefined && Array.isArray(m.weights) && m.weights.length === LAB.inputs * LAB.legacyProfiles &&
        m.weights.every(w => Number.isFinite(w) && Math.abs(w) <= 8) && Array.isArray(m.attempts) &&
        m.attempts.length === LAB.legacyProfiles && m.attempts.every(valid)) {
      m.rewards = initialRewards();
      m.successes = [];
      m.weights = m.weights.slice(0, LAB.inputs * LAB.profiles).map((w, j) => (w + (m.weights[j + LAB.inputs * LAB.profiles] ?? 0)) / 2);
      m.attempts = m.attempts.slice(0, LAB.profiles).map((n, j) => n + (m.attempts[j + LAB.profiles] ?? 0));
    }
    if (!Array.isArray(m.successes) || m.successes.length > LAB.recall || !m.successes.every(validExperience)) return null;
    if (!validRewards(m.rewards) || !Array.isArray(m.weights) || m.weights.length !== LAB.inputs * LAB.profiles ||
        !m.weights.every(w => Number.isFinite(w) && Math.abs(w) <= 8) ||
        !Array.isArray(m.attempts) || m.attempts.length !== LAB.profiles || !m.attempts.every(valid) ||
        !valid(m.passed) || !valid(m.contacts) || m.passed + m.contacts > m.attempts.reduce((sum, n) => sum + n, 0)) return null;
    if (m.controller === undefined) m.controller = initialController();
    return validController(m.controller) ? m : null;
  } catch { return null; }
}

function predict(memory: LabMemory, index: number, inputs: number[]): number {
  let sum = 0;
  for (const [j, value] of inputs.entries()) sum += (memory.weights[index * LAB.inputs + j] ?? 0) * value;
  return 1 / (1 + M.exp(-sum));
}

export function createDrivingLab(saved?: LabMemory | null, direct = false) {
  const trials = new Map<number, Trial>();
  const history: Lesson[] = [];
  const memory: LabMemory = saved ?? {
    successes: [], controller: initialController(), rewards: initialRewards(),
    weights: Array<number>(LAB.inputs * LAB.profiles).fill(0),
    attempts: Array<number>(LAB.profiles).fill(0), passed: 0, contacts: 0,
  };
  const rewards = createRewards(memory.rewards);
  const controller = createController(memory.controller, rewards);
  let learning = !direct;
  let interrupted = 0;
  let revision = 0;
  const finish = (id: number, outcome: Lesson['outcome']): void => {
    const trial = trials.get(id);
    if (!trial) return;
    trials.delete(id);
    const { index, side, features } = trial.choice;
    const before = predict(memory, index, features);
    const reward = outcome === 'Passed' ? clamp(1 - trial.elapsed / 60 - (trial.close ? 0.25 : 0), 0.55, 1) : 0;
    const action = [(Math.abs(side) - LAB.width) / LAB.spread, (trial.choice.entry - side) / LAB.bend,
      (trial.choice.pace / TRAFFIC_PLAN.passSpeed - LAB.pace) / LAB.paceSpread];
    rewards.complete(index, features, action, reward || -trial.choice.prediction);
    for (const [j, value] of features.entries()) {
      const at = index * LAB.inputs + j;
      memory.weights[at] = clamp((memory.weights[at] ?? 0) + LAB.rate * (reward - before) * value, -8, 8);
    }
    memory.attempts[index] = (memory.attempts[index] ?? 0) + 1;
    if (!trial.choice.perturbation.length) {
      memory.successes = memory.successes.filter(e => e.side !== side || e.entry !== trial.choice.entry || e.pace !== trial.choice.pace);
    }
    if (outcome === 'Passed') {
      memory.passed++;
      const { entry, pace } = trial.choice;
      memory.successes.unshift({ side, entry, pace, features, reward });
      memory.successes.length = Math.min(memory.successes.length, LAB.recall);
    }
    if (outcome === 'Contact') memory.contacts++;
    history.unshift({ id, side, seconds: trial.elapsed, outcome, change: predict(memory, index, features) - before });
    history.length = Math.min(history.length, LAB.history);
    revision++;
  };
  return {
    direct, commands: new Map<number, import('./ackermann-body.ts').DriveCommand>(),
    controller, memory, history, trials: trials as ReadonlyMap<number, Trial>,
    get learning() { return learning; },
    get revision() { return revision; },
    get interrupted() { return interrupted; },
    get updates() { return memory.attempts.reduce((sum, n) => sum + n, 0); },
    freeze(frozen: boolean) {
      rewards.clear();
      learning = !direct && !frozen;
      interrupted += trials.size;
      trials.clear();
    },
    reset() {
      rewards.clear();
      Object.assign(memory.rewards, initialRewards());
      controller.reset();
      memory.successes.length = 0;
      memory.weights.fill(0);
      memory.attempts.fill(0);
      memory.passed = memory.contacts = interrupted = history.length = 0;
      trials.clear();
      revision++;
    },
    rank(lateral: number, distance: number, alignment: number): Choice[] {
      const features = [1, clamp(lateral / 2, -1, 1), clamp((distance - TRAFFIC_PLAN.setup) / 10, -1, 1), Math.abs(alignment)];
      const choices: Choice[] = [];
      for (let sample = 0; sample < (learning ? LAB.proposals : 1); sample++) {
        for (const direction of lateral >= 0 ? [-1, 1] : [1, -1]) {
          const index = Number(direction > 0);
          const prediction = predict(memory, index, features);
          const bonus = learning ? LAB.exploration / Math.sqrt(1 + (memory.attempts[index] ?? 0)) : 0;
          const { action, perturbation } = rewards.propose(index, features, learning);
          const side = direction * (LAB.width + LAB.spread * (action[0] ?? 0));
          const entry = side + LAB.bend * (action[1] ?? 0);
          const pace = TRAFFIC_PLAN.passSpeed * (LAB.pace + LAB.paceSpread * (action[2] ?? 0));
          choices.push({ index, side, entry, pace, perturbation, features, prediction, score: prediction + bonus });
        }
      }
      for (const e of memory.successes) {
        const difference = features.reduce((sum, v, j) => sum + Math.abs(v - (e.features[j] ?? 0)), 0);
        if (difference > LAB.similarity) continue;
        const index = Number(e.side > 0);
        const prediction = predict(memory, index, features);
        const exploit = !learning || memory.attempts.reduce((total, n) => total + n, 0) % LAB.exploitInterval === 2;
        const score = e.reward - difference + (exploit ? 1 : -1);
        choices.push({ index, side: e.side, entry: e.entry, pace: e.pace, features, perturbation: [], prediction, score });
      }
      return choices.sort((a, b) => b.score - a.score);
    },
    begin(driver: MaterializedCitizen, choice: Choice, player: RoadUser, tx: number, tz: number) {
      if (!learning || trials.has(driver.id)) return;
      trials.set(driver.id, { driver, choice, x: player.x, z: player.z, tx, tz, elapsed: 0, close: false });
    },
    impact(id: number) { rewards.impact(id); finish(id, 'Contact'); },
    observe(sim: CitizenSim, player: RoadUser | undefined, dt: number) {
      rewards.observe(sim);
      for (const [id, trial] of trials) {
        const a = trial.driver;
        const route = a.routeId === null ? undefined : sim.registry.routes[a.routeId];
        if (!player || player.pedestrian || !route || sim.active.get(id) !== a || !a.inVehicle || sim.reservedIds.has(id) ||
            M.hypot(player.x - trial.x, player.z - trial.z) > LAB.departure) {
          trials.delete(id);
          interrupted++;
          continue;
        }
        trial.elapsed += dt;
        const hit = (padding: number) => projectedHit(a.x, a.z, a.yaw, VEHICLES.sedan, player, 0, padding);
        if (hit(0)) {
          rewards.impact(id);
          finish(id, 'Contact');
          continue;
        }
        if (a.wrecked || a.shoveTimer > 0) {
          trials.delete(id);
          interrupted++;
          continue;
        }
        trial.close ||= !!hit(LAB.nearMargin);
        const along = (a.x - trial.x) * trial.tx + (a.z - trial.z) * trial.tz;
        const lane = sampleRoutePose(route, a.routeS, a.routeDirection);
        if (along >= LAB.minimumGap && M.hypot(a.x - lane.x, a.z - lane.z) < LAB.mergeError &&
            M.cos(a.yaw - lane.yaw) > LAB.mergeAngle) finish(id, 'Passed');
        else if (trial.elapsed >= LAB.timeout) finish(id, 'Stalled');
      }
    },
  };
}

export type DrivingLab = ReturnType<typeof createDrivingLab>;
