import { addAmmo, addHeal, HEALS, type HealId, type Inventory } from './inventory.ts';
import { AMMO, RARITY_INDEX, rarityDef, WEAPONS, type AmmoType, type Rarity, type WeaponId } from './weapons.ts';

export const ARMORY_RULES = {
  buyRarity: 'uncommon' as Rarity,
  upgradePrices: [160, 240, 360, 520] as readonly number[],
  rarityOrder: ['common', 'uncommon', 'rare', 'epic', 'legendary'] as readonly Rarity[],
  ammoTypes: ['light', 'medium', 'shells', 'heavy'] as readonly AmmoType[],
  maxMaterials: 999,
  woodPackAmount: 300,
} as const;

export const GARAGE_ARMORY = [
  { id: 'weapon-ar', kind: 'weapon', weapon: 'ar', name: 'Assault Rifle', description: 'Balanced auto rifle with starter ammo', price: 220 },
  { id: 'weapon-smg', kind: 'weapon', weapon: 'smg', name: 'SMG', description: 'Rapid close-range submachine gun with starter ammo', price: 180 },
  { id: 'weapon-shotgun', kind: 'weapon', weapon: 'shotgun', name: 'Pump Shotgun', description: 'High-impact close burst with starter shells', price: 240 },
  { id: 'weapon-sniper', kind: 'weapon', weapon: 'sniper', name: 'Sniper Rifle', description: 'Long-range precision optic with heavy rounds', price: 340 },
  { id: 'ammo-refill', kind: 'ammo', name: 'Full Ammo Refill', description: 'Top up light, medium, shells & heavy ammo to max', price: 120 },
  { id: 'big-shield', kind: 'heal', heal: 'large_shield', name: 'Big Shield', description: '+1 Big Shield (+50 shield, up to 3)', price: 140 },
  { id: 'medkit', kind: 'heal', heal: 'medkit', name: 'Med Kit', description: '+1 Med Kit (full 100 HP, up to 2)', price: 160 },
  { id: 'wood-pack', kind: 'materials', amount: ARMORY_RULES.woodPackAmount, name: 'Timber Pack', description: '+300 wood materials (up to 999)', price: 100 },
] as const;

export type ArmoryOffer = (typeof GARAGE_ARMORY)[number];
export type ArmoryOfferId = ArmoryOffer['id'];

export interface ArmoryOfferEvaluation {
  readonly id: ArmoryOfferId;
  readonly name: string;
  readonly description: string;
  readonly price: number;
  readonly available: boolean;
  readonly affordable: boolean;
  readonly actionLabel: string;
  readonly maxed: boolean;
  readonly kind: ArmoryOffer['kind'];
  readonly currentRarity: Rarity | null;
  readonly nextRarity: Rarity | null;
  readonly stockLabel: string;
}

export interface ArmoryPurchaseResult {
  readonly ok: boolean;
  readonly cashSpent: number;
  readonly materialsDelta: number;
  readonly label: string;
}

function safeWhole(value: number): number {
  return Number.isFinite(value) ? Math.max(0, Math.floor(value)) : 0;
}

function formatPrice(amount: number): string {
  return `$${Math.max(0, Math.floor(amount))}`;
}

function findWeaponSlotIndex(inv: Inventory, weapon: WeaponId): 0 | 1 | -1 {
  const s0 = inv.slots[0];
  const s1 = inv.slots[1];
  const m0 = s0 !== null && s0.id === weapon;
  const m1 = s1 !== null && s1.id === weapon;
  if (m0 && m1) {
    return RARITY_INDEX[s0.rarity] <= RARITY_INDEX[s1.rarity] ? 0 : 1;
  }
  if (m0) return 0;
  if (m1) return 1;
  return -1;
}

function findOffer(offerId: ArmoryOfferId): ArmoryOffer | null {
  return GARAGE_ARMORY.find((entry) => entry.id === offerId) ?? null;
}

function ammoNeedsRefill(inv: Inventory): boolean {
  return ARMORY_RULES.ammoTypes.some((type) => inv.ammo[type] < AMMO[type].max);
}

