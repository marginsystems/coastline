import type * as THREE from 'three';
import { CRASH } from '../../sim/crash-injury.ts';
import { smoothstep } from '../../sim/math.ts';
import type { Physics } from '../../sim/physics.ts';
import { MOVE, type PlayerState, type RagdollState } from '../../sim/player.ts';
import type { GroundProbe } from './foot-plant.ts';
import type { ArmsBySide } from './ik.ts';
import { createRagdollPhysics, type ObstacleProbe } from './ragdoll-physics.ts';

const FALL = {
  settle: 0.42,
} as const;

export function recoveryWeight(p: PlayerState, rd: RagdollState) {
  const span = rd.ejected ? CRASH.rise : MOVE.fallRise;
  const still = rd.ejected ? CRASH.still : MOVE.fallStillSpeed;
  return p.alive && p.grounded && rd.elapsed > FALL.settle && Math.hypot(p.vx, p.vz) < still
    ? 1 - smoothstep(0, span, rd.timer) : 0;
}

export interface FallPoseController {
  (root: THREE.Object3D, p: PlayerState, ground: GroundProbe | null, dt: number, obstacle?: ObstacleProbe | null, physics?: Physics | null, alpha?: number, simPlayer?: PlayerState): void;
  dispose(): void;
}

export function createFallPose(model: THREE.Object3D, arms: ArmsBySide | null): FallPoseController {
  const sim = createRagdollPhysics(model, arms);
  const fn = ((root: THREE.Object3D, p: PlayerState, ground: GroundProbe | null, dt: number, obstacle: ObstacleProbe | null = null, physics: Physics | null = null, alpha = 1, simPlayer?: PlayerState) => {
    const rd = p.ragdoll;
    if (!rd) {
      sim.reset();
      sim.observeSeat(p);
      return;
    }
    const weight = 1 - recoveryWeight(p, rd);
    if (weight <= 0.001) return;
    sim.step(root, p, rd, weight, ground, obstacle, dt, physics, alpha, simPlayer);
  }) as FallPoseController;
  fn.dispose = () => sim.dispose();
  return fn;
}
