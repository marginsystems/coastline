import { M } from './dmath.ts';
import type { Rng } from './rng.ts';
import { AMMO, RARITY_INDEX, rarityDef, WEAPONS, WEAPON_IDS, type AmmoType, type Rarity, type WeaponId } from './weapons.ts';
import { addAmmo, addHeal, HEALS, pickupWeapon, type HealId, type Inventory } from './inventory.ts';
import type { PlayerState } from './player.ts';
import type { Spot as SpawnSpot, World } from './world.ts';

export type LootWorldQuery = Pick<World, 'groundAt' | 'blockedAt' | 'isDeepWater'>;

export function isWeaponUpgrade(
  weapon: WeaponId,
  rarity: Rarity,
  dropped: { readonly id: WeaponId; readonly rarity: Rarity } | null,
): boolean {
  return dropped !== null && dropped.id === weapon && RARITY_INDEX[rarity] > RARITY_INDEX[dropped.rarity];
}

export function formatWeaponLootLabel(weapon: WeaponId, rarity: Rarity, upgraded = false): string {
  const prefix = upgraded ? '↑ ' : '';
  return `${prefix}${rarityDef(rarity).name} ${WEAPONS[weapon].name}`;
}

export function formatAmmoPickupLabel(ammo: AmmoType, count: number): string {
  const name = AMMO[ammo].name;
  return ammo === 'shells' ? `+${count} ${name}` : `+${count} ${name} Ammo`;
}

export function formatChestCashReason(special: boolean, spilled: readonly LootItem[]): string {
  const base = special ? 'Supply Drop' : 'Chest';
  const weaponItem = spilled.find((item) => item.payload.kind === 'weapon');
  if (!weaponItem || weaponItem.payload.kind !== 'weapon') return base;
  return `${base} · ${formatWeaponLootLabel(weaponItem.payload.weapon, weaponItem.payload.rarity)}`;
}

export const LOOT_RULES = {
  autoPickupRadius: 1.55,
  weaponPickupRadius: 2.5,
  chestOpenRadius: 2.3,
  chestOpenSeconds: 1.15,
  specialChestSeconds: 1.85,
  heightReach: 2.2,
  maxDroppedItems: 96,
  elimDropSpread: 0.72,
  dropProbeLift: 0.15,
  dropProbeHeight: 1.0,
  minDropSeparation: 0.35,
  elimFallbackScales: [1, 0.55] as readonly number[],
  elimFallbackAngles: [0, M.PI * 0.25, -M.PI * 0.25, M.PI * 0.5, -M.PI * 0.5, M.PI * 0.75, -M.PI * 0.75, M.PI] as readonly number[],
  chestSpillFallbacks: [0, M.PI, M.PI * 0.5, -M.PI * 0.5] as readonly number[],
} as const;

export type LootPayload =
  | { readonly kind: 'weapon'; readonly weapon: WeaponId; readonly rarity: Rarity; readonly mag: number }
  | { readonly kind: 'ammo'; readonly ammo: AmmoType; readonly count: number }
  | { readonly kind: 'heal'; readonly heal: HealId; readonly count: number };

export interface LootItem {
  readonly id: number;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly payload: LootPayload;
  readonly dropped?: boolean;
}

export interface LootChest {
  readonly id: number;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
  readonly special: boolean;
  readonly fromSupplyDrop?: boolean;
  opened: boolean;
}

export interface LootState {
  readonly items: LootItem[];
  readonly chests: LootChest[];
  readonly world?: LootWorldQuery;
  nextId: number;
}

function rollRarity(rng: Rng, boost: number): Rarity {
  const v = rng.next() + boost * 0.22;
  if (v > 0.96) return 'legendary';
  if (v > 0.84) return 'epic';
  if (v > 0.62) return 'rare';
  if (v > 0.34) return 'uncommon';
  return 'common';
}

