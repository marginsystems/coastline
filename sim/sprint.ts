import { M } from './dmath.ts';
import type { World } from './world.ts';

export const SPRINT_RULES = {
  gateHalfWidth: 11.5,
  gateVerticalTolerance: 6.0,
  gateStartRadius: 30,
  gateArmApproachMetres: 4,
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
      { x: 0, z: -60, yaw: M.PI, name: 'Sunset Approach' },
      { x: 200, z: -80, yaw: M.PI * 0.5, name: 'Civic Straight' },
      { x: 400, z: 120, yaw: 0, name: 'Rambla Drop' },
      { x: 400, z: 320, yaw: 0, name: 'Surfrider Sweep' },
      { x: 200, z: 520, yaw: -M.PI * 0.5, name: 'PCH Oceanfront' },
      { x: -200, z: 520, yaw: -M.PI * 0.5, name: 'Webb Hairpin' },
      { x: -200, z: 320, yaw: M.PI, name: 'Surfrider Cut' },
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
      { x: 700, z: 580, yaw: 0, name: 'Malibu Pier Entry' },
      { x: 700, z: 680, yaw: 0, name: 'Pier Apex' },
      { x: 650, z: 120, yaw: -M.PI * 0.5, name: 'Harbor Sprint' },
      { x: 400, z: 120, yaw: -M.PI * 0.5, name: 'Colony West' },
      { x: 0, z: 120, yaw: -M.PI * 0.5, name: 'Downtown Finish' },
    ],
  },
  {
    id: 'latigo-canyon-touge',
    name: 'Latigo Canyon Touge',
    parSeconds: 95,
    gates: [
      { x: -50, z: -80, yaw: -M.PI * 0.5, name: 'Sunset West' },
      { x: -280, z: -80, yaw: -M.PI * 0.5, name: 'Cross Creek Entry' },
      { x: -489.8, z: -145.8, yaw: -0.954, name: 'Latigo Mouth' },
      { x: -857.2, z: -85.9, yaw: -0.373, name: 'Canyon Apex' },
      { x: -1218.7, z: 9.7, yaw: -0.62, name: 'West Coast Merge' },
      { x: -1341, z: 246, yaw: 0.015, name: 'West Bluff Sweep' },
      { x: -951.3, z: 542.4, yaw: 1.63, name: 'Zuma Straight' },
      { x: -351.9, z: 519.5, yaw: 1.576, name: 'Beachfront Flats' },
      { x: 0, z: 440, yaw: M.PI, name: 'Main & PCH Finish' },
    ],
  },
];

export type SprintEvent =
  | { readonly kind: 'sprint-started'; readonly courseName: string; readonly gateCount: number; readonly parSeconds: number }
  | { readonly kind: 'sprint-gate'; readonly index: number; readonly total: number; readonly elapsed: number; readonly splitDelta: number | null; readonly reward: number; readonly gateName: string }
  | { readonly kind: 'sprint-finished'; readonly courseId: string; readonly courseName: string; readonly elapsed: number; readonly parSeconds: number; readonly beatPar: boolean; readonly newBest: boolean; readonly reward: number; readonly splits: readonly number[] }
  | { readonly kind: 'sprint-cancelled'; readonly reason: 'manual' | 'abandoned' };

export interface SprintRecords {
  readonly bestTimes: Record<string, number>;
  readonly bestSplits: Record<string, number[]>;
}

export interface SprintState {
  activeCourseId: string | null;
  courseName: string;
  parSeconds: number;
  gates: SprintGate[];
  gateIndex: number;
  elapsed: number;
  onFootTimer: number;
  prevX: number;
  prevY: number;
  prevZ: number;
  hasPrev: boolean;
  firstGateArmed: boolean;
  bestTimes: Record<string, number>;
  bestSplits: Record<string, number[]>;
  currentSplits: number[];
  completedCount: number;
  nextCourseCursor: number;
  selectedCourseIndex: number | null;
}

function validBestTime(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isFinite(value) &&
    value >= SPRINT_RULES.minReasonableBestSeconds &&
    value <= SPRINT_RULES.maxReasonableBestSeconds
  );
}

