import { createCitizenSimFromRegistry, stepCitizens } from '../sim/world/citizen-sim.ts';
import { encodeCitizenTuple } from '../sim/world/citizen-sync.ts';
import type { CitizenRegistry } from '../sim/world/citizens.ts';
import { townCrossings } from '../sim/world/town.ts';
import type { World } from '../sim/world/world.ts';
import { LAB, recordTraffic, type Recording } from './playback-trace.ts';

const CITY = { observerCount: 96, stride: 17, start: 500, settle: 60 } as const;
export function cityRecording(world: World, registry: CitizenRegistry): Recording {
  const sim = createCitizenSimFromRegistry(registry, townCrossings(world));
  const trace = recordTraffic();
  const observers = Array.from({ length: CITY.observerCount }, (_, i) => {
    const p = registry.citizens[i * CITY.stride % registry.citizens.length]?.workPark;
    if (!p) throw Error('Missing parking stall');
    return { x: p.roadX, z: p.roadZ };
  });
  const tracks = new Map<number, { distance: number; rows: ReturnType<typeof encodeCitizenTuple>[] }>();
  for (let i = -CITY.settle; i < trace.frames.length; i++) {
    const seconds = (i + CITY.settle) / LAB.hz;
    stepCitizens(sim, world, CITY.start + seconds, seconds, 1 / LAB.hz, observers);
    if (i < 0) continue;
    for (const a of sim.active.values()) {
      if (a.indoor) continue;
      const track = tracks.get(a.id) ?? { distance: 0, rows: [] };
      if (track.rows.length !== i) continue;
      track.rows.push(encodeCitizenTuple({ ...a, paint: a.profile.paint }));
      track.distance += Math.abs(a.speed) / LAB.hz;
      tracks.set(a.id, track);
    }
  }
  const pool = [...tracks.values()].filter(t => t.rows.length === trace.frames.length).sort((a, b) => b.distance - a.distance);
  const walkers = pool.filter(t => !((t.rows[0]?.[11] ?? 0) & 1)).slice(0, LAB.citizens - LAB.cars);
  const selected = [...walkers, ...pool.filter(t => !walkers.includes(t))].slice(0, LAB.citizens);
  if (selected.length !== LAB.citizens) throw Error('Only ' + selected.length + ' continuous outdoor tracks');
  for (const f of trace.frames) f.list = selected.map(track => {
    const row = track.rows[f.tick];
    if (!row) throw Error('Incomplete track');
    return row;
  });
  return { ...trace, city: true };
}
