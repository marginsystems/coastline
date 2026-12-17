import type * as THREE from 'three';
import { smoothstep } from '../../../sim/math.ts';
import type { Physics } from '../../../sim/physics.ts';
import { createPlayerState, type PlayerState, type RagdollState } from '../../../sim/player.ts';
import type { GroundProbe } from '../../character/foot-plant.ts';
import type { ArmsBySide } from '../../character/ik.ts';
import { createRagdollPhysics } from '../../character/ragdoll-physics.ts';

export const PED_RAGDOLL = {
  maxActive: 6,
  recoverFadeSeconds: 0.55,
  groundTouchSlop: 0.1,
  groundSpeedLimit: 0.9,
} as const;

export interface PedestrianFallState {
  readonly vx: number;
  readonly vy: number;
  readonly vz: number;
  readonly spin: number;
  readonly down: number;
  readonly duration: number;
  readonly groundY: number;
}

export interface PedestrianRagdollController {
  readonly active: boolean;
  step(
    root: THREE.Object3D,
    x: number,
    y: number,
    z: number,
    yaw: number,
    seed: number,
    fall: PedestrianFallState,
    dt: number,
    ground: GroundProbe | null,
    physics: Physics | null,
  ): number;
  reset(): void;
  dispose(): void;
}

export function pedestrianRagdollWeight(down: number): number {
  if (down <= 0) return 0;
  return smoothstep(0, PED_RAGDOLL.recoverFadeSeconds, down);
}

export function createPedestrianRagdoll(
  model: THREE.Object3D,
  arms: ArmsBySide | null,
): PedestrianRagdollController {
  const sim = createRagdollPhysics(model, arms);
  const proxy: PlayerState = createPlayerState(0, 0, 0, 0);
  let activeRd: RagdollState | null = null;
  let activeSeed: number | null = null;
  let lastDown = 0;

  const reset = (): void => {
    if (activeRd !== null || activeSeed !== null) {
      activeRd = null;
      activeSeed = null;
      lastDown = 0;
      sim.reset();
    }
  };

  return {
    get active() {
      return activeRd !== null;
    },
    step(root, x, y, z, yaw, seed, fall, dt, ground, physics) {
      const weight = pedestrianRagdollWeight(fall.down);
      if (weight <= 0.001) {
        reset();
        return 0;
      }
      const freshHit = activeRd === null || activeSeed !== seed || fall.down > lastDown + 0.15;
      if (freshHit) {
        activeSeed = seed;
        activeRd = {
          timer: fall.down,
          elapsed: Math.max(0, fall.duration - fall.down),
          pitch: 0,
          roll: 0,
          spin: fall.spin,
          ejected: false,
        };
      }
      const rd = activeRd;
      if (!rd) return 0;
      rd.timer = fall.down;
      rd.elapsed = Math.max(0, fall.duration - fall.down);
      rd.spin = fall.spin;
      lastDown = fall.down;

      proxy.x = x;
      proxy.y = y;
      proxy.z = z;
      proxy.vx = fall.vx;
      proxy.vy = fall.vy;
      proxy.vz = fall.vz;
      proxy.yaw = yaw;
      proxy.grounded = y <= fall.groundY + PED_RAGDOLL.groundTouchSlop && Math.abs(fall.vy) < PED_RAGDOLL.groundSpeedLimit;
      proxy.ragdoll = rd;

      const probe: GroundProbe = ground ?? (() => fall.groundY);
      sim.step(root, proxy, rd, weight, probe, null, dt, physics);
      return weight;
    },
    reset,
    dispose() {
      activeRd = null;
      activeSeed = null;
      lastDown = 0;
      sim.dispose();
    },
  };
}