function validSplitArray(raw: unknown, gateCount: number): number[] | null {
  if (!Array.isArray(raw) || raw.length !== gateCount) return null;
  const out: number[] = [];
  let prev = 0;
  for (const item of raw) {
    if (typeof item !== 'number' || !Number.isFinite(item) || item <= prev || item > SPRINT_RULES.maxReasonableBestSeconds) {
      return null;
    }
    prev = item;
    out.push(item);
  }
  return out;
}

export function parseSprintRecords(raw: string | null): SprintRecords {
  const bestTimes: Record<string, number> = {};
  const bestSplits: Record<string, number[]> = {};
  if (!raw) return { bestTimes, bestSplits };
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null) return { bestTimes, bestSplits };
    const record = parsed as Record<string, unknown>;
    const timesSource = typeof record['times'] === 'object' && record['times'] !== null
      ? (record['times'] as Record<string, unknown>)
      : record;
    const splitsSource = typeof record['splits'] === 'object' && record['splits'] !== null
      ? (record['splits'] as Record<string, unknown>)
      : null;
    for (const course of SPRINT_COURSES) {
      const value = timesSource[course.id];
      if (validBestTime(value)) bestTimes[course.id] = value;
      if (splitsSource) {
        const splits = validSplitArray(splitsSource[course.id], course.gates.length);
        if (splits) bestSplits[course.id] = splits;
      }
    }
  } catch {
    return { bestTimes, bestSplits };
  }
  return { bestTimes, bestSplits };
}

export function parseSprintBestTimes(raw: string | null): Record<string, number> {
  return parseSprintRecords(raw).bestTimes;
}

export function serializeSprintRecords(state: Pick<SprintState, 'bestTimes' | 'bestSplits'>): string {
  return JSON.stringify({ times: state.bestTimes, splits: state.bestSplits });
}

export function createSprintState(
  bestTimes: Record<string, number> = {},
  bestSplits: Record<string, number[]> = {},
): SprintState {
  const copiedSplits: Record<string, number[]> = {};
  for (const [k, arr] of Object.entries(bestSplits)) copiedSplits[k] = [...arr];
  return {
    activeCourseId: null,
    courseName: '',
    parSeconds: 0,
    gates: [],
    gateIndex: 0,
    elapsed: 0,
    onFootTimer: 0,
    prevX: 0,
    prevY: 0,
    prevZ: 0,
    hasPrev: false,
    firstGateArmed: false,
    bestTimes: { ...bestTimes },
    bestSplits: copiedSplits,
    currentSplits: [],
    completedCount: 0,
    nextCourseCursor: 0,
    selectedCourseIndex: null,
  };
}

export function cycleSprintCourse(state: SprintState): SprintCourseDef {
  const next = state.selectedCourseIndex === null ? 0 : (state.selectedCourseIndex + 1) % SPRINT_COURSES.length;
  state.selectedCourseIndex = next;
  return SPRINT_COURSES[next] ?? SPRINT_COURSES[0];
}

