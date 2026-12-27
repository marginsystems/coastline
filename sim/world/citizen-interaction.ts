import { M } from '../dmath.ts';
import { CITIZEN_TURN, steerToward, type TurningBody } from './citizen-turn.ts';
import type { CitizenPhaseKind } from './citizens.ts';

export type CitizenGesture = 'talk' | 'interact' | 'coffee' | 'guard' | 'push' | 'slump';

export interface CitizenAction {
  readonly kind: CitizenGesture;
  elapsed: number;
  duration: number;
}

export interface CitizenInteraction {
  defending?: boolean;
  action?: CitizenAction;
  listener?: { readonly x: number; readonly z: number; heading: number };
}

interface Speaker extends CitizenInteraction, TurningBody {
  readonly phase: CitizenPhaseKind;
  readonly x: number;
  readonly z: number;
  vx: number;
  vz: number;
  speed: number;
  walking: boolean;
  readonly panicSeconds: number;
  readonly inVehicle: boolean;
}

export function answerListener(agent: Speaker, x: number, z: number): void {
  if (agent.inVehicle || agent.phase === 'sleeping' || agent.panicSeconds > 0) return;
  agent.action = { kind: 'talk', elapsed: 0, duration: 2.7 };
  agent.listener = { x, z, heading: agent.yaw };
}

export function stepConversation(agent: Speaker, dt: number, remote = false): boolean {
  const { listener, action } = agent;
  if (!listener) return false;
  if (!action || (action.elapsed += dt) >= action.duration || agent.inVehicle || agent.panicSeconds > 0 || agent.phase === 'sleeping') {
    agent.listener = undefined;
    agent.action = undefined;
    return false;
  }
  if (remote && agent.walking) return false;
  agent.yaw = listener.heading;
  steerToward(agent, M.atan2(listener.x - agent.x, listener.z - agent.z), CITIZEN_TURN.walkRate, dt);
  listener.heading = agent.yaw;
  agent.walking = false;
  agent.vx = agent.vz = agent.speed = 0;
  return true;
}
