import { clamp, wrapAngle } from '../../sim/math.ts';

export const TRANSITION_CLIPS = {
  runMemorySpeed: 2.8,
  stopTriggerPeak: 3.2,
  stopTriggerBelow: 2.4,
  stopDuration: 0.42,
  stopMaxWeight: 0.56,
  stopClipWindow: 0.62,
  turnMaxSpeed: 0.25,
  turnMinYawRate: 1.15,
  turnFullYawRate: 4.0,
  turnMaxWeight: 0.72,
  turnCycleSpeed: 1.05,
  turnFadeIn: 14,
  turnFadeOut: 12,
  turningActiveThreshold: 0.15,
} as const;

export interface TransitionClipInput {
  readonly dt: number;
  readonly active: boolean;
  readonly snap: boolean;
  readonly crouched: boolean;
  readonly wishing: boolean;
  readonly speed: number;
  readonly bodyYaw: number;
  readonly useRiflePack: boolean;
}

export interface TransitionOverlay {
  readonly clip: string | null;
  readonly phase: number;
  readonly weight: number;
  readonly turning: boolean;
}

export interface TransitionClips {
  update(input: TransitionClipInput): TransitionOverlay;
}

export function createTransitionClips(): TransitionClips {
  const T = TRANSITION_CLIPS;
  let peakSpeed = 0;
  let stopTimer = 0;
  let stopClip: string | null = null;
  let turnClip: string | null = null;
  let turnWeight = 0;
  let turnPhase = 0;
  let lastYaw = 0;
  let primed = false;

  return {
    update(I) {
      if (I.snap || !I.active || I.crouched) {
        peakSpeed = 0;
        stopTimer = 0;
        stopClip = null;
        turnWeight = 0;
        turnPhase = 0;
        lastYaw = I.bodyYaw;
        primed = !I.snap;
        return { clip: null, phase: 0, weight: 0, turning: false };
      }

      if (!primed) {
        lastYaw = I.bodyYaw;
        primed = true;
      }

      const yawDelta = wrapAngle(I.bodyYaw - lastYaw);
      const yawRate = I.dt > 1e-4 ? yawDelta / I.dt : 0;
      lastYaw = I.bodyYaw;

      if (I.wishing) {
        stopTimer = 0;
        stopClip = null;
        if (I.speed >= T.runMemorySpeed) peakSpeed = Math.max(peakSpeed, I.speed);
      } else if (stopTimer <= 0 && peakSpeed >= T.stopTriggerPeak && I.speed <= T.stopTriggerBelow) {
        stopClip = I.useRiflePack ? 'rifle_stop_F' : 'runStop';
        stopTimer = T.stopDuration;
        peakSpeed = 0;
      } else if (I.speed < 0.1) {
        peakSpeed = 0;
      }

      if (stopTimer > 0 && stopClip) {
        stopTimer = Math.max(0, stopTimer - I.dt);
        const u = clamp(1 - stopTimer / T.stopDuration, 0, 1);
        turnWeight = 0;
        return {
          clip: stopClip,
          phase: u * T.stopClipWindow,
          weight: Math.sin(Math.PI * u) * T.stopMaxWeight,
          turning: false,
        };
      }

      const absRate = Math.abs(yawRate);
      if (I.speed < T.turnMaxSpeed && absRate > T.turnMinYawRate) {
        const left = yawRate > 0;
        const nextClip = I.useRiflePack
          ? (left ? 'rifle_turn90_l' : 'rifle_turn90_r')
          : (left ? 'turn90_l' : 'turn90_r');
        if (nextClip !== turnClip && turnWeight < 0.1) turnPhase = 0;
        turnClip = nextClip;
        const target = clamp((absRate - T.turnMinYawRate) / (T.turnFullYawRate - T.turnMinYawRate), 0.25, 1) * T.turnMaxWeight;
        turnWeight += (target - turnWeight) * (1 - Math.exp(-T.turnFadeIn * I.dt));
        turnPhase = (turnPhase + I.dt * T.turnCycleSpeed) % 1;
      } else {
        turnWeight += (0 - turnWeight) * (1 - Math.exp(-T.turnFadeOut * I.dt));
        if (turnWeight < 0.01) {
          turnWeight = 0;
          turnClip = null;
          turnPhase = 0;
        }
      }

      return {
        clip: turnWeight > 0.01 ? turnClip : null,
        phase: turnPhase,
        weight: turnWeight,
        turning: turnWeight > T.turningActiveThreshold,
      };
    },
  };
}
