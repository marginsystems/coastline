import type { CarTune } from './tuning.ts';
import type { GarageUpgradeId } from './world/garage-upgrades.ts';

export const COSMETICS_STORAGE = {
  storageKey: 'coastline:cosmetics:v1',
  version: 1,
  underglowKitKey: 'underglow',
  underglowKitPrice: 240,
} as const;

export const STOCK_PAINTS = [
  { id: 'silver', name: 'Midnight Silver', swatch: '#7d8896', colour: 0x768394, metalness: 0.50, roughness: 0.24, clearcoat: 0.78, clearcoatRoughness: 0.115, price: 0 },
  { id: 'olive', name: 'Morax Olive', swatch: '#525f36', colour: 0x485430, metalness: 0.36, roughness: 0.28, clearcoat: 0.78, clearcoatRoughness: 0.115, price: 0 },
  { id: 'blue', name: 'Bayside Blue', swatch: '#1e5cc4', colour: 0x1348a4, metalness: 0.42, roughness: 0.26, clearcoat: 0.78, clearcoatRoughness: 0.115, price: 0 },
  { id: 'white', name: 'Pearl White', swatch: '#e2e6eb', colour: 0xdce1e8, metalness: 0.14, roughness: 0.26, clearcoat: 0.78, clearcoatRoughness: 0.115, price: 0 },
  { id: 'red', name: 'Crimson Red', swatch: '#b81c22', colour: 0xa41118, metalness: 0.38, roughness: 0.26, clearcoat: 0.78, clearcoatRoughness: 0.115, price: 0 },
  { id: 'cream', name: 'Heritage Cream', swatch: '#c8bea4', colour: 0xc8bea4, metalness: 0.14, roughness: 0.28, clearcoat: 0.78, clearcoatRoughness: 0.12, price: 0 },
  { id: 'black', name: 'Obsidian Black', swatch: '#1d222b', colour: 0x12161d, metalness: 0.34, roughness: 0.24, clearcoat: 0.78, clearcoatRoughness: 0.115, price: 0 },
] as const;

export const CUSTOM_PAINTS = [
  { id: 'sunset', name: 'Malibu Coral', swatch: '#e0583e', colour: 0xe0583e, metalness: 0.40, roughness: 0.26, clearcoat: 0.78, clearcoatRoughness: 0.115, price: 180 },
  { id: 'emerald', name: 'Pacific Emerald', swatch: '#1d7a5f', colour: 0x1d7a5f, metalness: 0.44, roughness: 0.26, clearcoat: 0.78, clearcoatRoughness: 0.115, price: 180 },
  { id: 'midnight', name: 'Midnight Plum', swatch: '#3d265c', colour: 0x3d265c, metalness: 0.46, roughness: 0.25, clearcoat: 0.78, clearcoatRoughness: 0.115, price: 180 },
] as const;

