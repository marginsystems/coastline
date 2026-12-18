import { clamp, wrapAngle } from '../sim/math.ts';

const PLAYBACK = {
  tickMs: 50, delayTicks: 1.5, maxGap: 4, clockSlew: 0.12, resetMetres: 12,
  fullRange: 35, fadeRange: 75, maxPeers: 48,
} as const;

export interface ContactPose {
  x: number; z: number; yaw: number; speed: number; steer: number;
}

export function readContactVehicles(raw: unknown) {
  const peers = new Map<string, ContactPose & { y: number }>();
  if (Array.isArray(raw) && raw.length <= PLAYBACK.maxPeers) {
    for (const row of raw) {
      if (!Array.isArray(row) || typeof row[0] !== 'string' || row.length !== 7 || !row.slice(1).every(Number.isFinite)) continue;
      const [id, x, y, z, yaw, speed, steer] = row as [string, number, number, number, number, number, number];
      peers.set(id, { x, y, z, yaw, speed, steer });
    }
  }
  return peers;
}

export function contactWeight(pose: ContactPose, cops: readonly Pick<ContactPose, 'x' | 'z'>[]) {
  let distance: number = PLAYBACK.fadeRange;
  for (const cop of cops) distance = Math.min(distance, Math.hypot(cop.x - pose.x, cop.z - pose.z));
  return clamp((PLAYBACK.fadeRange - distance) / (PLAYBACK.fadeRange - PLAYBACK.fullRange), 0, 1);
}

export function blendContact(a: ContactPose, b: ContactPose, t: number): ContactPose {
  return {
    x: a.x + (b.x - a.x) * t,
    z: a.z + (b.z - a.z) * t,
    yaw: wrapAngle(a.yaw + wrapAngle(b.yaw - a.yaw) * t),
    speed: a.speed + (b.speed - a.speed) * t,
    steer: a.steer + (b.steer - a.steer) * t,
  };
}

export function createContactPlayback<T extends { sequence: number }>() {
  const frames: T[] = [];
  let cursor = 0;
  return {
    clear() { frames.length = 0; },
    push(frame: T) {
      const last = frames.at(-1);
      if (last && frame.sequence <= last.sequence) return;
      if (!last || frame.sequence - last.sequence > PLAYBACK.maxGap) {
        frames.length = 0;
        cursor = frame.sequence - PLAYBACK.delayTicks;
      }
      frames.push(frame);
    },
    step(dt: number) {
      const latest = frames.at(-1);
      if (!latest) return;
      const advance = Math.max(0, dt) * 1000 / PLAYBACK.tickMs;
      const error = latest.sequence - PLAYBACK.delayTicks - cursor;
      const rate = 1 + clamp(error * PLAYBACK.clockSlew, -PLAYBACK.clockSlew, PLAYBACK.clockSlew);
      cursor = clamp(cursor + advance * rate, latest.sequence - PLAYBACK.maxGap, latest.sequence);
      while (frames[1] && frames[1].sequence <= cursor) frames.shift();
      const left = frames[0] ?? latest, right = frames[1] ?? left;
      const t = clamp((cursor - left.sequence) / Math.max(1, right.sequence - left.sequence), 0, 1);
      return { left, right, t };
    },
  };
}

export function sampleContact(a: ContactPose, b: ContactPose | undefined, t: number) {
  if (!b || Math.hypot(b.x - a.x, b.z - a.z) > PLAYBACK.resetMetres) return a;
  return blendContact(a, b, t);
}