function pickHeal(rng: Rng): HealId {
  const r = rng.next();
  if (r < 0.34) return 'small_hp';
  if (r < 0.56) return 'small_shield';
  if (r < 0.74) return 'large_hp';
  if (r < 0.9) return 'large_shield';
  return 'medkit';
}

export function createLootState(
  lootSpots: readonly SpawnSpot[],
  chestSpots: readonly SpawnSpot[],
  rng: Rng,
  world?: LootWorldQuery,
): LootState {
  const state: LootState = world ? { items: [], chests: [], world, nextId: 1 } : { items: [], chests: [], nextId: 1 };
  for (const spot of lootSpots) {
    const wid = rng.pick(WEAPON_IDS) ?? 'ar';
    const rarity = rollRarity(rng, 0);
    const def = WEAPONS[wid];
    state.items.push({ id: state.nextId++, x: spot.x, y: spot.y, z: spot.z, payload: { kind: 'weapon', weapon: wid, rarity, mag: def.mag } });
    state.items.push({ id: state.nextId++, x: spot.x + 1.1, y: spot.y, z: spot.z + 0.5, payload: { kind: 'ammo', ammo: def.ammo, count: AMMO[def.ammo].pickup } });
    if (rng.next() < 0.55) {
      const heal = pickHeal(rng);
      state.items.push({ id: state.nextId++, x: spot.x - 1.1, y: spot.y, z: spot.z - 0.4, payload: { kind: 'heal', heal, count: 1 } });
    }
  }
  chestSpots.forEach((spot, idx) => {
    state.chests.push({
      id: state.nextId++,
      x: spot.x,
      y: spot.y,
      z: spot.z,
      yaw: spot.yaw ?? 0,
      special: idx % 4 === 0,
      opened: false,
    });
  });
  return state;
}

export function addSupplyChest(state: LootState, x: number, y: number, z: number, yaw: number): LootChest {
  const chest: LootChest = { id: state.nextId++, x, y, z, yaw, special: true, fromSupplyDrop: true, opened: false };
  state.chests.push(chest);
  return chest;
}

export function spawnLoot(state: LootState, x: number, y: number, z: number, payload: LootPayload, dropped = false): LootItem {
  if (dropped) {
    let droppedCount = 0;
    for (const cand of state.items) if (cand.dropped === true) droppedCount++;
    while (droppedCount >= LOOT_RULES.maxDroppedItems) {
      const evictIdx = state.items.findIndex((cand) => cand.dropped === true);
      if (evictIdx < 0) break;
      state.items.splice(evictIdx, 1);
      droppedCount--;
    }
  }
  const item: LootItem = dropped ? { id: state.nextId++, x, y, z, payload, dropped: true } : { id: state.nextId++, x, y, z, payload };
  state.items.push(item);
  return item;
}

function isClearLootSpot(x: number, z: number, world: LootWorldQuery): { readonly clear: boolean; readonly y: number } {
  const y = world.groundAt(x, z);
  const clear = !world.isDeepWater(x, z) && world.blockedAt(x, y + LOOT_RULES.dropProbeLift, z, LOOT_RULES.dropProbeHeight) === null;
  return { clear, y };
}

function resolveLootDropSpot(
  baseX: number,
  baseY: number,
  baseZ: number,
  dx: number,
  dz: number,
  used: { readonly x: number; readonly z: number }[],
  world?: LootWorldQuery,
): { readonly x: number; readonly y: number; readonly z: number } | null {
  if (!world) return { x: baseX + dx, y: baseY, z: baseZ + dz };
  const radius = M.hypot(dx, dz);
  const baseAngle = M.atan2(dx, dz);
  for (const scale of LOOT_RULES.elimFallbackScales) {
    const r = radius * scale;
    for (const rot of LOOT_RULES.elimFallbackAngles) {
      const cx = rot === 0 && scale === 1 ? baseX + dx : baseX + M.sin(baseAngle + rot) * r;
      const cz = rot === 0 && scale === 1 ? baseZ + dz : baseZ + M.cos(baseAngle + rot) * r;
      if (used.some((u) => M.hypot(u.x - cx, u.z - cz) < LOOT_RULES.minDropSeparation)) continue;
      const probe = isClearLootSpot(cx, cz, world);
      if (probe.clear) {
        used.push({ x: cx, z: cz });
        return { x: cx, y: probe.y, z: cz };
      }
    }
  }
  const fb = isClearLootSpot(baseX, baseZ, world);
  if (fb.clear) return { x: baseX, y: fb.y, z: baseZ };
  return null;
}