export const COSMETIC_CATALOG = {
  paint: [...STOCK_PAINTS, ...CUSTOM_PAINTS],
  underglow: [
    { id: 'off', name: 'Off', swatch: '#202633', colour: 0x000000, price: 0 },
    { id: 'cyan', name: 'Neon Cyan', swatch: '#4ae8ff', colour: 0x4ae8ff, price: COSMETICS_STORAGE.underglowKitPrice },
    { id: 'magenta', name: 'Sunset Pink', swatch: '#ff4eb8', colour: 0xff4eb8, price: COSMETICS_STORAGE.underglowKitPrice },
    { id: 'amber', name: 'Malibu Gold', swatch: '#ffaa38', colour: 0xffaa38, price: COSMETICS_STORAGE.underglowKitPrice },
    { id: 'emerald', name: 'Jade Pulse', swatch: '#30e898', colour: 0x30e898, price: COSMETICS_STORAGE.underglowKitPrice },
    { id: 'crimson', name: 'Crimson Glow', swatch: '#ff3b4a', colour: 0xff3b4a, price: COSMETICS_STORAGE.underglowKitPrice },
  ],
  rimFinish: [
    { id: 'alloy', name: 'Brushed Alloy', shortName: 'Alloy', swatch: '#c6cdd6', colour: 0xc6cdd6, metalness: 0.86, roughness: 0.24, price: 0 },
    { id: 'graphite', name: 'Satin Graphite', shortName: 'Graphite', swatch: '#4a505c', colour: 0x3f4550, metalness: 0.78, roughness: 0.3, price: 160 },
    { id: 'gold', name: 'Bronze Gold', shortName: 'Gold', swatch: '#cfa24e', colour: 0xc49540, metalness: 0.88, roughness: 0.22, price: 160 },
    { id: 'chrome', name: 'Mirror Chrome', shortName: 'Chrome', swatch: '#eef3f9', colour: 0xf0f4f9, metalness: 0.98, roughness: 0.08, price: 160 },
  ],
  windowTint: [
    { id: 'clear', name: 'Factory Clear', shortName: 'Clear', swatch: '#8ab4c8', colour: 0x263442, opacity: 0.6, price: 0 },
    { id: 'smoked', name: 'Smoked Tint', shortName: 'Smoked', swatch: '#3d4754', colour: 0x151b24, opacity: 0.78, price: 110 },
    { id: 'limo', name: 'Limo Black', shortName: 'Limo', swatch: '#14171f', colour: 0x07090d, opacity: 0.92, price: 190 },
  ],
  headlightTint: [
    { id: 'warm', name: 'Warm Halogen', shortName: 'Warm', swatch: '#fff5dc', colour: 0xfff7e6, rgb: [1.0, 0.97, 0.9] as const, price: 0 },
    { id: 'xenon', name: 'Ice Xenon', shortName: 'Xenon', swatch: '#a8e4ff', colour: 0xb6e8ff, rgb: [0.74, 0.92, 1.0] as const, price: 120 },
    { id: 'amber', name: 'GT3 Amber', shortName: 'Amber', swatch: '#ffb838', colour: 0xffb838, rgb: [1.0, 0.72, 0.22] as const, price: 120 },
  ],
} as const;

export const COSMETIC_UNLOCK_KEYS = [
  'sunset',
  'emerald',
  'midnight',
  'underglow',
  'graphite',
  'gold',
  'chrome',
  'smoked',
  'limo',
  'xenon',
  'amber',
] as const;

export const COUPE_SPEC_TUNE = {
  min: 0,
  max: 100,
  topSpeedBase: 68,
  topSpeedAccelWeight: 20,
  topSpeedEcuBonus: 10,
  topSpeedSpoilerBonus: 4,
  topSpeedNitroBonus: 14,
  accelBase: 64,
  accelScaleWeight: 120,
  accelEcuBonus: 16,
  accelNitroBonus: 10,
  accelTyresBonus: 4,
  gripBase: 56,
  gripScaleWeight: 45,
  gripSlideWeight: 15,
  gripDampersBonus: 7,
  gripTyresBonus: 12,
  gripSpoilerBonus: 5,
  gripBrakesBonus: 3,
  brakesBase: 60,
  brakesGripWeight: 15,
  brakesUpgradeBonus: 24,
  brakesTyresBonus: 6,
  brakesDampersBonus: 4,
  nitroBase: 54,
  nitroUpgradeBonus: 38,
  nitroEcuBonus: 4,
  armorBase: 52,
  armorUpgradeBonus: 42,
  armorDampersBonus: 2,
} as const;

export type CosmeticPaintId = (typeof COSMETIC_CATALOG.paint)[number]['id'];
export type CustomPaintId = (typeof CUSTOM_PAINTS)[number]['id'];
export type UnderglowId = (typeof COSMETIC_CATALOG.underglow)[number]['id'];
export type RimFinishId = (typeof COSMETIC_CATALOG.rimFinish)[number]['id'];
export type WindowTintId = (typeof COSMETIC_CATALOG.windowTint)[number]['id'];
export type HeadlightTintId = (typeof COSMETIC_CATALOG.headlightTint)[number]['id'];
export type CosmeticCategory = keyof typeof COSMETIC_CATALOG;
export type CosmeticUnlockKey = (typeof COSMETIC_UNLOCK_KEYS)[number];

export interface CosmeticValueMap {
  readonly paint: CosmeticPaintId;
  readonly underglow: UnderglowId;
  readonly rimFinish: RimFinishId;
  readonly windowTint: WindowTintId;
  readonly headlightTint: HeadlightTintId;
}

export type CosmeticOptionId = CosmeticValueMap[CosmeticCategory];

