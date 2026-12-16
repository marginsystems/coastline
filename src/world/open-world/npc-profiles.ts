import type { NpcAge, NpcGender, NpcNeighborhood, NpcRole, VoicePersona } from '../../../sim/world/npc-roster.ts';
import { choice } from '../../character/appearance.ts';

export const NPC_LOOKS = {
  statureSmall: [0.69, 0.72, 0.75, 0.77],
  statureYoung: [0.92, 0.95, 0.98, 1.0],
  statureAdult: [0.96, 0.99, 1.02, 1.05, 1.07],
  statureElder: [0.89, 0.91, 0.93, 0.95],
  elderHair: [0xdce0e6, 0xc7ccd3, 0xebedf0, 0xb0b5bc],
  downtownShirts: [0x3d556e, 0xf2ece1, 0x7b3b42, 0x3f6b64, 0x2e3540, 0xc7a36a, 0x5c6d7e],
  downtownTrousers: [0x2d343e, 0x4b5563, 0x8f8273, 0x3b4d61],
  parkShirts: [0x4c8c74, 0xe8b86d, 0x5d8eb8, 0xd46a5e, 0xf4ead8, 0x6f7f58],
  parkTrousers: [0x46525e, 0x6c655c, 0x33404d, 0x9e917e],
  joggerShirts: [0xe65245, 0x26a69a, 0x3b82f6, 0xf59e0b, 0xec4899, 0x10b981],
  joggerTrousers: [0x1f242c, 0x2c3440, 0x353c48],
  beachShirts: [0xffb86c, 0x45b7c8, 0xffe6bd, 0x8ad4b8, 0xf07a72, 0x6ec3e8, 0xf7d060],
  beachTrousers: [0xd9c7ad, 0x789db5, 0xe8d9c1, 0x5d7a8a],
  harborShirts: [0x2c4257, 0x4e5d4e, 0x6b5b47, 0x394b59, 0xc77d2b],
  harborTrousers: [0x2a313a, 0x3f4448, 0x4c443b],
  elderShirts: [0xc9bba8, 0x7c8f99, 0xb08b7a, 0x8c9681, 0xded5c5, 0x6b7c8a],
  elderTrousers: [0x6e665c, 0x59626b, 0x8c8172, 0x4b525a],
  kidShirts: [0xf26457, 0x48a9e6, 0xf4c542, 0x52c48c, 0xe87ab4, 0xff924c],
  kidTrousers: [0x456585, 0x697c94, 0x506154, 0x8a7562],
  shoes: [0x2a2c30, 0x57483d, 0xd8d5ce, 0x344354, 0x6e5948],
  joggerShoes: [0xe8ecee, 0x3b82f6, 0xf25c54, 0x2ec4b6],
  harborBoots: [0x3d2e22, 0x242220, 0x4f3a28],
} as const;

export type NpcAccessory = 'none' | 'sunglasses' | 'cap' | 'sunhat' | 'backpack' | 'coffee' | 'cane' | 'hivis';

export interface NpcProfile {
  readonly age: NpcAge;
  readonly gender: NpcGender;
  readonly neighborhood: NpcNeighborhood;
  readonly role: NpcRole;
  readonly voice: VoicePersona;
  readonly stature: number;
  readonly shirtHex: number;
  readonly trouserHex: number;
  readonly shoeHex: number;
  readonly hairHex: number | null;
  readonly accessory: NpcAccessory;
  readonly dogLeash: boolean;
  readonly spinePitch: number;
  readonly label: string;
}

export function speakerLabel(neighborhood: NpcNeighborhood, gender: NpcGender, age: NpcAge, role: NpcRole): string {
  if (role === 'dog-walker') return 'Dog Walker';
  if (role === 'jogger') return neighborhood === 'beach' ? 'Beach Jogger' : 'Jogger';
  if (role === 'harbor') return 'Harbor Worker';
  if (age === 'small') return gender === 'woman' ? 'Malibu Kid' : 'Young Local';
  if (age === 'elder') return gender === 'woman' ? 'Malibu Elder' : 'Retired Local';
  if (neighborhood === 'beach') return gender === 'man' ? 'Malibu Surfer' : 'Beachgoer';
  if (neighborhood === 'pier') return 'Pier Visitor';
  if (neighborhood === 'park') return 'Park Stroller';
  if (neighborhood === 'residential') return 'Colony Neighbor';
  return role === 'commuter' ? 'Downtown Commuter' : 'Malibu Local';
}