function evaluateWeaponOffer(
  inv: Inventory,
  safeCash: number,
  offer: Extract<ArmoryOffer, { readonly kind: 'weapon' }>,
): ArmoryOfferEvaluation {
  const slotIdx = findWeaponSlotIndex(inv, offer.weapon);
  if (slotIdx !== -1) {
    const existing = inv.slots[slotIdx];
    const currentRarity: Rarity = existing ? existing.rarity : 'common';
    const rank = RARITY_INDEX[currentRarity];
    const nextRarity = ARMORY_RULES.rarityOrder[rank + 1] ?? null;
    if (!nextRarity) {
      return {
        id: offer.id,
        name: offer.name,
        description: `${rarityDef(currentRarity).name} tier reached`,
        price: 0,
        available: false,
        affordable: false,
        actionLabel: 'Maxed',
        maxed: true,
        kind: offer.kind,
        currentRarity,
        nextRarity: null,
        stockLabel: rarityDef(currentRarity).name,
      };
    }
    const price = ARMORY_RULES.upgradePrices[rank] ?? offer.price;
    const affordable = safeCash >= price;
    const actionLabel = affordable ? `Upgrade ${formatPrice(price)}` : `Need ${formatPrice(Math.max(1, price - safeCash))}`;
    return {
      id: offer.id,
      name: offer.name,
      description: `Upgrade ${rarityDef(currentRarity).name} → ${rarityDef(nextRarity).name}`,
      price,
      available: true,
      affordable,
      actionLabel,
      maxed: false,
      kind: offer.kind,
      currentRarity,
      nextRarity,
      stockLabel: rarityDef(currentRarity).name,
    };
  }
  const affordable = safeCash >= offer.price;
  const actionLabel = affordable ? `Buy ${formatPrice(offer.price)}` : `Need ${formatPrice(Math.max(1, offer.price - safeCash))}`;
  return {
    id: offer.id,
    name: offer.name,
    description: offer.description,
    price: offer.price,
    available: true,
    affordable,
    actionLabel,
    maxed: false,
    kind: offer.kind,
    currentRarity: null,
    nextRarity: ARMORY_RULES.buyRarity,
    stockLabel: rarityDef(ARMORY_RULES.buyRarity).name,
  };
}

function evaluateHealOffer(
  inv: Inventory,
  safeCash: number,
  offer: Extract<ArmoryOffer, { readonly kind: 'heal' }>,
): ArmoryOfferEvaluation {
  const healId: HealId = offer.heal;
  const current = inv.heals[healId];
  const cap = HEALS[healId].cap;
  const maxed = current >= cap;
  const available = !maxed;
  const affordable = available && safeCash >= offer.price;
  const actionLabel = maxed
    ? 'Full'
    : affordable
      ? `Buy ${formatPrice(offer.price)}`
      : `Need ${formatPrice(Math.max(1, offer.price - safeCash))}`;
  return {
    id: offer.id,
    name: offer.name,
    description: offer.description,
    price: offer.price,
    available,
    affordable,
    actionLabel,
    maxed,
    kind: offer.kind,
    currentRarity: null,
    nextRarity: null,
    stockLabel: `${current}/${cap}`,
  };
}

