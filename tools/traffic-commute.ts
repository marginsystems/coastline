import { TRAFFIC_WEIGHTS } from '../sim/world/traffic-weights.ts';
import assert from 'node:assert/strict';
import { createCitizenSim, stepCitizens } from '../sim/world/citizen-sim.ts';
import { MALIBU } from '../sim/world/malibu.ts';
import { buildWorld } from '../sim/world/world.ts';
import { localMotion } from '../sim/world/citizen-motion.ts';
import { projectedHit, vehicleUser } from '../sim/world/road-users.ts';
import { VEHICLES } from '../sim/world/vehicle-contact.ts';

const REPLAY = {
  start: 430, duration: 1140, hz: 20, roadHalfLength: 120, roadHalfWidth: 15,
  speedThreshold: 0.4, jamSeconds: 60,
} as const;

const ablate = process.argv.includes('--zero-weights');
if (ablate) for (const weights of Object.values(TRAFFIC_WEIGHTS)) weights.fill(0);

const world = buildWorld(MALIBU);
const city = createCitizenSim(world);
const player = vehicleUser({ x: 100, z: 320, yaw: Math.PI / 2, speed: 0 }, VEHICLES.coupe);
const inside = (car: { x: number; z: number; inVehicle: boolean }) =>
  car.inVehicle && Math.abs(car.z - player.z) < REPLAY.roadHalfWidth && Math.abs(car.x - player.x) < REPLAY.roadHalfLength;
const contacts = new Set<string>();
let stepped = 0;
const motion = {
  ...localMotion,
  endAgent() {
    if (++stepped !== city.active.size) return;
    for (const a of city.active.values()) {
      if (!inside(a)) continue;
      if (projectedHit(a.x, a.z, a.yaw, VEHICLES.sedan, player, 0)) contacts.add(a.id + '/player');
      for (const b of city.active.values()) {
        if (!b.inVehicle || b.id === a.id || Math.abs(b.x - a.x) > 6 || Math.abs(b.z - a.z) > 6) continue;
        if (projectedHit(a.x, a.z, a.yaw, VEHICLES.sedan, vehicleUser(b), 0)) {
          contacts.add(Math.min(a.id, b.id) + '/' + Math.max(a.id, b.id));
        }
      }
    }
  },
};
const seen = new Set<number>();
const waits = new Map<number, number>();
let longest = 0, vehicleSeconds = 0, stoppedSeconds = 0, finalStopped = 0, finalJam = 0;
for (let i = 0; i < REPLAY.duration * REPLAY.hz; i++) {
  const elapsed = i / REPLAY.hz;
  stepped = 0;
  stepCitizens(city, world, REPLAY.start + elapsed, elapsed, 1 / REPLAY.hz, [player], [player], undefined, motion);
  if ((i + 1) % REPLAY.hz) continue;
  const stopped = new Set<number>();
  for (const car of city.active.values()) {
    if (!inside(car)) continue;
    seen.add(car.id);
    vehicleSeconds++;
    if (car.speed >= REPLAY.speedThreshold) continue;
    stopped.add(car.id);
    const wait = (waits.get(car.id) ?? 0) + 1;
    waits.set(car.id, wait);
    longest = Math.max(wait, longest);
  }
  for (const id of waits.keys()) if (!stopped.has(id)) waits.delete(id);
  stoppedSeconds += stopped.size;
  finalStopped = stopped.size;
  finalJam = [...waits.values()].filter(t => t >= REPLAY.jamSeconds).length;
}
console.log({ ablate, contactPairs: contacts.size, uniqueDrivers: seen.size, vehicleSeconds, stoppedSeconds, longest, finalStopped, finalJam });
assert.ok(seen.size > 20);
if (!ablate) assert.equal(finalJam, 0);