export function buildNpcProfile(input: {
  readonly seed: number;
  readonly neighborhood: NpcNeighborhood;
  readonly gender: NpcGender;
  readonly age: NpcAge;
  readonly role: NpcRole;
  readonly voice: VoicePersona;
  readonly hasDog: boolean;
}): NpcProfile {
  const packed = Math.imul(input.seed + 0x521b, 0x5bd1e995) >>> 0;
  const staturePool = input.age === 'small'
    ? NPC_LOOKS.statureSmall
    : input.age === 'elder'
      ? NPC_LOOKS.statureElder
      : input.age === 'young'
        ? NPC_LOOKS.statureYoung
        : NPC_LOOKS.statureAdult;
  const stature = choice(staturePool, packed >>> 2);

  let shirtHex: number;
  let trouserHex: number;
  let shoeHex: number = choice(NPC_LOOKS.shoes, packed >>> 17);

  if (input.age === 'small') {
    shirtHex = choice(NPC_LOOKS.kidShirts, packed >>> 13);
    trouserHex = choice(NPC_LOOKS.kidTrousers, packed >>> 10);
    shoeHex = choice(NPC_LOOKS.joggerShoes, packed >>> 17);
  } else if (input.role === 'jogger') {
    shirtHex = choice(NPC_LOOKS.joggerShirts, packed >>> 13);
    trouserHex = choice(NPC_LOOKS.joggerTrousers, packed >>> 10);
    shoeHex = choice(NPC_LOOKS.joggerShoes, packed >>> 17);
  } else if (input.role === 'harbor') {
    shirtHex = choice(NPC_LOOKS.harborShirts, packed >>> 13);
    trouserHex = choice(NPC_LOOKS.harborTrousers, packed >>> 10);
    shoeHex = choice(NPC_LOOKS.harborBoots, packed >>> 17);
  } else if (input.age === 'elder') {
    shirtHex = choice(NPC_LOOKS.elderShirts, packed >>> 13);
    trouserHex = choice(NPC_LOOKS.elderTrousers, packed >>> 10);
  } else if (input.neighborhood === 'beach' || input.neighborhood === 'pier' || input.role === 'beach') {
    shirtHex = choice(NPC_LOOKS.beachShirts, packed >>> 13);
    trouserHex = choice(NPC_LOOKS.beachTrousers, packed >>> 10);
  } else if (input.neighborhood === 'park' || input.neighborhood === 'residential') {
    shirtHex = choice(NPC_LOOKS.parkShirts, packed >>> 13);
    trouserHex = choice(NPC_LOOKS.parkTrousers, packed >>> 10);
  } else {
    shirtHex = choice(NPC_LOOKS.downtownShirts, packed >>> 13);
    trouserHex = choice(NPC_LOOKS.downtownTrousers, packed >>> 10);
  }

  const hairHex = input.age === 'elder' ? choice(NPC_LOOKS.elderHair, packed >>> 20) : null;

  let accessory: NpcAccessory = 'none';
  if (input.role === 'elder-cane') {
    accessory = 'cane';
  } else if (input.role === 'harbor') {
    accessory = (packed & 4) === 0 ? 'hivis' : 'cap';
  } else if (input.age === 'small') {
    accessory = (packed & 2) === 0 ? 'backpack' : 'cap';
  } else if (input.role === 'jogger') {
    accessory = (packed & 4) === 0 ? 'cap' : 'sunglasses';
  } else if (input.hasDog) {
    accessory = (packed & 4) === 0 ? 'sunglasses' : 'cap';
  } else if (input.neighborhood === 'beach' || input.neighborhood === 'pier') {
    accessory = input.gender === 'woman' && (packed & 4) === 0 ? 'sunhat' : 'sunglasses';
  } else if (input.age === 'elder') {
    accessory = input.gender === 'woman' ? 'sunhat' : 'sunglasses';
  } else if (input.role === 'commuter') {
    accessory = (packed & 4) === 0 ? 'coffee' : 'backpack';
  } else if (input.age === 'young') {
    accessory = (packed & 4) === 0 ? 'backpack' : 'sunglasses';
  } else if ((packed & 8) === 0) {
    accessory = 'coffee';
  }

  return {
    age: input.age,
    gender: input.gender,
    neighborhood: input.neighborhood,
    role: input.role,
    voice: input.voice,
    stature,
    shirtHex,
    trouserHex,
    shoeHex,
    hairHex,
    accessory,
    dogLeash: input.hasDog,
    spinePitch: input.age === 'elder' ? 0.085 : 0,
    label: speakerLabel(input.neighborhood, input.gender, input.age, input.role),
  };
}