export function evaluateArmoryOffer(
  inv: Inventory,
  materials: number,
  cash: number,
  offerId: ArmoryOfferId,
): ArmoryOfferEvaluation {
  const offer = findOffer(offerId);
  const safeCash = safeWhole(cash);
  const safeMaterials = safeWhole(materials);
  if (!offer) {
    return {
      id: offerId,
      name: '',
      description: '',
      price: 0,
      available: false,
      affordable: false,
      actionLabel: 'Unavailable',
      maxed: true,
      kind: 'ammo',
      currentRarity: null,
      nextRarity: null,
      stockLabel: '',
    };
  }
  if (offer.kind === 'weapon') return evaluateWeaponOffer(inv, safeCash, offer);
  if (offer.kind === 'heal') return evaluateHealOffer(inv, safeCash, offer);
  if (offer.kind === 'ammo') {
    const maxed = !ammoNeedsRefill(inv);
    const available = !maxed;
    const affordable = available && safeCash >= offer.price;
    const actionLabel = maxed
      ? 'Full'
      : affordable
        ? `Buy ${formatPrice(offer.price)}`
        : `Need ${formatPrice(Math.max(1, offer.price - safeCash))}`;
    return {
      id: offer.id,
      name: offer.name,
      description: offer.description,
      price: offer.price,
      available,
      affordable,
      actionLabel,
      maxed,
      kind: offer.kind,
      currentRarity: null,
      nextRarity: null,
      stockLabel: maxed ? 'Full' : 'Refill',
    };
  }
  const maxed = safeMaterials >= ARMORY_RULES.maxMaterials;
  const available = !maxed;
  const affordable = available && safeCash >= offer.price;
  const actionLabel = maxed
    ? 'Full'
    : affordable
      ? `Buy ${formatPrice(offer.price)}`
      : `Need ${formatPrice(Math.max(1, offer.price - safeCash))}`;
  return {
    id: offer.id,
    name: offer.name,
    description: offer.description,
    price: offer.price,
    available,
    affordable,
    actionLabel,
    maxed,
    kind: offer.kind,
    currentRarity: null,
    nextRarity: null,
    stockLabel: `${safeMaterials}/${ARMORY_RULES.maxMaterials}`,
  };
}

export function applyArmoryPurchase(
  inv: Inventory,
  materials: number,
  cash: number,
  offerId: ArmoryOfferId,
): ArmoryPurchaseResult {
  const offer = findOffer(offerId);
  if (!offer) return { ok: false, cashSpent: 0, materialsDelta: 0, label: '' };
  const evaluation = evaluateArmoryOffer(inv, materials, cash, offerId);
  if (!evaluation.available || !evaluation.affordable) {
    return { ok: false, cashSpent: 0, materialsDelta: 0, label: '' };
  }
  if (offer.kind === 'weapon') {
    const weaponDef = WEAPONS[offer.weapon];
    const existingIdx = findWeaponSlotIndex(inv, offer.weapon);
    if (existingIdx !== -1 && evaluation.nextRarity) {
      inv.slots[existingIdx] = {
        id: offer.weapon,
        rarity: evaluation.nextRarity,
        mag: weaponDef.mag,
      };
      if (inv.activeSlot === existingIdx + 1) {
        inv.reloading = 0;
        inv.reloadTotal = 0;
      }
      return {
        ok: true,
        cashSpent: evaluation.price,
        materialsDelta: 0,
        label: `${rarityDef(evaluation.nextRarity).name} ${offer.name}`,
      };
    }
    const targetIdx: 0 | 1 = !inv.slots[0]
      ? 0
      : !inv.slots[1]
        ? 1
        : inv.activeSlot === 2
          ? 1
          : inv.activeSlot === 1
            ? 0
            : inv.lastWeaponSlot;
    inv.slots[targetIdx] = {
      id: offer.weapon,
      rarity: ARMORY_RULES.buyRarity,
      mag: weaponDef.mag,
    };
    inv.activeSlot = targetIdx + 1;
    inv.lastWeaponSlot = targetIdx;
    inv.reloading = 0;
    inv.reloadTotal = 0;
    inv.using = null;
    addAmmo(inv, weaponDef.ammo, AMMO[weaponDef.ammo].pickup);
    return {
      ok: true,
      cashSpent: evaluation.price,
      materialsDelta: 0,
      label: `${rarityDef(ARMORY_RULES.buyRarity).name} ${offer.name}`,
    };
  }
  if (offer.kind === 'ammo') {
    for (const type of ARMORY_RULES.ammoTypes) {
      addAmmo(inv, type, AMMO[type].max);
    }
    return {
      ok: true,
      cashSpent: evaluation.price,
      materialsDelta: 0,
      label: offer.name,
    };
  }
  if (offer.kind === 'heal') {
    addHeal(inv, offer.heal, 1);
    return {
      ok: true,
      cashSpent: evaluation.price,
      materialsDelta: 0,
      label: offer.name,
    };
  }
  const safeMaterials = safeWhole(materials);
  const delta = Math.min(offer.amount, Math.max(0, ARMORY_RULES.maxMaterials - safeMaterials));
  return {
    ok: true,
    cashSpent: evaluation.price,
    materialsDelta: delta,
    label: `+${delta} Wood`,
  };
}
