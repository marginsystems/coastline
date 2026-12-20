import { trafficPolicy } from './traffic-network.ts';
import { M } from '../dmath.ts';
import { clamp } from '../math.ts';
import { CITIZEN_DRIVE, computeRouteDriveCommand, type CitizenDriveBody } from './citizen-drive.ts';
import type { PolicyDriveDecision } from './citizen-driver-policy.ts';
import type { CitizenObserveAgent, CitizenVehicleObservation } from './citizen-sensors.ts';
import { sampleRoutePose, type RoutePolyline } from './citizens.ts';
import { paved, projectedHit, trafficPace, TRAFFIC_PLAN as P, type TrafficContext } from './road-users.ts';
import { VEHICLES } from './vehicle-contact.ts';

const PATH = { mergeRoom: 6, maxSpan: 40, transition: 9, ramp: CITIZEN_DRIVE.minLookahead, setupTolerance: 0.65 } as const;

function offsetAt(entry: number, side: number, distance: number) {
  const t = clamp(distance / PATH.transition, 0, 1);
  const ramp = clamp(distance / PATH.ramp, 0, 1);
  return (entry + (side - entry) * t * t * (3 - 2 * t)) * ramp * (2 - ramp);
}

export interface Pass {
  pace?: number;
  entry?: number;
  side: number;
  end: number;
  setup: number;
  reversing: boolean;
}

type Driver = CitizenObserveAgent & CitizenDriveBody & { pass?: Pass };