export function dropEliminationLoot(
  state: LootState,
  x: number,
  y: number,
  z: number,
  inv: Inventory,
  preferShield: boolean,
  world: LootWorldQuery | undefined = state.world,
): LootItem[] {
  const out: LootItem[] = [];
  const used: { readonly x: number; readonly z: number }[] = [];
  const spread = LOOT_RULES.elimDropSpread;
  const s0 = inv.slots[0];
  const s1 = inv.slots[1];
  if (s0) {
    const pt = resolveLootDropSpot(x, y, z, -spread, 0, used, world);
    if (pt) out.push(spawnLoot(state, pt.x, pt.y, pt.z, { kind: 'weapon', weapon: s0.id, rarity: s0.rarity, mag: s0.mag }, true));
  }
  if (s1) {
    const pt = resolveLootDropSpot(x, y, z, spread, 0, used, world);
    if (pt) out.push(spawnLoot(state, pt.x, pt.y, pt.z, { kind: 'weapon', weapon: s1.id, rarity: s1.rarity, mag: s1.mag }, true));
  }
  const primary = s0 ?? s1;
  if (primary) {
    const ammoType = WEAPONS[primary.id].ammo;
    const pt = resolveLootDropSpot(x, y, z, 0, spread, used, world);
    if (pt) out.push(spawnLoot(state, pt.x, pt.y, pt.z, { kind: 'ammo', ammo: ammoType, count: AMMO[ammoType].pickup }, true));
  }
  const heal: HealId = preferShield ? 'small_shield' : 'small_hp';
  const pt = resolveLootDropSpot(x, y, z, 0, -spread, used, world);
  if (pt) out.push(spawnLoot(state, pt.x, pt.y, pt.z, { kind: 'heal', heal, count: 1 }, true));
  return out;
}

export function spillChest(
  state: LootState,
  chest: LootChest,
  rng: Rng,
  world: LootWorldQuery | undefined = state.world,
): LootItem[] {
  if (chest.opened) return [];
  chest.opened = true;
  const spawned: LootItem[] = [];
  const wid = rng.pick(WEAPON_IDS) ?? 'ar';
  const rarity = rollRarity(rng, chest.special ? 2 : 1);
  const def = WEAPONS[wid];
  const spread = (angle: number, dist: number): { readonly x: number; readonly y: number; readonly z: number } | null => {
    if (!world) {
      return { x: chest.x + M.sin(chest.yaw + angle) * dist, y: chest.y, z: chest.z + M.cos(chest.yaw + angle) * dist };
    }
    for (const rot of LOOT_RULES.chestSpillFallbacks) {
      const x = chest.x + M.sin(chest.yaw + rot + angle) * dist;
      const z = chest.z + M.cos(chest.yaw + rot + angle) * dist;
      const probe = isClearLootSpot(x, z, world);
      if (probe.clear) return { x, y: probe.y, z };
    }
    const center = isClearLootSpot(chest.x, chest.z, world);
    return center.clear ? { x: chest.x, y: center.y, z: chest.z } : null;
  };
  const p0 = spread(0, 1.3);
  const p1 = spread(0.65, 1.45);
  const p2 = spread(-0.65, 1.45);
  if (p0) spawned.push(spawnLoot(state, p0.x, p0.y, p0.z, { kind: 'weapon', weapon: wid, rarity, mag: def.mag }));
  if (p1) spawned.push(spawnLoot(state, p1.x, p1.y, p1.z, { kind: 'ammo', ammo: def.ammo, count: AMMO[def.ammo].pickup * 2 }));
  const heal: HealId = chest.special ? (rng.next() < 0.5 ? 'large_shield' : 'medkit') : pickHeal(rng);
  if (p2) spawned.push(spawnLoot(state, p2.x, p2.y, p2.z, { kind: 'heal', heal, count: HEALS[heal].cap > 3 ? 2 : 1 }));
  return spawned;
}

