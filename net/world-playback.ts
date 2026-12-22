import { motionDiagnostics } from './motion-diagnostics.ts';
import { clamp, wrapAngle } from '../sim/math.ts';
import { CITIZEN_SYNC } from '../sim/world/citizen-sync.ts';
import type { ContactPose, TrafficPlayback } from './contact-playback.ts';
import { CITIZEN_WIRE, parkingKey, type OwaCitizensPacket } from './citizen-wire.ts';

export const CLOCK = { tick: 50, initial: 125, min: 80, max: 300, slew: 0.045, adjust: 0.005,
  reversalWindow: 4, walkerRadius: 0.16, minPath: 0.12, driftRatio: 0.42, history: 320, queue: 48, reset: 1500, maxCurve: 400, stale: 650, coast: 125, walkerCoast: 155,
  teleport: 12, tangent: 1.4, impact: 5, window: 100, band: 40, outlierRange: 120, percentile: 0.9, jitterAlpha: 0.06, smooth: 0.16, reserve: 15, catchup: 0.25, slow: 0.48, extreme: 140 } as const;
type Row = readonly number[];
type Sample = ContactPose & { ms: number; vx: number; vz: number; turn: number; flags: number; phase: number; aim?: Row };
type Frame = { ms: number; packet: OwaCitizensPacket; poses: Map<number, Sample> };
function sample(row: Row, ms: number, aim?: Row): Sample {
  const yaw = row[4] ?? 0, speed = row[5] ?? 0;
  return { ms, x: row[2] ?? 0, z: row[3] ?? 0, yaw, speed, steer: row[14] ?? 0, turn: row[15] ?? 0,
    vx: row[12] ?? speed * Math.sin(yaw), vz: row[13] ?? speed * Math.cos(yaw), flags: row[11] ?? 0, phase: row[1] ?? 0, aim };
}

function reconstruct(a: Sample, b: Sample | undefined, now: number): ContactPose {
  const driving = (a.flags & 1) !== 0;
  const span = b ? b.ms - a.ms : 0;
  if (b && span > 0 && span <= CLOCK.maxCurve && !((a.flags ^ b.flags) & 5) &&
      Math.hypot(b.x - a.x, b.z - a.z) < CLOCK.teleport && (a.phase === b.phase || driving)) {
    const t = clamp((now - a.ms) / span, 0, 1);
    const impact = Math.hypot(b.vx - a.vx, b.vz - a.vz) > CLOCK.impact;
    const curve = (p: number, q: number, v: number, w: number) => {
      const s = q - p;
      const limit = Math.abs(s) * CLOCK.tangent;
      const tangent = (u: number) => u * s <= 0 || impact ? s : clamp(u * span / 1000, -limit, limit);
      return p + t * s + t * (1 - t) * ((1 - t) * (tangent(v) - s) + t * (s - tangent(w)));
    };
    return { x: curve(a.x, b.x, a.vx, b.vx), z: curve(a.z, b.z, a.vz, b.vz),
      yaw: wrapAngle(a.yaw + wrapAngle(b.yaw - a.yaw) * t), speed: a.speed + (b.speed - a.speed) * t,
      steer: a.steer + (b.steer - a.steer) * t };
  }
  const dt = clamp(now - a.ms, 0, driving ? CLOCK.coast : CLOCK.walkerCoast) / 1000;
  const dx = (a.aim?.[1] ?? a.x) - a.x, dz = (a.aim?.[2] ?? a.z) - a.z;
  const distance = Math.hypot(dx, dz);
  const aligned = distance > 0 && dx * a.vx + dz * a.vz > 0;
  const turn = clamp(a.turn, -2, 2) * dt;
  const yaw = wrapAngle(a.yaw + turn);
  const step = aligned && !driving ? Math.min(dt, distance / Math.max(0.01, Math.hypot(a.vx, a.vz))) : dt;
  const steer = aligned ? clamp(wrapAngle(Math.atan2(dx, dz) - yaw), -0.15, 0.15) * step : 0;
  const angle = turn / 2 + steer;
  return { x: a.x + step * (a.vx * Math.cos(angle) + a.vz * Math.sin(angle)),
    z: a.z + step * (a.vz * Math.cos(angle) - a.vx * Math.sin(angle)), yaw, speed: a.speed, steer: a.steer };
}

