import { DT } from '../../sim/clock.ts';
import { lerp } from '../../sim/math.ts';
import { MOVE, type PlayerState } from '../../sim/player.ts';

const LIMIT = { step: MOVE.sprintSpeed * DT * 1.5, grade: 0.065 } as const;

function walking(p: PlayerState) {
  return p.mode.kind === 'on-foot' && p.alive && !p.ragdoll && !p.platform && !p.mantle && !p.sliding
    && !p.swimming && p.chute === 'none' && !p.recovery && p.grounded && !p.jumpEvent && !p.landSpeed;
}

export function createFootFrame() {
  let preview: PlayerState | undefined, last: PlayerState | undefined;
  let x = 0, y = 0, z = 0;
  return {
    capture(p: PlayerState) {
      last = walking(p) ? p : undefined;
      x = p.x;
      y = p.y;
      z = p.z;
    },
    sample(p: PlayerState, alpha: number) {
      if (p !== last || !walking(p) || Math.hypot(x - p.x, z - p.z) > LIMIT.step || Math.abs(y - p.y) > LIMIT.grade) return p;
      preview = preview ? Object.assign(preview, p) : { ...p };
      preview.x = lerp(x, p.x, alpha);
      preview.y = lerp(y, p.y, alpha);
      preview.z = lerp(z, p.z, alpha);
      return preview;
    },
  };
}
