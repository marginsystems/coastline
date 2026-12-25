import { currentSprintGate, SPRINT_RULES, type SprintGate, type SprintState } from '../../sim/sprint.ts';

const APPROACH = {
  directions: ['south', 'southeast', 'east', 'northeast', 'north', 'northwest', 'west', 'southwest'],
  behindCosine: -0.5,
} as const;

export interface SprintProgress {
  readonly gate: number;
  readonly total: number;
  readonly name: string;
  readonly metres: number;
  readonly elapsed: number;
  readonly target: number;
  readonly reference: 'PB' | 'PAR';
  readonly hint: string;
}

function direction(yaw: number): string {
  const count = APPROACH.directions.length;
  const sector = Math.round(yaw * count / (2 * Math.PI));
  return APPROACH.directions[((sector % count) + count) % count] ?? 'south';
}

function approachHint(
  state: Readonly<SprintState>, gate: SprintGate, dx: number, dz: number, distance: number, yaw: number,
): string {
  if (distance > SPRINT_RULES.gateStartRadius) return '';
  if (state.gateIndex === 0 && !state.firstGateArmed) return `Enter from ${direction(gate.yaw + Math.PI)}`;
  const along = dx * Math.sin(gate.yaw) + dz * Math.cos(gate.yaw);
  if (along < 0) return `Cross ${direction(gate.yaw)}bound`;
  const ahead = dx * Math.sin(yaw) + dz * Math.cos(yaw);
  return ahead < distance * APPROACH.behindCosine ? 'Gate behind' : '';
}

export function sprintProgress(
  state: Readonly<SprintState>, x: number, z: number, yaw: number, driving: boolean,
): SprintProgress | null {
  const gate = currentSprintGate(state);
  if (!gate || !state.activeCourseId) return null;
  const best = state.bestTimes[state.activeCourseId];
  const dx = gate.x - x;
  const dz = gate.z - z;
  const distance = Math.hypot(dx, dz);
  return {
    gate: state.gateIndex + 1,
    total: state.gates.length,
    name: gate.name,
    metres: Math.round(distance),
    elapsed: state.elapsed,
    target: best ?? state.parSeconds,
    reference: best === undefined ? 'PAR' : 'PB',
    hint: driving
      ? approachHint(state, gate, dx, dz, distance, yaw)
      : `Get back in · ${Math.ceil(SPRINT_RULES.onFootGraceSeconds - state.onFootTimer)} s`,
  };
}
