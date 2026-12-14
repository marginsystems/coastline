import { lerp, mod } from '../../../sim/math.ts';
import { MOTION_DATA } from '../../../sim/motion-data.ts';
import { CROWD_SAMPLES } from './crowd-samples.ts';

export const GAIT = {
  stride: MOTION_DATA.walk_F[0],
  hipHeight: 0.895,
  femur: 0.427,
  shin: 0.418,
  stopDamping: 12,
  elbow: -0.14,
  seatedFps: 30,
} as const;

export function crowdSampler() {
  const pose = { rise: 0, thighL: 0, shinL: 0, thighR: 0, shinR: 0, armL: 0, elbowL: 0, armR: 0, elbowR: 0 };
  return (distance: number, seed: number, pace: number, seated: boolean, clock: number) => {
    const samples = seated ? CROWD_SAMPLES.sitting_idle02_loop : CROWD_SAMPLES.walk_F;
    const count = samples.length - 1;
    const phase = seated ? clock * GAIT.seatedFps / count : distance / GAIT.stride;
    const frame = mod(phase + (seed & 255) / 256, 1) * count;
    const i = Math.floor(frame);
    const from = samples[i] ?? samples[0], to = samples[i + 1] ?? samples[0];
    const weight = seated ? 1 : pace;
    const sample = (column: number, rest = 0) => lerp(rest, lerp(from[column] ?? rest, to[column] ?? rest, frame - i), weight);
    pose.rise = sample(0);
    pose.thighL = sample(1);
    pose.shinL = sample(2);
    pose.thighR = sample(3);
    pose.shinR = sample(4);
    pose.armL = sample(5);
    pose.elbowL = sample(6, GAIT.elbow);
    pose.armR = sample(7);
    pose.elbowR = sample(8, GAIT.elbow);
    return pose;
  };
}
