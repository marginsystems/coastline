export type AmmoType = 'light' | 'medium' | 'shells' | 'heavy';
export type WeaponId = 'ar' | 'smg' | 'shotgun' | 'sniper';
export type Rarity = 'common' | 'uncommon' | 'rare' | 'epic' | 'legendary';

export interface AmmoDef {
  readonly name: string;
  readonly color: string;
  readonly pickup: number;
  readonly max: number;
}

export interface WeaponDef {
  readonly id: WeaponId;
  readonly name: string;
  readonly ammo: AmmoType;
  readonly auto: boolean;
  readonly damage: number;
  readonly headMult: number;
  readonly legMult: number;
  readonly pellets: number;
  readonly interval: number;
  readonly mag: number;
  readonly reloadSeconds: number;
  readonly range: number;
  readonly spread: number;
  readonly moveSpread: number;
  readonly adsSpread: number;
  readonly falloffFrom: number;
  readonly falloffMin: number;
  readonly zoom: number;
  readonly recoilUp: number;
  readonly recoilSide: number;
}

export interface RarityDef {
  readonly id: Rarity;
  readonly name: string;
  readonly color: string;
  readonly damageMult: number;
  readonly reloadMult: number;
}

export const AMMO: Readonly<Record<AmmoType, AmmoDef>> = {
  light: { name: 'Light', color: '#e0c678', pickup: 60, max: 360 },
  medium: { name: 'Medium', color: '#78b4e0', pickup: 45, max: 300 },
  shells: { name: 'Shells', color: '#e07d68', pickup: 10, max: 60 },
  heavy: { name: 'Heavy', color: '#9de088', pickup: 6, max: 36 },
};

export const RARITIES: readonly RarityDef[] = [
  { id: 'common', name: 'Common', color: '#b4bcc6', damageMult: 1.0, reloadMult: 1.0 },
  { id: 'uncommon', name: 'Uncommon', color: '#58c973', damageMult: 1.07, reloadMult: 0.95 },
  { id: 'rare', name: 'Rare', color: '#4ea2f0', damageMult: 1.13, reloadMult: 0.9 },
  { id: 'epic', name: 'Epic', color: '#b06ef2', damageMult: 1.2, reloadMult: 0.85 },
  { id: 'legendary', name: 'Legendary', color: '#f2a83b', damageMult: 1.26, reloadMult: 0.8 },
];

export const RARITY_INDEX: Readonly<Record<Rarity, number>> = {
  common: 0, uncommon: 1, rare: 2, epic: 3, legendary: 4,
};

export const WEAPONS: Readonly<Record<WeaponId, WeaponDef>> = {
  ar: {
    id: 'ar', name: 'Assault Rifle', ammo: 'medium', auto: true, damage: 21, headMult: 1.6, legMult: 0.75,
    pellets: 1, interval: 0.13, mag: 30, reloadSeconds: 2.0, range: 180, spread: 0.006, moveSpread: 0.016,
    adsSpread: 0.3, falloffFrom: 45, falloffMin: 0.6, zoom: 1.35, recoilUp: 0.0165, recoilSide: 0.006,
  },
  smg: {
    id: 'smg', name: 'SMG', ammo: 'light', auto: true, damage: 13, headMult: 1.5, legMult: 0.75,
    pellets: 1, interval: 0.072, mag: 30, reloadSeconds: 1.6, range: 90, spread: 0.016, moveSpread: 0.012,
    adsSpread: 0.55, falloffFrom: 24, falloffMin: 0.45, zoom: 1.15, recoilUp: 0.0095, recoilSide: 0.0085,
  },
  shotgun: {
    id: 'shotgun', name: 'Pump Shotgun', ammo: 'shells', auto: false, damage: 12, headMult: 1.5, legMult: 0.8,
    pellets: 10, interval: 0.92, mag: 5, reloadSeconds: 2.4, range: 42, spread: 0.058, moveSpread: 0.014,
    adsSpread: 0.78, falloffFrom: 10, falloffMin: 0.25, zoom: 1.1, recoilUp: 0.078, recoilSide: 0.016,
  },
  sniper: {
    id: 'sniper', name: 'Sniper Rifle', ammo: 'heavy', auto: false, damage: 85, headMult: 2.5, legMult: 0.8,
    pellets: 1, interval: 1.45, mag: 5, reloadSeconds: 2.7, range: 340, spread: 0.028, moveSpread: 0.04,
    adsSpread: 0.015, falloffFrom: 300, falloffMin: 1.0, zoom: 3.8, recoilUp: 0.105, recoilSide: 0.02,
  },
};

export const WEAPON_IDS: readonly WeaponId[] = ['ar', 'smg', 'shotgun', 'sniper'];

export function rarityDef(rarity: Rarity): RarityDef {
  return RARITIES[RARITY_INDEX[rarity]] ?? { id: 'common', name: 'Common', color: '#b4bcc6', damageMult: 1, reloadMult: 1 };
}

export function weaponDamageAt(id: WeaponId, rarity: Rarity, distance: number, zone: 'head' | 'body' | 'legs'): number {
  const def = WEAPONS[id];
  const r = rarityDef(rarity);
  const falloff = distance <= def.falloffFrom ? 1 : Math.max(def.falloffMin, 1 - ((distance - def.falloffFrom) / Math.max(1, def.range - def.falloffFrom)) * (1 - def.falloffMin));
  const zoneMult = zone === 'head' ? def.headMult : zone === 'legs' ? def.legMult : 1;
  return Math.round(def.damage * r.damageMult * falloff * zoneMult);
}
