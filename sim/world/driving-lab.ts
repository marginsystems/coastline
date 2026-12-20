import { createController, initialController, validController, type ControllerMemory } from './lab-controller.ts';
import { M } from '../dmath.ts';
import { clamp } from '../math.ts';
import { sampleRoutePose } from './citizens.ts';
import type { CitizenSim, MaterializedCitizen } from './citizen-state.ts';
import { projectedHit, TRAFFIC_PLAN, type RoadUser } from './road-users.ts';
import { VEHICLES } from './vehicle-contact.ts';

const LAB = {
  widths: [TRAFFIC_PLAN.passOffset, 3.65],
  profiles: 4,
  inputs: 4,
  rate: 0.32,
  exploration: 0.24,
  timeout: 22,
  departure: 2,
  mergeError: 0.9,
  mergeAngle: 0.9,
  minimumGap: 6,
  history: 8,
  nearMargin: 0.2,
  maxTrials: 1_000_000,
} as const;

export interface Choice {
  index: number;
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

export interface LabMemory {
  controller: ControllerMemory;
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
    if (!Array.isArray(m.weights) || m.weights.length !== LAB.inputs * LAB.profiles ||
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

export function createDrivingLab(saved?: LabMemory | null) {
  const trials = new Map<number, Trial>();
  const history: Lesson[] = [];
  const memory: LabMemory = saved ?? {
    controller: initialController(),
    weights: Array<number>(LAB.inputs * LAB.profiles).fill(0),
    attempts: Array<number>(LAB.profiles).fill(0), passed: 0, contacts: 0,
  };
  const controller = createController(memory.controller);
  let learning = true;
  let interrupted = 0;
  let revision = 0;
  const finish = (id: number, outcome: Lesson['outcome']): void => {
    const trial = trials.get(id);
    if (!trial) return;
    trials.delete(id);
    const { index, side, features } = trial.choice;
    const before = predict(memory, index, features);
    const reward = outcome === 'Passed' ? clamp(1 - trial.elapsed / 60 - (trial.close ? 0.25 : 0), 0.55, 1) : 0;
    for (const [j, value] of features.entries()) {
      const at = index * LAB.inputs + j;
      memory.weights[at] = clamp((memory.weights[at] ?? 0) + LAB.rate * (reward - before) * value, -8, 8);
    }
    memory.attempts[index] = (memory.attempts[index] ?? 0) + 1;
    if (outcome === 'Passed') memory.passed++;
    if (outcome === 'Contact') memory.contacts++;
    history.unshift({ id, side, seconds: trial.elapsed, outcome, change: predict(memory, index, features) - before });
    history.length = Math.min(history.length, LAB.history);
    revision++;
  };
  return {
    controller, memory, history, trials: trials as ReadonlyMap<number, Trial>,
    get learning() { return learning; },
    get revision() { return revision; },
    get interrupted() { return interrupted; },
    get updates() { return memory.attempts.reduce((sum, n) => sum + n, 0); },
    freeze(frozen: boolean) {
      learning = !frozen;
      interrupted += trials.size;
      trials.clear();
    },
    reset() {
      controller.reset();
      memory.weights.fill(0);
      memory.attempts.fill(0);
      memory.passed = memory.contacts = interrupted = history.length = 0;
      trials.clear();
      revision++;
    },
    rank(lateral: number, distance: number, alignment: number): Choice[] {
      const features = [1, clamp(lateral / 2, -1, 1), clamp((distance - TRAFFIC_PLAN.setup) / 10, -1, 1), Math.abs(alignment)];
      const choices: Choice[] = [];
      for (const width of LAB.widths) {
        for (const direction of lateral >= 0 ? [-1, 1] : [1, -1]) {
          const index = (width === LAB.widths[0] ? 0 : 2) + Number(direction > 0);
          const prediction = predict(memory, index, features);
          const bonus = learning ? LAB.exploration / Math.sqrt(1 + (memory.attempts[index] ?? 0)) : 0;
          choices.push({ index, side: direction * width, features, prediction, score: prediction + bonus });
        }
      }
      return choices.sort((a, b) => b.score - a.score);
    },
    begin(driver: MaterializedCitizen, choice: Choice, player: RoadUser, tx: number, tz: number) {
      if (!learning || trials.has(driver.id)) return;
      trials.set(driver.id, { driver, choice, x: player.x, z: player.z, tx, tz, elapsed: 0, close: false });
    },
    impact(id: number) { finish(id, 'Contact'); },
    observe(sim: CitizenSim, player: RoadUser | undefined, dt: number) {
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