export interface GarageCosmetics {
  readonly paint: CosmeticPaintId;
  readonly underglow: UnderglowId;
  readonly rimFinish: RimFinishId;
  readonly windowTint: WindowTintId;
  readonly headlightTint: HeadlightTintId;
  readonly owned: readonly CosmeticUnlockKey[];
}

export interface CosmeticSelectResult {
  readonly state: GarageCosmetics;
  readonly cashDelta: number;
  readonly changed: boolean;
  readonly purchased: boolean;
  readonly label: string;
}

export interface CoupeSpecs {
  readonly topSpeed: number;
  readonly accel: number;
  readonly grip: number;
  readonly brakes: number;
  readonly nitro: number;
  readonly armor: number;
}

export interface CoupeSpecsPreview {
  readonly current: CoupeSpecs;
  readonly preview: CoupeSpecs;
}

export const emptyGarageCosmetics = (): GarageCosmetics => ({
  paint: 'silver',
  underglow: 'off',
  rimFinish: 'alloy',
  windowTint: 'clear',
  headlightTint: 'warm',
  owned: [],
});

interface CatalogLookup {
  readonly id: string;
  readonly name: string;
  readonly price: number;
}

function findCatalogItem(category: CosmeticCategory, id: string): CatalogLookup | null {
  const list: readonly CatalogLookup[] = COSMETIC_CATALOG[category];
  return list.find((entry) => entry.id === id) ?? null;
}

function unlockKeyFor(category: CosmeticCategory, id: string): CosmeticUnlockKey | null {
  const item = findCatalogItem(category, id);
  if (!item || item.price <= 0) return null;
  if (category === 'underglow') return COSMETICS_STORAGE.underglowKitKey;
  return COSMETIC_UNLOCK_KEYS.find((key) => key === id) ?? null;
}

function normalizeOwned(value: unknown): CosmeticUnlockKey[] {
  if (!Array.isArray(value)) return [];
  return COSMETIC_UNLOCK_KEYS.filter((key) => value.includes(key));
}

function isPaintId(value: unknown): value is CosmeticPaintId {
  return typeof value === 'string' && COSMETIC_CATALOG.paint.some((item) => item.id === value);
}

function isUnderglowId(value: unknown): value is UnderglowId {
  return typeof value === 'string' && COSMETIC_CATALOG.underglow.some((item) => item.id === value);
}

function isRimFinishId(value: unknown): value is RimFinishId {
  return typeof value === 'string' && COSMETIC_CATALOG.rimFinish.some((item) => item.id === value);
}

function isWindowTintId(value: unknown): value is WindowTintId {
  return typeof value === 'string' && COSMETIC_CATALOG.windowTint.some((item) => item.id === value);
}

function isHeadlightTintId(value: unknown): value is HeadlightTintId {
  return typeof value === 'string' && COSMETIC_CATALOG.headlightTint.some((item) => item.id === value);
}

export function isCosmeticOwned<C extends CosmeticCategory>(state: GarageCosmetics, category: C, id: CosmeticValueMap[C]): boolean;
export function isCosmeticOwned(state: GarageCosmetics, category: CosmeticCategory, id: string): boolean;
export function isCosmeticOwned(state: GarageCosmetics, category: CosmeticCategory, id: string): boolean {
  const item = findCatalogItem(category, id);
  if (!item) return false;
  const key = unlockKeyFor(category, id);
  if (key === null) return true;
  return state.owned.includes(key);
}

export function cosmeticPrice<C extends CosmeticCategory>(category: C, id: CosmeticValueMap[C]): number;
export function cosmeticPrice(category: CosmeticCategory, id: string): number;
export function cosmeticPrice(category: CosmeticCategory, id: string): number {
  const item = findCatalogItem(category, id);
  return item ? item.price : 0;
}

