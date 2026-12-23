import type { MaterializedCitizen } from './citizen-state.ts';
import type { createRewards } from './lab-rewards.ts';
import { M } from '../dmath.ts';
import { clamp } from '../math.ts';
import { CITIZEN_DRIVE as D, type CitizenDriveBody, type CitizenDriveCommand } from './citizen-drive.ts';
import { fastTanh, type PolicyDriveDecision } from './citizen-driver-policy.ts';
import { CITIZEN_OBS_SIZE, type CitizenVehicleObservation } from './citizen-sensors.ts';
import { CITIZENS, sampleRoutePose, type RoutePolyline } from './citizens.ts';

const NET = {
  inputs: CITIZEN_OBS_SIZE + 6,
  hidden: 12,
  outputs: 3,
  interval: 0.16,
  rate: 0.025,
  contextGain: 0.22,
  initialGain: 0.24,
  weightLimit: 3,
  brakeThreshold: 0.14,
  brakeScale: 4,
  stopSpeed: 0.1,
  minimumRangeSq: 4,
  maxSpeedScale: 1.4,
  averageRate: 0.005,
} as const;

const STRIDE = NET.inputs + NET.hidden;
const HEAD = NET.inputs * NET.hidden;
const COUNT = HEAD + STRIDE * NET.outputs;

export interface ControllerMemory {
  weights: number[];
  samples: number;
  error: number;
}

export function initialController(): ControllerMemory {
  const weights = Array.from({ length: COUNT }, (_, i) => i < HEAD ? NET.initialGain * M.sin((i + 1) ** 2) : 0);
  weights[HEAD] = 0.8;
  weights[HEAD + STRIDE + 1] = 0.82;
  weights[HEAD + STRIDE * 2 + 2] = 0.65;
  weights[HEAD + STRIDE * 2 + 3] = 0.8;
  return { weights, samples: 0, error: 0 };
}

export function validController(m: ControllerMemory): boolean {
  return !!m && Array.isArray(m.weights) && m.weights.length === COUNT &&
    m.weights.every(w => Number.isFinite(w) && Math.abs(w) <= NET.weightLimit) &&
    Number.isSafeInteger(m.samples) && m.samples >= 0 && Number.isFinite(m.error) && m.error >= 0;
}

export interface ControlReading {
  cmd: CitizenDriveCommand;
  limited: boolean;
  untilSample: number;
}

