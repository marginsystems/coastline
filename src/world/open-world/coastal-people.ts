import { lerp } from '../../../sim/math.ts';
import { smoothTurnPose } from '../../../sim/world/npc-motion.ts';
import { beachHeightAt, sandStartAt, shoreAt, surfaceAt, type World } from '../../../sim/world/world.ts';
import { seededRandom } from '../random.ts';
import { coveBeachAccess, publicBeachAccess } from './beachfront.ts';

const VISITORS = {
  sites: [[-401, 0.66], [-342, 0.62], [84, 0.49], [129, 0.61], [188, 0.52], [229, 0.64], [465, 0.56], [520, 0.66], [886, 0.63], [969, 0.56]],
  pairOffset: 2.45,
  vergeBuffer: 9,
  tideBuffer: 9,
  surfaceLift: 0.023,
  towelGradeSample: 0.47,
  seatedOffset: 0.36,
  walkRange: [12, 24],
  walkers: [3, 7, 15, 22, 29],
  speed: [0.73, 1.23],
  beachReach: [62, 108],
  balconyReach: [32, 68],
  daytime: 0.33,
  maxTowelRain: 0.6,
  maxWalkRain: 0.84,
  turnTime: 1.45,
  beachTurnRadius: 1.05,
  stepSpeed: 0.82,
  doorwayInside: -0.29,
  clearRail: 0.34,
  waitSeconds: [13, 25],
  indoorsSeconds: [19, 42],
  colour: [0x5f8c9d, 0xa66f5e, 0xd4b894, 0x7b896d, 0xc2b493],
} as const;

export const strollingWeather = (day: number, rain: number) => day >= VISITORS.daytime && rain <= VISITORS.maxWalkRain;

export interface CoastalPose {
  x: number; y: number; z: number; yaw: number; stride: number; walking: boolean; waiting: boolean;
  speed?: number; turnRate?: number; lookYaw?: number; talking?: number;
}

export interface BalconyDoor {
  readonly x: number; readonly y: number; readonly z: number; readonly yaw: number;
  readonly depth: number; readonly seed: number;
}

export interface BeachTowel {
  readonly x: number; readonly y: number; readonly z: number; readonly yaw: number;
  readonly tint: number; readonly seed: number;
  readonly gradeX: number; readonly gradeZ: number;
}

interface Walker {
  readonly x: number; readonly z: number; readonly span: number; readonly speed: number; readonly seed: number; readonly phase: number;
}

export type CoastalVisitor = (pose: CoastalPose, seed: number, style: 'street' | 'beach' | 'seated' | 'balcony', key: number) => void;

