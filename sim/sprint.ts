import { M } from './dmath.ts';
import type { World } from './world.ts';

export const SPRINT_RULES = {
  gateRadius: 13.5,
  gateVerticalTolerance: 6.0,
  onFootGraceSeconds: 12.0,
  preferWithinMetres: 280,
  checkpointReward: 50,
  finishReward: 450,
  parBonusReward: 250,
  personalBestReward: 150,
  storageKey: 'coastline:sprint:v1',
  maxReasonableBestSeconds: 600,
  minReasonableBestSeconds: 15,
} as const;

export interface SprintGate {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
  readonly name: string;
}

export interface SprintCourseDef {
  readonly id: string;
  readonly name: string;
  readonly parSeconds: number;
  readonly gates: readonly { readonly x: number; readonly z: number; readonly yaw: number; readonly name: string }[];
}

export const SPRINT_COURSES: readonly [SprintCourseDef, ...SprintCourseDef[]] = [
  {
    id: 'downtown-circuit',
    name: 'Malibu Downtown Circuit',
    parSeconds: 65,
    gates: [
      { x: 0, z: 120, yaw: M.PI, name: 'Main & Colony' },
      { x: 0, z: -80, yaw: M.PI * 0.5, name: 'Sunset Corner' },
      { x: 200, z: -80, yaw: M.PI * 0.5, name: 'Civic Straight' },
      { x: 400, z: 120, yaw: 0, name: 'Rambla Drop' },
      { x: 400, z: 320, yaw: 0, name: 'Surfrider Sweep' },
      { x: 200, z: 520, yaw: -M.PI * 0.5, name: 'PCH Oceanfront' },
      { x: -200, z: 520, yaw: M.PI, name: 'Webb Hairpin' },
      { x: -200, z: 320, yaw: M.PI * 0.5, name: 'Surfrider Cut' },
      { x: 0, z: 220, yaw: M.PI, name: 'Main Street Finish' },
    ],
  },
  {
    id: 'coast-harbor-run',
    name: 'Pacific Coast & Harbor Run',
    parSeconds: 72,
    gates: [
      { x: 0, z: 320, yaw: 0, name: 'Surfrider Gate' },
      { x: 200, z: 520, yaw: M.PI * 0.5, name: 'PCH East' },
      { x: 400, z: 520, yaw: M.PI * 0.5, name: 'Rambla Coast' },
      { x: 700, z: 540, yaw: 0, name: 'Malibu Pier Entry' },
      { x: 700, z: 690, yaw: 0, name: 'Pier Apex' },
      { x: 650, z: 120, yaw: -M.PI * 0.5, name: 'Harbor Sprint' },
      { x: 400, z: 120, yaw: -M.PI * 0.5, name: 'Colony West' },
      { x: 0, z: 120, yaw: -M.PI * 0.5, name: 'Downtown Finish' },
    ],
  },
];

export type SprintEvent =
  | { readonly kind: 'sprint-started'; readonly courseName: string; readonly gateCount: number }
  | { readonly kind: 'sprint-gate'; readonly index: number; readonly total: number; readonly elapsed: number; readonly reward: number; readonly gateName: string }
  | { readonly kind: 'sprint-finished'; readonly courseId: string; readonly courseName: string; readonly elapsed: number; readonly parSeconds: number; readonly beatPar: boolean; readonly newBest: boolean; readonly reward: number }
  | { readonly kind: 'sprint-cancelled'; readonly reason: 'manual' | 'abandoned' };

export interface SprintState {
  activeCourseId: string | null;
  courseName: string;
  parSeconds: number;
  gates: SprintGate[];
  gateIndex: number;
  elapsed: number;
  onFootTimer: number;
  bestTimes: Record<string, number>;
  completedCount: number;
  nextCourseCursor: number;
}

export function parseSprintBestTimes(raw: string | null): Record<string, number> {
  const out: Record<string, number> = {};
  if (!raw) return out;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null) return out;
    const record = parsed as Record<string, unknown>;
    for (const course of SPRINT_COURSES) {
      const value = record[course.id];
      if (
        typeof value === 'number' &&
        Number.isFinite(value) &&
        value >= SPRINT_RULES.minReasonableBestSeconds &&
        value <= SPRINT_RULES.maxReasonableBestSeconds
      ) {
        out[course.id] = value;
      }
    }
  } catch {
    return out;
  }
  return out;
}

export function createSprintState(bestTimes: Record<string, number> = {}): SprintState {
  return {
    activeCourseId: null,
    courseName: '',
    parSeconds: 0,
    gates: [],
    gateIndex: 0,
    elapsed: 0,
    onFootTimer: 0,
    bestTimes: { ...bestTimes },
    completedCount: 0,
    nextCourseCursor: 0,
  };
}

