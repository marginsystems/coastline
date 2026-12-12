import { SHELL_RELOAD } from './gunplay.ts';
import { THROWABLE_DEFS, THROWABLE_KINDS, type ThrowableKind } from './throwables.ts';
import { AMMO, RARITY_INDEX, WEAPONS, rarityDef, type AmmoType, type Rarity, type WeaponId } from './weapons.ts';

export type HealId = 'small_hp' | 'large_hp' | 'medkit' | 'small_shield' | 'large_shield';

export interface HealDef {
  readonly id: HealId;
  readonly name: string;
  readonly stat: 'hp' | 'shield';
  readonly amount: number;
  readonly useSeconds: number;
  readonly cap: number;
  readonly slot: number;
}

export const HEALS: Readonly<Record<HealId, HealDef>> = {
  small_hp: { id: 'small_hp', name: 'Small Bandage', stat: 'hp', amount: 25, useSeconds: 1.0, cap: 6, slot: 3 },
  large_hp: { id: 'large_hp', name: 'First Aid', stat: 'hp', amount: 50, useSeconds: 2.0, cap: 3, slot: 4 },
  medkit: { id: 'medkit', name: 'Med Kit', stat: 'hp', amount: 100, useSeconds: 3.5, cap: 2, slot: 5 },
  small_shield: { id: 'small_shield', name: 'Mini Shield', stat: 'shield', amount: 25, useSeconds: 1.0, cap: 6, slot: 6 },
  large_shield: { id: 'large_shield', name: 'Big Shield', stat: 'shield', amount: 50, useSeconds: 2.0, cap: 3, slot: 7 },
};

export const HEAL_TUNE = {
  criticalHpThreshold: 50,
  medkitMissingThreshold: 60,
  largeHpMissingThreshold: 30,
  largeShieldMissingThreshold: 35,
  slotSwitchCooldown: 0.22,
} as const;

export const HEAL_BY_SLOT: Readonly<Record<number, HealId>> = {
  3: 'small_hp',
  4: 'large_hp',
  5: 'medkit',
  6: 'small_shield',
  7: 'large_shield',
};

export interface WeaponSlot {
  readonly id: WeaponId;
  readonly rarity: Rarity;
  mag: number;
}

export interface UseState {
  readonly heal: HealId;
  remaining: number;
  readonly total: number;
}

export interface Inventory {
  slots: [WeaponSlot | null, WeaponSlot | null];
  activeSlot: number;
  lastWeaponSlot: 0 | 1;
  ammo: Record<AmmoType, number>;
  heals: Record<HealId, number>;
  throwables: Record<ThrowableKind, number>;
  activeThrowable: ThrowableKind;
  cooldown: number;
  reloading: number;
  reloadTotal: number;
  shellReloading?: boolean;
  activeReloadAttempted?: boolean;
  activeReloadResult?: 'none' | 'perfect' | 'jam';
  using: UseState | null;
}

export function createInventory(): Inventory {
  return {
    slots: [null, null],
    activeSlot: 1,
    lastWeaponSlot: 0,
    ammo: { light: 0, medium: 0, shells: 0, heavy: 0 },
    heals: { small_hp: 0, large_hp: 0, medkit: 0, small_shield: 0, large_shield: 0 },
    throwables: { frag: 0, smoke: 0, emp: 0 },
    activeThrowable: 'frag',
    cooldown: 0,
    reloading: 0,
    reloadTotal: 0,
    shellReloading: false,
    activeReloadAttempted: false,
    activeReloadResult: 'none',
    using: null,
  };
}

export function giveFreeroamLoadout(inv: Inventory): void {
  inv.slots = [
    { id: 'ar', rarity: 'common', mag: WEAPONS.ar.mag },
    { id: 'shotgun', rarity: 'common', mag: WEAPONS.shotgun.mag },
  ];
  inv.activeSlot = 1;
  inv.lastWeaponSlot = 0;
  inv.ammo = { light: 90, medium: 120, shells: 18, heavy: 6 };
  inv.heals = { small_hp: 2, large_hp: 0, medkit: 0, small_shield: 1, large_shield: 0 };
  inv.throwables = {
    frag: THROWABLE_DEFS.frag.startCount,
    smoke: THROWABLE_DEFS.smoke.startCount,
    emp: THROWABLE_DEFS.emp.startCount,
  };
  inv.activeThrowable = 'frag';
  inv.cooldown = 0;
  inv.reloading = 0;
  inv.reloadTotal = 0;
  inv.shellReloading = false;
  inv.activeReloadAttempted = false;
  inv.activeReloadResult = 'none';
  inv.using = null;
}

export function clearReloadState(inv: Inventory): void {
  inv.reloading = 0;
  inv.reloadTotal = 0;
  inv.shellReloading = false;
  inv.activeReloadAttempted = false;
  inv.activeReloadResult = 'none';
}

export function activeWeapon(inv: Inventory): WeaponSlot | null {
  if (inv.activeSlot === 1) return inv.slots[0];
  if (inv.activeSlot === 2) return inv.slots[1];
  return null;
}

