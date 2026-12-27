import type { CitizenProfile, CitizenRegistry } from './citizens.ts';
import type { HouseLot } from './neighborhoods.ts';
import { lotLocalToWorld, RESIDENCE_LAYOUTS } from './residence-interiors.ts';
import { pushOutOfBlocks, type World } from './world.ts';

export type FamilyRole = 'spouse' | 'sibling' | 'adult-child';

const FAMILY = {
  places: [[-1.55, 2.25], [1.6, 2.7], [-2.8, 3.1], [-0.6, 3.9], [0.75, 1.1], [-1.1, 1.05]],
  separation: 1.15,
  morning: 6 * 60,
  night: 23 * 60 + 30,
  lunchStart: 11 * 60 + 30,
  lunchLength: 78,
} as const;

export function insideHome(lot: HouseLot, x: number, z: number, margin = 0): boolean {
  for (const { bounds, residence } of lot.solids) {
    if (residence.part === 'upper' || residence.part === 'garage') continue;
    if (x > bounds.minX + margin && x < bounds.maxX - margin && z > bounds.minZ + margin && z < bounds.maxZ - margin) return true;
  }
  return false;
}

function homeSpot(world: World, owner: CitizenProfile, family: readonly CitizenProfile[]) {
  const lot = world.houseLots[owner.homeLotIndex];
  if (!lot || lot.style === 'apartments') return;
  const { door } = RESIDENCE_LAYOUTS[lot.style];
  for (const [across, depth] of FAMILY.places) {
    const at = lotLocalToWorld(lot, door.u + across, door.front - depth);
    if (!insideHome(lot, at.x, at.z, 0.48)) continue;
    if (family.some((other) => (at.x - other.homeInsideX) ** 2 + (at.z - other.homeInsideZ) ** 2 < FAMILY.separation ** 2)) continue;
    if (!pushOutOfBlocks(world, at.x, at.z, 0.35, owner.homeFloorY + 0.08, 1.72)) return at;
  }
}

export function createHouseholds(world: World, residents: readonly CitizenProfile[]) {
  const households = new Map<number, CitizenProfile[]>();
  const vacancies: { owner: CitizenProfile; role: FamilyRole }[] = [];
  for (const owner of residents) {
    const group = owner.seed % 12;
    if (group >= 5 || world.houseLots[owner.homeLotIndex]?.style === 'apartments') continue;
    vacancies.push({ owner, role: group === 4 ? 'sibling' : 'spouse' });
    if (group === 0) vacancies.push({ owner, role: 'adult-child' });
  }

  let next = 0;
  function join(person: CitizenProfile): CitizenProfile {
    const vacancy = vacancies[next];
    if (!vacancy || !person.outing) return person;
    const { owner, role } = vacancy;
    const family = households.get(owner.homeLotIndex) ?? [owner];
    const name = person.name.split(' ')[0] + owner.name.slice(owner.name.indexOf(' '));
    if (family.some((member) => member.name === name)) return person;
    next++;
    const at = homeSpot(world, owner, family);
    if (!at) return person;
    const member: CitizenProfile = {
      ...person, name, familyRole: role,
      homeLotIndex: owner.homeLotIndex, homeDoorId: owner.homeDoorId,
      homeDoorX: owner.homeDoorX, homeDoorZ: owner.homeDoorZ,
      homeInsideX: at.x, homeInsideZ: at.z, homeFloorY: owner.homeFloorY,
      homeRoadX: owner.homeRoadX, homeRoadZ: owner.homeRoadZ, homeRoadYaw: owner.homeRoadYaw,
      outing: {
        ...person.outing,
        fromMinute: person.seed % 3 === 0 ? 8 * 60 + person.seed % 119 : person.outing.fromMinute,
        untilMinute: person.seed % 2 === 0 ? 16 * 60 + person.seed % 187 : person.outing.untilMinute,
      },
    };
    family.push(member);
    households.set(owner.homeLotIndex, family);
    return member;
  }
  return { households, join };
}

export function householdOf(registry: CitizenRegistry, citizenId: number): readonly CitizenProfile[] {
  const person = registry.citizens[citizenId];
  return person ? registry.households.get(person.homeLotIndex) ?? [person] : [];
}

export function homeForLunch(person: CitizenProfile, minute: number): boolean {
  if (!person.familyRole || person.seed % 3 === 1) return false;
  const start = FAMILY.lunchStart + person.seed % 42;
  return minute >= start && minute < start + FAMILY.lunchLength;
}

export function awakeAtHome(person: CitizenProfile, minute: number): boolean {
  return !!person.familyRole && minute >= FAMILY.morning + person.seed % 50 && minute < FAMILY.night - person.seed % 56;
}
