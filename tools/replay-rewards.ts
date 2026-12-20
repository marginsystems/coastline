import assert from 'node:assert/strict';
import { buildWorld } from '../sim/world/world.ts';
import { MALIBU } from '../sim/world/malibu.ts';
import { createCitizenSim, createCitizenSimFromRegistry, stepCitizens } from '../sim/world/citizen-sim.ts';
import { createDrivingLab, readLabMemory } from '../sim/world/driving-lab.ts';
import { projectedHit } from '../sim/world/road-users.ts';
import { VEHICLES } from '../sim/world/vehicle-contact.ts';

const RUN = { rates: [18, 30, 60], seconds: 25, start: 470, repeats: 12, merge: 0.9, clearance: 6 } as const;
const player = { labPlayer: true, x: -66, z: 117.65, yaw: 0, speed: 0, radius: 0.985, halfLength: 2.55, halfWidth: 0.985 };
const world = buildWorld(MALIBU);
const base = createCitizenSim(world);

console.log('fps,training_drives,rl_steps,attempts,merged,overlaps,first_offset_m,first_merge_s');
for (const fps of RUN.rates) {
  let saved: string | null = null;
  for (let n = 0; n <= RUN.repeats; n++) {
    for (const frozen of [true, false]) {
      if (!frozen && n === RUN.repeats) break;
      const sim = createCitizenSimFromRegistry(base.registry, base.crossings);
      const memory = readLabMemory(saved);
      if (saved) assert.ok(memory);
      const lab = createDrivingLab(memory);
      sim.lab = lab;
      lab.freeze(frozen);
      const seen = new Set<number>(), merged = new Set<number>(), overlaps = new Set<number>();
      let time = 0, side = 0;
      for (let i = 0; i < fps * RUN.seconds; i++) {
        stepCitizens(sim, world, RUN.start + i / fps, i / fps, 1 / fps, [player], [player]);
        for (const a of sim.active.values()) {
          if (a.pass?.entry !== undefined) {
            seen.add(a.id);
            side ||= a.pass.side;
          }
          if (!seen.has(a.id) || merged.has(a.id)) continue;
          if (projectedHit(a.x, a.z, a.yaw, VEHICLES.sedan, player, 0)) overlaps.add(a.id);
          if (!a.pass && !overlaps.has(a.id) && Math.abs(a.z - player.z) < RUN.merge && a.x < player.x - RUN.clearance) {
            merged.add(a.id);
            time ||= i / fps;
          }
        }
      }
      if (!frozen) saved = JSON.stringify(lab.memory);
      else {
        if (saved) assert.equal(JSON.stringify(lab.memory), saved);
        console.log([fps, n, lab.memory.rewards.steps, seen.size, merged.size, overlaps.size,
          side ? side.toFixed(3) : '', time ? time.toFixed(2) : ''].join(','));
      }
    }
  }
}
