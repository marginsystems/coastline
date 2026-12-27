import { citizenBody, type CitizenBody, type CitizenPhaseKind, type CitizenProfile } from '../../../sim/world/citizens.ts';
import type { DistrictSpec } from '../../../sim/world/malibu.ts';
import { choice } from '../../character/appearance.ts';

export const LOOKS = {
  elderShare: 0.15,
  youngShare: 0.42,
  sportShare: 0.12,
  officeShare: 0.55,
  dockShare: 0.38,
  accessoryShare: 0.68,
  caneShare: 0.5,
  coastMetres: 420,
  sunnyDay: 0.35,
  stoop: 0.085,
  stature: {
    young: [0.93, 0.95, 0.98, 1.0],
    adult: [0.96, 0.99, 1.02, 1.04, 1.06],
    elder: [0.91, 0.93, 0.95],
  },
  elderHair: [0xdce0e6, 0xc7ccd3, 0xebedf0, 0xb0b5bc],
  shoes: [0x2a2c30, 0x57483d, 0xd8d5ce, 0x344354, 0x6e5948],
  wardrobes: {
    downtown: {
      shirts: [0x3d556e, 0xf2ece1, 0x7b3b42, 0x3f6b64, 0x2e3540, 0xc7a36a, 0x5c6d7e],
      trousers: [0x2d343e, 0x4b5563, 0x8f8273, 0x3b4d61],
    },
    park: {
      shirts: [0x4c8c74, 0xe8b86d, 0x5d8eb8, 0xd46a5e, 0xf4ead8, 0x6f7f58],
      trousers: [0x46525e, 0x6c655c, 0x33404d, 0x9e917e],
    },
    sport: {
      shirts: [0xe65245, 0x26a69a, 0x3b82f6, 0xf59e0b, 0xec4899, 0x10b981],
      trousers: [0x1f242c, 0x2c3440, 0x353c48],
    },
    beach: {
      shirts: [0xffb86c, 0x45b7c8, 0xffe6bd, 0x8ad4b8, 0xf07a72, 0x6ec3e8, 0xf7d060],
      trousers: [0xd9c7ad, 0x789db5, 0xe8d9c1, 0x5d7a8a],
    },
    harbor: {
      shirts: [0x2c4257, 0x4e5d4e, 0x6b5b47, 0x394b59, 0xc77d2b],
      trousers: [0x2a313a, 0x3f4448, 0x4c443b],
    },
    elder: {
      shirts: [0xc9bba8, 0x7c8f99, 0xb08b7a, 0x8c9681, 0xded5c5, 0x6b7c8a],
      trousers: [0x6e665c, 0x59626b, 0x8c8172, 0x4b525a],
    },
  },
  sportShoes: [0xe8ecee, 0x3b82f6, 0xf25c54, 0x2ec4b6],
  harborBoots: [0x3d2e22, 0x242220, 0x4f3a28],
} as const;

export type CitizenAge = keyof typeof LOOKS.stature;
export type Wardrobe = keyof typeof LOOKS.wardrobes;
export type CitizenAccessory = 'sunglasses' | 'cap' | 'sunhat' | 'backpack' | 'coffee' | 'cane' | 'hivis';

export interface CitizenLook {
  readonly body: CitizenBody;
  readonly age: CitizenAge;
  readonly wardrobe: Wardrobe;
  readonly stature: number;
  readonly shirt: number;
  readonly trousers: number;
  readonly shoes: number;
  readonly hair: number | null;
  readonly stoop: number;
  readonly accessory: CitizenAccessory | null;
}

const share = (code: number): number => (code >>> 0) / 0x100000000;
const scramble = (seed: number, salt: number): number => {
  let mixed = Math.imul(seed ^ Math.imul(salt, 0x9e3779b1), 0x85ebca6b);
  mixed = Math.imul(mixed ^ (mixed >>> 16), 0xc2b2ae35);
  mixed = Math.imul(mixed ^ (mixed >>> 13), 0x27d4eb2f);
  return (mixed ^ (mixed >>> 16)) >>> 0;
};