export function parseGarageCosmetics(raw: string | null): GarageCosmetics {
  if (!raw) return emptyGarageCosmetics();
  try {
    const saved: unknown = JSON.parse(raw);
    if (!saved || typeof saved !== 'object' || !('version' in saved) || saved.version !== COSMETICS_STORAGE.version) {
      return emptyGarageCosmetics();
    }
    const owned = normalizeOwned('owned' in saved ? saved.owned : []);
    const base: GarageCosmetics = { ...emptyGarageCosmetics(), owned };
    const paint = 'paint' in saved && isPaintId(saved.paint) && isCosmeticOwned(base, 'paint', saved.paint)
      ? saved.paint : base.paint;
    const underglow = 'underglow' in saved && isUnderglowId(saved.underglow) && isCosmeticOwned(base, 'underglow', saved.underglow)
      ? saved.underglow : base.underglow;
    const rimFinish = 'rimFinish' in saved && isRimFinishId(saved.rimFinish) && isCosmeticOwned(base, 'rimFinish', saved.rimFinish)
      ? saved.rimFinish : base.rimFinish;
    const windowTint = 'windowTint' in saved && isWindowTintId(saved.windowTint) && isCosmeticOwned(base, 'windowTint', saved.windowTint)
      ? saved.windowTint : base.windowTint;
    const headlightTint = 'headlightTint' in saved && isHeadlightTintId(saved.headlightTint) && isCosmeticOwned(base, 'headlightTint', saved.headlightTint)
      ? saved.headlightTint : base.headlightTint;
    return { paint, underglow, rimFinish, windowTint, headlightTint, owned };
  } catch {
    return emptyGarageCosmetics();
  }
}

export function serializeGarageCosmetics(state: GarageCosmetics): string {
  return JSON.stringify({ version: COSMETICS_STORAGE.version, ...state });
}

function withCategoryValue(state: GarageCosmetics, category: CosmeticCategory, id: string, owned: readonly CosmeticUnlockKey[]): GarageCosmetics {
  if (category === 'paint' && isPaintId(id)) return { ...state, paint: id, owned };
  if (category === 'underglow' && isUnderglowId(id)) return { ...state, underglow: id, owned };
  if (category === 'rimFinish' && isRimFinishId(id)) return { ...state, rimFinish: id, owned };
  if (category === 'windowTint' && isWindowTintId(id)) return { ...state, windowTint: id, owned };
  if (category === 'headlightTint' && isHeadlightTintId(id)) return { ...state, headlightTint: id, owned };
  return state;
}

export function selectCosmetic<C extends CosmeticCategory>(
  state: GarageCosmetics,
  cash: number,
  category: C,
  id: CosmeticValueMap[C],
): CosmeticSelectResult;
export function selectCosmetic(
  state: GarageCosmetics,
  cash: number,
  category: CosmeticCategory,
  id: string,
): CosmeticSelectResult;
export function selectCosmetic(
  state: GarageCosmetics,
  cash: number,
  category: CosmeticCategory,
  id: string,
): CosmeticSelectResult {
  const item = findCatalogItem(category, id);
  if (!item) return { state, cashDelta: 0, changed: false, purchased: false, label: '' };
  if (state[category] === id) {
    return { state, cashDelta: 0, changed: false, purchased: false, label: item.name };
  }
  const key = unlockKeyFor(category, id);
  if (key === null || state.owned.includes(key)) {
    return {
      state: withCategoryValue(state, category, id, state.owned),
      cashDelta: 0,
      changed: true,
      purchased: false,
      label: item.name,
    };
  }
  const safeCash = Number.isFinite(cash) ? Math.max(0, Math.floor(cash)) : 0;
  if (safeCash < item.price) {
    return { state, cashDelta: 0, changed: false, purchased: false, label: item.name };
  }
  const nextOwned = COSMETIC_UNLOCK_KEYS.filter((entry) => entry === key || state.owned.includes(entry));
  return {
    state: withCategoryValue(state, category, id, nextOwned),
    cashDelta: -item.price,
    changed: true,
    purchased: true,
    label: item.name,
  };
}

function clampSpec(value: number): number {
  return Math.min(COUPE_SPEC_TUNE.max, Math.max(COUPE_SPEC_TUNE.min, Math.round(value)));
}