export function balconyPose(door: BalconyDoor, seconds: number, out: CoastalPose): boolean {
  const random = seededRandom(door.seed);
  const pause = lerp(...VISITORS.waitSeconds, random());
  const indoors = lerp(...VISITORS.indoorsSeconds, random());
  const outer = door.depth - VISITORS.clearRail;
  const walk = (outer - VISITORS.doorwayInside) / VISITORS.stepSpeed;
  const turn = VISITORS.turnTime;
  const interval = indoors + pause + turn + walk * 2;
  const time = (seconds + random() * interval) % interval;
  if (time >= pause + turn + walk * 2) return false;
  if (time < walk) {
    const depth = VISITORS.doorwayInside + time * VISITORS.stepSpeed;
    out.x = door.x + Math.sin(door.yaw) * depth;
    out.y = door.y;
    out.z = door.z + Math.cos(door.yaw) * depth;
    out.yaw = door.yaw;
    out.turnRate = 0;
    out.speed = VISITORS.stepSpeed;
    out.stride = time * VISITORS.stepSpeed;
    out.walking = true;
    out.waiting = false;
    return true;
  }
  if (time < walk + pause) {
    out.x = door.x + Math.sin(door.yaw) * outer;
    out.y = door.y;
    out.z = door.z + Math.cos(door.yaw) * outer;
    out.yaw = door.yaw;
    out.turnRate = 0;
    out.speed = 0;
    out.stride = walk * VISITORS.stepSpeed;
    out.walking = false;
    out.waiting = true;
    return true;
  }
  if (time < walk + pause + turn) {
    const sample = smoothTurnPose(door.yaw, Math.PI, time - walk - pause, turn);
    out.x = door.x + Math.sin(door.yaw) * outer;
    out.y = door.y;
    out.z = door.z + Math.cos(door.yaw) * outer;
    out.yaw = sample.yaw;
    out.turnRate = sample.turnRate;
    out.speed = 0;
    out.stride = walk * VISITORS.stepSpeed + sample.pivotStride;
    out.walking = sample.pivoting;
    out.waiting = !sample.pivoting;
    return true;
  }
  const back = time - walk - pause - turn;
  const depth = Math.max(VISITORS.doorwayInside, outer - back * VISITORS.stepSpeed);
  out.x = door.x + Math.sin(door.yaw) * depth;
  out.y = door.y;
  out.z = door.z + Math.cos(door.yaw) * depth;
  out.yaw = door.yaw + Math.PI;
  out.turnRate = 0;
  out.speed = VISITORS.stepSpeed;
  out.stride = (walk + back) * VISITORS.stepSpeed + smoothTurnPose(door.yaw, Math.PI, turn, turn).pivotStride;
  out.walking = true;
  out.waiting = false;
  return true;
}