export function formatSprintCourseLabel(course: SprintCourseDef, bestSeconds: number | undefined): string {
  const pb = bestSeconds !== undefined ? ` · PB ${bestSeconds.toFixed(1)}s` : '';
  return `${course.name} · ${course.gates.length} Gates · Par ${course.parSeconds}s${pb}`;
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

function isGateApproachArmed(gate: SprintGate, x: number, z: number): boolean {
  if (M.hypot(x - gate.x, z - gate.z) > SPRINT_RULES.gateStartRadius) return true;
  const along = (x - gate.x) * M.sin(gate.yaw) + (z - gate.z) * M.cos(gate.yaw);
  return along <= -SPRINT_RULES.gateArmApproachMetres;
}

export function startSprint(
  state: SprintState,
  world: Pick<World, 'groundAt'>,
  x: number,
  z: number,
  courseId?: string,
): SprintEvent {
  const selected = state.selectedCourseIndex !== null ? SPRINT_COURSES[state.selectedCourseIndex] : undefined;
  const course = (courseId ? SPRINT_COURSES.find((c) => c.id === courseId) : null) ?? selected ?? pickSprintCourse(x, z, state.nextCourseCursor);
  if (!courseId && selected === undefined) {
    state.nextCourseCursor = (state.nextCourseCursor + 1) % SPRINT_COURSES.length;
  }
  state.activeCourseId = course.id;
  state.courseName = course.name;
  state.parSeconds = course.parSeconds;
  state.gates = course.gates.map((g) => ({ x: g.x, y: world.groundAt(g.x, g.z), z: g.z, yaw: g.yaw, name: g.name }));
  state.gateIndex = 0;
  state.elapsed = 0;
  state.onFootTimer = 0;
  state.prevX = x;
  state.prevY = world.groundAt(x, z);
  state.prevZ = z;
  state.hasPrev = true;
  const firstGate = state.gates[0];
  state.firstGateArmed = firstGate !== undefined && isGateApproachArmed(firstGate, x, z);
  state.currentSplits = [];
  return { kind: 'sprint-started', courseName: course.name, gateCount: state.gates.length, parSeconds: course.parSeconds };
}

export function cancelSprint(state: SprintState, reason: 'manual' | 'abandoned' = 'manual'): SprintEvent | null {
  if (!state.activeCourseId) return null;
  state.activeCourseId = null;
  state.courseName = '';
  state.gates = [];
  state.gateIndex = 0;
  state.elapsed = 0;
  state.onFootTimer = 0;
  state.hasPrev = false;
  state.currentSplits = [];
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
    state.prevX = x;
    state.prevY = y;
    state.prevZ = z;
    state.hasPrev = true;
    if (state.onFootTimer >= SPRINT_RULES.onFootGraceSeconds) {
      return cancelSprint(state, 'abandoned');
    }
    return null;
  }
  state.onFootTimer = 0;
  const gate = state.gates[state.gateIndex];
  if (!gate) return cancelSprint(state, 'abandoned');

  const prevX = state.hasPrev ? state.prevX : x;
  const prevY = state.hasPrev ? state.prevY : y;
  const prevZ = state.hasPrev ? state.prevZ : z;
  state.prevX = x;
  state.prevY = y;
  state.prevZ = z;
  state.hasPrev = true;

  if (state.gateIndex === 0 && !state.firstGateArmed) {
    if (isGateApproachArmed(gate, x, z)) state.firstGateArmed = true;
    return null;
  }

  const fx = M.sin(gate.yaw);
  const fz = M.cos(gate.yaw);
  const rx = fz;
  const rz = -fx;
  const prevAlong = (prevX - gate.x) * fx + (prevZ - gate.z) * fz;
  const currAlong = (x - gate.x) * fx + (z - gate.z) * fz;
  const deltaAlong = currAlong - prevAlong;
  if (deltaAlong <= 0 || prevAlong > 0 || currAlong < 0) return null;
  const frac = -prevAlong / deltaAlong;
  const crossX = prevX + (x - prevX) * frac;
  const crossY = prevY + (y - prevY) * frac;
  const crossZ = prevZ + (z - prevZ) * frac;
  if (Math.abs(crossY - gate.y) > SPRINT_RULES.gateVerticalTolerance) return null;
  const lateral = Math.abs((crossX - gate.x) * rx + (crossZ - gate.z) * rz);
  if (lateral > SPRINT_RULES.gateHalfWidth) return null;

  const crossedIdx = state.gateIndex;
  state.currentSplits.push(state.elapsed);
  state.gateIndex++;
  if (state.gateIndex < state.gates.length) {
    const prevSplit = state.bestSplits[state.activeCourseId]?.[crossedIdx];
    const splitDelta = prevSplit !== undefined ? state.elapsed - prevSplit : null;
    return {
      kind: 'sprint-gate',
      index: state.gateIndex,
      total: state.gates.length,
      elapsed: state.elapsed,
      splitDelta,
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
  const finishedSplits = [...state.currentSplits];
  if (newBest) {
    state.bestTimes[courseId] = elapsed;
    state.bestSplits[courseId] = [...finishedSplits];
  }
  state.completedCount++;
  const reward = SPRINT_RULES.finishReward + (beatPar ? SPRINT_RULES.parBonusReward : 0) + (newBest ? SPRINT_RULES.personalBestReward : 0);
  state.activeCourseId = null;
  state.courseName = '';
  state.gates = [];
  state.gateIndex = 0;
  state.elapsed = 0;
  state.onFootTimer = 0;
  state.currentSplits = [];
  return { kind: 'sprint-finished', courseId, courseName, elapsed, parSeconds, beatPar, newBest, reward, splits: finishedSplits };
}
