import { trafficPolicy } from './traffic-network.ts';
import { M } from '../dmath.ts';
import { isDrivingPhase } from './citizen-spawn.ts';
import type { MaterializedCitizen } from './citizen-state.ts';
import type { World } from './world.ts';

const JUNCTION = { range: 32, lane: 5 } as const;

type Approach = Pick<MaterializedCitizen, 'x' | 'z' | 'yaw' | 'phase' | 'wrecked' | 'inVehicle' | 'id' | 'speed'>;

export function junctionStops(world: World, agents: Iterable<Approach>) {
  const queues = new Map<number, { id: number; distance: number; speed: number }[]>();
  for (const a of agents) {
    if (!a.inVehicle || a.wrecked || !isDrivingPhase(a.phase)) continue;
    const x = world.map.avenues.find(v => Math.abs(v - a.x) < JUNCTION.range);
    const z = world.map.streets.find(v => Math.abs(v - a.z) < JUNCTION.range);
    if (x === undefined || z === undefined) continue;
    const dx = x - a.x, dz = z - a.z;
    const distance = Math.max(Math.abs(dx), Math.abs(dz));
    if (distance > JUNCTION.lane && (Math.min(Math.abs(dx), Math.abs(dz)) > JUNCTION.lane ||
      dx * M.sin(a.yaw) + dz * M.cos(a.yaw) <= 0)) continue;
    const key = world.map.avenues.indexOf(x) * world.map.streets.length + world.map.streets.indexOf(z);
    const queue = queues.get(key) ?? [];
    queue.push({ id: a.id, distance, speed: a.speed });
    queues.set(key, queue);
  }
  const stopped = new Set<number>();
  for (const queue of queues.values()) {
    queue.sort((a, b) => a.distance - b.distance || a.id - b.id);
    for (const a of queue) {
      const rival = queue[0] === a ? queue[1] : queue[0];
      if (!rival) continue;
      const order = Math.sign(a.distance - rival.distance || a.id - rival.id);
      if (trafficPolicy.crossing(a.distance, rival.distance, a.speed, order)) stopped.add(a.id);
    }
  }
  return stopped;
}
