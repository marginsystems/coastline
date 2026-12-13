import {
  canPurchaseVehicle,
  PLAYER_VEHICLE_IDS,
  PLAYER_VEHICLES,
  type PlayerVehicleId,
  type VehicleCollectionState,
} from '../../sim/vehicle-catalog.ts';

export type VehicleCardStatus = 'equipped' | 'owned' | 'buy' | 'rank-locked' | 'cant-afford';

export interface VehicleCardView {
  readonly id: PlayerVehicleId;
  readonly name: string;
  readonly category: string;
  readonly tagline: string;
  readonly status: VehicleCardStatus;
  readonly actionLabel: string;
  readonly metaLabel: string;
  readonly disabled: boolean;
  readonly price: number;
  readonly minRank: number;
}

function formatCash(amount: number): string {
  return '$' + Math.max(0, Math.floor(amount)).toLocaleString('en-US');
}

function safeCash(cash: number): number {
  return Number.isFinite(cash) ? Math.max(0, Math.floor(cash)) : 0;
}

function safeRank(rank: number): number {
  return Number.isFinite(rank) ? Math.max(1, Math.floor(rank)) : 1;
}

export function formatVehicleCard(
  state: VehicleCollectionState,
  id: PlayerVehicleId,
  cash: number,
  careerRank: number,
): VehicleCardView {
  const def = PLAYER_VEHICLES[id];
  const balance = safeCash(cash);
  const rank = safeRank(careerRank);

  if (state.active === id) {
    return {
      id,
      name: def.name,
      category: def.category,
      tagline: def.tagline,
      status: 'equipped',
      actionLabel: 'Equipped',
      metaLabel: 'IN BAY',
      disabled: true,
      price: def.price,
      minRank: def.minRank,
    };
  }

  if (state.owned.includes(id)) {
    return {
      id,
      name: def.name,
      category: def.category,
      tagline: def.tagline,
      status: 'owned',
      actionLabel: 'Equip',
      metaLabel: 'OWNED',
      disabled: false,
      price: def.price,
      minRank: def.minRank,
    };
  }

  const check = canPurchaseVehicle(state, id, balance, rank);
  if (check.ok) {
    return {
      id,
      name: def.name,
      category: def.category,
      tagline: def.tagline,
      status: 'buy',
      actionLabel: 'Buy ' + formatCash(def.price),
      metaLabel: def.minRank > 1 ? `RANK ${def.minRank}+` : formatCash(def.price),
      disabled: false,
      price: def.price,
      minRank: def.minRank,
    };
  }

  if (check.reason === 'rank') {
    return {
      id,
      name: def.name,
      category: def.category,
      tagline: def.tagline,
      status: 'rank-locked',
      actionLabel: `Rank ${def.minRank}`,
      metaLabel: `RANK ${def.minRank} · ${formatCash(def.price)}`,
      disabled: true,
      price: def.price,
      minRank: def.minRank,
    };
  }

  const shortfall = Math.max(1, def.price - balance);
  return {
    id,
    name: def.name,
    category: def.category,
    tagline: def.tagline,
    status: 'cant-afford',
    actionLabel: 'Need ' + formatCash(shortfall),
    metaLabel: def.minRank > 1 ? `RANK ${def.minRank}+ · ${formatCash(def.price)}` : formatCash(def.price),
    disabled: true,
    price: def.price,
    minRank: def.minRank,
  };
}

export function formatVehicleCards(
  state: VehicleCollectionState,
  cash: number,
  careerRank: number,
): VehicleCardView[] {
  return PLAYER_VEHICLE_IDS.map((id) => formatVehicleCard(state, id, cash, careerRank));
}

export function formatCollectionSummary(state: VehicleCollectionState): string {
  const ownedCount = PLAYER_VEHICLE_IDS.filter((id) => state.owned.includes(id)).length;
  return `${ownedCount} / ${PLAYER_VEHICLE_IDS.length} OWNED`;
}
