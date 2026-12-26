import type { ExhaustPose } from '../../fx/near-exhaust.ts';
import type { SplitWheel } from './fleet-wheels.ts';

type WheelPart = Pick<SplitWheel, 'cx' | 'cz' | 'front'>;

function wheelCentre(parts: readonly WheelPart[], front: boolean, side: number) {
  let width = 0, z = 0, count = 0;
  for (const part of parts) {
    if (part.front !== front || Math.sign(part.cx) !== side || Math.sign(part.cz) !== (front ? 1 : -1)) continue;
    if (!Number.isFinite(part.cx) || !Number.isFinite(part.cz)) continue;
    width += Math.abs(part.cx);
    z += part.cz;
    count++;
  }
  return count ? { width: width / count, z: z / count } : undefined;
}

export function measureTrafficAxle(parts: readonly WheelPart[]): ExhaustPose['axle'] {
  const fl = wheelCentre(parts, true, -1), fr = wheelCentre(parts, true, 1);
  const rl = wheelCentre(parts, false, -1), rr = wheelCentre(parts, false, 1);
  if (!fl || !fr || !rl || !rr) return undefined;
  return {
    halfTrack: (fl.width + fr.width + rl.width + rr.width) / 4,
    rear: (rl.z + rr.z) / 2,
    front: (fl.z + fr.z) / 2,
  };
}
