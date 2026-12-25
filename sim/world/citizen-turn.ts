import { M } from '../dmath.ts';
import { clamp, damp, wrapAngle } from '../math.ts';

export const CITIZEN_TURN = {
  walkRate: 3.4,
  panicRate: 7,
  gain: 4.6,
  smoothing: 17,
  headingMemory: 9,
  trailMetres: 0.85,
  catchUp: 1.3,
  arriveMetres: 0.06,
  walkingShare: 0.12,
  turnPace: 0.2,
  steady: 0.25,
  looks: 25,
  lookStep: Math.PI / 12,
  lookTicks: 4,
  nearMetres: 3,
  boxedTicks: 30,
  mostBend: Math.PI * 3,
  restTicks: 120,
  shoulder: 2.4,
  setOff: 0.24, settle: 0.1, paceMemory: 9,
} as const;

export interface TurnState {
  rate: number;
  pace?: number;
  detour?: { side: number; bend: number; goal: number; look: number; wait: number };
  aside?: number;
  x: number;
  z: number;
  yaw: number;
}

export interface TurningBody {
  yaw: number;
  turn?: TurnState;
}

export function turnState(body: TurningBody): TurnState {
  const turn = body.turn;
  if (turn && turn.yaw === body.yaw) return turn;
  return body.turn = { rate: 0, x: M.sin(body.yaw), z: M.cos(body.yaw), yaw: body.yaw };
}

export function steerToward(body: TurningBody, targetYaw: number, maxRate: number, dt: number): void {
  const turn = turnState(body);
  const error = wrapAngle(targetYaw - body.yaw);
  turn.rate = damp(turn.rate, clamp(error * CITIZEN_TURN.gain, -maxRate, maxRate), CITIZEN_TURN.smoothing, dt);
  const step = turn.rate * dt;
  if (step * error >= 0 && Math.abs(step) >= Math.abs(error)) {
    body.yaw = wrapAngle(targetYaw);
    turn.rate = 0;
  } else body.yaw = wrapAngle(body.yaw + step);
  turn.yaw = body.yaw;
}

export function faceMovement(body: TurningBody, dx: number, dz: number, dt: number, maxRate: number = CITIZEN_TURN.walkRate): number {
  const turn = turnState(body);
  const length = M.hypot(dx, dz);
  if (length > 1e-4) {
    turn.x = damp(turn.x, dx / length, CITIZEN_TURN.headingMemory, dt);
    turn.z = damp(turn.z, dz / length, CITIZEN_TURN.headingMemory, dt);
  }
  const steadiness = Math.min(1, M.hypot(turn.x, turn.z));
  steerToward(body, steadiness > CITIZEN_TURN.steady ? M.atan2(turn.x, turn.z) : body.yaw, maxRate, dt);
  return steadiness;
}

export function keepsWalking(body: TurningBody & { readonly walking: boolean }, speed: number, walkSpeed: number, dt: number): boolean {
  const turn = turnState(body);
  const pace = damp(turn.pace ?? (body.walking ? walkSpeed : 0), speed, CITIZEN_TURN.paceMemory, dt);
  turn.pace = pace;
  return pace > walkSpeed * (body.walking ? CITIZEN_TURN.settle : CITIZEN_TURN.setOff);
}

export function trailingSpeed(gap: number, walkSpeed: number, offFacing = 0): number {
  if (gap <= CITIZEN_TURN.arriveMetres) return 0;
  const facing = Math.max(CITIZEN_TURN.turnPace, M.cos(offFacing));
  return walkSpeed * Math.min(CITIZEN_TURN.catchUp, gap / CITIZEN_TURN.trailMetres) * facing;
}
