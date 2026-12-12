import type { CarTune } from '../tuning.ts';

export const GARAGE_UPGRADES = [
  { id: 'dampers', name: 'Sport dampers', description: 'Less body roll and quicker rebound', price: 120 },
  { id: 'tyres', name: 'Road tyres', description: 'More grip, especially in the rain', price: 180 },
  { id: 'ecu', name: 'ECU tune', description: 'Stronger pull under throttle', price: 260 },
  { id: 'carbon-spoiler', name: 'Carbon-fiber spoiler', description: 'Clear-coated carbon weave', price: 220 },
  { id: 'brakes', name: 'Carbon-ceramic brakes', description: 'Shorter stops and sharper turn-in', price: 360 },
  { id: 'nitro', name: 'Twin-stage nitro', description: 'Stronger boost pull & faster tank recharge', price: 540 },
  { id: 'armor', name: 'Reinforced chassis', description: '35% tougher against gunfire & impacts', price: 700 },
] as const;

export type GarageUpgradeId = (typeof GARAGE_UPGRADES)[number]['id'];

export interface GarageProgress {
  readonly cash: number;
  readonly owned: readonly GarageUpgradeId[];
  readonly fitted: readonly GarageUpgradeId[];
}

export const GARAGE_ECONOMY = {
  storageKey: 'rainline.garage-upgrades',
  version: 1,
  pointsPerDollar: 4,
  maxCash: 999_999,
  ecuPull: 1.12,
  brakeScale: 1.24,
  boostScale: 1.22,
  boostDrainScale: 0.78,
  boostRechargeScale: 1.38,
  armorScale: 0.65,
} as const;

export const emptyGarageProgress = (): GarageProgress => ({ cash: 0, owned: [], fitted: [] });

function garageIds(value: unknown): GarageUpgradeId[] {
  return Array.isArray(value) ? GARAGE_UPGRADES.filter(({ id }) => value.includes(id)).map(({ id }) => id) : [];
}

export function parseGarageProgress(raw: string | null): GarageProgress {
  if (!raw) return emptyGarageProgress();
  try {
    const saved: unknown = JSON.parse(raw);
    if (!saved || typeof saved !== 'object' || !('version' in saved) || saved.version !== GARAGE_ECONOMY.version) return emptyGarageProgress();
    const cash = 'cash' in saved && typeof saved.cash === 'number' && Number.isFinite(saved.cash)
      ? Math.min(GARAGE_ECONOMY.maxCash, Math.max(0, Math.floor(saved.cash))) : 0;
    const owned = garageIds('owned' in saved ? saved.owned : []);
    const fitted = garageIds('fitted' in saved ? saved.fitted : []).filter((id) => owned.includes(id));
    return { cash, owned, fitted };
  } catch {
    return emptyGarageProgress();
  }
}

export const serializeGarageProgress = (state: GarageProgress): string => JSON.stringify({ version: GARAGE_ECONOMY.version, ...state });

export function creditDrift(state: GarageProgress, points: number): GarageProgress {
  if (!Number.isFinite(points) || points < GARAGE_ECONOMY.pointsPerDollar) return state;
  const cash = Math.min(GARAGE_ECONOMY.maxCash, state.cash + Math.floor(points / GARAGE_ECONOMY.pointsPerDollar));
  return cash === state.cash ? state : { ...state, cash };
}

export function selectGarageUpgrade(state: GarageProgress, id: GarageUpgradeId): GarageProgress {
  if (state.owned.includes(id)) {
    const fitted = state.fitted.includes(id) ? state.fitted.filter((part) => part !== id) : [...state.fitted, id];
    return { ...state, fitted };
  }
  const upgrade = GARAGE_UPGRADES.find((part) => part.id === id);
  if (!upgrade || state.cash < upgrade.price) return state;
  return { cash: state.cash - upgrade.price, owned: [...state.owned, id], fitted: [...state.fitted, id] };
}

export function garageTune(tune: CarTune, state: GarageProgress): CarTune {
  const ecu = state.fitted.includes('ecu');
  const tyres = state.fitted.includes('tyres');
  const brakes = state.fitted.includes('brakes');
  const nitro = state.fitted.includes('nitro');
  const armor = state.fitted.includes('armor');
  if (!ecu && !tyres && !brakes && !nitro && !armor) return tune;
  return {
    ...tune,
    accelScale: tune.accelScale * (ecu ? GARAGE_ECONOMY.ecuPull : 1),
    roadTyres: Boolean(tune.roadTyres) || tyres,
    brakeScale: (tune.brakeScale ?? 1) * (brakes ? GARAGE_ECONOMY.brakeScale : 1),
    boostScale: (tune.boostScale ?? 1) * (nitro ? GARAGE_ECONOMY.boostScale : 1),
    boostDrainScale: (tune.boostDrainScale ?? 1) * (nitro ? GARAGE_ECONOMY.boostDrainScale : 1),
    boostRechargeScale: (tune.boostRechargeScale ?? 1) * (nitro ? GARAGE_ECONOMY.boostRechargeScale : 1),
    armorScale: (tune.armorScale ?? 1) * (armor ? GARAGE_ECONOMY.armorScale : 1),
  };
}
