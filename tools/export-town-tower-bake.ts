import { MALIBU } from '../sim/world/malibu.ts';
import { TOWN_SUN } from '../sim/world/town-weather.ts';
import { buildWorld } from '../sim/world/world.ts';
import { bakeGrid, planTownTowers, TOWN_TOWERS } from '../src/world/open-world/town-tower-plan.ts';
import { TOWER_FACADES } from '../sim/world/building-facade.ts';

const world = buildWorld(MALIBU);
const towers = planTownTowers(world);
const sections = [...towers.sections.values()].flat();
const baseBuildings = world.blocks.map(({ minX, minZ, maxX, maxZ, height, kind }) => {
  const cap = kind === 'office' || kind === 'tower' ? Math.min(height, TOWN_TOWERS.podium) : height;
  return { at: [(minX + maxX) / 2, cap / 2, (minZ + maxZ) / 2], size: [maxX - minX, cap, maxZ - minZ], tint: 0xafa89a };
});
process.stdout.write(JSON.stringify({
  sun: TOWN_SUN,
  grid: { ...TOWN_TOWERS.bake, ...bakeGrid(sections.length) },
  sections,
  styles: TOWER_FACADES,
  baseBuildings,
  parts: towers.parts,
  cranes: towers.cranes,
  lifts: towers.lifts,
}));
