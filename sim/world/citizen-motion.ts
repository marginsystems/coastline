import { stepAckermannBody, stepCitizenVehicleDrive, type CitizenDriveCommand } from './citizen-drive.ts';
import type { PolicyDriveDecision } from './citizen-driver-policy.ts';
import type { Crowd } from './citizen-space.ts';
import { stepLeisureStroll, stepPanickingCitizen, stepWalkTowardEndpoint } from './citizen-panic.ts';
import type { CitizenVehicleObservation } from './citizen-sensors.ts';
import { CITIZEN_SIM, type CitizenObstacle, type CitizenSim, type MaterializedCitizen } from './citizen-state.ts';
import type { walkEndpointsFor } from './citizen-steps.ts';
import { stepBypassOffset } from './citizen-traffic.ts';
import type { WalkerVehicleObstacle } from './citizen-walk-nav.ts';
import { CITIZENS, type RoutePolyline } from './citizens.ts';
import type { World } from './world.ts';

type DrivePlan = {
  readonly kind: 'route';
  readonly desiredSpeed: number;
  readonly reserved: boolean;
  readonly decision: PolicyDriveDecision;
} | {
  readonly kind: 'parking';
  readonly command: CitizenDriveCommand;
  readonly emergencyStop: boolean;
};

type WalkPlan = { readonly kind: 'walk'; readonly endpoint: ReturnType<typeof walkEndpointsFor>; readonly speed: number }
  | { readonly kind: 'stroll'; readonly target: Parameters<typeof stepLeisureStroll>[2]; readonly speed: number };

interface Body {
  readonly agent: MaterializedCitizen;
  readonly world: World;
  readonly dt: number;
}

type DriveStep = Body & (
  { readonly plan: Extract<DrivePlan, { kind: 'route' }>; readonly route: RoutePolyline;
    readonly observation: CitizenVehicleObservation; readonly lab: CitizenSim['lab'] }
  | { readonly plan: Extract<DrivePlan, { kind: 'parking' }> }
);

interface FootStep extends Body {
  readonly vehicles: readonly WalkerVehicleObstacle[];
  readonly obstacles: readonly CitizenObstacle[];
  readonly crowd: Crowd;
}

export interface CitizenMotion {
  beginAgent?(id: number): void;
  endAgent?(id: number): void;
  drive(step: DriveStep): void;
  panic(step: FootStep): boolean;
  walk(step: FootStep & { readonly plan: WalkPlan }): void;
}

export const localMotion: CitizenMotion = {
  drive(step) {
    const { agent, dt, world } = step;
    if (!('route' in step)) {
      stepAckermannBody(agent, step.plan.command, CITIZEN_SIM.vehicleAccel, CITIZEN_SIM.vehicleBrake, CITIZENS.drivewaySpeedMs, dt, world, step.plan.emergencyStop);
      return;
    }
    const { route, observation, lab, plan: { decision, desiredSpeed, reserved } } = step;
    const command = lab && !reserved
      ? lab.controller.drive(agent, route, observation, decision, desiredSpeed, dt, lab.learning)
      : decision.cmd;
    agent.bypassOffset = stepBypassOffset(agent.bypassOffset, reserved ? 0 : decision.wantBypass, dt);
    stepCitizenVehicleDrive(agent, route, desiredSpeed, CITIZEN_SIM.vehicleAccel, CITIZEN_SIM.vehicleBrake, dt, world, decision.emergencyStop, command);
  },
  panic({ world, agent, dt, vehicles, obstacles }) {
    return stepPanickingCitizen(world, agent, dt, vehicles, obstacles);
  },
  walk({ world, agent, dt, vehicles, obstacles, crowd, plan }) {
    if (plan.kind === 'stroll') {
      stepLeisureStroll(world, agent, plan.target, plan.speed, dt, vehicles, obstacles, crowd);
      return;
    }
    const ep = plan.endpoint;
    stepWalkTowardEndpoint(world, agent, ep.startX, ep.startZ, ep.endX, ep.endZ, plan.speed, dt, ep.avoidBlocks, vehicles, obstacles, crowd);
  },
};
