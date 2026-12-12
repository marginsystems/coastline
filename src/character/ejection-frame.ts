import { DT } from '../../sim/clock.ts';
import { lerp, wrapAngle } from '../../sim/math.ts';
import { MOVE, ragdollTravel, type PlayerState, type RagdollState } from '../../sim/player.ts';

export function createEjectionFrame() {
  let tracked: RagdollState | null = null;
  let preview: PlayerState | null = null;
  let previous: PlayerState | null = null;

  function copy(to: PlayerState | null, from: PlayerState, fall: RagdollState): PlayerState {
    if (!to?.ragdoll) return { ...from, ragdoll: { ...fall } };
    const pose = Object.assign(to.ragdoll, fall);
    Object.assign(to, from);
    to.ragdoll = pose;
    return to;
  }

  return {
    capture(p: PlayerState) {
      const fall = p.ragdoll;
      if (!fall?.ejected) {
        tracked = previous = preview = null;
        return;
      }
      if (tracked !== fall) preview = null;
      tracked = fall;
      previous = copy(previous, p, fall);
    },
    sample(p: PlayerState, alpha: number): PlayerState {
      const fall = p.ragdoll;
      if (!fall?.ejected) return p;
      if (tracked !== fall) {
        tracked = fall;
        previous = preview = null;
      }
      preview = copy(preview, p, fall);
      const pose = preview.ragdoll;
      const start = previous?.ragdoll;
      if (!pose || !previous || !start) {
        if (fall.elapsed === 0) {
          const before = DT * (1 - alpha);
          const { vx, vz } = ragdollTravel(p, DT);
          preview.x -= vx * before;
          preview.z -= vz * before;
          preview.y -= (p.vy - MOVE.gravity * DT) * before;
        }
        return preview;
      }
      for (const key of ['x', 'y', 'z', 'vx', 'vy', 'vz'] as const) preview[key] = lerp(previous[key], p[key], alpha);
      for (const key of ['elapsed', 'timer', 'pitch', 'spin'] as const) pose[key] = lerp(start[key], fall[key], alpha);
      pose.roll = wrapAngle(start.roll + wrapAngle(fall.roll - start.roll) * alpha);
      preview.grounded = alpha < 1 ? previous.grounded : p.grounded;
      return preview;
    },
  };
}
