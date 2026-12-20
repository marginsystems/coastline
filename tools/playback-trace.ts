import { encodeCitizenTuple } from '../sim/world/citizen-sync.ts';

export const LAB = { citizens: 90, cars: 54, duration: 20, warmup: 2, hz: 20, fps: 18, ping: 250, jitter: 40, seed: 9018, stallMs: 450 } as const;
export type Recording = ReturnType<typeof recordTraffic>;

export function groundTruth(id: number, t: number) {
  const car = id < LAB.cars;
  const radius = car ? 24 + (id % 8) * 13 : 5 + id % 9;
  const base = car ? 8 + id % 12 : 1.5;
  const phase = id * 2.4;
  const angle = phase + base * (t + 0.6 * Math.sin(t + phase)) / radius;
  const speed = base * (1 + 0.6 * Math.cos(t + phase));
  const x = (id % 5 - 2) * 72 + radius * Math.sin(angle);
  const z = (Math.floor(id / 5) % 5 - 2) * 65 + radius * Math.cos(angle);
  const yaw = Math.atan2(Math.cos(angle), -Math.sin(angle));
  return { x, z, yaw, speed, vx: speed * Math.sin(yaw), vz: speed * Math.cos(yaw), yawRate: speed / radius };
}

export function recordTraffic(stall = false, seed: number = LAB.seed) {
  let random = seed;
  let arrival = 0;
  const frames = Array.from({ length: LAB.hz * LAB.duration + 1 }, (_, tick) => {
    random = (Math.imul(random, 1664525) + 1013904223) >>> 0;
    const ms = tick * 1000 / LAB.hz;
    const oneWay = LAB.ping / 2 + LAB.jitter * (random / 2147483648 - 1);
    arrival = Math.max(arrival, ms + oneWay + (stall && tick === LAB.hz * 9 ? LAB.stallMs : 0));
    const list = Array.from({ length: LAB.citizens }, (_, id) => {
      const car = id < LAB.cars;
      const p = groundTruth(id, ms / 1000);
      return encodeCitizenTuple({ ...p, id, phase: car ? 'driving-to-work' : 'walking-to-work', paint: 125,
        moodTag: 'calm', energy: 80, stress: 20, aggression: 30, inVehicle: car, walking: !car,
        braking: car && Math.sin(ms / 1000 + id * 2.4) > 0, wrecked: false, delayMinutes: 0, steer: car ? 0.06 : 0 });
    });
    return { tick, ms, arrival, list };
  });
  return { ...LAB, seed, stall, frames, city: false };
}