export function buildCoastalPeople(world: World, balconies: readonly BalconyDoor[]) {
  const random = seededRandom(world.map.seed ^ 0x541d);
  const paths = [...coveBeachAccess(world), ...publicBeachAccess(world)];
  const clear = (x: number, z: number): boolean =>
    z > sandStartAt(world, x) + VISITORS.vergeBuffer && z < shoreAt(world.map, x) - VISITORS.tideBuffer
    && surfaceAt(world, x, z) === 'sand'
    && !world.blocks.some((b) => x > b.minX - 3 && x < b.maxX + 3 && z > b.minZ - 3 && z < b.maxZ + 3)
    && !world.ramps.some((r) => Math.hypot(r.x - x, r.z - z) < Math.max(r.length, r.width) + 3)
    && !paths.some((p) => Math.abs(p.x - x) < p.width / 2 + 2 && z > p.from - 2 && z < p.to + 2);
  const pose: CoastalPose = { x: 0, y: 0, z: 0, yaw: 0, stride: 0, walking: false, waiting: false };
  const towels: BeachTowel[] = [];
  const walkers: Walker[] = [];
  for (const [index, [site, fromRoad]] of VISITORS.sites.entries()) {
    const shore = shoreAt(world.map, site), verge = sandStartAt(world, site);
    const z = lerp(verge, shore, fromRoad);
    const persons = index % 3 === 0 ? 1 : 2;
    for (let i = 0; i < persons; i++) {
      const x = site + i * VISITORS.pairOffset;
      const at = z + (random() - 0.5) * 1.7;
      if (!clear(x, at)) continue;
      const reach = VISITORS.towelGradeSample;
      const gradeX = (beachHeightAt(world, x + reach, at) - beachHeightAt(world, x - reach, at)) / (reach * 2);
      const gradeZ = (beachHeightAt(world, x, at + reach) - beachHeightAt(world, x, at - reach)) / (reach * 2);
      towels.push({ x, y: beachHeightAt(world, x, at) - VISITORS.surfaceLift, z: at, yaw: (random() - 0.5) * 1.65, gradeX, gradeZ,
        tint: VISITORS.colour[(index + 2 * i) % VISITORS.colour.length] ?? VISITORS.colour[0],
        seed: 100 + index * 2 + i });
    }
    const span = lerp(...VISITORS.walkRange, random());
    const x = site + (index % 2 === 0 ? -18 : 14);
    const walkZ = Math.min(shoreAt(world.map, x + span), shoreAt(world.map, x - span), shore) - 15;
    const steps = 8;
    if (!Array.from({ length: steps + 1 }, (_, step) => lerp(x - span, x + span, step / steps)).every((at) => clear(at, walkZ))) continue;
    walkers.push({ x, z: walkZ, span, speed: lerp(...VISITORS.speed, random()), phase: random() * 60,
      seed: VISITORS.walkers[index % VISITORS.walkers.length] ?? VISITORS.walkers[0] });
  }
  return {
    towels,
    maxVisitors: towels.length + walkers.length + balconies.length,
    visit(x: number, z: number, seconds: number, detail: number, day: number, rain: number, offer: CoastalVisitor) {
      const high = detail >= 70 ? 1 : 0;
      const beachLimit = VISITORS.beachReach[high] ** 2, balconyLimit = VISITORS.balconyReach[high] ** 2;
      for (const [index, door] of balconies.entries()) {
        if ((door.x - x) ** 2 + (door.z - z) ** 2 >= balconyLimit) continue;
        if (balconyPose(door, seconds, pose)) offer(pose, door.seed, 'balcony', index);
      }
      if (!strollingWeather(day, rain)) return;
      const towelKey = balconies.length, walkerKey = towelKey + towels.length;
      if (rain <= VISITORS.maxTowelRain) for (const [index, towel] of towels.entries()) {
        if ((towel.x - x) ** 2 + (towel.z - z) ** 2 >= beachLimit) continue;
        const offset = VISITORS.seatedOffset;
        pose.x = towel.x - Math.sin(towel.yaw) * offset;
        pose.z = towel.z - Math.cos(towel.yaw) * offset;
        pose.y = towel.y + (pose.x - towel.x) * towel.gradeX + (pose.z - towel.z) * towel.gradeZ + 0.035;
        pose.yaw = towel.yaw;
        pose.speed = 0;
        pose.turnRate = 0;
        pose.stride = 0;
        pose.walking = false;
        pose.waiting = true;
        offer(pose, towel.seed, 'seated', towelKey + index);
      }
      for (const [index, walker] of walkers.entries()) {
        if (Math.abs(walker.x - x) > VISITORS.beachReach[high] + walker.span || (walker.z - z) ** 2 > beachLimit) continue;
        const radius = VISITORS.beachTurnRadius;
        const straightDist = Math.max(2, walker.span * 2 - radius * 2);
        const arcDist = Math.PI * radius;
        const legDist = straightDist + arcDist;
        const total = legDist * 2;
        const travel = (seconds * walker.speed + walker.phase * walker.speed) % total;
        const forward = travel < legDist;
        const at = travel % legDist;
        const sign = forward ? 1 : -1;
        let px: number;
        let pz: number;
        let yaw: number;
        let turnRate = 0;
        if (at <= straightDist) {
          px = walker.x + sign * (at - straightDist / 2);
          pz = walker.z + sign * radius;
          yaw = forward ? Math.PI / 2 : -Math.PI / 2;
        } else {
          const theta = (at - straightDist) / radius;
          px = walker.x + sign * (straightDist / 2 + Math.sin(theta) * radius);
          pz = walker.z + sign * Math.cos(theta) * radius;
          yaw = (forward ? Math.PI / 2 : -Math.PI / 2) + theta;
          turnRate = walker.speed / radius;
        }
        if ((px - x) ** 2 + (pz - z) ** 2 >= beachLimit) continue;
        pose.x = px;
        pose.z = pz;
        pose.y = beachHeightAt(world, px, pz) - VISITORS.surfaceLift;
        pose.yaw = yaw;
        pose.speed = walker.speed;
        pose.turnRate = turnRate;
        pose.stride = travel;
        pose.walking = true;
        pose.waiting = false;
        offer(pose, walker.seed, 'beach', walkerKey + index);
      }
    },
  };
}