export function createController(memory: ControllerMemory, rewards: ReturnType<typeof createRewards>) {
  const x = new Float64Array(STRIDE);
  const output = new Float64Array(NET.outputs);
  const gradient = new Float64Array(NET.hidden);
  let readings = new WeakMap<CitizenDriveBody, ControlReading>();
  const w = memory.weights;

  function forward() {
    for (let h = 0; h < NET.hidden; h++) {
      let sum = 0;
      for (let j = 0; j < NET.inputs; j++) sum += (w[h * NET.inputs + j] ?? 0) * (x[j] ?? 0);
      x[NET.inputs + h] = fastTanh(sum);
    }
    for (let k = 0; k < NET.outputs; k++) {
      let sum = 0;
      for (let j = 0; j < STRIDE; j++) sum += (w[HEAD + k * STRIDE + j] ?? 0) * (x[j] ?? 0);
      output[k] = sum;
    }
  }

  function train(teacher: CitizenDriveCommand) {
    const targets = [teacher.steer / D.maxSteer, teacher.throttle, teacher.brake];
    let error = 0;
    gradient.fill(0);
    const adjust = (index: number, delta: number) => {
      w[index] = clamp((w[index] ?? 0) + NET.rate * delta, -NET.weightLimit, NET.weightLimit);
    };
    for (const [k, target] of targets.entries()) {
      const delta = clamp(target - (output[k] ?? 0), -1, 1);
      error += Math.abs(delta) / NET.outputs;
      const start = HEAD + k * STRIDE;
      for (let h = 0; h < NET.hidden; h++) {
        gradient[h] = (gradient[h] ?? 0) + delta * (w[start + NET.inputs + h] ?? 0);
      }
      for (let j = 0; j < STRIDE; j++) adjust(start + j, delta * (x[j] ?? 0));
    }
    for (let h = 0; h < NET.hidden; h++) {
      const delta = (gradient[h] ?? 0) * (1 - (x[NET.inputs + h] ?? 0) ** 2);
      for (let j = 0; j < NET.inputs; j++) adjust(h * NET.inputs + j, delta * (x[j] ?? 0));
    }
    memory.samples++;
    memory.error += (error - memory.error) * Math.max(1 / memory.samples, NET.averageRate);
  }

  function drive(a: MaterializedCitizen, route: RoutePolyline, obs: CitizenVehicleObservation,
    plan: PolicyDriveDecision, desiredSpeed: number, dt: number, learning: boolean): CitizenDriveCommand {
    const { gear } = plan.cmd;
    const look = plan.shortLookahead ? D.minLookahead : Math.min(D.maxLookahead, D.minLookahead + a.speed * D.lookaheadTime);
    const p = sampleRoutePose(route, a.routeS + look * a.routeDirection, a.routeDirection);
    const side = plan.shortLookahead ? plan.wantBypass : a.bypassOffset;
    const dx = p.x - p.tz * side - a.x, dz = p.z + p.tx * side - a.z;
    const lateral = dx * M.cos(a.yaw) - dz * M.sin(a.yaw);
    const curvature = 2 * lateral / Math.max(NET.minimumRangeSq, dx * dx + dz * dz);
    const max = Math.max(CITIZENS.cruiseSpeedMs * NET.maxSpeedScale, desiredSpeed, 1);
    const stop = plan.emergencyStop || obs.redLightStop || plan.paceLimit < NET.stopSpeed;
    x[0] = gear < 0 ? 0 : clamp(curvature * D.wheelbase / D.maxSteer, -1, 1);
    x[1] = stop ? 0 : plan.paceLimit / max;
    x[2] = stop ? 0 : clamp((a.speed - plan.paceLimit) / NET.brakeScale, 0, 1);
    x[3] = Number(stop);
    x[4] = Number(gear < 0);
    x[5] = NET.contextGain;
    for (let i = 0; i < CITIZEN_OBS_SIZE; i++) x[i + 6] = (obs.features[i] ?? 0) * NET.contextGain;
    forward();
    const adjustments = rewards.act(a, route, obs, plan, x[0] ?? 0, dt, learning);
    const steer = clamp((output[0] ?? 0) + (adjustments[0] ?? 0), -1, 1) * D.maxSteer;
    const gas = clamp((output[1] ?? 0) + (adjustments[1] ?? 0), 0, 1);
    const intended = output[2] ?? 0;
    const adjusted = clamp(intended + (adjustments[2] ?? 0), 0, 1);
    const pedal = Math.min(intended, adjusted) >= NET.brakeThreshold ? adjusted : 0;
    const brake = stop ? 1 : Math.max(pedal, plan.cmd.brake);
    const throttle = brake ? 0 : Math.min(gas, plan.paceLimit / max);
    const cmd = { gear, steer, throttle, brake };
    const limited = brake !== pedal || (!brake && throttle < gas);
    let untilSample = (readings.get(a)?.untilSample ?? 0) - dt;
    if (learning && untilSample <= 0 && a.shoveTimer <= 0) {
      train(plan.cmd);
      untilSample = NET.interval;
    }
    readings.set(a, { cmd, limited, untilSample });
    return cmd;
  }

  return {
    drive,
    reading: (a: CitizenDriveBody) => readings.get(a),
    reset() {
      const initial = initialController();
      w.splice(0, w.length, ...initial.weights);
      memory.samples = memory.error = 0;
      readings = new WeakMap();
    },
  };
}