export function maneuver(a: Driver, route: RoutePolyline, obs: CitizenVehicleObservation, ctx: TrafficContext,
  speed: number, max: number, brake: number): PolicyDriveDecision | { queueLimit: number } | { shortRoute: true } | null {
  const shape = VEHICLES.sedan;
  const dir = a.routeDirection;
  const s = a.routeS * dir;
  if (!a.pass && !obs.leadStopped && !ctx.users.some(b => b.priority)) return null;
  const pose = sampleRoutePose(route, a.routeS, dir);
  const nearby = ctx.users.filter(b => b.id !== a.id);
  const corridor = (side: number, start: number, end: number, yielding: boolean, entry?: number, pace: number = P.passSpeed): boolean => {
    for (let u = start; u <= end + 1; u++) {
      const p = sampleRoutePose(route, u * dir, dir);
      const t = clamp((u - start) / (yielding ? 5 : 7), 0, 1);
      const shift = entry === undefined ? side * t * (2 - t) : offsetAt(entry, side, u - start);
      const x = p.x - p.tz * shift, z = p.z + p.tx * shift;
      if (!paved(ctx.world, x, z, shape.halfWidth + P.clearance)) return false;
      for (const b of nearby) {
        if (projectedHit(x, z, p.yaw, shape, b, 0, P.clearance)) return false;
        if (b.speed && M.cos((b.yaw ?? 0) - p.yaw) < -0.4) {
          const ahead = (b.x - x) * p.tx + (b.z - z) * p.tz;
          if (ahead > 0 && ahead < P.horizon * b.speed + 6 && projectedHit(x, z, p.yaw, shape, b, ahead / b.speed, P.clearance)) return false;
        }
        if ((b.speed || b.vx || b.vz) && projectedHit(x, z, p.yaw, shape, b, Math.min(P.horizon, (u - start) / pace), P.clearance)) return false;
      }
    }
    return true;
  };
  const drive = (side: number, pace: number, reverse = false): PolicyDriveDecision => {
    const steering = computeRouteDriveCommand({ ...a, speed: 0, bypassOffset: side }, route, pace, max);
    const safe = Math.abs(trafficPace(a, shape, nearby, brake, reverse ? -pace : pace, a.id));
    const stop = safe < 0.1 || obs.redLightStop || speed < 0.1 || obs.pedHazardGap < 4;
    const cmd = reverse
      ? { gear: -1 as const, steer: 0, brake: stop ? 1 : 0, throttle: stop ? 0 : safe / max }
      : { ...steering, brake: stop ? 1 : steering.brake, throttle: stop ? 0 : Math.min(steering.throttle, safe / max) };
    return { cmd, paceLimit: stop ? 0 : Math.min(safe, pace), shortLookahead: true, wantBypass: side, emergencyStop: stop, blocked: stop, byPlayerOrDynamic: obs.byPlayerOrDynamic };
  };
  if (a.pass && (a.shoveTimer > 0 || Math.abs(s - a.pass.end) > PATH.maxSpan)) a.pass = undefined;
  if (a.pass && s >= a.pass.end) {
    if (!corridor(0, s, s + PATH.mergeRoom, false)) return drive(a.pass.side, 0);
    a.pass = undefined;
  }
  if (!a.pass) {
    let blocker: (typeof nearby)[number] | undefined;
    let nearest = Infinity, lateral = 0, yieldNow = false;
    for (const b of nearby) {
      const dx = b.x - pose.x, dz = b.z - pose.z;
      const along = dx * pose.tx + dz * pose.tz;
      const side = dz * pose.tx - dx * pose.tz;
      if (b.priority && along < -3 && along > -P.sirenReach && Math.abs(side) < 2.5 &&
        M.cos((b.yaw ?? 0) - pose.yaw) > 0.6 && (b.speed ?? 0) > a.speed) yieldNow = true;
      if (along < 1 || along > 24 || Math.abs(side) > 2.2 || along >= nearest) continue;
      blocker = b;
      nearest = along;
      lateral = side;
      if (b.pedestrian || b.speed === undefined || Math.abs(b.speed) > P.stopped) {
        lateral = Infinity;
      }
    }
    if (yieldNow && !obs.redLightStop && obs.centerGap > 8 && corridor(P.yieldShift, s, s + 9, true)) {
      return drive(P.yieldShift, Math.min(speed, P.passSpeed));
    }
    if (!Number.isFinite(lateral) || !Number.isFinite(nearest) || obs.redLightStop || obs.pedHazardGap < 8) return null;
    const queued = blocker && (blocker.priority || blocker.id !== undefined) && !blocker.parked && !obs.leadWrecked;
    if (queued && blocker) {
      const map = ctx.world?.map;
      const lead = blocker;
      let separation = Infinity;
      for (const b of nearby) {
        if (b !== lead && !b.parked && !b.pedestrian) separation = Math.min(separation, M.hypot(b.x - lead.x, b.z - lead.z));
      }
      const junction = map ? Math.max(Math.min(...map.avenues.map(x => Math.abs(x - lead.x))),
        Math.min(...map.streets.map(z => Math.abs(z - lead.z)))) : Infinity;
      if (!trafficPolicy.overtake(a.blockedSeconds, separation, junction, a.speed)) {
        const gap = Math.max(0, Math.min(obs.centerGap, nearest - shape.halfLength - (lead.halfLength ?? shape.halfLength)));
        return { queueLimit: Math.sqrt(2 * brake * gap) };
      }
    }
    if (a.blockedSeconds < P.wait || a.speed > 1) {
      const distance = Math.max(0, nearest - P.setup);
      if (ctx.lab && blocker?.labPlayer && distance < PATH.setupTolerance && a.speed < 1) return drive(0, 0);
      return drive(0, Math.min(speed, Math.sqrt(brake * distance)));
    }
    let end = s + nearest + P.returnGap;
    const setup = Math.min(s, s + nearest - P.setup);
    if (setup * dir < 0 || setup * dir > route.totalMetres || end * dir < 0 || end * dir > route.totalMetres) return { shortRoute: true };
    if (queued) {
      const limit = Math.min(setup + PATH.maxSpan, dir > 0 ? route.totalMetres : 0);
      while (end + PATH.mergeRoom <= limit && !corridor(0, end, end + PATH.mergeRoom, false)) end++;
      if (end + PATH.mergeRoom > limit) return drive(0, 0);
    }
    const first = lateral >= 0 ? -P.passOffset : P.passOffset;
    const choices = blocker?.labPlayer && ctx.driver === a
      ? ctx.lab?.rank(lateral, nearest, M.cos((blocker.yaw ?? pose.yaw) - pose.yaw))
      : undefined;
    const candidates = choices ?? [first, -first].map(side => ({ side, entry: side, pace: P.passSpeed }));
    for (const candidate of candidates) {
      const { side, entry, pace } = candidate;
      if (!corridor(side, setup, end + 3, false, choices ? entry : undefined, pace)) continue;
      a.pass = { side, end, setup, reversing: setup < s - 0.2 };
      if ('features' in candidate && ctx.driver && blocker) {
        a.pass.pace = pace;
        a.pass.entry = entry;
        ctx.lab?.begin(ctx.driver, candidate, blocker, pose.tx, pose.tz);
      }
      break;
    }
  }
  if (!a.pass) return drive(0, 0);
  const plan = a.pass;
  if (plan.reversing && s > plan.setup + 0.1) {
    if (!paved(ctx.world, a.x - pose.tx * 3, a.z - pose.tz * 3, shape.halfWidth)) return drive(0, 0);
    return drive(0, P.reverseSpeed, true);
  }
  plan.reversing = false;
  const target = plan.entry === undefined ? plan.side : offsetAt(plan.entry, plan.side, s - plan.setup + CITIZEN_DRIVE.minLookahead);
  return drive(target, Math.min(plan.pace ?? P.passSpeed, speed));
}
