import type { CitizenAction } from '../../../sim/world/citizen-interaction.ts';
export { driverHit } from '../../../sim/world/driver-hit.ts';

const OCCUPANT = { collapseSeconds: 0.69 } as const;

export function slumpedDriver(): CitizenAction {
  return { kind: 'slump', elapsed: 0, duration: OCCUPANT.collapseSeconds };
}

export function advanceSlump(action: CitizenAction | undefined, dt: number) {
  if (action?.kind === 'slump') action.elapsed = Math.min(action.duration, action.elapsed + dt);
}
