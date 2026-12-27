import { rayHitsCylinder } from '../../../sim/combat.ts';
import { smoothstep } from '../../../sim/math.ts';
import type { Vec3 } from '../../../sim/vec.ts';
import { TOWN, type PedestrianBody } from '../../../sim/world/town.ts';
import { CITIZEN_SHOT } from './citizen-activity-queries.ts';
import type { CoastalPose } from './coastal-people.ts';

const RESPONSE = { impulse: 1.65, radius: 0.28, seated: 1.04, peak: 0.105, release: 0.52 } as const;

type Visible = { pose: Vec3; key: number; person?: PedestrianBody; seated: boolean };

export function createPedestrianImpact() {
  const candidates: Visible[] = [];
  const reactions = new Map<number, number>();
  let now = 0;
  return {
    begin(seconds: number) {
      now = seconds;
      candidates.length = 0;
      for (const [key, start] of reactions) if (now - start >= RESPONSE.release || now < start) reactions.delete(key);
    },
    observe(key: number, pose: CoastalPose, seated: boolean, person?: PedestrianBody) {
      candidates.push({ key, pose: person ?? { x: pose.x, y: pose.y, z: pose.z }, person, seated });
      const start = reactions.get(key);
      if (start === undefined) return 0;
      return smoothstep(0, RESPONSE.peak, now - start) * (1 - smoothstep(RESPONSE.peak, RESPONSE.release, now - start));
    },
    hit(origin: Vec3, direction: Vec3, limit: number, alive?: (key: number) => boolean) {
      let nearest: Visible | undefined;
      let distance = limit;
      for (const candidate of candidates) {
        if (alive && !alive(candidate.key)) continue;
        const prone = (candidate.person?.down ?? 0) > 0;
        const { x, y, z } = candidate.pose;
        const height = prone ? CITIZEN_SHOT.proneHeight : candidate.seated ? RESPONSE.seated : TOWN.pedHeight;
        const hit = rayHitsCylinder(origin, direction, distance, x, y, z, height, prone ? CITIZEN_SHOT.proneRadius : RESPONSE.radius);
        if (!hit || hit.t >= distance) continue;
        distance = hit.t;
        nearest = candidate;
      }
      if (!nearest) return null;
      const ped = nearest.person;
      if (!reactions.has(nearest.key)) reactions.set(nearest.key, now);
      if (ped && ped.grace <= 0) {
        ped.down = TOWN.fallSeconds;
        ped.grace = ped.down + TOWN.recoverGrace;
        ped.walking = ped.waiting = false;
        ped.vx = direction.x * RESPONSE.impulse;
        ped.vz = direction.z * RESPONSE.impulse;
        ped.yaw = Math.atan2(-direction.x, -direction.z);
      }
      return {
        pedestrian: true, destroyed: false, index: nearest.key,
        x: origin.x + distance * direction.x, y: origin.y + distance * direction.y, z: origin.z + distance * direction.z,
      };
    },
  };
}