export function pickSprintCourse(x: number, z: number, cursor: number): SprintCourseDef {
  const fallback = SPRINT_COURSES[0];
  if (SPRINT_COURSES.length <= 1) return fallback;
  const preferred = SPRINT_COURSES[cursor % SPRINT_COURSES.length];
  if (preferred) {
    const first = preferred.gates[0];
    if (first && M.hypot(first.x - x, first.z - z) < SPRINT_RULES.preferWithinMetres) return preferred;
  }
  let best: SprintCourseDef = fallback;
  let bestDist = Number.POSITIVE_INFINITY;
  for (const course of SPRINT_COURSES) {
    const first = course.gates[0];
    if (!first) continue;
    const d = M.hypot(first.x - x, first.z - z);
    if (d < bestDist) {
      bestDist = d;
      best = course;
    }
  }
  return best;
}

export function startSprint(
  state: SprintState,
  world: Pick<World, 'groundAt'>,
  x: number,
  z: number,
  courseId?: string,
): SprintEvent {
  const course = (courseId ? SPRINT_COURSES.find((c) => c.id === courseId) : null) ?? pickSprintCourse(x, z, state.nextCourseCursor);
  state.nextCourseCursor = (state.nextCourseCursor + 1) % SPRINT_COURSES.length;
  state.activeCourseId = course.id;
  state.courseName = course.name;
  state.parSeconds = course.parSeconds;
  state.gates = course.gates.map((g) => ({ x: g.x, y: world.groundAt(g.x, g.z), z: g.z, yaw: g.yaw, name: g.name }));
  state.gateIndex = 0;
  state.elapsed = 0;
  state.onFootTimer = 0;
  return { kind: 'sprint-started', courseName: course.name, gateCount: state.gates.length };
}

export function cancelSprint(state: SprintState, reason: 'manual' | 'abandoned' = 'manual'): SprintEvent | null {
  if (!state.activeCourseId) return null;
  state.activeCourseId = null;
  state.courseName = '';
  state.gates = [];
  state.gateIndex = 0;
  state.elapsed = 0;
  state.onFootTimer = 0;
  return { kind: 'sprint-cancelled', reason };
}

export function currentSprintGate(state: SprintState): SprintGate | null {
  if (!state.activeCourseId) return null;
  return state.gates[state.gateIndex] ?? null;
}

export function nextSprintGate(state: SprintState): SprintGate | null {
  if (!state.activeCourseId) return null;
  return state.gates[state.gateIndex + 1] ?? null;
}

export function stepSprint(
  state: SprintState,
  x: number,
  y: number,
  z: number,
  driving: boolean,
  alive: boolean,
  dt: number,
): SprintEvent | null {
  if (!state.activeCourseId) return null;
  if (!alive) return cancelSprint(state, 'abandoned');
  state.elapsed += dt;
  if (!driving) {
    state.onFootTimer += dt;
    if (state.onFootTimer >= SPRINT_RULES.onFootGraceSeconds) {
      return cancelSprint(state, 'abandoned');
    }
    return null;
  }
  state.onFootTimer = 0;
  const gate = state.gates[state.gateIndex];
  if (!gate) return cancelSprint(state, 'abandoned');
  const dist = M.hypot(x - gate.x, z - gate.z);
  const dy = Math.abs(y - gate.y);
  if (dist > SPRINT_RULES.gateRadius || dy > SPRINT_RULES.gateVerticalTolerance) return null;

  state.gateIndex++;
  if (state.gateIndex < state.gates.length) {
    return {
      kind: 'sprint-gate',
      index: state.gateIndex,
      total: state.gates.length,
      elapsed: state.elapsed,
      reward: SPRINT_RULES.checkpointReward,
      gateName: gate.name,
    };
  }

  const courseId = state.activeCourseId;
  const courseName = state.courseName;
  const elapsed = state.elapsed;
  const parSeconds = state.parSeconds;
  const beatPar = elapsed <= parSeconds;
  const prevBest = state.bestTimes[courseId];
  const reasonable = elapsed >= SPRINT_RULES.minReasonableBestSeconds && elapsed <= SPRINT_RULES.maxReasonableBestSeconds;
  const newBest = reasonable && (prevBest === undefined || elapsed < prevBest);
  if (newBest) state.bestTimes[courseId] = elapsed;
  state.completedCount++;
  const reward = SPRINT_RULES.finishReward + (beatPar ? SPRINT_RULES.parBonusReward : 0) + (newBest ? SPRINT_RULES.personalBestReward : 0);
  state.activeCourseId = null;
  state.courseName = '';
  state.gates = [];
  state.gateIndex = 0;
  state.elapsed = 0;
  state.onFootTimer = 0;
  return { kind: 'sprint-finished', courseId, courseName, elapsed, parSeconds, beatPar, newBest, reward };
}
