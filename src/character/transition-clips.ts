import { clamp, wrapAngle } from '../../sim/math.ts';

export const TRANSITION_CLIPS = {
  walkMemorySpeed: 1.15,
  runMemorySpeed: 2.8,
  stopTriggerPeak: 3.2,
  stopTriggerBelow: 2.4,
  walkStopBelow: 1.45,
  stopDuration: 0.42,
  walkStopDuration: 0.34,
  stopMaxWeight: 0.56,
  walkStopMaxWeight: 0.44,
  stopClipWindow: 0.62,
  walkStopClipWindow: 0.48,
  startIdleSeconds: 0.25,
  startDuration: 0.26,
  startMaxWeight: 0.34,
  startClipWindow: 0.32,
  crouchDuration: 0.34,
  crouchMoveDuration: 0.22,
  crouchMaxWeight: 0.72,
  pivotMinSpeed: 2.4,
  pivotAngleRad: 2.05,
  pivotDuration: 0.36,
  pivotMaxWeight: 0.72,
  pivotClipWindow: 0.65,
  pivotCooldown: 0.45,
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
  readonly moveYaw?: number;
  readonly orientToTravel?: boolean;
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
  let idleTime = 0;
  let stopTimer = 0;
  let stopDuration: number = T.stopDuration;
  let stopWeight: number = T.stopMaxWeight;
  let stopWindow: number = T.stopClipWindow;
  let stopClip: string | null = null;
  let startTimer = 0;
  let startClip: string | null = null;
  let crouchTimer = 0;
  let crouchDuration: number = T.crouchDuration;
  let crouchClip: string | null = null;
  let wasCrouched = false;
  let pivotTimer = 0;
  let pivotCooldown = 0;
  let pivotClip: string | null = null;
  let turnClip: string | null = null;
  let turnWeight = 0;
  let turnPhase = 0;
  let lastYaw = 0;
  let primed = false;

  return {
    update(I) {
      if (I.snap || !I.active) {
        peakSpeed = 0;
        idleTime = 0;
        stopTimer = 0;
        stopClip = null;
        startTimer = 0;
        startClip = null;
        crouchTimer = 0;
        crouchClip = null;
        pivotTimer = 0;
        pivotCooldown = 0;
        pivotClip = null;
        turnWeight = 0;
        turnPhase = 0;
        lastYaw = I.bodyYaw;
        wasCrouched = I.crouched;
        primed = true;
        return { clip: null, phase: 0, weight: 0, turning: false };
      }

      if (!primed) {
        lastYaw = I.bodyYaw;
        wasCrouched = I.crouched;
        primed = true;
      }

      const yawDelta = wrapAngle(I.bodyYaw - lastYaw);
      const yawRate = I.dt > 1e-4 ? yawDelta / I.dt : 0;
      lastYaw = I.bodyYaw;
      pivotCooldown = Math.max(0, pivotCooldown - I.dt);

      if (I.crouched !== wasCrouched) {
        wasCrouched = I.crouched;
        crouchClip = I.crouched
          ? (I.useRiflePack ? 'rifle_crouch_enter' : 'crouch_enter')
          : (I.useRiflePack ? 'rifle_crouch_exit' : 'crouch_exit');
        crouchDuration = I.speed > 2.0 ? T.crouchMoveDuration : T.crouchDuration;
        crouchTimer = crouchDuration;
        stopTimer = startTimer = pivotTimer = 0;
        stopClip = startClip = pivotClip = null;
      }

      if (crouchTimer > 0 && crouchClip) {
        crouchTimer = Math.max(0, crouchTimer - I.dt);
        const u = clamp(1 - crouchTimer / crouchDuration, 0, 1);
        turnWeight = 0;
        return {
          clip: crouchClip,
          phase: u,
          weight: Math.sin(Math.PI * u) * T.crouchMaxWeight,
          turning: false,
        };
      }

      if (!I.crouched && I.wishing && I.orientToTravel && I.moveYaw !== undefined && I.speed >= T.pivotMinSpeed && pivotTimer <= 0 && pivotCooldown <= 0) {
        const diff = wrapAngle(I.moveYaw - I.bodyYaw);
        if (Math.abs(diff) >= T.pivotAngleRad) {
          pivotClip = diff >= 0 ? 'turn180_l' : 'turn180_r';
          pivotTimer = T.pivotDuration;
          pivotCooldown = T.pivotCooldown;
          stopTimer = startTimer = 0;
          stopClip = startClip = null;
        }
      }

      if (pivotTimer > 0 && pivotClip) {
        if (!I.wishing || I.crouched) {
          pivotTimer = 0;
          pivotClip = null;
        } else {
          pivotTimer = Math.max(0, pivotTimer - I.dt);
          const u = clamp(1 - pivotTimer / T.pivotDuration, 0, 1);
          turnWeight = 0;
          return {
            clip: pivotClip,
            phase: u * T.pivotClipWindow,
            weight: Math.sin(Math.PI * u) * T.pivotMaxWeight,
            turning: true,
          };
        }
      }

      const backward = I.useRiflePack && !I.orientToTravel && I.moveYaw !== undefined && Math.abs(wrapAngle(I.moveYaw - I.bodyYaw)) > 2.15;
      if (I.wishing) {
        stopTimer = 0;
        stopClip = null;
        if (!I.crouched && idleTime >= T.startIdleSeconds && I.speed < 1.8 && Math.abs(yawRate) < 2.2) {
          startClip = I.useRiflePack ? 'rifle_start_F' : 'walkStart';
          startTimer = T.startDuration;
        }
        idleTime = 0;
        if (!I.crouched && I.speed >= T.walkMemorySpeed) peakSpeed = Math.max(peakSpeed, I.speed);
      } else {
        startTimer = 0;
        startClip = null;
        if (I.speed < 0.14) idleTime += I.dt;
        if (!I.crouched && stopTimer <= 0 && peakSpeed >= T.stopTriggerPeak && I.speed <= T.stopTriggerBelow) {
          stopClip = I.useRiflePack ? (backward ? 'rifle_back_run_stop' : 'rifle_stop_F') : 'runStop';
          stopDuration = T.stopDuration;
          stopWeight = T.stopMaxWeight;
          stopWindow = T.stopClipWindow;
          stopTimer = stopDuration;
          peakSpeed = 0;
        } else if (!I.crouched && stopTimer <= 0 && peakSpeed >= T.walkMemorySpeed && peakSpeed < T.stopTriggerPeak && I.speed <= T.walkStopBelow) {
          stopClip = I.useRiflePack ? (backward ? 'rifle_back_walk_stop' : 'rifle_walk_stop') : 'walkStop';
          stopDuration = T.walkStopDuration;
          stopWeight = T.walkStopMaxWeight;
          stopWindow = T.walkStopClipWindow;
          stopTimer = stopDuration;
          peakSpeed = 0;
        } else if (I.speed < 0.1) {
          peakSpeed = 0;
        }
      }

      if (startTimer > 0 && startClip) {
        if (Math.abs(yawRate) > 3.2) {
          startTimer = 0;
          startClip = null;
        } else {
          startTimer = Math.max(0, startTimer - I.dt);
          const u = clamp(1 - startTimer / T.startDuration, 0, 1);
          turnWeight = 0;
          return {
            clip: startClip,
            phase: u * T.startClipWindow,
            weight: Math.sin(Math.PI * u) * T.startMaxWeight,
            turning: false,
          };
        }
      }

      if (stopTimer > 0 && stopClip) {
        stopTimer = Math.max(0, stopTimer - I.dt);
        const u = clamp(1 - stopTimer / stopDuration, 0, 1);
        turnWeight = 0;
        return {
          clip: stopClip,
          phase: u * stopWindow,
          weight: Math.sin(Math.PI * u) * stopWeight,
          turning: false,
        };
      }

      const absRate = Math.abs(yawRate);
      if (I.speed < T.turnMaxSpeed && absRate > T.turnMinYawRate) {
        const left = yawRate > 0;
        const nextClip = I.crouched
          ? (I.useRiflePack
            ? (left ? 'rifle_crouch_turn90_l' : 'rifle_crouch_turn90_r')
            : (left ? 'crouch_turn90_l' : 'crouch_turn90_r'))
          : I.useRiflePack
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