export function nearestWeaponItem(state: LootState, x: number, y: number, z: number): LootItem | null {
  let best: LootItem | null = null;
  let bestD2 = LOOT_RULES.weaponPickupRadius * LOOT_RULES.weaponPickupRadius;
  for (const item of state.items) {
    if (item.payload.kind !== 'weapon') continue;
    if (Math.abs(item.y - y) > LOOT_RULES.heightReach) continue;
    const d2 = (item.x - x) * (item.x - x) + (item.z - z) * (item.z - z);
    if (d2 < bestD2) {
      bestD2 = d2;
      best = item;
    }
  }
  return best;
}

export function nearestClosedChest(state: LootState, x: number, y: number, z: number): LootChest | null {
  let best: LootChest | null = null;
  let bestD2 = LOOT_RULES.chestOpenRadius * LOOT_RULES.chestOpenRadius;
  for (const chest of state.chests) {
    if (chest.opened) continue;
    if (Math.abs(chest.y - y) > LOOT_RULES.heightReach) continue;
    const d2 = (chest.x - x) * (chest.x - x) + (chest.z - z) * (chest.z - z);
    if (d2 < bestD2) {
      bestD2 = d2;
      best = chest;
    }
  }
  return best;
}

export function collectAutoPickups(
  actorId: number,
  player: PlayerState,
  inv: Inventory,
  loot: LootState,
  onPickup: (actorId: number, label: string) => void,
): void {
  if (!player.alive || player.mode.kind !== 'on-foot' || player.chute !== 'none') return;
  const swapped: LootPayload[] = [];
  for (let i = loot.items.length - 1; i >= 0; i--) {
    const item = loot.items[i];
    if (!item) continue;
    if (Math.abs(item.y - player.y) > LOOT_RULES.heightReach) continue;
    if (M.hypot(item.x - player.x, item.z - player.z) > LOOT_RULES.autoPickupRadius) continue;
    if (item.payload.kind === 'ammo') {
      const added = addAmmo(inv, item.payload.ammo, item.payload.count);
      if (added > 0) {
        const left = item.payload.count - added;
        if (left > 0) loot.items[i] = { ...item, payload: { ...item.payload, count: left } };
        else loot.items.splice(i, 1);
        onPickup(actorId, formatAmmoPickupLabel(item.payload.ammo, added));
      }
    } else if (item.payload.kind === 'heal') {
      const added = addHeal(inv, item.payload.heal, item.payload.count);
      if (added > 0) {
        const left = item.payload.count - added;
        if (left > 0) loot.items[i] = { ...item, payload: { ...item.payload, count: left } };
        else loot.items.splice(i, 1);
        onPickup(actorId, `+${added} ${HEALS[item.payload.heal].name}`);
      }
    } else if (item.payload.kind === 'weapon') {
      const weaponId = item.payload.weapon;
      const hadFree = !inv.slots[0] || !inv.slots[1];
      const holdsSame = inv.slots.some((slot) => slot?.id === weaponId);
      const dropped = pickupWeapon(inv, weaponId, item.payload.rarity, item.payload.mag, false);
      if ((hadFree && !holdsSame) || dropped) {
        loot.items.splice(i, 1);
        onPickup(actorId, formatWeaponLootLabel(weaponId, item.payload.rarity, isWeaponUpgrade(weaponId, item.payload.rarity, dropped)));
        if (dropped) swapped.push({ kind: 'weapon', weapon: dropped.id, rarity: dropped.rarity, mag: dropped.mag });
      }
    }
  }
  for (const payload of swapped) {
    spawnLoot(loot, player.x, player.y, player.z, payload, true);
  }
}