export function selectHotbar(inv: Inventory, slot: number): boolean {
  if (slot < 1 || slot > 7) return false;
  if (slot === inv.activeSlot) return false;
  if (slot === 1 && !inv.slots[0]) return false;
  if (slot === 2 && !inv.slots[1]) return false;
  const heal = HEAL_BY_SLOT[slot];
  if (heal && inv.heals[heal] <= 0) return false;
  inv.activeSlot = slot;
  if (slot === 1) inv.lastWeaponSlot = 0;
  if (slot === 2) inv.lastWeaponSlot = 1;
  clearReloadState(inv);
  inv.using = null;
  inv.cooldown = Math.max(inv.cooldown, HEAL_TUNE.slotSwitchCooldown);
  return true;
}

export function pickQuickHeal(
  inv: Inventory,
  hp: number,
  shield: number,
  maxHp = 100,
  maxShield = 100,
): HealId | null {
  const hpMiss = Math.max(0, maxHp - hp);
  const shMiss = Math.max(0, maxShield - shield);
  const pickHp = (): HealId | null => {
    if (hpMiss <= 0) return null;
    const order: readonly HealId[] = hpMiss >= HEAL_TUNE.medkitMissingThreshold
      ? ['medkit', 'large_hp', 'small_hp']
      : hpMiss >= HEAL_TUNE.largeHpMissingThreshold
        ? ['large_hp', 'small_hp', 'medkit']
        : ['small_hp', 'large_hp', 'medkit'];
    return order.find((id) => inv.heals[id] > 0) ?? null;
  };
  const pickShield = (): HealId | null => {
    if (shMiss <= 0) return null;
    const order: readonly HealId[] = shMiss >= HEAL_TUNE.largeShieldMissingThreshold
      ? ['large_shield', 'small_shield']
      : ['small_shield', 'large_shield'];
    return order.find((id) => inv.heals[id] > 0) ?? null;
  };
  if (hp <= HEAL_TUNE.criticalHpThreshold && hpMiss > 0) return pickHp() ?? pickShield();
  return pickShield() ?? pickHp();
}

export function tryStartHeal(
  inv: Inventory,
  healId: HealId,
  hp: number,
  shield: number,
  maxHp = 100,
  maxShield = 100,
): boolean {
  if (inv.using || inv.heals[healId] <= 0) return false;
  const def = HEALS[healId];
  if (def.stat === 'hp' ? hp >= maxHp : shield >= maxShield) return false;
  inv.activeSlot = def.slot;
  clearReloadState(inv);
  inv.using = { heal: healId, remaining: def.useSeconds, total: def.useSeconds };
  return true;
}

export function completeHealUse(
  inv: Inventory,
  hp: number,
  shield: number,
  maxHp = 100,
  maxShield = 100,
): { readonly hp: number; readonly shield: number; readonly heal: HealId } | null {
  if (!inv.using) return null;
  const def = HEALS[inv.using.heal];
  const nextHp = def.stat === 'hp' ? Math.min(maxHp, hp + def.amount) : hp;
  const nextShield = def.stat === 'shield' ? Math.min(maxShield, shield + def.amount) : shield;
  inv.heals[def.id] = Math.max(0, inv.heals[def.id] - 1);
  inv.using = null;
  const preferred = inv.lastWeaponSlot + 1;
  if (!selectHotbar(inv, preferred) && !selectHotbar(inv, preferred === 1 ? 2 : 1)) {
    let fallbackHeal = false;
    for (let slot = 3; slot <= 7; slot++) {
      if (selectHotbar(inv, slot)) {
        fallbackHeal = true;
        break;
      }
    }
    if (!fallbackHeal && inv.heals[def.id] <= 0) inv.activeSlot = 1;
  }
  return { hp: nextHp, shield: nextShield, heal: def.id };
}

export function swapWeaponSlot(inv: Inventory): boolean {
  if (inv.activeSlot === 0 || inv.activeSlot > 2) {
    const preferred = inv.lastWeaponSlot + 1;
    return selectHotbar(inv, preferred) || selectHotbar(inv, preferred === 1 ? 2 : 1);
  }
  const next = inv.activeSlot === 1 ? 2 : 1;
  return selectHotbar(inv, next);
}

export function addAmmo(inv: Inventory, type: AmmoType, count: number): number {
  const max = AMMO[type].max;
  const before = inv.ammo[type];
  inv.ammo[type] = Math.min(max, before + count);
  return inv.ammo[type] - before;
}

export function addHeal(inv: Inventory, id: HealId, count: number): number {
  const cap = HEALS[id].cap;
  const before = inv.heals[id];
  inv.heals[id] = Math.min(cap, before + count);
  return inv.heals[id] - before;
}

