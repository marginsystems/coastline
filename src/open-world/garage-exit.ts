export const GARAGE_EXIT = {
  driveThreshold: 0.35,
} as const;

export interface GarageExitState {
  armed: boolean;
}

export function createGarageExitState(): GarageExitState {
  return { armed: false };
}

export function stepGarageExit(
  state: GarageExitState,
  throttle: number,
  brake: number,
  exitAsked: boolean,
  cooldown: number,
): boolean {
  const driving = throttle > GARAGE_EXIT.driveThreshold || brake > GARAGE_EXIT.driveThreshold;
  if (!driving) state.armed = true;
  return exitAsked || (state.armed && driving && cooldown <= 0);
}