export function createWorldPlayback() {
  const queue: Frame[] = [];
  const offsets: number[] = [];
  const rows = new Map<number, Row>();
  const walkers = new Map<number, Sample[]>();
  function stabilize(id: number, point: Sample) {
    if (point.flags & 1) {
      walkers.delete(id);
      return point;
    }
    const recent = walkers.get(id) ?? [];
    const previous = recent.at(-1);
    if (previous && (previous.phase !== point.phase || point.ms - previous.ms > CLOCK.maxCurve)) recent.length = 0;
    recent.push(point);
    if (recent.length > CLOCK.reversalWindow) recent.shift();
    walkers.set(id, recent);
    const first = recent[0];
    if (!first || recent.length < CLOCK.reversalWindow) return point;
    let length = 0, x = 0, z = 0, prev = first;
    for (const p of recent) {
      length += Math.hypot(p.x - prev.x, p.z - prev.z);
      x += p.x;
      z += p.z;
      prev = p;
    }
    const drift = Math.hypot(point.x - first.x, point.z - first.z);
    if (length < CLOCK.minPath || drift >= Math.min(CLOCK.walkerRadius, length * CLOCK.driftRatio)) return point;
    return { ...point, x: x / recent.length, z: z / recent.length, vx: 0, vz: 0, speed: 0, turn: 0 };
  }
  const history: { arrival: number; packet: OwaCitizensPacket; bytes: number; display?: { at: number; cursor: number; positions: number[][] } }[] = [];
  const diagnostics = motionDiagnostics<Sample>();
  let left: Frame | undefined;
  let cursor = 0, delay: number = CLOCK.initial, jitter = 0, last = -1, lastTick = -1, received = 0, previous = 0;
  let underruns = 0, frames = 0, duplicates = 0, offset = 0, recording = false;
  let epoch = 0;
  let rollback: { tick: number; packet: OwaCitizensPacket; arrival: number } | undefined;
  function clear() {
    epoch++;
    offsets.length = 0;
    diagnostics.clear();
    rollback = undefined;
    queue.length = 0;
    rows.clear();
    walkers.clear();
    left = undefined;
    last = lastTick = -1;
    delay = CLOCK.initial;
    history.length = jitter = frames = underruns = duplicates = cursor = 0;
  }
  function push(packet: OwaCitizensPacket, arrival: number, flush?: (packet: OwaCitizensPacket) => void, raw?: string) {
    const police = packet.police;
    const seq = police && typeof police === 'object' && 'sequence' in police ? police.sequence : undefined;
    const tick = packet.tick ?? (typeof seq === 'number' && Number.isSafeInteger(seq) && seq >= 0 ? seq : undefined);
    const resetStream = () => {
      for (const queued of queue) flush?.(queued.packet);
      clear();
    };
    if (tick === undefined) {
      if (last >= 0) resetStream();
      return false;
    }
    const ms = packet.simMs ?? tick * CLOCK.tick;
    let restarted = false;
    if (tick <= lastTick || ms <= last) {
      const backwards = tick < lastTick && ms < last;
      const first = rollback;
      const confirmed = first && tick > first.tick && (backwards || (tick === lastTick && packet.keyframe === false));
      if (confirmed || (backwards && (last - ms > CLOCK.reset || arrival - received > CLOCK.reset))) {
        resetStream();
        restarted = true;
        if (confirmed) push(first.packet.keyframe === false ? { ...first.packet, keyframe: true } : first.packet, first.arrival, flush);
      } else {
        if (backwards && !rollback) rollback = { tick, packet, arrival };
        duplicates++;
        return true;
      }
    }
    rollback = undefined;
    if (last < 0 && packet.keyframe === false && !restarted) return true;
    const prior = queue.at(-1) ?? left;
    const reset = last < 0 || ms - last > CLOCK.reset || arrival - received > CLOCK.reset || queue.length >= CLOCK.queue;
    if (reset) {
      for (const queued of queue) {
        flush?.(queued.packet);
      }
      queue.length = 0;
      left = undefined;
      previous = arrival;
      offset = arrival - ms;
      offsets.length = 0;
      offsets.push(offset);
      cursor = last < 0 ? ms - delay : Math.max(cursor, ms - delay);
    } else {
      jitter += (Math.abs((arrival - received) - (ms - last)) - jitter) * CLOCK.jitterAlpha;
      offsets.push(arrival - ms);
      if (offsets.length > CLOCK.window) offsets.shift();
      const floor = Math.min(...offsets);
      const peak = Math.max(...offsets);
      const ceiling = peak - floor > CLOCK.outlierRange
        ? offsets.slice().sort((a, b) => a - b)[Math.floor((offsets.length - 1) * CLOCK.percentile)] ?? peak
        : peak;
      const spread = ceiling - floor;
      offset = floor + spread * 0.5;
      const buffer = CLOCK.min + CLOCK.band * Math.round(spread / (2 * CLOCK.band));
      delay += (Math.min(buffer, CLOCK.max) - delay) * CLOCK.smooth;
    }
    received = arrival;
    last = ms;
    lastTick = tick;
    const poses = new Map<number, Sample>();
    if (packet.keyframe !== false) rows.clear();
    else {
      for (const id of packet.removals ?? []) rows.delete(id);
      for (const [id, p] of prior?.poses ?? []) {
        if (!rows.has(id)) continue;
        const stopped = (p.flags & 1) !== 0 && p.vx === 0 && p.vz === 0 && p.turn === 0;
        poses.set(id, stopped ? { ...p, ms } : p);
      }
    }
    const hints = new Map(packet.intent?.map(r => [r[0], r]));
    for (const row of packet.list) {
      const id = row[0];
      if (id === undefined || id < 0 || (!rows.has(id) && rows.size >= CITIZEN_SYNC.maxSnapCount)) continue;
      rows.set(id, row);
      const point = sample(row, ms, hints.get(id));
      if (recording) {
        const prev = diagnostics.previous(id);
        const horizon = prev && (prev.flags & 1) ? CLOCK.coast : CLOCK.walkerCoast;
        const expected = !reset && prev && ms - prev.ms <= horizon ? reconstruct(prev, undefined, ms) : undefined;
        diagnostics.sample(id, arrival, ms, row, point, expected);
      }
      poses.set(id, stabilize(id, point));
    }
    for (const id of walkers.keys()) if (!rows.has(id)) walkers.delete(id);
    for (const [id, x, z, yaw, speed, , , , vx, vz] of packet.ambulances ?? []) {
      if (id === undefined || x === undefined || z === undefined || yaw === undefined || speed === undefined) continue;
      poses.set(-1 - id, sample([id, 0, x, z, yaw, speed, 0, 0, 0, 0, 0, 1, vx ?? Math.sin(yaw) * speed, vz ?? Math.cos(yaw) * speed], ms));
    }
    for (const [id, x, z, yaw, vx, vz] of packet.displaced ?? []) {
      poses.set(parkingKey(id), sample([id, 0, x, z, yaw, Math.hypot(vx, vz), 0, 0, 0, 0, 0, 1, vx, vz], ms));
    }
    if (recording) {
      history.push({ arrival, packet, bytes: diagnostics.frame(arrival, rows, raw) });
      if (history.length > CLOCK.history) history.shift();
    }
    queue.push({ ms, packet: { ...packet, simMs: ms, list: [...rows.values()] }, poses });
    return true;
  }
  function advance(now: number, deliver: (packet: OwaCitizensPacket) => void) {
    if (last < 0) return;
    if (!left && last - cursor > CLOCK.max + delay) {
      cursor = last - 2 * delay;
      previous = now;
      offset = now - last + delay;
    }
    const elapsed = Math.max(0, now - previous);
    previous = Math.max(previous, now);
    const error = now - offset - delay - (cursor + elapsed);
    const remaining = last - cursor - elapsed;
    const speed = error > CLOCK.extreme ? CLOCK.catchup : clamp(error * CLOCK.adjust, -CLOCK.slew, CLOCK.slew);
    const low = clamp((CLOCK.reserve - remaining) / CLOCK.tick, 0, 1);
    const rate = 1 + speed - low * CLOCK.slow;
    cursor = Math.min(last + CLOCK.coast, cursor + elapsed * rate);
    while (queue[0] && queue[0].ms <= cursor) {
      left = queue.shift();
      if (left) deliver(left.packet);
    }
    if (left) {
      frames++;
      if (cursor > last) {
        underruns++;
        delay = Math.min(CLOCK.max, delay + CLOCK.tick / 2);
      }
    }
  }
  function pose(id: number, fallback: ContactPose) {
    let a = left?.poses.get(id);
    if (!a && left && id < -CITIZEN_WIRE.maxAmbulances && queue[0]?.poses.has(id) && fallback.speed === 0) {
      a = sample([id, 0, fallback.x, fallback.z, fallback.yaw, 0, 0, 0, 0, 0, 0, 1], left.ms);
      left.poses.set(id, a);
    }
    if (!a) return fallback;
    let b: Sample | undefined;
    for (const frame of queue) {
      const next = frame.poses.get(id);
      if (!next) break;
      if (next.ms > a.ms) { b = next; break; }
    }
    return reconstruct(a, b, cursor);
  }
  const playback: TrafficPlayback = Object.assign(pose, { buffered: true, upcomingParking: () => queue[0]?.packet.displaced });
  return { clear, push, advance, pose: playback, inspect(now: number) {
      const report = diagnostics.read(now);
      const latest = history.at(-1);
      if (recording && latest && !latest.display) {
        const positions = report.actors.flatMap(a => a.rendered ? [[a.id, a.rendered.x, a.rendered.z]] : []);
        latest.display = { at: now, cursor, positions };
      }
      return report;
    },
    get epoch() { return epoch; },
    get active() { return !!left; },
    get nextPolice() { return queue[0]?.packet.police; },
    get fraction() { return left && queue[0] ? clamp((cursor - left.ms) / (queue[0].ms - left.ms), 0, 1) : 0; },
    get stats() { return { cursor, delay, jitter, queued: queue.length, last, frames, underruns, duplicates, entities: left?.poses.size ?? 0 }; },
    record(enable: boolean) {
      recording = enable;
      diagnostics.clear();
      playback.rendered = enable ? actors => diagnostics.render(previous, actors) : undefined;
      if (enable) history.length = 0;
    },
    capture() { return history.slice(); },
  };
}
export type WorldPlayback = ReturnType<typeof createWorldPlayback>;