export function computeCoupeSpecs(tune: CarTune, fittedUpgrades: readonly GarageUpgradeId[]): CoupeSpecs {
  const hasDampers = fittedUpgrades.includes('dampers');
  const hasTyres = fittedUpgrades.includes('tyres');
  const hasEcu = fittedUpgrades.includes('ecu');
  const hasSpoiler = fittedUpgrades.includes('carbon-spoiler');
  const hasBrakes = fittedUpgrades.includes('brakes');
  const hasNitro = fittedUpgrades.includes('nitro');
  const hasArmor = fittedUpgrades.includes('armor');

  const topSpeed = clampSpec(
    COUPE_SPEC_TUNE.topSpeedBase
      + (tune.accelScale - 1) * COUPE_SPEC_TUNE.topSpeedAccelWeight
      + (hasEcu ? COUPE_SPEC_TUNE.topSpeedEcuBonus : 0)
      + (hasSpoiler ? COUPE_SPEC_TUNE.topSpeedSpoilerBonus : 0)
      + (hasNitro ? COUPE_SPEC_TUNE.topSpeedNitroBonus : 0),
  );
  const accel = clampSpec(
    COUPE_SPEC_TUNE.accelBase
      + (tune.accelScale - 1) * COUPE_SPEC_TUNE.accelScaleWeight
      + (hasEcu ? COUPE_SPEC_TUNE.accelEcuBonus : 0)
      + (hasNitro ? COUPE_SPEC_TUNE.accelNitroBonus : 0)
      + (hasTyres ? COUPE_SPEC_TUNE.accelTyresBonus : 0),
  );
  const grip = clampSpec(
    COUPE_SPEC_TUNE.gripBase
      + (tune.gripScale - 1) * COUPE_SPEC_TUNE.gripScaleWeight
      + (tune.slideGripScale - 1) * COUPE_SPEC_TUNE.gripSlideWeight
      + (hasDampers ? COUPE_SPEC_TUNE.gripDampersBonus : 0)
      + (hasTyres ? COUPE_SPEC_TUNE.gripTyresBonus : 0)
      + (hasSpoiler ? COUPE_SPEC_TUNE.gripSpoilerBonus : 0)
      + (hasBrakes ? COUPE_SPEC_TUNE.gripBrakesBonus : 0),
  );
  const brakes = clampSpec(
    COUPE_SPEC_TUNE.brakesBase
      + (tune.gripScale - 1) * COUPE_SPEC_TUNE.brakesGripWeight
      + (hasBrakes ? COUPE_SPEC_TUNE.brakesUpgradeBonus : 0)
      + (hasTyres ? COUPE_SPEC_TUNE.brakesTyresBonus : 0)
      + (hasDampers ? COUPE_SPEC_TUNE.brakesDampersBonus : 0),
  );
  const nitro = clampSpec(
    COUPE_SPEC_TUNE.nitroBase
      + (hasNitro ? COUPE_SPEC_TUNE.nitroUpgradeBonus : 0)
      + (hasEcu ? COUPE_SPEC_TUNE.nitroEcuBonus : 0),
  );
  const armor = clampSpec(
    COUPE_SPEC_TUNE.armorBase
      + (hasArmor ? COUPE_SPEC_TUNE.armorUpgradeBonus : 0)
      + (hasDampers ? COUPE_SPEC_TUNE.armorDampersBonus : 0),
  );
  return { topSpeed, accel, grip, brakes, nitro, armor };
}

export function previewUpgradeSpecs(
  tune: CarTune,
  fittedUpgrades: readonly GarageUpgradeId[],
  candidateId: GarageUpgradeId | null,
): CoupeSpecsPreview {
  const current = computeCoupeSpecs(tune, fittedUpgrades);
  if (!candidateId) return { current, preview: current };
  const nextFitted = fittedUpgrades.includes(candidateId)
    ? fittedUpgrades.filter((id) => id !== candidateId)
    : [...fittedUpgrades, candidateId];
  return { current, preview: computeCoupeSpecs(tune, nextFitted) };
}

export const findPaintCosmetic = (id: CosmeticPaintId) =>
  COSMETIC_CATALOG.paint.find((item) => item.id === id) ?? COSMETIC_CATALOG.paint[0];

export const findUnderglowCosmetic = (id: UnderglowId) =>
  COSMETIC_CATALOG.underglow.find((item) => item.id === id) ?? COSMETIC_CATALOG.underglow[0];

export const findRimFinishCosmetic = (id: RimFinishId) =>
  COSMETIC_CATALOG.rimFinish.find((item) => item.id === id) ?? COSMETIC_CATALOG.rimFinish[0];

export const findWindowTintCosmetic = (id: WindowTintId) =>
  COSMETIC_CATALOG.windowTint.find((item) => item.id === id) ?? COSMETIC_CATALOG.windowTint[0];

export const findHeadlightTintCosmetic = (id: HeadlightTintId) =>
  COSMETIC_CATALOG.headlightTint.find((item) => item.id === id) ?? COSMETIC_CATALOG.headlightTint[0];