type Place = Pick<CitizenProfile, 'homeDoorX' | 'homeDoorZ' | 'weekendX' | 'weekendZ' | 'weekendRouteId'>;

function wardrobeOf(place: Place, age: CitizenAge, districts: readonly DistrictSpec[], sporty: boolean, docks: boolean, office: boolean): Wardrobe {
  if (age === 'elder') return 'elder';
  if (sporty) return 'sport';
  const home = districts.find(({ minX, maxX, minZ, maxZ }) =>
    place.homeDoorX >= minX && place.homeDoorX <= maxX && place.homeDoorZ >= minZ && place.homeDoorZ <= maxZ);
  if (place.homeDoorZ > LOOKS.coastMetres) return 'beach';
  if (place.weekendRouteId !== null && place.weekendZ > LOOKS.coastMetres) return 'beach';
  if (docks && home?.kind === 'harbor') return 'harbor';
  return office ? 'downtown' : 'park';
}

function accessoryOf(body: CitizenBody, age: CitizenAge, wardrobe: Wardrobe, code: number): CitizenAccessory | null {
  const first = (code & 1) === 0;
  if (age === 'elder') {
    if (share(code) < LOOKS.caneShare) return 'cane';
    return body === 'woman' ? 'sunhat' : 'cap';
  }
  if (share(code) > LOOKS.accessoryShare) return null;
  if (wardrobe === 'harbor') return body === 'man' && first ? 'hivis' : (code & 2) === 0 ? 'cap' : 'coffee';
  if (wardrobe === 'sport') return first ? 'cap' : 'sunglasses';
  if (wardrobe === 'beach') return body === 'woman' && first ? 'sunhat' : 'sunglasses';
  if (wardrobe === 'downtown') return first ? 'coffee' : (code & 2) === 0 ? 'backpack' : 'sunglasses';
  return choice(['backpack', 'cap', 'sunglasses', 'coffee'] as const, code >>> 1);
}

export function citizenLook(profile: Place & Pick<CitizenProfile, 'name' | 'seed' | 'familyRole'>, districts: readonly DistrictSpec[]): CitizenLook {
  const body = citizenBody(profile.name);
  const code = (salt: number): number => scramble(profile.seed, salt);
  const years = share(code(0x41));
  const age: CitizenAge = profile.familyRole === 'adult-child' ? 'young' : years < LOOKS.elderShare ? 'elder' : years < LOOKS.youngShare ? 'young' : 'adult';
  const wardrobe = wardrobeOf(profile, age, districts, share(code(0x9d)) < LOOKS.sportShare, share(code(0xc7)) < LOOKS.dockShare, share(code(0xb1)) < LOOKS.officeShare);
  const { shirts, trousers } = LOOKS.wardrobes[wardrobe];
  const shoes = wardrobe === 'sport' ? LOOKS.sportShoes : wardrobe === 'harbor' ? LOOKS.harborBoots : LOOKS.shoes;
  return {
    body, age, wardrobe,
    stature: choice(LOOKS.stature[age], code(0x13)),
    shirt: choice<number>(shirts, code(0x27)),
    trousers: choice<number>(trousers, code(0x35)),
    shoes: choice<number>(shoes, code(0x53)),
    hair: age === 'elder' ? choice(LOOKS.elderHair, code(0x67)) : null,
    stoop: age === 'elder' ? LOOKS.stoop : 0,
    accessory: accessoryOf(body, age, wardrobe, code(0x79)),
  };
}

export function wornAccessory(look: CitizenLook, phase: CitizenPhaseKind, seat: boolean, indoors: boolean, day: number): CitizenAccessory | null {
  const { accessory } = look;
  if (accessory === null) return null;
  const shade = accessory === 'sunglasses' || accessory === 'sunhat';
  if (shade && (indoors || day < LOOKS.sunnyDay)) return null;
  if (seat) return accessory === 'sunglasses' || accessory === 'cap' ? accessory : null;
  if (!indoors) return accessory;
  if (phase === 'at-home') return null;
  return accessory === 'coffee' || accessory === 'cane' ? accessory : null;
}