export function pickupWeapon(inv: Inventory, id: WeaponId, rarity: Rarity, mag: number, forceSwap: boolean): WeaponSlot | null {
  const incoming: WeaponSlot = { id, rarity, mag };
  const incomingRank = RARITY_INDEX[rarity];
  for (let i = 0; i < 2; i++) {
    const existing = inv.slots[i];
    if (existing && existing.id === id) {
      if (incomingRank > RARITY_INDEX[existing.rarity]) {
        inv.slots[i] = incoming;
        if (inv.activeSlot === i + 1) clearReloadState(inv);
        return existing;
      }
      if (!forceSwap) return null;
    }
  }
  if (!inv.slots[0]) {
    inv.slots[0] = incoming;
    if (inv.activeSlot > 2 || !activeWeapon(inv)) {
      inv.activeSlot = 1;
      inv.lastWeaponSlot = 0;
    }
    return null;
  }
  if (!inv.slots[1]) {
    inv.slots[1] = incoming;
    return null;
  }
  if (!forceSwap) return null;
  const replaceIdx = inv.activeSlot === 2 ? 1 : inv.activeSlot === 1 ? 0 : inv.lastWeaponSlot;
  const dropped = inv.slots[replaceIdx];
  inv.slots[replaceIdx] = incoming;
  inv.activeSlot = replaceIdx + 1;
  inv.lastWeaponSlot = replaceIdx;
  clearReloadState(inv);
  return dropped;
}

export function startReload(inv: Inventory, shellByShell = false): boolean {
  const weapon = activeWeapon(inv);
  if (!weapon || inv.reloading > 0) return false;
  const def = WEAPONS[weapon.id];
  if (weapon.mag >= def.mag || inv.ammo[def.ammo] <= 0) return false;
  const rMult = rarityDef(weapon.rarity).reloadMult;
  inv.activeReloadAttempted = false;
  inv.activeReloadResult = 'none';
  if (shellByShell && weapon.id === 'shotgun') {
    inv.shellReloading = true;
    inv.reloading = SHELL_RELOAD.firstShellSec;
    inv.reloadTotal = SHELL_RELOAD.firstShellSec;
    inv.using = null;
    return true;
  }
  const total = def.reloadSeconds * rMult;
  inv.shellReloading = false;
  inv.reloading = total;
  inv.reloadTotal = total;
  inv.using = null;
  return true;
}

export function finishReload(inv: Inventory): void {
  const weapon = activeWeapon(inv);
  clearReloadState(inv);
  if (!weapon) return;
  const def = WEAPONS[weapon.id];
  const need = def.mag - weapon.mag;
  const take = Math.min(need, inv.ammo[def.ammo]);
  weapon.mag += take;
  inv.ammo[def.ammo] -= take;
}

const titleCase = (word: string): string => (word ? `${word.charAt(0).toUpperCase()}${word.slice(1)}` : '');

export function formatWeaponSwapPrompt(inv: Inventory, weapon: WeaponId, rarity: Rarity): string {
  const name = WEAPONS[weapon].name;
  const rar = titleCase(rarity);
  const incomingRank = RARITY_INDEX[rarity];
  for (let i = 0; i < 2; i++) {
    const existing = inv.slots[i];
    if (existing && existing.id === weapon && incomingRank > RARITY_INDEX[existing.rarity]) {
      return `[F] Upgrade ↑ ${rar} ${name}`;
    }
  }
  if (!inv.slots[0] || !inv.slots[1]) {
    return `[F] Equip ${rar} ${name}`;
  }
  const replaceIdx = inv.activeSlot === 2 ? 1 : inv.activeSlot === 1 ? 0 : inv.lastWeaponSlot;
  const replaced = inv.slots[replaceIdx];
  const repLabel = replaced ? WEAPONS[replaced.id].name : 'Weapon';
  return `[F] Swap ${rar} ${name} (replaces ${repLabel})`;
}

export function cycleThrowable(inv: Inventory): ThrowableKind {
  const curIdx = THROWABLE_KINDS.indexOf(inv.activeThrowable);
  for (let offset = 1; offset <= THROWABLE_KINDS.length; offset++) {
    const candidate = THROWABLE_KINDS[(curIdx + offset) % THROWABLE_KINDS.length] ?? 'frag';
    if (inv.throwables[candidate] > 0) {
      inv.activeThrowable = candidate;
      return candidate;
    }
  }
  const next = THROWABLE_KINDS[(curIdx + 1) % THROWABLE_KINDS.length] ?? 'frag';
  inv.activeThrowable = next;
  return next;
}

export function addThrowable(inv: Inventory, kind: ThrowableKind, count: number): number {
  const cap = THROWABLE_DEFS[kind].maxCarry;
  const before = inv.throwables[kind];
  inv.throwables[kind] = Math.min(cap, before + Math.max(0, Math.floor(count)));
  return inv.throwables[kind] - before;
}

export function consumeThrowable(inv: Inventory, kind: ThrowableKind): boolean {
  if (inv.throwables[kind] <= 0) return false;
  inv.throwables[kind]--;
  if (inv.throwables[kind] <= 0 && inv.activeThrowable === kind) {
    const fallback = THROWABLE_KINDS.find((k) => inv.throwables[k] > 0);
    if (fallback) inv.activeThrowable = fallback;
  }
  return true;
}
